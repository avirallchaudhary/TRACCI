import type { GoalNode, NodeId } from '@tracci/shared-types';

/** 2D point in world/canvas space. */
export interface Point {
  x: number;
  y: number;
}

/** Configuration parameters for horizontal left-to-right tree layout. */
export interface LayoutConfig {
  nodeWidth: number;
  nodeHeight: number;
  columnGap: number;
  rowGap: number;
  branchGap: number;
  mainGoalGap: number;
  paddingX: number;
  paddingY: number;
}

/** Positioned goal node with bounding box and center coordinates. */
export interface PositionedNode {
  id: NodeId;
  node: GoalNode;
  column: number;
  depth: number;
  x: number;
  y: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export type EdgeKind = 'hierarchy' | 'prerequisite';

/** Cubic Bezier connector between two positioned nodes. */
export interface PositionedEdge {
  id: string;
  kind: EdgeKind;
  fromId: NodeId;
  toId: NodeId;
  from: Point;
  control1: Point;
  control2: Point;
  to: Point;
  /** True when the prerequisite node is completed (meaningful for prerequisite edges). */
  satisfied: boolean;
}

/** Bounding rectangle enclosing the entire laid-out tree. */
export interface LayoutBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Complete deterministic layout output consumed by Skia or desktop renderers. */
export interface TreeLayoutResult {
  nodes: readonly PositionedNode[];
  nodeMap: Readonly<Record<NodeId, PositionedNode>>;
  edges: readonly PositionedEdge[];
  bounds: LayoutBounds;
  config: LayoutConfig;
}

/** Camera transform aligning world space into a viewport. */
export interface CameraTransform {
  translateX: number;
  translateY: number;
  scale: number;
}

export interface FitCameraOptions {
  padding?: number;
  minScale?: number;
  maxScale?: number;
  /** Minimum readable scale when fitting large graphs (defaults to minScale). */
  minReadableScale?: number;
}
