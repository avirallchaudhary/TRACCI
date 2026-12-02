import type {
  EngineAction,
  EngineActionResult,
  GoalGraph,
  GoalNode,
  GoalNodeInput,
  GoalPriority,
  GoalTreeInput,
  NodeId,
  ValidationIssue,
  ValidationResult,
} from '@tracci/shared-types';
import {
  detectDependencyCycles,
  detectParentCycles,
  findDependencyCycleIssue,
  validateGoalGraph,
  validateGoalGraphStructure,
  validateNodeTransition,
} from '@tracci/validation';
import { deriveParentStatus } from './progress.ts';
import {
  flattenGoalTrees,
  getChildNodesFromMap,
  normalizeNodeInput,
} from './tree.ts';

function validationFailure(validation: ValidationResult): EngineActionResult {
  return {
    ok: false,
    error: {
      code: validation.issues[0]?.code ?? 'VALIDATION_FAILED',
      message:
        validation.issues[0]?.message ?? 'Resulting goal graph is invalid.',
      nodeId: validation.issues[0]?.nodeId,
    },
    issues: validation.issues,
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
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

function cloneNodes(
  nodes: Readonly<Record<NodeId, GoalNode>>,
  options?: {
    excludeIds?: ReadonlySet<NodeId>;
    stripPrerequisiteIds?: ReadonlySet<NodeId>;
  },
): Record<NodeId, GoalNode> {
  const excludeIds = options?.excludeIds;
  const stripPrerequisiteIds = options?.stripPrerequisiteIds;
  const copy: Record<NodeId, GoalNode> = {};
  for (const [id, node] of Object.entries(nodes)) {
    if (excludeIds?.has(id)) {
      continue;
    }
    const nextPrereqs = Array.isArray(node.prerequisiteIds)
      ? stripPrerequisiteIds
        ? node.prerequisiteIds.filter((pid) => !stripPrerequisiteIds.has(pid))
        : [...node.prerequisiteIds]
      : node.prerequisiteIds;
    setOwnEntry(copy, id, {
      ...node,
      prerequisiteIds: nextPrereqs,
      ...(Array.isArray(node.rejectionHistory)
        ? { rejectionHistory: [...node.rejectionHistory] }
        : node.rejectionHistory !== undefined
          ? { rejectionHistory: node.rejectionHistory }
          : {}),
    });
  }
  return copy;
}

function getOrderedMainGoalIds(
  graph: GoalGraph,
  nodes: Readonly<Record<NodeId, GoalNode>>,
): NodeId[] {
  return [...graph.mainGoalIds].sort((a, b) => {
    const nodeA = getOwnEntry(nodes, a);
    const nodeB = getOwnEntry(nodes, b);
    if (!nodeA || !nodeB) return a.localeCompare(b);
    return nodeA.order - nodeB.order || a.localeCompare(b);
  });
}

function computeDepthMap(
  nodes: Readonly<Record<NodeId, GoalNode>>,
  orderedMainGoalIds: readonly NodeId[],
): Map<NodeId, number> {
  const depthMap = new Map<NodeId, number>();
  const queue: NodeId[] = [];

  for (const rootId of orderedMainGoalIds) {
    if (hasOwn(nodes, rootId)) {
      depthMap.set(rootId, 0);
      queue.push(rootId);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const currentId = queue[head++];
    const currentDepth = depthMap.get(currentId) ?? 0;
    for (const child of getChildNodesFromMap(nodes, currentId)) {
      if (!depthMap.has(child.id)) {
        depthMap.set(child.id, currentDepth + 1);
        queue.push(child.id);
      }
    }
  }

  return depthMap;
}

/**
 * Deterministically recomputes lock states, bottom-up progress, and parent statuses
 * across independent main goals with a bounded fixed-point iteration limit.
 */
export function recomputeGraph(graph: GoalGraph): GoalGraph {
  const nextNodes = cloneNodes(graph.nodes);
  const orderedMainGoalIds = getOrderedMainGoalIds(graph, nextNodes);
  const depthMap = computeDepthMap(nextNodes, orderedMainGoalIds);

  const nodesByDepthAsc = Object.keys(nextNodes).sort(
    (a, b) => (depthMap.get(a) ?? 0) - (depthMap.get(b) ?? 0) || a.localeCompare(b),
  );
  const nodesByDepthDesc = [...nodesByDepthAsc].reverse();

  const maxIterations = Math.max(nodesByDepthAsc.length + 5, 10);
  let iteration = 0;

  while (true) {
    if (iteration >= maxIterations) {
      throw new Error(
        `recomputeGraph exceeded maximum iteration bound (${maxIterations}).`,
      );
    }
    iteration += 1;
    let changed = false;

    // 1. Top-down lock propagation independently within each main goal tree.
    for (const mainGoalId of orderedMainGoalIds) {
      const mainGoal = getOwnEntry(nextNodes, mainGoalId);
      if (!mainGoal) continue;

      const queue: NodeId[] = [mainGoalId];
      const visited = new Set<NodeId>();
      let head = 0;

      while (head < queue.length) {
        const currentId = queue[head++];
        if (visited.has(currentId)) continue;
        visited.add(currentId);

        const node = getOwnEntry(nextNodes, currentId);
        if (!node) continue;

        const parentUnlocked =
          node.parentId === null
            ? true
            : (getOwnEntry(nextNodes, node.parentId)?.status ?? 'locked') !== 'locked';
        const prereqsMet = node.prerequisiteIds.every(
          (pid) => getOwnEntry(nextNodes, pid)?.status === 'completed',
        );
        const unlocked = parentUnlocked && prereqsMet;

        if (!unlocked) {
          if (node.status === 'available') {
            setOwnEntry(nextNodes, currentId, { ...node, status: 'locked', progress: 0 });
            changed = true;
          } else if (node.status === 'locked' && node.progress !== 0) {
            setOwnEntry(nextNodes, currentId, { ...node, progress: 0 });
            changed = true;
          }
        } else if (node.status === 'locked') {
          setOwnEntry(nextNodes, currentId, { ...node, status: 'available' });
          changed = true;
        }

        for (const child of getChildNodesFromMap(nextNodes, currentId)) {
          queue.push(child.id);
        }
      }
    }

    // 2. Bottom-up progress and parent status calculation (deepest nodes first).
    for (const nodeId of nodesByDepthDesc) {
      const node = getOwnEntry(nextNodes, nodeId);
      if (!node) continue;

      if (node.kind === 'task') {
        const nextProgress = node.status === 'completed' ? 1 : 0;
        if (node.progress !== nextProgress) {
          setOwnEntry(nextNodes, nodeId, { ...node, progress: nextProgress });
          changed = true;
        }
        continue;
      }

      const children = getChildNodesFromMap(nextNodes, nodeId);
      const requiredChildren = children.filter((child) => child.isRequired);

      let nextProgress = 0;
      if (children.length > 0 && requiredChildren.length > 0) {
        let sum = 0;
        for (const child of requiredChildren) {
          sum += getOwnEntry(nextNodes, child.id)?.progress ?? 0;
        }
        nextProgress = sum / requiredChildren.length;
      }

      const isUnlocked = node.status !== 'locked';
      const nextStatus = deriveParentStatus(node, children, isUnlocked);

      if (node.status !== nextStatus || node.progress !== nextProgress) {
        setOwnEntry(nextNodes, nodeId, {
          ...node,
          status: nextStatus,
          progress: nextProgress,
        });
        changed = true;
      }
    }

    if (!changed) {
      break;
    }
  }

  return {
    mainGoalIds: orderedMainGoalIds,
    nodes: nextNodes,
  };
}

function finalizeMutation(candidate: GoalGraph): EngineActionResult {
  const structureCheck = validateGoalGraphStructure(candidate);
  if (!structureCheck.valid) {
    return validationFailure(structureCheck);
  }

  const cycleIssues = [
    ...detectParentCycles(candidate.nodes),
    ...detectDependencyCycles(candidate.nodes),
  ];
  if (cycleIssues.length > 0) {
    return {
      ok: false,
      error: {
        code: cycleIssues[0].code,
        message: cycleIssues[0].message,
        nodeId: cycleIssues[0].nodeId,
      },
      issues: cycleIssues,
    };
  }

  let recomputed: GoalGraph;
  try {
    recomputed = recomputeGraph(candidate);
  } catch (error) {
    return {
      ok: false,
      error: {
        code: 'RECOMPUTE_FAILED',
        message: error instanceof Error ? error.message : 'Failed to recompute graph.',
      },
    };
  }

  const validation = validateGoalGraph(recomputed);
  if (!validation.valid) {
    return validationFailure(validation);
  }

  return { ok: true, graph: recomputed };
}

/**
 * Creates and validates a GoalGraph from recursive GoalTreeInput definitions.
 */
export function createGoalGraph(
  trees: readonly GoalTreeInput[],
): EngineActionResult {
  const { graph, duplicateIds, malformedError } = flattenGoalTrees(trees);
  if (malformedError) {
    return {
      ok: false,
      error: {
        code: 'INVALID_GRAPH',
        message: malformedError,
      },
    };
  }
  if (duplicateIds.length > 0) {
    return {
      ok: false,
      error: {
        code: 'DUPLICATE_NODE_ID',
        message: `Duplicate node id "${duplicateIds[0]}" in input trees.`,
        nodeId: duplicateIds[0],
      },
    };
  }

  return finalizeMutation(graph);
}

/**
 * Adds a single GoalNode to the graph, recomputing and validating the result.
 */
export function addNode(
  graph: GoalGraph,
  input: GoalNodeInput,
): EngineActionResult {
  const existingValidation = validateGoalGraph(graph);
  if (!existingValidation.valid) {
    return validationFailure(existingValidation);
  }

  if (!isPlainRecord(input)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_NODE',
        message: 'Node input must be a non-null object.',
      },
    };
  }

  if (typeof input.id === 'string' && hasOwn(graph.nodes, input.id)) {
    return {
      ok: false,
      error: {
        code: 'DUPLICATE_NODE_ID',
        message: `Node "${input.id}" already exists.`,
        nodeId: input.id,
      },
    };
  }

  const nextNodes = cloneNodes(graph.nodes);
  const key = typeof input.id === 'string' ? input.id : String(input.id);
  setOwnEntry(nextNodes, key, normalizeNodeInput(input));
  const nextMainGoalIds =
    input.kind === 'main_goal' && input.parentId === null
      ? [...graph.mainGoalIds, key]
      : [...graph.mainGoalIds];

  return finalizeMutation({
    mainGoalIds: nextMainGoalIds,
    nodes: nextNodes,
  });
}

/**
 * Adds a subtree under `parentId` atomically, recomputing and validating the result.
 */
export function addSubtree(
  graph: GoalGraph,
  parentId: NodeId,
  subtree: GoalTreeInput,
): EngineActionResult {
  const existingValidation = validateGoalGraph(graph);
  if (!existingValidation.valid) {
    return validationFailure(existingValidation);
  }

  if (typeof parentId !== 'string' || !hasOwn(graph.nodes, parentId)) {
    return {
      ok: false,
      error: {
        code: 'MISSING_PARENT',
        message: `Parent node "${String(parentId)}" does not exist.`,
        ...(typeof parentId === 'string' ? { nodeId: parentId } : {}),
      },
    };
  }

  if (!isPlainRecord(subtree)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_NODE',
        message: 'Subtree root input must be a non-null object.',
      },
    };
  }

  const attachedSubtree: GoalTreeInput = {
    ...subtree,
    parentId,
  };
  const { graph: subGraph, duplicateIds, malformedError } = flattenGoalTrees([
    attachedSubtree,
  ]);
  if (malformedError) {
    return {
      ok: false,
      error: {
        code: 'INVALID_NODE',
        message: malformedError,
      },
    };
  }

  if (duplicateIds.length > 0) {
    return {
      ok: false,
      error: {
        code: 'DUPLICATE_NODE_ID',
        message: `Duplicate node id "${duplicateIds[0]}" in subtree.`,
        nodeId: duplicateIds[0],
      },
    };
  }

  for (const id of Object.keys(subGraph.nodes)) {
    if (hasOwn(graph.nodes, id)) {
      return {
        ok: false,
        error: {
          code: 'DUPLICATE_NODE_ID',
          message: `Node "${id}" already exists in graph.`,
          nodeId: id,
        },
      };
    }
  }

  return finalizeMutation({
    mainGoalIds: [...graph.mainGoalIds],
    nodes: {
      ...cloneNodes(graph.nodes),
      ...subGraph.nodes,
    },
  });
}

