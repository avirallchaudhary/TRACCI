import type { GoalGraph, GoalNode, NodeId } from '@tracci/shared-types';
import type {
  LayoutBounds,
  LayoutConfig,
  Point,
  PositionedEdge,
  PositionedNode,
  TreeLayoutResult,
} from './types.ts';

export const DEFAULT_LAYOUT_CONFIG: LayoutConfig = {
  nodeWidth: 244,
  nodeHeight: 66,
  columnGap: 64,
  rowGap: 12,
  branchGap: 24,
  mainGoalGap: 48,
  paddingX: 20,
  paddingY: 20,
};

function buildSortedChildrenMap(
  nodes: Readonly<Record<NodeId, GoalNode>>,
): Map<NodeId, GoalNode[]> {
  const map = new Map<NodeId, GoalNode[]>();
  for (const node of Object.values(nodes)) {
    if (node.parentId !== null && nodes[node.parentId]) {
      const list = map.get(node.parentId) ?? [];
      list.push(node);
      map.set(node.parentId, list);
    }
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  }
  return map;
}

function computeColumnsAndDepths(
  graph: GoalGraph,
): { columns: Map<NodeId, number>; depths: Map<NodeId, number> } {
  const columns = new Map<NodeId, number>();
  const depths = new Map<NodeId, number>();
  const visitingCol = new Set<NodeId>();
  const visitingDepth = new Set<NodeId>();

  const getDepth = (id: NodeId): number => {
    const cached = depths.get(id);
    if (cached !== undefined) return cached;
    if (visitingDepth.has(id)) return 0;

    const node = graph.nodes[id];
    if (!node || node.parentId === null || !graph.nodes[node.parentId]) {
      depths.set(id, 0);
      return 0;
    }

    visitingDepth.add(id);
    const depth = getDepth(node.parentId) + 1;
    visitingDepth.delete(id);
    depths.set(id, depth);
    return depth;
  };

  const getColumn = (id: NodeId): number => {
    const cached = columns.get(id);
    if (cached !== undefined) return cached;
    if (visitingCol.has(id)) return 0;

    const node = graph.nodes[id];
    if (!node) return 0;

    visitingCol.add(id);
    let col = 0;

    if (node.parentId !== null && graph.nodes[node.parentId]) {
      col = Math.max(col, getColumn(node.parentId) + 1);
    }

    for (const prereqId of node.prerequisiteIds) {
      if (graph.nodes[prereqId]) {
        col = Math.max(col, getColumn(prereqId) + 1);
      }
    }

    visitingCol.delete(id);
    columns.set(id, col);
    return col;
  };

  for (const id of Object.keys(graph.nodes).sort()) {
    getDepth(id);
    getColumn(id);
  }

  return { columns, depths };
}

function createHierarchyEdge(
  parent: PositionedNode,
  child: PositionedNode,
): PositionedEdge {
  const from: Point = {
    x: parent.x + parent.width,
    y: parent.centerY,
  };
  const to: Point = {
    x: child.x,
    y: child.centerY,
  };
  const dx = Math.max(24, to.x - from.x);
  const columnSpan = Math.max(1, child.column - parent.column);

  // For multi-column span edges (e.g. a convergence node pushed right by prerequisites),
  // ease smoothly out of the parent before dropping into the target column.
  const c1x = columnSpan > 1 ? from.x + dx * 0.28 : from.x + dx * 0.52;
  const c2x = columnSpan > 1 ? to.x - dx * 0.35 : to.x - dx * 0.52;

  return {
    id: `hierarchy:${parent.id}->${child.id}`,
    kind: 'hierarchy',
    fromId: parent.id,
    toId: child.id,
    from,
    control1: { x: c1x, y: from.y },
    control2: { x: c2x, y: to.y },
    to,
    satisfied: parent.node.status === 'completed',
  };
}

function createPrerequisiteEdge(
  prereq: PositionedNode,
  target: PositionedNode,
): PositionedEdge {
  const verticalDelta = target.centerY - prereq.centerY;
  const sameRow = Math.abs(verticalDelta) < 12;

  // Route prerequisite ports away from centered hierarchy ports to minimize line crossings.
  const fromY =
    sameRow
      ? prereq.y + 16
      : verticalDelta > 0
        ? prereq.y + prereq.height - 14
        : prereq.y + 14;

  const toY =
    sameRow
      ? target.y + 16
      : verticalDelta > 0
        ? target.y + 14
        : target.y + target.height - 14;

  const from: Point = {
    x: prereq.x + prereq.width,
    y: fromY,
  };
  const to: Point = {
    x: target.x,
    y: toY,
  };

  const dx = Math.max(36, Math.abs(to.x - from.x));
  const arcBow = sameRow ? -26 : 0;

  return {
    id: `prereq:${prereq.id}->${target.id}`,
    kind: 'prerequisite',
    fromId: prereq.id,
    toId: target.id,
    from,
    control1: { x: from.x + dx * 0.42, y: from.y + arcBow },
    control2: { x: to.x - dx * 0.42, y: to.y + arcBow },
    to,
    satisfied: prereq.node.status === 'completed',
  };
}

