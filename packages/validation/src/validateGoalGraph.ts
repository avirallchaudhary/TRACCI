import type {
  EngineAction,
  GoalGraph,
  GoalId,
  GoalNode,
  GoalNodeStatus,
  NodeId,
  ValidationIssue,
  ValidationResult,
} from '@tracci/shared-types';
import { detectDependencyCycles, detectParentCycles } from './cycles.ts';

const ACTIVE_MAIN_GOAL_STATUSES: ReadonlySet<GoalNodeStatus> = new Set([
  'in_progress',
  'submitted',
  'approved',
  'rejected',
]);

function isBlank(value: string | undefined): boolean {
  return typeof value !== 'string' || value.trim().length === 0;
}

function buildChildrenIndex(
  nodes: Readonly<Record<NodeId, GoalNode>>,
): Map<NodeId, GoalNode[]> {
  const childrenMap = new Map<NodeId, GoalNode[]>();
  for (const node of Object.values(nodes)) {
    if (node.parentId !== null) {
      const siblings = childrenMap.get(node.parentId) ?? [];
      siblings.push(node);
      childrenMap.set(node.parentId, siblings);
    }
  }
  return childrenMap;
}

/**
 * Validates structural, dependency, empty-goal, sequential main-goal,
 * and execution-state invariants across a GoalGraph.
 */
