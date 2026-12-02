import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GoalGraph, GoalTreeInput } from '@tracci/shared-types';
import {
  addNode,
  addPrerequisite,
  addSubtree,
  analyzeNodeDeletion,
  approveNode,
  calculateNodeProgress,
  completeNode,
  createGoalGraph,
  deleteNode,
  flattenGoalTrees,
  recomputeGraph,
  rejectNode,
  removePrerequisite,
  reopenNode,
  startNode,
  submitNode,
  toGoalTree,
  updateNode,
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

  it('supports unlimited independent active main goals without cross-goal locking or interference', () => {
    let graph = unwrapOk(createGoalGraph(buildMultiGoalSample()));

    // Both main goals and their unblocked tasks are immediately available on creation.
    assert.equal(graph.nodes['mg-1'].status, 'available');
    assert.equal(graph.nodes['mg-2'].status, 'available');
    assert.equal(graph.nodes['t-2-1'].status, 'available');

    // Both main goals can be active simultaneously alongside parallel sibling branches.
    graph = unwrapOk(startNode(graph, 't-1a-1'));
    graph = unwrapOk(startNode(graph, 't-1b-1'));
    graph = unwrapOk(startNode(graph, 't-2-1'));
    assert.equal(graph.nodes['mg-1'].status, 'in_progress');
    assert.equal(graph.nodes['mg-2'].status, 'in_progress');
    assert.equal(graph.nodes['t-1a-1'].status, 'in_progress');
    assert.equal(graph.nodes['t-2-1'].status, 'in_progress');

    // Completing Main Goal 2 first does not lock, complete, or modify Main Goal 1.
    const mg1SnapshotBefore = JSON.stringify(graph.nodes['mg-1']);
    graph = unwrapOk(completeNode(graph, 't-2-1'));
    assert.equal(graph.nodes['mg-2'].status, 'completed');
    assert.equal(graph.nodes['mg-2'].progress, 1);
    assert.equal(JSON.stringify(graph.nodes['mg-1']), mg1SnapshotBefore);

    // Within Main Goal 1, prerequisites and approval gates continue working normally.
    graph = unwrapOk(completeNode(graph, 't-1b-1'));
    assert.equal(graph.nodes['ms-1b'].status, 'completed');
    assert.equal(graph.nodes['t-1-final'].status, 'locked');

    graph = unwrapOk(completeNode(graph, 't-1a-1'));
    graph = unwrapOk(startNode(graph, 't-1a-2'));
    graph = unwrapOk(submitNode(graph, 't-1a-2'));
    assert.equal(graph.nodes['ms-1a'].status, 'in_progress');
    assert.equal(graph.nodes['t-1-final'].status, 'locked');

    graph = unwrapOk(approveNode(graph, 't-1a-2'));
    assert.equal(graph.nodes['t-1-final'].status, 'locked');

    graph = unwrapOk(completeNode(graph, 't-1a-2'));
    assert.equal(graph.nodes['ms-1a'].status, 'completed');
    assert.equal(graph.nodes['t-1-final'].status, 'available');

    // Independent progress calculation per main goal.
    assert.deepEqual(calculateNodeProgress(graph, 'mg-2'), {
      ratio: 1,
      percentage: 100,
      completedRequiredChildren: 1,
      totalRequiredChildren: 1,
    });
    assert.equal(calculateNodeProgress(graph, 'mg-1').completedRequiredChildren, 2);
    assert.equal(calculateNodeProgress(graph, 'mg-1').totalRequiredChildren, 3);

    // Completing Main Goal 1 (with optional t-1-opt untouched) leaves Main Goal 2 untouched.
    graph = unwrapOk(startNode(graph, 't-1-final'));
    graph = unwrapOk(completeNode(graph, 't-1-final'));
    assert.equal(graph.nodes['t-1-opt'].status, 'available');
    assert.equal(graph.nodes['mg-1'].status, 'completed');
    assert.equal(graph.nodes['mg-1'].progress, 1);
    assert.equal(graph.nodes['mg-2'].status, 'completed');
  });

  it('keeps other main goals unaffected when creating a second goal or completing the first', () => {
    let graph = unwrapOk(
      createGoalGraph([
        {
          id: 'mg-a',
          goalId: 'goal-a',
          parentId: null,
          kind: 'main_goal',
          title: 'Goal A',
          order: 0,
          children: [
            { id: 't-a1', goalId: 'goal-a', parentId: 'mg-a', kind: 'task', title: 'A1', order: 0 },
            { id: 't-a2', goalId: 'goal-a', parentId: 'mg-a', kind: 'task', title: 'A2', order: 1 },
          ],
        },
        {
          id: 'mg-b',
          goalId: 'goal-b',
          parentId: null,
          kind: 'main_goal',
          title: 'Goal B',
          order: 1,
          children: [
            { id: 't-b1', goalId: 'goal-b', parentId: 'mg-b', kind: 'task', title: 'B1', order: 0 },
            { id: 't-b2', goalId: 'goal-b', parentId: 'mg-b', kind: 'task', title: 'B2', order: 1 },
          ],
        },
        {
          id: 'mg-c',
          goalId: 'goal-c',
          parentId: null,
          kind: 'main_goal',
          title: 'Goal C',
          order: 2,
          children: [
            { id: 't-c1', goalId: 'goal-c', parentId: 'mg-c', kind: 'task', title: 'C1', order: 0 },
          ],
        },
      ]),
    );

    // All three main goals start unlocked and at 0% progress.
    assert.equal(graph.nodes['mg-a'].status, 'available');
    assert.equal(graph.nodes['mg-b'].status, 'available');
    assert.equal(graph.nodes['mg-c'].status, 'available');

    // Progress Goal A to 50%, Goal B to 50% concurrently, leave Goal C available at 0%.
    graph = unwrapOk(startNode(graph, 't-a1'));
    graph = unwrapOk(completeNode(graph, 't-a1'));
    graph = unwrapOk(startNode(graph, 't-b1'));
    assert.equal(calculateNodeProgress(graph, 'mg-a').percentage, 50);
    assert.equal(calculateNodeProgress(graph, 'mg-b').percentage, 0);
    assert.equal(calculateNodeProgress(graph, 'mg-c').percentage, 0);
    assert.equal(graph.nodes['mg-a'].status, 'in_progress');
    assert.equal(graph.nodes['mg-b'].status, 'in_progress');
    assert.equal(graph.nodes['mg-c'].status, 'available');

    // Completing Goal A does not modify Goal B or Goal C.
    graph = unwrapOk(startNode(graph, 't-a2'));
    graph = unwrapOk(completeNode(graph, 't-a2'));
    assert.equal(graph.nodes['mg-a'].status, 'completed');
    assert.equal(graph.nodes['mg-b'].status, 'in_progress');
    assert.equal(graph.nodes['t-b1'].status, 'in_progress');
    assert.equal(graph.nodes['t-b2'].status, 'available');
    assert.equal(graph.nodes['mg-c'].status, 'available');
    assert.equal(graph.nodes['t-c1'].status, 'available');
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

    // Parent transitions to submitted, NOT completed; independent mg-2 stays available.
    assert.equal(graph.nodes['mg-1'].status, 'submitted');
    assert.equal(graph.nodes['mg-1'].progress, 1);
    assert.equal(graph.nodes['mg-2'].status, 'available');

    // Cannot complete parent before approval.
    const premature = completeNode(graph, 'mg-1');
    assert.equal(premature.ok, false);

    // Approve -> stays approved; mg-2 remains unchanged.
    graph = unwrapOk(approveNode(graph, 'mg-1'));
    assert.equal(graph.nodes['mg-1'].status, 'approved');
    assert.equal(graph.nodes['mg-2'].status, 'available');

    // Complete -> mg-1 completed; mg-2 remains independent and unmodified.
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

    // Adding a new required child re-opens mg-1 and drops progress to 0.5 without affecting mg-2.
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
    assert.equal(graph.nodes['mg-2'].status, 'available');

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
    assert.equal(cycleAttempt.error.code, 'HIERARCHY_DEPENDENCY_DEADLOCK');
    assert.equal(JSON.stringify(original), snapshot);

    // Ordinary sibling prerequisite cycle returns CIRCULAR_DEPENDENCY without mutating graph.
    const withPrereq = unwrapOk(addPrerequisite(original, 't-1a-2', 't-1a-1'));
    const withPrereqSnapshot = JSON.stringify(withPrereq);
    const ordinaryCycle = addPrerequisite(withPrereq, 't-1a-1', 't-1a-2');
    assert.equal(ordinaryCycle.ok, false);
    assert.equal(ordinaryCycle.error.code, 'CIRCULAR_DEPENDENCY');
    assert.equal(JSON.stringify(withPrereq), withPrereqSnapshot);

    const lockedAttempt = completeNode(original, 't-1-final');
    assert.equal(lockedAttempt.ok, false);
    assert.equal(JSON.stringify(original), snapshot);

    // Reopening a completed earlier main goal by adding a required task succeeds even while mg-2 is active.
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

    const allowedReopen = addNode(progressed, {
      id: 't-1-extra',
      goalId: 'goal-1',
      parentId: 'mg-1',
      kind: 'task',
      title: 'Late Task',
      order: 99,
      isRequired: true,
    });
    assert.equal(allowedReopen.ok, true);
    assert.equal(allowedReopen.graph.nodes['mg-1'].status, 'in_progress');
    assert.equal(allowedReopen.graph.nodes['mg-2'].status, 'in_progress');

    // Invalid cross-goal hierarchy additions remain rejected without mutating the graph.
    const activeSnapshot = JSON.stringify(progressed);
    const mismatchAttempt = addNode(progressed, {
      id: 't-bad-goal',
      goalId: 'goal-2',
      parentId: 'mg-1',
      kind: 'task',
      title: 'Mismatched Goal Task',
      order: 100,
    });
    assert.equal(mismatchAttempt.ok, false);
    assert.equal(mismatchAttempt.error.code, 'GOAL_ID_MISMATCH');
    assert.equal(JSON.stringify(progressed), activeSnapshot);
  });

  it('hardens addPrerequisite against cross-goal, self, cycle, deadlock, and unsafe active/completed node edits', () => {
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
            {
              id: 'ms-1',
              goalId: 'goal-1',
              parentId: 'mg-1',
              kind: 'milestone',
              title: 'Milestone 1',
              order: 0,
              children: [
                { id: 't-blocker', goalId: 'goal-1', parentId: 'ms-1', kind: 'task', title: 'Blocker', order: 0 },
                { id: 't-avail', goalId: 'goal-1', parentId: 'ms-1', kind: 'task', title: 'Available', order: 1 },
                { id: 't-prog', goalId: 'goal-1', parentId: 'ms-1', kind: 'task', title: 'In Progress', order: 2 },
                { id: 't-sub', goalId: 'goal-1', parentId: 'ms-1', kind: 'task', title: 'Submitted', order: 3, requiresApproval: true },
                { id: 't-app', goalId: 'goal-1', parentId: 'ms-1', kind: 'task', title: 'Approved', order: 4, requiresApproval: true },
                { id: 't-rej', goalId: 'goal-1', parentId: 'ms-1', kind: 'task', title: 'Rejected', order: 5, requiresApproval: true },
                { id: 't-done', goalId: 'goal-1', parentId: 'ms-1', kind: 'task', title: 'Completed', order: 6 },
                { id: 't-opt', goalId: 'goal-1', parentId: 'ms-1', kind: 'task', title: 'Optional', order: 7, isRequired: false },
              ],
            },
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
            { id: 't-g2', goalId: 'goal-2', parentId: 'mg-2', kind: 'task', title: 'Goal 2 Task', order: 0 },
          ],
        },
      ]),
    );

    graph = unwrapOk(startNode(graph, 't-prog'));
    graph = unwrapOk(startNode(graph, 't-sub'));
    graph = unwrapOk(submitNode(graph, 't-sub'));
    graph = unwrapOk(startNode(graph, 't-app'));
    graph = unwrapOk(submitNode(graph, 't-app'));
    graph = unwrapOk(approveNode(graph, 't-app'));
    graph = unwrapOk(startNode(graph, 't-rej'));
    graph = unwrapOk(submitNode(graph, 't-rej'));
    graph = unwrapOk(rejectNode(graph, 't-rej', 'Needs benchmark'));
    graph = unwrapOk(startNode(graph, 't-done'));
    graph = unwrapOk(completeNode(graph, 't-done'));

    const snapshot = JSON.stringify(graph);

    // 1. Cross-goal prerequisite rejected in both directions (earlier -> later and later -> earlier).
    const cross1to2 = addPrerequisite(graph, 't-avail', 't-g2');
    assert.equal(cross1to2.ok, false);
    assert.equal(cross1to2.error.code, 'CROSS_GOAL_DEPENDENCY');
    assert.equal(JSON.stringify(graph), snapshot);

    const cross2to1 = addPrerequisite(graph, 't-g2', 't-done');
    assert.equal(cross2to1.ok, false);
    assert.equal(cross2to1.error.code, 'CROSS_GOAL_DEPENDENCY');
    assert.equal(JSON.stringify(graph), snapshot);

    // 2. Self-prerequisite rejected.
    const selfAttempt = addPrerequisite(graph, 't-avail', 't-avail');
    assert.equal(selfAttempt.ok, false);
    assert.equal(selfAttempt.error.code, 'SELF_PREREQUISITE');
    assert.equal(JSON.stringify(graph), snapshot);

    // 3. Hierarchy/prerequisite deadlocks rejected (both required and optional descendants).
    const deadlockRequired = addPrerequisite(graph, 'ms-1', 't-avail');
    assert.equal(deadlockRequired.ok, false);
    assert.equal(JSON.stringify(graph), snapshot);

    const deadlockOptional = addPrerequisite(graph, 'ms-1', 't-opt');
    assert.equal(deadlockOptional.ok, false);
    assert.equal(JSON.stringify(graph), snapshot);

    // 4. Incomplete prerequisite rejected atomically for active, review, rejected, and completed nodes.
    for (const protectedId of ['t-prog', 't-sub', 't-app', 't-rej', 't-done'] as const) {
      const attempt = addPrerequisite(graph, protectedId, 't-blocker');
      assert.equal(attempt.ok, false, `Expected failure when gating "${protectedId}" with incomplete prereq`);
      assert.equal(attempt.error.code, 'INVALID_PREREQUISITE_STATE');
      assert.equal(JSON.stringify(graph), snapshot);
    }

    // 5. Adding an already-completed same-goal prerequisite to active/completed nodes is safe and valid.
    const safeCompletedPrereq = addPrerequisite(graph, 't-prog', 't-done');
    assert.equal(safeCompletedPrereq.ok, true);
    assert.equal(safeCompletedPrereq.graph.nodes['t-prog'].status, 'in_progress');
    assert.deepEqual(safeCompletedPrereq.graph.nodes['t-prog'].prerequisiteIds, ['t-done']);

    // 6. Adding an incomplete same-goal prerequisite to an available node locks it safely without touching Goal 2.
    let gated = unwrapOk(addPrerequisite(graph, 't-avail', 't-blocker'));
    assert.equal(gated.nodes['t-avail'].status, 'locked');
    assert.deepEqual(gated.nodes['t-avail'].prerequisiteIds, ['t-blocker']);
    assert.equal(gated.nodes['mg-2'].status, 'available');
    assert.equal(gated.nodes['t-g2'].status, 'available');

    // Circular dependency rejected cleanly once edge exists.
    const gatedSnapshot = JSON.stringify(gated);
    const circularAttempt = addPrerequisite(gated, 't-blocker', 't-avail');
    assert.equal(circularAttempt.ok, false);
    assert.equal(circularAttempt.error.code, 'CIRCULAR_DEPENDENCY');
    assert.equal(JSON.stringify(gated), gatedSnapshot);

    // Completing blocker unlocks t-avail cleanly.
    gated = unwrapOk(startNode(gated, 't-blocker'));
    gated = unwrapOk(completeNode(gated, 't-blocker'));
    assert.equal(gated.nodes['t-avail'].status, 'available');
  });

  it('enforces non-empty trimmed rejection reasons in rejectNode while keeping failed attempts atomic', () => {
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
            { id: 't-sub', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'Submitted Task', order: 0, requiresApproval: true },
            { id: 't-avail', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'Available Task', order: 1, requiresApproval: true },
            { id: 't-prog', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'In Progress Task', order: 2, requiresApproval: true },
            { id: 't-direct', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'Direct Task', order: 3, requiresApproval: false },
            { id: 't-done', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'Completed Task', order: 4 },
            { id: 't-locked', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'Locked Task', order: 5, requiresApproval: true, prerequisiteIds: ['t-avail'] },
          ],
        },
      ]),
    );

    graph = unwrapOk(startNode(graph, 't-sub'));
    graph = unwrapOk(submitNode(graph, 't-sub'));
    graph = unwrapOk(startNode(graph, 't-prog'));
    graph = unwrapOk(startNode(graph, 't-direct'));
    graph = unwrapOk(startNode(graph, 't-done'));
    graph = unwrapOk(completeNode(graph, 't-done'));

    const beforeSnapshot = JSON.stringify(graph);

    // 1. Missing, empty, and whitespace-only reasons fail cleanly without mutating the graph.
    for (const invalidReject of [
      rejectNode(graph, 't-sub'),
      rejectNode(graph, 't-sub', undefined),
      rejectNode(graph, 't-sub', ''),
      rejectNode(graph, 't-sub', '   \n\t  '),
    ]) {
      assert.equal(invalidReject.ok, false);
      assert.equal(invalidReject.error.code, 'REJECTION_REASON_REQUIRED');
      assert.equal(invalidReject.issues?.[0]?.code, 'REJECTION_REASON_REQUIRED');
      assert.equal(JSON.stringify(graph), beforeSnapshot);
    }

    // 2. Rejecting ineligible nodes (available, in_progress, non-approval, completed, locked, missing) fails cleanly.
    for (const ineligibleId of ['t-avail', 't-prog', 't-direct', 't-done', 't-locked'] as const) {
      const ineligible = rejectNode(graph, ineligibleId, 'Valid reason');
      assert.equal(ineligible.ok, false);
      assert.equal(ineligible.error.code, 'INVALID_TRANSITION');
      assert.equal(JSON.stringify(graph), beforeSnapshot);
    }
    const missingNode = rejectNode(graph, 'does-not-exist', 'Valid reason');
    assert.equal(missingNode.ok, false);
    assert.equal(missingNode.error.code, 'INVALID_ID');
    assert.equal(JSON.stringify(graph), beforeSnapshot);

    // 3. Valid reason with surrounding whitespace is trimmed and stored in rejectionReason & rejectionHistory.
    graph = unwrapOk(rejectNode(graph, 't-sub', '   Missing acceptance screenshot  \n'));
    assert.equal(graph.nodes['t-sub'].status, 'rejected');
    assert.equal(graph.nodes['t-sub'].rejectionReason, 'Missing acceptance screenshot');
    assert.deepEqual(graph.nodes['t-sub'].rejectionHistory, ['Missing acceptance screenshot']);

    // 4. Permitted recovery/resubmission preserves existing rejection history, and empty re-reject preserves it too.
    graph = unwrapOk(reopenNode(graph, 't-sub'));
    assert.equal(graph.nodes['t-sub'].status, 'in_progress');
    assert.equal(graph.nodes['t-sub'].rejectionReason, 'Missing acceptance screenshot');
    assert.deepEqual(graph.nodes['t-sub'].rejectionHistory, ['Missing acceptance screenshot']);

    graph = unwrapOk(submitNode(graph, 't-sub'));
    const resubmittedSnapshot = JSON.stringify(graph);
    const secondEmptyReject = rejectNode(graph, 't-sub', '   ');
    assert.equal(secondEmptyReject.ok, false);
    assert.equal(secondEmptyReject.error.code, 'REJECTION_REASON_REQUIRED');
    assert.equal(JSON.stringify(graph), resubmittedSnapshot);

    // Second valid trimmed reason appends without altering the first history entry.
    graph = unwrapOk(rejectNode(graph, 't-sub', '  Still missing latency trace  '));
    assert.equal(graph.nodes['t-sub'].status, 'rejected');
    assert.equal(graph.nodes['t-sub'].rejectionReason, 'Still missing latency trace');
    assert.deepEqual(graph.nodes['t-sub'].rejectionHistory, [
      'Missing acceptance screenshot',
      'Still missing latency trace',
    ]);

    // Full recovery path from rejected -> start -> submit -> approve -> complete keeps rejection history intact.
    graph = unwrapOk(startNode(graph, 't-sub'));
    graph = unwrapOk(submitNode(graph, 't-sub'));
    graph = unwrapOk(approveNode(graph, 't-sub'));
    graph = unwrapOk(completeNode(graph, 't-sub'));
    assert.equal(graph.nodes['t-sub'].status, 'completed');
    assert.deepEqual(graph.nodes['t-sub'].rejectionHistory, [
      'Missing acceptance screenshot',
      'Still missing latency trace',
    ]);
  });

  it('detects direct, indirect multi-hop, and nested hierarchy deadlocks and classifies cycles vs deadlocks atomically', () => {
    // Base tree mirroring Section 3 + nested milestone + independent branch + ordinary tasks.
    const baseGraph = unwrapOk(
      createGoalGraph([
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
              title: 'Parent P',
              order: 0,
              children: [
                { id: 'R', goalId: 'goal-1', parentId: 'P', kind: 'task', title: 'Required R', order: 0, isRequired: true },
                { id: 'O', goalId: 'goal-1', parentId: 'P', kind: 'task', title: 'Optional O', order: 1, isRequired: false },
                {
                  id: 'M',
                  goalId: 'goal-1',
                  parentId: 'P',
                  kind: 'milestone',
                  title: 'Nested M',
                  order: 2,
                  children: [
                    { id: 'MR', goalId: 'goal-1', parentId: 'M', kind: 'task', title: 'Nested Req', order: 0, isRequired: true },
                    { id: 'MO', goalId: 'goal-1', parentId: 'M', kind: 'task', title: 'Nested Opt', order: 1, isRequired: false },
                  ],
                },
              ],
            },
            {
              id: 'B2',
              goalId: 'goal-1',
              parentId: 'mg-1',
              kind: 'milestone',
              title: 'Independent Branch',
              order: 1,
              children: [
                { id: 'X', goalId: 'goal-1', parentId: 'B2', kind: 'task', title: 'Task X', order: 0 },
                { id: 'Y', goalId: 'goal-1', parentId: 'B2', kind: 'task', title: 'Task Y', order: 1 },
                { id: 'Z', goalId: 'goal-1', parentId: 'B2', kind: 'task', title: 'Task Z', order: 2 },
                { id: 'B2_OPT', goalId: 'goal-1', parentId: 'B2', kind: 'task', title: 'Branch 2 Opt', order: 3, isRequired: false },
              ],
            },
          ],
        },
        {
          id: 'mg-other',
          goalId: 'goal-other',
          parentId: null,
          kind: 'main_goal',
          title: 'Other Independent Goal',
          order: 1,
          children: [
            { id: 'T_OTHER', goalId: 'goal-other', parentId: 'mg-other', kind: 'task', title: 'Other Task', order: 0 },
          ],
        },
      ]),
    );

    const baseSnapshot = JSON.stringify(baseGraph);

    // 1. Direct required-descendant deadlock -> HIERARCHY_DEPENDENCY_DEADLOCK + atomic.
    const directReq = addPrerequisite(baseGraph, 'P', 'R');
    assert.equal(directReq.ok, false);
    assert.equal(directReq.error.code, 'HIERARCHY_DEPENDENCY_DEADLOCK');
    assert.equal(JSON.stringify(baseGraph), baseSnapshot);

    // 2. Direct optional-descendant deadlock -> HIERARCHY_DEPENDENCY_DEADLOCK + atomic.
    const directOpt = addPrerequisite(baseGraph, 'P', 'O');
    assert.equal(directOpt.ok, false);
    assert.equal(directOpt.error.code, 'HIERARCHY_DEPENDENCY_DEADLOCK');
    assert.equal(JSON.stringify(baseGraph), baseSnapshot);

    // 3. Valid cross-branch prerequisites in same goal: X depends on optional O, Y depends on X.
    let chainGraph = unwrapOk(addPrerequisite(baseGraph, 'X', 'O'));
    chainGraph = unwrapOk(addPrerequisite(chainGraph, 'Y', 'X'));
    assert.equal(chainGraph.nodes['X'].status, 'locked');
    assert.equal(chainGraph.nodes['Y'].status, 'locked');
    assert.equal(chainGraph.nodes['mg-other'].status, 'available');

    // Exact Section 3 indirect multi-hop optional-descendant deadlock: P -> Y -> X -> O.
    const chainSnapshot = JSON.stringify(chainGraph);
    const indirectAttempt = addPrerequisite(chainGraph, 'P', 'Y');
    assert.equal(indirectAttempt.ok, false);
    assert.equal(indirectAttempt.error.code, 'HIERARCHY_DEPENDENCY_DEADLOCK');
    assert.equal(JSON.stringify(chainGraph), chainSnapshot);

    // Also verify createGoalGraph rejects the pre-built P -> Y -> X -> O graph with HIERARCHY_DEPENDENCY_DEADLOCK.
    const createIndirect = createGoalGraph([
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
            title: 'Parent P',
            order: 0,
            prerequisiteIds: ['Y'],
            children: [
              { id: 'R', goalId: 'goal-1', parentId: 'P', kind: 'task', title: 'Required R', order: 0 },
              { id: 'O', goalId: 'goal-1', parentId: 'P', kind: 'task', title: 'Optional O', order: 1, isRequired: false },
            ],
          },
          { id: 'X', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'X', order: 1, prerequisiteIds: ['O'] },
          { id: 'Y', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'Y', order: 2, prerequisiteIds: ['X'] },
        ],
      },
    ]);
    assert.equal(createIndirect.ok, false);
    assert.equal(createIndirect.error.code, 'HIERARCHY_DEPENDENCY_DEADLOCK');

    // 4. Nested hierarchy multi-hop deadlock: Z -> MO (nested optional under P -> M -> MO), P -> Z.
    let nestedGraph = unwrapOk(addPrerequisite(baseGraph, 'Z', 'MO'));
    const nestedSnapshot = JSON.stringify(nestedGraph);
    const nestedAttempt = addPrerequisite(nestedGraph, 'P', 'Z');
    assert.equal(nestedAttempt.ok, false);
    assert.equal(nestedAttempt.error.code, 'HIERARCHY_DEPENDENCY_DEADLOCK');
    assert.equal(JSON.stringify(nestedGraph), nestedSnapshot);

    // 5. Ordinary prerequisite cycle across sibling tasks -> CIRCULAR_DEPENDENCY + atomic.
    let ordinaryGraph = unwrapOk(addPrerequisite(baseGraph, 'Y', 'X'));
    ordinaryGraph = unwrapOk(addPrerequisite(ordinaryGraph, 'Z', 'Y'));
    const ordinarySnapshot = JSON.stringify(ordinaryGraph);
    const ordinaryCycle = addPrerequisite(ordinaryGraph, 'X', 'Z');
    assert.equal(ordinaryCycle.ok, false);
    assert.equal(ordinaryCycle.error.code, 'CIRCULAR_DEPENDENCY');
    assert.equal(JSON.stringify(ordinaryGraph), ordinarySnapshot);

    // 6. Valid independent branch + optional child depending on parent P, and cross-branch Z -> R -> O without loop.
    let validGraph = unwrapOk(addPrerequisite(baseGraph, 'O', 'P'));
    validGraph = unwrapOk(addPrerequisite(validGraph, 'Z', 'O'));
    validGraph = unwrapOk(addPrerequisite(validGraph, 'B2_OPT', 'R'));
    assert.equal(validGraph.nodes['O'].status, 'locked');
    assert.equal(validGraph.nodes['Z'].status, 'locked');
    assert.equal(validGraph.nodes['B2_OPT'].status, 'locked');
    assert.equal(validGraph.nodes['P'].status, 'available');
    assert.equal(validGraph.nodes['mg-other'].status, 'available');
  });

  it('integrates Phase 1F validation across createGoalGraph and mutations without silently repairing corrupt graphs', () => {
    // 1. Malformed runtime inputs to createGoalGraph fail cleanly instead of crashing or coercing.
    for (const badInput of [
      null,
      'not-an-array',
      [null],
      [
        {
          id: 'mg-1',
          goalId: 'goal-1',
          parentId: null,
          kind: 'main_goal',
          title: 'Goal 1',
          order: 0,
          requiresApproval: false,
          status: 'submitted',
          children: [
            {
              id: 't-1',
              goalId: 'goal-1',
              parentId: 'mg-1',
              kind: 'task',
              title: 'Task 1',
              order: 0,
              status: 'completed',
            },
          ],
        },
      ],
      [
        {
          id: 'mg-bad',
          goalId: 'goal-bad',
          parentId: null,
          kind: 'main_goal',
          title: 'Goal Bad',
          order: 0,
          prerequisiteIds: 'not-an-array',
          children: [
            {
              id: 't-bad',
              goalId: 'goal-bad',
              parentId: 'mg-bad',
              kind: 'task',
              title: 'Task',
              order: 0,
            },
          ],
        },
      ],
      [
        {
          id: 'mg-rej',
          goalId: 'goal-rej',
          parentId: null,
          kind: 'main_goal',
          title: 'Goal Rej',
          order: 0,
          children: [
            {
              id: 't-rej',
              goalId: 'goal-rej',
              parentId: 'mg-rej',
              kind: 'task',
              title: 'Task',
              order: 0,
              requiresApproval: true,
              status: 'rejected',
            },
          ],
        },
      ],
    ]) {
      const res = createGoalGraph(badInput as unknown as Parameters<typeof createGoalGraph>[0]);
      assert.equal(res.ok, false);
    }

    // 2. Corrupted persisted graphs fail all mutation operations cleanly without silent repair.
    const baseValid = unwrapOk(
      createGoalGraph([
        {
          id: 'mg-1',
          goalId: 'goal-1',
          parentId: null,
          kind: 'main_goal',
          title: 'Main Goal',
          order: 0,
          children: [
            { id: 't-1', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'T1', order: 0 },
            { id: 't-2', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'T2', order: 1 },
          ],
        },
      ]),
    );

    const corruptProgressGraph: GoalGraph = {
      ...baseValid,
      nodes: {
        ...baseValid.nodes,
        't-1': { ...baseValid.nodes['t-1'], progress: 0.9 },
      },
    };
    const corruptSnapshot = JSON.stringify(corruptProgressGraph);

    for (const attempt of [
      startNode(corruptProgressGraph, 't-1'),
      addNode(corruptProgressGraph, {
        id: 't-3',
        goalId: 'goal-1',
        parentId: 'mg-1',
        kind: 'task',
        title: 'T3',
        order: 2,
      }),
      addSubtree(corruptProgressGraph, 'mg-1', {
        id: 'ms-new',
        goalId: 'goal-1',
        parentId: 'mg-1',
        kind: 'milestone',
        title: 'MS',
        order: 3,
        children: [{ id: 't-3', goalId: 'goal-1', parentId: 'ms-new', kind: 'task', title: 'T3', order: 0 }],
      }),
      addPrerequisite(corruptProgressGraph, 't-2', 't-1'),
    ]) {
      assert.equal(attempt.ok, false);
      assert.equal(attempt.error.code, 'INVALID_PROGRESS');
      assert.equal(JSON.stringify(corruptProgressGraph), corruptSnapshot);
    }

    // 3. Malformed input to addNode fails atomically without crashing.
    const badAddNode = addNode(baseValid, {
      id: 't-bad',
      goalId: 'goal-1',
      parentId: 'mg-1',
      kind: 'task',
      title: 'T Bad',
      order: 2,
      prerequisiteIds: 'not-array' as unknown as string[],
    });
    assert.equal(badAddNode.ok, false);
    assert.equal(badAddNode.error.code, 'INVALID_PREREQUISITE_LIST');
  });

  it('handles cyclic JavaScript tree objects, repeated branch references, and deeply nested trees safely in flattenGoalTrees', () => {
    // 1. Direct self-referencing child fails without stack overflow or caller mutation.
    const selfTree: GoalTreeInput & { children: GoalTreeInput[] } = {
      id: 'mg-self',
      goalId: 'goal-self',
      parentId: null,
      kind: 'main_goal',
      title: 'Self Cyclic',
      order: 0,
      children: [],
    };
    selfTree.children.push(selfTree);

    const selfFlat = flattenGoalTrees([selfTree]);
    assert.ok(selfFlat.malformedError);
    assert.equal(selfTree.children.length, 1);
    const selfCreate = createGoalGraph([selfTree]);
    assert.equal(selfCreate.ok, false);
    assert.equal(selfCreate.error.code, 'INVALID_GRAPH');

    // 2. Indirect multi-node cyclic JS object references fail cleanly in createGoalGraph and addSubtree.
    const nodeC: GoalTreeInput & { children: GoalTreeInput[] } = {
      id: 'ms-c',
      goalId: 'goal-cyc',
      parentId: 'ms-b',
      kind: 'milestone',
      title: 'C',
      order: 0,
      children: [],
    };
    const nodeB: GoalTreeInput & { children: GoalTreeInput[] } = {
      id: 'ms-b',
      goalId: 'goal-cyc',
      parentId: 'mg-cyc',
      kind: 'milestone',
      title: 'B',
      order: 0,
      children: [nodeC],
    };
    const rootCyc: GoalTreeInput & { children: GoalTreeInput[] } = {
      id: 'mg-cyc',
      goalId: 'goal-cyc',
      parentId: null,
      kind: 'main_goal',
      title: 'Root Cyclic',
      order: 0,
      children: [nodeB],
    };
    nodeC.children.push(nodeB);

    const indirectCreate = createGoalGraph([rootCyc]);
    assert.equal(indirectCreate.ok, false);
    assert.equal(indirectCreate.error.code, 'INVALID_GRAPH');

    const baseGraph = unwrapOk(
      createGoalGraph([
        {
          id: 'mg-base',
          goalId: 'goal-base',
          parentId: null,
          kind: 'main_goal',
          title: 'Base Goal',
          order: 0,
          children: [{ id: 't-base', goalId: 'goal-base', parentId: 'mg-base', kind: 'task', title: 'Base Task', order: 0 }],
        },
      ]),
    );
    const baseSnapshot = JSON.stringify(baseGraph);
    const cycSubtree = addSubtree(baseGraph, 'mg-base', nodeB);
    assert.equal(cycSubtree.ok, false);
    assert.equal(cycSubtree.error.code, 'INVALID_NODE');
    assert.equal(JSON.stringify(baseGraph), baseSnapshot);

    // 3. Repeated object references across different branches report duplicate ID cleanly without throwing.
    const sharedTask: GoalTreeInput = {
      id: 't-shared',
      goalId: 'goal-rep',
      parentId: 'ms-1',
      kind: 'task',
      title: 'Shared Task',
      order: 0,
    };
    const repeatedTree: GoalTreeInput = {
      id: 'mg-rep',
      goalId: 'goal-rep',
      parentId: null,
      kind: 'main_goal',
      title: 'Repeated Ref Goal',
      order: 0,
      children: [
        {
          id: 'ms-1',
          goalId: 'goal-rep',
          parentId: 'mg-rep',
          kind: 'milestone',
          title: 'MS 1',
          order: 0,
          children: [sharedTask],
        },
        {
          id: 'ms-2',
          goalId: 'goal-rep',
          parentId: 'mg-rep',
          kind: 'milestone',
          title: 'MS 2',
          order: 1,
          children: [sharedTask],
        },
      ],
    };
    const repeatedFlat = flattenGoalTrees([repeatedTree]);
    assert.deepEqual(repeatedFlat.duplicateIds, ['t-shared']);
    const repeatedCreate = createGoalGraph([repeatedTree]);
    assert.equal(repeatedCreate.ok, false);
    assert.equal(repeatedCreate.error.code, 'DUPLICATE_NODE_ID');

    // 4. Duplicate node IDs across distinct objects report DUPLICATE_NODE_ID cleanly.
    const distinctDupCreate = createGoalGraph([
      {
        id: 'mg-dup',
        goalId: 'goal-dup',
        parentId: null,
        kind: 'main_goal',
        title: 'Dup Goal',
        order: 0,
        children: [
          { id: 't-dup', goalId: 'goal-dup', parentId: 'mg-dup', kind: 'task', title: 'First', order: 0 },
          { id: 't-dup', goalId: 'goal-dup', parentId: 'mg-dup', kind: 'task', title: 'Second', order: 1 },
        ],
      },
    ]);
    assert.equal(distinctDupCreate.ok, false);
    assert.equal(distinctDupCreate.error.code, 'DUPLICATE_NODE_ID');

    // 5. Normal deeply nested valid tree succeeds.
    const deepCreate = createGoalGraph([
      {
        id: 'mg-deep',
        goalId: 'goal-deep',
        parentId: null,
        kind: 'main_goal',
        title: 'Deep Goal',
        order: 0,
        children: [
          {
            id: 'ms-l1',
            goalId: 'goal-deep',
            parentId: 'mg-deep',
            kind: 'milestone',
            title: 'L1',
            order: 0,
            children: [
              {
                id: 'ms-l2',
                goalId: 'goal-deep',
                parentId: 'ms-l1',
                kind: 'milestone',
                title: 'L2',
                order: 0,
                children: [
                  {
                    id: 'ms-l3',
                    goalId: 'goal-deep',
                    parentId: 'ms-l2',
                    kind: 'milestone',
                    title: 'L3',
                    order: 0,
                    children: [
                      {
                        id: 't-deep-leaf',
                        goalId: 'goal-deep',
                        parentId: 'ms-l3',
                        kind: 'task',
                        title: 'Deep Leaf',
                        order: 0,
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ]);
    assert.equal(deepCreate.ok, true);
    assert.equal(deepCreate.graph.nodes['t-deep-leaf'].status, 'available');
  });

  it('supports prototype-sensitive IDs (constructor, toString, __proto__) without colliding or mutating prototypes', () => {
    // 1. Genuinely missing prototype-sensitive IDs fail cleanly on transitions, prerequisites, and addSubtree.
    let base = unwrapOk(
      createGoalGraph([
        {
          id: 'mg-safe',
          goalId: 'goal-safe',
          parentId: null,
          kind: 'main_goal',
          title: 'Safe Goal',
          order: 0,
          children: [
            { id: 't-safe', goalId: 'goal-safe', parentId: 'mg-safe', kind: 'task', title: 'Safe Task', order: 0 },
          ],
        },
      ]),
    );
    const baseSnapshot = JSON.stringify(base);
    for (const missingKey of ['constructor', 'toString', '__proto__'] as const) {
      const startMissing = startNode(base, missingKey);
      assert.equal(startMissing.ok, false);
      assert.equal(startMissing.error.code, 'INVALID_ID');

      const prereqMissing = addPrerequisite(base, 't-safe', missingKey);
      assert.equal(prereqMissing.ok, false);
      assert.equal(prereqMissing.error.code, 'MISSING_PREREQUISITE');

      const subtreeMissing = addSubtree(base, missingKey, {
        id: 't-child',
        goalId: 'goal-safe',
        parentId: missingKey,
        kind: 'task',
        title: 'Child',
        order: 0,
      });
      assert.equal(subtreeMissing.ok, false);
      assert.equal(subtreeMissing.error.code, 'MISSING_PARENT');

      assert.equal(toGoalTree(base, missingKey), null);
      assert.equal(calculateNodeProgress(base, missingKey).totalRequiredChildren, 0);
      assert.equal(JSON.stringify(base), baseSnapshot);
    }

    // 2. Creating and mutating nodes named "constructor", "toString", and "__proto__" preserves prototypes and JSON.
    let protoGraph = unwrapOk(
      createGoalGraph([
        {
          id: 'constructor',
          goalId: 'goal-proto',
          parentId: null,
          kind: 'main_goal',
          title: 'Constructor Root',
          order: 0,
          children: [
            {
              id: 'toString',
              goalId: 'goal-proto',
              parentId: 'constructor',
              kind: 'task',
              title: 'ToString Task',
              order: 0,
              requiresApproval: true,
            },
          ],
        },
      ]),
    );

    protoGraph = unwrapOk(
      addNode(protoGraph, {
        id: '__proto__',
        goalId: 'goal-proto',
        parentId: 'constructor',
        kind: 'task',
        title: 'Proto Task',
        order: 1,
      }),
    );

    assert.equal(Object.getPrototypeOf(protoGraph.nodes), Object.prototype);
    assert.equal(Object.hasOwn(protoGraph.nodes, 'constructor'), true);
    assert.equal(Object.hasOwn(protoGraph.nodes, 'toString'), true);
    assert.equal(Object.hasOwn(protoGraph.nodes, '__proto__'), true);
    assert.equal(({} as Record<string, unknown>).title, undefined);

    // 3. Prerequisites & full lifecycle transitions on "constructor", "toString", and "__proto__".
    protoGraph = unwrapOk(addPrerequisite(protoGraph, '__proto__', 'toString'));
    assert.equal(protoGraph.nodes['__proto__'].status, 'locked');

    protoGraph = unwrapOk(startNode(protoGraph, 'toString'));
    protoGraph = unwrapOk(submitNode(protoGraph, 'toString'));
    protoGraph = unwrapOk(rejectNode(protoGraph, 'toString', 'Retry with check'));
    assert.equal(protoGraph.nodes['toString'].status, 'rejected');

    protoGraph = unwrapOk(reopenNode(protoGraph, 'toString'));
    protoGraph = unwrapOk(submitNode(protoGraph, 'toString'));
    protoGraph = unwrapOk(approveNode(protoGraph, 'toString'));
    protoGraph = unwrapOk(completeNode(protoGraph, 'toString'));

    assert.equal(protoGraph.nodes['toString'].status, 'completed');
    assert.equal(protoGraph.nodes['__proto__'].status, 'available');

    protoGraph = unwrapOk(startNode(protoGraph, '__proto__'));
    protoGraph = unwrapOk(completeNode(protoGraph, '__proto__'));
    assert.equal(protoGraph.nodes['constructor'].status, 'completed');
    assert.equal(protoGraph.nodes['constructor'].progress, 1);

    // Round-trip JSON serialization retains all three prototype-sensitive own entries cleanly.
    const roundTripped = JSON.parse(JSON.stringify(protoGraph)) as GoalGraph;
    assert.equal(Object.getPrototypeOf(roundTripped.nodes), Object.prototype);
    assert.equal(roundTripped.nodes['__proto__'].status, 'completed');
    assert.equal(roundTripped.nodes['constructor'].progress, 1);

    // Adding a duplicate "__proto__" node still fails atomically.
    const dupProto = addNode(protoGraph, {
      id: '__proto__',
      goalId: 'goal-proto',
      parentId: 'constructor',
      kind: 'task',
      title: 'Duplicate Proto',
      order: 2,
    });
    assert.equal(dupProto.ok, false);
    assert.equal(dupProto.error.code, 'DUPLICATE_NODE_ID');
  });

  it('preserves optional priority and YYYY-MM-DD deadline through normalizeNodeInput, createGoalGraph, addNode, and toGoalTree', () => {
    let graph = unwrapOk(
      createGoalGraph([
        {
          id: 'mg-meta',
          goalId: 'goal-meta',
          parentId: null,
          kind: 'main_goal',
          title: 'Launch Beta',
          description: 'Ship initial public release',
          priority: 'critical',
          deadline: '2026-12-15',
          order: 0,
          children: [
            {
              id: 't-meta-1',
              goalId: 'goal-meta',
              parentId: 'mg-meta',
              kind: 'task',
              title: 'Prepare release notes',
              priority: 'high',
              deadline: '2024-02-29',
              order: 0,
            },
          ],
        },
      ]),
    );

    assert.equal(graph.nodes['mg-meta'].priority, 'critical');
    assert.equal(graph.nodes['mg-meta'].deadline, '2026-12-15');
    assert.equal(graph.nodes['t-meta-1'].priority, 'high');
    assert.equal(graph.nodes['t-meta-1'].deadline, '2024-02-29');

    graph = unwrapOk(
      addNode(graph, {
        id: 't-meta-2',
        goalId: 'goal-meta',
        parentId: 'mg-meta',
        kind: 'task',
        title: 'Tag build',
        priority: 'low',
        deadline: '2026-12-10',
        order: 1,
      }),
    );
    assert.equal(graph.nodes['t-meta-2'].priority, 'low');
    assert.equal(graph.nodes['t-meta-2'].deadline, '2026-12-10');

    const tree = toGoalTree(graph, 'mg-meta');
    assert.ok(tree);
    assert.equal(tree.priority, 'critical');
    assert.equal(tree.deadline, '2026-12-15');
    assert.equal(tree.children[0].priority, 'high');
    assert.equal(tree.children[1].deadline, '2026-12-10');

    // Invalid metadata is rejected cleanly without silent repair.
    const badDeadlineCreate = createGoalGraph([
      {
        id: 'mg-bad-date',
        goalId: 'goal-bad-date',
        parentId: null,
        kind: 'main_goal',
        title: 'Bad Date Goal',
        deadline: '2025-02-29',
        order: 0,
        children: [
          {
            id: 't-bad-date',
            goalId: 'goal-bad-date',
            parentId: 'mg-bad-date',
            kind: 'task',
            title: 'Task',
            order: 0,
          },
        ],
      },
    ]);
    assert.equal(badDeadlineCreate.ok, false);
    assert.equal(badDeadlineCreate.error.code, 'INVALID_DEADLINE');
  });

  it('updates node fields atomically via updateNode while enforcing invariants and recomputing progress/status', () => {
    let graph = unwrapOk(
      createGoalGraph([
        {
          id: 'mg-edit',
          goalId: 'goal-edit',
          parentId: null,
          kind: 'main_goal',
          title: 'Original Goal',
          priority: 'medium',
          deadline: '2026-12-01',
          order: 0,
          children: [
            {
              id: 't-req',
              goalId: 'goal-edit',
              parentId: 'mg-edit',
              kind: 'task',
              title: 'Required Task',
              order: 0,
              isRequired: true,
              requiresApproval: true,
            },
            {
              id: 't-opt',
              goalId: 'goal-edit',
              parentId: 'mg-edit',
              kind: 'task',
              title: 'Optional Task',
              order: 1,
              isRequired: false,
            },
          ],
        },
      ]),
    );

    // 1. Update and clear optional metadata cleanly.
    graph = unwrapOk(
      updateNode(graph, 'mg-edit', {
        title: 'Updated Goal',
        description: 'Added scope notes',
        priority: 'high',
        deadline: '2026-12-20',
      }),
    );
    assert.equal(graph.nodes['mg-edit'].title, 'Updated Goal');
    assert.equal(graph.nodes['mg-edit'].description, 'Added scope notes');
    assert.equal(graph.nodes['mg-edit'].priority, 'high');
    assert.equal(graph.nodes['mg-edit'].deadline, '2026-12-20');

    graph = unwrapOk(
      updateNode(graph, 'mg-edit', {
        description: null,
        priority: null,
        deadline: null,
      }),
    );
    assert.equal('description' in graph.nodes['mg-edit'], false);
    assert.equal('priority' in graph.nodes['mg-edit'], false);
    assert.equal('deadline' in graph.nodes['mg-edit'], false);

    // 2. Reject invalid updates atomically without mutating original graph.
    const snapshot = JSON.stringify(graph);
    const emptyTitleRes = updateNode(graph, 'mg-edit', { title: '   ' });
    assert.equal(emptyTitleRes.ok, false);
    assert.equal(emptyTitleRes.error.code, 'EMPTY_TITLE');

    const badDateRes = updateNode(graph, 'mg-edit', { deadline: '2026-02-31' });
    assert.equal(badDateRes.ok, false);
    assert.equal(badDateRes.error.code, 'INVALID_DEADLINE');

    const badPriorityRes = updateNode(graph, 'mg-edit', {
      priority: 'urgent' as unknown as GoalGraph['nodes'][string]['priority'],
    });
    assert.equal(badPriorityRes.ok, false);
    assert.equal(badPriorityRes.error.code, 'INVALID_PRIORITY');

    const lastRequiredRes = updateNode(graph, 't-req', { isRequired: false });
    assert.equal(lastRequiredRes.ok, false);
    assert.equal(lastRequiredRes.error.code, 'NO_REQUIRED_CHILDREN');
    assert.equal(JSON.stringify(graph), snapshot);

    // 3. Cannot set requiresApproval=false while task is submitted.
    graph = unwrapOk(startNode(graph, 't-req'));
    graph = unwrapOk(submitNode(graph, 't-req'));
    const disableApprovalWhileSubmitted = updateNode(graph, 't-req', { requiresApproval: false });
    assert.equal(disableApprovalWhileSubmitted.ok, false);
    assert.equal(disableApprovalWhileSubmitted.error.code, 'INVALID_APPROVAL_STATE');

    // 4. Complete t-req -> mg-edit completes; making incomplete t-opt required reopens mg-edit & halves progress.
    graph = unwrapOk(approveNode(graph, 't-req'));
    graph = unwrapOk(completeNode(graph, 't-req'));
    assert.equal(graph.nodes['mg-edit'].status, 'completed');
    assert.equal(graph.nodes['mg-edit'].progress, 1);

    graph = unwrapOk(updateNode(graph, 't-opt', { isRequired: true }));
    assert.equal(graph.nodes['t-opt'].isRequired, true);
    assert.equal(graph.nodes['mg-edit'].status, 'in_progress');
    assert.equal(graph.nodes['mg-edit'].progress, 0.5);
  });

  it('removes prerequisites and safely analyzes/deletes nodes with prototype-safe atomic checks', () => {
    let graph = unwrapOk(
      createGoalGraph([
        {
          id: 'mg-del',
          goalId: 'goal-del',
          parentId: null,
          kind: 'main_goal',
          title: 'Deletion Goal',
          order: 0,
          children: [
            {
              id: 'ms-1',
              goalId: 'goal-del',
              parentId: 'mg-del',
              kind: 'milestone',
              title: 'Milestone 1',
              order: 0,
              children: [
                { id: 't-1', goalId: 'goal-del', parentId: 'ms-1', kind: 'task', title: 'Task 1', order: 0 },
                { id: 't-2', goalId: 'goal-del', parentId: 'ms-1', kind: 'task', title: 'Task 2', order: 1, isRequired: false },
              ],
            },
            {
              id: 'ms-2',
              goalId: 'goal-del',
              parentId: 'mg-del',
              kind: 'milestone',
              title: 'Milestone 2',
              order: 1,
              children: [
                { id: 't-3', goalId: 'goal-del', parentId: 'ms-2', kind: 'task', title: 'Task 3', order: 0, prerequisiteIds: ['t-1'] },
              ],
            },
          ],
        },
      ]),
    );

    assert.equal(graph.nodes['t-3'].status, 'locked');

    // 1. removePrerequisite unlocks t-3 cleanly and rejects removing missing prerequisite.
    const missingRemove = removePrerequisite(graph, 't-3', 't-2');
    assert.equal(missingRemove.ok, false);
    assert.equal(missingRemove.error.code, 'MISSING_PREREQUISITE');

    const unlockedGraph = unwrapOk(removePrerequisite(graph, 't-3', 't-1'));
    assert.deepEqual(unlockedGraph.nodes['t-3'].prerequisiteIds, []);
    assert.equal(unlockedGraph.nodes['t-3'].status, 'available');

    // 2. analyzeNodeDeletion inspects children, dependents, and parent invariants.
    const ms1Impact = analyzeNodeDeletion(graph, 'ms-1');
    assert.equal(ms1Impact.exists, true);
    assert.deepEqual(ms1Impact.descendantIds, ['t-1', 't-2']);
    assert.deepEqual(ms1Impact.dependentNodeIds, ['t-3']);
    assert.equal(ms1Impact.canDeleteWithoutCascade, false);
    assert.equal(ms1Impact.canDeleteWithCascade, true);
    assert.equal(ms1Impact.blockedReasonCode, 'NODE_HAS_CHILDREN');

    const t1Impact = analyzeNodeDeletion(graph, 't-1');
    assert.equal(t1Impact.wouldLeaveZeroRequiredChildren, true);
    assert.equal(t1Impact.canDeleteWithoutCascade, false);
    assert.equal(t1Impact.canDeleteWithCascade, false);
    assert.equal(t1Impact.blockedReasonCode, 'NO_REQUIRED_CHILDREN');

    const t2Impact = analyzeNodeDeletion(graph, 't-2');
    assert.equal(t2Impact.canDeleteWithoutCascade, true);

    const mgImpact = analyzeNodeDeletion(graph, 'mg-del');
    assert.equal(mgImpact.isMainGoal, true);
    assert.equal(mgImpact.canDeleteWithCascade, false);
    assert.equal(mgImpact.blockedReasonCode, 'EMPTY_WORKSPACE');

    // 3. deleteNode safely refuses by default when children or prerequisite references exist.
    const graphSnapshot = JSON.stringify(graph);
    const refuseChildren = deleteNode(graph, 'ms-1');
    assert.equal(refuseChildren.ok, false);
    assert.equal(refuseChildren.error.code, 'NODE_HAS_CHILDREN');

    const refuseCascadeWithoutDetach = deleteNode(graph, 'ms-1', { cascadeDescendants: true });
    assert.equal(refuseCascadeWithoutDetach.ok, false);
    assert.equal(refuseCascadeWithoutDetach.error.code, 'NODE_IS_PREREQUISITE');

    const refuseSoleRequired = deleteNode(unlockedGraph, 't-1');
    assert.equal(refuseSoleRequired.ok, false);
    assert.equal(refuseSoleRequired.error.code, 'NO_REQUIRED_CHILDREN');

    const refuseSingleMainGoal = deleteNode(graph, 'mg-del', {
      cascadeDescendants: true,
      detachDependents: true,
    });
    assert.equal(refuseSingleMainGoal.ok, false);
    assert.equal(refuseSingleMainGoal.error.code, 'EMPTY_WORKSPACE');
    assert.equal(JSON.stringify(graph), graphSnapshot);

    // 4. Confirmed cascade + detach delete removes ms-1, t-1, t-2 and unlocks t-3 atomically.
    const cascaded = unwrapOk(
      deleteNode(graph, 'ms-1', {
        cascadeDescendants: true,
        detachDependents: true,
      }),
    );
    assert.equal('ms-1' in cascaded.nodes, false);
    assert.equal('t-1' in cascaded.nodes, false);
    assert.equal('t-2' in cascaded.nodes, false);
    assert.deepEqual(cascaded.nodes['t-3'].prerequisiteIds, []);
    assert.equal(cascaded.nodes['t-3'].status, 'available');

    // 5. Leaf optional task deletes cleanly without cascade, recalculating completion if needed.
    const afterLeafDelete = unwrapOk(deleteNode(graph, 't-2'));
    assert.equal('t-2' in afterLeafDelete.nodes, false);

    // 6. Prototype-sensitive IDs update, detach, and delete cleanly without prototype pollution.
    let protoGraph = unwrapOk(
      createGoalGraph([
        {
          id: 'constructor',
          goalId: 'goal-proto',
          parentId: null,
          kind: 'main_goal',
          title: 'Proto Root',
          order: 0,
          children: [
            { id: 'toString', goalId: 'goal-proto', parentId: 'constructor', kind: 'task', title: 'ToString', order: 0 },
            {
              id: '__proto__',
              goalId: 'goal-proto',
              parentId: 'constructor',
              kind: 'task',
              title: 'Proto Child',
              order: 1,
              prerequisiteIds: ['toString'],
            },
          ],
        },
      ]),
    );

    protoGraph = unwrapOk(updateNode(protoGraph, '__proto__', { priority: 'high', deadline: '2026-12-31' }));
    assert.equal(protoGraph.nodes['__proto__'].priority, 'high');
    protoGraph = unwrapOk(deleteNode(protoGraph, '__proto__'));
    assert.equal(Object.hasOwn(protoGraph.nodes, '__proto__'), false);
    assert.equal(Object.getPrototypeOf(protoGraph.nodes), Object.prototype);
    assert.equal(({} as Record<string, unknown>).priority, undefined);
  });
});
