import { calculateNodeProgress } from '@tracci/goal-engine';
import type {
  GoalGraph,
  GoalId,
  GoalNodeStatus,
  GoalPriority,
  GoalProgress,
  NodeId,
} from '@tracci/shared-types';

/** Dashboard summary derived strictly from a single isolated Main Goal `GoalGraph`. */
export interface GoalCardSummary {
  goalId: GoalId;
  rootNodeId: NodeId;
  title: string;
  description?: string;
  status: GoalNodeStatus;
  priority?: GoalPriority;
  deadline?: string;
  progress: GoalProgress;
  milestoneCount: number;
  taskCount: number;
  completedTaskCount: number;
  isSample: boolean;
}

/**
 * Derives dashboard card metrics strictly from `graph` using `@tracci/goal-engine`
 * progress calculations and own-property lookups. Returns `null` if the root is missing.
 */
export function deriveGoalCardSummary(
  goalId: GoalId,
  graph: GoalGraph,
  isSample = false,
): GoalCardSummary | null {
  const rootNodeId = graph.mainGoalIds[0];
  if (!rootNodeId || !Object.hasOwn(graph.nodes, rootNodeId)) {
    return null;
  }

  const root = graph.nodes[rootNodeId];
  let milestoneCount = 0;
  let taskCount = 0;
  let completedTaskCount = 0;

  for (const node of Object.values(graph.nodes)) {
    if (node.kind === 'milestone') {
      milestoneCount += 1;
    } else if (node.kind === 'task') {
      taskCount += 1;
      if (node.status === 'completed') {
        completedTaskCount += 1;
      }
    }
  }

  return {
    goalId,
    rootNodeId,
    title: root.title,
    ...(root.description !== undefined ? { description: root.description } : {}),
    status: root.status,
    ...(root.priority !== undefined ? { priority: root.priority } : {}),
    ...(root.deadline !== undefined ? { deadline: root.deadline } : {}),
    progress: calculateNodeProgress(graph, rootNodeId),
    milestoneCount,
    taskCount,
    completedTaskCount,
    isSample,
  };
}
