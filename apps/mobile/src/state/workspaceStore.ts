import {
  type DeleteNodeOptions,
  type UpdateNodePatch,
  addNode,
  addPrerequisite,
  addSubtree,
  createGoalGraph,
  deleteNode,
  removePrerequisite,
  updateNode,
} from '@tracci/goal-engine';
import type {
  EngineAction,
  EngineActionResult,
  EngineError,
  GoalGraph,
  GoalId,
  GoalNode,
  GoalNodeInput,
  GoalPriority,
  GoalTreeInput,
  NodeId,
  ValidationIssue,
} from '@tracci/shared-types';
import type {
  AuditEventItem,
  CloudMigrationConflict,
  CloudMigrationResult,
  CloudWorkspacePayload,
  TracciApiClient,
} from '../api/tracciApiClient.ts';
import {
  createUniqueSampleGoalGraph,
  executeGoalEngineAction,
} from '../data/sampleGoalTree.ts';
import {
  type AsyncKeyValueDriver,
  type GoalRepository,
  type RepositoryError,
  type RepositoryResult,
  type WorkspaceSnapshot,
  createEmptyWorkspaceSnapshot,
} from '../storage/goalRepository.ts';
import {
  scopedMigrationFlagKey,
  scopedOutboxStorageKey,
  scopedRevisionsStorageKey,
} from '../storage/storageKeys.ts';
import {
  type PendingMutation,
  createMutationId,
  readGoalRevisions,
  readOutboxQueue,
  writeGoalRevisions,
  writeOutboxQueue,
} from '../sync/outbox.ts';

export type SyncStatus =
  | 'local_only'
  | 'synced'
  | 'pending_sync'
  | 'syncing'
  | 'sync_failed'
  | 'conflict';

export interface CloudWorkspaceOptions {
  userId: string;
  apiClient: TracciApiClient;
  getAccessToken: () => Promise<string | null>;
  kvDriver?: AsyncKeyValueDriver | null;
  legacyRepository?: GoalRepository | null;
}

export interface CreateMainGoalInput {
  goalId?: GoalId;
  title: string;
  description?: string;
  priority?: GoalPriority;
  deadline?: string;
  requiresApproval?: boolean;
  /** Optional initial milestone wrapping the mandatory required starter task. */
  starterMilestone?: {
    title: string;
    description?: string;
    priority?: GoalPriority;
    deadline?: string;
    requiresApproval?: boolean;
  };
  starterTask: {
    title: string;
    description?: string;
    priority?: GoalPriority;
    deadline?: string;
    requiresApproval?: boolean;
  };
}

export interface GoalWorkspaceState extends WorkspaceSnapshot {
  hydrated: boolean;
  isMutating: boolean;
  storageError: RepositoryError | null;
  corruptStorageDetected: boolean;
  syncStatus: SyncStatus;
  pendingMutationCount: number;
  lastSyncedAt: string | null;
  syncError: string | null;
  goalRevisions: Readonly<Record<GoalId, number>>;
  conflictGoalIds: readonly GoalId[];
  legacyLocalGoalCount: number;
  migrationConflicts: readonly CloudMigrationConflict[];
  auditEvents: readonly AuditEventItem[];
}

export type WorkspaceMutationResult =
  | { ok: true; goalId: GoalId; graph?: GoalGraph }
  | {
      ok: false;
      error: EngineError | RepositoryError;
      issues?: readonly ValidationIssue[];
    };

export type WorkspaceDeleteMainGoalResult =
  | { ok: true; deletedGoalId: GoalId; activeGoalId: GoalId | null }
  | { ok: false; error: RepositoryError | EngineError };

export interface GoalWorkspaceStore {
  getState(): GoalWorkspaceState;
  subscribe(listener: () => void): () => void;
  hydrate(): Promise<RepositoryResult<WorkspaceSnapshot>>;
  createMainGoal(input: CreateMainGoalInput): Promise<WorkspaceMutationResult>;
  deleteMainGoal(goalId: GoalId): Promise<WorkspaceDeleteMainGoalResult>;
  setActiveGoal(goalId: GoalId | null): Promise<RepositoryResult<WorkspaceSnapshot>>;
  executeLifecycleAction(
    goalId: GoalId,
    nodeId: NodeId,
    action: EngineAction,
    rejectionReason?: string,
  ): Promise<WorkspaceMutationResult>;
  addGoalNode(goalId: GoalId, input: GoalNodeInput): Promise<WorkspaceMutationResult>;
  addGoalSubtree(
    goalId: GoalId,
    parentId: NodeId,
    subtree: GoalTreeInput,
  ): Promise<WorkspaceMutationResult>;
  updateGoalNode(
    goalId: GoalId,
    nodeId: NodeId,
    patch: UpdateNodePatch,
  ): Promise<WorkspaceMutationResult>;
  deleteGoalNode(
    goalId: GoalId,
    nodeId: NodeId,
    options?: DeleteNodeOptions,
  ): Promise<WorkspaceMutationResult>;
  addGoalPrerequisite(
    goalId: GoalId,
    nodeId: NodeId,
    prerequisiteId: NodeId,
  ): Promise<WorkspaceMutationResult>;
  removeGoalPrerequisite(
    goalId: GoalId,
    nodeId: NodeId,
    prerequisiteId: NodeId,
  ): Promise<WorkspaceMutationResult>;
  seedSampleGoal(): Promise<WorkspaceMutationResult>;
  clearCorruptWorkspace(): Promise<RepositoryResult<WorkspaceSnapshot>>;
  syncNow(): Promise<RepositoryResult<WorkspaceSnapshot>>;
  migrateLegacyLocalWorkspace(): Promise<
    { ok: true; data: CloudMigrationResult } | { ok: false; message: string }
  >;
  resolveConflict(
    goalId: GoalId,
    strategy: 'keep_server' | 'keep_local_copy',
  ): Promise<{ ok: true } | { ok: false; message: string }>;
  refreshAuditEvents(goalId?: GoalId): Promise<void>;
}

