import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addPrerequisite, createGoalGraph } from '@tracci/goal-engine';
import type { GoalGraph } from '@tracci/shared-types';
import { createGoalWorkspaceStore } from '../src/state/workspaceStore.ts';
import {
  buildCreateMainGoalInput,
  buildMilestoneSubtreeInput,
  buildTaskNodeInput,
  buildUpdateNodePatch,
  describeNodeDeletionImpact,
  formatEngineFailureMessage,
  getNextSiblingOrder,
  getPrerequisiteCandidates,
  getValidParentCandidates,
  makeUniqueNodeId,
  parseSiblingOrderInput,
  resolveDefaultParentId,
} from '../src/state/nodeBuilders.ts';
import { MemoryGoalRepository } from '../src/storage/goalRepository.ts';

describe('@tracci/mobile nodeBuilders & Step 5A Main Goal Creation', () => {
  it('generates prototype-safe unique node IDs (including empty prefix guard) and deterministic sibling orders', () => {
    const res = createGoalGraph([
      {
        id: 'mg-root',
        goalId: 'goal-1',
        parentId: null,
        kind: 'main_goal',
        title: 'Root',
        order: 0,
        children: [
          {
            id: 'ms-a',
            goalId: 'goal-1',
            parentId: 'mg-root',
            kind: 'milestone',
            title: 'Milestone A',
            order: 0,
            children: [
              { id: 'task-step', goalId: 'goal-1', parentId: 'ms-a', kind: 'task', title: 'Step 1', order: 0 },
              { id: 'task-step-2', goalId: 'goal-1', parentId: 'ms-a', kind: 'task', title: 'Step 2', order: 3 },
            ],
          },
          { id: 'task-top', goalId: 'goal-1', parentId: 'mg-root', kind: 'task', title: 'Top Task', order: 2 },
        ],
      },
    ]);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(makeUniqueNodeId('', res.graph.nodes), 'node');
    assert.equal(makeUniqueNodeId('   ', res.graph.nodes), 'node');
    assert.equal(makeUniqueNodeId('__proto__', res.graph.nodes), 'node-__proto__');
    assert.equal(makeUniqueNodeId('constructor', res.graph.nodes), 'node-constructor');
    assert.equal(makeUniqueNodeId('toString', res.graph.nodes), 'node-toString');
    assert.equal(makeUniqueNodeId('task-step', res.graph.nodes), 'task-step-3');
    assert.equal(getNextSiblingOrder(res.graph, 'ms-a'), 4);
    assert.equal(getNextSiblingOrder(res.graph, 'mg-root'), 3);

    // Valid parents exclude leaf tasks.
    const parents = getValidParentCandidates(res.graph);
    assert.deepEqual(
      parents.map((p) => [p.id, p.depth]),
      [
        ['mg-root', 0],
        ['ms-a', 1],
      ],
    );
  });

  it('excludes self, ancestors, descendants, assigned prerequisites, and cross-goal nodes from prerequisite candidates', () => {
    const res = createGoalGraph([
      {
        id: 'mg-1',
        goalId: 'goal-1',
        parentId: null,
        kind: 'main_goal',
        title: 'Goal 1',
        order: 0,
        children: [
          {
            id: 'P',
            goalId: 'goal-1',
            parentId: 'mg-1',
            kind: 'milestone',
            title: 'Milestone P',
            order: 0,
            children: [
              { id: 'R', goalId: 'goal-1', parentId: 'P', kind: 'task', title: 'Required R', order: 0 },
              { id: 'O', goalId: 'goal-1', parentId: 'P', kind: 'task', title: 'Optional O', order: 1, isRequired: false },
            ],
          },
          { id: 'X', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'Task X', order: 1 },
          { id: 'Y', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'Task Y', order: 2 },
        ],
      },
      {
        id: 'mg-2',
        goalId: 'goal-2',
        parentId: null,
        kind: 'main_goal',
        title: 'Goal 2',
        order: 1,
        children: [
          { id: 'G2_T', goalId: 'goal-2', parentId: 'mg-2', kind: 'task', title: 'Other Goal Task', order: 0 },
        ],
      },
    ]);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    // Excludes self (P), ancestor (mg-1), descendants (R, O), and cross-goal nodes (mg-2, G2_T).
    assert.deepEqual(
      getPrerequisiteCandidates(res.graph, 'P').map((n) => n.id),
      ['X', 'Y'],
    );

    // Assign X -> O, then check candidate list for X excludes O (already assigned), R stays eligible.
    const g1 = addPrerequisite(res.graph, 'X', 'O');
    assert.equal(g1.ok, true);
    if (!g1.ok) return;
    assert.deepEqual(
      getPrerequisiteCandidates(g1.graph, 'X').map((n) => n.id),
      ['P', 'R', 'Y'],
    );

    const g2 = addPrerequisite(g1.graph, 'Y', 'X');
    assert.equal(g2.ok, true);
    if (!g2.ok) return;

    // Attempting indirect hierarchy deadlock produces readable node-title cycle path.
    const deadlock = addPrerequisite(g2.graph, 'P', 'Y');
    assert.equal(deadlock.ok, false);
    const formatted = formatEngineFailureMessage(deadlock, g2.graph);
    assert.match(formatted, /Hierarchy deadlock detected:/);
    assert.match(formatted, /"Milestone P"/);
    assert.match(formatted, /"Task Y"/);
  });

  it('formats errors defensively without graph, with prototype IDs, malformed cyclePaths, and section attribution', () => {
    // 1. Missing graph resolves raw IDs safely without throwing.
    const rawCycleMsg = formatEngineFailureMessage({
      error: { code: 'CIRCULAR_DEPENDENCY', message: 'Cycle' },
      issues: [
        {
          code: 'CIRCULAR_DEPENDENCY',
          severity: 'error',
          message: 'Cycle',
          cyclePath: ['__proto__', 'constructor', 'toString'],
        },
      ],
    });
    assert.equal(
      rawCycleMsg,
      'Circular dependency detected: __proto__ → constructor → toString.',
    );

    // 2. Malformed graph.nodes and non-array cyclePath never throw.
    const malformedGraph = { mainGoalIds: ['x'], nodes: null } as unknown as GoalGraph;
    const malformedCycleMsg = formatEngineFailureMessage(
      {
        error: { code: 'HIERARCHY_DEPENDENCY_DEADLOCK', message: 'Deadlock fallback' },
        issues: [
          {
            code: 'HIERARCHY_DEPENDENCY_DEADLOCK',
            severity: 'error',
            message: 'Deadlock fallback',
            cyclePath: 'not-an-array' as unknown as string[],
          },
        ],
      },
      malformedGraph,
    );
    assert.equal(malformedCycleMsg, 'Deadlock fallback');

    // 3. Representative validation codes and fallback path work cleanly.
    assert.equal(
      formatEngineFailureMessage({
        error: { code: 'EMPTY_TITLE', message: 'blank' },
        issues: [{ code: 'EMPTY_TITLE', severity: 'error', message: 'blank', nodeId: 'ms-core' }],
      }),
      'Starter Milestone title is required.',
    );
    assert.equal(
      formatEngineFailureMessage({
        error: { code: 'INVALID_PRIORITY', message: 'bad priority' },
      }),
      'Priority must be Low, Medium, High, or Critical.',
    );
    assert.equal(
      formatEngineFailureMessage({
        error: { code: 'NO_REQUIRED_CHILDREN', message: 'no req' },
      }),
      'Every Main Goal and Milestone must keep at least one required child step.',
    );
    assert.equal(
      formatEngineFailureMessage({
        error: { code: 'EMPTY_PARENT_GOAL', message: 'empty parent' },
      }),
      'Parent Goals and Milestones cannot be left without child nodes.',
    );
    assert.equal(
      formatEngineFailureMessage({
        error: { code: 'LEAF_NODE_CANNOT_HAVE_CHILDREN', message: 'leaf' },
      }),
      'Tasks cannot contain subtasks directly. Add a Milestone branch instead.',
    );
    assert.equal(
      formatEngineFailureMessage({
        error: { code: 'INVALID_APPROVAL_STATE', message: 'approval' },
      }),
      'Approval cannot be disabled while a node is Submitted, Approved, or Rejected.',
    );
  });

  it('rejects blank Main Goal, Starter Milestone, Starter Task titles and invalid/padded deadlines without silent repair', async () => {
    const repo = new MemoryGoalRepository();
    const store = createGoalWorkspaceStore(repo);
    await store.hydrate();

    // 1. Blank Main Goal title -> EMPTY_TITLE attributed to Main Goal.
    const blankMainRes = await store.createMainGoal(
      buildCreateMainGoalInput({
        title: '   ',
        useStarterMilestone: false,
        starterTask: { title: 'Valid Task' },
      }),
    );
    assert.equal(blankMainRes.ok, false);
    assert.equal(blankMainRes.error.code, 'EMPTY_TITLE');
    assert.equal(
      formatEngineFailureMessage(blankMainRes),
      'Main Goal title is required.',
    );

    // 2. Blank Starter Milestone title -> EMPTY_TITLE attributed to Starter Milestone.
    const blankMsRes = await store.createMainGoal(
      buildCreateMainGoalInput({
        title: 'Valid Main Goal',
        useStarterMilestone: true,
        starterMilestone: { title: '  ' },
        starterTask: { title: 'Valid Task' },
      }),
    );
    assert.equal(blankMsRes.ok, false);
    assert.equal(blankMsRes.error.code, 'EMPTY_TITLE');
    assert.equal(
      formatEngineFailureMessage(blankMsRes),
      'Starter Milestone title is required.',
    );

    // 3. Blank Starter Task title -> EMPTY_TITLE attributed to Starter Task.
    const blankTaskRes = await store.createMainGoal(
      buildCreateMainGoalInput({
        title: 'Valid Main Goal',
        useStarterMilestone: true,
        starterMilestone: { title: 'Valid Milestone' },
        starterTask: { title: '' },
      }),
    );
    assert.equal(blankTaskRes.ok, false);
    assert.equal(blankTaskRes.error.code, 'EMPTY_TITLE');
    assert.equal(
      formatEngineFailureMessage(blankTaskRes),
      'Starter Task title is required.',
    );

    // 4. Padded deadline is preserved verbatim (never trimmed/repaired) and rejected strictly.
    const paddedDateInput = buildCreateMainGoalInput({
      title: 'Valid Main Goal',
      deadline: ' 2026-12-01 ',
      useStarterMilestone: false,
      starterTask: { title: 'Task 1' },
    });
    assert.equal(paddedDateInput.deadline, ' 2026-12-01 ');
    const paddedDateRes = await store.createMainGoal(paddedDateInput);
    assert.equal(paddedDateRes.ok, false);
    assert.equal(paddedDateRes.error.code, 'INVALID_DEADLINE');
    assert.equal(
      formatEngineFailureMessage(paddedDateRes),
      'Main Goal deadline must be a valid calendar date formatted strictly as YYYY-MM-DD.',
    );

    // 5. Whitespace-only deadline is treated as omitted and succeeds cleanly.
    const wsDeadlineInput = buildCreateMainGoalInput({
      title: '  Whitespace Date Omitted  ',
      deadline: '   ',
      useStarterMilestone: false,
      starterTask: { title: 'Task 1', deadline: '  ' },
    });
    assert.equal('deadline' in wsDeadlineInput, false);
    assert.equal('deadline' in wsDeadlineInput.starterTask, false);
    const okRes = await store.createMainGoal(wsDeadlineInput);
    assert.equal(okRes.ok, true);
    assert.equal(store.getState().goalOrder.length, 1);
  });

  it('persists Main Goals and exercises Task/Milestone builders end-to-end through GoalWorkspaceStore', async () => {
    const repo = new MemoryGoalRepository();
    const store = createGoalWorkspaceStore(repo);
    await store.hydrate();

    // 1. Create Main Goal with direct required starter task.
    const directRes = await store.createMainGoal(
      buildCreateMainGoalInput({
        title: '  Learn Rust  ',
        description: '  Systems track  ',
        priority: 'high',
        deadline: '2026-12-31',
        requiresApproval: false,
        useStarterMilestone: false,
        starterTask: {
          title: 'Install rustup',
          priority: 'medium',
          deadline: '2026-12-05',
        },
      }),
    );
    assert.equal(directRes.ok, true);
    if (!directRes.ok || !directRes.graph) return;

    const root1 = directRes.graph.nodes[directRes.graph.mainGoalIds[0]];
    assert.equal(root1.title, 'Learn Rust');
    assert.equal(root1.priority, 'high');
    assert.equal(root1.deadline, '2026-12-31');

    // 2. Create Main Goal with Milestone + Required Starter Task.
    const msRes = await store.createMainGoal(
      buildCreateMainGoalInput({
        title: 'Launch Mobile App',
        priority: 'critical',
        useStarterMilestone: true,
        starterMilestone: {
          title: 'Core Foundations',
          deadline: '2024-02-29',
          requiresApproval: true,
        },
        starterTask: {
          title: 'Wire Persistence',
          requiresApproval: false,
        },
      }),
    );
    assert.equal(msRes.ok, true);
    if (!msRes.ok || !msRes.graph) return;

    const msGoalId = msRes.goalId;
    const msRootId = msRes.graph.mainGoalIds[0];

    // 3. Invalid deadline string leaves persisted state untouched.
    const badRes = await store.createMainGoal(
      buildCreateMainGoalInput({
        title: 'Impossible Date Goal',
        deadline: '2026-02-31',
        useStarterMilestone: false,
        starterTask: { title: 'Step 1' },
      }),
    );
    assert.equal(badRes.ok, false);
    assert.equal(badRes.error.code, 'INVALID_DEADLINE');
    assert.equal(store.getState().goalOrder.length, 2);

    // 4. Child Task (Unicode slug fallback) & nested Milestone builders persist cleanly through workspace store.
    const taskInput = buildTaskNodeInput(store.getState().goalsById[msGoalId], {
      parentId: msRootId,
      title: '日本語 🎉',
      priority: 'low',
      deadline: '2026-12-10',
      isRequired: false,
      requiresApproval: false,
    });
    assert.ok(taskInput);
    assert.equal(taskInput.id, 'task-step');
    assert.equal(taskInput.order, 1);

    const addTaskRes = await store.addGoalNode(msGoalId, taskInput);
    assert.equal(addTaskRes.ok, true);

    const starterMsId = Object.keys(store.getState().goalsById[msGoalId].nodes).find(
      (id) => store.getState().goalsById[msGoalId].nodes[id].kind === 'milestone',
    )!;
    const nestedMsInput = buildMilestoneSubtreeInput(store.getState().goalsById[msGoalId], {
      parentId: starterMsId,
      title: 'Sub-Milestone QA',
      isRequired: true,
      requiresApproval: false,
      starterTask: { title: 'Verify Android Build' },
    });
    assert.ok(nestedMsInput);
    assert.equal(nestedMsInput.children?.[0]?.isRequired, true);

    const addSubtreeRes = await store.addGoalSubtree(msGoalId, starterMsId, nestedMsInput);
    assert.equal(addSubtreeRes.ok, true);
    assert.deepEqual(
      getValidParentCandidates(store.getState().goalsById[msGoalId]).map((p) => [p.title, p.depth]),
      [
        ['Launch Mobile App', 0],
        ['Core Foundations', 1],
        ['Sub-Milestone QA', 2],
      ],
    );
  });

  it('resolves default parents safely and builds strict UpdateNodePatch payloads without silent repair', () => {
    const created = createGoalGraph([
      {
        id: 'mg-1',
        goalId: 'goal-1',
        parentId: null,
        kind: 'main_goal',
        title: 'Root Goal',
        priority: 'high',
        deadline: '2026-12-31',
        order: 0,
        children: [
          {
            id: 'ms-1',
            goalId: 'goal-1',
            parentId: 'mg-1',
            kind: 'milestone',
            title: 'Branch M',
            description: 'Initial notes',
            priority: 'medium',
            deadline: '2026-12-10',
            order: 2,
            children: [
              {
                id: 't-1',
                goalId: 'goal-1',
                parentId: 'ms-1',
                kind: 'task',
                title: 'Leaf Task',
                order: 0,
                isRequired: true,
              },
            ],
          },
        ],
      },
    ]);
    assert.equal(created.ok, true);
    if (!created.ok) return;

    // Container nodes keep themselves; leaf task resolves to parent milestone; missing/prototype keys fall back to root.
    assert.equal(resolveDefaultParentId(created.graph, 'mg-1'), 'mg-1');
    assert.equal(resolveDefaultParentId(created.graph, 'ms-1'), 'ms-1');
    assert.equal(resolveDefaultParentId(created.graph, 't-1'), 'ms-1');
    assert.equal(resolveDefaultParentId(created.graph, '__proto__'), 'mg-1');
    assert.equal(resolveDefaultParentId(created.graph, null), 'mg-1');

    // Sibling order parser validates strict integers and passes NaN on invalid input.
    assert.equal(parseSiblingOrderInput('0'), 0);
    assert.equal(parseSiblingOrderInput(' 4 '), 4);
    assert.equal(Number.isNaN(parseSiblingOrderInput('abc')), true);
    assert.equal(Number.isNaN(parseSiblingOrderInput('-1')), true);
    assert.equal(Number.isNaN(parseSiblingOrderInput('1.5')), true);

    // Clearing optional metadata on a milestone sends explicit nulls; editing main_goal omits order/isRequired.
    const msPatch = buildUpdateNodePatch(created.graph.nodes['ms-1'], {
      title: '  Updated Branch M  ',
      description: '   ',
      priority: null,
      deadline: '',
      isRequired: false,
      requiresApproval: true,
      order: '5',
    });
    assert.deepEqual(msPatch, {
      title: 'Updated Branch M',
      description: null,
      priority: null,
      deadline: null,
      isRequired: false,
      requiresApproval: true,
      order: 5,
    });

    const invalidDeadlinePatch = buildUpdateNodePatch(created.graph.nodes['mg-1'], {
      title: 'Root Goal',
      description: '',
      priority: 'low',
      deadline: ' 2026-12-31 ',
      isRequired: false,
      requiresApproval: false,
      order: '99',
    });
    assert.equal(invalidDeadlinePatch.deadline, ' 2026-12-31 ');
    assert.equal('order' in invalidDeadlinePatch, false);
    assert.equal('isRequired' in invalidDeadlinePatch, false);
  });

  it('persists Step 5B Add Milestone, Add Task, and Edit Node edits while preserving prerequisites/rejection history and invariants', async () => {
    const repo = new MemoryGoalRepository();
    const store = createGoalWorkspaceStore(repo);
    await store.hydrate();

    const created = await store.createMainGoal(
      buildCreateMainGoalInput({
        title: 'Build Platform',
        useStarterMilestone: true,
        starterMilestone: { title: 'Phase 1' },
        starterTask: { title: 'Schema Setup', requiresApproval: true },
      }),
    );
    assert.equal(created.ok, true);
    if (!created.ok || !created.graph) return;

    const goalId = created.goalId;
    let graph = store.getState().goalsById[goalId];
    const rootId = graph.mainGoalIds[0];
    const ms1Id = Object.keys(graph.nodes).find((id) => graph.nodes[id].kind === 'milestone')!;
    const t1Id = Object.keys(graph.nodes).find((id) => graph.nodes[id].kind === 'task')!;

    // 1. Add nested Milestone under Phase 1 and complete Phase 1's initial task.
    const subMs = buildMilestoneSubtreeInput(graph, {
      parentId: ms1Id,
      title: 'Sub-Milestone Security',
      isRequired: true,
      requiresApproval: false,
      starterTask: { title: 'Threat Model', requiresApproval: false },
    });
    assert.ok(subMs);
    assert.equal((await store.addGoalSubtree(goalId, ms1Id, subMs)).ok, true);

    // 2. Add task under root, attach prerequisite -> t1Id, run reject/recover cycle so rejectionHistory exists.
    graph = store.getState().goalsById[goalId];
    const extraTask = buildTaskNodeInput(graph, {
      parentId: rootId,
      title: 'Audit Logs',
      isRequired: true,
      requiresApproval: true,
      priority: 'high',
      deadline: '2026-12-20',
    });
    assert.ok(extraTask);
    assert.equal((await store.addGoalNode(goalId, extraTask)).ok, true);
    assert.equal((await store.addGoalPrerequisite(goalId, extraTask.id, t1Id)).ok, true);

    assert.equal((await store.executeLifecycleAction(goalId, t1Id, 'start')).ok, true);
    assert.equal((await store.executeLifecycleAction(goalId, t1Id, 'submit')).ok, true);
    assert.equal(
      (await store.executeLifecycleAction(goalId, t1Id, 'reject', 'Add migration test')).ok,
      true,
    );

    // 3. Edit node metadata on t1Id via buildUpdateNodePatch: invalid approval disabling while rejected fails atomically!
    graph = store.getState().goalsById[goalId];
    const disableApprovalAttempt = await store.updateGoalNode(
      goalId,
      t1Id,
      buildUpdateNodePatch(graph.nodes[t1Id], {
        title: 'Schema Setup v2',
        description: 'With constraints',
        priority: 'critical',
        deadline: '2026-12-12',
        isRequired: true,
        requiresApproval: false,
      }),
    );
    assert.equal(disableApprovalAttempt.ok, false);
    assert.equal(disableApprovalAttempt.error.code, 'INVALID_APPROVAL_STATE');

    // Keeping requiresApproval: true updates metadata while preserving rejected status and rejectionHistory!
    const validEdit = await store.updateGoalNode(
      goalId,
      t1Id,
      buildUpdateNodePatch(graph.nodes[t1Id], {
        title: 'Schema Setup v2',
        description: 'With constraints',
        priority: 'critical',
        deadline: '2026-12-12',
        isRequired: true,
        requiresApproval: true,
        order: '2',
      }),
    );
    assert.equal(validEdit.ok, true);

    // Invalid sibling order & invalid deadline are rejected without silent repair, leaving state intact.
    graph = store.getState().goalsById[goalId];
    const badOrderAttempt = await store.updateGoalNode(
      goalId,
      extraTask.id,
      buildUpdateNodePatch(graph.nodes[extraTask.id], {
        title: 'Audit Logs',
        description: '',
        priority: 'high',
        deadline: '2026-12-20',
        isRequired: true,
        requiresApproval: true,
        order: 'not-a-num',
      }),
    );
    assert.equal(badOrderAttempt.ok, false);
    assert.equal(badOrderAttempt.error.code, 'INVALID_ORDER');

    // Verify context-aware error labels for Step 5B Add Milestone vs Add Task flows.
    assert.equal(
      formatEngineFailureMessage(
        {
          error: { code: 'EMPTY_TITLE', message: 'blank' },
          issues: [{ code: 'EMPTY_TITLE', severity: 'error', message: 'blank', nodeId: 'ms-new' }],
        },
        graph,
        { prefixLabels: { milestone: 'Milestone', task: 'Starter Task' } },
      ),
      'Milestone title is required.',
    );

    // Reload persisted workspace and verify edits, prerequisites, order, and rejectionHistory survived intact.
    const reloadedStore = createGoalWorkspaceStore(repo);
    await reloadedStore.hydrate();
    const persisted = reloadedStore.getState().goalsById[goalId];
    assert.equal(persisted.nodes[t1Id].title, 'Schema Setup v2');
    assert.equal(persisted.nodes[t1Id].priority, 'critical');
    assert.equal(persisted.nodes[t1Id].deadline, '2026-12-12');
    assert.equal(persisted.nodes[t1Id].order, 2);
    assert.equal(persisted.nodes[t1Id].status, 'rejected');
    assert.deepEqual(persisted.nodes[t1Id].rejectionHistory, ['Add migration test']);
    assert.deepEqual(persisted.nodes[extraTask.id].prerequisiteIds, [t1Id]);
  });

  it('builds readable deletion impact previews and executes Step 5C prerequisite, safe delete, and isolated Main Goal delete flows', async () => {
    const repo = new MemoryGoalRepository();
    const store = createGoalWorkspaceStore(repo);
    await store.hydrate();

    // Create two independent Main Goals + seed a Demo goal.
    const g1Res = await store.createMainGoal(
      buildCreateMainGoalInput({
        title: 'Primary Workspace Goal',
        useStarterMilestone: true,
        starterMilestone: { title: 'Backend Core' },
        starterTask: { title: 'Write Engine' },
      }),
    );
    const g2Res = await store.createMainGoal(
      buildCreateMainGoalInput({
        title: 'Secondary Goal',
        useStarterMilestone: false,
        starterTask: { title: 'Stay Untouched' },
      }),
    );
    const demoRes = await store.seedSampleGoal();
    assert.equal(g1Res.ok && g2Res.ok && demoRes.ok, true);
    if (!g1Res.ok || !g2Res.ok || !demoRes.ok) return;

    const g1Id = g1Res.goalId;
    const g2Id = g2Res.goalId;
    let g1 = store.getState().goalsById[g1Id];
    const root1 = g1.mainGoalIds[0];
    const msBackend = Object.keys(g1.nodes).find((id) => g1.nodes[id].kind === 'milestone')!;
    const tEngine = Object.keys(g1.nodes).find((id) => g1.nodes[id].kind === 'task')!;

    // Add optional task inside msBackend and required task under root1.
    const tOpt = buildTaskNodeInput(g1, {
      parentId: msBackend,
      title: 'Optional Benchmark',
      isRequired: false,
      requiresApproval: false,
    })!;
    assert.equal((await store.addGoalNode(g1Id, tOpt)).ok, true);

    g1 = store.getState().goalsById[g1Id];
    const tDeploy = buildTaskNodeInput(g1, {
      parentId: root1,
      title: 'Deploy Service',
      isRequired: true,
      requiresApproval: false,
    })!;
    assert.equal((await store.addGoalNode(g1Id, tDeploy)).ok, true);

    // 1. Add prerequisite tDeploy -> tOpt (locks tDeploy); indirect deadlock msBackend -> tDeploy fails cleanly!
    assert.equal((await store.addGoalPrerequisite(g1Id, tDeploy.id, tOpt.id)).ok, true);
    assert.equal(store.getState().goalsById[g1Id].nodes[tDeploy.id].status, 'locked');

    const deadlockAttempt = await store.addGoalPrerequisite(g1Id, msBackend, tDeploy.id);
    assert.equal(deadlockAttempt.ok, false);
    assert.equal(deadlockAttempt.error.code, 'HIERARCHY_DEPENDENCY_DEADLOCK');
    assert.match(
      formatEngineFailureMessage(deadlockAttempt, store.getState().goalsById[g1Id]),
      /"Deploy Service"/,
    );

    // Cross-goal prerequisite attempt via store fails cleanly.
    const g2TaskId = Object.keys(store.getState().goalsById[g2Id].nodes).find(
      (id) => store.getState().goalsById[g2Id].nodes[id].kind === 'task',
    )!;
    const crossGoalPrereq = await store.addGoalPrerequisite(g1Id, tDeploy.id, g2TaskId);
    assert.equal(crossGoalPrereq.ok, false);

    // 2. Inspect deletion impact previews accurately before mutating.
    g1 = store.getState().goalsById[g1Id];
    const soleRequiredPreview = describeNodeDeletionImpact(g1, tEngine);
    assert.equal(soleRequiredPreview.impact.canDeleteWithCascade, false);
    assert.equal(soleRequiredPreview.impact.blockedReasonCode, 'NO_REQUIRED_CHILDREN');
    assert.match(soleRequiredPreview.explanation, /only required child/i);

    const cascadePreview = describeNodeDeletionImpact(g1, msBackend);
    assert.equal(cascadePreview.impact.canDeleteWithoutCascade, false);
    assert.equal(cascadePreview.impact.canDeleteWithCascade, true);
    assert.equal(cascadePreview.hasCascadeOrDetachImpact, true);
    assert.deepEqual(
      cascadePreview.descendants.map((d) => d.title),
      ['Write Engine', 'Optional Benchmark'],
    );
    assert.deepEqual(
      cascadePreview.dependents.map((d) => d.title),
      ['Deploy Service'],
    );

    // 3. Direct delete without cascade fails safely; confirmed cascade + detach succeeds & unlocks tDeploy.
    const unsafeDelete = await store.deleteGoalNode(g1Id, msBackend);
    assert.equal(unsafeDelete.ok, false);
    assert.equal(unsafeDelete.error.code, 'NODE_HAS_CHILDREN');

    const confirmedDelete = await store.deleteGoalNode(g1Id, msBackend, {
      cascadeDescendants: true,
      detachDependents: true,
    });
    assert.equal(confirmedDelete.ok, true);
    const updatedG1 = store.getState().goalsById[g1Id];
    assert.equal(msBackend in updatedG1.nodes, false);
    assert.equal(tOpt.id in updatedG1.nodes, false);
    assert.deepEqual(updatedG1.nodes[tDeploy.id].prerequisiteIds, []);
    assert.equal(updatedG1.nodes[tDeploy.id].status, 'available');

    // Add & remove prerequisite cleanly restores unlock state.
    const tDirect = buildTaskNodeInput(updatedG1, {
      parentId: root1,
      title: 'Smoke Check',
      isRequired: true,
      requiresApproval: false,
    })!;
    assert.equal((await store.addGoalNode(g1Id, tDirect)).ok, true);
    assert.equal((await store.addGoalPrerequisite(g1Id, tDirect.id, tDeploy.id)).ok, true);
    assert.equal(store.getState().goalsById[g1Id].nodes[tDirect.id].status, 'locked');
    assert.equal((await store.removeGoalPrerequisite(g1Id, tDirect.id, tDeploy.id)).ok, true);
    assert.equal(store.getState().goalsById[g1Id].nodes[tDirect.id].status, 'available');

    // 4. Delete Main Goal removes only target Main Goal while leaving Secondary & Demo goals intact across reload.
    const delG1 = await store.deleteMainGoal(g1Id);
    assert.equal(delG1.ok, true);
    const reloaded = createGoalWorkspaceStore(repo);
    await reloaded.hydrate();
    assert.equal(reloaded.getState().goalOrder.length, 2);
    assert.equal(Object.hasOwn(reloaded.getState().goalsById, g1Id), false);
    assert.equal(Object.hasOwn(reloaded.getState().goalsById, g2Id), true);
    assert.equal(Object.hasOwn(reloaded.getState().goalsById, demoRes.goalId), true);
  });
});
