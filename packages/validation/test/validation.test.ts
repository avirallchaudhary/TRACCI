import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GoalGraph, GoalNode } from '@tracci/shared-types';
import {
  PROGRESS_EPSILON,
  detectDependencyCycles,
  detectParentCycles,
  findDependencyCycleIssue,
  validateGoalGraph,
  validateGoalGraphStructure,
  validateNodeTransition,
  wouldCreateCycle,
} from '../src/index.ts';

function makeNode(overrides: Partial<GoalNode> & Pick<GoalNode, 'id' | 'goalId' | 'kind'>): GoalNode {
  return {
    parentId: null,
    title: overrides.id,
    order: 0,
    status: 'available',
    prerequisiteIds: [],
    requiresApproval: false,
    isRequired: true,
    progress: 0,
    ...overrides,
  };
}

describe('@tracci/validation', () => {
  it('accepts multiple simultaneously active independent main goals with parallel sibling tasks', () => {
    const graph: GoalGraph = {
      mainGoalIds: ['mg-1', 'mg-2', 'mg-3'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', order: 0, status: 'in_progress' }),
        't-1a': makeNode({ id: 't-1a', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', order: 0, status: 'in_progress' }),
        't-1b': makeNode({ id: 't-1b', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', order: 1, status: 'available' }),
        'mg-2': makeNode({ id: 'mg-2', goalId: 'goal-2', kind: 'main_goal', order: 1, status: 'in_progress' }),
        't-2a': makeNode({ id: 't-2a', goalId: 'goal-2', parentId: 'mg-2', kind: 'task', order: 0, status: 'in_progress' }),
        'mg-3': makeNode({ id: 'mg-3', goalId: 'goal-3', kind: 'main_goal', order: 2, status: 'available' }),
        't-3a': makeNode({ id: 't-3a', goalId: 'goal-3', parentId: 'mg-3', kind: 'task', order: 0, status: 'available' }),
      },
    };

    const result = validateGoalGraph(graph);
    assert.equal(result.valid, true, JSON.stringify(result.issues));
  });

  it('rejects empty workspace, empty parent goals, and parents with zero required children', () => {
    const emptyWorkspace = validateGoalGraph({ mainGoalIds: [], nodes: {} });
    assert.equal(emptyWorkspace.valid, false);
    assert.ok(emptyWorkspace.issues.some((i) => i.code === 'EMPTY_WORKSPACE'));

    const emptyParents = validateGoalGraph({
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'completed' }),
      },
    });
    assert.equal(emptyParents.valid, false);
    assert.ok(emptyParents.issues.some((i) => i.code === 'EMPTY_PARENT_GOAL'));
    assert.ok(emptyParents.issues.some((i) => i.code === 'EMPTY_GOAL_COMPLETED'));

    const onlyOptional = validateGoalGraph({
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal' }),
        't-opt': makeNode({
          id: 't-opt',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          isRequired: false,
        }),
      },
    });
    assert.equal(onlyOptional.valid, false);
    assert.ok(onlyOptional.issues.some((i) => i.code === 'NO_REQUIRED_CHILDREN'));
  });

  it('rejects empty titles, leaf tasks with children, and missing parents', () => {
    const graph: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', title: '   ' }),
        't-1': makeNode({ id: 't-1', goalId: 'goal-1', parentId: 'mg-1', kind: 'task' }),
        't-2': makeNode({ id: 't-2', goalId: 'goal-1', parentId: 't-1', kind: 'task' }),
        't-3': makeNode({ id: 't-3', goalId: 'goal-1', parentId: 'missing', kind: 'task' }),
      },
    };

    const result = validateGoalGraph(graph);
    assert.equal(result.valid, false);
    const codes = new Set(result.issues.map((i) => i.code));
    assert.ok(codes.has('EMPTY_TITLE'));
    assert.ok(codes.has('LEAF_NODE_CANNOT_HAVE_CHILDREN'));
    assert.ok(codes.has('MISSING_PARENT'));
  });

  it('detects direct and multi-hop circular prerequisite dependencies', () => {
    const graph: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal' }),
        a: makeNode({ id: 'a', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', prerequisiteIds: ['c'] }),
        b: makeNode({ id: 'b', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', prerequisiteIds: ['a'] }),
        c: makeNode({ id: 'c', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', prerequisiteIds: ['b'] }),
      },
    };

    const cycles = detectDependencyCycles(graph.nodes);
    assert.equal(cycles.length, 1);
    assert.equal(cycles[0].code, 'CIRCULAR_DEPENDENCY');
    assert.ok((cycles[0].cyclePath?.length ?? 0) >= 4);

    assert.deepEqual(
      wouldCreateCycle(
        {
          ...graph.nodes,
          a: { ...graph.nodes.a, prerequisiteIds: [] },
        },
        'a',
        'c',
      ),
      ['a', 'c', 'b', 'a'],
    );
  });

  it('detects parent-child cycle and hierarchy/prerequisite deadlock', () => {
    const parentCycle = detectParentCycles({
      a: makeNode({ id: 'a', goalId: 'g', parentId: 'b', kind: 'milestone' }),
      b: makeNode({ id: 'b', goalId: 'g', parentId: 'a', kind: 'milestone' }),
    });
    assert.equal(parentCycle.length, 1);
    assert.equal(parentCycle[0].code, 'PARENT_CYCLE');

    const deadlockGraph: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal' }),
        ms: makeNode({ id: 'ms', goalId: 'goal-1', parentId: 'mg-1', kind: 'milestone' }),
        child: makeNode({
          id: 'child',
          goalId: 'goal-1',
          parentId: 'ms',
          kind: 'task',
          prerequisiteIds: ['ms'],
        }),
      },
    };

    const result = validateGoalGraph(deadlockGraph);
    assert.equal(result.valid, false);
    assert.ok(result.issues.some((i) => i.code === 'HIERARCHY_DEPENDENCY_DEADLOCK'));
  });

  it('rejects cross-goal prerequisites in both directions and enforces incomplete-prerequisite lock invariants', () => {
    const graph: GoalGraph = {
      mainGoalIds: ['mg-1', 'mg-2'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', order: 0, status: 'in_progress' }),
        't-1': makeNode({
          id: 't-1',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          status: 'in_progress',
          prerequisiteIds: ['t-2'],
        }),
        'mg-2': makeNode({ id: 'mg-2', goalId: 'goal-2', kind: 'main_goal', order: 1, status: 'in_progress' }),
        't-2': makeNode({
          id: 't-2',
          goalId: 'goal-2',
          parentId: 'mg-2',
          kind: 'task',
          status: 'available',
          prerequisiteIds: ['t-1'],
        }),
        't-bad-goal': makeNode({
          id: 't-bad-goal',
          goalId: 'goal-2',
          parentId: 'mg-1',
          kind: 'task',
          status: 'available',
        }),
      },
    };

    const result = validateGoalGraph(graph);
    assert.equal(result.valid, false);
    const codes = new Set(result.issues.map((i) => i.code));
    assert.equal(codes.has('MULTIPLE_ACTIVE_MAIN_GOALS'), false);
    assert.equal(codes.has('SEQUENTIAL_MAIN_GOAL_VIOLATION'), false);
    assert.ok(codes.has('CROSS_GOAL_DEPENDENCY'));
    assert.ok(codes.has('GOAL_ID_MISMATCH'));
    assert.ok(codes.has('LOCKED_NODE_IN_INVALID_STATE'));

    const crossGoalIssues = result.issues.filter((i) => i.code === 'CROSS_GOAL_DEPENDENCY');
    assert.equal(crossGoalIssues.length, 2);

    // Optional child cannot be a prerequisite of its own ancestor.
    const optionalDeadlock: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'locked' }),
        'ms-1': makeNode({
          id: 'ms-1',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'milestone',
          status: 'locked',
          prerequisiteIds: ['t-opt'],
        }),
        't-req': makeNode({ id: 't-req', goalId: 'goal-1', parentId: 'ms-1', kind: 'task', status: 'locked' }),
        't-opt': makeNode({
          id: 't-opt',
          goalId: 'goal-1',
          parentId: 'ms-1',
          kind: 'task',
          isRequired: false,
          status: 'locked',
        }),
      },
    };
    const optResult = validateGoalGraph(optionalDeadlock);
    assert.equal(optResult.valid, false);
    assert.ok(optResult.issues.some((i) => i.code === 'HIERARCHY_DEPENDENCY_DEADLOCK'));
  });

  it('detects direct, indirect multi-hop optional, and nested hierarchy deadlocks without false positives', () => {
    // 1. Direct required-descendant deadlock (parent P depends directly on required child R).
    const directRequired: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'locked' }),
        P: makeNode({ id: 'P', goalId: 'goal-1', parentId: 'mg-1', kind: 'milestone', status: 'locked', prerequisiteIds: ['R'] }),
        R: makeNode({ id: 'R', goalId: 'goal-1', parentId: 'P', kind: 'task', isRequired: true, status: 'locked' }),
      },
    };
    const directReqIssues = detectDependencyCycles(directRequired.nodes);
    assert.equal(directReqIssues.length, 1);
    assert.equal(directReqIssues[0].code, 'HIERARCHY_DEPENDENCY_DEADLOCK');

    // 2. Direct optional-descendant deadlock (P depends directly on optional child O).
    const directOptional: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'locked' }),
        P: makeNode({ id: 'P', goalId: 'goal-1', parentId: 'mg-1', kind: 'milestone', status: 'locked', prerequisiteIds: ['O'] }),
        R: makeNode({ id: 'R', goalId: 'goal-1', parentId: 'P', kind: 'task', isRequired: true, status: 'locked' }),
        O: makeNode({ id: 'O', goalId: 'goal-1', parentId: 'P', kind: 'task', isRequired: false, status: 'locked' }),
      },
    };
    const directOptIssues = detectDependencyCycles(directOptional.nodes);
    assert.equal(directOptIssues.length, 1);
    assert.equal(directOptIssues[0].code, 'HIERARCHY_DEPENDENCY_DEADLOCK');

    // 3. Exact Section 3 indirect multi-hop optional-descendant deadlock: P -> Y -> X -> O (O is optional child of P).
    const indirectMultiHop: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'locked' }),
        P: makeNode({ id: 'P', goalId: 'goal-1', parentId: 'mg-1', kind: 'milestone', status: 'locked', prerequisiteIds: ['Y'] }),
        R: makeNode({ id: 'R', goalId: 'goal-1', parentId: 'P', kind: 'task', isRequired: true, status: 'locked' }),
        O: makeNode({ id: 'O', goalId: 'goal-1', parentId: 'P', kind: 'task', isRequired: false, status: 'locked' }),
        X: makeNode({ id: 'X', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', status: 'locked', prerequisiteIds: ['O'] }),
        Y: makeNode({ id: 'Y', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', status: 'locked', prerequisiteIds: ['X'] }),
      },
    };
    const indirectValidation = validateGoalGraph(indirectMultiHop);
    assert.equal(indirectValidation.valid, false);
    const indirectCycle = indirectValidation.issues.find((i) => i.code === 'HIERARCHY_DEPENDENCY_DEADLOCK');
    assert.ok(indirectCycle);
    assert.equal(indirectValidation.issues.some((i) => i.code === 'CIRCULAR_DEPENDENCY'), false);
    assert.ok(indirectCycle.cyclePath?.includes('P'));
    assert.ok(indirectCycle.cyclePath?.includes('Y'));
    assert.ok(indirectCycle.cyclePath?.includes('X'));
    assert.ok(indirectCycle.cyclePath?.includes('O'));

    // findDependencyCycleIssue classifies adding P -> Y on an otherwise valid graph as HIERARCHY_DEPENDENCY_DEADLOCK.
    const beforePrereq = {
      ...indirectMultiHop.nodes,
      P: { ...indirectMultiHop.nodes.P, prerequisiteIds: [] },
    };
    const deadlockIssue = findDependencyCycleIssue(beforePrereq, 'P', 'Y');
    assert.equal(deadlockIssue?.code, 'HIERARCHY_DEPENDENCY_DEADLOCK');

    // 4. Nested hierarchy multi-hop deadlock: P -> M -> O (optional), with X -> O, Y -> X, P -> Y.
    const nestedMultiHop: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'locked' }),
        P: makeNode({ id: 'P', goalId: 'goal-1', parentId: 'mg-1', kind: 'milestone', status: 'locked', prerequisiteIds: ['Y'] }),
        M: makeNode({ id: 'M', goalId: 'goal-1', parentId: 'P', kind: 'milestone', status: 'locked' }),
        R: makeNode({ id: 'R', goalId: 'goal-1', parentId: 'M', kind: 'task', isRequired: true, status: 'locked' }),
        O: makeNode({ id: 'O', goalId: 'goal-1', parentId: 'M', kind: 'task', isRequired: false, status: 'locked' }),
        X: makeNode({ id: 'X', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', status: 'locked', prerequisiteIds: ['O'] }),
        Y: makeNode({ id: 'Y', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', status: 'locked', prerequisiteIds: ['X'] }),
      },
    };
    const nestedValidation = validateGoalGraph(nestedMultiHop);
    assert.equal(nestedValidation.valid, false);
    assert.ok(nestedValidation.issues.some((i) => i.code === 'HIERARCHY_DEPENDENCY_DEADLOCK'));

    // 5. Ordinary prerequisite-only cycle returns CIRCULAR_DEPENDENCY (not HIERARCHY_DEPENDENCY_DEADLOCK).
    const ordinaryIssue = findDependencyCycleIssue(
      {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal' }),
        t1: makeNode({ id: 't1', goalId: 'goal-1', parentId: 'mg-1', kind: 'task' }),
        t2: makeNode({ id: 't2', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', prerequisiteIds: ['t1'] }),
      },
      't1',
      't2',
    );
    assert.equal(ordinaryIssue?.code, 'CIRCULAR_DEPENDENCY');

    // 6. Valid independent branches with optional children and non-deadlocking cross-branch/parent prerequisites pass.
    const validOptionalGraph: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'available' }),
        P: makeNode({ id: 'P', goalId: 'goal-1', parentId: 'mg-1', kind: 'milestone', status: 'available' }),
        R: makeNode({ id: 'R', goalId: 'goal-1', parentId: 'P', kind: 'task', isRequired: true, status: 'available' }),
        O: makeNode({
          id: 'O',
          goalId: 'goal-1',
          parentId: 'P',
          kind: 'task',
          isRequired: false,
          status: 'locked',
          prerequisiteIds: ['P'],
        }),
        'ms-2': makeNode({ id: 'ms-2', goalId: 'goal-1', parentId: 'mg-1', kind: 'milestone', status: 'available' }),
        X: makeNode({
          id: 'X',
          goalId: 'goal-1',
          parentId: 'ms-2',
          kind: 'task',
          status: 'locked',
          prerequisiteIds: ['O', 'R'],
        }),
      },
    };
    const validResult = validateGoalGraph(validOptionalGraph);
    assert.equal(validResult.valid, true, JSON.stringify(validResult.issues));
  });

  it('enforces approval-state consistency across statuses and parent approval states', () => {
    for (const badStatus of ['submitted', 'approved', 'rejected'] as const) {
      const invalidGraph: GoalGraph = {
        mainGoalIds: ['mg-1'],
        nodes: {
          'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'in_progress' }),
          't-1': makeNode({
            id: 't-1',
            goalId: 'goal-1',
            parentId: 'mg-1',
            kind: 'task',
            requiresApproval: false,
            status: badStatus,
            ...(badStatus === 'rejected'
              ? { rejectionReason: 'Needs work', rejectionHistory: ['Needs work'] }
              : {}),
          }),
        },
      };
      const result = validateGoalGraph(invalidGraph);
      assert.equal(result.valid, false);
      assert.ok(result.issues.some((i) => i.code === 'INVALID_APPROVAL_STATE'));
    }

    // Approval-gated nodes allow normal pre-approval and completed statuses.
    const validApprovalNormalStatuses: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({
          id: 'mg-1',
          goalId: 'goal-1',
          kind: 'main_goal',
          requiresApproval: true,
          status: 'in_progress',
          progress: 0.25,
        }),
        't-done': makeNode({
          id: 't-done',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          order: 0,
          requiresApproval: true,
          status: 'completed',
          progress: 1,
        }),
        't-prog': makeNode({
          id: 't-prog',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          order: 1,
          requiresApproval: true,
          status: 'in_progress',
        }),
        't-avail': makeNode({
          id: 't-avail',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          order: 2,
          requiresApproval: true,
          status: 'available',
        }),
        't-locked': makeNode({
          id: 't-locked',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          order: 3,
          requiresApproval: true,
          status: 'locked',
          prerequisiteIds: ['t-avail'],
        }),
      },
    };
    const validRes = validateGoalGraph(validApprovalNormalStatuses);
    assert.equal(validRes.valid, true, JSON.stringify(validRes.issues));

    // Approval-gated parent cannot be submitted or approved while required children are incomplete.
    for (const parentStatus of ['submitted', 'approved'] as const) {
      const prematureParent: GoalGraph = {
        mainGoalIds: ['mg-1'],
        nodes: {
          'mg-1': makeNode({
            id: 'mg-1',
            goalId: 'goal-1',
            kind: 'main_goal',
            requiresApproval: true,
            status: parentStatus,
            progress: 0,
          }),
          't-1': makeNode({
            id: 't-1',
            goalId: 'goal-1',
            parentId: 'mg-1',
            kind: 'task',
            status: 'in_progress',
            progress: 0,
          }),
        },
      };
      const parentRes = validateGoalGraph(prematureParent);
      assert.equal(parentRes.valid, false);
      assert.ok(parentRes.issues.some((i) => i.code === 'INCOMPLETE_REQUIRED_CHILDREN'));
    }
  });

  it('enforces progress range, bottom-up required-child agreement, optional exclusion, and floating-point tolerance', () => {
    // Rejects NaN, +/-Infinity, negative, > 1, and non-numeric progress.
    for (const badProgress of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0.01, 1.01, '0.5' as unknown as number]) {
      const badGraph: GoalGraph = {
        mainGoalIds: ['mg-1'],
        nodes: {
          'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'available' }),
          't-1': makeNode({
            id: 't-1',
            goalId: 'goal-1',
            parentId: 'mg-1',
            kind: 'task',
            status: 'available',
            progress: badProgress,
          }),
        },
      };
      const result = validateGoalGraph(badGraph);
      assert.equal(result.valid, false);
      assert.ok(result.issues.some((i) => i.code === 'INVALID_PROGRESS'));
    }

    // Rejects completed task with progress !== 1 and incomplete task with progress !== 0.
    const badTaskProgress: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'in_progress', progress: 0.5 }),
        't-done-zero': makeNode({
          id: 't-done-zero',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          status: 'completed',
          progress: 0,
        }),
        't-prog-half': makeNode({
          id: 't-prog-half',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          status: 'in_progress',
          progress: 0.5,
        }),
      },
    };
    const taskProgressRes = validateGoalGraph(badTaskProgress);
    assert.equal(taskProgressRes.valid, false);
    assert.equal(taskProgressRes.issues.filter((i) => i.code === 'INVALID_PROGRESS').length, 2);

    // Excludes optional children from required-child averages and keeps optional-only parents at 0.
    const optionalInflation: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'in_progress', progress: 2 / 3 }),
        't-req-1': makeNode({ id: 't-req-1', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', status: 'completed', progress: 1 }),
        't-req-2': makeNode({ id: 't-req-2', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', status: 'available', progress: 0 }),
        't-opt': makeNode({
          id: 't-opt',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          isRequired: false,
          status: 'completed',
          progress: 1,
        }),
      },
    };
    const optInflatedRes = validateGoalGraph(optionalInflation);
    assert.equal(optInflatedRes.valid, false);
    assert.ok(optInflatedRes.issues.some((i) => i.code === 'INVALID_PROGRESS' && i.nodeId === 'mg-1'));

    const optionalOnlyNonZero: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'in_progress', progress: 1 }),
        't-opt': makeNode({
          id: 't-opt',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          isRequired: false,
          status: 'completed',
          progress: 1,
        }),
      },
    };
    const optOnlyRes = validateGoalGraph(optionalOnlyNonZero);
    assert.equal(optOnlyRes.valid, false);
    assert.ok(optOnlyRes.issues.some((i) => i.code === 'NO_REQUIRED_CHILDREN'));
    assert.ok(optOnlyRes.issues.some((i) => i.code === 'INVALID_PROGRESS'));

    // Accepts repeating binary-float ratios within PROGRESS_EPSILON and rejects drift beyond it.
    const oneThirdGraph: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({
          id: 'mg-1',
          goalId: 'goal-1',
          kind: 'main_goal',
          status: 'in_progress',
          progress: 1 / 3 + PROGRESS_EPSILON * 0.25,
        }),
        't-1': makeNode({ id: 't-1', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', status: 'completed', progress: 1 }),
        't-2': makeNode({ id: 't-2', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', status: 'available', progress: 0 }),
        't-3': makeNode({ id: 't-3', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', status: 'available', progress: 0 }),
      },
    };
    const epsValid = validateGoalGraph(oneThirdGraph);
    assert.equal(epsValid.valid, true, JSON.stringify(epsValid.issues));

    const driftedOneThird: GoalGraph = {
      ...oneThirdGraph,
      nodes: {
        ...oneThirdGraph.nodes,
        'mg-1': { ...oneThirdGraph.nodes['mg-1'], progress: 0.33 },
      },
    };
    const driftInvalid = validateGoalGraph(driftedOneThird);
    assert.equal(driftInvalid.valid, false);
    assert.ok(driftInvalid.issues.some((i) => i.code === 'INVALID_PROGRESS' && i.nodeId === 'mg-1'));
  });

  it('rejects malformed runtime structures without crashing, mutating, or repairing input', () => {
    for (const badGraph of [null, undefined, 'bad', [], 42, { mainGoalIds: 'bad', nodes: {} }, { mainGoalIds: [], nodes: [] }, { mainGoalIds: [], nodes: null }]) {
      const res = validateGoalGraph(badGraph as unknown as GoalGraph);
      assert.equal(res.valid, false);
      assert.ok(res.issues.some((i) => i.code === 'INVALID_GRAPH'));

      const transitionRes = validateNodeTransition(badGraph as unknown as GoalGraph, 't-1', 'start');
      assert.equal(transitionRes.valid, false);
    }

    const malformedEntries = {
      mainGoalIds: ['mg-1', '', 'missing-root'] as unknown as string[],
      nodes: {
        'bad-null': null,
        'bad-array': [],
        'mg-1': {
          id: 'mg-wrong-id',
          goalId: '',
          parentId: 123,
          kind: 'epic',
          title: '  ',
          order: Number.POSITIVE_INFINITY,
          status: 'bogus',
          prerequisiteIds: 'not-an-array',
          requiresApproval: 'yes',
          isRequired: 1,
          progress: 2,
        },
        'bad-prereq-elem': {
          id: 'bad-prereq-elem',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          title: 'Valid Title',
          order: 0,
          status: 'available',
          prerequisiteIds: ['   ', 99],
          requiresApproval: false,
          isRequired: true,
          progress: 0,
        },
      },
    } as unknown as GoalGraph;

    const beforeMalformedSnapshot = JSON.stringify(malformedEntries);
    const malformedResult = validateGoalGraph(malformedEntries);
    assert.equal(malformedResult.valid, false);
    assert.equal(JSON.stringify(malformedEntries), beforeMalformedSnapshot);

    const codes = new Set(malformedResult.issues.map((i) => i.code));
    assert.ok(codes.has('INVALID_NODE'));
    assert.ok(codes.has('INVALID_ID'));
    assert.ok(codes.has('EMPTY_TITLE'));
    assert.ok(codes.has('INVALID_NODE_KIND'));
    assert.ok(codes.has('INVALID_NODE_STATUS'));
    assert.ok(codes.has('INVALID_ORDER'));
    assert.ok(codes.has('INVALID_NODE_FLAG'));
    assert.ok(codes.has('INVALID_PREREQUISITE_LIST'));
    assert.ok(codes.has('INVALID_PROGRESS'));
    assert.ok(codes.has('MISSING_MAIN_GOAL_REF'));
    assert.equal(validateGoalGraphStructure(malformedEntries).valid, false);

    // Corrupt child does not trigger false EMPTY_PARENT_GOAL cascade on otherwise valid parent.
    const corruptChildGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'available' }),
        't-bad': {
          id: 't-bad',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'invalid_kind',
          title: 'Bad',
          order: 0,
          status: 'available',
          prerequisiteIds: [],
          requiresApproval: false,
          isRequired: true,
          progress: 0,
        },
      },
    } as unknown as GoalGraph;
    const corruptChildRes = validateGoalGraph(corruptChildGraph);
    assert.equal(corruptChildRes.valid, false);
    assert.ok(corruptChildRes.issues.some((i) => i.code === 'INVALID_NODE_KIND'));
    assert.equal(corruptChildRes.issues.some((i) => i.code === 'EMPTY_PARENT_GOAL'), false);
    assert.equal(corruptChildRes.issues.some((i) => i.code === 'INVALID_PROGRESS'), false);
  });

  it('rejects invalid hierarchy placements and enforces rejection metadata integrity', () => {
    // Nested main_goal + unregistered root + duplicate mainGoalId + duplicate main goalId + order.
    const badHierarchy: GoalGraph = {
      mainGoalIds: ['mg-1', 'mg-1', 'mg-2'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-shared', kind: 'main_goal', order: 0 }),
        't-1': makeNode({ id: 't-1', goalId: 'goal-shared', parentId: 'mg-1', kind: 'task', order: 0 }),
        'mg-nested': makeNode({
          id: 'mg-nested',
          goalId: 'goal-shared',
          parentId: 'mg-1',
          kind: 'main_goal',
          order: 1,
        }),
        't-under-nested': makeNode({
          id: 't-under-nested',
          goalId: 'goal-shared',
          parentId: 'mg-nested',
          kind: 'task',
          order: 0,
        }),
        'mg-2': makeNode({ id: 'mg-2', goalId: 'goal-shared', kind: 'main_goal', order: 0 }),
        't-2': makeNode({ id: 't-2', goalId: 'goal-shared', parentId: 'mg-2', kind: 'task', order: 0 }),
        'ms-root': makeNode({ id: 'ms-root', goalId: 'goal-orphan', kind: 'milestone', order: 0 }),
        't-orphan': makeNode({ id: 't-orphan', goalId: 'goal-orphan', parentId: 'ms-root', kind: 'task', order: 0 }),
        't-root': makeNode({ id: 't-root', goalId: 'goal-orphan', kind: 'task', order: 0 }),
      },
    };
    const hierarchyRes = validateGoalGraph(badHierarchy);
    assert.equal(hierarchyRes.valid, false);
    const hierarchyCodes = new Set(hierarchyRes.issues.map((i) => i.code));
    assert.ok(hierarchyCodes.has('DUPLICATE_MAIN_GOAL_ID'));
    assert.ok(hierarchyCodes.has('DUPLICATE_MAIN_GOAL_ORDER'));
    assert.ok(hierarchyCodes.has('DUPLICATE_GOAL_TREE_ID'));
    assert.ok(hierarchyCodes.has('INVALID_HIERARCHY'));
    assert.ok(hierarchyCodes.has('NON_MAIN_GOAL_ROOT'));
    assert.ok(hierarchyCodes.has('TASK_CANNOT_BE_ROOT'));

    // Rejected node missing reason / missing history / mismatched history / blank metadata.
    const missingReason: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'in_progress' }),
        't-rej': makeNode({
          id: 't-rej',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          requiresApproval: true,
          status: 'rejected',
        }),
      },
    };
    assert.ok(validateGoalGraph(missingReason).issues.some((i) => i.code === 'REJECTION_REASON_REQUIRED'));

    const mismatchedHistory: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'in_progress' }),
        't-rej': makeNode({
          id: 't-rej',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          requiresApproval: true,
          status: 'rejected',
          rejectionReason: 'Second issue',
          rejectionHistory: ['First issue'],
        }),
      },
    };
    assert.ok(
      validateGoalGraph(mismatchedHistory).issues.some((i) => i.code === 'INVALID_REJECTION_METADATA'),
    );

    const blankHistoryEntry: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'in_progress' }),
        't-1': makeNode({
          id: 't-1',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          requiresApproval: true,
          status: 'in_progress',
          rejectionReason: '   ',
          rejectionHistory: ['Valid once', '  '],
        }),
      },
    };
    const blankRes = validateGoalGraph(blankHistoryEntry);
    assert.equal(blankRes.valid, false);
    assert.equal(
      blankRes.issues.filter((i) => i.code === 'INVALID_REJECTION_METADATA').length,
      2,
    );

    // Valid rejected & recovered nodes with rejection metadata pass cleanly.
    const validRejectedAndRecovered: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'in_progress', progress: 0.5 }),
        't-rej': makeNode({
          id: 't-rej',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          order: 0,
          requiresApproval: true,
          status: 'rejected',
          rejectionReason: 'Add verification trace',
          rejectionHistory: ['Missing notes', 'Add verification trace'],
        }),
        't-rec': makeNode({
          id: 't-rec',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          order: 1,
          requiresApproval: true,
          status: 'completed',
          progress: 1,
          rejectionReason: 'Fix edge case',
          rejectionHistory: ['Fix edge case'],
        }),
      },
    };
    const validRejRes = validateGoalGraph(validRejectedAndRecovered);
    assert.equal(validRejRes.valid, true, JSON.stringify(validRejRes.issues));
  });

  it('guards validateNodeTransition against malformed sibling and target entries on direct calls', () => {
    const validSubmittedParentGraph: GoalGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': makeNode({
          id: 'mg-1',
          goalId: 'goal-1',
          kind: 'main_goal',
          requiresApproval: true,
          status: 'rejected',
          rejectionReason: 'Re-verify milestone evidence',
          rejectionHistory: ['Re-verify milestone evidence'],
          progress: 1,
        }),
        't-1': makeNode({
          id: 't-1',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          status: 'completed',
          progress: 1,
        }),
      },
    };

    // 4. Normal valid parent resubmission succeeds cleanly.
    const normalSubmit = validateNodeTransition(validSubmittedParentGraph, 'mg-1', 'submit');
    assert.equal(normalSubmit.valid, true, JSON.stringify(normalSubmit.issues));

    // 1–3. Null, primitive, and array sibling entries return structured INVALID_NODE errors without throwing.
    for (const badSibling of [null, 42, 'primitive-node', ['array-node']]) {
      const graphWithBadSibling = {
        mainGoalIds: ['mg-1'],
        nodes: {
          ...validSubmittedParentGraph.nodes,
          'bad-sibling': badSibling,
        },
      } as unknown as GoalGraph;

      const res = validateNodeTransition(graphWithBadSibling, 'mg-1', 'submit');
      assert.equal(res.valid, false);
      assert.ok(res.issues.some((i) => i.code === 'INVALID_NODE' && i.nodeId === 'bad-sibling'));
    }

    // 5. Malformed child or target properties return structured issues cleanly without throwing.
    const malformedChildGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        ...validSubmittedParentGraph.nodes,
        't-bad-flag': {
          id: 't-bad-flag',
          goalId: 'goal-1',
          parentId: 'mg-1',
          kind: 'task',
          title: 'Bad Flag',
          order: 1,
          status: 'completed',
          prerequisiteIds: [],
          requiresApproval: false,
          isRequired: 'yes',
          progress: 1,
        },
      },
    } as unknown as GoalGraph;
    const childFlagRes = validateNodeTransition(malformedChildGraph, 'mg-1', 'submit');
    assert.equal(childFlagRes.valid, false);
    assert.ok(childFlagRes.issues.some((i) => i.code === 'INVALID_NODE_FLAG'));

    const malformedTargetGraph = {
      mainGoalIds: ['mg-1'],
      nodes: {
        'mg-1': {
          id: 'mg-1',
          goalId: 'goal-1',
          parentId: null,
          kind: 'invalid_kind',
          title: 'Bad Target',
          order: 0,
          status: 'bogus_status',
          prerequisiteIds: [],
          requiresApproval: 'nope',
          isRequired: true,
          progress: 0,
        },
      },
    } as unknown as GoalGraph;
    const targetRes = validateNodeTransition(malformedTargetGraph, 'mg-1', 'submit');
    assert.equal(targetRes.valid, false);
    const targetCodes = new Set(targetRes.issues.map((i) => i.code));
    assert.ok(targetCodes.has('INVALID_NODE_KIND'));
    assert.ok(targetCodes.has('INVALID_NODE_STATUS'));
    assert.ok(targetCodes.has('INVALID_NODE_FLAG'));
  });

  it('distinguishes prototype-sensitive IDs from inherited Object.prototype properties without prototype mutation', () => {
    // Missing IDs named constructor, toString, __proto__ must never resolve inherited Object.prototype keys.
    const normalGraph: GoalGraph = {
      mainGoalIds: ['mg-1', 'constructor', 'toString', '__proto__'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', status: 'available' }),
        't-bad-refs': makeNode({
          id: 't-bad-refs',
          goalId: 'goal-1',
          parentId: 'constructor',
          kind: 'task',
          status: 'locked',
          prerequisiteIds: ['toString', '__proto__'],
        }),
      },
    };
    const missingProtoRes = validateGoalGraph(normalGraph);
    assert.equal(missingProtoRes.valid, false);
    assert.equal(
      missingProtoRes.issues.filter((i) => i.code === 'MISSING_MAIN_GOAL_REF').length,
      3,
    );
    assert.ok(missingProtoRes.issues.some((i) => i.code === 'MISSING_PARENT'));
    assert.equal(
      missingProtoRes.issues.filter((i) => i.code === 'MISSING_PREREQUISITE').length,
      2,
    );

    assert.equal(validateNodeTransition(normalGraph, 'constructor', 'start').issues[0]?.code, 'INVALID_ID');
    assert.equal(validateNodeTransition(normalGraph, 'toString', 'start').issues[0]?.code, 'INVALID_ID');
    assert.equal(validateNodeTransition(normalGraph, '__proto__', 'start').issues[0]?.code, 'INVALID_ID');
    assert.equal(findDependencyCycleIssue(normalGraph.nodes, 't-bad-refs', 'toString'), null);

    // Valid graph containing real nodes with IDs constructor, toString, __proto__ validates cleanly.
    const validProtoNodes: Record<string, GoalNode> = {};
    Object.defineProperty(validProtoNodes, 'constructor', {
      value: makeNode({ id: 'constructor', goalId: 'goal-proto', kind: 'main_goal', order: 0, status: 'in_progress', progress: 0.5 }),
      enumerable: true,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(validProtoNodes, 'toString', {
      value: makeNode({
        id: 'toString',
        goalId: 'goal-proto',
        parentId: 'constructor',
        kind: 'task',
        order: 0,
        status: 'completed',
        progress: 1,
      }),
      enumerable: true,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(validProtoNodes, '__proto__', {
      value: makeNode({
        id: '__proto__',
        goalId: 'goal-proto',
        parentId: 'constructor',
        kind: 'task',
        order: 1,
        status: 'available',
        prerequisiteIds: ['toString'],
        progress: 0,
      }),
      enumerable: true,
      writable: true,
      configurable: true,
    });

    const validProtoGraph: GoalGraph = {
      mainGoalIds: ['constructor'],
      nodes: validProtoNodes,
    };

    const validProtoRes = validateGoalGraph(validProtoGraph);
    assert.equal(validProtoRes.valid, true, JSON.stringify(validProtoRes.issues));
    assert.equal(Object.getPrototypeOf(validProtoGraph.nodes), Object.prototype);
    assert.equal(validateNodeTransition(validProtoGraph, '__proto__', 'start').valid, true);
  });

  it('validates optional priority and strict YYYY-MM-DD deadline fields accurately', () => {
    const priorities = ['low', 'medium', 'high', 'critical'] as const;
    for (const [index, priority] of priorities.entries()) {
      const graph: GoalGraph = {
        mainGoalIds: ['mg-meta'],
        nodes: {
          'mg-meta': makeNode({
            id: 'mg-meta',
            goalId: 'goal-meta',
            kind: 'main_goal',
            order: index,
            priority,
            deadline: '2024-02-29',
          }),
          't-meta': makeNode({
            id: 't-meta',
            goalId: 'goal-meta',
            parentId: 'mg-meta',
            kind: 'task',
            priority,
            deadline: '2000-02-29',
          }),
        },
      };

      const res = validateGoalGraph(graph);
      assert.equal(res.valid, true, JSON.stringify(res.issues));
    }

    // Backwards compatibility: omitting priority and deadline stays valid.
    const omittedGraph: GoalGraph = {
      mainGoalIds: ['mg-plain'],
      nodes: {
        'mg-plain': makeNode({ id: 'mg-plain', goalId: 'goal-plain', kind: 'main_goal' }),
        't-plain': makeNode({ id: 't-plain', goalId: 'goal-plain', parentId: 'mg-plain', kind: 'task' }),
      },
    };
    assert.equal(validateGoalGraph(omittedGraph).valid, true);

    // Reject invalid priority values without silent coercion.
    for (const badPriority of ['', 'urgent', 'HIGH', null, 3]) {
      const badPriorityGraph = {
        mainGoalIds: ['mg-1'],
        nodes: {
          'mg-1': makeNode({
            id: 'mg-1',
            goalId: 'goal-1',
            kind: 'main_goal',
            priority: badPriority as unknown as GoalNode['priority'],
          }),
          't-1': makeNode({ id: 't-1', goalId: 'goal-1', parentId: 'mg-1', kind: 'task' }),
        },
      };

      const res = validateGoalGraph(badPriorityGraph);
      assert.equal(res.valid, false);
      assert.ok(
        res.issues.some((i) => i.code === 'INVALID_PRIORITY' && i.nodeId === 'mg-1'),
        `Expected INVALID_PRIORITY for priority=${String(badPriority)}`,
      );
      assert.equal(validateGoalGraphStructure(badPriorityGraph).valid, false);
    }

    // Reject malformed and impossible calendar dates (including non-leap years and non-strings).
    for (const badDeadline of [
      '',
      '   ',
      '2025-02-29',
      '1900-02-29',
      '2026-02-31',
      '2026-04-31',
      '2026-13-01',
      '2026-00-15',
      '2026-01-00',
      '0000-01-01',
      '2026-1-5',
      '2026/11/29',
      '2026-11-29T10:00:00Z',
      ' 2026-11-29 ',
      'not-a-date',
      null,
      20261129,
    ]) {
      const badDeadlineGraph = {
        mainGoalIds: ['mg-1'],
        nodes: {
          'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal' }),
          't-1': makeNode({
            id: 't-1',
            goalId: 'goal-1',
            parentId: 'mg-1',
            kind: 'task',
            deadline: badDeadline as unknown as GoalNode['deadline'],
          }),
        },
      };

      const res = validateGoalGraph(badDeadlineGraph);
      assert.equal(res.valid, false);
      assert.ok(
        res.issues.some((i) => i.code === 'INVALID_DEADLINE' && i.nodeId === 't-1'),
        `Expected INVALID_DEADLINE for deadline=${String(badDeadline)}`,
      );
      assert.equal(validateGoalGraphStructure(badDeadlineGraph).valid, false);
    }
  });
});
