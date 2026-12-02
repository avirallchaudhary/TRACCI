import {
  Canvas,
  Circle,
  DashPathEffect,
  Group,
  Path,
  RoundedRect,
  Text as SkiaText,
  useFont,
  type SkFont,
} from '@shopify/react-native-skia';
import { type GoalStatusToken } from '@tracci/design-tokens';
import {
  hitTestNode,
  layoutHorizontalTree,
  type CameraTransform,
  type LayoutBounds,
  type PositionedEdge,
  type PositionedNode,
  type TreeLayoutResult,
} from '@tracci/graph-layout';
import type { GoalGraph, GoalNodeKind, NodeId } from '@tracci/shared-types';
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type LayoutChangeEvent,
  Platform,
  StyleSheet,
  View,
} from 'react-native';
import {
  GestureDetector,
  useCompetingGestures,
  useLongPressGesture,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import {
  useDerivedValue,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import {
  areCamerasClose,
  buildEdgeSvgPath,
  buildGridSvgPath,
  computeCameraKeepingSelectionVisible,
  computeFitForSelection,
  computePinchCamera,
  computeWheelZoomCamera,
  computeZoomAroundPoint,
  type FontMeasurer,
  getVisibleWorldBounds,
  isRectVisible,
  MIN_CAMERA_ZOOM,
  screenToWorld,
  truncateLabel,
} from './goalTreeCanvasUtils.ts';
import { useAppTheme } from '../theme/ThemeContext.tsx';

const FONT_REGULAR = require('../../assets/fonts/DroidSans.ttf');
const FONT_BOLD = require('../../assets/fonts/DroidSans-Bold.ttf');
const PREREQUISITE_DASH_INTERVALS = [5, 5];

/**
 * Supersample Skia glyph atlases 2x and draw text at 0.5x local scale so
 * labels stay sharp even when zoomed in up to 2.0x on WebGL/Android.
 */
const FONT_SUPERSAMPLE = 2;
const TEXT_LOCAL_SCALE = 1 / FONT_SUPERSAMPLE;
const TEXT_LOCAL_TRANSFORM = [{ scale: TEXT_LOCAL_SCALE }];

export interface GoalTreeCanvasHandle {
  fitToScreen: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

export interface GoalTreeCanvasProps {
  graph: GoalGraph;
  selectedNodeId: NodeId | null;
  onSelectNode: (nodeId: NodeId | null) => void;
  onLongPressNode?: (nodeId: NodeId) => void;
  focusedNodeIds?: ReadonlySet<NodeId> | null;
  matchedNodeIds?: ReadonlySet<NodeId> | null;
  onViewportBoundsChange?: (bounds: LayoutBounds | null) => void;
  canvasRef?: React.Ref<GoalTreeCanvasHandle>;
}

interface StaticEdgeRenderModel {
  edge: PositionedEdge;
  svgPath: string;
  color: string;
  minX: number;
  minY: number;
  width: number;
  height: number;
}

interface StaticNodeRenderModel {
  positioned: PositionedNode;
  token: GoalStatusToken;
  kindLabel: string;
  titleLabel: string;
  badgeText: string;
  badgeWidth: number;
  footerLabel: string;
  showProgressBar: boolean;
}

function configureCrispFont(font: SkFont | null): SkFont | null {
  if (!font) return null;
  if (typeof font.setLinearMetrics === 'function') {
    font.setLinearMetrics(true);
  }
  if (typeof font.setSubpixel === 'function') {
    font.setSubpixel(true);
  }
  return font;
}

function createScaledMeasurer(font: SkFont | null): FontMeasurer | null {
  if (!font) return null;
  return {
    measureText: (text: string) => ({
      width: font.measureText(text).width * TEXT_LOCAL_SCALE,
    }),
  };
}

function getKindLabel(kind: GoalNodeKind, isRequired: boolean): string {
  switch (kind) {
    case 'main_goal':
      return 'MAIN GOAL';
    case 'milestone':
      return isRequired ? 'MILESTONE' : 'OPT MILESTONE';
    case 'task':
      return isRequired ? 'TASK' : 'OPTIONAL';
  }
}

export const GoalTreeCanvas = forwardRef<
  GoalTreeCanvasHandle,
  GoalTreeCanvasProps
>(function GoalTreeCanvas(
  {
    graph,
    selectedNodeId,
    onSelectNode,
    onLongPressNode,
    focusedNodeIds = null,
    matchedNodeIds = null,
    onViewportBoundsChange,
    canvasRef,
  },
  ref,
) {
  const { colors, statusTokens, canvasTokens } = useAppTheme();
  const rawTitleFont = useFont(FONT_BOLD, 14 * FONT_SUPERSAMPLE);
  const rawMetaFont = useFont(FONT_REGULAR, 10.5 * FONT_SUPERSAMPLE);
  const rawBadgeFont = useFont(FONT_BOLD, 10 * FONT_SUPERSAMPLE);

  const titleFont = useMemo(() => configureCrispFont(rawTitleFont), [rawTitleFont]);
  const metaFont = useMemo(() => configureCrispFont(rawMetaFont), [rawMetaFont]);
  const badgeFont = useMemo(() => configureCrispFont(rawBadgeFont), [rawBadgeFont]);

  const titleMeasurer = useMemo(() => createScaledMeasurer(titleFont), [titleFont]);
  const metaMeasurer = useMemo(() => createScaledMeasurer(metaFont), [metaFont]);
  const badgeMeasurer = useMemo(() => createScaledMeasurer(badgeFont), [badgeFont]);

  const containerRef = useRef<React.ComponentRef<typeof View>>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [settledBounds, setSettledBounds] = useState<LayoutBounds | null>(null);
  const prevRootKeyRef = useRef('');
  const prevNodeCountRef = useRef(0);
  const prevViewportRef = useRef({ width: 0, height: 0 });
  const prevSelectedNodeIdRef = useRef<NodeId | null>(null);
  const hasUserMovedCameraRef = useRef(false);
  const autoInspectorPanRef = useRef<{ dx: number; dy: number } | null>(null);
  const wheelSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Layout is computed strictly in @tracci/graph-layout and memoized per graph change.
  const layout: TreeLayoutResult = useMemo(
    () => layoutHorizontalTree(graph),
    [graph],
  );

  // Static SVG paths and truncated labels are prebuilt outside gesture frames.
  const gridSvgPath = useMemo(
    () => buildGridSvgPath(layout.bounds),
    [layout.bounds],
  );

  const staticEdges = useMemo<StaticEdgeRenderModel[]>(() => {
    return layout.edges.map((edge) => {
      const targetNode = layout.nodeMap[edge.toId]?.node;
      const color =
        edge.kind === 'prerequisite'
          ? edge.satisfied
            ? canvasTokens.prerequisiteMet
            : canvasTokens.prerequisitePending
          : targetNode
            ? statusTokens[targetNode.status].connector
            : colors.border;

      const minX = Math.min(
        edge.from.x,
        edge.control1.x,
        edge.control2.x,
        edge.to.x,
      );
      const maxX = Math.max(
        edge.from.x,
        edge.control1.x,
        edge.control2.x,
        edge.to.x,
      );
      const minY = Math.min(
        edge.from.y,
        edge.control1.y,
        edge.control2.y,
        edge.to.y,
      );
      const maxY = Math.max(
        edge.from.y,
        edge.control1.y,
        edge.control2.y,
        edge.to.y,
      );

      return {
        edge,
        svgPath: buildEdgeSvgPath(edge),
        color,
        minX,
        minY,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
      };
    });
  }, [layout, colors, statusTokens, canvasTokens]);

  const staticNodes = useMemo<StaticNodeRenderModel[]>(() => {
    return layout.nodes.map((positioned) => {
      const { node, width } = positioned;
      const token = statusTokens[node.status];
      const badgeText = token.label;
      const badgeTextWidth = badgeMeasurer
        ? badgeMeasurer.measureText(badgeText).width
        : badgeText.length * 5.8;
      const badgeWidth = Math.ceil(badgeTextWidth + 14);
      const kindLabel = truncateLabel(
        getKindLabel(node.kind, node.isRequired),
        width - badgeWidth - 34,
        metaMeasurer,
        14,
      );
      const titleLabel = truncateLabel(
        node.title,
        width - 30,
        titleMeasurer,
        26,
      );

      const isParent = node.kind === 'main_goal' || node.kind === 'milestone';
      const pct = Math.round(node.progress * 100);
      const footerLabel = isParent
        ? `${pct}% complete`
        : node.status === 'rejected' && node.rejectionReason
          ? truncateLabel(
              `Rejected: ${node.rejectionReason}`,
              width - 34,
              metaMeasurer,
              25,
            )
          : node.requiresApproval
            ? 'Approval gate'
            : node.prerequisiteIds.length > 0
              ? `${node.prerequisiteIds.length} prereq${node.prerequisiteIds.length > 1 ? 's' : ''}`
              : 'Ready';

      return {
        positioned,
        token,
        kindLabel,
        titleLabel,
        badgeText,
        badgeWidth,
        footerLabel,
        showProgressBar: isParent || node.progress > 0,
      };
    });
  }, [layout, titleMeasurer, metaMeasurer, badgeMeasurer, statusTokens]);

  // Camera shared values live strictly on the UI thread.
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const scale = useSharedValue(1);

  const panStartX = useSharedValue(0);
  const panStartY = useSharedValue(0);

  const pinchStartX = useSharedValue(0);
  const pinchStartY = useSharedValue(0);
  const pinchStartScale = useSharedValue(1);
  const pinchFocalX = useSharedValue(0);
  const pinchFocalY = useSharedValue(0);
  const isPinching = useSharedValue(false);

  const cameraTransform = useDerivedValue(() => [
    { translateX: translateX.value },
    { translateY: translateY.value },
    { scale: scale.value },
  ]);

  const updateSettledBounds = useCallback(
    (tx: number, ty: number, sc: number) => {
      const cam = { translateX: tx, translateY: ty, scale: sc };
      setSettledBounds(
        getVisibleWorldBounds(cam, viewport.width, viewport.height),
      );
      onViewportBoundsChange?.(
        getVisibleWorldBounds(cam, viewport.width, viewport.height, 0),
      );
    },
    [viewport.width, viewport.height, onViewportBoundsChange],
  );

  const markCameraMovedByUser = useCallback(() => {
    hasUserMovedCameraRef.current = true;
    autoInspectorPanRef.current = null;
  }, []);

  const applyCamera = useCallback(
    (next: CameraTransform, animated = true, duration = 220) => {
      if (animated) {
        translateX.value = withTiming(next.translateX, { duration });
        translateY.value = withTiming(next.translateY, { duration });
        scale.value = withTiming(next.scale, { duration });
      } else {
        translateX.value = next.translateX;
        translateY.value = next.translateY;
        scale.value = next.scale;
      }
      setSettledBounds(
        getVisibleWorldBounds(next, viewport.width, viewport.height),
      );
      onViewportBoundsChange?.(
        getVisibleWorldBounds(next, viewport.width, viewport.height, 0),
      );
    },
    [translateX, translateY, scale, viewport.width, viewport.height, onViewportBoundsChange],
  );

  const fitToScreen = useCallback(
    (animated = true) => {
      if (
        viewport.width <= 0 ||
        viewport.height <= 0 ||
        layout.nodes.length === 0
      ) {
        return;
      }

      hasUserMovedCameraRef.current = false;
      autoInspectorPanRef.current = null;
      const minReadableScale = viewport.width >= 768 ? 0.58 : 0.56;
      const selectedBounds =
        selectedNodeId !== null ? layout.nodeMap[selectedNodeId] ?? null : null;
      const fit = computeFitForSelection(
        layout.bounds,
        selectedBounds,
        viewport.width,
        viewport.height,
        {
          padding: 22,
          minScale: MIN_CAMERA_ZOOM,
          maxScale: 1.15,
          minReadableScale,
        },
      );

      applyCamera(fit, animated, 240);
    },
    [layout, selectedNodeId, viewport.width, viewport.height, applyCamera],
  );

  const zoomByFactor = useCallback(
    (factor: number) => {
      if (viewport.width <= 0 || viewport.height <= 0) return;
      hasUserMovedCameraRef.current = true;
      autoInspectorPanRef.current = null;
      const next = computeZoomAroundPoint(
        {
          translateX: translateX.value,
          translateY: translateY.value,
          scale: scale.value,
        },
        scale.value * factor,
        viewport.width / 2,
        viewport.height / 2,
      );
      applyCamera(next, true, 180);
    },
    [viewport.width, viewport.height, translateX, translateY, scale, applyCamera],
  );

  useImperativeHandle(
    canvasRef ?? ref,
    () => ({
      fitToScreen: () => fitToScreen(true),
      zoomIn: () => zoomByFactor(1.25),
      zoomOut: () => zoomByFactor(0.8),
    }),
    [fitToScreen, zoomByFactor],
  );

  // Coordinate initial fit, goal-switch fit reset, desktop framing, and user-camera preservation.
  const rootKey = graph.mainGoalIds.join('|');
  useEffect(() => {
    const count = layout.nodes.length;
    if (count === 0) {
      prevRootKeyRef.current = '';
      prevNodeCountRef.current = 0;
      prevViewportRef.current = viewport;
      prevSelectedNodeIdRef.current = selectedNodeId;
      hasUserMovedCameraRef.current = false;
      autoInspectorPanRef.current = null;
      setSettledBounds(null);
      return;
    }

    if (viewport.width <= 0 || viewport.height <= 0) {
      return;
    }

    const prevRootKey = prevRootKeyRef.current;
    const prevCount = prevNodeCountRef.current;
    const prevViewport = prevViewportRef.current;
    const prevSelected = prevSelectedNodeIdRef.current;

    prevRootKeyRef.current = rootKey;
    prevNodeCountRef.current = count;
    prevViewportRef.current = viewport;
    prevSelectedNodeIdRef.current = selectedNodeId;

    const rootChanged = prevRootKey !== '' && prevRootKey !== rootKey;
    if (rootChanged) {
      hasUserMovedCameraRef.current = false;
      autoInspectorPanRef.current = null;
    }

    const isFirstReady =
      prevCount === 0 || prevViewport.width <= 0 || prevViewport.height <= 0;
    const viewportShrunk =
      prevViewport.width > 0 && viewport.width < prevViewport.width;
    const viewportGrew =
      prevViewport.width > 0 && viewport.width > prevViewport.width;
    const viewportChanged =
      prevViewport.width !== viewport.width ||
      prevViewport.height !== viewport.height;
    const selectionChanged = selectedNodeId !== prevSelected;

    if (isFirstReady || rootChanged) {
      fitToScreen(false);
      return;
    }

    if (!hasUserMovedCameraRef.current) {
      const minReadableScale = viewport.width >= 768 ? 0.58 : 0.56;
      const selectedBounds =
        selectedNodeId !== null ? layout.nodeMap[selectedNodeId] ?? null : null;
      const fit = computeFitForSelection(
        layout.bounds,
        selectedBounds,
        viewport.width,
        viewport.height,
        {
          padding: 22,
          minScale: MIN_CAMERA_ZOOM,
          maxScale: 1.15,
          minReadableScale,
        },
      );
      const current: CameraTransform = {
        translateX: translateX.value,
        translateY: translateY.value,
        scale: scale.value,
      };
      if (!areCamerasClose(current, fit)) {
        applyCamera(fit, viewportChanged || selectionChanged, 220);
      } else {
        updateSettledBounds(current.translateX, current.translateY, current.scale);
      }
      autoInspectorPanRef.current = null;
      return;
    }

    // User has manually zoomed/panned: preserve zoom and avoid disruptive resets.
    const current: CameraTransform = {
      translateX: translateX.value,
      translateY: translateY.value,
      scale: scale.value,
    };

    if (selectedNodeId === null && viewportGrew && autoInspectorPanRef.current) {
      const { dx, dy } = autoInspectorPanRef.current;
      autoInspectorPanRef.current = null;
      applyCamera(
        {
          translateX: current.translateX - dx,
          translateY: current.translateY - dy,
          scale: current.scale,
        },
        true,
        220,
      );
      return;
    }

    if (selectedNodeId !== null && (viewportShrunk || selectionChanged)) {
      const selectedBounds = layout.nodeMap[selectedNodeId] ?? null;
      if (selectedBounds) {
        const adjustment = computeCameraKeepingSelectionVisible(
          current,
          selectedBounds,
          viewport.width,
          viewport.height,
          32,
        );
        if (adjustment.appliedShiftX !== 0 || adjustment.appliedShiftY !== 0) {
          const prevShift = autoInspectorPanRef.current ?? { dx: 0, dy: 0 };
          autoInspectorPanRef.current = {
            dx: prevShift.dx + adjustment.appliedShiftX,
            dy: prevShift.dy + adjustment.appliedShiftY,
          };
          applyCamera(adjustment.camera, true, 220);
          return;
        }
      }
    }

    updateSettledBounds(current.translateX, current.translateY, current.scale);
  }, [
    rootKey,
    viewport,
    layout,
    selectedNodeId,
    fitToScreen,
    applyCamera,
    updateSettledBounds,
    translateX,
    translateY,
    scale,
  ]);

  // Web-only cursor-anchored mouse-wheel and trackpad-pinch zoom.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = containerRef.current as unknown as {
      addEventListener?: (
        type: string,
        listener: (event: WheelEvent) => void,
        options?: AddEventListenerOptions,
      ) => void;
      removeEventListener?: (
        type: string,
        listener: (event: WheelEvent) => void,
      ) => void;
      getBoundingClientRect?: () => DOMRect;
    } | null;

    if (
      !node ||
      typeof node.addEventListener !== 'function' ||
      typeof node.removeEventListener !== 'function' ||
      typeof node.getBoundingClientRect !== 'function'
    ) {
      return;
    }

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.deltaY === 0) return;

      const rect = node.getBoundingClientRect!();
      const cursorX = event.clientX - rect.left;
      const cursorY = event.clientY - rect.top;

      hasUserMovedCameraRef.current = true;
      autoInspectorPanRef.current = null;
      const next = computeWheelZoomCamera(
        {
          translateX: translateX.value,
          translateY: translateY.value,
          scale: scale.value,
        },
        cursorX,
        cursorY,
        event.deltaY,
        event.ctrlKey,
      );

      translateX.value = next.translateX;
      translateY.value = next.translateY;
      scale.value = next.scale;

      if (wheelSettleTimerRef.current) {
        clearTimeout(wheelSettleTimerRef.current);
      }
      wheelSettleTimerRef.current = setTimeout(() => {
        updateSettledBounds(next.translateX, next.translateY, next.scale);
      }, 120);
    };

    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      node.removeEventListener?.('wheel', handleWheel);
      if (wheelSettleTimerRef.current) {
        clearTimeout(wheelSettleTimerRef.current);
      }
    };
  }, [translateX, translateY, scale, updateSettledBounds]);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setViewport((prev) =>
      prev.width === width && prev.height === height ? prev : { width, height },
    );
  }, []);

  const handleWorldTap = useCallback(
    (worldX: number, worldY: number) => {
      const hit = hitTestNode(layout, worldX, worldY, 6);
      onSelectNode(hit ? hit.id : null);
    },
    [layout, onSelectNode],
  );

  const handleWorldLongPress = useCallback(
    (worldX: number, worldY: number) => {
      const hit = hitTestNode(layout, worldX, worldY, 6);
      if (hit) {
        onSelectNode(hit.id);
        onLongPressNode?.(hit.id);
      }
    },
    [layout, onSelectNode, onLongPressNode],
  );

  const panGesture = usePanGesture({
    maxPointers: 1,
    minDistance: 6,
    onActivate: () => {
      'worklet';
      panStartX.value = translateX.value;
      panStartY.value = translateY.value;
      scheduleOnRN(markCameraMovedByUser);
    },
    onUpdate: (event) => {
      'worklet';
      if (isPinching.value) {
        panStartX.value = translateX.value - event.translationX;
        panStartY.value = translateY.value - event.translationY;
        return;
      }
      translateX.value = panStartX.value + event.translationX;
      translateY.value = panStartY.value + event.translationY;
    },
    onDeactivate: () => {
      'worklet';
      scheduleOnRN(
        updateSettledBounds,
        translateX.value,
        translateY.value,
        scale.value,
      );
    },
  });

  const pinchGesture = usePinchGesture({
    onActivate: (event) => {
      'worklet';
      isPinching.value = true;
      pinchStartX.value = translateX.value;
      pinchStartY.value = translateY.value;
      pinchStartScale.value = scale.value;
      pinchFocalX.value = event.focalX;
      pinchFocalY.value = event.focalY;
      scheduleOnRN(markCameraMovedByUser);
    },
    onUpdate: (event) => {
      'worklet';
      const next = computePinchCamera(
        {
          translateX: pinchStartX.value,
          translateY: pinchStartY.value,
          scale: pinchStartScale.value,
        },
        pinchFocalX.value,
        pinchFocalY.value,
        event.focalX,
        event.focalY,
        event.scale,
      );
      translateX.value = next.translateX;
      translateY.value = next.translateY;
      scale.value = next.scale;
    },
    onDeactivate: () => {
      'worklet';
      isPinching.value = false;
      scheduleOnRN(
        updateSettledBounds,
        translateX.value,
        translateY.value,
        scale.value,
      );
    },
  });

  const tapGesture = useTapGesture({
    maxDistance: 8,
    numberOfTaps: 1,
    onActivate: (event) => {
      'worklet';
      const worldPoint = screenToWorld(event.x, event.y, {
        translateX: translateX.value,
        translateY: translateY.value,
        scale: scale.value,
      });
      scheduleOnRN(handleWorldTap, worldPoint.x, worldPoint.y);
    },
  });

  const longPressGesture = useLongPressGesture({
    minDuration: 450,
    maxDistance: 10,
    onActivate: (event) => {
      'worklet';
      const worldPoint = screenToWorld(event.x, event.y, {
        translateX: translateX.value,
        translateY: translateY.value,
        scale: scale.value,
      });
      scheduleOnRN(handleWorldLongPress, worldPoint.x, worldPoint.y);
    },
  });

  const panAndPinch = useSimultaneousGestures(panGesture, pinchGesture);
  const pressGestures = useCompetingGestures(longPressGesture, tapGesture);
  const composedGesture = useCompetingGestures(panAndPinch, pressGestures);

  const visibleEdges = useMemo(
    () =>
      staticEdges.filter((item) =>
        isRectVisible(item.minX, item.minY, item.width, item.height, settledBounds),
      ),
    [staticEdges, settledBounds],
  );

  const visiblePrerequisiteEdges = useMemo(
    () => visibleEdges.filter((item) => item.edge.kind === 'prerequisite'),
    [visibleEdges],
  );

  const visibleHierarchyEdges = useMemo(
    () => visibleEdges.filter((item) => item.edge.kind === 'hierarchy'),
    [visibleEdges],
  );

  const visibleNodes = useMemo(
    () =>
      staticNodes.filter((item) =>
        isRectVisible(
          item.positioned.x,
          item.positioned.y,
          item.positioned.width,
          item.positioned.height,
          settledBounds,
        ),
      ),
    [staticNodes, settledBounds],
  );

  const selectedPositioned =
    selectedNodeId !== null ? layout.nodeMap[selectedNodeId] ?? null : null;

  return (
    <View
      ref={containerRef}
      style={[styles.container, { backgroundColor: colors.background }]}
      onLayout={handleLayout}
    >
      <GestureDetector gesture={composedGesture}>
        <Canvas opaque style={styles.canvas}>
          <RoundedRect
            x={0}
            y={0}
            width={Math.max(viewport.width, 1)}
            height={Math.max(viewport.height, 1)}
            r={0}
            color={colors.background}
          />
          <Group transform={cameraTransform}>
            {/* Subtle structural grid */}
            <Path
              path={gridSvgPath}
              style="stroke"
              strokeWidth={1}
              color={colors.gridDot}
            />

            {/* Prerequisite connectors rendered softly behind hierarchy lines */}
            {visiblePrerequisiteEdges.map((item) => {
              const touchesSelection =
                selectedNodeId !== null &&
                (item.edge.fromId === selectedNodeId ||
                  item.edge.toId === selectedNodeId);
              const inFocus =
                (!focusedNodeIds ||
                  (focusedNodeIds.has(item.edge.fromId) &&
                    focusedNodeIds.has(item.edge.toId))) &&
                (!matchedNodeIds ||
                  matchedNodeIds.has(item.edge.fromId) ||
                  matchedNodeIds.has(item.edge.toId));
              const baseOpacity = touchesSelection
                ? 0.95
                : item.edge.satisfied
                  ? 0.65
                  : 0.42;
              return (
                <Group
                  key={item.edge.id}
                  opacity={inFocus ? baseOpacity : 0.14}
                >
                  <Path
                    path={item.svgPath}
                    style="stroke"
                    strokeWidth={touchesSelection ? 2 : 1.35}
                    strokeCap="round"
                    color={item.color}
                  >
                    <DashPathEffect intervals={PREREQUISITE_DASH_INTERVALS} />
                  </Path>
                  <Circle
                    cx={item.edge.to.x}
                    cy={item.edge.to.y}
                    r={touchesSelection ? 3.5 : 2.5}
                    color={item.color}
                  />
                </Group>
              );
            })}

            {/* Parent-child hierarchy connectors */}
            {visibleHierarchyEdges.map((item) => {
              const touchesSelection =
                selectedNodeId !== null &&
                (item.edge.fromId === selectedNodeId ||
                  item.edge.toId === selectedNodeId);
              const inFocus =
                (!focusedNodeIds ||
                  (focusedNodeIds.has(item.edge.fromId) &&
                    focusedNodeIds.has(item.edge.toId))) &&
                (!matchedNodeIds ||
                  matchedNodeIds.has(item.edge.fromId) ||
                  matchedNodeIds.has(item.edge.toId));
              return (
                <Path
                  key={item.edge.id}
                  path={item.svgPath}
                  style="stroke"
                  strokeWidth={touchesSelection ? 2.75 : 2.1}
                  strokeCap="round"
                  opacity={inFocus ? (touchesSelection ? 1 : 0.92) : 0.18}
                  color={item.color}
                />
              );
            })}

            {/* Selection focus ring */}
            {selectedPositioned ? (
              <RoundedRect
                x={selectedPositioned.x - 2.5}
                y={selectedPositioned.y - 2.5}
                width={selectedPositioned.width + 5}
                height={selectedPositioned.height + 5}
                r={14}
                style="stroke"
                strokeWidth={2}
                color={canvasTokens.selectionRing}
              />
            ) : null}

            {/* Node cards */}
            {visibleNodes.map((item) => {
              const {
                positioned,
                token,
                kindLabel,
                titleLabel,
                badgeText,
                badgeWidth,
                footerLabel,
                showProgressBar,
              } = item;
              const { x, y, width, height, node } = positioned;
              const isSelected = node.id === selectedNodeId;
              const isMatched = matchedNodeIds ? matchedNodeIds.has(node.id) : false;
              const isInFocus = !focusedNodeIds || focusedNodeIds.has(node.id);
              const passesFilter = !matchedNodeIds || isMatched || isSelected;
              const nodeOpacity = isInFocus && passesFilter ? 1 : 0.24;
              const isMainGoal = node.kind === 'main_goal';
              const barTrackWidth = width - 36;
              const barFillWidth = Math.max(
                0,
                Math.min(1, node.progress) * barTrackWidth,
              );

              return (
                <Group key={node.id} opacity={nodeOpacity}>
                  <RoundedRect
                    x={x}
                    y={y}
                    width={width}
                    height={height}
                    r={12}
                    color={token.surface}
                  />
                  <RoundedRect
                    x={x}
                    y={y}
                    width={width}
                    height={height}
                    r={12}
                    style="stroke"
                    strokeWidth={isSelected || isMatched ? 1.85 : isMainGoal ? 1.75 : 1.2}
                    color={
                      isSelected
                        ? canvasTokens.selectionRing
                        : isMatched
                          ? colors.primary
                          : token.border
                    }
                  />

                  {/* Left status accent indicator */}
                  <RoundedRect
                    x={x + 8}
                    y={y + 9}
                    width={isMainGoal ? 4 : 3.5}
                    height={height - 18}
                    r={2}
                    color={token.accent}
                  />

                  {/* Status pill */}
                  <RoundedRect
                    x={x + width - badgeWidth - 10}
                    y={y + 7}
                    width={badgeWidth}
                    height={16}
                    r={6}
                    color={token.badgeBackground}
                  />

                  {/* Supersampled crisp Skia text rendered at 0.5x local scale */}
                  <Group transform={TEXT_LOCAL_TRANSFORM}>
                    {metaFont ? (
                      <SkiaText
                        x={(x + 19) * FONT_SUPERSAMPLE}
                        y={(y + 18) * FONT_SUPERSAMPLE}
                        text={kindLabel}
                        font={metaFont}
                        color={colors.textMuted}
                      />
                    ) : null}

                    {badgeFont ? (
                      <SkiaText
                        x={(x + width - badgeWidth - 3) * FONT_SUPERSAMPLE}
                        y={(y + 18) * FONT_SUPERSAMPLE}
                        text={badgeText}
                        font={badgeFont}
                        color={token.badgeText}
                      />
                    ) : null}

                    {titleFont ? (
                      <SkiaText
                        x={(x + 19) * FONT_SUPERSAMPLE}
                        y={(y + 40) * FONT_SUPERSAMPLE}
                        text={titleLabel}
                        font={titleFont}
                        color={token.text}
                      />
                    ) : null}

                    {!showProgressBar && metaFont ? (
                      <SkiaText
                        x={(x + 19) * FONT_SUPERSAMPLE}
                        y={(y + height - 8) * FONT_SUPERSAMPLE}
                        text={footerLabel}
                        font={metaFont}
                        color={
                          node.status === 'rejected'
                            ? token.badgeText
                            : colors.textDim
                        }
                      />
                    ) : null}
                  </Group>

                  {showProgressBar ? (
                    <Group>
                      <RoundedRect
                        x={x + 19}
                        y={y + height - 11}
                        width={barTrackWidth}
                        height={3.5}
                        r={2}
                        color={canvasTokens.progressTrack}
                      />
                      {barFillWidth > 0 ? (
                        <RoundedRect
                          x={x + 19}
                          y={y + height - 11}
                          width={barFillWidth}
                          height={3.5}
                          r={2}
                          color={token.accent}
                        />
                      ) : null}
                    </Group>
                  ) : null}
                </Group>
              );
            })}
          </Group>
        </Canvas>
      </GestureDetector>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  canvas: {
    flex: 1,
  },
});

export default GoalTreeCanvas;