/**
 * Adds a prerequisite edge `prerequisiteId -> nodeId`, enforcing goal boundaries,
 * cycle/deadlock safety, and safe node-state preservation when prerequisites are incomplete.
 */
export function addPrerequisite(
  graph: GoalGraph,
  nodeId: NodeId,
  prerequisiteId: NodeId,
): EngineActionResult {
  const existingValidation = validateGoalGraph(graph);
  if (!existingValidation.valid) {
    return validationFailure(existingValidation);
  }

  const node = getOwnEntry(graph.nodes, nodeId);
  if (!node) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ID',
        message: `Node "${nodeId}" does not exist.`,
        nodeId,
      },
    };
  }
  const prereq = getOwnEntry(graph.nodes, prerequisiteId);
  if (!prereq) {
    return {
      ok: false,
      error: {
        code: 'MISSING_PREREQUISITE',
        message: `Prerequisite node "${prerequisiteId}" does not exist.`,
        nodeId,
      },
    };
  }
  if (nodeId === prerequisiteId) {
    return {
      ok: false,
      error: {
        code: 'SELF_PREREQUISITE',
        message: `Node "${nodeId}" cannot depend on itself.`,
        nodeId,
      },
    };
  }
  if (prereq.goalId !== node.goalId) {
    return {
      ok: false,
      error: {
        code: 'CROSS_GOAL_DEPENDENCY',
        message: `Node "${nodeId}" in goal "${node.goalId}" cannot depend on "${prerequisiteId}" in goal "${prereq.goalId}".`,
        nodeId,
      },
    };
  }
  if (node.prerequisiteIds.includes(prerequisiteId)) {
    return {
      ok: false,
      error: {
        code: 'DUPLICATE_PREREQUISITE',
        message: `Node "${nodeId}" already depends on "${prerequisiteId}".`,
        nodeId,
      },
    };
  }
  if (
    prereq.status !== 'completed' &&
    node.status !== 'locked' &&
    node.status !== 'available'
  ) {
    return {
      ok: false,
      error: {
        code: 'INVALID_PREREQUISITE_STATE',
        message: `Cannot add incomplete prerequisite "${prerequisiteId}" to node "${nodeId}" in status "${node.status}".`,
        nodeId,
      },
    };
  }

  const cycleIssue = findDependencyCycleIssue(graph.nodes, nodeId, prerequisiteId);
  if (cycleIssue) {
    const pathText = (cycleIssue.cyclePath ?? []).join(' -> ');
    return {
      ok: false,
      error: {
        code: cycleIssue.code,
        message:
          cycleIssue.code === 'HIERARCHY_DEPENDENCY_DEADLOCK'
            ? `Adding prerequisite "${prerequisiteId}" to "${nodeId}" creates a hierarchy dependency deadlock: ${pathText}.`
            : `Adding prerequisite "${prerequisiteId}" to "${nodeId}" creates a cycle: ${pathText}.`,
        nodeId,
      },
      issues: [cycleIssue],
    };
  }

  const nextNodes = cloneNodes(graph.nodes);
  const existingNode = getOwnEntry(nextNodes, nodeId)!;
  setOwnEntry(nextNodes, nodeId, {
    ...existingNode,
    prerequisiteIds: [...existingNode.prerequisiteIds, prerequisiteId],
  });

  return finalizeMutation({
    mainGoalIds: [...graph.mainGoalIds],
    nodes: nextNodes,
  });
}

