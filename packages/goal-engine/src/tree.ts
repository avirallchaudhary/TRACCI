import type {
  GoalGraph,
  GoalNode,
  GoalNodeInput,
  GoalTreeInput,
  GoalTreeNode,
  NodeId,
} from '@tracci/shared-types';

/**
 * Returns direct child nodes of `parentId` sorted deterministically by `order`, then `id`.
 */
export function getChildNodes(
  graph: GoalGraph,
  parentId: NodeId,
): readonly GoalNode[] {
  return getChildNodesFromMap(graph.nodes, parentId);
}

export function getChildNodesFromMap(
  nodes: Readonly<Record<NodeId, GoalNode>>,
  parentId: NodeId,
): GoalNode[] {
  return Object.values(nodes)
    .filter((node) => node.parentId === parentId)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/**
 * Projects a normalized GoalGraph back into a recursive GoalTreeNode starting at `rootNodeId`.
 */
export function toGoalTree(
  graph: GoalGraph,
  rootNodeId: NodeId,
): GoalTreeNode | null {
  const root = graph.nodes[rootNodeId];
  if (!root) return null;

  const visited = new Set<NodeId>();
  const build = (node: GoalNode): GoalTreeNode => {
    visited.add(node.id);
    const children = getChildNodesFromMap(graph.nodes, node.id)
      .filter((child) => !visited.has(child.id))
      .map(build);
    return {
      ...node,
      children,
    };
  };

  return build(root);
}

export function normalizeNodeInput(input: GoalNodeInput): GoalNode {
  return {
    id: input.id,
    goalId: input.goalId,
    parentId: input.parentId,
    kind: input.kind,
    title: input.title,
    ...(input.description !== undefined ? { description: input.description } : {}),
    order: input.order,
    status: input.status ?? 'available',
    prerequisiteIds: [...(input.prerequisiteIds ?? [])],
    requiresApproval: input.requiresApproval ?? false,
    isRequired: input.isRequired ?? true,
    // Progress is always derived bottom-up and never accepted manually.
    progress: 0,
  };
}

export interface FlattenedTreesResult {
  graph: GoalGraph;
  duplicateIds: NodeId[];
}

/**
 * Flattens recursive GoalTreeInput roots into a normalized GoalGraph.
 */
export function flattenGoalTrees(
  trees: readonly GoalTreeInput[],
): FlattenedTreesResult {
  const nodes: Record<NodeId, GoalNode> = {};
  const mainGoalIds: NodeId[] = [];
  const duplicateIds: NodeId[] = [];

  const visit = (item: GoalTreeInput): void => {
    if (nodes[item.id]) {
      duplicateIds.push(item.id);
    } else {
      nodes[item.id] = normalizeNodeInput(item);
    }
    for (const child of item.children ?? []) {
      visit(child);
    }
  };

  const sortedTrees = [...trees].sort(
    (a, b) => a.order - b.order || a.id.localeCompare(b.id),
  );
  for (const tree of sortedTrees) {
    mainGoalIds.push(tree.id);
    visit(tree);
  }

  return {
    graph: { mainGoalIds, nodes },
    duplicateIds,
  };
}

/**
 * Converts recursive GoalTreeInput roots into a normalized GoalGraph.
 */
export function fromGoalTrees(trees: readonly GoalTreeInput[]): GoalGraph {
  return flattenGoalTrees(trees).graph;
}
