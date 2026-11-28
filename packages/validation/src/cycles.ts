import type { GoalNode, NodeId, ValidationIssue } from '@tracci/shared-types';

const UNVISITED = 0;
const VISITING = 1;
const VISITED = 2;

/**
 * Detects cycles in parentId links using 3-color DFS.
 */
export function detectParentCycles(nodes: Readonly<Record<NodeId, GoalNode>>): ValidationIssue[] {
  const state = new Map<NodeId, number>();
  const issues: ValidationIssue[] = [];
  const reported = new Set<string>();

  for (const startId of Object.keys(nodes)) {
    if ((state.get(startId) ?? UNVISITED) !== UNVISITED) continue;

    const path: NodeId[] = [];
    const pathIndex = new Map<NodeId, number>();
    let currentId: NodeId | null = startId;

    while (currentId !== null && nodes[currentId]) {
      const currentState = state.get(currentId) ?? UNVISITED;
      if (currentState === VISITED) break;

      if (currentState === VISITING) {
        const idx = pathIndex.get(currentId) ?? 0;
        const cyclePath = [...path.slice(idx), currentId];
        const key = [...cyclePath].sort().join(',');
        if (!reported.has(key)) {
          reported.add(key);
          issues.push({
            code: 'PARENT_CYCLE',
            severity: 'error',
            message: `Parent-child cycle detected: ${cyclePath.join(' -> ')}`,
            nodeId: currentId,
            cyclePath,
          });
        }
        break;
      }

      state.set(currentId, VISITING);
      pathIndex.set(currentId, path.length);
      path.push(currentId);
      currentId = nodes[currentId].parentId;
    }

    for (const id of path) {
      state.set(id, VISITED);
    }
  }

  return issues;
}

/**
 * Builds required-child map for parent -> child completion dependencies.
 */
function buildRequiredChildrenMap(
  nodes: Readonly<Record<NodeId, GoalNode>>,
): Map<NodeId, NodeId[]> {
  const map = new Map<NodeId, NodeId[]>();
  for (const node of Object.values(nodes)) {
    if (node.parentId !== null && node.isRequired && nodes[node.parentId]) {
      const list = map.get(node.parentId) ?? [];
      list.push(node.id);
      map.set(node.parentId, list);
    }
  }
  return map;
}

/**
 * Detects prerequisite cycles and parent-child / prerequisite deadlocks using
 * 3-color DFS over the combined dependency graph.
 */
export function detectDependencyCycles(
  nodes: Readonly<Record<NodeId, GoalNode>>,
): ValidationIssue[] {
  const requiredChildren = buildRequiredChildrenMap(nodes);
  const state = new Map<NodeId, number>();
  const issues: ValidationIssue[] = [];
  const reportedKeys = new Set<string>();

  type Edge = { target: NodeId; viaHierarchy: boolean };

  const getEdges = (nodeId: NodeId): Edge[] => {
    const node = nodes[nodeId];
    if (!node) return [];
    const edges: Edge[] = [];
    for (const prereqId of node.prerequisiteIds) {
      if (nodes[prereqId]) {
        edges.push({ target: prereqId, viaHierarchy: false });
      }
    }
    for (const childId of requiredChildren.get(nodeId) ?? []) {
      edges.push({ target: childId, viaHierarchy: true });
    }
    return edges;
  };

  const stack: NodeId[] = [];
  const edgeKindStack: boolean[] = [];

  const dfs = (nodeId: NodeId): void => {
    state.set(nodeId, VISITING);
    stack.push(nodeId);

    for (const edge of getEdges(nodeId)) {
      const targetState = state.get(edge.target) ?? UNVISITED;
      if (targetState === VISITING) {
        const startIdx = stack.indexOf(edge.target);
        const cyclePath = [...stack.slice(startIdx), edge.target];
        const usesHierarchy =
          edge.viaHierarchy || edgeKindStack.slice(startIdx).some(Boolean);
        const key = `${usesHierarchy ? 'H' : 'P'}:${[...cyclePath].sort().join(',')}`;

        if (!reportedKeys.has(key)) {
          reportedKeys.add(key);
          const isSelf = cyclePath.length === 2 && cyclePath[0] === cyclePath[1];
          if (!isSelf) {
            issues.push({
              code: usesHierarchy
                ? 'HIERARCHY_DEPENDENCY_DEADLOCK'
                : 'CIRCULAR_DEPENDENCY',
              severity: 'error',
              message: usesHierarchy
                ? `Hierarchy/prerequisite deadlock detected: ${cyclePath.join(' -> ')}`
                : `Circular prerequisite dependency detected: ${cyclePath.join(' -> ')}`,
              nodeId: edge.target,
              cyclePath,
            });
          }
        }
      } else if (targetState === UNVISITED) {
        edgeKindStack.push(edge.viaHierarchy);
        dfs(edge.target);
        edgeKindStack.pop();
      }
    }

    stack.pop();
    state.set(nodeId, VISITED);
  };

  for (const nodeId of Object.keys(nodes)) {
    if ((state.get(nodeId) ?? UNVISITED) === UNVISITED) {
      dfs(nodeId);
    }
  }

  return issues;
}

/**
 * Checks whether adding `newPrerequisiteId` to `nodeId` would create a cycle
 * or hierarchy deadlock. Returns the cycle path if detected, or null if safe.
 */
export function wouldCreateCycle(
  nodes: Readonly<Record<NodeId, GoalNode>>,
  nodeId: NodeId,
  newPrerequisiteId: NodeId,
): readonly NodeId[] | null {
  const target = nodes[nodeId];
  if (!target) return null;
  if (nodeId === newPrerequisiteId) {
    return [nodeId, newPrerequisiteId];
  }

  const nextNodes: Record<NodeId, GoalNode> = {
    ...nodes,
    [nodeId]: {
      ...target,
      prerequisiteIds: [...target.prerequisiteIds, newPrerequisiteId],
    },
  };

  const issues = detectDependencyCycles(nextNodes);
  return issues[0]?.cyclePath ?? null;
}