function applyNodeTransition(
  graph: GoalGraph,
  nodeId: NodeId,
  action: EngineAction,
  transform: (node: GoalNode) => GoalNode,
): EngineActionResult {
  const existingValidation = validateGoalGraph(graph);
  if (!existingValidation.valid) {
    return validationFailure(existingValidation);
  }

  const transitionCheck = validateNodeTransition(graph, nodeId, action);
  if (!transitionCheck.valid) {
    return {
      ok: false,
      error: {
        code: transitionCheck.issues[0]?.code ?? 'INVALID_TRANSITION',
        message:
          transitionCheck.issues[0]?.message ??
          `Cannot perform "${action}" on "${nodeId}".`,
        nodeId,
      },
      issues: transitionCheck.issues,
    };
  }

  const nextNodes = cloneNodes(graph.nodes);
  const existingNode = getOwnEntry(nextNodes, nodeId)!;
  setOwnEntry(nextNodes, nodeId, transform(existingNode));

  return finalizeMutation({
    mainGoalIds: [...graph.mainGoalIds],
    nodes: nextNodes,
  });
}

/** Transitions an available or rejected task to `in_progress`, preserving rejection history. */
export function startNode(
  graph: GoalGraph,
  nodeId: NodeId,
): EngineActionResult {
  return applyNodeTransition(graph, nodeId, 'start', (node) => ({
    ...node,
    status: 'in_progress',
  }));
}

