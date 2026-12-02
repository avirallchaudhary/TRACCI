import type { DeleteNodeOptions, UpdateNodePatch } from '@tracci/goal-engine';
import type {
  EngineAction,
  GoalGraph,
  GoalId,
  GoalNodeInput,
  GoalTreeInput,
  NodeId,
  ValidationIssue,
} from '@tracci/shared-types';
import type { CreateMainGoalInput } from '../state/workspaceStore.ts';

export interface CloudWorkspacePayload {
  schemaVersion: number;
  goalsById: Record<GoalId, GoalGraph>;
  goalOrder: GoalId[];
  sampleGoalIds: GoalId[];
  activeGoalId: GoalId | null;
  workspaceRevision: number;
  goalRevisions: Record<GoalId, number>;
  updatedAt: string;
}

export interface CloudProfilePayload {
  userId: string;
  email: string | null;
  displayName: string | null;
  onboardingCompleted: boolean;
  themePreference: 'dark' | 'light' | 'system';
  createdAt: string;
  updatedAt: string;
}

export interface AuditEventItem {
  id: string;
  goalId: GoalId;
  nodeId: NodeId | null;
  eventType: string;
  actorUserId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface CloudMigrationConflict {
  goalId: GoalId;
  serverRevision?: number;
  reason: string;
}

export interface CloudMigrationResult {
  importedGoalIds: GoalId[];
  skippedGoalIds: GoalId[];
  conflicts: CloudMigrationConflict[];
  workspace: CloudWorkspacePayload;
}

export interface ApiClientError {
  status: number;
  code: string;
  message: string;
  nodeId?: NodeId;
  goalId?: GoalId;
  serverRevision?: number;
  issues?: readonly ValidationIssue[];
  isNetworkError: boolean;
  isUnauthorized: boolean;
  isConflict: boolean;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiClientError };

export interface TracciApiClient {
  isConfigured(): boolean;
  getProfile(accessToken: string): Promise<ApiResult<CloudProfilePayload>>;
  updateProfile(
    accessToken: string,
    patch: {
      displayName?: string;
      onboardingCompleted?: boolean;
      themePreference?: 'dark' | 'light' | 'system';
    },
  ): Promise<ApiResult<CloudProfilePayload>>;
  deleteAccount(accessToken: string, confirmation: string): Promise<ApiResult<{ deletedUserId: string }>>;
  getWorkspace(accessToken: string): Promise<ApiResult<CloudWorkspacePayload>>;
  setActiveGoal(accessToken: string, goalId: GoalId | null): Promise<ApiResult<CloudWorkspacePayload>>;
  migrateWorkspace(
    accessToken: string,
    snapshot: {
      goalsById: Readonly<Record<GoalId, GoalGraph>>;
      goalOrder: readonly GoalId[];
      sampleGoalIds: readonly GoalId[];
      activeGoalId: GoalId | null;
    },
  ): Promise<ApiResult<CloudMigrationResult>>;
  createMainGoal(
    accessToken: string,
    input: CreateMainGoalInput,
    idempotencyKey?: string,
  ): Promise<ApiResult<{ goalId: GoalId; graph: GoalGraph; workspace: CloudWorkspacePayload }>>;
  seedDemoGoal(
    accessToken: string,
    idempotencyKey?: string,
  ): Promise<ApiResult<{ goalId: GoalId; graph: GoalGraph; workspace: CloudWorkspacePayload }>>;
  deleteMainGoal(
    accessToken: string,
    goalId: GoalId,
    expectedRevision?: number,
  ): Promise<ApiResult<{ deletedGoalId: GoalId; activeGoalId: GoalId | null; workspace: CloudWorkspacePayload }>>;
  addNode(
    accessToken: string,
    goalId: GoalId,
    input: GoalNodeInput,
    expectedRevision?: number,
    idempotencyKey?: string,
  ): Promise<ApiResult<{ goalId: GoalId; graph: GoalGraph; workspace: CloudWorkspacePayload }>>;
  addSubtree(
    accessToken: string,
    goalId: GoalId,
    parentId: NodeId,
    subtree: GoalTreeInput,
    expectedRevision?: number,
    idempotencyKey?: string,
  ): Promise<ApiResult<{ goalId: GoalId; graph: GoalGraph; workspace: CloudWorkspacePayload }>>;
  updateNode(
    accessToken: string,
    goalId: GoalId,
    nodeId: NodeId,
    patch: UpdateNodePatch,
    expectedRevision?: number,
    idempotencyKey?: string,
  ): Promise<ApiResult<{ goalId: GoalId; graph: GoalGraph; workspace: CloudWorkspacePayload }>>;
  deleteNode(
    accessToken: string,
    goalId: GoalId,
    nodeId: NodeId,
    options: DeleteNodeOptions,
    expectedRevision?: number,
    idempotencyKey?: string,
  ): Promise<ApiResult<{ goalId: GoalId; graph: GoalGraph; workspace: CloudWorkspacePayload }>>;
  addPrerequisite(
    accessToken: string,
    goalId: GoalId,
    nodeId: NodeId,
    prerequisiteId: NodeId,
    expectedRevision?: number,
    idempotencyKey?: string,
  ): Promise<ApiResult<{ goalId: GoalId; graph: GoalGraph; workspace: CloudWorkspacePayload }>>;
  removePrerequisite(
    accessToken: string,
    goalId: GoalId,
    nodeId: NodeId,
    prerequisiteId: NodeId,
    expectedRevision?: number,
  ): Promise<ApiResult<{ goalId: GoalId; graph: GoalGraph; workspace: CloudWorkspacePayload }>>;
  executeNodeAction(
    accessToken: string,
    goalId: GoalId,
    nodeId: NodeId,
    action: EngineAction,
    rejectionReason?: string,
    expectedRevision?: number,
    idempotencyKey?: string,
  ): Promise<ApiResult<{ goalId: GoalId; graph: GoalGraph; workspace: CloudWorkspacePayload }>>;
  listAuditEvents(
    accessToken: string,
    goalId?: GoalId,
    limit?: number,
  ): Promise<ApiResult<AuditEventItem[]>>;
  submitFeedback(
    accessToken: string,
    payload: {
      category: 'bug' | 'feature' | 'feedback' | 'security';
      subject: string;
      description: string;
      appVersion?: string;
      platform?: string;
    },
    idempotencyKey?: string,
  ): Promise<ApiResult<{ id: string }>>;
}

export function createTracciApiClient(options: {
  baseUrl: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  onUnauthorized?: () => void;
}): TracciApiClient {
  const baseUrl = options.baseUrl?.replace(/\/+$/, '') ?? null;
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15000;

  const isConfigured = (): boolean => Boolean(baseUrl);

  async function request<T>(
    method: string,
    path: string,
    accessToken: string,
    body?: unknown,
    idempotencyKey?: string,
  ): Promise<ApiResult<T>> {
    if (!baseUrl) {
      return {
        ok: false,
        error: {
          status: 0,
          code: 'API_NOT_CONFIGURED',
          message: 'Cloud API URL is not configured in this build.',
          isNetworkError: true,
          isUnauthorized: false,
          isConflict: false,
        },
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetchFn(`${baseUrl}${path}`, {
        method,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });

      const rawText = await resp.text();
      let parsed: Record<string, unknown> = {};
      if (rawText.trim().length > 0) {
        try {
          const decoded: unknown = JSON.parse(rawText);
          if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
            parsed = decoded as Record<string, unknown>;
          }
        } catch {
          parsed = {};
        }
      }

      if (!resp.ok) {
        const errObj =
          parsed.error && typeof parsed.error === 'object'
            ? (parsed.error as Record<string, unknown>)
            : {};
        const isUnauthorized = resp.status === 401;
        if (isUnauthorized) {
          options.onUnauthorized?.();
        }
        return {
          ok: false,
          error: {
            status: resp.status,
            code: typeof errObj.code === 'string' ? errObj.code : `HTTP_${resp.status}`,
            message:
              typeof errObj.message === 'string'
                ? errObj.message
                : `Server request failed with status ${resp.status}.`,
            ...(typeof errObj.nodeId === 'string' ? { nodeId: errObj.nodeId } : {}),
            ...(typeof errObj.goalId === 'string' ? { goalId: errObj.goalId } : {}),
            ...(typeof parsed.serverRevision === 'number'
              ? { serverRevision: parsed.serverRevision }
              : {}),
            ...(Array.isArray(parsed.issues)
              ? { issues: parsed.issues as ValidationIssue[] }
              : {}),
            isNetworkError: resp.status >= 502 && resp.status <= 504,
            isUnauthorized,
            isConflict: resp.status === 409,
          },
        };
      }

      return { ok: true, data: parsed as unknown as T };
    } catch {
      return {
        ok: false,
        error: {
          status: 0,
          code: 'NETWORK_ERROR',
          message: 'Network unavailable or request timed out. Changes are kept locally for sync.',
          isNetworkError: true,
          isUnauthorized: false,
          isConflict: false,
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    isConfigured,

    getProfile: (accessToken) => request<CloudProfilePayload>('GET', '/api/v1/me', accessToken),

    updateProfile: (accessToken, patch) =>
      request<CloudProfilePayload>('PATCH', '/api/v1/me', accessToken, patch),

    deleteAccount: (accessToken, confirmation) =>
      request<{ deletedUserId: string }>('POST', '/api/v1/account/delete', accessToken, {
        confirmation,
      }),

    async getWorkspace(accessToken) {
      const res = await request<{ workspace: CloudWorkspacePayload }>('GET', '/api/v1/workspace', accessToken);
      return res.ok ? { ok: true, data: res.data.workspace } : res;
    },

    async setActiveGoal(accessToken, goalId) {
      const res = await request<{ workspace: CloudWorkspacePayload }>(
        'PUT',
        '/api/v1/workspace/active-goal',
        accessToken,
        { goalId },
      );
      return res.ok ? { ok: true, data: res.data.workspace } : res;
    },

    migrateWorkspace: (accessToken, snapshot) =>
      request<CloudMigrationResult>('POST', '/api/v1/workspace/migrate', accessToken, snapshot),

    createMainGoal: (accessToken, input, idempotencyKey) =>
      request('POST', '/api/v1/goals', accessToken, input, idempotencyKey),

    seedDemoGoal: (accessToken, idempotencyKey) =>
      request('POST', '/api/v1/goals/seed-demo', accessToken, {}, idempotencyKey),

    deleteMainGoal: (accessToken, goalId, expectedRevision) => {
      const q =
        typeof expectedRevision === 'number'
          ? `?expectedRevision=${encodeURIComponent(String(expectedRevision))}`
          : '';
      return request('DELETE', `/api/v1/goals/${encodeURIComponent(goalId)}${q}`, accessToken);
    },

    addNode: (accessToken, goalId, input, expectedRevision, idempotencyKey) =>
      request(
        'POST',
        `/api/v1/goals/${encodeURIComponent(goalId)}/nodes`,
        accessToken,
        { input, ...(typeof expectedRevision === 'number' ? { expectedRevision } : {}) },
        idempotencyKey,
      ),

    addSubtree: (accessToken, goalId, parentId, subtree, expectedRevision, idempotencyKey) =>
      request(
        'POST',
        `/api/v1/goals/${encodeURIComponent(goalId)}/subtrees`,
        accessToken,
        {
          parentId,
          subtree,
          ...(typeof expectedRevision === 'number' ? { expectedRevision } : {}),
        },
        idempotencyKey,
      ),

    updateNode: (accessToken, goalId, nodeId, patch, expectedRevision, idempotencyKey) =>
      request(
        'PATCH',
        `/api/v1/goals/${encodeURIComponent(goalId)}/nodes/${encodeURIComponent(nodeId)}`,
        accessToken,
        { patch, ...(typeof expectedRevision === 'number' ? { expectedRevision } : {}) },
        idempotencyKey,
      ),

    deleteNode: (accessToken, goalId, nodeId, options, expectedRevision, idempotencyKey) =>
      request(
        'POST',
        `/api/v1/goals/${encodeURIComponent(goalId)}/nodes/${encodeURIComponent(nodeId)}/delete`,
        accessToken,
        { options, ...(typeof expectedRevision === 'number' ? { expectedRevision } : {}) },
        idempotencyKey,
      ),

    addPrerequisite: (accessToken, goalId, nodeId, prerequisiteId, expectedRevision, idempotencyKey) =>
      request(
        'POST',
        `/api/v1/goals/${encodeURIComponent(goalId)}/nodes/${encodeURIComponent(nodeId)}/prerequisites`,
        accessToken,
        {
          prerequisiteId,
          ...(typeof expectedRevision === 'number' ? { expectedRevision } : {}),
        },
        idempotencyKey,
      ),

    removePrerequisite: (accessToken, goalId, nodeId, prerequisiteId, expectedRevision) => {
      const q =
        typeof expectedRevision === 'number'
          ? `?expectedRevision=${encodeURIComponent(String(expectedRevision))}`
          : '';
      return request(
        'DELETE',
        `/api/v1/goals/${encodeURIComponent(goalId)}/nodes/${encodeURIComponent(nodeId)}/prerequisites/${encodeURIComponent(prerequisiteId)}${q}`,
        accessToken,
      );
    },

    executeNodeAction: (
      accessToken,
      goalId,
      nodeId,
      action,
      rejectionReason,
      expectedRevision,
      idempotencyKey,
    ) =>
      request(
        'POST',
        `/api/v1/goals/${encodeURIComponent(goalId)}/nodes/${encodeURIComponent(nodeId)}/actions`,
        accessToken,
        {
          action,
          ...(rejectionReason !== undefined ? { rejectionReason } : {}),
          ...(typeof expectedRevision === 'number' ? { expectedRevision } : {}),
        },
        idempotencyKey,
      ),

    async listAuditEvents(accessToken, goalId, limit = 50) {
      const path = goalId
        ? `/api/v1/goals/${encodeURIComponent(goalId)}/audit?limit=${limit}`
        : `/api/v1/audit?limit=${limit}`;
      const res = await request<{ events: AuditEventItem[] }>('GET', path, accessToken);
      return res.ok ? { ok: true, data: res.data.events ?? [] } : res;
    },

    async submitFeedback(accessToken, payload, idempotencyKey) {
      const res = await request<{ feedback: { id: string } }>(
        'POST',
        '/api/v1/feedback',
        accessToken,
        payload,
        idempotencyKey,
      );
      return res.ok ? { ok: true, data: { id: res.data.feedback.id } } : res;
    },
  };
}
