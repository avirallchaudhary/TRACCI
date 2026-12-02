import type {
  GoalGraph,
  GoalId,
  ValidationIssue,
} from '@tracci/shared-types';
import { validateGoalGraph } from '@tracci/validation';

export const WORKSPACE_STORAGE_KEY = 'tracci.workspace.v1';
export const WORKSPACE_SCHEMA_VERSION = 1 as const;

export type RepositoryErrorCode =
  | 'STORAGE_UNAVAILABLE'
  | 'STORAGE_READ_FAILED'
  | 'STORAGE_WRITE_FAILED'
  | 'STORAGE_CORRUPT'
  | 'VALIDATION_FAILED'
  | 'DUPLICATE_GOAL_ID'
  | 'GOAL_NOT_FOUND'
  | 'INVALID_GOAL_GRAPH';

export interface RepositoryError {
  code: RepositoryErrorCode;
  message: string;
  goalId?: GoalId;
  issues?: readonly ValidationIssue[];
}

export type RepositoryResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: RepositoryError };

/** Read-only workspace state returned by repository operations. */
export interface WorkspaceSnapshot {
  goalsById: Readonly<Record<GoalId, GoalGraph>>;
  goalOrder: readonly GoalId[];
  sampleGoalIds: readonly GoalId[];
  activeGoalId: GoalId | null;
}

export interface SaveGoalGraphInput {
  graph: GoalGraph;
  isSample?: boolean;
  /** 'create' rejects duplicate goalIds; 'upsert' inserts or replaces an existing goalId. */
  mode?: 'create' | 'upsert';
  /** When true, promotes the saved goal to activeGoalId. */
  activate?: boolean;
}

/** Platform-agnostic async persistence boundary (replaceable by FastAPI/Supabase later). */
export interface GoalRepository {
  readonly adapterName: string;
  loadWorkspace(): Promise<RepositoryResult<WorkspaceSnapshot>>;
  saveGoalGraph(input: SaveGoalGraphInput): Promise<RepositoryResult<WorkspaceSnapshot>>;
  deleteGoalGraph(goalId: GoalId): Promise<RepositoryResult<WorkspaceSnapshot>>;
  setActiveGoalId(goalId: GoalId | null): Promise<RepositoryResult<WorkspaceSnapshot>>;
  clearCorruptWorkspace(): Promise<RepositoryResult<WorkspaceSnapshot>>;
  replaceWorkspaceSnapshot?(
    snapshot: WorkspaceSnapshot,
  ): Promise<RepositoryResult<WorkspaceSnapshot>>;
}

export interface AsyncKeyValueDriver {
  getItem(key: string): Promise<string | null> | string | null;
  setItem(key: string, value: string): Promise<void> | void;
  removeItem(key: string): Promise<void> | void;
}

interface PersistedWorkspaceEnvelope {
  version: typeof WORKSPACE_SCHEMA_VERSION;
  goalOrder: readonly GoalId[];
  sampleGoalIds: readonly GoalId[];
  activeGoalId: GoalId | null;
  goalsById: Readonly<Record<GoalId, GoalGraph>>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function setOwnEntry<T>(record: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function cloneGoalGraphRecord(
  goalsById: Readonly<Record<GoalId, GoalGraph>>,
  excludeGoalId?: GoalId,
): Record<GoalId, GoalGraph> {
  const copy: Record<GoalId, GoalGraph> = {};
  for (const [goalId, graph] of Object.entries(goalsById)) {
    if (excludeGoalId !== undefined && goalId === excludeGoalId) {
      continue;
    }
    setOwnEntry(copy, goalId, graph);
  }
  return copy;
}

export function createEmptyWorkspaceSnapshot(): WorkspaceSnapshot {
  return {
    goalsById: {},
    goalOrder: [],
    sampleGoalIds: [],
    activeGoalId: null,
  };
}

/**
 * Resolves `candidateActiveGoalId` deterministically against existing goals,
 * falling back to the first ordered goal (or `null` when empty).
 */
export function resolveActiveGoalId(
  candidateActiveGoalId: unknown,
  goalOrder: readonly GoalId[],
  goalsById: Readonly<Record<GoalId, GoalGraph>>,
): GoalId | null {
  if (
    typeof candidateActiveGoalId === 'string' &&
    candidateActiveGoalId.trim().length > 0 &&
    hasOwn(goalsById, candidateActiveGoalId)
  ) {
    return candidateActiveGoalId;
  }

  for (const goalId of goalOrder) {
    if (hasOwn(goalsById, goalId)) {
      return goalId;
    }
  }
  return null;
}

function extractValidatedSingleGoalId(
  graph: GoalGraph,
): RepositoryResult<GoalId> {
  const validation = validateGoalGraph(graph);
  if (!validation.valid) {
    return {
      ok: false,
      error: {
        code: 'VALIDATION_FAILED',
        message:
          validation.issues[0]?.message ?? 'Goal graph failed validation.',
        issues: validation.issues,
      },
    };
  }

  if (graph.mainGoalIds.length !== 1) {
    return {
      ok: false,
      error: {
        code: 'INVALID_GOAL_GRAPH',
        message: `Each workspace entry must contain exactly one independent main goal (received ${graph.mainGoalIds.length}).`,
      },
    };
  }

  const rootNode = getOwnEntry(graph.nodes, graph.mainGoalIds[0]);
  if (!rootNode) {
    return {
      ok: false,
      error: {
        code: 'INVALID_GOAL_GRAPH',
        message: 'Main goal root node is missing from graph nodes.',
      },
    };
  }

  return { ok: true, data: rootNode.goalId };
}

function parseUniqueStringArray(
  value: unknown,
  fieldName: string,
): RepositoryResult<GoalId[]> {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      error: {
        code: 'STORAGE_CORRUPT',
        message: `Stored workspace field "${fieldName}" must be an array.`,
      },
    };
  }