/** Transitions an in_progress or rejected approval-gated node to `submitted`. */
export function submitNode(
  graph: GoalGraph,
  nodeId: NodeId,
): EngineActionResult {
  return applyNodeTransition(graph, nodeId, 'submit', (node) => ({
    ...node,
    status: 'submitted',
  }));
}

/** Transitions a submitted approval-gated node to `approved`. */
export function approveNode(
  graph: GoalGraph,
  nodeId: NodeId,
): EngineActionResult {
  return applyNodeTransition(graph, nodeId, 'approve', (node) => ({
    ...node,
    status: 'approved',
  }));
}

/**
 * Transitions a submitted approval-gated node to `rejected`, requiring a non-empty
 * reason, normalizing surrounding whitespace, and preserving prior rejection history.
 */
export function rejectNode(
  graph: GoalGraph,
  nodeId: NodeId,
  reason?: string,
): EngineActionResult {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length === 0) {
    const target =
      isPlainRecord(graph) && isPlainRecord(graph.nodes)
        ? getOwnEntry(graph.nodes, nodeId)
        : undefined;
    const issue: ValidationIssue = {
      code: 'REJECTION_REASON_REQUIRED',
      severity: 'error',
      message: 'A non-empty rejection reason is required.',
      nodeId,
      ...(isPlainRecord(target) && typeof target.goalId === 'string'
        ? { goalId: target.goalId }
        : {}),
    };
    return {
      ok: false,
      error: {
        code: issue.code,
        message: issue.message,
        nodeId,
      },
      issues: [issue],
    };
  }

  return applyNodeTransition(graph, nodeId, 'reject', (node) => ({
    ...node,
    status: 'rejected',
    rejectionReason: trimmedReason,
    rejectionHistory: [...(node.rejectionHistory ?? []), trimmedReason],
  }));
}

