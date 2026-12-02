import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hitTestNode, layoutHorizontalTree } from '@tracci/graph-layout';
import {
  buildEdgeSvgPath,
  clampZoom,
  computeCameraKeepingSelectionVisible,
  computeFitForSelection,
  computeFocusedBranchNodeIds,
  computeMinimapProjection,
  computePinchCamera,
  computeWheelZoomCamera,
  filterGoalTreeNodes,
  isRectVisible,
  MAX_CAMERA_ZOOM,
  MIN_CAMERA_ZOOM,
  screenToWorld,
  truncateLabel,
} from '../src/components/goalTreeCanvasUtils.ts';
import { createSampleGoalGraph } from '../src/data/sampleGoalTree.ts';

describe('@tracci/mobile goalTreeCanvasUtils', () => {
  it('clamps zoom within [0.35, 2.0] and converts screen coordinates to world coordinates across zoom levels', () => {
    assert.equal(clampZoom(0.1), MIN_CAMERA_ZOOM);
    assert.equal(clampZoom(5), MAX_CAMERA_ZOOM);
    assert.equal(clampZoom(1.25), 1.25);

    const graph = createSampleGoalGraph();
    const layout = layoutHorizontalTree(graph);
    const target = layout.nodeMap['t-canvas-render'];
    assert.ok(target);

    for (const scale of [0.35, 0.85, 1.0, 2.0]) {
      const camera = { translateX: -45, translateY: 120, scale };
      const screenX = target.centerX * camera.scale + camera.translateX;
      const screenY = target.centerY * camera.scale + camera.translateY;
      const world = screenToWorld(screenX, screenY, camera);
      const hit = hitTestNode(layout, world.x, world.y);
      assert.equal(hit?.id, 't-canvas-render');
    }
  });

  it('keeps the world focal point anchored under fingers during pinch-to-zoom', () => {
    const startCamera = { translateX: 40, translateY: -20, scale: 1.0 };
    const startFocalX = 200;
    const startFocalY = 300;
    const startWorld = screenToWorld(startFocalX, startFocalY, startCamera);

    const nextCamera = computePinchCamera(
      startCamera,
      startFocalX,
      startFocalY,
      230,
      320,
      1.6,
    );
    assert.equal(nextCamera.scale, 1.6);

    const worldAfter = screenToWorld(230, 320, nextCamera);
    assert.ok(Math.abs(worldAfter.x - startWorld.x) < 1e-6);
    assert.ok(Math.abs(worldAfter.y - startWorld.y) < 1e-6);
  });

  it('zooms around the mouse cursor on wheel and trackpad-pinch events', () => {
    const startCamera = { translateX: 25, translateY: -15, scale: 1.0 };
    const cursorX = 320;
    const cursorY = 180;
    const anchorWorld = screenToWorld(cursorX, cursorY, startCamera);

    const zoomedIn = computeWheelZoomCamera(startCamera, cursorX, cursorY, -120, false);
    assert.ok(zoomedIn.scale > startCamera.scale && zoomedIn.scale <= MAX_CAMERA_ZOOM);
    const afterInWorld = screenToWorld(cursorX, cursorY, zoomedIn);
    assert.ok(Math.abs(afterInWorld.x - anchorWorld.x) < 1e-6);
    assert.ok(Math.abs(afterInWorld.y - anchorWorld.y) < 1e-6);

    const trackpadZoomOut = computeWheelZoomCamera(zoomedIn, cursorX, cursorY, 40, true);
    assert.ok(trackpadZoomOut.scale < zoomedIn.scale);
    const afterOutWorld = screenToWorld(cursorX, cursorY, trackpadZoomOut);
    assert.ok(Math.abs(afterOutWorld.x - anchorWorld.x) < 1e-6);
    assert.ok(Math.abs(afterOutWorld.y - anchorWorld.y) < 1e-6);
  });

  it('truncates long labels predictably and builds valid edge SVG paths and culling checks', () => {
    const fakeFont = {
      measureText: (txt: string) => ({ width: txt.length * 8 }),
    };

    assert.equal(truncateLabel('Short', 100, fakeFont), 'Short');
    const clipped = truncateLabel('Production Release Verification Gate', 90, fakeFont);
    assert.ok(clipped.endsWith('…'));
    assert.ok(fakeFont.measureText(clipped).width <= 90);
    assert.equal(truncateLabel('Very Long Label Here', 100, null, 10), 'Very Long…');

    const layout = layoutHorizontalTree(createSampleGoalGraph());
    const path = buildEdgeSvgPath(layout.edges[0]);
    assert.ok(path.startsWith('M ') && path.includes(' C '));

    assert.equal(
      isRectVisible(10, 10, 50, 50, { x: 0, y: 0, width: 100, height: 100 }),
      true,
    );
    assert.equal(
      isRectVisible(200, 200, 50, 50, { x: 0, y: 0, width: 100, height: 100 }),
      false,
    );
  });

  it('keeps user zoom untouched and nudges pan minimally only when inspector hides selected node', () => {
    const userCamera = { translateX: 40, translateY: -20, scale: 1.25 };
    const leftNode = { x: 24, y: 120, width: 236, height: 66 };

    // Already visible in narrowed 940px desktop viewport -> zero disruption.
    const untouched = computeCameraKeepingSelectionVisible(
      userCamera,
      leftNode,
      940,
      700,
      32,
    );
    assert.deepEqual(untouched.camera, userCamera);
    assert.equal(untouched.appliedShiftX, 0);
    assert.equal(untouched.appliedShiftY, 0);

    // Deep child near right side of 1280px screen gets covered when canvas shrinks to 940px.
    const deepRightNode = { x: 740, y: 120, width: 236, height: 66 };
    const nudged = computeCameraKeepingSelectionVisible(
      userCamera,
      deepRightNode,
      940,
      700,
      32,
    );
    assert.equal(nudged.camera.scale, userCamera.scale);
    assert.ok(nudged.appliedShiftX < 0);
    const nudgedRightScreen =
      (deepRightNode.x + deepRightNode.width) * nudged.camera.scale +
      nudged.camera.translateX;
    assert.ok(nudgedRightScreen <= 940 - 32 + 1e-6);
  });

  it('ensures fit-for-selection keeps deep nodes visible when constrained by minReadableScale', () => {
    const bounds = { x: 20, y: 20, width: 1800, height: 900 };
    const deepRightNode = { x: 1580, y: 300, width: 236, height: 66 };
    const fit = computeFitForSelection(bounds, deepRightNode, 900, 700, {
      padding: 22,
      minReadableScale: 0.65,
      maxScale: 1.15,
    });
    assert.equal(fit.scale, 0.65);
    const rightScreen =
      (deepRightNode.x + deepRightNode.width) * fit.scale + fit.translateX;
    assert.ok(rightScreen <= 900 - 22 + 1e-6);
  });

  it('computes focused branch node IDs including ancestors, descendants, prerequisites, and dependents', () => {
    const graph = createSampleGoalGraph();
    const focusedBranch = computeFocusedBranchNodeIds(graph, 'ms-execution');
    assert.ok(focusedBranch);
    assert.equal(focusedBranch.has('ms-execution'), true);
    assert.equal(focusedBranch.has('mg-launch'), true);
    assert.equal(focusedBranch.has('t-canvas-render'), true);
    assert.equal(focusedBranch.has('t-release-gate'), true);
    assert.equal(focusedBranch.has('t-types'), false);

    const focusedLeaf = computeFocusedBranchNodeIds(graph, 't-label-fit');
    assert.ok(focusedLeaf);
    assert.equal(focusedLeaf.has('t-label-fit'), true);
    assert.equal(focusedLeaf.has('t-font-bundle'), true);
    assert.equal(focusedLeaf.has('ms-typography'), true);
    assert.equal(focusedLeaf.has('mg-launch'), true);

    assert.equal(computeFocusedBranchNodeIds(graph, null), null);
    assert.equal(computeFocusedBranchNodeIds(graph, 'non-existent'), null);
  });

  it('filters goal tree nodes by text query and status without mutating graph', () => {
    const graph = createSampleGoalGraph();
    assert.deepEqual(filterGoalTreeNodes(graph, '', 'all'), []);

    const byStatus = filterGoalTreeNodes(graph, '', 'completed');
    assert.ok(byStatus.length > 0);
    assert.ok(byStatus.every((n) => n.status === 'completed'));

    const byQuery = filterGoalTreeNodes(graph, 'skia', 'all');
    assert.ok(byQuery.some((n) => n.id === 't-canvas-render'));
    assert.ok(
      byQuery.every(
        (n) =>
          n.title.toLowerCase().includes('skia') ||
          (n.description ?? '').toLowerCase().includes('skia'),
      ),
    );
  });

  it('projects graph bounds and clamps visible camera frame inside minimap box', () => {
    const projection = computeMinimapProjection(
      { x: 0, y: 0, width: 1000, height: 500 },
      { x: -100, y: 50, width: 400, height: 250 },
      148,
      88,
    );
    assert.ok(projection.scale > 0);
    assert.ok(projection.viewportRect);
    assert.ok(projection.viewportRect.left >= 2);
    assert.ok(projection.viewportRect.top >= 2);
    assert.ok(projection.viewportRect.left + projection.viewportRect.width <= 148);
    assert.ok(projection.viewportRect.top + projection.viewportRect.height <= 88);
  });
});