  const seen = new Set<GoalId>();
  const result: GoalId[] = [];
  for (let i = 0; i < value.length; i++) {
    const entry = value[i];
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      return {
        ok: false,
        error: {
          code: 'STORAGE_CORRUPT',
          message: `Stored workspace ${fieldName}[${i}] must be a non-empty string.`,
        },
      };
    }
    if (seen.has(entry)) {
      return {
        ok: false,
        error: {
          code: 'STORAGE_CORRUPT',
          message: `Stored workspace "${fieldName}" contains duplicate goalId "${entry}".`,
          goalId: entry,
        },
      };
    }
    seen.add(entry);
    result.push(entry);
  }

  return { ok: true, data: result };
}

function parseAndValidateEnvelope(rawText: string): RepositoryResult<WorkspaceSnapshot> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    return {
      ok: false,
      error: {
        code: 'STORAGE_CORRUPT',
        message:
          error instanceof Error
            ? `Stored workspace JSON is corrupted: ${error.message}`
            : 'Stored workspace JSON is corrupted.',
      },
    };
  }

  if (!isPlainRecord(parsed) || parsed.version !== WORKSPACE_SCHEMA_VERSION) {
    return {
      ok: false,
      error: {
        code: 'STORAGE_CORRUPT',
        message: 'Stored workspace payload has an invalid or unsupported schema version.',
      },
    };
  }

  const orderResult = parseUniqueStringArray(parsed.goalOrder, 'goalOrder');
  if (!orderResult.ok) {
    return orderResult;
  }
  const sampleResult = parseUniqueStringArray(parsed.sampleGoalIds, 'sampleGoalIds');
  if (!sampleResult.ok) {
    return sampleResult;
  }
  if (!isPlainRecord(parsed.goalsById)) {
    return {
      ok: false,
      error: {
        code: 'STORAGE_CORRUPT',
        message: 'Stored workspace field "goalsById" must be a non-null record object.',
      },
    };
  }

  const rawGoals = parsed.goalsById;
  const orderSet = new Set<GoalId>(orderResult.data);
  const validatedGoals: Record<GoalId, GoalGraph> = {};

  for (const goalId of orderResult.data) {
    const rawGraph = getOwnEntry(rawGoals, goalId) as unknown;
    if (rawGraph === undefined) {
      return {
        ok: false,
        error: {
          code: 'STORAGE_CORRUPT',
          message: `Stored workspace references goal "${goalId}" in goalOrder without matching graph data.`,
          goalId,
        },
      };
    }

    const graph = rawGraph as GoalGraph;
    const singleGoalCheck = extractValidatedSingleGoalId(graph);
    if (!singleGoalCheck.ok) {
      return {
        ok: false,
        error: {
          ...singleGoalCheck.error,
          goalId,
        },
      };
    }

    if (singleGoalCheck.data !== goalId) {
      return {
        ok: false,
        error: {
          code: 'STORAGE_CORRUPT',
          message: `Stored graph key "${goalId}" does not match root goalId "${singleGoalCheck.data}".`,
          goalId,
        },
      };
    }

    setOwnEntry(validatedGoals, goalId, graph);
  }

  for (const extraKey of Object.keys(rawGoals)) {
    if (!orderSet.has(extraKey)) {
      return {
        ok: false,
        error: {
          code: 'STORAGE_CORRUPT',
          message: `Stored workspace contains unindexed goal "${extraKey}" outside goalOrder.`,
          goalId: extraKey,
        },
      };
    }
  }

  for (const sampleId of sampleResult.data) {
    if (!orderSet.has(sampleId)) {
      return {
        ok: false,
        error: {
          code: 'STORAGE_CORRUPT',
          message: `Stored workspace lists sampleGoalId "${sampleId}" missing from goalOrder.`,
          goalId: sampleId,
        },
      };
    }
  }

  // Deterministic validated fallback for deleted or invalid activeGoalId.
  const activeGoalId = resolveActiveGoalId(
    parsed.activeGoalId,
    orderResult.data,
    validatedGoals,
  );

  return {
    ok: true,
    data: {
      goalsById: validatedGoals,
      goalOrder: orderResult.data,
      sampleGoalIds: sampleResult.data,
      activeGoalId,
    },
  };
}

