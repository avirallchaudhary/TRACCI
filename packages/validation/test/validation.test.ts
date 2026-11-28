import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GoalGraph, GoalNode } from '@tracci/shared-types';
import {
  detectDependencyCycles,
  detectParentCycles,
  validateGoalGraph,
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
  it('accepts a valid sequential main-goal graph with parallel sibling tasks', () => {
    const graph: GoalGraph = {
      mainGoalIds: ['mg-1', 'mg-2'],
      nodes: {
        'mg-1': makeNode({ id: 'mg-1', goalId: 'goal-1', kind: 'main_goal', order: 0 }),
        't-1a': makeNode({ id: 't-1a', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', order: 0 }),
        't-1b': makeNode({ id: 't-1b', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', order: 1 }),
        'mg-2': makeNode({ id: 'mg-2', goalId: 'goal-2', kind: 'main_goal', order: 1, status: 'locked' }),
        't-2a': makeNode({ id: 't-2a', goalId: 'goal-2', parentId: 'mg-2', kind: 'task', order: 0, status: 'locked' }),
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

  it('rejects multiple active main goals, sequential unlock violations, and backward cross-goal dependencies', () => {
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
        't-2': makeNode({ id: 't-2', goalId: 'goal-2', parentId: 'mg-2', kind: 'task', status: 'available' }),
      },
    };

    const result = validateGoalGraph(graph);
    assert.equal(result.valid, false);
    const codes = new Set(result.issues.map((i) => i.code));
    assert.ok(codes.has('MULTIPLE_ACTIVE_MAIN_GOALS'));
    assert.ok(codes.has('SEQUENTIAL_MAIN_GOAL_VIOLATION'));
    assert.ok(codes.has('CROSS_GOAL_BACKWARD_DEPENDENCY'));
  });
});