function hasOwn(record: object, key: string): boolean {
  return Object.hasOwn(record, key);
}

function getOwnEntry<T>(
  record: Readonly<Record<string, T>>,
  key: string,
): T | undefined {
  return hasOwn(record, key) ? record[key] : undefined;
}

function generateSlug(raw: string): string {
  const normalized = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return normalized.length > 0 ? normalized : 'goal';
}

function generateUniqueGoalId(
  title: string,
  existingGoalsById: Readonly<Record<GoalId, GoalGraph>>,
  requestedGoalId?: GoalId,
): GoalId {
  if (requestedGoalId !== undefined) {
    return requestedGoalId;
  }
  const base = `goal-${generateSlug(title)}`;
  if (!hasOwn(existingGoalsById, base)) {
    return base;
  }
  let counter = 2;
  while (hasOwn(existingGoalsById, `${base}-${counter}`)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}

function collectAllWorkspaceNodeIds(
  goalsById: Readonly<Record<GoalId, GoalGraph>>,
): Set<NodeId> {
  const ids = new Set<NodeId>();
  for (const graph of Object.values(goalsById)) {
    for (const nodeId of Object.keys(graph.nodes)) {
      ids.add(nodeId);
    }
  }
  return ids;
}

function makeUniqueNodeId(prefix: string, usedNodeIds: Set<NodeId>): NodeId {
  let candidate = prefix;
  let counter = 2;
  while (usedNodeIds.has(candidate)) {
    candidate = `${prefix}-${counter}`;
    counter += 1;
  }
  usedNodeIds.add(candidate);
  return candidate;
}

function isCorruptError(error: RepositoryError): boolean {
  return error.code === 'STORAGE_CORRUPT' || error.code === 'VALIDATION_FAILED';
}

function rekeyGraphGoalId(graph: GoalGraph, nextGoalId: GoalId): GoalGraph {
  const nextNodes: Record<NodeId, GoalNode> = {};
  for (const [nid, node] of Object.entries(graph.nodes)) {
    Object.defineProperty(nextNodes, nid, {
      value: { ...node, goalId: nextGoalId },
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return {
    mainGoalIds: [...graph.mainGoalIds],
    nodes: nextNodes,
  };
}

/**
 * Creates a FIFO-serialized, repository-backed GoalWorkspaceStore whose state updates
 * commit strictly after engine validation and repository persistence succeed, with optional
 * authoritative cloud synchronization and persisted idempotent outbox recovery.
 */
export function createGoalWorkspaceStore(
  repository: GoalRepository,
  cloudOptions?: CloudWorkspaceOptions,
): GoalWorkspaceStore {
  const isCloudEnabled = Boolean(cloudOptions && cloudOptions.apiClient.isConfigured());
  const kvDriver = cloudOptions?.kvDriver ?? null;
  const outboxKey = cloudOptions ? scopedOutboxStorageKey(cloudOptions.userId) : '';
  const revisionsKey = cloudOptions ? scopedRevisionsStorageKey(cloudOptions.userId) : '';
  const migratedFlagKey = cloudOptions ? scopedMigrationFlagKey(cloudOptions.userId) : '';

  let state: GoalWorkspaceState = {
    ...createEmptyWorkspaceSnapshot(),
    hydrated: false,
    isMutating: false,
    storageError: null,
    corruptStorageDetected: false,
    syncStatus: isCloudEnabled ? 'pending_sync' : 'local_only',
    pendingMutationCount: 0,
    lastSyncedAt: null,
    syncError: null,
    goalRevisions: {},
    conflictGoalIds: [],
    legacyLocalGoalCount: 0,
    migrationConflicts: [],
    auditEvents: [],
  };

  const listeners = new Set<() => void>();
  let queue: Promise<void> = Promise.resolve();

  const emit = (): void => {
    for (const listener of listeners) {
      listener();
    }
  };

  const setState = (next: GoalWorkspaceState): void => {
    state = next;
    emit();
  };

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const corruptBlockedResult = (): WorkspaceMutationResult => ({
    ok: false,
    error: {
      code: 'STORAGE_CORRUPT',
      message:
        'Workspace cannot be modified while corrupted stored data remains unrecovered.',
    },
  });

  const applySuccessSnapshot = (
    snapshot: WorkspaceSnapshot,
    extras?: Partial<GoalWorkspaceState>,
  ): void => {
    setState({
      ...state,
      ...snapshot,
      hydrated: true,
      isMutating: false,
      storageError: null,
      corruptStorageDetected: false,
      ...(extras ?? {}),
    });
  };

  const recordRepositoryFailure = (error: RepositoryError): void => {
    setState({
      ...state,
      hydrated: true,
      isMutating: false,
      storageError: error,
      corruptStorageDetected: state.corruptStorageDetected || isCorruptError(error),
    });
  };

  const persistSnapshot = async (
    snap: WorkspaceSnapshot,
  ): Promise<RepositoryResult<WorkspaceSnapshot>> => {
    if (repository.replaceWorkspaceSnapshot) {
      return repository.replaceWorkspaceSnapshot(snap);
    }
    return { ok: true, data: snap };
  };

  const applyServerWorkspace = async (
    payload: CloudWorkspacePayload,
    pendingCount: number,
    conflicts: readonly GoalId[],
  ): Promise<RepositoryResult<WorkspaceSnapshot>> => {
    const snapshot: WorkspaceSnapshot = {
      goalsById: payload.goalsById,
      goalOrder: payload.goalOrder,
      sampleGoalIds: payload.sampleGoalIds,
      activeGoalId: payload.activeGoalId,
    };
    const saved = await persistSnapshot(snapshot);
    if (!saved.ok) {
      setState({
        ...state,
        syncStatus: 'sync_failed',
        syncError: saved.error.message,
      });
      return saved;
    }
    await writeGoalRevisions(kvDriver, revisionsKey, payload.goalRevisions);
    applySuccessSnapshot(saved.data, {
      goalRevisions: payload.goalRevisions,
      pendingMutationCount: pendingCount,
      conflictGoalIds: conflicts,
      syncStatus:
        conflicts.length > 0
          ? 'conflict'
          : pendingCount > 0
            ? 'pending_sync'
            : 'synced',
      lastSyncedAt: new Date().toISOString(),
      syncError: null,
    });
    return saved;
  };

  const countUnmigratedLegacyGoals = async (): Promise<number> => {
    if (!cloudOptions?.legacyRepository) {
      return 0;
    }
    if (kvDriver && migratedFlagKey) {
      const done = await Promise.resolve(kvDriver.getItem(migratedFlagKey)).catch(
        () => null,
      );
      if (done === '1') {
        return 0;
      }
    }
    const legacy = await cloudOptions.legacyRepository.loadWorkspace();
    if (!legacy.ok) {
      return 0;
    }
    return legacy.data.goalOrder.length;
  };

  const dispatchSingleMutation = async (
    token: string,
    op: PendingMutation,
    revisions: Record<GoalId, number>,
  ) => {
    const api = cloudOptions!.apiClient;
    const rev = op.expectedRevision ?? revisions[op.goalId];
    switch (op.kind) {
      case 'create_main_goal':
        return api.createMainGoal(
          token,
          { ...op.input, goalId: op.goalId },
          op.idempotencyKey,
        );
      case 'seed_demo_goal':
        return api.seedDemoGoal(token, op.idempotencyKey);
      case 'delete_main_goal':
        return api.deleteMainGoal(token, op.goalId, rev);
      case 'add_node':
        return api.addNode(token, op.goalId, op.input, rev, op.idempotencyKey);
      case 'add_subtree':
        return api.addSubtree(
          token,
          op.goalId,
          op.parentId,
          op.subtree,
          rev,
          op.idempotencyKey,
        );
      case 'update_node':
        return api.updateNode(token, op.goalId, op.nodeId, op.patch, rev, op.idempotencyKey);
      case 'delete_node':
        return api.deleteNode(token, op.goalId, op.nodeId, op.options, rev, op.idempotencyKey);
      case 'add_prerequisite':
        return api.addPrerequisite(
          token,
          op.goalId,
          op.nodeId,
          op.prerequisiteId,
          rev,
          op.idempotencyKey,
        );
      case 'remove_prerequisite':
        return api.removePrerequisite(
          token,
          op.goalId,
          op.nodeId,
          op.prerequisiteId,
          rev,
        );
      case 'execute_action':
        return api.executeNodeAction(
          token,
          op.goalId,
          op.nodeId,
          op.action,
          op.rejectionReason,
          rev,
          op.idempotencyKey,
        );
    }
  };

  const flushOutboxLocked = async (): Promise<{
    ok: boolean;
    error?: EngineError;
    issues?: readonly ValidationIssue[];
  }> => {
    if (!isCloudEnabled || !cloudOptions) {
      return { ok: true };
    }
    const token = await cloudOptions.getAccessToken();
    if (!token) {
      const queueSnapshot = await readOutboxQueue(kvDriver, outboxKey);
      setState({
        ...state,
        syncStatus: queueSnapshot.length > 0 ? 'sync_failed' : state.syncStatus,
        pendingMutationCount: queueSnapshot.length,
        syncError: 'Sign in required to sync with cloud.',
      });
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication session is unavailable.' },
      };
    }

    let outbox = await readOutboxQueue(kvDriver, outboxKey);
    if (outbox.length === 0) {
      return { ok: true };
    }

    const conflictSet = new Set<GoalId>(state.conflictGoalIds);
    let revisions = { ...state.goalRevisions };
    setState({ ...state, syncStatus: 'syncing', syncError: null });

    while (outbox.length > 0) {
      const nextOp = outbox[0];
      if (conflictSet.has(nextOp.goalId)) {
        setState({
          ...state,
          syncStatus: 'conflict',
          pendingMutationCount: outbox.length,
          conflictGoalIds: [...conflictSet],
          isMutating: false,
        });
        return {
          ok: false,
          error: {
            code: 'CONFLICT_STALE_REVISION',
            message: `Resolve sync conflict on goal "${nextOp.goalId}" before syncing more edits.`,
          },
        };
      }

      const apiRes = await dispatchSingleMutation(token, nextOp, revisions);
      if (apiRes.ok) {
        outbox = outbox.slice(1);
        await writeOutboxQueue(kvDriver, outboxKey, outbox);
        const wsPayload = apiRes.data.workspace;
        revisions = { ...wsPayload.goalRevisions };
        await applyServerWorkspace(wsPayload, outbox.length, [...conflictSet]);
        continue;
      }

      if (apiRes.error.isNetworkError) {
        setState({
          ...state,
          syncStatus: 'pending_sync',
          pendingMutationCount: outbox.length,
          syncError: apiRes.error.message,
          isMutating: false,
        });
        return { ok: true };
      }

      if (apiRes.error.isUnauthorized) {
        setState({
          ...state,
          syncStatus: 'sync_failed',
          pendingMutationCount: outbox.length,
          syncError: apiRes.error.message,
          isMutating: false,
        });
        return {
          ok: false,
          error: { code: apiRes.error.code, message: apiRes.error.message },
        };
      }

      if (apiRes.error.isConflict) {
        conflictSet.add(nextOp.goalId);
        setState({
          ...state,
          syncStatus: 'conflict',
          pendingMutationCount: outbox.length,
          conflictGoalIds: [...conflictSet],
          syncError: apiRes.error.message,
          isMutating: false,
        });
        return {
          ok: false,
          error: { code: apiRes.error.code, message: apiRes.error.message },
        };
      }

      // Server rejected mutation due to domain/auth rule (e.g., UNAUTHORIZED_REVIEWER):
      // drop only the rejected operation and pull latest authoritative state cleanly.
      outbox = outbox.slice(1);
      await writeOutboxQueue(kvDriver, outboxKey, outbox);
      const srv = await cloudOptions.apiClient.getWorkspace(token);
      if (srv.ok) {
        await applyServerWorkspace(srv.data, outbox.length, [...conflictSet]);
      } else {
        setState({ ...state, pendingMutationCount: outbox.length, isMutating: false });
      }
      return {
        ok: false,
        error: {
          code: apiRes.error.code,
          message: apiRes.error.message,
          nodeId: apiRes.error.nodeId,
        },
        issues: apiRes.error.issues,
      };
    }

    return { ok: true };
  };

  const hydrateInternal = async (): Promise<RepositoryResult<WorkspaceSnapshot>> => {
    const localRes = await repository.loadWorkspace();
    if (!localRes.ok) {
      recordRepositoryFailure(localRes.error);
      return localRes;
    }

    const legacyCount = await countUnmigratedLegacyGoals();

    if (!isCloudEnabled || !cloudOptions) {
      applySuccessSnapshot(localRes.data, {
        syncStatus: 'local_only',
        pendingMutationCount: 0,
        legacyLocalGoalCount: legacyCount,
      });
      return localRes;
    }

    const outbox = await readOutboxQueue(kvDriver, outboxKey);
    const savedRevs = await readGoalRevisions(kvDriver, revisionsKey);
    applySuccessSnapshot(localRes.data, {
      goalRevisions: savedRevs,
      pendingMutationCount: outbox.length,
      syncStatus: outbox.length > 0 ? 'pending_sync' : 'syncing',
      legacyLocalGoalCount: legacyCount,
    });

    const token = await cloudOptions.getAccessToken();
    if (!token) {
      setState({
        ...state,
        syncStatus: outbox.length > 0 ? 'pending_sync' : 'sync_failed',
        syncError: 'Offline or waiting for sign in.',
      });
      return localRes;
    }

    if (outbox.length > 0) {
      await flushOutboxLocked();
      return {
        ok: true,
        data: {
          goalsById: state.goalsById,
          goalOrder: state.goalOrder,
          sampleGoalIds: state.sampleGoalIds,
          activeGoalId: state.activeGoalId,
        },
      };
    }

    const remoteRes = await cloudOptions.apiClient.getWorkspace(token);
    if (!remoteRes.ok) {
      setState({
        ...state,
        syncStatus: remoteRes.error.isNetworkError ? 'pending_sync' : 'sync_failed',
        syncError: remoteRes.error.message,
      });
      return localRes;
    }

    let finalRemote = remoteRes.data;
    let nextLegacyCount = legacyCount;
    let migrationConflicts: CloudMigrationConflict[] = [];

    // Automatic safe first-time migration when cloud workspace is completely empty.
    if (legacyCount > 0 && finalRemote.goalOrder.length === 0 && cloudOptions.legacyRepository) {
      const legacySnap = await cloudOptions.legacyRepository.loadWorkspace();
      if (legacySnap.ok && legacySnap.data.goalOrder.length > 0) {
        const migRes = await cloudOptions.apiClient.migrateWorkspace(token, legacySnap.data);
        if (migRes.ok) {
          finalRemote = migRes.data.workspace;
          migrationConflicts = migRes.data.conflicts;
          if (migRes.data.conflicts.length === 0) {
            nextLegacyCount = 0;
            if (kvDriver && migratedFlagKey) {
              await kvDriver.setItem(migratedFlagKey, '1');
            }
          }
        }
      }
    }

    const applied = await applyServerWorkspace(finalRemote, 0, state.conflictGoalIds);
    setState({
      ...state,
      legacyLocalGoalCount: nextLegacyCount,
      migrationConflicts,
    });
    return applied;
  };

  const ensureHydrated = async (): Promise<
    { ok: true } | { ok: false; error: RepositoryError }
  > => {
    if (state.hydrated) {
      return state.corruptStorageDetected
        ? {
            ok: false,
            error: state.storageError ?? {
              code: 'STORAGE_CORRUPT',
              message:
                'Workspace cannot be modified while corrupted stored data remains unrecovered.',
            },
          }
        : { ok: true };
    }

    const res = await hydrateInternal();
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    return { ok: true };
  };

  const runExistingGoalMutation = (
    goalId: GoalId,
    mutator: (currentGraph: GoalGraph) => EngineActionResult,
    buildCloudOp?: (expectedRev: number | undefined) => PendingMutation,
  ): Promise<WorkspaceMutationResult> =>
    enqueue(async () => {
      if (state.corruptStorageDetected) {
        return corruptBlockedResult();
      }

      const hydrationCheck = await ensureHydrated();
      if (!hydrationCheck.ok) {
        return { ok: false, error: hydrationCheck.error };
      }

      const existingGraph = getOwnEntry(state.goalsById, goalId);
      if (!existingGraph) {
        return {
          ok: false,
          error: {
            code: 'GOAL_NOT_FOUND',
            message: `Goal "${goalId}" was not found in workspace.`,
            goalId,
          },
        };
      }

      if (state.conflictGoalIds.includes(goalId)) {
        return {
          ok: false,
          error: {
            code: 'CONFLICT_STALE_REVISION',
            message: `Resolve sync conflict on goal "${goalId}" before making further edits.`,
            goalId,
          },
        };
      }

      setState({ ...state, isMutating: true, storageError: null });

      const engineRes = mutator(existingGraph);
      if (!engineRes.ok) {
        setState({ ...state, isMutating: false });
        return engineRes;
      }

      const rootId = engineRes.graph.mainGoalIds[0];
      const rootNode = rootId ? getOwnEntry(engineRes.graph.nodes, rootId) : undefined;
      if (
        engineRes.graph.mainGoalIds.length !== 1 ||
        !rootNode ||
        rootNode.goalId !== goalId
      ) {
        setState({ ...state, isMutating: false });
        return {
          ok: false,
          error: {
            code: 'CROSS_GOAL_DEPENDENCY',
            message: `Mutation broke goal isolation for "${goalId}".`,
            goalId,
          },
        };
      }

      const expectedRevision = state.goalRevisions[goalId];
      const persistRes = await repository.saveGoalGraph({
        graph: engineRes.graph,
        mode: 'upsert',
      });
      if (!persistRes.ok) {
        recordRepositoryFailure(persistRes.error);
        return { ok: false, error: persistRes.error };
      }

      applySuccessSnapshot(persistRes.data);

      if (isCloudEnabled && buildCloudOp) {
        const op = buildCloudOp(expectedRevision);
        const existingQueue = await readOutboxQueue(kvDriver, outboxKey);
        const nextQueue = [...existingQueue, op];
        await writeOutboxQueue(kvDriver, outboxKey, nextQueue);
        setState({
          ...state,
          pendingMutationCount: nextQueue.length,
          syncStatus: 'pending_sync',
        });
        const syncRes = await flushOutboxLocked();
        if (!syncRes.ok && syncRes.error && syncRes.error.code !== 'CONFLICT_STALE_REVISION' && syncRes.error.code !== 'UNAUTHORIZED') {
          return {
            ok: false,
            error: syncRes.error,
            issues: syncRes.issues,
          };
        }
      }

      return { ok: true, goalId, graph: state.goalsById[goalId] ?? engineRes.graph };
    });

  return {
    getState: () => state,

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    hydrate: () => enqueue(hydrateInternal),

    syncNow: () =>
      enqueue(async () => {
        const hyd = await ensureHydrated();
        if (!hyd.ok) {
          return { ok: false, error: hyd.error };
        }
        if (!isCloudEnabled || !cloudOptions) {
          return {
            ok: true,
            data: {
              goalsById: state.goalsById,
              goalOrder: state.goalOrder,
              sampleGoalIds: state.sampleGoalIds,
              activeGoalId: state.activeGoalId,
            },
          };
        }
        await flushOutboxLocked();
        const token = await cloudOptions.getAccessToken();
        if (token && state.pendingMutationCount === 0 && state.conflictGoalIds.length === 0) {
          const remote = await cloudOptions.apiClient.getWorkspace(token);
          if (remote.ok) {
            return applyServerWorkspace(remote.data, 0, []);
          }
          setState({
            ...state,
            syncStatus: remote.error.isNetworkError ? 'pending_sync' : 'sync_failed',
            syncError: remote.error.message,
          });
        }
        return {
          ok: true,
          data: {
            goalsById: state.goalsById,
            goalOrder: state.goalOrder,
            sampleGoalIds: state.sampleGoalIds,
            activeGoalId: state.activeGoalId,
          },
        };
      }),

    migrateLegacyLocalWorkspace: () =>
      enqueue(async () => {
        if (!isCloudEnabled || !cloudOptions?.legacyRepository) {
          return { ok: false, message: 'No legacy local workspace or cloud session is available.' };
        }
        const token = await cloudOptions.getAccessToken();
        if (!token) {
          return { ok: false, message: 'Sign in required before migrating local goals to cloud.' };
        }
        const legacy = await cloudOptions.legacyRepository.loadWorkspace();
        if (!legacy.ok) {
          return { ok: false, message: legacy.error.message };
        }
        if (legacy.data.goalOrder.length === 0) {
          if (kvDriver && migratedFlagKey) {
            await kvDriver.setItem(migratedFlagKey, '1');
          }
          setState({ ...state, legacyLocalGoalCount: 0, migrationConflicts: [] });
          return {
            ok: true,
            data: {
              importedGoalIds: [],
              skippedGoalIds: [],
              conflicts: [],
              workspace: {
                schemaVersion: 1,
                goalsById: { ...state.goalsById },
                goalOrder: [...state.goalOrder],
                sampleGoalIds: [...state.sampleGoalIds],
                activeGoalId: state.activeGoalId,
                workspaceRevision: 0,
                goalRevisions: { ...state.goalRevisions },
                updatedAt: new Date().toISOString(),
              },
            },
          };
        }

        const res = await cloudOptions.apiClient.migrateWorkspace(token, legacy.data);
        if (!res.ok) {
          return { ok: false, message: res.error.message };
        }
        await applyServerWorkspace(res.data.workspace, state.pendingMutationCount, state.conflictGoalIds);
        if (res.data.conflicts.length === 0) {
          if (kvDriver && migratedFlagKey) {
            await kvDriver.setItem(migratedFlagKey, '1');
          }
          setState({ ...state, legacyLocalGoalCount: 0, migrationConflicts: [] });
        } else {
          setState({
            ...state,
            migrationConflicts: res.data.conflicts,
          });
        }
        return { ok: true, data: res.data };
      }),

    resolveConflict: (goalId, strategy) =>
      enqueue(async () => {
        if (!isCloudEnabled || !cloudOptions) {
          return { ok: false, message: 'Cloud sync is not active.' };
        }
        const token = await cloudOptions.getAccessToken();
        if (!token) {
          return { ok: false, message: 'Sign in required to resolve sync conflict.' };
        }

        const localGraph = getOwnEntry(state.goalsById, goalId);
        let outbox = await readOutboxQueue(kvDriver, outboxKey);
        outbox = outbox.filter((item) => item.goalId !== goalId);
        await writeOutboxQueue(kvDriver, outboxKey, outbox);

        if (strategy === 'keep_local_copy' && localGraph) {
          const copyGoalId = generateUniqueGoalId(`${goalId}-local`, state.goalsById);
          const copiedGraph = rekeyGraphGoalId(localGraph, copyGoalId);
          const migRes = await cloudOptions.apiClient.migrateWorkspace(token, {
            goalsById: { [copyGoalId]: copiedGraph },
            goalOrder: [copyGoalId],
            sampleGoalIds: state.sampleGoalIds.includes(goalId) ? [copyGoalId] : [],
            activeGoalId: copyGoalId,
          });
          if (!migRes.ok) {
            return { ok: false, message: migRes.error.message };
          }
          const nextConflicts = state.conflictGoalIds.filter((id) => id !== goalId);
          await applyServerWorkspace(migRes.data.workspace, outbox.length, nextConflicts);
          return { ok: true };
        }

        const remote = await cloudOptions.apiClient.getWorkspace(token);
        if (!remote.ok) {
          return { ok: false, message: remote.error.message };
        }
        const nextConflicts = state.conflictGoalIds.filter((id) => id !== goalId);
        await applyServerWorkspace(remote.data, outbox.length, nextConflicts);
        return { ok: true };
      }),

    refreshAuditEvents: async (goalId) => {
      if (!isCloudEnabled || !cloudOptions) {
        return;
      }
      const token = await cloudOptions.getAccessToken();
      if (!token) {
        return;
      }
      const res = await cloudOptions.apiClient.listAuditEvents(token, goalId, 50);
      if (res.ok) {
        setState({ ...state, auditEvents: res.data });
      }
    },

    createMainGoal: (input) =>
      enqueue(async () => {
        if (state.corruptStorageDetected) {
          return corruptBlockedResult();
        }

        const hydrationCheck = await ensureHydrated();
        if (!hydrationCheck.ok) {
          return { ok: false, error: hydrationCheck.error };
        }

        const goalId = generateUniqueGoalId(
          input.title,
          state.goalsById,
          input.goalId,
        );
        if (typeof goalId !== 'string' || goalId.trim().length === 0) {
          return {
            ok: false,
            error: {
              code: 'INVALID_ID',
              message: 'Main goal ID must be a non-empty string.',
            },
          };
        }
        if (hasOwn(state.goalsById, goalId)) {
          return {
            ok: false,
            error: {
              code: 'DUPLICATE_GOAL_ID',
              message: `Goal "${goalId}" already exists in workspace.`,
              goalId,
            },
          };
        }

        setState({ ...state, isMutating: true, storageError: null });

        const usedNodeIds = new Set<NodeId>();
        const mainGoalNodeId = makeUniqueNodeId(`mg-${generateSlug(input.title)}`, usedNodeIds);
        const taskParentId = input.starterMilestone
          ? makeUniqueNodeId(`ms-${generateSlug(input.starterMilestone.title)}`, usedNodeIds)
          : mainGoalNodeId;
        const starterTaskId = makeUniqueNodeId(`task-${generateSlug(input.starterTask.title)}`, usedNodeIds);

        const starterTaskInput: GoalTreeInput = {
          id: starterTaskId,
          goalId,
          parentId: taskParentId,
          kind: 'task',
          title: input.starterTask.title,
          ...(input.starterTask.description !== undefined
            ? { description: input.starterTask.description }
            : {}),
          ...(input.starterTask.priority !== undefined
            ? { priority: input.starterTask.priority }
            : {}),
          ...(input.starterTask.deadline !== undefined
            ? { deadline: input.starterTask.deadline }
            : {}),
          requiresApproval: input.starterTask.requiresApproval ?? false,
          isRequired: true,
          order: 0,
        };

        const children: GoalTreeInput[] = input.starterMilestone
          ? [
              {
                id: taskParentId,
                goalId,
                parentId: mainGoalNodeId,
                kind: 'milestone',
                title: input.starterMilestone.title,
                ...(input.starterMilestone.description !== undefined
                  ? { description: input.starterMilestone.description }
                  : {}),
                ...(input.starterMilestone.priority !== undefined
                  ? { priority: input.starterMilestone.priority }
                  : {}),
                ...(input.starterMilestone.deadline !== undefined
                  ? { deadline: input.starterMilestone.deadline }
                  : {}),
                requiresApproval: input.starterMilestone.requiresApproval ?? false,
                isRequired: true,
                order: 0,
                children: [starterTaskInput],
              },
            ]
          : [starterTaskInput];

        const treeInput: GoalTreeInput = {
          id: mainGoalNodeId,
          goalId,
          parentId: null,
          kind: 'main_goal',
          title: input.title,
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.deadline !== undefined ? { deadline: input.deadline } : {}),
          requiresApproval: input.requiresApproval ?? false,
          order: 0,
          children,
        };

        const engineRes = createGoalGraph([treeInput]);
        if (!engineRes.ok) {
          setState({ ...state, isMutating: false });
          return engineRes;
        }

        const persistRes = await repository.saveGoalGraph({
          graph: engineRes.graph,
          isSample: false,
          mode: 'create',
          activate: true,
        });
        if (!persistRes.ok) {
          recordRepositoryFailure(persistRes.error);
          return { ok: false, error: persistRes.error };
        }

        applySuccessSnapshot(persistRes.data);

        if (isCloudEnabled) {
          const mut: PendingMutation = {
            id: createMutationId(),
            idempotencyKey: createMutationId(),
            goalId,
            createdAt: new Date().toISOString(),
            kind: 'create_main_goal',
            input: { ...input, goalId },
          };
          const outbox = [...(await readOutboxQueue(kvDriver, outboxKey)), mut];
          await writeOutboxQueue(kvDriver, outboxKey, outbox);
          setState({ ...state, pendingMutationCount: outbox.length, syncStatus: 'pending_sync' });
          const syncRes = await flushOutboxLocked();
          if (!syncRes.ok && syncRes.error && syncRes.error.code !== 'UNAUTHORIZED') {
            return { ok: false, error: syncRes.error, issues: syncRes.issues };
          }
        }

        return { ok: true, goalId, graph: state.goalsById[goalId] ?? engineRes.graph };
      }),

    deleteMainGoal: (goalId) =>
      enqueue(async () => {
        if (state.corruptStorageDetected) {
          return {
            ok: false,
            error: {
              code: 'STORAGE_CORRUPT',
              message:
                'Workspace cannot delete goals while corrupted stored data remains unrecovered.',
              goalId,
            },
          };
        }

        const hydrationCheck = await ensureHydrated();
        if (!hydrationCheck.ok) {
          return { ok: false, error: hydrationCheck.error };
        }

        const expectedRevision = state.goalRevisions[goalId];
        setState({ ...state, isMutating: true, storageError: null });
        const persistRes = await repository.deleteGoalGraph(goalId);
        if (!persistRes.ok) {
          recordRepositoryFailure(persistRes.error);
          return { ok: false, error: persistRes.error };
        }

        applySuccessSnapshot(persistRes.data);

        if (isCloudEnabled) {
          const mut: PendingMutation = {
            id: createMutationId(),
            idempotencyKey: createMutationId(),
            goalId,
            expectedRevision,
            createdAt: new Date().toISOString(),
            kind: 'delete_main_goal',
          };
          const outbox = [...(await readOutboxQueue(kvDriver, outboxKey)), mut];
          await writeOutboxQueue(kvDriver, outboxKey, outbox);
          setState({ ...state, pendingMutationCount: outbox.length, syncStatus: 'pending_sync' });
          await flushOutboxLocked();
        }

        return {
          ok: true,
          deletedGoalId: goalId,
          activeGoalId: state.activeGoalId,
        };
      }),

    setActiveGoal: (goalId) =>
      enqueue(async () => {
        if (state.corruptStorageDetected) {
          return {
            ok: false,
            error: {
              code: 'STORAGE_CORRUPT',
              message:
                'Workspace cannot switch active goal while corrupted stored data remains unrecovered.',
            },
          };
        }

        const hydrationCheck = await ensureHydrated();
        if (!hydrationCheck.ok) {
          return { ok: false, error: hydrationCheck.error };
        }

        const res = await repository.setActiveGoalId(goalId);
        if (!res.ok) {
          recordRepositoryFailure(res.error);
          return res;
        }

        applySuccessSnapshot(res.data);
        if (isCloudEnabled && cloudOptions) {
          const token = await cloudOptions.getAccessToken();
          if (token) {
            void cloudOptions.apiClient.setActiveGoal(token, goalId);
          }
        }
        return res;
      }),

    executeLifecycleAction: (goalId, nodeId, action, rejectionReason) =>
      runExistingGoalMutation(
        goalId,
        (graph) => executeGoalEngineAction(graph, nodeId, action, rejectionReason),
        (expectedRevision) => ({
          id: createMutationId(),
          idempotencyKey: createMutationId(),
          goalId,
          expectedRevision,
          createdAt: new Date().toISOString(),
          kind: 'execute_action',
          nodeId,
          action,
          ...(rejectionReason !== undefined ? { rejectionReason } : {}),
        }),
      ),

    addGoalNode: (goalId, input) => {
      if (input && typeof input === 'object' && input.goalId !== goalId) {
        return Promise.resolve({
          ok: false,
          error: {
            code: 'CROSS_GOAL_DEPENDENCY',
            message: `Cannot add node for goal "${String(input.goalId)}" into goal "${goalId}".`,
            goalId,
          },
        });
      }
      return runExistingGoalMutation(
        goalId,
        (graph) => addNode(graph, input),
        (expectedRevision) => ({
          id: createMutationId(),
          idempotencyKey: createMutationId(),
          goalId,
          expectedRevision,
          createdAt: new Date().toISOString(),
          kind: 'add_node',
          input,
        }),
      );
    },

    addGoalSubtree: (goalId, parentId, subtree) => {
      if (subtree && typeof subtree === 'object' && subtree.goalId !== goalId) {
        return Promise.resolve({
          ok: false,
          error: {
            code: 'CROSS_GOAL_DEPENDENCY',
            message: `Cannot add subtree for goal "${String(subtree.goalId)}" into goal "${goalId}".`,
            goalId,
          },
        });
      }
      return runExistingGoalMutation(
        goalId,
        (graph) => addSubtree(graph, parentId, subtree),
        (expectedRevision) => ({
          id: createMutationId(),
          idempotencyKey: createMutationId(),
          goalId,
          expectedRevision,
          createdAt: new Date().toISOString(),
          kind: 'add_subtree',
          parentId,
          subtree,
        }),
      );
    },

    updateGoalNode: (goalId, nodeId, patch) =>
      runExistingGoalMutation(
        goalId,
        (graph) => updateNode(graph, nodeId, patch),
        (expectedRevision) => ({
          id: createMutationId(),
          idempotencyKey: createMutationId(),
          goalId,
          expectedRevision,
          createdAt: new Date().toISOString(),
          kind: 'update_node',
          nodeId,
          patch,
        }),
      ),

    deleteGoalNode: (goalId, nodeId, options) =>
      runExistingGoalMutation(
        goalId,
        (graph) => deleteNode(graph, nodeId, options),
        (expectedRevision) => ({
          id: createMutationId(),
          idempotencyKey: createMutationId(),
          goalId,
          expectedRevision,
          createdAt: new Date().toISOString(),
          kind: 'delete_node',
          nodeId,
          options: options ?? {},
        }),
      ),

    addGoalPrerequisite: (goalId, nodeId, prerequisiteId) =>
      runExistingGoalMutation(
        goalId,
        (graph) => addPrerequisite(graph, nodeId, prerequisiteId),
        (expectedRevision) => ({
          id: createMutationId(),
          idempotencyKey: createMutationId(),
          goalId,
          expectedRevision,
          createdAt: new Date().toISOString(),
          kind: 'add_prerequisite',
          nodeId,
          prerequisiteId,
        }),
      ),

    removeGoalPrerequisite: (goalId, nodeId, prerequisiteId) =>
      runExistingGoalMutation(
        goalId,
        (graph) => removePrerequisite(graph, nodeId, prerequisiteId),
        (expectedRevision) => ({
          id: createMutationId(),
          idempotencyKey: createMutationId(),
          goalId,
          expectedRevision,
          createdAt: new Date().toISOString(),
          kind: 'remove_prerequisite',
          nodeId,
          prerequisiteId,
        }),
      ),

    seedSampleGoal: () =>
      enqueue(async () => {
        if (state.corruptStorageDetected) {
          return corruptBlockedResult();
        }

        const hydrationCheck = await ensureHydrated();
        if (!hydrationCheck.ok) {
          return { ok: false, error: hydrationCheck.error };
        }

        setState({ ...state, isMutating: true, storageError: null });
        const sampleGraph = createUniqueSampleGoalGraph(
          state.goalOrder,
          collectAllWorkspaceNodeIds(state.goalsById),
        );
        const sampleGoalId = sampleGraph.nodes[sampleGraph.mainGoalIds[0]].goalId;

        const persistRes = await repository.saveGoalGraph({
          graph: sampleGraph,
          isSample: true,
          mode: 'create',
          activate: true,
        });
        if (!persistRes.ok) {
          recordRepositoryFailure(persistRes.error);
          return { ok: false, error: persistRes.error };
        }

        applySuccessSnapshot(persistRes.data);

        if (isCloudEnabled) {
          const mut: PendingMutation = {
            id: createMutationId(),
            idempotencyKey: createMutationId(),
            goalId: sampleGoalId,
            createdAt: new Date().toISOString(),
            kind: 'seed_demo_goal',
          };
          const outbox = [...(await readOutboxQueue(kvDriver, outboxKey)), mut];
          await writeOutboxQueue(kvDriver, outboxKey, outbox);
          setState({ ...state, pendingMutationCount: outbox.length, syncStatus: 'pending_sync' });
          await flushOutboxLocked();
        }

        return { ok: true, goalId: sampleGoalId, graph: state.goalsById[sampleGoalId] ?? sampleGraph };
      }),

    clearCorruptWorkspace: () =>
      enqueue(async () => {
        setState({ ...state, isMutating: true });
        const res = await repository.clearCorruptWorkspace();
        if (!res.ok) {
          recordRepositoryFailure(res.error);
          return res;
        }

        applySuccessSnapshot(res.data);
        return res;
      }),
  };
}
