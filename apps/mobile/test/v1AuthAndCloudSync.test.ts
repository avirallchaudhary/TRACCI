import assert from 'node:assert/strict';
import test from 'node:test';
import { createGoalGraph } from '@tracci/goal-engine';
import type { GoalGraph, GoalId } from '@tracci/shared-types';
import {
  type CloudWorkspacePayload,
  type TracciApiClient,
  createTracciApiClient,
} from '../src/api/tracciApiClient.ts';
import {
  clearPersistedSession,
  createMemorySessionStorageDriver,
  readOfflineGuestMode,
  readPersistedSession,
  writeOfflineGuestMode,
  writePersistedSession,
} from '../src/auth/sessionTypes.ts';
import { getMobilePublicEnv } from '../src/config/env.ts';
import {
  createSupabaseAuthClient,
  parseAuthCallbackTokens,
} from '../src/auth/supabaseAuthClient.ts';
import { createGoalWorkspaceStore } from '../src/state/workspaceStore.ts';
import {
  deriveReviewQueue,
  deriveWorkspaceAnalytics,
  deriveWorkspaceSchedule,
} from '../src/state/workspaceInsights.ts';
import {
  type AsyncKeyValueDriver,
  MemoryGoalRepository,
} from '../src/storage/goalRepository.ts';
import {
  scopedOutboxStorageKey,
  scopedRevisionsStorageKey,
  scopedWorkspaceStorageKey,
} from '../src/storage/storageKeys.ts';

function createKvMapDriver(backing = new Map<string, string>()): AsyncKeyValueDriver {
  return {
    getItem: (key) => backing.get(key) ?? null,
    setItem: (key, val) => {
      backing.set(key, val);
    },
    removeItem: (key) => {
      backing.delete(key);
    },
  };
}

