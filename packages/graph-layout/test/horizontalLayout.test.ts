import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createGoalGraph } from '@tracci/goal-engine';
import type { GoalGraph, GoalTreeInput } from '@tracci/shared-types';
import {
  computeFitCamera,
  hitTestNode,
  layoutHorizontalTree,
  type PositionedNode,
} from '../src/index.ts';

function assertNoOverlaps(nodes: readonly PositionedNode[]): void {
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      const overlapX = a.x < b.x + b.width && a.x + a.width > b.x;
      const overlapY = a.y < b.y + b.height && a.y + a.height > b.y;
      assert.equal(
        overlapX && overlapY,
        false,
        `Nodes "${a.id}" and "${b.id}" overlap!`,
      );
    }
  }
}

function unwrapGraph(trees: readonly GoalTreeInput[]): GoalGraph {
  const result = createGoalGraph(trees);
  assert.equal(result.ok, true, result.ok ? '' : result.error.message);
  return result.graph;
}

describe('@tracci/graph-layout', () => {
  it('handles an empty graph cleanly', () => {
    const layout = layoutHorizontalTree({ mainGoalIds: [], nodes: {} });
    assert.equal(layout.nodes.length, 0);
    assert.equal(layout.edges.length, 0);
    assert.deepEqual(layout.bounds, { x: 0, y: 0, width: 0, height: 0 });
    assert.equal(hitTestNode(layout, 50, 50), null);
    assert.deepEqual(computeFitCamera(layout.bounds, 400, 800), {
      translateX: 0,
      translateY: 0,
      scale: 1,
    });
  });

  it('lays out a single main goal left-to-right', () => {
    const graph = unwrapGraph([
      {
        id: 'mg-1',
        goalId: 'goal-1',
        parentId: null,
        kind: 'main_goal',
        title: 'Main Goal',
        order: 0,
        children: [
          {
            id: 't-1',
            goalId: 'goal-1',
            parentId: 'mg-1',
            kind: 'task',
            title: 'Task 1',
            order: 0,
          },
        ],
      },
    ]);

    const layout = layoutHorizontalTree(graph);
    assert.equal(layout.nodes.length, 2);
    assert.equal(layout.edges.length, 1);
    assert.equal(layout.edges[0].kind, 'hierarchy');

    const root = layout.nodeMap['mg-1'];
    const child = layout.nodeMap['t-1'];
    assert.equal(root.column, 0);
    assert.equal(child.column, 1);
    assert.ok(child.x > root.x + root.width);
    assert.equal(root.centerY, child.centerY);
    assertNoOverlaps(layout.nodes);
  });

  it('separates parallel sibling branches vertically and centers parent', () => {
    const graph = unwrapGraph([
      {
        id: 'mg-1',
        goalId: 'goal-1',
        parentId: null,
        kind: 'main_goal',
        title: 'Main Goal',
        order: 0,
        children: [
          {
            id: 'ms-a',
            goalId: 'goal-1',
            parentId: 'mg-1',
            kind: 'milestone',
            title: 'Branch A',
            order: 0,
            children: [
              { id: 't-a1', goalId: 'goal-1', parentId: 'ms-a', kind: 'task', title: 'A1', order: 0 },
              { id: 't-a2', goalId: 'goal-1', parentId: 'ms-a', kind: 'task', title: 'A2', order: 1 },
            ],
          },
          {
            id: 'ms-b',
            goalId: 'goal-1',
            parentId: 'mg-1',
            kind: 'milestone',
            title: 'Branch B',
            order: 1,
            children: [
              { id: 't-b1', goalId: 'goal-1', parentId: 'ms-b', kind: 'task', title: 'B1', order: 0 },
            ],
          },
        ],
      },
    ]);

    const layout = layoutHorizontalTree(graph);
    assertNoOverlaps(layout.nodes);

    const branchA = layout.nodeMap['ms-a'];
    const branchB = layout.nodeMap['ms-b'];
    assert.ok(branchB.y >= layout.nodeMap['t-a2'].y + layout.config.nodeHeight);
    assert.equal(
      layout.nodeMap['mg-1'].centerY,
      (branchA.centerY + branchB.centerY) / 2,
    );
  });

  it('prevents overlaps across deep nesting and prerequisite-driven column shifts', () => {
    const graph = unwrapGraph([
      {
        id: 'mg-1',
        goalId: 'goal-1',
        parentId: null,
        kind: 'main_goal',
        title: 'Deep Root',
        order: 0,
        children: [
          {
            id: 'ms-1',
            goalId: 'goal-1',
            parentId: 'mg-1',
            kind: 'milestone',
            title: 'L1',
            order: 0,
            children: [
              {
                id: 'ms-1-1',
                goalId: 'goal-1',
                parentId: 'ms-1',
                kind: 'milestone',
                title: 'L2',
                order: 0,
                children: [
                  {
                    id: 'ms-1-1-1',
                    goalId: 'goal-1',
                    parentId: 'ms-1-1',
                    kind: 'milestone',
                    title: 'L3',
                    order: 0,
                    children: [
                      {
                        id: 't-deep',
                        goalId: 'goal-1',
                        parentId: 'ms-1-1-1',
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
          {
            id: 'ms-2',
            goalId: 'goal-1',
            parentId: 'mg-1',
            kind: 'milestone',
            title: 'Parallel Shifted Branch',
            order: 1,
            prerequisiteIds: ['ms-1-1'],
            children: [
              {
                id: 't-shifted',
                goalId: 'goal-1',
                parentId: 'ms-2',
                kind: 'task',
                title: 'Shifted Leaf',
                order: 0,
              },
            ],
          },
          {
            id: 't-capstone',
            goalId: 'goal-1',
            parentId: 'mg-1',
            kind: 'task',
            title: 'Capstone',
            order: 2,
            prerequisiteIds: ['t-deep', 't-shifted'],
          },
        ],
      },
    ]);

    const layout = layoutHorizontalTree(graph);
    assertNoOverlaps(layout.nodes);

    // ms-2 shifts past ms-1-1 (col 2 -> col 3), t-shifted is col 4, t-capstone shifts past both (col 5).
    assert.equal(layout.nodeMap['ms-1-1'].column, 2);
    assert.equal(layout.nodeMap['ms-2'].column, 3);
    assert.equal(layout.nodeMap['t-shifted'].column, 4);
    assert.equal(layout.nodeMap['t-capstone'].column, 5);

    const hierarchyEdges = layout.edges.filter((e) => e.kind === 'hierarchy');
    const prereqEdges = layout.edges.filter((e) => e.kind === 'prerequisite');
    assert.equal(hierarchyEdges.length, 7);
    assert.equal(prereqEdges.length, 3);
    for (const edge of prereqEdges) {
      assert.ok(edge.to.x > edge.from.x, 'Prerequisite edge must flow left-to-right');
    }
  });

  it('performs accurate hit testing and fit-camera calculation', () => {
    const graph = unwrapGraph([
      {
        id: 'mg-1',
        goalId: 'goal-1',
        parentId: null,
        kind: 'main_goal',
        title: 'Root',
        order: 0,
        children: [
          { id: 't-1', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'Child', order: 0 },
        ],
      },
    ]);

    const layout = layoutHorizontalTree(graph);
    const child = layout.nodeMap['t-1'];

    assert.equal(hitTestNode(layout, child.centerX, child.centerY)?.id, 't-1');
    assert.equal(hitTestNode(layout, child.x - 5, child.centerY), null);
    assert.equal(hitTestNode(layout, child.x - 5, child.centerY, 8)?.id, 't-1');

    const camera = computeFitCamera(layout.bounds, 360, 640);
    assert.ok(camera.scale > 0 && camera.scale <= 1.25);
    const renderedLeft = layout.bounds.x * camera.scale + camera.translateX;
    const renderedRight =
      (layout.bounds.x + layout.bounds.width) * camera.scale + camera.translateX;
    assert.ok(Math.abs(renderedLeft - (360 - renderedRight)) < 1e-6);

    // Large tree clamps at minReadableScale and anchors cleanly at left/top padding.
    const largeFit = computeFitCamera(
      { x: 24, y: 24, width: 2200, height: 1800 },
      400,
      600,
      { padding: 20, minReadableScale: 0.55 },
    );
    assert.equal(largeFit.scale, 0.55);
    assert.ok(Math.abs((24 * 0.55 + largeFit.translateX) - 20) < 1e-6);
  });

  it('produces identical deterministic output across repeated calls', () => {
    const graph = unwrapGraph([
      {
        id: 'mg-1',
        goalId: 'goal-1',
        parentId: null,
        kind: 'main_goal',
        title: 'Goal',
        order: 0,
        children: [
          { id: 't-b', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'B', order: 1 },
          { id: 't-a', goalId: 'goal-1', parentId: 'mg-1', kind: 'task', title: 'A', order: 0 },
        ],
      },
    ]);

    const first = layoutHorizontalTree(graph);
    const second = layoutHorizontalTree(graph);
    assert.deepEqual(first, second);
  });
});
