import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GoalGraph, GoalTreeInput } from '@tracci/shared-types';
import {
  addNode,
  addPrerequisite,
  addSubtree,
  approveNode,
  calculateNodeProgress,
  completeNode,
  createGoalGraph,
  recomputeGraph,
  rejectNode,
  startNode,
  submitNode,
  toGoalTree,
} from '../src/index.ts';

function buildMultiGoalSample(): GoalTreeInput[] {
  return [
    {
      id: 'mg-1',
      goalId: 'goal-1',
      parentId: null,
      kind: 'main_goal',
      title: 'Main Goal 1: Foundation',
      order: 0,
      children: [
        {
          id: 'ms-1a',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'milestone',
          title: 'Branch A',
          order: 0,
          children: [
            {
              id: 't-1a-1',
              goalId: 'goal-1',
              parentId: 'ms-1a',
              kind: 'task',
              title: 'Task A1',
              order: 0,
            },
            {
              id: 't-1a-2',
              goalId: 'goal-1',
              parentId: 'ms-1a',
              kind: 'task',
              title: 'Task A2 (Approval)',
              order: 1,
              requiresApproval: true,
            },
          ],
        },
        {
          id: 'ms-1b',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'milestone',
          title: 'Branch B (Parallel)',
          order: 1,
          children: [
            {
              id: 't-1b-1',
              goalId: 'goal-1',
              parentId: 'ms-1b',
              kind: 'task',
              title: 'Task B1',
              order: 0,
            },
          ],
        },
        {
          id: 't-1-final',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          title: 'Integration Task (Needs A & B)',
          order: 2,
          prerequisiteIds: ['ms-1a', 'ms-1b'],
        },
        {
          id: 't-1-opt',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          title: 'Optional Bonus Task',
          order: 3,
          isRequired: false,
        },
      ],
    },
    {
      id: 'mg-2',
      goalId: 'goal-2',
      parentId: null,
      kind: 'main_goal',
      title: 'Main Goal 2: Expansion',
      order: 1,
      children: [
        {
          id: 't-2-1',
          goalId: 'goal-2',
          parentId: 'mg-2',
          kind: 'task',
          title: 'Task 2.1',
          order: 0,
        },
      ],
    },
  ];
}

function unwrapOk(result: ReturnType<typeof createGoalGraph>): GoalGraph {
  assert.equal(result.ok, true, result.ok ? '' : result.error.message);
  return result.graph;
}

