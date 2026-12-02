import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createGoalGraph } from '@tracci/goal-engine';
import type { GoalGraph } from '@tracci/shared-types';
import {
  SAMPLE_GOAL_ID,
  createSampleGoalGraph,
  createUniqueSampleGoalGraph,
} from '../src/data/sampleGoalTree.ts';
import { createGoalWorkspaceStore } from '../src/state/workspaceStore.ts';
import { createDefaultGoalRepository as createDefaultWebGoalRepository } from '../src/storage/defaultGoalRepository.web.ts';
import {
  type AsyncKeyValueDriver,
  KeyValueGoalRepository,
  MemoryGoalRepository,
  NativeStorageGoalRepository,
  type SyncStorageLike,
  WebStorageGoalRepository,
  getSafeWebLocalStorage,
  resolveActiveGoalId,
} from '../src/storage/goalRepository.ts';

function createValidGoal(goalId: string, title: string): GoalGraph {
  const res = createGoalGraph([
    {
      id: `mg-${goalId}`,
      goalId,
      parentId: null,
      kind: 'main_goal',
      title,
      priority: 'high',
      deadline: '2026-12-20',
      order: 0,
      children: [
        {
          id: `t-${goalId}-1`,
          goalId,
          parentId: `mg-${goalId}`,
          kind: 'task',
          title: `${title} Task 1`,
          order: 0,
        },
        {
          id: `t-${goalId}-2`,
          goalId,
          parentId: `mg-${goalId}`,
          kind: 'task',
          title: `${title} Task 2`,
          order: 1,
        },
      ],
    },
  ]);
  assert.equal(res.ok, true);
  return res.graph;
}