/**
 * Completes a node (`in_progress -> completed` if `requiresApproval === false`,
 * or `approved -> completed` if `requiresApproval === true`) and cascades recomputation.
 */
export function completeNode(
  graph: GoalGraph,
  nodeId: NodeId,
): EngineActionResult {
  return applyNodeTransition(graph, nodeId, 'complete', (node) => ({
    ...node,
    status: 'completed',
  }));
}

/** Reopens a task back to `in_progress` while preserving any prior rejection data. */
export function reopenNode(
  graph: GoalGraph,
  nodeId: NodeId,
): EngineActionResult {
  return applyNodeTransition(graph, nodeId, 'reopen', (node) => ({
    ...node,
    status: 'in_progress',
  }));
}

/** Editable node fields accepted by `updateNode` (`null` clears optional metadata). */
export interface UpdateNodePatch {
  title?: string;
  description?: string | null;
  priority?: GoalPriority | null;
  deadline?: string | null;
  order?: number;
  isRequired?: boolean;
  requiresApproval?: boolean;
}

/** Options controlling cascading deletion and dependency detachment in `deleteNode`. */
export interface DeleteNodeOptions {
  /** When true, also removes all descendant nodes under `nodeId`. Default: `false`. */
  cascadeDescendants?: boolean;
  /** When true, removes deleted node IDs from other nodes' `prerequisiteIds`. Default: `false`. */
  detachDependents?: boolean;
}