/**
 * Serializes workspace persistence operations FIFO over an async key-value driver,
 * preserving corrupt storage untouched until `clearCorruptWorkspace()` is explicitly called.
 */
export class KeyValueGoalRepository implements GoalRepository {
  readonly adapterName: string;
  private readonly driver: AsyncKeyValueDriver | null;
  private readonly storageKey: string;
  private operationQueue: Promise<void> = Promise.resolve();
  private corruptDetected = false;

  constructor(
    adapterName: string,
    driver: AsyncKeyValueDriver | null,
    storageKey = WORKSPACE_STORAGE_KEY,
  ) {
    this.adapterName = adapterName;
    this.driver = driver;
    this.storageKey = storageKey;
  }

  private enqueue<T>(task: () => Promise<RepositoryResult<T>>): Promise<RepositoryResult<T>> {
    const run = this.operationQueue.then(task, task);
    this.operationQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async readSnapshotDirect(): Promise<RepositoryResult<WorkspaceSnapshot>> {
    if (!this.driver) {
      return {
        ok: false,
        error: {
          code: 'STORAGE_UNAVAILABLE',
          message: `${this.adapterName} storage driver is unavailable in this environment.`,
        },
      };
    }

    let rawText: string | null;
    try {
      rawText = await this.driver.getItem(this.storageKey);
    } catch (error) {
      return {
        ok: false,
        error: {
          code: 'STORAGE_READ_FAILED',
          message:
            error instanceof Error
              ? `Failed to read stored workspace: ${error.message}`
              : 'Failed to read stored workspace.',
        },
      };
    }

    if (rawText === null) {
      this.corruptDetected = false;
      return { ok: true, data: createEmptyWorkspaceSnapshot() };
    }

    const parsed = parseAndValidateEnvelope(rawText);
    if (!parsed.ok) {
      this.corruptDetected = true;
      return parsed;
    }

    this.corruptDetected = false;
    return parsed;
  }

  private async writeSnapshotDirect(
    snapshot: WorkspaceSnapshot,
  ): Promise<RepositoryResult<WorkspaceSnapshot>> {
    if (!this.driver) {
      return {
        ok: false,
        error: {
          code: 'STORAGE_UNAVAILABLE',
          message: `${this.adapterName} storage driver is unavailable in this environment.`,
        },
      };
    }

    const envelope: PersistedWorkspaceEnvelope = {
      version: WORKSPACE_SCHEMA_VERSION,
      goalOrder: snapshot.goalOrder,
      sampleGoalIds: snapshot.sampleGoalIds,
      activeGoalId: snapshot.activeGoalId,
      goalsById: snapshot.goalsById,
    };

    try {
      await this.driver.setItem(this.storageKey, JSON.stringify(envelope));
    } catch (error) {
      return {
        ok: false,
        error: {
          code: 'STORAGE_WRITE_FAILED',
          message:
            error instanceof Error
              ? `Failed to persist workspace: ${error.message}`
              : 'Failed to persist workspace.',
        },
      };
    }

    return { ok: true, data: snapshot };
  }

  private corruptLockError(): RepositoryResult<WorkspaceSnapshot> {
    return {
      ok: false,
      error: {
        code: 'STORAGE_CORRUPT',
        message:
          'Corrupted stored workspace data is preserved untouched. Call clearCorruptWorkspace() explicitly to recover.',
      },
    };
  }

  loadWorkspace(): Promise<RepositoryResult<WorkspaceSnapshot>> {
    return this.enqueue(() => this.readSnapshotDirect());
  }

  saveGoalGraph(input: SaveGoalGraphInput): Promise<RepositoryResult<WorkspaceSnapshot>> {
    return this.enqueue(async () => {
      if (this.corruptDetected) {
        return this.corruptLockError();
      }

      const singleGoalCheck = extractValidatedSingleGoalId(input.graph);
      if (!singleGoalCheck.ok) {
        return singleGoalCheck;
      }
      const goalId = singleGoalCheck.data;

      const currentRes = await this.readSnapshotDirect();
      if (!currentRes.ok) {
        return currentRes;
      }
      const current = currentRes.data;

      const exists = hasOwn(current.goalsById, goalId);
      if (input.mode === 'create' && exists) {
        return {
          ok: false,
          error: {
            code: 'DUPLICATE_GOAL_ID',
            message: `Goal "${goalId}" already exists in workspace.`,
            goalId,
          },
        };
      }

      const nextGoalsById = cloneGoalGraphRecord(current.goalsById);
      setOwnEntry(nextGoalsById, goalId, input.graph);

      const nextGoalOrder = exists ? [...current.goalOrder] : [...current.goalOrder, goalId];
      const nextSampleSet = new Set<GoalId>(current.sampleGoalIds);
      if (input.isSample === true) {
        nextSampleSet.add(goalId);
      } else if (input.isSample === false) {
        nextSampleSet.delete(goalId);
      }

      const nextActiveGoalId = input.activate
        ? goalId
        : resolveActiveGoalId(current.activeGoalId ?? goalId, nextGoalOrder, nextGoalsById);

      return this.writeSnapshotDirect({
        goalsById: nextGoalsById,
        goalOrder: nextGoalOrder,
        sampleGoalIds: [...nextSampleSet],
        activeGoalId: nextActiveGoalId,
      });
    });
  }

  deleteGoalGraph(goalId: GoalId): Promise<RepositoryResult<WorkspaceSnapshot>> {
    return this.enqueue(async () => {
      if (this.corruptDetected) {
        return this.corruptLockError();
      }

      const currentRes = await this.readSnapshotDirect();
      if (!currentRes.ok) {
        return currentRes;
      }
      const current = currentRes.data;

      if (!hasOwn(current.goalsById, goalId)) {
        return {
          ok: false,
          error: {
            code: 'GOAL_NOT_FOUND',
            message: `Goal "${goalId}" was not found in workspace.`,
            goalId,
          },
        };
      }

      const nextGoalsById = cloneGoalGraphRecord(current.goalsById, goalId);
      const nextGoalOrder = current.goalOrder.filter((id) => id !== goalId);
      const nextSampleGoalIds = current.sampleGoalIds.filter((id) => id !== goalId);
      const nextActiveGoalId =
        current.activeGoalId === goalId
          ? resolveActiveGoalId(null, nextGoalOrder, nextGoalsById)
          : resolveActiveGoalId(current.activeGoalId, nextGoalOrder, nextGoalsById);

      return this.writeSnapshotDirect({
        goalsById: nextGoalsById,
        goalOrder: nextGoalOrder,
        sampleGoalIds: nextSampleGoalIds,
        activeGoalId: nextActiveGoalId,
      });
    });
  }

  setActiveGoalId(goalId: GoalId | null): Promise<RepositoryResult<WorkspaceSnapshot>> {
    return this.enqueue(async () => {
      if (this.corruptDetected) {
        return this.corruptLockError();
      }

      const currentRes = await this.readSnapshotDirect();
      if (!currentRes.ok) {
        return currentRes;
      }
      const current = currentRes.data;

      if (goalId !== null && !hasOwn(current.goalsById, goalId)) {
        return {
          ok: false,
          error: {
            code: 'GOAL_NOT_FOUND',
            message: `Cannot activate missing goal "${goalId}".`,
            goalId,
          },
        };
      }

      return this.writeSnapshotDirect({
        ...current,
        activeGoalId: goalId,
      });
    });
  }

  clearCorruptWorkspace(): Promise<RepositoryResult<WorkspaceSnapshot>> {
    return this.enqueue(async () => {
      if (!this.driver) {
        return {
          ok: false,
          error: {
            code: 'STORAGE_UNAVAILABLE',
            message: `${this.adapterName} storage driver is unavailable in this environment.`,
          },
        };
      }

      try {
        await this.driver.removeItem(this.storageKey);
      } catch (error) {
        return {
          ok: false,
          error: {
            code: 'STORAGE_WRITE_FAILED',
            message:
              error instanceof Error
                ? `Failed to reset stored workspace: ${error.message}`
                : 'Failed to reset stored workspace.',
          },
        };
      }

      this.corruptDetected = false;
      return { ok: true, data: createEmptyWorkspaceSnapshot() };
    });
  }

  replaceWorkspaceSnapshot(
    snapshot: WorkspaceSnapshot,
  ): Promise<RepositoryResult<WorkspaceSnapshot>> {
    return this.enqueue(async () => {
      if (this.corruptDetected) {
        return this.corruptLockError();
      }
      const nextGoalsById: Record<GoalId, GoalGraph> = {};
      for (const [goalId, graph] of Object.entries(snapshot.goalsById)) {
        const singleCheck = extractValidatedSingleGoalId(graph);
        if (!singleCheck.ok) {
          return singleCheck;
        }
        if (singleCheck.data !== goalId) {
          return {
            ok: false,
            error: {
              code: 'INVALID_GOAL_GRAPH',
              message: `Server snapshot goal key "${goalId}" mismatches internal goalId "${singleCheck.data}".`,
              goalId,
            },
          };
        }
        setOwnEntry(nextGoalsById, goalId, graph);
      }

      const validOrder = snapshot.goalOrder.filter((id) => hasOwn(nextGoalsById, id));
      for (const id of Object.keys(nextGoalsById)) {
        if (!validOrder.includes(id)) {
          validOrder.push(id);
        }
      }
      const validSamples = snapshot.sampleGoalIds.filter((id) => hasOwn(nextGoalsById, id));
      const activeId = resolveActiveGoalId(snapshot.activeGoalId, validOrder, nextGoalsById);

      return this.writeSnapshotDirect({
        goalsById: nextGoalsById,
        goalOrder: validOrder,
        sampleGoalIds: validSamples,
        activeGoalId: activeId,
      });
    });
  }
}

export interface SyncStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Safely reads `globalThis.localStorage` without throwing or assuming browser globals
 * in SSR/Node build environments. Returns `null` when genuinely unavailable.
 */
export function getSafeWebLocalStorage(): SyncStorageLike | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
      return null;
    }
    const candidate = (globalThis as { localStorage?: unknown }).localStorage;
    if (
      !candidate ||
      typeof (candidate as SyncStorageLike).getItem !== 'function' ||
      typeof (candidate as SyncStorageLike).setItem !== 'function' ||
      typeof (candidate as SyncStorageLike).removeItem !== 'function'
    ) {
      return null;
    }
    return candidate as SyncStorageLike;
  } catch {
    return null;
  }
}

