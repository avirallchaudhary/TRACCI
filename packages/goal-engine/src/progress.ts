import type {
  GoalGraph,
  GoalNode,
  GoalNodeStatus,
  GoalProgress,
  NodeId,
} from '@tracci/shared-types';
import { getChildNodesFromMap } from './tree.ts';

/**
 * Calculates bottom-up progress for a node using only required children.
 * Empty parents and parents with zero required children always return 0.
 */
export function calculateNodeProgress(
  graph: GoalGraph,
  nodeId: NodeId,
): GoalProgress {
  const visited = new Set<NodeId>();

  const compute = (id: NodeId): GoalProgress => {
    const node = Object.hasOwn(graph.nodes, id) ? graph.nodes[id] : undefined;
    if (!node || visited.has(id)) {
      return {
        ratio: 0,
        percentage: 0,
        completedRequiredChildren: 0,
        totalRequiredChildren: 0,
      };
    }
    visited.add(id);

    if (node.kind === 'task') {
      const done = node.status === 'completed' ? 1 : 0;
      return {
        ratio: done,
        percentage: done * 100,
        completedRequiredChildren: done,
        totalRequiredChildren: 1,
      };
    }

    const children = getChildNodesFromMap(graph.nodes, id);
    const requiredChildren = children.filter((child) => child.isRequired);
    if (children.length === 0 || requiredChildren.length === 0) {
      return {
        ratio: 0,
        percentage: 0,
        completedRequiredChildren: 0,
        totalRequiredChildren: 0,
      };
    }

    let ratioSum = 0;
    let completedCount = 0;
    for (const child of requiredChildren) {
      const childProgress = compute(child.id);
      ratioSum += childProgress.ratio;
      if (child.status === 'completed') {
        completedCount += 1;
      }
    }

    const ratio = ratioSum / requiredChildren.length;
    return {
      ratio,
      percentage: Math.round(ratio * 100),
      completedRequiredChildren: completedCount,
      totalRequiredChildren: requiredChildren.length,
    };
  };

  return compute(nodeId);
}

/**
 * Derives a parent node's status from its lock state, children, and approval gate.
 * Empty parents and parents with zero required children never auto-complete.
 */
export function deriveParentStatus(
  parent: GoalNode,
  children: readonly GoalNode[],
  isUnlocked: boolean,
): GoalNodeStatus {
  if (!isUnlocked) {
    return 'locked';
  }

  const requiredChildren = children.filter((child) => child.isRequired);
  if (children.length === 0 || requiredChildren.length === 0) {
    return 'available';
  }

  const allRequiredCompleted = requiredChildren.every(
    (child) => child.status === 'completed',
  );

  if (allRequiredCompleted) {
    if (!parent.requiresApproval) {
      return 'completed';
    }
    if (
      parent.status === 'completed' ||
      parent.status === 'approved' ||
      parent.status === 'submitted' ||
      parent.status === 'rejected'
    ) {
      return parent.status;
    }
    return 'submitted';
  }

  const anyChildProgressed = children.some(
    (child) => child.status !== 'locked' && child.status !== 'available',
  );
  return anyChildProgressed ? 'in_progress' : 'available';
}