/** Pure impact summary returned by `analyzeNodeDeletion` before confirming a delete. */
export interface NodeDeletionImpact {
  exists: boolean;
  nodeId: NodeId;
  nodeKind: GoalNode['kind'] | null;
  isMainGoal: boolean;
  descendantIds: readonly NodeId[];
  dependentNodeIds: readonly NodeId[];
  wouldLeaveParentEmpty: boolean;
  wouldLeaveZeroRequiredChildren: boolean;
  canDeleteWithoutCascade: boolean;
  canDeleteWithCascade: boolean;
  blockedReasonCode?: string;
  blockedReason?: string;
}

function collectDescendantIds(
  nodes: Readonly<Record<NodeId, GoalNode>>,
  rootId: NodeId,
): NodeId[] {
  const descendants: NodeId[] = [];
  const visited = new Set<NodeId>([rootId]);
  const queue: NodeId[] = [rootId];
  let head = 0;

  while (head < queue.length) {
    const currentId = queue[head++];
    for (const child of getChildNodesFromMap(nodes, currentId)) {
      if (visited.has(child.id)) {
        continue;
      }
      visited.add(child.id);
      descendants.push(child.id);
      queue.push(child.id);
    }
  }

  return descendants;
}

function findDependentNodeIds(
  nodes: Readonly<Record<NodeId, GoalNode>>,
  removedIds: ReadonlySet<NodeId>,
): NodeId[] {
  const dependents: NodeId[] = [];
  for (const [id, node] of Object.entries(nodes)) {
    if (removedIds.has(id) || !Array.isArray(node.prerequisiteIds)) {
      continue;
    }
    if (node.prerequisiteIds.some((prereqId) => removedIds.has(prereqId))) {
      dependents.push(id);
    }
  }
  return dependents.sort((a, b) => a.localeCompare(b));
}

/**
 * Updates editable metadata and requirement/approval flags on an existing node,
 * validating and recomputing derived progress/status through the Goal Engine pipeline.
 */
export function updateNode(
  graph: GoalGraph,
  nodeId: NodeId,
  patch: UpdateNodePatch,
): EngineActionResult {
  const existingValidation = validateGoalGraph(graph);
  if (!existingValidation.valid) {
    return validationFailure(existingValidation);
  }

  const existingNode = typeof nodeId === 'string' ? getOwnEntry(graph.nodes, nodeId) : undefined;
  if (!existingNode) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ID',
        message: `Node "${String(nodeId)}" does not exist.`,
        ...(typeof nodeId === 'string' ? { nodeId } : {}),
      },
    };
  }

  if (!isPlainRecord(patch as unknown)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_NODE',
        message: 'Node update patch must be a non-null object.',
        nodeId,
      },
    };
  }

  if (
    patch.description !== undefined &&
    patch.description !== null &&
    typeof patch.description !== 'string'
  ) {
    return {
      ok: false,
      error: {
        code: 'INVALID_NODE',
        message: `Node "${nodeId}" description must be a string or null.`,
        nodeId,
      },
    };
  }

  const nextNode: GoalNode = {
    ...existingNode,
    prerequisiteIds: [...existingNode.prerequisiteIds],
    ...(existingNode.rejectionHistory !== undefined
      ? { rejectionHistory: [...existingNode.rejectionHistory] }
      : {}),
  };

  if (patch.title !== undefined) {
    nextNode.title = patch.title;
  }
  if (patch.description === null) {
    delete nextNode.description;
  } else if (patch.description !== undefined) {
    nextNode.description = patch.description;
  }
  if (patch.priority === null) {
    delete nextNode.priority;
  } else if (patch.priority !== undefined) {
    nextNode.priority = patch.priority;
  }
  if (patch.deadline === null) {
    delete nextNode.deadline;
  } else if (patch.deadline !== undefined) {
    nextNode.deadline = patch.deadline;
  }
  if (patch.order !== undefined) {
    nextNode.order = patch.order;
  }
  if (patch.isRequired !== undefined) {
    nextNode.isRequired = patch.isRequired;
  }
  if (patch.requiresApproval !== undefined) {
    nextNode.requiresApproval = patch.requiresApproval;
  }

  const nextNodes = cloneNodes(graph.nodes);
  setOwnEntry(nextNodes, nodeId, nextNode);

  return finalizeMutation({
    mainGoalIds: [...graph.mainGoalIds],
    nodes: nextNodes,
  });
}