/** Browser `localStorage` repository adapter. */
export class WebStorageGoalRepository extends KeyValueGoalRepository {
  constructor(storage: SyncStorageLike | null = getSafeWebLocalStorage(), storageKey = WORKSPACE_STORAGE_KEY) {
    const driver: AsyncKeyValueDriver | null = storage
      ? {
          getItem: (key) => storage.getItem(key),
          setItem: (key, value) => storage.setItem(key, value),
          removeItem: (key) => storage.removeItem(key),
        }
      : null;
    super('WebStorageGoalRepository', driver, storageKey);
  }
}

/** React Native `AsyncStorage` repository adapter. */
export class NativeStorageGoalRepository extends KeyValueGoalRepository {
  constructor(storage: AsyncKeyValueDriver | null, storageKey = WORKSPACE_STORAGE_KEY) {
    super('NativeStorageGoalRepository', storage, storageKey);
  }
}

/** In-memory repository adapter for headless unit tests and genuine non-storage environments. */
export class MemoryGoalRepository extends KeyValueGoalRepository {
  private readonly store = new Map<string, string>();

  constructor(storageKey = WORKSPACE_STORAGE_KEY) {
    const mapRef = new Map<string, string>();
    super(
      'MemoryGoalRepository',
      {
        getItem: (key) => mapRef.get(key) ?? null,
        setItem: (key, value) => {
          mapRef.set(key, value);
        },
        removeItem: (key) => {
          mapRef.delete(key);
        },
      },
      storageKey,
    );
    this.store = mapRef;
  }

  /** Test helper to inspect raw serialized storage contents without auto-repairing. */
  getRawValue(key = WORKSPACE_STORAGE_KEY): string | null {
    return this.store.get(key) ?? null;
  }

  /** Test helper to inject corrupt or pre-existing raw payloads directly. */
  setRawValue(value: string, key = WORKSPACE_STORAGE_KEY): void {
    this.store.set(key, value);
  }
}
