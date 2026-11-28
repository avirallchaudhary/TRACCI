import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateNodeProgress } from '@tracci/goal-engine';
import type { GoalNodeStatus } from '@tracci/shared-types';
import { validateGoalGraph } from '@tracci/validation';
import {
  createEmptyGoalGraph,
  createSampleGoalGraph,
  executeGoalEngineAction,
  getStatusCounts,
  getValidNodeActions,
  SAMPLE_MAIN_GOAL_NODE_ID,
} from '../src/data/sampleGoalTree.ts';

const ALL_STATUSES: readonly GoalNodeStatus[] = [
  'locked',
  'available',
  'in_progress',
  'submitted',
  'approved',
  'rejected',
  'completed',
];

describe('@tracci/mobile sampleGoalTree', () => {
  it('creates a valid sample tree representing all seven statuses legally', () => {
    const graph = createSampleGoalGraph();
    const validation = validateGoalGraph(graph);
    assert.equal(validation.valid, true, JSON.stringify(validation.issues));

    assert.deepEqual(graph.mainGoalIds, [SAMPLE_MAIN_GOAL_NODE_ID]);
    assert.equal(graph.nodes[SAMPLE_MAIN_GOAL_NODE_ID].status, 'in_progress');
    assert.equal(graph.nodes['ms-architecture'].status, 'completed');
    assert.equal(graph.nodes['t-perf-audit'].rejectionReason, 'Capture 120fps Android trace before sign-off');
    assert.deepEqual(graph.nodes['t-perf-audit'].rejectionHistory, [
      'Capture 120fps Android trace before sign-off',
    ]);

    const counts = getStatusCounts(graph);
    for (const status of ALL_STATUSES) {
      assert.ok(counts[status] > 0, `Expected at least one node in status "${status}"`);
    }

    // Derived progress check on root main goal (1 of 4 required children completed -> 25%).
    const progress = calculateNodeProgress(graph, SAMPLE_MAIN_GOAL_NODE_ID);
    assert.equal(progress.totalRequiredChildren, 4);
    assert.equal(progress.completedRequiredChildren, 1);
    assert.equal(progress.ratio, 0.25);
  });

  it('exposes only valid Goal Engine actions per node status and provides an empty graph helper', () => {
    const graph = createSampleGoalGraph();

    assert.deepEqual(getValidNodeActions(graph, 't-release-gate'), []);
    assert.deepEqual(getValidNodeActions(graph, 't-status-tokens'), ['start']);
    assert.deepEqual(getValidNodeActions(graph, 't-canvas-render'), ['complete']);
    assert.deepEqual(getValidNodeActions(graph, 't-gesture-cam'), ['approve', 'reject', 'reopen']);
    assert.deepEqual(getValidNodeActions(graph, 't-node-inspector'), ['complete', 'reopen']);
    assert.deepEqual(getValidNodeActions(graph, 't-perf-audit'), ['start', 'submit', 'reopen']);
    assert.deepEqual(getValidNodeActions(graph, 't-types'), ['reopen']);

    const empty = createEmptyGoalGraph();
    assert.deepEqual(empty, { mainGoalIds: [], nodes: {} });
  });

  it('executes live Goal Engine actions immutably, enforces rejection reason, and updates derived progress', () => {
    const initial = createSampleGoalGraph();
    const snapshot = JSON.stringify(initial);

    // Reject requires a non-empty reason and leaves original graph intact on failure.
    const emptyReject = executeGoalEngineAction(initial, 't-gesture-cam', 'reject', '   ');
    assert.equal(emptyReject.ok, false);
    assert.equal(emptyReject.error.code, 'REJECTION_REASON_REQUIRED');
    assert.equal(JSON.stringify(initial), snapshot);

    // Valid reject updates state and records history.
    const rejected = executeGoalEngineAction(
      initial,
      't-gesture-cam',
      'reject',
      'Pinch focal offset drifted at 2.0x',
    );
    assert.equal(rejected.ok, true);
    assert.equal(rejected.graph.nodes['t-gesture-cam'].status, 'rejected');
    assert.equal(
      rejected.graph.nodes['t-gesture-cam'].rejectionReason,
      'Pinch focal offset drifted at 2.0x',
    );

    // Reopening a completed task re-opens its completed parent and lowers root progress.
    const reopened = executeGoalEngineAction(initial, 't-types', 'reopen');
    assert.equal(reopened.ok, true);
    assert.equal(reopened.graph.nodes['t-types'].status, 'in_progress');
    assert.equal(reopened.graph.nodes['ms-architecture'].status, 'in_progress');
    assert.equal(reopened.graph.nodes['ms-architecture'].progress, 0.5);
    assert.equal(calculateNodeProgress(reopened.graph, SAMPLE_MAIN_GOAL_NODE_ID).percentage, 13);
  });
});
