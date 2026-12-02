import type { GoalNode, NodeId, ValidationIssue } from '@tracci/shared-types';

const UNVISITED = 0;
const VISITING = 1;
const VISITED = 2;

function hasOwn(record: object, key: string): boolean {
  return Object.hasOwn(record, key);
}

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

    while (currentId !== null && hasOwn(nodes, currentId)) {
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
    if (node.parentId !== null && node.isRequired && hasOwn(nodes, node.parentId)) {
      const list = map.get(node.parentId) ?? [];
      list.push(node.id);
      map.set(node.parentId, list);
    }
  }
  return map;
}

/**
 * Detects prerequisite cycles and hierarchy/prerequisite deadlocks using deterministic
 * 3-color DFS over the unified causal event graph (`Unlock(id)` and `Complete(id)`):
 * - `Complete(id) -> Unlock(id)` (node must unlock before completing)
 * - `Unlock(child) -> Unlock(parent)` viaHierarchy (parent must unlock before child unlocks)
 * - `Complete(parent) -> Complete(requiredChild)` viaHierarchy (required child must complete first)
 * - `Unlock(node) -> Complete(prereq)` (prerequisite must complete before node unlocks)
 */
export function detectDependencyCycles(
  nodes: Readonly<Record<NodeId, GoalNode>>,
): ValidationIssue[] {
  const requiredChildren = buildRequiredChildrenMap(nodes);
  const state = new Map<string, number>();
  const issues: ValidationIssue[] = [];
  const reportedKeys = new Set<string>();

  type EventEdge = { target: string; nodeId: NodeId; viaHierarchy: boolean };

  const uKey = (id: NodeId): string => `U:${id}`;
  const cKey = (id: NodeId): string => `C:${id}`;
  const parseNodeId = (eventKey: string): NodeId => eventKey.slice(2);

  const sortedNodeIds = Object.keys(nodes).sort();

  const getEdges = (eventKey: string): EventEdge[] => {
    const isUnlock = eventKey.startsWith('U:');
    const nodeId = parseNodeId(eventKey);
    const node = hasOwn(nodes, nodeId) ? nodes[nodeId] : undefined;
    if (!node) return [];

    const edges: EventEdge[] = [];
    if (isUnlock) {
      if (node.parentId !== null && hasOwn(nodes, node.parentId)) {
        edges.push({
          target: uKey(node.parentId),
          nodeId: node.parentId,
          viaHierarchy: true,
        });
      }
      for (const prereqId of node.prerequisiteIds) {
        if (hasOwn(nodes, prereqId)) {
          edges.push({
            target: cKey(prereqId),
            nodeId: prereqId,
            viaHierarchy: false,
          });
        }
      }
    } else {
      edges.push({
        target: uKey(nodeId),
        nodeId,
        viaHierarchy: false,
      });
      for (const childId of requiredChildren.get(nodeId) ?? []) {
        edges.push({
          target: cKey(childId),
          nodeId: childId,
          viaHierarchy: true,
        });
      }
    }
    return edges;
  };

  const stack: string[] = [];
  const edgeKindStack: boolean[] = [];

  const collapseCyclePath = (eventCycle: readonly string[]): NodeId[] => {
    const collapsed: NodeId[] = [];
    for (const eventKey of eventCycle) {
      const id = parseNodeId(eventKey);
      if (collapsed[collapsed.length - 1] !== id) {
        collapsed.push(id);
      }
    }
    return collapsed;
  };

  const dfs = (eventKey: string): void => {
    state.set(eventKey, VISITING);
    stack.push(eventKey);

    for (const edge of getEdges(eventKey)) {
      const targetState = state.get(edge.target) ?? UNVISITED;
      if (targetState === VISITING) {
        const startIdx = stack.indexOf(edge.target);
        const eventCycle = [...stack.slice(startIdx), edge.target];
        const cyclePath = collapseCyclePath(eventCycle);
        const uniqueNodes = new Set(cyclePath);
        if (uniqueNodes.size <= 1) {
          continue;
        }

        const usesHierarchy =
          edge.viaHierarchy || edgeKindStack.slice(startIdx).some(Boolean);
        const key = `${usesHierarchy ? 'H' : 'P'}:${[...uniqueNodes].sort().join(',')}`;

        if (!reportedKeys.has(key)) {
          reportedKeys.add(key);
          issues.push({
            code: usesHierarchy
              ? 'HIERARCHY_DEPENDENCY_DEADLOCK'
              : 'CIRCULAR_DEPENDENCY',
            severity: 'error',
            message: usesHierarchy
              ? `Hierarchy/prerequisite deadlock detected: ${cyclePath.join(' -> ')}`
              : `Circular prerequisite dependency detected: ${cyclePath.join(' -> ')}`,
            nodeId: edge.nodeId,
            cyclePath,
          });
        }
      } else if (targetState === UNVISITED) {
        edgeKindStack.push(edge.viaHierarchy);
        dfs(edge.target);
        edgeKindStack.pop();
      }
    }

    stack.pop();
    state.set(eventKey, VISITED);
  };

  for (const nodeId of sortedNodeIds) {
    const startEvents = [cKey(nodeId), uKey(nodeId)];
    for (const eventKey of startEvents) {
      if ((state.get(eventKey) ?? UNVISITED) === UNVISITED) {
        dfs(eventKey);
      }
    }
  }

  return issues;
}

/**
 * Checks whether adding `newPrerequisiteId` to `nodeId` would create a cycle
 * or hierarchy deadlock, returning the classified ValidationIssue or null if safe.
 */
export function findDependencyCycleIssue(
  nodes: Readonly<Record<NodeId, GoalNode>>,
  nodeId: NodeId,
  newPrerequisiteId: NodeId,
): ValidationIssue | null {
  const target = hasOwn(nodes, nodeId) ? nodes[nodeId] : undefined;
  if (!target || !hasOwn(nodes, newPrerequisiteId)) return null;
  if (nodeId === newPrerequisiteId) {
    return {
      code: 'SELF_PREREQUISITE',
      severity: 'error',
      message: `Node "${nodeId}" cannot depend on itself.`,
      nodeId,
      goalId: target.goalId,
      cyclePath: [nodeId, newPrerequisiteId],
    };
  }

  const nextNodes: Record<NodeId, GoalNode> = {
    ...nodes,
    [nodeId]: {
      ...target,
      prerequisiteIds: [...target.prerequisiteIds, newPrerequisiteId],
    },
  };

  const issues = detectDependencyCycles(nextNodes);
  return issues[0] ?? null;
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
  return findDependencyCycleIssue(nodes, nodeId, newPrerequisiteId)?.cyclePath ?? null;
}