describe('@tracci/mobile Step 3 Persistence & Workspace State', () => {
  it('supports WebStorageGoalRepository, NativeStorageGoalRepository, MemoryGoalRepository, and safe SSR checks', async () => {
    // Web SSR check when globalThis.localStorage is undefined never throws.
    assert.equal(getSafeWebLocalStorage(), null);
    const ssrFallbackRepo = createDefaultWebGoalRepository();
    assert.equal(ssrFallbackRepo.adapterName, 'MemoryGoalRepository');

    // Unavailable WebStorage/NativeStorage drivers fail explicitly without switching to memory.
    const unavailWeb = new WebStorageGoalRepository(null);
    const unavailWebRes = await unavailWeb.loadWorkspace();
    assert.equal(unavailWebRes.ok, false);
    assert.equal(unavailWebRes.error.code, 'STORAGE_UNAVAILABLE');

    const unavailNative = new NativeStorageGoalRepository(null);
    const unavailNativeRes = await unavailNative.saveGoalGraph({
      graph: createValidGoal('goal-unavail', 'Unavailable'),
    });
    assert.equal(unavailNativeRes.ok, false);
    assert.equal(unavailNativeRes.error.code, 'STORAGE_UNAVAILABLE');

    // Sync Web localStorage mock round-trip.
    const webBacking = new Map<string, string>();
    const syncStorage: SyncStorageLike = {
      getItem: (key) => webBacking.get(key) ?? null,
      setItem: (key, val) => {
        webBacking.set(key, val);
      },
      removeItem: (key) => {
        webBacking.delete(key);
      },
    };
    const webRepo = new WebStorageGoalRepository(syncStorage);
    const g1 = createValidGoal('goal-web', 'Web Goal');
    assert.equal((await webRepo.saveGoalGraph({ graph: g1, activate: true })).ok, true);

    const webRepoReloaded = new WebStorageGoalRepository(syncStorage);
    const webLoaded = await webRepoReloaded.loadWorkspace();
    assert.equal(webLoaded.ok, true);
    assert.deepEqual(webLoaded.data.goalOrder, ['goal-web']);
    assert.equal(webLoaded.data.activeGoalId, 'goal-web');

    // Async Native AsyncStorage mock round-trip with async tick delay.
    const nativeBacking = new Map<string, string>();
    const asyncDriver: AsyncKeyValueDriver = {
      getItem: async (key) => {
        await Promise.resolve();
        return nativeBacking.get(key) ?? null;
      },
      setItem: async (key, val) => {
        await Promise.resolve();
        nativeBacking.set(key, val);
      },
      removeItem: async (key) => {
        await Promise.resolve();
        nativeBacking.delete(key);
      },
    };
    const nativeRepo = new NativeStorageGoalRepository(asyncDriver);
    assert.equal(
      (await nativeRepo.saveGoalGraph({ graph: createValidGoal('goal-native', 'Native Goal'), activate: true })).ok,
      true,
    );
    const nativeReloaded = await new NativeStorageGoalRepository(asyncDriver).loadWorkspace();
    assert.equal(nativeReloaded.ok, true);
    assert.deepEqual(nativeReloaded.data.goalOrder, ['goal-native']);
    assert.equal(nativeReloaded.data.activeGoalId, 'goal-native');
  });

  it('hydrates empty storage cleanly without invalid empty GoalGraphs and resolves deleted/invalid activeGoalId deterministically', async () => {
    const repo = new MemoryGoalRepository();
    const store = createGoalWorkspaceStore(repo);

    const emptyHydration = await store.hydrate();
    assert.equal(emptyHydration.ok, true);
    assert.deepEqual(store.getState().goalOrder, []);
    assert.deepEqual(store.getState().goalsById, {});
    assert.equal(store.getState().activeGoalId, null);
    assert.equal(store.getState().hydrated, true);

    // Store payload containing deleted/stale activeGoalId resolves deterministically to goalOrder[0].
    const gA = createValidGoal('goal-a', 'Goal A');
    const gB = createValidGoal('goal-b', 'Goal B');
    repo.setRawValue(
      JSON.stringify({
        version: 1,
        goalOrder: ['goal-a', 'goal-b'],
        sampleGoalIds: [],
        activeGoalId: 'goal-deleted-missing',
        goalsById: { 'goal-a': gA, 'goal-b': gB },
      }),
    );

    const hydrated = await createGoalWorkspaceStore(repo).hydrate();
    assert.equal(hydrated.ok, true);
    assert.equal(hydrated.data.activeGoalId, 'goal-a');

    assert.equal(resolveActiveGoalId('__proto__', ['goal-a'], { 'goal-a': gA }), 'goal-a');
    assert.equal(resolveActiveGoalId('goal-b', [], {}), null);
  });

  it('validates stored graphs strictly on hydration and keeps corrupt payloads untouched until clearCorruptWorkspace()', async () => {
    // 1. Corrupt JSON syntax stays preserved untouched.
    const badJsonRepo = new MemoryGoalRepository();
    const corruptJson = '{"version":1, "broken": [';
    badJsonRepo.setRawValue(corruptJson);
    const jsonStore = createGoalWorkspaceStore(badJsonRepo);

    const jsonLoad = await jsonStore.hydrate();
    assert.equal(jsonLoad.ok, false);
    assert.equal(jsonLoad.error.code, 'STORAGE_CORRUPT');
    assert.equal(jsonStore.getState().corruptStorageDetected, true);

    // Subsequent writes/deletes must refuse without overwriting corrupt raw value.
    const blockedCreate = await jsonStore.createMainGoal({
      title: 'Blocked Goal',
      starterTask: { title: 'Blocked Task' },
    });
    assert.equal(blockedCreate.ok, false);
    assert.equal(blockedCreate.error.code, 'STORAGE_CORRUPT');
    assert.equal(badJsonRepo.getRawValue(), corruptJson);

    // 2. Corrupt GoalGraph node invariants (tampered progress & invalid leap date) are rejected by validateGoalGraph().
    const badGraphRepo = new MemoryGoalRepository();
    const validGoal = createValidGoal('goal-corrupt', 'Corrupt Check');
    const tamperedGraph: GoalGraph = {
      ...validGoal,
      nodes: {
        ...validGoal.nodes,
        't-goal-corrupt-1': {
          ...validGoal.nodes['t-goal-corrupt-1'],
          progress: 0.99,
        },
      },
    };
    const tamperedRaw = JSON.stringify({
      version: 1,
      goalOrder: ['goal-corrupt'],
      sampleGoalIds: [],
      activeGoalId: 'goal-corrupt',
      goalsById: { 'goal-corrupt': tamperedGraph },
    });
    badGraphRepo.setRawValue(tamperedRaw);

    const badGraphStore = createGoalWorkspaceStore(badGraphRepo);
    const badGraphRes = await badGraphStore.hydrate();
    assert.equal(badGraphRes.ok, false);
    assert.equal(badGraphRes.error.code, 'VALIDATION_FAILED');
    assert.equal(badGraphStore.getState().corruptStorageDetected, true);
    assert.equal(badGraphRepo.getRawValue(), tamperedRaw);

    // Direct repository save before load also detects pre-existing corruption and refuses overwrite.
    const freshHandleSameData = new KeyValueGoalRepository('TestDriver', {
      getItem: () => tamperedRaw,
      setItem: () => {
        throw new Error('Must never overwrite corrupt storage before explicit clear.');
      },
      removeItem: () => {},
    });
    const blockedSave = await freshHandleSameData.saveGoalGraph({
      graph: createValidGoal('goal-new', 'New'),
    });
    assert.equal(blockedSave.ok, false);
    assert.equal(blockedSave.error.code, 'VALIDATION_FAILED');

    // Explicit clearCorruptWorkspace() recovers cleanly.
    const cleared = await badGraphStore.clearCorruptWorkspace();
    assert.equal(cleared.ok, true);
    assert.equal(badGraphRepo.getRawValue(), null);
    assert.equal(badGraphStore.getState().corruptStorageDetected, false);
    const createdAfterClear = await badGraphStore.createMainGoal({
      title: 'Recovered Goal',
      starterTask: { title: 'Step 1' },
    });
    assert.equal(createdAfterClear.ok, true);
  });

  it('persists unlimited independent goals, lifecycle edits, deletes, FIFO concurrency, and prototype-safe keys', async () => {
    const repo = new MemoryGoalRepository();
    const store = createGoalWorkspaceStore(repo);
    await store.hydrate();

    // Concurrent FIFO serialized creations never drop or race updates.
    const [r1, r2, r3] = await Promise.all([
      store.createMainGoal({
        title: 'Build Mobile App',
        priority: 'critical',
        deadline: '2026-12-31',
        starterMilestone: { title: 'Core Engine', deadline: '2026-12-15' },
        starterTask: { title: 'Wire Workspace', priority: 'high' },
      }),
      store.createMainGoal({
        title: 'Launch Web Portal',
        priority: 'medium',
        starterTask: { title: 'Setup Landing' },
      }),
      store.createMainGoal({
        goalId: '__proto__',
        title: 'Prototype Safe Goal',
        starterTask: { title: 'Safe Leaf' },
      }),
    ]);

    assert.equal(r1.ok && r2.ok && r3.ok, true);
    assert.equal(store.getState().goalOrder.length, 3);
    assert.equal(Object.getPrototypeOf(store.getState().goalsById), Object.prototype);

    const g1Id = r1.ok ? r1.goalId : '';
    const g2Id = r2.ok ? r2.goalId : '';

    // Add second task, prerequisite, lifecycle transition, edit metadata, then delete node.
    const g1RootId = store.getState().goalsById[g1Id].mainGoalIds[0];
    assert.equal(
      (
        await store.addGoalNode(g1Id, {
          id: 't-follow-up',
          goalId: g1Id,
          parentId: g1RootId,
          kind: 'task',
          title: 'Release Checklist',
          priority: 'low',
          deadline: '2026-12-30',
          order: 1,
          isRequired: false,
        })
      ).ok,
      true,
    );

    const starterTaskId = Object.keys(store.getState().goalsById[g1Id].nodes).find(
      (id) => store.getState().goalsById[g1Id].nodes[id].title === 'Wire Workspace',
    )!;
    assert.equal(
      (await store.addGoalPrerequisite(g1Id, 't-follow-up', starterTaskId)).ok,
      true,
    );
    assert.equal(store.getState().goalsById[g1Id].nodes['t-follow-up'].status, 'locked');

    // Cross-goal node addition is rejected cleanly without modifying storage.
    const crossGoalAttempt = await store.addGoalNode(g1Id, {
      id: 't-cross',
      goalId: g2Id,
      parentId: g1RootId,
      kind: 'task',
      title: 'Cross Goal Leak',
      order: 2,
    });
    assert.equal(crossGoalAttempt.ok, false);
    assert.equal(crossGoalAttempt.error.code, 'CROSS_GOAL_DEPENDENCY');

    // Lifecycle transitions persist across fresh repository reload.
    assert.equal(
      (await store.executeLifecycleAction(g1Id, starterTaskId, 'start')).ok,
      true,
    );
    assert.equal(
      (await store.executeLifecycleAction(g1Id, starterTaskId, 'complete')).ok,
      true,
    );
    assert.equal(
      (await store.updateGoalNode(g1Id, g1RootId, { deadline: '2024-02-29' })).ok,
      true,
    );

    // Reload from same repository into a brand-new workspace store (simulates app restart / reload).
    const reloadedStore = createGoalWorkspaceStore(repo);
    await reloadedStore.hydrate();
    const reloadedG1 = reloadedStore.getState().goalsById[g1Id];
    assert.ok(reloadedG1);
    assert.equal(reloadedG1.nodes[g1RootId].status, 'completed');
    assert.equal(reloadedG1.nodes[g1RootId].deadline, '2024-02-29');
    assert.equal(reloadedG1.nodes['t-follow-up'].status, 'available');
    assert.equal(
      reloadedStore.getState().goalsById['__proto__']?.nodes[
        reloadedStore.getState().goalsById['__proto__'].mainGoalIds[0]
      ].title,
      'Prototype Safe Goal',
    );

    // Deleting one Main Goal preserves remaining goals cleanly and updates activeGoalId.
    const delActive = await reloadedStore.deleteMainGoal('__proto__');
    assert.equal(delActive.ok, true);
    assert.deepEqual(reloadedStore.getState().goalOrder, [g1Id, g2Id]);
    assert.equal(reloadedStore.getState().activeGoalId, g1Id);
    assert.equal(Object.hasOwn(reloadedStore.getState().goalsById, '__proto__'), false);
  });

  it('seeds demo goals with collision-free IDs coexisting alongside user goals without overwriting them', async () => {
    const repo = new MemoryGoalRepository();
    const store = createGoalWorkspaceStore(repo);
    await store.hydrate();

    // User creates a real goal that explicitly claims SAMPLE_GOAL_ID.
    const userRes = await store.createMainGoal({
      goalId: SAMPLE_GOAL_ID,
      title: 'My Own Goal Using Default ID',
      starterTask: { title: 'Keep Me Safe' },
    });
    assert.equal(userRes.ok, true);

    const demo1 = await store.seedSampleGoal();
    const demo2 = await store.seedSampleGoal();
    assert.equal(demo1.ok && demo2.ok, true);
    if (!demo1.ok || !demo2.ok) return;

    assert.notEqual(demo1.goalId, SAMPLE_GOAL_ID);
    assert.notEqual(demo2.goalId, demo1.goalId);
    assert.equal(store.getState().goalOrder.length, 3);
    assert.equal(
      store.getState().goalsById[SAMPLE_GOAL_ID].nodes[
        store.getState().goalsById[SAMPLE_GOAL_ID].mainGoalIds[0]
      ].title,
      'My Own Goal Using Default ID',
    );
    assert.deepEqual(store.getState().sampleGoalIds, [demo1.goalId, demo2.goalId]);

    // Also verify createUniqueSampleGoalGraph produces valid base graph when empty.
    const baseSample = createUniqueSampleGoalGraph([]);
    assert.equal(
      JSON.stringify(baseSample),
      JSON.stringify(createSampleGoalGraph()),
    );
  });

  it('surfaces storage read/write failures explicitly without memory fallback or partial in-memory state', async () => {
    const backing = new Map<string, string>();
    let failRead = false;
    let failWrite = false;

    const flakyDriver: AsyncKeyValueDriver = {
      getItem: (key) => {
        if (failRead) {
          throw new Error('Disk I/O read fault');
        }
        return backing.get(key) ?? null;
      },
      setItem: (key, val) => {
        if (failWrite) {
          throw new Error('QuotaExceededError');
        }
        backing.set(key, val);
      },
      removeItem: (key) => {
        backing.delete(key);
      },
    };

    const repo = new NativeStorageGoalRepository(flakyDriver);
    const store = createGoalWorkspaceStore(repo);
    await store.hydrate();

    const firstCreate = await store.createMainGoal({
      title: 'Persisted Goal',
      starterTask: { title: 'Initial Step' },
    });
    assert.equal(firstCreate.ok, true);
    const persistedSnapshot = JSON.stringify(store.getState().goalsById);

    // 1. Write failure rolls back mutation and exposes explicit STORAGE_WRITE_FAILED error.
    failWrite = true;
    const failedCreate = await store.createMainGoal({
      title: 'Should Roll Back',
      starterTask: { title: 'Lost Step' },
    });
    assert.equal(failedCreate.ok, false);
    assert.equal(failedCreate.error.code, 'STORAGE_WRITE_FAILED');
    assert.equal(store.getState().goalOrder.length, 1);
    assert.equal(JSON.stringify(store.getState().goalsById), persistedSnapshot);
    assert.equal(store.getState().storageError?.code, 'STORAGE_WRITE_FAILED');
    assert.equal(store.getState().isMutating, false);

    // Same on delete failure: goal remains in memory.
    const existingGoalId = firstCreate.ok ? firstCreate.goalId : '';
    const failedDelete = await store.deleteMainGoal(existingGoalId);
    assert.equal(failedDelete.ok, false);
    assert.equal(failedDelete.error.code, 'STORAGE_WRITE_FAILED');
    assert.equal(store.getState().goalOrder.length, 1);

    // 2. Read failure returns STORAGE_READ_FAILED without falling back to empty memory state.
    failWrite = false;
    failRead = true;
    const failedReload = await createGoalWorkspaceStore(repo).hydrate();
    assert.equal(failedReload.ok, false);
    assert.equal(failedReload.error.code, 'STORAGE_READ_FAILED');
  });
});