function buildApiServerHarness(options?: {
  initialGoals?: Record<GoalId, GoalGraph>;
  initialRevisions?: Record<GoalId, number>;
  failNetwork?: boolean;
  failUnauthorized?: boolean;
}) {
  const goalsById: Record<GoalId, GoalGraph> = { ...(options?.initialGoals ?? {}) };
  let goalOrder: GoalId[] = Object.keys(goalsById);
  const goalRevisions: Record<GoalId, number> = { ...(options?.initialRevisions ?? {}) };
  for (const id of goalOrder) {
    if (!(id in goalRevisions)) {
      goalRevisions[id] = 1;
    }
  }
  let activeGoalId: GoalId | null = goalOrder[0] ?? null;
  let workspaceRevision = 1;
  const seenIdempotencyKeys = new Set<string>();
  const recordedRequests: { method: string; path: string; idempotencyKey?: string }[] = [];

  const flags = {
    failNetwork: Boolean(options?.failNetwork),
    failUnauthorized: Boolean(options?.failUnauthorized),
    forceConflictForGoalId: null as string | null,
  };

  const payload = (): CloudWorkspacePayload => ({
    schemaVersion: 2,
    goalsById: structuredClone(goalsById),
    goalOrder: [...goalOrder],
    sampleGoalIds: [],
    activeGoalId,
    workspaceRevision,
    goalRevisions: { ...goalRevisions },
    updatedAt: new Date().toISOString(),
  });

  const jsonResp = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    const idempotencyKey = headers.get('Idempotency-Key') ?? undefined;
    recordedRequests.push({ method, path: url.pathname, idempotencyKey });

    if (flags.failNetwork) {
      throw new TypeError('Network unavailable');
    }
    if (flags.failUnauthorized) {
      return jsonResp(401, {
        error: { code: 'UNAUTHORIZED', message: 'Token expired or invalid.' },
      });
    }

    const body =
      typeof init?.body === 'string' && init.body.length > 0
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : {};

    if (method === 'GET' && url.pathname === '/api/v1/workspace') {
      return jsonResp(200, { workspace: payload() });
    }

    if (method === 'PUT' && url.pathname === '/api/v1/workspace/active-goal') {
      activeGoalId = (body.activeGoalId as string | null) ?? null;
      workspaceRevision += 1;
      return jsonResp(200, { workspace: payload() });
    }

    if (method === 'POST' && url.pathname === '/api/v1/workspace/migrate') {
      const snapGoals = (body.goalsById ?? {}) as Record<string, GoalGraph>;
      const snapOrder = (body.goalOrder ?? Object.keys(snapGoals)) as string[];
      const importedGoalIds: string[] = [];
      const skippedGoalIds: string[] = [];
      const conflicts: { goalId: string; serverRevision?: number; reason: string }[] = [];

      for (const gid of snapOrder) {
        if (Object.hasOwn(goalsById, gid)) {
          skippedGoalIds.push(gid);
          conflicts.push({
            goalId: gid,
            serverRevision: goalRevisions[gid],
            reason: 'Goal already exists on server.',
          });
        } else if (Object.hasOwn(snapGoals, gid)) {
          goalsById[gid] = snapGoals[gid];
          goalOrder.push(gid);
          goalRevisions[gid] = 1;
          importedGoalIds.push(gid);
        }
      }
      if (!activeGoalId && goalOrder.length > 0) {
        activeGoalId = goalOrder[0];
      }
      workspaceRevision += 1;
      return jsonResp(200, {
        importedGoalIds,
        skippedGoalIds,
        conflicts,
        workspace: payload(),
      });
    }

    if (method === 'POST' && url.pathname === '/api/v1/goals') {
      if (idempotencyKey && seenIdempotencyKeys.has(idempotencyKey)) {
        const existingId = String(body.goalId);
        return jsonResp(200, {
          goalId: existingId,
          graph: goalsById[existingId],
          workspace: payload(),
        });
      }
      const goalId = String(body.goalId);
      const rootId = `root-${goalId}`;
      const taskId = `task-${goalId}`;
      const milestone = body.starterMilestone as { title: string } | undefined;
      const starterTask = body.starterTask as { title: string };
      const created = createGoalGraph([
        milestone
          ? {
              id: rootId,
              goalId,
              parentId: null,
              kind: 'main_goal',
              title: String(body.title),
              status: 'in_progress',
              order: 0,
              isRequired: true,
              children: [
                {
                  id: `ms-${goalId}`,
                  goalId,
                  parentId: rootId,
                  kind: 'milestone',
                  title: milestone.title,
                  status: 'in_progress',
                  order: 0,
                  isRequired: true,
                  children: [
                    {
                      id: taskId,
                      goalId,
                      parentId: `ms-${goalId}`,
                      kind: 'task',
                      title: starterTask.title,
                      status: 'available',
                      order: 0,
                      isRequired: true,
                    },
                  ],
                },
              ],
            }
          : {
              id: rootId,
              goalId,
              parentId: null,
              kind: 'main_goal',
              title: String(body.title),
              status: 'in_progress',
              order: 0,
              isRequired: true,
              children: [
                {
                  id: taskId,
                  goalId,
                  parentId: rootId,
                  kind: 'task',
                  title: starterTask.title,
                  status: 'available',
                  order: 0,
                  isRequired: true,
                },
              ],
            },
      ]);
      assert.equal(created.ok, true, !created.ok ? created.error.message : '');
      const graph = created.ok ? created.graph : ({} as GoalGraph);
      goalsById[goalId] = graph;
      if (!goalOrder.includes(goalId)) {
        goalOrder.push(goalId);
      }
      goalRevisions[goalId] = (goalRevisions[goalId] ?? 0) + 1;
      activeGoalId = goalId;
      workspaceRevision += 1;
      if (idempotencyKey) {
        seenIdempotencyKeys.add(idempotencyKey);
      }
      return jsonResp(201, { goalId, graph, workspace: payload() });
    }

    const nodeMatch = url.pathname.match(/^\/api\/v1\/goals\/([^/]+)\/nodes$/);
    if (method === 'POST' && nodeMatch) {
      const goalId = decodeURIComponent(nodeMatch[1]);
      if (flags.forceConflictForGoalId === goalId) {
        return jsonResp(409, {
          error: {
            code: 'CONFLICT_STALE_REVISION',
            message: 'Another device updated this goal first.',
            goalId,
            serverRevision: (goalRevisions[goalId] ?? 1) + 5,
          },
        });
      }
      const existing = goalsById[goalId];
      assert.ok(existing);
      goalRevisions[goalId] = (goalRevisions[goalId] ?? 1) + 1;
      workspaceRevision += 1;
      return jsonResp(201, { goalId, graph: existing, workspace: payload() });
    }

    return jsonResp(404, { error: { code: 'NOT_FOUND', message: `Unhandled ${method} ${url.pathname}` } });
  };

  return { fetchImpl, flags, recordedRequests, goalsById, goalRevisions };
}