/**
 * Removes an existing prerequisite edge `prerequisiteId -> nodeId`, recomputing
 * lock states, progress, and parent status atomically.
 */
export function removePrerequisite(
  graph: GoalGraph,
  nodeId: NodeId,
  prerequisiteId: NodeId,
): EngineActionResult {
  const existingValidation = validateGoalGraph(graph);
  if (!existingValidation.valid) {
    return validationFailure(existingValidation);
  }

  const existingNode = typeof nodeId === 'string' ? getOwnEntry(graph.nodes, nodeId) : undefined;
  if (!existingNode) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ID',
        message: `Node "${String(nodeId)}" does not exist.`,
        ...(typeof nodeId === 'string' ? { nodeId } : {}),
      },
    };
  }

  if (
    typeof prerequisiteId !== 'string' ||
    !existingNode.prerequisiteIds.includes(prerequisiteId)
  ) {
    return {
      ok: false,
      error: {
        code: 'MISSING_PREREQUISITE',
        message: `Prerequisite "${String(prerequisiteId)}" is not assigned to node "${nodeId}".`,
        nodeId,
      },
    };
  }

  const nextNodes = cloneNodes(graph.nodes);
  setOwnEntry(nextNodes, nodeId, {
    ...existingNode,
    prerequisiteIds: existingNode.prerequisiteIds.filter((id) => id !== prerequisiteId),
    ...(existingNode.rejectionHistory !== undefined
      ? { rejectionHistory: [...existingNode.rejectionHistory] }
      : {}),
  });

  return finalizeMutation({
    mainGoalIds: [...graph.mainGoalIds],
    nodes: nextNodes,
  });
}

/**
 * Inspects descendants, dependent prerequisite edges, and parent/workspace invariants
 * to preview whether `nodeId` can be safely deleted directly or with cascade options.
 */
export function analyzeNodeDeletion(
  graph: GoalGraph,
  nodeId: NodeId,
): NodeDeletionImpact {
  if (
    !isPlainRecord(graph) ||
    !Array.isArray(graph.mainGoalIds) ||
    !isPlainRecord(graph.nodes) ||
    typeof nodeId !== 'string' ||
    !hasOwn(graph.nodes, nodeId)
  ) {
    return {
      exists: false,
      nodeId: typeof nodeId === 'string' ? nodeId : '',
      nodeKind: null,
      isMainGoal: false,
      descendantIds: [],
      dependentNodeIds: [],
      wouldLeaveParentEmpty: false,
      wouldLeaveZeroRequiredChildren: false,
      canDeleteWithoutCascade: false,
      canDeleteWithCascade: false,
      blockedReasonCode: 'INVALID_ID',
      blockedReason: `Node "${String(nodeId)}" does not exist.`,
    };
  }

  const target = getOwnEntry(graph.nodes, nodeId)!;
  const isMainGoal = target.kind === 'main_goal' || target.parentId === null;
  const descendantIds = collectDescendantIds(graph.nodes, nodeId);
  const removedWithDescendants = new Set<NodeId>([nodeId, ...descendantIds]);
  const dependentNodeIds = findDependentNodeIds(graph.nodes, removedWithDescendants);

  let wouldLeaveParentEmpty = false;
  let wouldLeaveZeroRequiredChildren = false;
  if (target.parentId !== null && hasOwn(graph.nodes, target.parentId)) {
    const remainingSiblings = getChildNodesFromMap(graph.nodes, target.parentId).filter(
      (sibling) => !removedWithDescendants.has(sibling.id),
    );
    wouldLeaveParentEmpty = remainingSiblings.length === 0;
    wouldLeaveZeroRequiredChildren =
      remainingSiblings.length > 0 && remainingSiblings.every((sibling) => !sibling.isRequired);
  }

  const remainingMainGoals = graph.mainGoalIds.filter(
    (id) => !removedWithDescendants.has(id),
  );
  const wouldLeaveWorkspaceEmpty = isMainGoal && remainingMainGoals.length === 0;

  let blockedReasonCode: string | undefined;
  let blockedReason: string | undefined;
  if (wouldLeaveWorkspaceEmpty) {
    blockedReasonCode = 'EMPTY_WORKSPACE';
    blockedReason =
      'Cannot delete the only main goal from a GoalGraph; delete the goal from the workspace repository instead.';
  } else if (wouldLeaveParentEmpty) {
    blockedReasonCode = 'EMPTY_PARENT_GOAL';
    blockedReason = `Deleting "${nodeId}" would leave parent "${target.parentId}" with no child nodes.`;
  } else if (wouldLeaveZeroRequiredChildren) {
    blockedReasonCode = 'NO_REQUIRED_CHILDREN';
    blockedReason = `Deleting "${nodeId}" would leave parent "${target.parentId}" with zero required children.`;
  } else if (descendantIds.length > 0) {
    blockedReasonCode = 'NODE_HAS_CHILDREN';
    blockedReason = `Node "${nodeId}" has ${descendantIds.length} descendant node(s).`;
  } else if (dependentNodeIds.length > 0) {
    blockedReasonCode = 'NODE_IS_PREREQUISITE';
    blockedReason = `Node "${nodeId}" is referenced as a prerequisite by ${dependentNodeIds.length} node(s).`;
  }

  const structuralInvariantBlocked =
    wouldLeaveWorkspaceEmpty || wouldLeaveParentEmpty || wouldLeaveZeroRequiredChildren;

  return {
    exists: true,
    nodeId,
    nodeKind: target.kind,
    isMainGoal,
    descendantIds,
    dependentNodeIds,
    wouldLeaveParentEmpty,
    wouldLeaveZeroRequiredChildren,
    canDeleteWithoutCascade:
      !structuralInvariantBlocked &&
      descendantIds.length === 0 &&
      dependentNodeIds.length === 0,
    canDeleteWithCascade: !structuralInvariantBlocked,
    ...(blockedReasonCode ? { blockedReasonCode, blockedReason } : {}),
  };
}

