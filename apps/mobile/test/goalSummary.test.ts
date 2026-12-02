import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { completeNode, createGoalGraph, startNode } from '@tracci/goal-engine';
import type { GoalGraph } from '@tracci/shared-types';
import { createEmptyGoalGraph, createSampleGoalGraph } from '../src/data/sampleGoalTree.ts';
import { deriveGoalCardSummary } from '../src/state/goalSummary.ts';

describe('@tracci/mobile goalSummary', () => {
  it('derives live Main Goal summary stats directly from GoalGraph data without hardcoding', () => {
    const res = createGoalGraph([
      {
        id: 'mg-build',
        goalId: 'goal-build',
        parentId: null,
        kind: 'main_goal',
        title: 'Ship Mobile Dashboard',
        description: 'Multi-goal navigation and cards',
        priority: 'critical',
        deadline: '2026-12-20',
        order: 0,
        children: [
          {
            id: 'ms-1',
            goalId: 'goal-build',
            parentId: 'mg-build',
            kind: 'milestone',
            title: 'Routing',
            order: 0,
            children: [
              { id: 't-1', goalId: 'goal-build', parentId: 'ms-1', kind: 'task', title: 'Index route', order: 0 },
              { id: 't-2', goalId: 'goal-build', parentId: 'ms-1', kind: 'task', title: 'Dynamic route', order: 1, isRequired: false },
            ],
          },
          {
            id: 't-3',
            goalId: 'goal-build',
            parentId: 'mg-build',
            kind: 'task',
            title: 'Switch camera fit',
            order: 1,
          },
        ],
      },
    ]);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    const initialSummary = deriveGoalCardSummary('goal-build', res.graph, false);
    assert.ok(initialSummary);
    assert.equal(initialSummary.title, 'Ship Mobile Dashboard');
    assert.equal(initialSummary.description, 'Multi-goal navigation and cards');
    assert.equal(initialSummary.priority, 'critical');
    assert.equal(initialSummary.deadline, '2026-12-20');
    assert.equal(initialSummary.status, 'available');
    assert.equal(initialSummary.milestoneCount, 1);
    assert.equal(initialSummary.taskCount, 3);
    assert.equal(initialSummary.completedTaskCount, 0);
    assert.equal(initialSummary.progress.percentage, 0);
    assert.equal(initialSummary.isSample, false);

    // Mutate via Goal Engine and confirm derived counts & percentage update dynamically.
    const started = startNode(res.graph, 't-1');
    assert.equal(started.ok, true);
    if (!started.ok) return;
    const completed = completeNode(started.graph, 't-1');
    assert.equal(completed.ok, true);
    if (!completed.ok) return;

    const updatedSummary = deriveGoalCardSummary('goal-build', completed.graph, false);
    assert.ok(updatedSummary);
    assert.equal(updatedSummary.status, 'in_progress');
    assert.equal(updatedSummary.completedTaskCount, 1);
    assert.equal(updatedSummary.progress.percentage, 50);
  });

  it('derives sample goal statistics dynamically and rejects missing/prototype root keys safely', () => {
    const sample = createSampleGoalGraph();
    const summary = deriveGoalCardSummary('goal-tracci-core', sample, true);
    assert.ok(summary);
    assert.equal(summary.isSample, true);
    assert.equal(summary.milestoneCount, 4);
    assert.equal(summary.taskCount, 11);
    assert.equal(summary.completedTaskCount, 2);
    assert.equal(summary.progress.percentage, 25);

    assert.equal(deriveGoalCardSummary('empty', createEmptyGoalGraph(), false), null);

    const protoGraph: GoalGraph = {
      mainGoalIds: ['__proto__'],
      nodes: {},
    };
    assert.equal(deriveGoalCardSummary('__proto__', protoGraph, false), null);
  });
});