export function validateGoalGraph(graph: GoalGraph): ValidationResult {
  const issues: ValidationIssue[] = [];
  const { nodes, mainGoalIds } = graph;
  const childrenMap = buildChildrenIndex(nodes);

  if (mainGoalIds.length === 0) {
    issues.push({
      code: 'EMPTY_WORKSPACE',
      severity: 'error',
      message: 'Goal graph must contain at least one main goal.',
    });
  }

  const seenMainIds = new Set<NodeId>();
  const seenOrders = new Map<number, NodeId>();
  const seenGoalIds = new Map<GoalId, NodeId>();
  const mainGoalOrderByGoalId = new Map<GoalId, number>();

  for (let i = 0; i < mainGoalIds.length; i++) {
    const mainNodeId = mainGoalIds[i];
    if (seenMainIds.has(mainNodeId)) {
      issues.push({
        code: 'DUPLICATE_MAIN_GOAL_ID',
        severity: 'error',
        message: `Duplicate main goal reference "${mainNodeId}" in mainGoalIds.`,
        nodeId: mainNodeId,
      });
      continue;
    }
    seenMainIds.add(mainNodeId);

    const rootNode = nodes[mainNodeId];
    if (!rootNode) {
      issues.push({
        code: 'MISSING_MAIN_GOAL_REF',
        severity: 'error',
        message: `Main goal root "${mainNodeId}" does not exist in nodes.`,
        nodeId: mainNodeId,
      });
      continue;
    }

    if (rootNode.kind !== 'main_goal' || rootNode.parentId !== null) {
      issues.push({
        code: 'NON_MAIN_GOAL_ROOT',
        severity: 'error',
        message: `Node "${mainNodeId}" in mainGoalIds must have kind "main_goal" and parentId null.`,
        nodeId: mainNodeId,
        goalId: rootNode.goalId,
      });
    }

    if (seenOrders.has(rootNode.order)) {
      issues.push({
        code: 'DUPLICATE_MAIN_GOAL_ORDER',
        severity: 'error',
        message: `Main goal "${mainNodeId}" shares order ${rootNode.order} with "${seenOrders.get(rootNode.order)}".`,
        nodeId: mainNodeId,
        goalId: rootNode.goalId,
      });
    } else {
      seenOrders.set(rootNode.order, mainNodeId);
    }

    if (seenGoalIds.has(rootNode.goalId)) {
      issues.push({
        code: 'DUPLICATE_GOAL_TREE_ID',
        severity: 'error',
        message: `GoalId "${rootNode.goalId}" is assigned to multiple main goals.`,
        nodeId: mainNodeId,
        goalId: rootNode.goalId,
      });
    } else {
      seenGoalIds.set(rootNode.goalId, mainNodeId);
      mainGoalOrderByGoalId.set(rootNode.goalId, i);
    }
  }

  for (const [key, node] of Object.entries(nodes)) {
    if (isBlank(node.id) || node.id !== key) {
      issues.push({
        code: 'INVALID_ID',
        severity: 'error',
        message: `Node key "${key}" has invalid or mismatched id "${node.id}".`,
        nodeId: key,
      });
    }

    if (isBlank(node.goalId)) {
      issues.push({
        code: 'INVALID_ID',
        severity: 'error',
        message: `Node "${node.id}" must have a non-empty goalId.`,
        nodeId: node.id,
      });
    }

    if (isBlank(node.title)) {
      issues.push({
        code: 'EMPTY_TITLE',
        severity: 'error',
        message: `Node "${node.id}" must have a non-empty title.`,
        nodeId: node.id,
        goalId: node.goalId,
      });
    }

    if (node.parentId === null) {
      if (node.kind === 'task') {
        issues.push({
          code: 'TASK_CANNOT_BE_ROOT',
          severity: 'error',
          message: `Task node "${node.id}" cannot be a root node without a parent.`,
          nodeId: node.id,
          goalId: node.goalId,
        });
      } else if (node.kind !== 'main_goal' || !seenMainIds.has(node.id)) {
        issues.push({
          code: 'NON_MAIN_GOAL_ROOT',
          severity: 'error',
          message: `Root node "${node.id}" must be a registered main_goal in mainGoalIds.`,
          nodeId: node.id,
          goalId: node.goalId,
        });
      }
    } else {
      const parent = nodes[node.parentId];
      if (!parent) {
        issues.push({
          code: 'MISSING_PARENT',
          severity: 'error',
          message: `Node "${node.id}" references missing parent "${node.parentId}".`,
          nodeId: node.id,
          goalId: node.goalId,
        });
      } else if (parent.goalId !== node.goalId) {
        issues.push({
          code: 'GOAL_ID_MISMATCH',
          severity: 'error',
          message: `Node "${node.id}" goalId "${node.goalId}" does not match parent "${parent.id}" goalId "${parent.goalId}".`,
          nodeId: node.id,
          goalId: node.goalId,
        });
      }
    }

    const children = childrenMap.get(node.id) ?? [];
    if (node.kind === 'task' && children.length > 0) {
      issues.push({
        code: 'LEAF_NODE_CANNOT_HAVE_CHILDREN',
        severity: 'error',
        message: `Task node "${node.id}" cannot have child nodes.`,
        nodeId: node.id,
        goalId: node.goalId,
      });
    }

    if (node.kind === 'main_goal' || node.kind === 'milestone') {
      if (children.length === 0) {
        issues.push({
          code: 'EMPTY_PARENT_GOAL',
          severity: 'error',
          message: `Parent ${node.kind} "${node.id}" has no child nodes.`,
          nodeId: node.id,
          goalId: node.goalId,
        });
        if (node.status === 'completed') {
          issues.push({
            code: 'EMPTY_GOAL_COMPLETED',
            severity: 'error',
            message: `Empty parent ${node.kind} "${node.id}" cannot be completed.`,
            nodeId: node.id,
            goalId: node.goalId,
          });
        }
      } else {
        const requiredChildren = children.filter((child) => child.isRequired);
        if (requiredChildren.length === 0) {
          issues.push({
            code: 'NO_REQUIRED_CHILDREN',
            severity: 'error',
            message: `Parent ${node.kind} "${node.id}" must have at least one required child.`,
            nodeId: node.id,
            goalId: node.goalId,
          });
          if (node.status === 'completed') {
            issues.push({
              code: 'EMPTY_GOAL_COMPLETED',
              severity: 'error',
              message: `Parent ${node.kind} "${node.id}" with zero required children cannot be completed.`,
              nodeId: node.id,
              goalId: node.goalId,
            });
          }
        } else if (
          node.status === 'completed' &&
          requiredChildren.some((child) => child.status !== 'completed')
        ) {
          issues.push({
            code: 'INCOMPLETE_REQUIRED_CHILDREN',
            severity: 'error',
            message: `Parent "${node.id}" cannot be completed while required children are incomplete.`,
            nodeId: node.id,
            goalId: node.goalId,
          });
        }
      }
    }

    const seenPrereqs = new Set<NodeId>();
    for (const prereqId of node.prerequisiteIds) {
      if (prereqId === node.id) {
        issues.push({
          code: 'SELF_PREREQUISITE',
          severity: 'error',
          message: `Node "${node.id}" cannot depend on itself.`,
          nodeId: node.id,
          goalId: node.goalId,
        });
        continue;
      }

      if (seenPrereqs.has(prereqId)) {
        issues.push({
          code: 'DUPLICATE_PREREQUISITE',
          severity: 'error',
          message: `Node "${node.id}" lists duplicate prerequisite "${prereqId}".`,
          nodeId: node.id,
          goalId: node.goalId,
        });
        continue;
      }
      seenPrereqs.add(prereqId);

      const prereq = nodes[prereqId];
      if (!prereq) {
        issues.push({
          code: 'MISSING_PREREQUISITE',
          severity: 'error',
          message: `Node "${node.id}" references missing prerequisite "${prereqId}".`,
          nodeId: node.id,
          goalId: node.goalId,
        });
        continue;
      }

      const nodeGoalIdx = mainGoalOrderByGoalId.get(node.goalId);
      const prereqGoalIdx = mainGoalOrderByGoalId.get(prereq.goalId);
      if (
        nodeGoalIdx !== undefined &&
        prereqGoalIdx !== undefined &&
        prereqGoalIdx > nodeGoalIdx
      ) {
        issues.push({
          code: 'CROSS_GOAL_BACKWARD_DEPENDENCY',
          severity: 'error',
          message: `Node "${node.id}" in main goal #${nodeGoalIdx + 1} cannot depend on "${prereqId}" in later main goal #${prereqGoalIdx + 1}.`,
          nodeId: node.id,
          goalId: node.goalId,
        });
      }
    }
  }

  issues.push(...detectParentCycles(nodes));
  issues.push(...detectDependencyCycles(nodes));

  // Sequential main-goal invariant and single active main-goal check.
  const orderedMainGoals = [...mainGoalIds]
    .map((id) => nodes[id])
    .filter((node): node is GoalNode => Boolean(node))
    .sort((a, b) => a.order - b.order);

  const activeMainGoals = orderedMainGoals.filter((goal) =>
    ACTIVE_MAIN_GOAL_STATUSES.has(goal.status),
  );
  if (activeMainGoals.length > 1) {
    issues.push({
      code: 'MULTIPLE_ACTIVE_MAIN_GOALS',
      severity: 'error',
      message: `Only one main goal can be active at a time; found ${activeMainGoals.map((g) => g.id).join(', ')}.`,
      nodeId: activeMainGoals[1].id,
      goalId: activeMainGoals[1].goalId,
    });
  }

  let priorIncompleteFound = false;
  for (const mainGoal of orderedMainGoals) {
    if (priorIncompleteFound && mainGoal.status !== 'locked') {
      issues.push({
        code: 'SEQUENTIAL_MAIN_GOAL_VIOLATION',
        severity: 'error',
        message: `Main goal "${mainGoal.id}" must remain locked until all prior main goals are completed.`,
        nodeId: mainGoal.id,
        goalId: mainGoal.goalId,
      });
    }
    if (mainGoal.status !== 'completed') {
      priorIncompleteFound = true;
    }
  }

  // Locked parent invariant: descendants of locked parents cannot be non-locked.
  for (const node of Object.values(nodes)) {
    if (node.parentId !== null && node.status !== 'locked') {
      const parent = nodes[node.parentId];
      if (parent && parent.status === 'locked') {
        issues.push({
          code: 'LOCKED_NODE_IN_INVALID_STATE',
          severity: 'error',
          message: `Node "${node.id}" cannot have status "${node.status}" while parent "${parent.id}" is locked.`,
          nodeId: node.id,
          goalId: node.goalId,
        });
      }
    }
  }

  return {
    valid: !issues.some((issue) => issue.severity === 'error'),
    issues,
  };
}