/**
 * Safely deletes a node from the graph. Refuses nodes with children or dependent
 * prerequisite references unless `cascadeDescendants` / `detachDependents` are explicitly enabled,
 * and never permits violating `EMPTY_PARENT_GOAL`, `NO_REQUIRED_CHILDREN`, or `EMPTY_WORKSPACE`.
 */
export function deleteNode(
  graph: GoalGraph,
  nodeId: NodeId,
  options: DeleteNodeOptions = {},
): EngineActionResult {
  const existingValidation = validateGoalGraph(graph);
  if (!existingValidation.valid) {
    return validationFailure(existingValidation);
  }

  const target = typeof nodeId === 'string' ? getOwnEntry(graph.nodes, nodeId) : undefined;
  if (!target) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ID',
        message: `Node "${String(nodeId)}" does not exist.`,
        ...(typeof nodeId === 'string' ? { nodeId } : {}),
      },
    };
  }

  const cascadeDescendants = isPlainRecord(options) && options.cascadeDescendants === true;
  const detachDependents = isPlainRecord(options) && options.detachDependents === true;

  const descendantIds = collectDescendantIds(graph.nodes, nodeId);
  if (!cascadeDescendants && descendantIds.length > 0) {
    return {
      ok: false,
      error: {
        code: 'NODE_HAS_CHILDREN',
        message: `Cannot delete "${nodeId}" while it has ${descendantIds.length} child or descendant node(s) without cascadeDescendants.`,
        nodeId,
      },
    };
  }

  const removedIds = new Set<NodeId>(
    cascadeDescendants ? [nodeId, ...descendantIds] : [nodeId],
  );
  const dependents = findDependentNodeIds(graph.nodes, removedIds);
  if (!detachDependents && dependents.length > 0) {
    return {
      ok: false,
      error: {
        code: 'NODE_IS_PREREQUISITE',
        message: `Cannot delete "${nodeId}" because it is required as a prerequisite by ${dependents.join(', ')} without detachDependents.`,
        nodeId,
      },
    };
  }

  const nextNodes = cloneNodes(graph.nodes, {
    excludeIds: removedIds,
    ...(detachDependents ? { stripPrerequisiteIds: removedIds } : {}),
  });
  const nextMainGoalIds = graph.mainGoalIds.filter((id) => !removedIds.has(id));

  return finalizeMutation({
    mainGoalIds: nextMainGoalIds,
    nodes: nextNodes,
  });
}