function computeBounds(nodes: readonly PositionedNode[]): LayoutBounds {
  if (nodes.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const node of nodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + node.width);
    maxY = Math.max(maxY, node.y + node.height);
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Computes a deterministic horizontal left-to-right tree layout for `graph`.
 * Pure function with no UI/platform dependencies.
 */
export function layoutHorizontalTree(
  graph: GoalGraph,
  partialConfig: Partial<LayoutConfig> = {},
): TreeLayoutResult {
  const config: LayoutConfig = {
    ...DEFAULT_LAYOUT_CONFIG,
    ...partialConfig,
  };

  const orderedRoots = [...graph.mainGoalIds]
    .map((id) => graph.nodes[id])
    .filter((node): node is GoalNode => Boolean(node))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

  if (orderedRoots.length === 0 || Object.keys(graph.nodes).length === 0) {
    return {
      nodes: [],
      nodeMap: {},
      edges: [],
      bounds: { x: 0, y: 0, width: 0, height: 0 },
      config,
    };
  }

  const childrenMap = buildSortedChildrenMap(graph.nodes);
  const { columns, depths } = computeColumnsAndDepths(graph);

  const subtreeHeightMemo = new Map<NodeId, number>();
  const visitingHeight = new Set<NodeId>();

  const getSiblingGap = (
    parent: GoalNode,
    prevChild: GoalNode,
    nextChild: GoalNode,
  ): number => {
    const prevIsBranch = (childrenMap.get(prevChild.id)?.length ?? 0) > 0;
    const nextIsBranch = (childrenMap.get(nextChild.id)?.length ?? 0) > 0;
    if (parent.kind === 'main_goal' || prevIsBranch || nextIsBranch) {
      return config.branchGap;
    }
    return config.rowGap;
  };

  const getSubtreeHeight = (nodeId: NodeId): number => {
    const cached = subtreeHeightMemo.get(nodeId);
    if (cached !== undefined) return cached;
    if (visitingHeight.has(nodeId)) return config.nodeHeight;

    const node = graph.nodes[nodeId];
    if (!node) return config.nodeHeight;

    visitingHeight.add(nodeId);
    const children = childrenMap.get(nodeId) ?? [];
    if (children.length === 0) {
      visitingHeight.delete(nodeId);
      subtreeHeightMemo.set(nodeId, config.nodeHeight);
      return config.nodeHeight;
    }

    let total = 0;
    for (let i = 0; i < children.length; i++) {
      total += getSubtreeHeight(children[i].id);
      if (i > 0) {
        total += getSiblingGap(node, children[i - 1], children[i]);
      }
    }

    const height = Math.max(config.nodeHeight, total);
    visitingHeight.delete(nodeId);
    subtreeHeightMemo.set(nodeId, height);
    return height;
  };

  const nodeMap: Record<NodeId, PositionedNode> = {};
  const placed = new Set<NodeId>();

  const placeSubtree = (node: GoalNode, topY: number): PositionedNode => {
    if (placed.has(node.id)) {
      return nodeMap[node.id];
    }
    placed.add(node.id);

    const children = childrenMap.get(node.id) ?? [];
    const column = columns.get(node.id) ?? 0;
    const depth = depths.get(node.id) ?? 0;
    const x = config.paddingX + column * (config.nodeWidth + config.columnGap);

    let y = topY;
    if (children.length > 0) {
      let childY = topY;
      const placedChildren: PositionedNode[] = [];

      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        const childHeight = getSubtreeHeight(child.id);
        placedChildren.push(placeSubtree(child, childY));
        if (i + 1 < children.length) {
          childY += childHeight + getSiblingGap(node, child, children[i + 1]);
        }
      }

      const first = placedChildren[0];
      const last = placedChildren[placedChildren.length - 1];
      const childrenCenterY = (first.centerY + last.centerY) / 2;
      y = childrenCenterY - config.nodeHeight / 2;
    }

    const positioned: PositionedNode = {
      id: node.id,
      node,
      column,
      depth,
      x,
      y,
      width: config.nodeWidth,
      height: config.nodeHeight,
      centerX: x + config.nodeWidth / 2,
      centerY: y + config.nodeHeight / 2,
    };

    nodeMap[node.id] = positioned;
    return positioned;
  };

  let currentRootY = config.paddingY;
  for (let i = 0; i < orderedRoots.length; i++) {
    const root = orderedRoots[i];
    const rootHeight = getSubtreeHeight(root.id);
    placeSubtree(root, currentRootY);
    currentRootY += rootHeight + config.mainGoalGap;
  }

  const positionedNodes = Object.values(nodeMap).sort(
    (a, b) => a.column - b.column || a.y - b.y || a.id.localeCompare(b.id),
  );

  const hierarchyEdges: PositionedEdge[] = [];
  const prerequisiteEdges: PositionedEdge[] = [];

  for (const target of positionedNodes) {
    const parentId = target.node.parentId;
    if (parentId !== null && nodeMap[parentId]) {
      hierarchyEdges.push(createHierarchyEdge(nodeMap[parentId], target));
    }

    for (const prereqId of target.node.prerequisiteIds) {
      if (prereqId !== parentId && nodeMap[prereqId]) {
        prerequisiteEdges.push(
          createPrerequisiteEdge(nodeMap[prereqId], target),
        );
      }
    }
  }

  hierarchyEdges.sort((a, b) => a.id.localeCompare(b.id));
  prerequisiteEdges.sort((a, b) => a.id.localeCompare(b.id));

  return {
    nodes: positionedNodes,
    nodeMap,
    edges: [...hierarchyEdges, ...prerequisiteEdges],
    bounds: computeBounds(positionedNodes),
    config,
  };
}
