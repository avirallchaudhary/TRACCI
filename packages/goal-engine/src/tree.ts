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

function hasOwn(record: object, key: string): boolean {
  return Object.hasOwn(record, key);
}

function getOwnEntry<T>(
  record: Readonly<Record<string, T>>,
  key: string,
): T | undefined {
  return hasOwn(record, key) ? record[key] : undefined;
}

function setOwnEntry<T>(record: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/**
 * Projects a normalized GoalGraph back into a recursive GoalTreeNode starting at `rootNodeId`.
 */
export function toGoalTree(
  graph: GoalGraph,
  rootNodeId: NodeId,
): GoalTreeNode | null {
  const root = getOwnEntry(graph.nodes, rootNodeId);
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
    ...(input.priority !== undefined ? { priority: input.priority } : {}),
    ...(input.deadline !== undefined ? { deadline: input.deadline } : {}),
    order: input.order,
    status: input.status ?? 'available',
    prerequisiteIds:
      input.prerequisiteIds === undefined
        ? []
        : Array.isArray(input.prerequisiteIds)
          ? [...input.prerequisiteIds]
          : (input.prerequisiteIds as unknown as readonly NodeId[]),
    requiresApproval: input.requiresApproval ?? false,
    isRequired: input.isRequired ?? true,
    // Progress is always derived bottom-up and never accepted manually.
    progress: 0,
  };
}

export interface FlattenedTreesResult {
  graph: GoalGraph;
  duplicateIds: NodeId[];
  malformedError?: string;
}

function isPlainRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Flattens recursive GoalTreeInput roots into a normalized GoalGraph.
 */
export function flattenGoalTrees(
  trees: readonly GoalTreeInput[],
): FlattenedTreesResult {
  if (!Array.isArray(trees)) {
    return {
      graph: { mainGoalIds: [], nodes: {} },
      duplicateIds: [],
      malformedError: 'Goal trees input must be an array.',
    };
  }

  const nodes: Record<NodeId, GoalNode> = {};
  const mainGoalIds: NodeId[] = [];
  const duplicateIds: NodeId[] = [];
  const activeAncestors = new WeakSet<object>();
  const visitedObjects = new WeakSet<object>();
  let malformedError: string | undefined;

  const visit = (item: GoalTreeInput): void => {
    if (malformedError) return;
    if (!isPlainRecord(item)) {
      malformedError = 'Each node in goal trees input must be a non-null object.';
      return;
    }

    const itemObject = item as unknown as object;
    if (activeAncestors.has(itemObject)) {
      malformedError = 'Cyclic object reference detected in goal trees input.';
      return;
    }

    const itemKey = typeof item.id === 'string' ? item.id : String(item.id);
    if (visitedObjects.has(itemObject)) {
      duplicateIds.push(itemKey);
      return;
    }

    visitedObjects.add(itemObject);
    activeAncestors.add(itemObject);

    if (hasOwn(nodes, itemKey)) {
      duplicateIds.push(itemKey);
    } else {
      setOwnEntry(nodes, itemKey, normalizeNodeInput(item));
    }

    if (item.children !== undefined && !Array.isArray(item.children)) {
      malformedError = `Children for node "${itemKey}" must be an array when provided.`;
      activeAncestors.delete(itemObject);
      return;
    }
    for (const child of item.children ?? []) {
      visit(child as GoalTreeInput);
      if (malformedError) {
        break;
      }
    }

    activeAncestors.delete(itemObject);
  };

  const sortedTrees = [...trees].sort((a, b) => {
    const orderA = isPlainRecord(a) && typeof a.order === 'number' && Number.isFinite(a.order) ? a.order : 0;
    const orderB = isPlainRecord(b) && typeof b.order === 'number' && Number.isFinite(b.order) ? b.order : 0;
    if (orderA !== orderB) return orderA - orderB;
    const idA = isPlainRecord(a) && typeof a.id === 'string' ? a.id : '';
    const idB = isPlainRecord(b) && typeof b.id === 'string' ? b.id : '';
    return idA.localeCompare(idB);
  });
  for (const tree of sortedTrees) {
    if (malformedError) break;
    if (!isPlainRecord(tree)) {
      malformedError = 'Each root tree in goal trees input must be a non-null object.';
      break;
    }
    mainGoalIds.push(typeof tree.id === 'string' ? tree.id : String(tree.id));
    visit(tree);
  }

  return {
    graph: { mainGoalIds, nodes },
    duplicateIds,
    ...(malformedError ? { malformedError } : {}),
  };
}

/**
 * Converts recursive GoalTreeInput roots into a normalized GoalGraph.
 */
export function fromGoalTrees(trees: readonly GoalTreeInput[]): GoalGraph {
  return flattenGoalTrees(trees).graph;
}