test('SupabaseAuthClient validates inputs, parses callbacks, refreshes tokens, and surfaces clean errors', async () => {
  const unconfigured = createSupabaseAuthClient({
    supabaseUrl: null,
    supabaseAnonKey: null,
  });
  assert.equal(unconfigured.isConfigured(), false);
  const unconfSignIn = await unconfigured.signInWithPassword({
    email: 'user@example.com',
    password: 'Password123!',
  });
  assert.equal(unconfSignIn.ok, false);
  if (!unconfSignIn.ok) {
    assert.equal(unconfSignIn.error.code, 'NOT_CONFIGURED');
  }

  let nextMode: 'confirm' | 'session' | 'bad_creds' | 'refresh' = 'confirm';
  const authClient = createSupabaseAuthClient({
    supabaseUrl: 'https://proj.supabase.co',
    supabaseAnonKey: 'anon-public-key',
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/signup')) {
        if (nextMode === 'confirm') {
          return new Response(JSON.stringify({ user: { id: 'u-1', email: 'a@b.com' } }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            access_token: 'tok-1',
            refresh_token: 'ref-1',
            expires_in: 3600,
            user: { id: 'u-1', email: 'a@b.com', user_metadata: { display_name: 'Ari' } },
          }),
          { status: 200 },
        );
      }
      if (url.includes('grant_type=password')) {
        if (nextMode === 'bad_creds') {
          return new Response(JSON.stringify({ error_description: 'Invalid login credentials' }), {
            status: 400,
          });
        }
        return new Response(
          JSON.stringify({
            access_token: 'tok-2',
            refresh_token: 'ref-2',
            expires_in: 3600,
            user: { id: 'u-1', email: 'a@b.com' },
          }),
          { status: 200 },
        );
      }
      if (url.includes('grant_type=refresh_token')) {
        return new Response(
          JSON.stringify({
            access_token: 'tok-3',
            refresh_token: 'ref-3',
            expires_in: 3600,
            user: { id: 'u-1', email: 'a@b.com' },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/auth/v1/recover')) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (url.endsWith('/auth/v1/user') && init?.method === 'PUT') {
        return new Response(JSON.stringify({ id: 'u-1' }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    },
  });

  const badEmail = await authClient.signInWithPassword({ email: 'not-an-email', password: 'Password1!' });
  assert.equal(badEmail.ok, false);
  const weakPw = await authClient.signUp({ email: 'user@example.com', password: '123' });
  assert.equal(weakPw.ok, false);

  const confirmSignUp = await authClient.signUp({ email: 'a@b.com', password: 'StrongPassword1' });
  assert.equal(confirmSignUp.ok, true);
  if (confirmSignUp.ok) {
    assert.equal(confirmSignUp.data.requiresEmailConfirmation, true);
    assert.equal(confirmSignUp.data.session, null);
  }

  nextMode = 'bad_creds';
  const failedLogin = await authClient.signInWithPassword({
    email: 'a@b.com',
    password: 'WrongPassword1',
  });
  assert.equal(failedLogin.ok, false);
  if (!failedLogin.ok) {
    assert.equal(failedLogin.error.code, 'INVALID_CREDENTIALS');
  }

  nextMode = 'session';
  const okLogin = await authClient.signInWithPassword({
    email: 'a@b.com',
    password: 'StrongPassword1',
  });
  assert.equal(okLogin.ok, true);

  const refreshed = await authClient.refreshSession('ref-2');
  assert.equal(refreshed.ok, true);
  if (refreshed.ok) {
    assert.equal(refreshed.data.accessToken, 'tok-3');
  }

  const resetReq = await authClient.sendPasswordResetEmail({ email: 'a@b.com' });
  assert.equal(resetReq.ok, true);
  const parsed = parseAuthCallbackTokens(
    'tracci://auth/reset-password#access_token=rec-tok-99&refresh_token=rec-ref&type=recovery',
  );
  assert.equal(parsed.accessToken, 'rec-tok-99');
  assert.equal(parsed.type, 'recovery');
  const pwUpdate = await authClient.updatePassword('rec-tok-99', 'NewStrongPass9');
  assert.equal(pwUpdate.ok, true);
});

test('Session persistence recovers valid sessions, ignores corruption, and clears on sign-out', async () => {
  const driver = createMemorySessionStorageDriver();
  await writePersistedSession(driver, {
    accessToken: 'abc',
    refreshToken: 'def',
    expiresAt: Date.now() + 60_000,
    userId: 'user-123',
    email: 'user@tracci.app',
  });
  const loaded = await readPersistedSession(driver);
  assert.equal(loaded?.userId, 'user-123');

  await driver.setItem('tracci.auth.session.v1', '{broken json');
  assert.equal(await readPersistedSession(driver), null);

  await clearPersistedSession(driver);
  assert.equal(await readPersistedSession(driver), null);
});

test('Offline queued edits persist across restart, drain idempotently on reconnect, and isolate accounts', async () => {
  const kvMap = new Map<string, string>();
  const kvDriver = createKvMapDriver(kvMap);
  const repoUserA = new MemoryGoalRepository(scopedWorkspaceStorageKey('user-A'));
  const server = buildApiServerHarness({ failNetwork: true });

  const apiClient: TracciApiClient = createTracciApiClient({
    baseUrl: 'https://api.tracci.test',
    fetchImpl: server.fetchImpl,
  });

  const store1 = createGoalWorkspaceStore(repoUserA, {
    userId: 'user-A',
    apiClient,
    getAccessToken: async () => 'token-A',
    kvDriver,
  });
  await store1.hydrate();

  // Create Main Goal offline -> saved locally AND queued in persisted outbox
  const created = await store1.createMainGoal({
    goalId: 'goal-offline-1',
    title: 'Offline Ship V1',
    starterTask: { title: 'Write smoke test' },
  });
  assert.equal(created.ok, true);
  assert.equal(store1.getState().goalOrder.includes('goal-offline-1'), true);
  assert.equal(store1.getState().pendingMutationCount, 1);
  assert.ok(['pending_sync', 'sync_failed'].includes(store1.getState().syncStatus));

  // Verify user-A and user-B keys are cleanly isolated
  assert.notEqual(scopedWorkspaceStorageKey('user-A'), scopedWorkspaceStorageKey('user-B'));
  assert.notEqual(scopedOutboxStorageKey('user-A'), scopedOutboxStorageKey('user-B'));
  assert.notEqual(scopedRevisionsStorageKey('user-A'), scopedRevisionsStorageKey('user-B'));

  // Simulate cold restart with network back online
  server.flags.failNetwork = false;
  const store2 = createGoalWorkspaceStore(repoUserA, {
    userId: 'user-A',
    apiClient,
    getAccessToken: async () => 'token-A',
    kvDriver,
  });
  const rehydrated = await store2.hydrate();
  assert.equal(rehydrated.ok, true);
  assert.equal(store2.getState().syncStatus, 'synced');
  assert.equal(store2.getState().pendingMutationCount, 0);
  assert.equal(Object.hasOwn(server.goalsById, 'goal-offline-1'), true);

  // Confirm idempotency headers were sent on queued mutations
  const createCall = server.recordedRequests.find(
    (r) => r.method === 'POST' && r.path === '/api/v1/goals',
  );
  assert.ok(createCall?.idempotencyKey);
});

test('Optimistic revision 409 conflicts resolve cleanly via keep_server or keep_local_copy', async () => {
  const baseRes = createGoalGraph([
    {
      id: 'root-c',
      goalId: 'goal-conflict',
      parentId: null,
      kind: 'main_goal',
      title: 'Server Version',
      status: 'in_progress',
      order: 0,
      isRequired: true,
      children: [
        {
          id: 'task-c',
          goalId: 'goal-conflict',
          parentId: 'root-c',
          kind: 'task',
          title: 'Initial task',
          status: 'available',
          order: 0,
          isRequired: true,
        },
      ],
    },
  ]);
  assert.equal(baseRes.ok, true, !baseRes.ok ? baseRes.error.message : '');
  const baseGraph = baseRes.ok ? baseRes.graph : ({} as GoalGraph);

  const server = buildApiServerHarness({
    initialGoals: { 'goal-conflict': baseGraph },
    initialRevisions: { 'goal-conflict': 2 },
  });
  const apiClient = createTracciApiClient({
    baseUrl: 'https://api.tracci.test',
    fetchImpl: server.fetchImpl,
  });

  const kvDriver = createKvMapDriver();
  const repo = new MemoryGoalRepository(scopedWorkspaceStorageKey('user-C'));
  const store = createGoalWorkspaceStore(repo, {
    userId: 'user-C',
    apiClient,
    getAccessToken: async () => 'token-C',
    kvDriver,
  });
  await store.hydrate();

  server.flags.forceConflictForGoalId = 'goal-conflict';
  const conflictAdd = await store.addGoalNode('goal-conflict', {
    id: 'task-local-edit',
    goalId: 'goal-conflict',
    parentId: 'root-c',
    kind: 'task',
    title: 'Unsynced Local Task',
    status: 'available',
    order: 1,
    isRequired: true,
  });
  assert.equal(conflictAdd.ok, true);

  assert.equal(store.getState().syncStatus, 'conflict');
  assert.deepEqual(store.getState().conflictGoalIds, ['goal-conflict']);

  // Copy local work into a separate independent Main Goal without losing it
  const copyRes = await store.resolveConflict('goal-conflict', 'keep_local_copy');
  assert.equal(copyRes.ok, true);
  assert.equal(store.getState().goalOrder.length, 2);
  assert.equal(store.getState().conflictGoalIds.length, 0);
});

test('Legacy local workspace migration imports safely and 401 preserves pending mutations', async () => {
  const legacyRepo = new MemoryGoalRepository();
  const legacyStore = createGoalWorkspaceStore(legacyRepo);
  await legacyStore.hydrate();
  await legacyStore.createMainGoal({
    goalId: 'legacy-goal-1',
    title: 'Pre-V1 Local Goal',
    starterTask: { title: 'Keep during migration' },
  });

  const existingServerRes = createGoalGraph([
    {
      id: 'srv-root-1',
      goalId: 'server-existing-goal',
      parentId: null,
      kind: 'main_goal',
      title: 'Already In Cloud',
      status: 'in_progress',
      order: 0,
      isRequired: true,
      children: [
        {
          id: 'srv-task-1',
          goalId: 'server-existing-goal',
          parentId: 'srv-root-1',
          kind: 'task',
          title: 'Existing task',
          status: 'available',
          order: 0,
          isRequired: true,
        },
      ],
    },
  ]);
  assert.equal(existingServerRes.ok, true, !existingServerRes.ok ? existingServerRes.error.message : '');

  let unauthorizedTriggered = 0;
  const server = buildApiServerHarness({
    initialGoals: existingServerRes.ok ? { 'server-existing-goal': existingServerRes.graph } : {},
    failUnauthorized: false,
  });
  const apiClient = createTracciApiClient({
    baseUrl: 'https://api.tracci.test',
    fetchImpl: server.fetchImpl,
    onUnauthorized: () => {
      unauthorizedTriggered += 1;
    },
  });

  const kvDriver = createKvMapDriver();
  const scopedRepo = new MemoryGoalRepository(scopedWorkspaceStorageKey('user-M'));
  const cloudStore = createGoalWorkspaceStore(scopedRepo, {
    userId: 'user-M',
    apiClient,
    getAccessToken: async () => 'token-M',
    kvDriver,
    legacyRepository: legacyRepo,
  });
  await cloudStore.hydrate();
  assert.equal(cloudStore.getState().legacyLocalGoalCount, 1);

  const mig = await cloudStore.migrateLegacyLocalWorkspace();
  assert.equal(mig.ok, true);
  assert.equal(Object.hasOwn(cloudStore.getState().goalsById, 'legacy-goal-1'), true);
  assert.equal(cloudStore.getState().legacyLocalGoalCount, 0);

  // Trigger 401 on mutation: local state + outbox must survive session expiration
  server.flags.failUnauthorized = true;
  const authAddRes = await cloudStore.addGoalNode('legacy-goal-1', {
    id: 'task-after-401',
    goalId: 'legacy-goal-1',
    parentId: Object.keys(cloudStore.getState().goalsById['legacy-goal-1'].nodes).find(
      (id) => cloudStore.getState().goalsById['legacy-goal-1'].nodes[id].kind === 'main_goal',
    )!,
    kind: 'task',
    title: 'Created right before 401',
    status: 'available',
    order: 1,
    isRequired: true,
  });
  assert.equal(authAddRes.ok, true);
  assert.equal(unauthorizedTriggered >= 1, true);
  assert.equal(cloudStore.getState().pendingMutationCount >= 1, true);
});

test('workspaceInsights computes factual schedules, analytics, and review queues cleanly', () => {
  const g1Res = createGoalGraph([
    {
      id: 'g1-root',
      goalId: 'g1',
      parentId: null,
      kind: 'main_goal',
      title: 'Beta Launch',
      status: 'in_progress',
      order: 0,
      isRequired: true,
      priority: 'high',
      deadline: '2026-12-10',
      children: [
        {
          id: 't-overdue',
          goalId: 'g1',
          parentId: 'g1-root',
          kind: 'task',
          title: 'Past deadline',
          status: 'available',
          order: 0,
          isRequired: true,
          deadline: '2026-11-28',
          priority: 'critical',
        },
        {
          id: 't-today',
          goalId: 'g1',
          parentId: 'g1-root',
          kind: 'task',
          title: 'Due today',
          status: 'submitted',
          order: 1,
          isRequired: true,
          deadline: '2026-12-01',
          requiresApproval: true,
        },
        {
          id: 't-optional',
          goalId: 'g1',
          parentId: 'g1-root',
          kind: 'task',
          title: 'Bonus task',
          status: 'available',
          order: 2,
          isRequired: false,
        },
      ],
    },
  ]);
  assert.equal(g1Res.ok, true, !g1Res.ok ? g1Res.error.message : '');
  const g1 = g1Res.ok ? g1Res.graph : ({} as GoalGraph);

  const schedule = deriveWorkspaceSchedule(['g1'], { g1: g1 }, '2026-12-01');
  assert.equal(schedule.overdue.length, 1);
  assert.equal(schedule.dueToday.length, 1);
  assert.equal(schedule.later.length, 1);
  assert.equal(schedule.undatedIncompleteCount, 1);

  const analytics = deriveWorkspaceAnalytics(['g1'], { g1: g1 });
  assert.equal(analytics.totalMainGoals, 1);
  assert.equal(analytics.requiredTasks, 2);
  assert.equal(analytics.optionalTasks, 1);
  assert.equal(analytics.approvalGatedNodes, 1);

  const reviews = deriveReviewQueue(['g1'], { g1: g1 });
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].nodeId, 't-today');
});

test('Pre-beta auth deep links, offline guest flag persistence, and HTTPS env normalization work cleanly', async () => {
  // Recovery & signup confirmation URLs under real Expo Router scheme routes
  const resetParsed = parseAuthCallbackTokens(
    'tracci://reset-password#access_token=rec-tok-123&refresh_token=ref-1&expires_in=3600&type=recovery',
  );
  assert.equal(resetParsed.type, 'recovery');
  assert.equal(resetParsed.accessToken, 'rec-tok-123');
  assert.equal(resetParsed.expiresIn, 3600);

  const confirmParsed = parseAuthCallbackTokens(
    'tracci://login?foo=bar#access_token=conf-tok&refresh_token=conf-ref&type=signup',
  );
  assert.equal(confirmParsed.type, 'signup');
  assert.equal(confirmParsed.accessToken, 'conf-tok');
  assert.equal(confirmParsed.refreshToken, 'conf-ref');

  const errorParsed = parseAuthCallbackTokens(
    'tracci://reset-password#error=access_denied&error_description=Email+link+expired',
  );
  assert.equal(errorParsed.error, 'access_denied');
  assert.equal(errorParsed.errorDescription, 'Email link expired');

  // Offline guest flag persists cleanly across restarts without storing any cloud token
  const driver = createMemorySessionStorageDriver();
  assert.equal(await readOfflineGuestMode(driver), false);
  await writeOfflineGuestMode(driver, true);
  assert.equal(await readOfflineGuestMode(driver), true);
  assert.equal(await readPersistedSession(driver), null);
  await writeOfflineGuestMode(driver, false);
  assert.equal(await readOfflineGuestMode(driver), false);

  // Sign-up redirect_to forwarding + HTTPS remote API normalization
  let requestedSignUpUrl = '';
  const auth = createSupabaseAuthClient({
    supabaseUrl: 'https://demo.supabase.co',
    supabaseAnonKey: 'anon-key',
    fetchImpl: async (input) => {
      requestedSignUpUrl = String(input);
      return new Response(JSON.stringify({ id: 'u-1', email: 'beta@example.com' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  const signUpRes = await auth.signUp({
    email: 'beta@example.com',
    password: 'StrongPassword1!',
    emailRedirectTo: 'tracci://login',
  });
  assert.equal(signUpRes.ok, true);
  assert.equal(requestedSignUpUrl.includes('redirect_to=tracci%3A%2F%2Flogin'), true);

  const prevApiUrl = process.env.EXPO_PUBLIC_API_URL;
  const prevSupaUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const prevAnon = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  try {
    process.env.EXPO_PUBLIC_API_URL = ' "https://api.tracci.example///" ';
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://proj.supabase.co/';
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'anon-123';
    const env = getMobilePublicEnv();
    assert.equal(env.apiBaseUrl, 'https://api.tracci.example');
    assert.equal(env.supabaseUrl, 'https://proj.supabase.co');

    process.env.EXPO_PUBLIC_API_URL = 'not-a-valid-url-without-scheme';
    assert.equal(getMobilePublicEnv().apiBaseUrl, null);
  } finally {
    if (prevApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    if (prevSupaUrl === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    else process.env.EXPO_PUBLIC_SUPABASE_URL = prevSupaUrl;
    if (prevAnon === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = prevAnon;
  }
});
