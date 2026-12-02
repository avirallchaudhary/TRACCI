import type {
  EngineAction,
  GoalGraph,
  GoalId,
  GoalNode,
  GoalNodeKind,
  GoalNodeStatus,
  GoalPriority,
  NodeId,
  ValidationIssue,
  ValidationResult,
} from '@tracci/shared-types';
import { detectDependencyCycles, detectParentCycles } from './cycles.ts';

const VALID_KINDS = new Set<GoalNodeKind>(['main_goal', 'milestone', 'task']);
const VALID_PRIORITIES = new Set<GoalPriority>(['low', 'medium', 'high', 'critical']);
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const VALID_STATUSES = new Set<GoalNodeStatus>([
  'locked',
  'available',
  'in_progress',
  'submitted',
  'approved',
  'rejected',
  'completed',
]);
const APPROVAL_ONLY_STATUSES = new Set<GoalNodeStatus>([
  'submitted',
  'approved',
  'rejected',
]);

/**
 * Floating-point comparison tolerance for bottom-up required-child progress averages
 * (e.g., 1/3 or 3/7 across nested milestones) without masking corrupt progress values.
 */
export const PROGRESS_EPSILON = 1e-9;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isBlank(value: unknown): boolean {
  return !isNonEmptyString(value);
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) {
    return false;
  }

  const daysInMonth = [
    31,
    isLeapYear(year) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  return day <= daysInMonth[month - 1];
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

interface NodePassContext {
  validNodes: Record<NodeId, GoalNode>;
  structurallyCorruptIds: Set<NodeId>;
  validProgressNodeIds: Set<NodeId>;
  parentsWithInvalidChildren: Set<NodeId>;
  issues: ValidationIssue[];
}

function validateRawNodeEntry(
  key: string,
  rawNode: unknown,
  ctx: NodePassContext,
): void {
  if (!isPlainObject(rawNode)) {
    ctx.structurallyCorruptIds.add(key);
    ctx.issues.push({
      code: 'INVALID_NODE',
      severity: 'error',
      message: `Node entry "${key}" must be a non-null object.`,
      nodeId: key,
    });
    return;
  }

  let structuralOk = true;
  let progressBoundsOk = true;
  const rawGoalId = isNonEmptyString(rawNode.goalId) ? rawNode.goalId : undefined;
  const issueNodeId = isNonEmptyString(rawNode.id) ? rawNode.id : key;

  if (isBlank(rawNode.id) || rawNode.id !== key) {
    structuralOk = false;
    ctx.issues.push({
      code: 'INVALID_ID',
      severity: 'error',
      message: `Node key "${key}" has invalid or mismatched id "${String(rawNode.id)}".`,
      nodeId: key,
    });
  }

  if (isBlank(rawNode.goalId)) {
    structuralOk = false;
    ctx.issues.push({
      code: 'INVALID_ID',
      severity: 'error',
      message: `Node "${issueNodeId}" must have a non-empty goalId.`,
      nodeId: issueNodeId,
    });
  }

  if (isBlank(rawNode.title)) {
    ctx.issues.push({
      code: 'EMPTY_TITLE',
      severity: 'error',
      message: `Node "${issueNodeId}" must have a non-empty title.`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  if (
    rawNode.priority !== undefined &&
    (typeof rawNode.priority !== 'string' ||
      !VALID_PRIORITIES.has(rawNode.priority as GoalPriority))
  ) {
    ctx.issues.push({
      code: 'INVALID_PRIORITY',
      severity: 'error',
      message: `Node "${issueNodeId}" priority must be one of "low", "medium", "high", or "critical".`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  if (rawNode.deadline !== undefined && !isValidIsoDate(rawNode.deadline)) {
    ctx.issues.push({
      code: 'INVALID_DEADLINE',
      severity: 'error',
      message: `Node "${issueNodeId}" deadline must be a valid calendar date formatted as YYYY-MM-DD.`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  if (rawNode.parentId !== null && !isNonEmptyString(rawNode.parentId)) {
    structuralOk = false;
    ctx.issues.push({
      code: 'INVALID_ID',
      severity: 'error',
      message: `Node "${issueNodeId}" must have parentId equal to null or a non-empty string.`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  const hasValidKind =
    typeof rawNode.kind === 'string' && VALID_KINDS.has(rawNode.kind as GoalNodeKind);
  if (!hasValidKind) {
    structuralOk = false;
    ctx.issues.push({
      code: 'INVALID_NODE_KIND',
      severity: 'error',
      message: `Node "${issueNodeId}" has invalid kind "${String(rawNode.kind)}".`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  const hasValidStatus =
    typeof rawNode.status === 'string' &&
    VALID_STATUSES.has(rawNode.status as GoalNodeStatus);
  if (!hasValidStatus) {
    structuralOk = false;
    ctx.issues.push({
      code: 'INVALID_NODE_STATUS',
      severity: 'error',
      message: `Node "${issueNodeId}" has invalid status "${String(rawNode.status)}".`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  if (typeof rawNode.order !== 'number' || !Number.isFinite(rawNode.order)) {
    ctx.issues.push({
      code: 'INVALID_ORDER',
      severity: 'error',
      message: `Node "${issueNodeId}" order must be a finite number.`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  const hasValidRequiresApproval = typeof rawNode.requiresApproval === 'boolean';
  if (!hasValidRequiresApproval) {
    ctx.issues.push({
      code: 'INVALID_NODE_FLAG',
      severity: 'error',
      message: `Node "${issueNodeId}" requiresApproval must be a boolean.`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  if (typeof rawNode.isRequired !== 'boolean') {
    structuralOk = false;
    ctx.issues.push({
      code: 'INVALID_NODE_FLAG',
      severity: 'error',
      message: `Node "${issueNodeId}" isRequired must be a boolean.`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  if (!Array.isArray(rawNode.prerequisiteIds)) {
    structuralOk = false;
    ctx.issues.push({
      code: 'INVALID_PREREQUISITE_LIST',
      severity: 'error',
      message: `Node "${issueNodeId}" prerequisiteIds must be an array.`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  } else if (rawNode.prerequisiteIds.some((prereqId) => isBlank(prereqId))) {
    structuralOk = false;
    ctx.issues.push({
      code: 'INVALID_ID',
      severity: 'error',
      message: `Node "${issueNodeId}" prerequisiteIds must contain only non-empty strings.`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  if (
    typeof rawNode.progress !== 'number' ||
    !Number.isFinite(rawNode.progress) ||
    rawNode.progress < 0 ||
    rawNode.progress > 1
  ) {
    progressBoundsOk = false;
    ctx.issues.push({
      code: 'INVALID_PROGRESS',
      severity: 'error',
      message: `Node "${issueNodeId}" progress must be a finite number within [0, 1].`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  if (
    hasValidRequiresApproval &&
    hasValidStatus &&
    rawNode.requiresApproval === false &&
    APPROVAL_ONLY_STATUSES.has(rawNode.status as GoalNodeStatus)
  ) {
    ctx.issues.push({
      code: 'INVALID_APPROVAL_STATE',
      severity: 'error',
      message: `Node "${issueNodeId}" cannot have status "${rawNode.status}" when requiresApproval is false.`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  const hasReasonField = rawNode.rejectionReason !== undefined;
  const reasonValid = isNonEmptyString(rawNode.rejectionReason);
  if (hasReasonField && !reasonValid) {
    ctx.issues.push({
      code: 'INVALID_REJECTION_METADATA',
      severity: 'error',
      message: `Node "${issueNodeId}" rejectionReason must be a non-empty string when present.`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  const hasHistoryField = rawNode.rejectionHistory !== undefined;
  const historyValid =
    Array.isArray(rawNode.rejectionHistory) &&
    rawNode.rejectionHistory.every((entry) => isNonEmptyString(entry));
  if (hasHistoryField && !historyValid) {
    ctx.issues.push({
      code: 'INVALID_REJECTION_METADATA',
      severity: 'error',
      message: `Node "${issueNodeId}" rejectionHistory must be an array of non-empty strings when present.`,
      nodeId: issueNodeId,
      ...(rawGoalId ? { goalId: rawGoalId } : {}),
    });
  }

  if (hasValidStatus && rawNode.status === 'rejected') {
    if (!hasReasonField || !reasonValid) {
      ctx.issues.push({
        code: 'REJECTION_REASON_REQUIRED',
        severity: 'error',
        message: `Rejected node "${issueNodeId}" must have a non-empty rejectionReason.`,
        nodeId: issueNodeId,
        ...(rawGoalId ? { goalId: rawGoalId } : {}),
      });
    } else if (
      !hasHistoryField ||
      !historyValid ||
      (rawNode.rejectionHistory as unknown[]).length === 0
    ) {
      ctx.issues.push({
        code: 'INVALID_REJECTION_METADATA',
        severity: 'error',
        message: `Rejected node "${issueNodeId}" must have a non-empty rejectionHistory.`,
        nodeId: issueNodeId,
        ...(rawGoalId ? { goalId: rawGoalId } : {}),
      });
    } else {
      const history = rawNode.rejectionHistory as string[];
      const latestEntry = history[history.length - 1].trim();
      const currentReason = (rawNode.rejectionReason as string).trim();
      if (latestEntry !== currentReason) {
        ctx.issues.push({
          code: 'INVALID_REJECTION_METADATA',
          severity: 'error',
          message: `Rejected node "${issueNodeId}" latest rejectionHistory entry must match rejectionReason.`,
          nodeId: issueNodeId,
          ...(rawGoalId ? { goalId: rawGoalId } : {}),
        });
      }
    }
  }

  if (structuralOk) {
    setOwnEntry(ctx.validNodes, key, rawNode as unknown as GoalNode);
    if (progressBoundsOk) {
      ctx.validProgressNodeIds.add(key);
    }
  } else {
    ctx.structurallyCorruptIds.add(key);
    if (isNonEmptyString(rawNode.parentId)) {
      ctx.parentsWithInvalidChildren.add(rawNode.parentId);
    }
  }
}

function validateMainGoalIds(
  mainGoalIds: readonly unknown[],
  rawNodes: Record<string, unknown>,
  ctx: NodePassContext,
): Set<NodeId> {
  if (mainGoalIds.length === 0) {
    ctx.issues.push({
      code: 'EMPTY_WORKSPACE',
      severity: 'error',
      message: 'Goal graph must contain at least one main goal.',
    });
  }

  const seenMainIds = new Set<NodeId>();
  const seenOrders = new Map<number, NodeId>();
  const seenGoalIds = new Map<GoalId, NodeId>();

  for (let i = 0; i < mainGoalIds.length; i++) {
    const mainNodeId = mainGoalIds[i];
    if (!isNonEmptyString(mainNodeId)) {
      ctx.issues.push({
        code: 'INVALID_ID',
        severity: 'error',
        message: `mainGoalIds[${i}] must be a non-empty string.`,
      });
      continue;
    }

    if (seenMainIds.has(mainNodeId)) {
      ctx.issues.push({
        code: 'DUPLICATE_MAIN_GOAL_ID',
        severity: 'error',
        message: `Duplicate main goal reference "${mainNodeId}" in mainGoalIds.`,
        nodeId: mainNodeId,
      });
      continue;
    }
    seenMainIds.add(mainNodeId);

    const rawRoot = getOwnEntry(rawNodes, mainNodeId);
    if (rawRoot === undefined) {
      ctx.issues.push({
        code: 'MISSING_MAIN_GOAL_REF',
        severity: 'error',
        message: `Main goal root "${mainNodeId}" does not exist in nodes.`,
        nodeId: mainNodeId,
      });
      continue;
    }

    if (ctx.structurallyCorruptIds.has(mainNodeId)) {
      continue;
    }

    const rootNode = getOwnEntry(ctx.validNodes, mainNodeId);
    if (!rootNode) {
      continue;
    }
    if (rootNode.kind !== 'main_goal' || rootNode.parentId !== null) {
      ctx.issues.push({
        code: 'NON_MAIN_GOAL_ROOT',
        severity: 'error',
        message: `Node "${mainNodeId}" in mainGoalIds must have kind "main_goal" and parentId null.`,
        nodeId: mainNodeId,
        goalId: rootNode.goalId,
      });
    }

    if (typeof rootNode.order === 'number' && Number.isFinite(rootNode.order)) {
      if (seenOrders.has(rootNode.order)) {
        ctx.issues.push({
          code: 'DUPLICATE_MAIN_GOAL_ORDER',
          severity: 'error',
          message: `Main goal "${mainNodeId}" shares order ${rootNode.order} with "${seenOrders.get(rootNode.order)}".`,
          nodeId: mainNodeId,
          goalId: rootNode.goalId,
        });
      } else {
        seenOrders.set(rootNode.order, mainNodeId);
      }
    }

    if (seenGoalIds.has(rootNode.goalId)) {
      ctx.issues.push({
        code: 'DUPLICATE_GOAL_TREE_ID',
        severity: 'error',
        message: `GoalId "${rootNode.goalId}" is assigned to multiple main goals.`,
        nodeId: mainNodeId,
        goalId: rootNode.goalId,
      });
    } else {
      seenGoalIds.set(rootNode.goalId, mainNodeId);
    }
  }

  return seenMainIds;
}

function validateHierarchyAndPrerequisites(
  ctx: NodePassContext,
  rawNodes: Record<string, unknown>,
  childrenMap: Map<NodeId, GoalNode[]>,
  seenMainIds: Set<NodeId>,
): void {
  for (const node of Object.values(ctx.validNodes)) {
    if (node.parentId === null) {
      if (node.kind === 'task') {
        ctx.issues.push({
          code: 'TASK_CANNOT_BE_ROOT',
          severity: 'error',
          message: `Task node "${node.id}" cannot be a root node without a parent.`,
          nodeId: node.id,
          goalId: node.goalId,
        });
      } else if (node.kind !== 'main_goal' || !seenMainIds.has(node.id)) {
        ctx.issues.push({
          code: 'NON_MAIN_GOAL_ROOT',
          severity: 'error',
          message: `Root node "${node.id}" must be a registered main_goal in mainGoalIds.`,
          nodeId: node.id,
          goalId: node.goalId,
        });
      }
    } else {
      if (node.kind === 'main_goal') {
        ctx.issues.push({
          code: 'INVALID_HIERARCHY',
          severity: 'error',
          message: `Main goal node "${node.id}" cannot be nested under parent "${node.parentId}".`,
          nodeId: node.id,
          goalId: node.goalId,
        });
      }

      if (!hasOwn(rawNodes, node.parentId)) {
        ctx.issues.push({
          code: 'MISSING_PARENT',
          severity: 'error',
          message: `Node "${node.id}" references missing parent "${node.parentId}".`,
          nodeId: node.id,
          goalId: node.goalId,
        });
      } else {
        const parent = getOwnEntry(ctx.validNodes, node.parentId);
        if (parent && parent.goalId !== node.goalId) {
          ctx.issues.push({
            code: 'GOAL_ID_MISMATCH',
            severity: 'error',
            message: `Node "${node.id}" goalId "${node.goalId}" does not match parent "${parent.id}" goalId "${parent.goalId}".`,
            nodeId: node.id,
            goalId: node.goalId,
          });
        }
      }
    }

    const children = childrenMap.get(node.id) ?? [];
    if (node.kind === 'task' && (children.length > 0 || ctx.parentsWithInvalidChildren.has(node.id))) {
      ctx.issues.push({
        code: 'LEAF_NODE_CANNOT_HAVE_CHILDREN',
        severity: 'error',
        message: `Task node "${node.id}" cannot have child nodes.`,
        nodeId: node.id,
        goalId: node.goalId,
      });
    }

    if (
      (node.kind === 'main_goal' || node.kind === 'milestone') &&
      !ctx.parentsWithInvalidChildren.has(node.id)
    ) {
      if (children.length === 0) {
        ctx.issues.push({
          code: 'EMPTY_PARENT_GOAL',
          severity: 'error',
          message: `Parent ${node.kind} "${node.id}" has no child nodes.`,
          nodeId: node.id,
          goalId: node.goalId,
        });
        if (node.status === 'completed') {
          ctx.issues.push({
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
          ctx.issues.push({
            code: 'NO_REQUIRED_CHILDREN',
            severity: 'error',
            message: `Parent ${node.kind} "${node.id}" must have at least one required child.`,
            nodeId: node.id,
            goalId: node.goalId,
          });
          if (node.status === 'completed') {
            ctx.issues.push({
              code: 'EMPTY_GOAL_COMPLETED',
              severity: 'error',
              message: `Parent ${node.kind} "${node.id}" with zero required children cannot be completed.`,
              nodeId: node.id,
              goalId: node.goalId,
            });
          }
        } else if (
          (node.status === 'completed' ||
            node.status === 'submitted' ||
            node.status === 'approved') &&
          requiredChildren.some((child) => child.status !== 'completed')
        ) {
          ctx.issues.push({
            code: 'INCOMPLETE_REQUIRED_CHILDREN',
            severity: 'error',
            message: `Parent "${node.id}" cannot have status "${node.status}" while required children are incomplete.`,
            nodeId: node.id,
            goalId: node.goalId,
          });
        }
      }
    }

    const seenPrereqs = new Set<NodeId>();
    for (const prereqId of node.prerequisiteIds) {
      if (prereqId === node.id) {
        ctx.issues.push({
          code: 'SELF_PREREQUISITE',
          severity: 'error',
          message: `Node "${node.id}" cannot depend on itself.`,
          nodeId: node.id,
          goalId: node.goalId,
        });
        continue;
      }

      if (seenPrereqs.has(prereqId)) {
        ctx.issues.push({
          code: 'DUPLICATE_PREREQUISITE',
          severity: 'error',
          message: `Node "${node.id}" lists duplicate prerequisite "${prereqId}".`,
          nodeId: node.id,
          goalId: node.goalId,
        });
        continue;
      }
      seenPrereqs.add(prereqId);

      if (!hasOwn(rawNodes, prereqId)) {
        ctx.issues.push({
          code: 'MISSING_PREREQUISITE',
          severity: 'error',
          message: `Node "${node.id}" references missing prerequisite "${prereqId}".`,
          nodeId: node.id,
          goalId: node.goalId,
        });
        continue;
      }

      const prereq = getOwnEntry(ctx.validNodes, prereqId);
      if (prereq && prereq.goalId !== node.goalId) {
        ctx.issues.push({
          code: 'CROSS_GOAL_DEPENDENCY',
          severity: 'error',
          message: `Node "${node.id}" in goal "${node.goalId}" cannot depend on "${prereqId}" in goal "${prereq.goalId}".`,
          nodeId: node.id,
          goalId: node.goalId,
        });
      }
    }
  }
}

function validateLockInvariants(ctx: NodePassContext): void {
  for (const node of Object.values(ctx.validNodes)) {
    if (node.status === 'locked') {
      continue;
    }

    if (node.parentId !== null) {
      const parent = getOwnEntry(ctx.validNodes, node.parentId);
      if (parent && parent.status === 'locked') {
        ctx.issues.push({
          code: 'LOCKED_NODE_IN_INVALID_STATE',
          severity: 'error',
          message: `Node "${node.id}" cannot have status "${node.status}" while parent "${parent.id}" is locked.`,
          nodeId: node.id,
          goalId: node.goalId,
        });
      }
    }

    const incompletePrereqId = node.prerequisiteIds.find((prereqId) => {
      const prereq = getOwnEntry(ctx.validNodes, prereqId);
      return prereq !== undefined && prereq.status !== 'completed';
    });
    if (incompletePrereqId !== undefined) {
      ctx.issues.push({
        code: 'LOCKED_NODE_IN_INVALID_STATE',
        severity: 'error',
        message: `Node "${node.id}" cannot have status "${node.status}" while prerequisite "${incompletePrereqId}" is incomplete.`,
        nodeId: node.id,
        goalId: node.goalId,
      });
    }
  }
}

function validateProgressIntegrity(
  ctx: NodePassContext,
  childrenMap: Map<NodeId, GoalNode[]>,
): void {
  const memo = new Map<NodeId, number | null>();
  const visiting = new Set<NodeId>();

  const computeExpectedProgress = (nodeId: NodeId): number | null => {
    if (memo.has(nodeId)) {
      return memo.get(nodeId) ?? null;
    }
    if (visiting.has(nodeId)) {
      return null;
    }

    const node = getOwnEntry(ctx.validNodes, nodeId);
    if (!node) {
      return null;
    }

    if (node.kind === 'task') {
      const expected = node.status === 'completed' ? 1 : 0;
      memo.set(nodeId, expected);
      return expected;
    }

    if (ctx.parentsWithInvalidChildren.has(nodeId)) {
      memo.set(nodeId, null);
      return null;
    }

    const children = childrenMap.get(nodeId) ?? [];
    const requiredChildren = children.filter((child) => child.isRequired);
    if (children.length === 0 || requiredChildren.length === 0) {
      memo.set(nodeId, 0);
      return 0;
    }

    visiting.add(nodeId);
    let ratioSum = 0;
    for (const child of requiredChildren) {
      const childExpected = computeExpectedProgress(child.id);
      if (childExpected === null) {
        visiting.delete(nodeId);
        memo.set(nodeId, null);
        return null;
      }
      ratioSum += childExpected;
    }
    visiting.delete(nodeId);

    const expected = ratioSum / requiredChildren.length;
    memo.set(nodeId, expected);
    return expected;
  };

  for (const node of Object.values(ctx.validNodes)) {
    if (!ctx.validProgressNodeIds.has(node.id)) {
      continue;
    }

    const expected = computeExpectedProgress(node.id);
    if (expected === null) {
      continue;
    }

    if (Math.abs(node.progress - expected) > PROGRESS_EPSILON) {
      ctx.issues.push({
        code: 'INVALID_PROGRESS',
        severity: 'error',
        message: `Node "${node.id}" progress ${node.progress} does not match expected derived progress ${expected}.`,
        nodeId: node.id,
        goalId: node.goalId,
      });
    }
  }
}

interface PreparedGraphValidation {
  ctx: NodePassContext;
  rawMainGoalIds: readonly unknown[];
  rawNodes: Record<string, unknown>;
  seenMainIds: Set<NodeId>;
}

function validateGraphStructureInternal(
  graph: GoalGraph,
): PreparedGraphValidation | null {
  const issues: ValidationIssue[] = [];

  if (!isPlainObject(graph)) {
    return null;
  }

  const rawMainGoalIds = (graph as { mainGoalIds?: unknown }).mainGoalIds;
  const rawNodes = (graph as { nodes?: unknown }).nodes;
  if (!Array.isArray(rawMainGoalIds) || !isPlainObject(rawNodes)) {
    return null;
  }

  const ctx: NodePassContext = {
    validNodes: {},
    structurallyCorruptIds: new Set<NodeId>(),
    validProgressNodeIds: new Set<NodeId>(),
    parentsWithInvalidChildren: new Set<NodeId>(),
    issues,
  };

  for (const [key, rawNode] of Object.entries(rawNodes)) {
    validateRawNodeEntry(key, rawNode, ctx);
  }

  const seenMainIds = validateMainGoalIds(rawMainGoalIds, rawNodes, ctx);

  return {
    ctx,
    rawMainGoalIds,
    rawNodes,
    seenMainIds,
  };
}

function collectContainerIssues(graph: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!isPlainObject(graph)) {
    issues.push({
      code: 'INVALID_GRAPH',
      severity: 'error',
      message: 'Goal graph must be a non-null object.',
    });
    return issues;
  }

  const rawMainGoalIds = (graph as { mainGoalIds?: unknown }).mainGoalIds;
  const rawNodes = (graph as { nodes?: unknown }).nodes;

  if (!Array.isArray(rawMainGoalIds)) {
    issues.push({
      code: 'INVALID_GRAPH',
      severity: 'error',
      message: 'Goal graph "mainGoalIds" must be an array.',
    });
  }
  if (!isPlainObject(rawNodes)) {
    issues.push({
      code: 'INVALID_GRAPH',
      severity: 'error',
      message: 'Goal graph "nodes" must be a non-null record object.',
    });
  }

  return issues;
}

/**
 * Validates container shape, runtime node fields, approval-state compatibility,
 * rejection metadata format, and mainGoalIds references before derived-state recomputation.
 */
export function validateGoalGraphStructure(graph: GoalGraph): ValidationResult {
  const containerIssues = collectContainerIssues(graph);
  if (containerIssues.length > 0) {
    return { valid: false, issues: containerIssues };
  }

  const prepared = validateGraphStructureInternal(graph)!;
  return {
    valid: !prepared.ctx.issues.some((issue) => issue.severity === 'error'),
    issues: prepared.ctx.issues,
  };
}

/**
 * Validates runtime structure, hierarchy, status/approval consistency, progress integrity,
 * rejection metadata, dependency invariants, and cycle/deadlock safety across a GoalGraph.
 */
export function validateGoalGraph(graph: GoalGraph): ValidationResult {
  const containerIssues = collectContainerIssues(graph);
  if (containerIssues.length > 0) {
    return { valid: false, issues: containerIssues };
  }

  const prepared = validateGraphStructureInternal(graph)!;
  const { ctx, rawNodes, seenMainIds } = prepared;
  const childrenMap = buildChildrenIndex(ctx.validNodes);

  validateHierarchyAndPrerequisites(ctx, rawNodes, childrenMap, seenMainIds);

  ctx.issues.push(...detectParentCycles(ctx.validNodes));
  ctx.issues.push(...detectDependencyCycles(ctx.validNodes));

  validateLockInvariants(ctx);
  validateProgressIntegrity(ctx, childrenMap);

  return {
    valid: !ctx.issues.some((issue) => issue.severity === 'error'),
    issues: ctx.issues,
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

  if (!isPlainObject(graph) || !isPlainObject(graph.nodes)) {
    issues.push({
      code: 'INVALID_GRAPH',
      severity: 'error',
      message: 'Goal graph must contain a valid nodes record.',
      ...(isNonEmptyString(nodeId) ? { nodeId } : {}),
    });
    return { valid: false, issues };
  }

  if (!isNonEmptyString(nodeId)) {
    issues.push({
      code: 'INVALID_ID',
      severity: 'error',
      message: 'Target nodeId must be a non-empty string.',
    });
    return { valid: false, issues };
  }

  const rawNode = getOwnEntry(graph.nodes, nodeId) as unknown;
  if (rawNode === undefined) {
    issues.push({
      code: 'INVALID_ID',
      severity: 'error',
      message: `Node "${nodeId}" does not exist.`,
      nodeId,
    });
    return { valid: false, issues };
  }

  if (!isPlainObject(rawNode)) {
    issues.push({
      code: 'INVALID_NODE',
      severity: 'error',
      message: `Node "${nodeId}" must be a non-null object.`,
      nodeId,
    });
    return { valid: false, issues };
  }

  const targetGoalId = isNonEmptyString(rawNode.goalId) ? rawNode.goalId : undefined;
  const hasValidKind =
    typeof rawNode.kind === 'string' && VALID_KINDS.has(rawNode.kind as GoalNodeKind);
  if (!hasValidKind) {
    issues.push({
      code: 'INVALID_NODE_KIND',
      severity: 'error',
      message: `Node "${nodeId}" has invalid kind "${String(rawNode.kind)}".`,
      nodeId,
      ...(targetGoalId ? { goalId: targetGoalId } : {}),
    });
  }

  const hasValidStatus =
    typeof rawNode.status === 'string' &&
    VALID_STATUSES.has(rawNode.status as GoalNodeStatus);
  if (!hasValidStatus) {
    issues.push({
      code: 'INVALID_NODE_STATUS',
      severity: 'error',
      message: `Node "${nodeId}" has invalid status "${String(rawNode.status)}".`,
      nodeId,
      ...(targetGoalId ? { goalId: targetGoalId } : {}),
    });
  }

  if (typeof rawNode.requiresApproval !== 'boolean') {
    issues.push({
      code: 'INVALID_NODE_FLAG',
      severity: 'error',
      message: `Node "${nodeId}" requiresApproval must be a boolean.`,
      nodeId,
      ...(targetGoalId ? { goalId: targetGoalId } : {}),
    });
  }

  if (issues.length > 0) {
    return { valid: false, issues };
  }

  const node = rawNode as unknown as GoalNode;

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
        const requiredChildren: GoalNode[] = [];
        let hasMalformedEntry = false;

        for (const [entryKey, rawEntry] of Object.entries(graph.nodes)) {
          if (!isPlainObject(rawEntry)) {
            hasMalformedEntry = true;
            issues.push({
              code: 'INVALID_NODE',
              severity: 'error',
              message: `Node entry "${entryKey}" must be a non-null object.`,
              nodeId: entryKey,
            });
            continue;
          }

          if (rawEntry.parentId !== nodeId) {
            continue;
          }

          const entryGoalId = isNonEmptyString(rawEntry.goalId) ? rawEntry.goalId : undefined;
          if (typeof rawEntry.isRequired !== 'boolean') {
            hasMalformedEntry = true;
            issues.push({
              code: 'INVALID_NODE_FLAG',
              severity: 'error',
              message: `Node "${entryKey}" isRequired must be a boolean.`,
              nodeId: entryKey,
              ...(entryGoalId ? { goalId: entryGoalId } : {}),
            });
            continue;
          }

          if (
            typeof rawEntry.status !== 'string' ||
            !VALID_STATUSES.has(rawEntry.status as GoalNodeStatus)
          ) {
            hasMalformedEntry = true;
            issues.push({
              code: 'INVALID_NODE_STATUS',
              severity: 'error',
              message: `Node "${entryKey}" has invalid status "${String(rawEntry.status)}".`,
              nodeId: entryKey,
              ...(entryGoalId ? { goalId: entryGoalId } : {}),
            });
            continue;
          }

          if (rawEntry.isRequired) {
            requiredChildren.push(rawEntry as unknown as GoalNode);
          }
        }

        const allComplete =
          requiredChildren.length > 0 &&
          requiredChildren.every((child) => child.status === 'completed');
        if (!hasMalformedEntry && (!allComplete || node.status !== 'rejected')) {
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