describe('@tracci/goal-engine', () => {
  it('normalizes recursive trees, sets mainGoalIds as NodeId[], and round-trips toGoalTree', () => {
    const graph = unwrapOk(createGoalGraph(buildMultiGoalSample()));
    assert.deepEqual(graph.mainGoalIds, ['mg-1', 'mg-2']);
    assert.equal(graph.nodes['mg-1'].goalId, 'goal-1');
    assert.equal(graph.nodes['mg-2'].goalId, 'goal-2');

    const tree1 = toGoalTree(graph, 'mg-1');
    assert.ok(tree1);
    assert.equal(tree1.children.length, 4);
    assert.equal(tree1.children[0].children.length, 2);
  });

  it('enforces strict sequential main-goal locking and unlocks main goal N+1 only when N completes', () => {
    let graph = unwrapOk(createGoalGraph(buildMultiGoalSample()));

    assert.equal(graph.nodes['mg-1'].status, 'available');
    assert.equal(graph.nodes['mg-2'].status, 'locked');
    assert.equal(graph.nodes['t-2-1'].status, 'locked');

    // Locked main goal 2 task cannot start.
    const blockedStart = startNode(graph, 't-2-1');
    assert.equal(blockedStart.ok, false);

    // Parallel sibling branches A and B can both run concurrently.
    graph = unwrapOk(startNode(graph, 't-1a-1'));
    graph = unwrapOk(startNode(graph, 't-1b-1'));
    assert.equal(graph.nodes['t-1a-1'].status, 'in_progress');
    assert.equal(graph.nodes['t-1b-1'].status, 'in_progress');
    assert.equal(graph.nodes['mg-1'].status, 'in_progress');

    // Completing Branch B does not block Branch A; integration task stays locked until BOTH finish.
    graph = unwrapOk(completeNode(graph, 't-1b-1'));
    assert.equal(graph.nodes['ms-1b'].status, 'completed');
    assert.equal(graph.nodes['t-1-final'].status, 'locked');

    // Complete Task A1 and submit/approve/complete Task A2.
    graph = unwrapOk(completeNode(graph, 't-1a-1'));
    graph = unwrapOk(startNode(graph, 't-1a-2'));
    graph = unwrapOk(submitNode(graph, 't-1a-2'));
    assert.equal(graph.nodes['ms-1a'].status, 'in_progress');
    assert.equal(graph.nodes['t-1-final'].status, 'locked');
    assert.equal(graph.nodes['mg-2'].status, 'locked');

    graph = unwrapOk(approveNode(graph, 't-1a-2'));
    // Still approved, not completed -> prerequisites and main goal 2 stay locked.
    assert.equal(graph.nodes['t-1-final'].status, 'locked');
    assert.equal(graph.nodes['mg-2'].status, 'locked');

    graph = unwrapOk(completeNode(graph, 't-1a-2'));
    assert.equal(graph.nodes['ms-1a'].status, 'completed');
    assert.equal(graph.nodes['t-1-final'].status, 'available');
    assert.equal(graph.nodes['mg-2'].status, 'locked');

    // Complete integration task; optional task t-1-opt is still available and does NOT block mg-1!
    graph = unwrapOk(startNode(graph, 't-1-final'));
    graph = unwrapOk(completeNode(graph, 't-1-final'));
    assert.equal(graph.nodes['t-1-opt'].status, 'available');
    assert.equal(graph.nodes['mg-1'].status, 'completed');
    assert.equal(graph.nodes['mg-1'].progress, 1);

    // Main Goal 2 and its child unlock deterministically now that Main Goal 1 is completed.
    assert.equal(graph.nodes['mg-2'].status, 'available');
    assert.equal(graph.nodes['t-2-1'].status, 'available');
  });

  it('computes bottom-up progress strictly from required children and rejects manual percentages', () => {
    let graph = unwrapOk(
      createGoalGraph([
        {
          id: 'mg-1',
          goalId: 'goal-1',
          parentId: null,
          kind: 'main_goal',
          title: 'Goal',
          order: 0,
          children: [
            {
              id: 'ms-1',
              goalId: 'goal-1',
              parentId: 'mg-1',
              kind: 'milestone',
              title: 'Milestone 1',
              order: 0,
              children: [
                { id: 't-1', goalId: 'goal-1', parentId: 'ms-1', kind: 'task', title: 'T1', order: 0 },
                { id: 't-2', goalId: 'goal-1', parentId: 'ms-1', kind: 'task', title: 'T2', order: 1 },
              ],
            },
            {
              id: 't-3',
              goalId: 'goal-1',
              parentId: 'mg-1',
              kind: 'task',
              title: 'T3',
              order: 1,
            },
            {
              id: 't-opt',
              goalId: 'goal-1',
              parentId: 'mg-1',
              kind: 'task',
              title: 'Optional',
              order: 2,
              isRequired: false,
            },
          ],
        },
      ]),
    );

    assert.equal(graph.nodes['mg-1'].progress, 0);
    graph = unwrapOk(startNode(graph, 't-1'));
    graph = unwrapOk(completeNode(graph, 't-1'));
    // ms-1 is 0.5; mg-1 has 2 required children (ms-1 at 0.5, t-3 at 0) => (0.5 + 0) / 2 = 0.25.
    assert.equal(graph.nodes['ms-1'].progress, 0.5);
    assert.equal(graph.nodes['mg-1'].progress, 0.25);
    assert.deepEqual(calculateNodeProgress(graph, 'mg-1'), {
      ratio: 0.25,
      percentage: 25,
      completedRequiredChildren: 0,
      totalRequiredChildren: 2,
    });

    // Completing optional task does not affect required progress.
    graph = unwrapOk(startNode(graph, 't-opt'));
    graph = unwrapOk(completeNode(graph, 't-opt'));
    assert.equal(graph.nodes['mg-1'].progress, 0.25);
  });

  it('handles approval-gated parents: submitted on child completion, requires approve + complete', () => {
    let graph = unwrapOk(
      createGoalGraph([
        {
          id: 'mg-1',
          goalId: 'goal-1',
          parentId: null,
          kind: 'main_goal',
          title: 'Reviewed Goal',
          order: 0,
          requiresApproval: true,
          children: [
            { id: 't-1', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'Task 1', order: 0 },
          ],
        },
        {
          id: 'mg-2',
          goalId: 'goal-2',
          parentId: null,
          kind: 'main_goal',
          title: 'Next Goal',
          order: 1,
          children: [
            { id: 't-2', goalId: 'goal-2', parentId: 'mg-2', kind: 'task', title: 'Task 2', order: 0 },
          ],
        },
      ]),
    );

    graph = unwrapOk(startNode(graph, 't-1'));
    graph = unwrapOk(completeNode(graph, 't-1'));

    // Parent transitions to submitted, NOT completed; mg-2 stays locked.
    assert.equal(graph.nodes['mg-1'].status, 'submitted');
    assert.equal(graph.nodes['mg-1'].progress, 1);
    assert.equal(graph.nodes['mg-2'].status, 'locked');

    // Cannot complete parent before approval.
    const premature = completeNode(graph, 'mg-1');
    assert.equal(premature.ok, false);

    // Approve -> stays approved (mg-2 still locked).
    graph = unwrapOk(approveNode(graph, 'mg-1'));
    assert.equal(graph.nodes['mg-1'].status, 'approved');
    assert.equal(graph.nodes['mg-2'].status, 'locked');

    // Complete -> mg-1 completed and mg-2 unlocks.
    graph = unwrapOk(completeNode(graph, 'mg-1'));
    assert.equal(graph.nodes['mg-1'].status, 'completed');
    assert.equal(graph.nodes['mg-2'].status, 'available');
  });

  it('preserves rejection reason and history across recovery without silent erasure', () => {
    let graph = unwrapOk(
      createGoalGraph([
        {
          id: 'mg-1',
          goalId: 'goal-1',
          parentId: null,
          kind: 'main_goal',
          title: 'Goal',
          order: 0,
          children: [
            {
              id: 't-1',
              goalId: 'goal-1',
              parentId: 'mg-1',
              kind: 'task',
              title: 'Reviewed Task',
              order: 0,
              requiresApproval: true,
            },
          ],
        },
      ]),
    );

    graph = unwrapOk(startNode(graph, 't-1'));
    graph = unwrapOk(submitNode(graph, 't-1'));
    graph = unwrapOk(rejectNode(graph, 't-1', 'Missing verification notes'));
    assert.equal(graph.nodes['t-1'].status, 'rejected');
    assert.equal(graph.nodes['t-1'].rejectionReason, 'Missing verification notes');
    assert.deepEqual(graph.nodes['t-1'].rejectionHistory, ['Missing verification notes']);

    // Recover: start -> submit -> reject again -> start -> submit -> approve -> complete
    graph = unwrapOk(startNode(graph, 't-1'));
    assert.equal(graph.nodes['t-1'].rejectionReason, 'Missing verification notes');
    graph = unwrapOk(submitNode(graph, 't-1'));
    graph = unwrapOk(rejectNode(graph, 't-1', 'Still incomplete'));
    graph = unwrapOk(startNode(graph, 't-1'));
    graph = unwrapOk(submitNode(graph, 't-1'));
    graph = unwrapOk(approveNode(graph, 't-1'));
    graph = unwrapOk(completeNode(graph, 't-1'));

    assert.equal(graph.nodes['t-1'].status, 'completed');
    assert.equal(graph.nodes['t-1'].rejectionReason, 'Still incomplete');
    assert.deepEqual(graph.nodes['t-1'].rejectionHistory, [
      'Missing verification notes',
      'Still incomplete',
    ]);
  });

  it('re-opens a previously completed parent when a new required child is added', () => {
    let graph = unwrapOk(
      createGoalGraph([
        {
          id: 'mg-1',
          goalId: 'goal-1',
          parentId: null,
          kind: 'main_goal',
          title: 'Goal 1',
          order: 0,
          children: [
            { id: 't-1', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'Task 1', order: 0 },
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
            { id: 't-2', goalId: 'goal-2', parentId: 'mg-2', kind: 'task', title: 'Task 2', order: 0 },
          ],
        },
      ]),
    );

    graph = unwrapOk(startNode(graph, 't-1'));
    graph = unwrapOk(completeNode(graph, 't-1'));
    assert.equal(graph.nodes['mg-1'].status, 'completed');
    assert.equal(graph.nodes['mg-1'].progress, 1);
    assert.equal(graph.nodes['mg-2'].status, 'available');

    // Adding a new required child re-opens mg-1, drops progress to 0.5, and re-locks mg-2.
    graph = unwrapOk(
      addNode(graph, {
        id: 't-1b',
        goalId: 'goal-1',
        parentId: 'mg-1',
        kind: 'task',
        title: 'Task 1B',
        order: 1,
        isRequired: true,
      }),
    );
    assert.equal(graph.nodes['mg-1'].status, 'in_progress');
    assert.equal(graph.nodes['mg-1'].progress, 0.5);
    assert.equal(graph.nodes['mg-2'].status, 'locked');

    // Adding a nested subtree under mg-1 works atomically too.
    graph = unwrapOk(
      addSubtree(graph, 'mg-1', {
        id: 'ms-new',
        goalId: 'goal-1',
        parentId: 'mg-1',
        kind: 'milestone',
        title: 'New Milestone',
        order: 2,
        children: [
          {
            id: 't-new-1',
            goalId: 'goal-1',
            parentId: 'ms-new',
            kind: 'task',
            title: 'New Subtask',
            order: 0,
          },
        ],
      }),
    );
    assert.equal(Number(graph.nodes['mg-1'].progress.toFixed(2)), 0.33);
  });

  it('keeps empty parents and zero-required-children parents at 0 progress and never auto-completes', () => {
    const emptyParentGraph: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': {
          id: 'mg-1',
          goalId: 'goal-1',
          parentId: null,
          kind: 'main_goal',
          title: 'Empty Main Goal',
          order: 0,
          status: 'available',
          prerequisiteIds: [],
          requiresApproval: false,
          isRequired: true,
          progress: 0,
        },
      },
    };

    const recomputedEmpty = recomputeGraph(emptyParentGraph);
    assert.equal(recomputedEmpty.nodes['mg-1'].progress, 0);
    assert.equal(recomputedEmpty.nodes['mg-1'].status, 'available');
    assert.equal(calculateNodeProgress(recomputedEmpty, 'mg-1').ratio, 0);

    const onlyOptionalGraph: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': {
          id: 'mg-1',
          goalId: 'goal-1',
          parentId: null,
          kind: 'main_goal',
          title: 'Only Optional Goal',
          order: 0,
          status: 'available',
          prerequisiteIds: [],
          requiresApproval: false,
          isRequired: true,
          progress: 0,
        },
        't-opt': {
          id: 't-opt',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          title: 'Optional Task',
          order: 0,
          status: 'completed',
          prerequisiteIds: [],
          requiresApproval: false,
          isRequired: false,
          progress: 1,
        },
      },
    };

    const recomputedOptional = recomputeGraph(onlyOptionalGraph);
    assert.equal(recomputedOptional.nodes['mg-1'].progress, 0);
    assert.notEqual(recomputedOptional.nodes['mg-1'].status, 'completed');
  });

  it('does not mutate the original graph on failed actions or cycle rejections', () => {
    const original = unwrapOk(createGoalGraph(buildMultiGoalSample()));
    const snapshot = JSON.stringify(original);

    const cycleAttempt = addPrerequisite(original, 't-1a-1', 't-1-final');
    assert.equal(cycleAttempt.ok, false);
    assert.equal(cycleAttempt.error.code, 'CIRCULAR_DEPENDENCY');
    assert.equal(JSON.stringify(original), snapshot);

    const lockedAttempt = completeNode(original, 't-1-final');
    assert.equal(lockedAttempt.ok, false);
    assert.equal(JSON.stringify(original), snapshot);

    // Rejects reopening an earlier main goal once a later main goal is already active.
    let progressed = unwrapOk(startNode(original, 't-1a-1'));
    progressed = unwrapOk(completeNode(progressed, 't-1a-1'));
    progressed = unwrapOk(startNode(progressed, 't-1a-2'));
    progressed = unwrapOk(submitNode(progressed, 't-1a-2'));
    progressed = unwrapOk(approveNode(progressed, 't-1a-2'));
    progressed = unwrapOk(completeNode(progressed, 't-1a-2'));
    progressed = unwrapOk(startNode(progressed, 't-1b-1'));
    progressed = unwrapOk(completeNode(progressed, 't-1b-1'));
    progressed = unwrapOk(startNode(progressed, 't-1-final'));
    progressed = unwrapOk(completeNode(progressed, 't-1-final'));
    progressed = unwrapOk(startNode(progressed, 't-2-1'));
    const activeSnapshot = JSON.stringify(progressed);

    const illegalReopen = addNode(progressed, {
      id: 't-1-extra',
      goalId: 'goal-1',
      parentId: 'mg-1',
      kind: 'task',
      title: 'Late Task',
      order: 99,
      isRequired: true,
    });
    assert.equal(illegalReopen.ok, false);
    assert.equal(JSON.stringify(progressed), activeSnapshot);
  });
});
