import type {
  EngineAction,
  EngineActionResult,
  GoalGraph,
  GoalNode,
  GoalNodeInput,
  GoalTreeInput,
  NodeId,
} from '@tracci/shared-types';
import {
  detectDependencyCycles,
  detectParentCycles,
  validateGoalGraph,
  validateNodeTransition,
  wouldCreateCycle,
} from '@tracci/validation';
import { deriveParentStatus } from './progress.ts';
import {
  flattenGoalTrees,
  getChildNodesFromMap,
  normalizeNodeInput,
} from './tree.ts';

function cloneNodes(
  nodes: Readonly<Record<NodeId, GoalNode>>,
): Record<NodeId, GoalNode> {
  const copy: Record<NodeId, GoalNode> = {};
  for (const [id, node] of Object.entries(nodes)) {
    copy[id] = {
      ...node,
      prerequisiteIds: [...node.prerequisiteIds],
      ...(node.rejectionHistory
        ? { rejectionHistory: [...node.rejectionHistory] }
        : {}),
    };
  }
  return copy;
}

function getOrderedMainGoalIds(
  graph: GoalGraph,
  nodes: Readonly<Record<NodeId, GoalNode>>,
): NodeId[] {
  return [...graph.mainGoalIds].sort((a, b) => {
    const nodeA = nodes[a];
    const nodeB = nodes[b];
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
    if (nodes[rootId]) {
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
 * Deterministically recomputes lock states, bottom-up progress, parent statuses,
 * and sequential main-goal unlocking with a bounded fixed-point iteration limit.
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

    // 1. Top-down lock propagation across ordered sequential main goals.
    let priorMainGoalsCompleted = true;
    for (const mainGoalId of orderedMainGoalIds) {
      const mainGoal = nextNodes[mainGoalId];
      if (!mainGoal) continue;

      const sequenceUnlocked = priorMainGoalsCompleted;
      const queue: NodeId[] = [mainGoalId];
      const visited = new Set<NodeId>();
      let head = 0;

      while (head < queue.length) {
        const currentId = queue[head++];
        if (visited.has(currentId)) continue;
        visited.add(currentId);

        const node = nextNodes[currentId];
        if (!node) continue;

        const parentUnlocked =
          node.parentId === null
            ? true
            : (nextNodes[node.parentId]?.status ?? 'locked') !== 'locked';
        const prereqsMet = node.prerequisiteIds.every(
          (pid) => nextNodes[pid]?.status === 'completed',
        );
        const unlocked = sequenceUnlocked && parentUnlocked && prereqsMet;

        if (!unlocked) {
          if (node.status === 'available') {
            nextNodes[currentId] = { ...node, status: 'locked', progress: 0 };
            changed = true;
          } else if (node.status === 'locked' && node.progress !== 0) {
            nextNodes[currentId] = { ...node, progress: 0 };
            changed = true;
          }
        } else if (node.status === 'locked') {
          nextNodes[currentId] = { ...node, status: 'available' };
          changed = true;
        }

        for (const child of getChildNodesFromMap(nextNodes, currentId)) {
          queue.push(child.id);
        }
      }

      priorMainGoalsCompleted =
        priorMainGoalsCompleted && nextNodes[mainGoalId]?.status === 'completed';
    }

    // 2. Bottom-up progress and parent status calculation (deepest nodes first).
    for (const nodeId of nodesByDepthDesc) {
      const node = nextNodes[nodeId];
      if (!node) continue;

      if (node.kind === 'task') {
        const nextProgress = node.status === 'completed' ? 1 : 0;
        if (node.progress !== nextProgress) {
          nextNodes[nodeId] = { ...node, progress: nextProgress };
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
          sum += nextNodes[child.id]?.progress ?? 0;
        }
        nextProgress = sum / requiredChildren.length;
      }

      const isUnlocked = node.status !== 'locked';
      const nextStatus = deriveParentStatus(node, children, isUnlocked);

      if (node.status !== nextStatus || node.progress !== nextProgress) {
        nextNodes[nodeId] = {
          ...node,
          status: nextStatus,
          progress: nextProgress,
        };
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

  return { ok: true, graph: recomputed };
}

/**
 * Creates and validates a GoalGraph from recursive GoalTreeInput definitions.
 */
export function createGoalGraph(
  trees: readonly GoalTreeInput[],
): EngineActionResult {
  const { graph, duplicateIds } = flattenGoalTrees(trees);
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
  if (graph.nodes[input.id]) {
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
  nextNodes[input.id] = normalizeNodeInput(input);
  const nextMainGoalIds =
    input.kind === 'main_goal' && input.parentId === null
      ? [...graph.mainGoalIds, input.id]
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
  if (!graph.nodes[parentId]) {
    return {
      ok: false,
      error: {
        code: 'MISSING_PARENT',
        message: `Parent node "${parentId}" does not exist.`,
        nodeId: parentId,
      },
    };
  }

  const attachedSubtree: GoalTreeInput = {
    ...subtree,
    parentId,
  };
  const { graph: subGraph, duplicateIds } = flattenGoalTrees([attachedSubtree]);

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
    if (graph.nodes[id]) {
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
 * Adds a prerequisite edge `prerequisiteId -> nodeId`, rejecting cycles and deadlocks.
 */
export function addPrerequisite(
  graph: GoalGraph,
  nodeId: NodeId,
  prerequisiteId: NodeId,
): EngineActionResult {
  const node = graph.nodes[nodeId];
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
  if (!graph.nodes[prerequisiteId]) {
    return {
      ok: false,
      error: {
        code: 'MISSING_PREREQUISITE',
        message: `Prerequisite node "${prerequisiteId}" does not exist.`,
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

  const cyclePath = wouldCreateCycle(graph.nodes, nodeId, prerequisiteId);
  if (cyclePath) {
    return {
      ok: false,
      error: {
        code: 'CIRCULAR_DEPENDENCY',
        message: `Adding prerequisite "${prerequisiteId}" to "${nodeId}" creates a cycle: ${cyclePath.join(' -> ')}.`,
        nodeId,
      },
    };
  }

  const nextNodes = cloneNodes(graph.nodes);
  nextNodes[nodeId] = {
    ...nextNodes[nodeId],
    prerequisiteIds: [...nextNodes[nodeId].prerequisiteIds, prerequisiteId],
  };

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
  nextNodes[nodeId] = transform(nextNodes[nodeId]);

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
 * Transitions a submitted approval-gated node to `rejected`, preserving all
 * prior rejection reasons alongside any newly supplied reason.
 */
export function rejectNode(
  graph: GoalGraph,
  nodeId: NodeId,
  reason?: string,
): EngineActionResult {
  const trimmedReason = reason?.trim();
  return applyNodeTransition(graph, nodeId, 'reject', (node) => {
    const nextHistory =
      trimmedReason && trimmedReason.length > 0
        ? [...(node.rejectionHistory ?? []), trimmedReason]
        : node.rejectionHistory;

    return {
      ...node,
      status: 'rejected',
      ...(trimmedReason && trimmedReason.length > 0
        ? { rejectionReason: trimmedReason }
        : node.rejectionReason !== undefined
          ? { rejectionReason: node.rejectionReason }
          : {}),
      ...(nextHistory !== undefined ? { rejectionHistory: nextHistory } : {}),
    };
  });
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