/**
 * Validates whether a lifecycle transition action is permitted for `nodeId`.
 */
export function validateNodeTransition(
  graph: GoalGraph,
  nodeId: NodeId,
  action: EngineAction,
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const node = graph.nodes[nodeId];

  if (!node) {
    issues.push({
      code: 'INVALID_ID',
      severity: 'error',
      message: `Node "${nodeId}" does not exist.`,
      nodeId,
    });
    return { valid: false, issues };
  }

  if (node.status === 'locked') {
    issues.push({
      code: 'INVALID_TRANSITION',
      severity: 'error',
      message: `Cannot perform "${action}" on locked node "${nodeId}".`,
      nodeId,
      goalId: node.goalId,
    });
    return { valid: false, issues };
  }

  const isParent = node.kind === 'main_goal' || node.kind === 'milestone';

  switch (action) {
    case 'start': {
      if (isParent) {
        issues.push({
          code: 'INVALID_TRANSITION',
          severity: 'error',
          message: `Parent ${node.kind} "${nodeId}" status is derived from its children and cannot be started directly.`,
          nodeId,
          goalId: node.goalId,
        });
      } else if (node.status !== 'available' && node.status !== 'rejected') {
        issues.push({
          code: 'INVALID_TRANSITION',
          severity: 'error',
          message: `Cannot start node "${nodeId}" from status "${node.status}".`,
          nodeId,
          goalId: node.goalId,
        });
      }
      break;
    }
    case 'submit': {
      if (!node.requiresApproval) {
        issues.push({
          code: 'INVALID_TRANSITION',
          severity: 'error',
          message: `Node "${nodeId}" does not require approval and cannot be submitted.`,
          nodeId,
          goalId: node.goalId,
        });
      } else if (isParent) {
        const children = Object.values(graph.nodes).filter(
          (n) => n.parentId === nodeId && n.isRequired,
        );
        const allComplete =
          children.length > 0 && children.every((c) => c.status === 'completed');
        if (!allComplete || node.status !== 'rejected') {
          issues.push({
            code: 'INVALID_TRANSITION',
            severity: 'error',
            message: `Parent "${nodeId}" can only be manually resubmitted from "rejected" once all required children are completed.`,
            nodeId,
            goalId: node.goalId,
          });
        }
      } else if (node.status !== 'in_progress' && node.status !== 'rejected') {
        issues.push({
          code: 'INVALID_TRANSITION',
          severity: 'error',
          message: `Cannot submit node "${nodeId}" from status "${node.status}".`,
          nodeId,
          goalId: node.goalId,
        });
      }
      break;
    }
    case 'approve': {
      if (!node.requiresApproval || node.status !== 'submitted') {
        issues.push({
          code: 'INVALID_TRANSITION',
          severity: 'error',
          message: `Node "${nodeId}" can only be approved from status "submitted" when requiresApproval is true.`,
          nodeId,
          goalId: node.goalId,
        });
      }
      break;
    }
    case 'reject': {
      if (!node.requiresApproval || node.status !== 'submitted') {
        issues.push({
          code: 'INVALID_TRANSITION',
          severity: 'error',
          message: `Node "${nodeId}" can only be rejected from status "submitted" when requiresApproval is true.`,
          nodeId,
          goalId: node.goalId,
        });
      }
      break;
    }
    case 'complete': {
      if (isParent) {
        if (!node.requiresApproval) {
          issues.push({
            code: 'INVALID_TRANSITION',
            severity: 'error',
            message: `Parent "${nodeId}" without approval requirements completes automatically when required children complete.`,
            nodeId,
            goalId: node.goalId,
          });
        } else if (node.status !== 'approved') {
          issues.push({
            code: 'UNAPPROVED_COMPLETION',
            severity: 'error',
            message: `Approval-gated parent "${nodeId}" must be approved before completing (current status: "${node.status}").`,
            nodeId,
            goalId: node.goalId,
          });
        }
      } else if (node.requiresApproval) {
        if (node.status !== 'approved') {
          issues.push({
            code: 'UNAPPROVED_COMPLETION',
            severity: 'error',
            message: `Node "${nodeId}" requires approval before completing (current status: "${node.status}").`,
            nodeId,
            goalId: node.goalId,
          });
        }
      } else if (node.status !== 'in_progress') {
        issues.push({
          code: 'INVALID_TRANSITION',
          severity: 'error',
          message: `Cannot complete node "${nodeId}" from status "${node.status}"; start execution first.`,
          nodeId,
          goalId: node.goalId,
        });
      }
      break;
    }
    case 'reopen': {
      if (isParent) {
        issues.push({
          code: 'INVALID_TRANSITION',
          severity: 'error',
          message: `Parent "${nodeId}" status is derived from its children.`,
          nodeId,
          goalId: node.goalId,
        });
      } else if (node.status === 'available') {
        issues.push({
          code: 'INVALID_TRANSITION',
          severity: 'error',
          message: `Node "${nodeId}" is already available.`,
          nodeId,
          goalId: node.goalId,
        });
      }
      break;
    }
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}
