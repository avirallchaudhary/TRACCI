import {
  analyzeNodeDeletion,
  type NodeDeletionImpact,
  type UpdateNodePatch,
} from '@tracci/goal-engine';
import type {
  EngineError,
  GoalGraph,
  GoalNode,
  GoalNodeInput,
  GoalPriority,
  GoalTreeInput,
  NodeId,
  ValidationIssue,
} from '@tracci/shared-types';
import type { CreateMainGoalInput } from './workspaceStore.ts';

const RESERVED_KEYS = new Set<string>([
  '__proto__',
  'constructor',
  'toString',
  'valueOf',
  'hasOwnProperty',
]);

function hasOwn(record: object, key: string): boolean {
  return Object.hasOwn(record, key);
}

function getOwnEntry<T>(
  record: Readonly<Record<string, T>>,
  key: string,
): T | undefined {
  return hasOwn(record, key) ? record[key] : undefined;
}

export function slugifyIdentifier(raw: string, fallback = 'node'): string {
  const normalized = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return normalized.length > 0 ? normalized : fallback;
}

/**
 * Generates a unique, prototype-safe NodeId absent from `existingNodes` and `extraTakenIds`.
 */
export function makeUniqueNodeId(
  prefix: string,
  existingNodes: Readonly<Record<NodeId, unknown>>,
  extraTakenIds?: ReadonlySet<NodeId>,
): NodeId {
  const normalizedPrefix =
    typeof prefix === 'string' && prefix.trim().length > 0 ? prefix.trim() : 'node';
  const safeBase = RESERVED_KEYS.has(normalizedPrefix)
    ? `node-${normalizedPrefix}`
    : normalizedPrefix;
  const existing =
    existingNodes && typeof existingNodes === 'object' && !Array.isArray(existingNodes)
      ? existingNodes
      : {};
  let candidate = safeBase;
  let counter = 2;

  while (
    RESERVED_KEYS.has(candidate) ||
    hasOwn(existing, candidate) ||
    extraTakenIds?.has(candidate)
  ) {
    candidate = `${safeBase}-${counter}`;
    counter += 1;
  }
  return candidate;
}

/** Computes the next deterministic sibling `order` under `parentId`. */
export function getNextSiblingOrder(
  graph: GoalGraph,
  parentId: NodeId | null,
): number {
  let maxOrder = -1;
  for (const node of Object.values(graph.nodes)) {
    if (node.parentId === parentId && typeof node.order === 'number' && Number.isFinite(node.order)) {
      maxOrder = Math.max(maxOrder, node.order);
    }
  }
  return maxOrder + 1;
}

export interface ParentCandidateOption {
  id: NodeId;
  title: string;
  kind: 'main_goal' | 'milestone';
  depth: number;
}

/**
 * Lists valid parent targets (`main_goal` and `milestone`) in pre-order traversal.
 * Task nodes are omitted because leaf tasks cannot have children in the domain model.
 */
export function getValidParentCandidates(
  graph: GoalGraph,
): ParentCandidateOption[] {
  const result: ParentCandidateOption[] = [];
  const rootId = graph.mainGoalIds[0];
  if (!rootId || !hasOwn(graph.nodes, rootId)) {
    return result;
  }

  const visited = new Set<NodeId>();
  const visit = (nodeId: NodeId, depth: number): void => {
    if (visited.has(nodeId)) {
      return;
    }
    visited.add(nodeId);

    const node = getOwnEntry(graph.nodes, nodeId);
    if (!node || (node.kind !== 'main_goal' && node.kind !== 'milestone')) {
      return;
    }

    result.push({
      id: node.id,
      title: node.title,
      kind: node.kind,
      depth,
    });

    const childContainers = Object.values(graph.nodes)
      .filter(
        (candidate) =>
          candidate.parentId === node.id &&
          (candidate.kind === 'milestone' || candidate.kind === 'main_goal'),
      )
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

    for (const child of childContainers) {
      visit(child.id, depth + 1);
    }
  };

  visit(rootId, 0);
  return result;
}

/**
 * Resolves the default parent container (`main_goal` or `milestone`) for Add Node flows:
 * returns `selectedNodeId` if it can own children, else its parent container, else the root main goal.
 */
export function resolveDefaultParentId(
  graph: GoalGraph,
  selectedNodeId: NodeId | null,
): NodeId | null {
  if (selectedNodeId && hasOwn(graph.nodes, selectedNodeId)) {
    const selected = getOwnEntry(graph.nodes, selectedNodeId);
    if (selected) {
      if (selected.kind === 'main_goal' || selected.kind === 'milestone') {
        return selected.id;
      }
      if (selected.parentId && hasOwn(graph.nodes, selected.parentId)) {
        const parent = getOwnEntry(graph.nodes, selected.parentId);
        if (parent && (parent.kind === 'main_goal' || parent.kind === 'milestone')) {
          return parent.id;
        }
      }
    }
  }

  const rootId = graph.mainGoalIds[0];
  return rootId && hasOwn(graph.nodes, rootId) ? rootId : null;
}

function collectAncestorIds(
  nodes: Readonly<Record<NodeId, GoalNode>>,
  nodeId: NodeId,
): Set<NodeId> {
  const ancestors = new Set<NodeId>();
  let current = getOwnEntry(nodes, nodeId);
  while (current && current.parentId !== null && !ancestors.has(current.parentId)) {
    ancestors.add(current.parentId);
    current = getOwnEntry(nodes, current.parentId);
  }
  return ancestors;
}

function collectDescendantIds(
  nodes: Readonly<Record<NodeId, GoalNode>>,
  rootId: NodeId,
): Set<NodeId> {
  const descendants = new Set<NodeId>();
  const queue: NodeId[] = [rootId];
  let head = 0;

  while (head < queue.length) {
    const currentId = queue[head++];
    for (const node of Object.values(nodes)) {
      if (node.parentId === currentId && !descendants.has(node.id) && node.id !== rootId) {
        descendants.add(node.id);
        queue.push(node.id);
      }
    }
  }
  return descendants;
}

/**
 * Lists same-goal nodes eligible to be shown in a prerequisite picker for `targetNodeId`.
 * Authoritative cycle/deadlock enforcement still runs inside `@tracci/goal-engine` `addPrerequisite()`.
 */
export function getPrerequisiteCandidates(
  graph: GoalGraph,
  targetNodeId: NodeId,
): GoalNode[] {
  const target = getOwnEntry(graph.nodes, targetNodeId);
  if (!target) {
    return [];
  }

  const excluded = new Set<NodeId>([
    targetNodeId,
    ...target.prerequisiteIds,
    ...collectAncestorIds(graph.nodes, targetNodeId),
    ...collectDescendantIds(graph.nodes, targetNodeId),
  ]);

  return Object.values(graph.nodes)
    .filter((node) => node.goalId === target.goalId && !excluded.has(node.id))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export interface CreateMainGoalDraft {
  title: string;
  description?: string;
  priority?: GoalPriority | null;
  deadline?: string;
  requiresApproval?: boolean;
  useStarterMilestone: boolean;
  starterMilestone?: {
    title: string;
    description?: string;
    priority?: GoalPriority | null;
    deadline?: string;
    requiresApproval?: boolean;
  };
  starterTask: {
    title: string;
    description?: string;
    priority?: GoalPriority | null;
    deadline?: string;
    requiresApproval?: boolean;
  };
}

function normalizeTitleInput(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : raw;
}

function normalizeOptionalDescription(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Preserves non-empty deadline strings verbatim so strict validation (`YYYY-MM-DD`)
 * rejects malformed/impossible dates instead of silently altering user input.
 */
function preserveNonEmptyDeadline(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  return raw.trim().length > 0 ? raw : undefined;
}

/** Converts user form state into an authoritative `CreateMainGoalInput`. */
export function buildCreateMainGoalInput(
  draft: CreateMainGoalDraft,
): CreateMainGoalInput {
  const description = normalizeOptionalDescription(draft.description);
  const deadline = preserveNonEmptyDeadline(draft.deadline);

  const taskDesc = normalizeOptionalDescription(draft.starterTask.description);
  const taskDeadline = preserveNonEmptyDeadline(draft.starterTask.deadline);

  const starterTask: CreateMainGoalInput['starterTask'] = {
    title: normalizeTitleInput(draft.starterTask.title),
    ...(taskDesc !== undefined ? { description: taskDesc } : {}),
    ...(draft.starterTask.priority ? { priority: draft.starterTask.priority } : {}),
    ...(taskDeadline !== undefined ? { deadline: taskDeadline } : {}),
    requiresApproval: draft.starterTask.requiresApproval ?? false,
  };

  let starterMilestone: CreateMainGoalInput['starterMilestone'];
  if (draft.useStarterMilestone && draft.starterMilestone) {
    const msDesc = normalizeOptionalDescription(draft.starterMilestone.description);
    const msDeadline = preserveNonEmptyDeadline(draft.starterMilestone.deadline);
    starterMilestone = {
      title: normalizeTitleInput(draft.starterMilestone.title),
      ...(msDesc !== undefined ? { description: msDesc } : {}),
      ...(draft.starterMilestone.priority
        ? { priority: draft.starterMilestone.priority }
        : {}),
      ...(msDeadline !== undefined ? { deadline: msDeadline } : {}),
      requiresApproval: draft.starterMilestone.requiresApproval ?? false,
    };
  }

  return {
    title: normalizeTitleInput(draft.title),
    ...(description !== undefined ? { description } : {}),
    ...(draft.priority ? { priority: draft.priority } : {}),
    ...(deadline !== undefined ? { deadline } : {}),
    requiresApproval: draft.requiresApproval ?? false,
    ...(starterMilestone !== undefined ? { starterMilestone } : {}),
    starterTask,
  };
}

export interface BuildTaskNodeDraft {
  parentId: NodeId;
  title: string;
  description?: string;
  priority?: GoalPriority | null;
  deadline?: string;
  isRequired: boolean;
  requiresApproval: boolean;
  prerequisiteIds?: readonly NodeId[];
}

/** Constructs a `GoalNodeInput` for adding a leaf Task under `parentId` via `addNode()`. */
export function buildTaskNodeInput(
  graph: GoalGraph,
  draft: BuildTaskNodeDraft,
): GoalNodeInput | null {
  const rootId = graph.mainGoalIds[0];
  const root = rootId ? getOwnEntry(graph.nodes, rootId) : undefined;
  if (!root) {
    return null;
  }

  const description = normalizeOptionalDescription(draft.description);
  const deadline = preserveNonEmptyDeadline(draft.deadline);
  const id = makeUniqueNodeId(`task-${slugifyIdentifier(draft.title, 'step')}`, graph.nodes);

  return {
    id,
    goalId: root.goalId,
    parentId: draft.parentId,
    kind: 'task',
    title: normalizeTitleInput(draft.title),
    ...(description !== undefined ? { description } : {}),
    ...(draft.priority ? { priority: draft.priority } : {}),
    ...(deadline !== undefined ? { deadline } : {}),
    order: getNextSiblingOrder(graph, draft.parentId),
    isRequired: draft.isRequired,
    requiresApproval: draft.requiresApproval,
    ...(draft.prerequisiteIds && draft.prerequisiteIds.length > 0
      ? { prerequisiteIds: [...draft.prerequisiteIds] }
      : {}),
  };
}

export interface BuildMilestoneSubtreeDraft {
  parentId: NodeId;
  title: string;
  description?: string;
  priority?: GoalPriority | null;
  deadline?: string;
  isRequired: boolean;
  requiresApproval: boolean;
  prerequisiteIds?: readonly NodeId[];
  starterTask: {
    title: string;
    description?: string;
    priority?: GoalPriority | null;
    deadline?: string;
    requiresApproval?: boolean;
  };
}

/**
 * Constructs a `GoalTreeInput` for adding a Milestone and its required starter Task
 * atomically via `addSubtree()`, satisfying `NO_REQUIRED_CHILDREN`.
 */
export function buildMilestoneSubtreeInput(
  graph: GoalGraph,
  draft: BuildMilestoneSubtreeDraft,
): GoalTreeInput | null {
  const rootId = graph.mainGoalIds[0];
  const root = rootId ? getOwnEntry(graph.nodes, rootId) : undefined;
  if (!root) {
    return null;
  }

  const milestoneId = makeUniqueNodeId(
    `ms-${slugifyIdentifier(draft.title, 'milestone')}`,
    graph.nodes,
  );
  const taskId = makeUniqueNodeId(
    `task-${slugifyIdentifier(draft.starterTask.title, 'step')}`,
    graph.nodes,
    new Set<NodeId>([milestoneId]),
  );

  const msDesc = normalizeOptionalDescription(draft.description);
  const msDeadline = preserveNonEmptyDeadline(draft.deadline);
  const taskDesc = normalizeOptionalDescription(draft.starterTask.description);
  const taskDeadline = preserveNonEmptyDeadline(draft.starterTask.deadline);

  return {
    id: milestoneId,
    goalId: root.goalId,
    parentId: draft.parentId,
    kind: 'milestone',
    title: normalizeTitleInput(draft.title),
    ...(msDesc !== undefined ? { description: msDesc } : {}),
    ...(draft.priority ? { priority: draft.priority } : {}),
    ...(msDeadline !== undefined ? { deadline: msDeadline } : {}),
    order: getNextSiblingOrder(graph, draft.parentId),
    isRequired: draft.isRequired,
    requiresApproval: draft.requiresApproval,
    ...(draft.prerequisiteIds && draft.prerequisiteIds.length > 0
      ? { prerequisiteIds: [...draft.prerequisiteIds] }
      : {}),
    children: [
      {
        id: taskId,
        goalId: root.goalId,
        parentId: milestoneId,
        kind: 'task',
        title: normalizeTitleInput(draft.starterTask.title),
        ...(taskDesc !== undefined ? { description: taskDesc } : {}),
        ...(draft.starterTask.priority
          ? { priority: draft.starterTask.priority }
          : {}),
        ...(taskDeadline !== undefined ? { deadline: taskDeadline } : {}),
        order: 0,
        isRequired: true,
        requiresApproval: draft.starterTask.requiresApproval ?? false,
      },
    ],
  };
}

export interface EditNodeDraft {
  title: string;
  description: string;
  priority: GoalPriority | null;
  deadline: string;
  isRequired?: boolean;
  requiresApproval: boolean;
  /** Optional non-negative integer sibling order text (ignored on main_goal roots). */
  order?: string;
}

/**
 * Parses a sibling order text input strictly into a non-negative integer,
 * returning `NaN` for invalid input so Goal Engine rejects with `INVALID_ORDER`
 * instead of silently repairing or clamping invalid values.
 */
export function parseSiblingOrderInput(raw: string): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return Number.NaN;
  }
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : Number.NaN;
}

/**
 * Builds an authoritative `UpdateNodePatch` comparing edits against `existingNode`.
 * Preserves invalid non-empty deadline/title/order strings without silent repair and
 * emits `null` when optional metadata is cleared.
 */
export function buildUpdateNodePatch(
  existingNode: GoalNode,
  draft: EditNodeDraft,
): UpdateNodePatch {
  const patch: UpdateNodePatch = {
    title: normalizeTitleInput(draft.title),
    requiresApproval: draft.requiresApproval,
  };

  const trimmedDescription = draft.description.trim();
  if (trimmedDescription.length > 0) {
    patch.description = trimmedDescription;
  } else if (existingNode.description !== undefined) {
    patch.description = null;
  }

  if (draft.priority !== null) {
    patch.priority = draft.priority;
  } else if (existingNode.priority !== undefined) {
    patch.priority = null;
  }

  const preservedDeadline = preserveNonEmptyDeadline(draft.deadline);
  if (preservedDeadline !== undefined) {
    patch.deadline = preservedDeadline;
  } else if (existingNode.deadline !== undefined) {
    patch.deadline = null;
  }

  if (existingNode.kind !== 'main_goal') {
    if (draft.isRequired !== undefined) {
      patch.isRequired = draft.isRequired;
    }
    if (draft.order !== undefined && draft.order.trim() !== String(existingNode.order)) {
      patch.order = parseSiblingOrderInput(draft.order);
    }
  }

  return patch;
}

function getSafeGraphNodes(
  graph?: GoalGraph,
): Readonly<Record<NodeId, GoalNode>> | null {
  if (!graph || typeof graph !== 'object' || Array.isArray(graph)) {
    return null;
  }
  const nodes = (graph as { nodes?: unknown }).nodes;
  if (!nodes || typeof nodes !== 'object' || Array.isArray(nodes)) {
    return null;
  }
  return nodes as Readonly<Record<NodeId, GoalNode>>;
}

export interface FailureFormattingOptions {
  prefixLabels?: {
    mainGoal?: string;
    milestone?: string;
    task?: string;
  };
}

function resolveFieldSubject(
  nodeId: unknown,
  graphNodes: Readonly<Record<NodeId, GoalNode>> | null,
  options?: FailureFormattingOptions,
): string | null {
  if (typeof nodeId !== 'string' || nodeId.trim().length === 0) {
    return null;
  }

  if (graphNodes && hasOwn(graphNodes, nodeId)) {
    const node = getOwnEntry(graphNodes, nodeId);
    if (node) {
      const kindLabel =
        node.kind === 'main_goal'
          ? 'Main Goal'
          : node.kind === 'milestone'
            ? 'Milestone'
            : 'Task';
      return typeof node.title === 'string' && node.title.trim().length > 0
        ? `${kindLabel} "${node.title}"`
        : kindLabel;
    }
  }

  if (nodeId.startsWith('mg-')) {
    return options?.prefixLabels?.mainGoal ?? 'Main Goal';
  }
  if (nodeId.startsWith('ms-')) {
    return options?.prefixLabels?.milestone ?? 'Starter Milestone';
  }
  if (nodeId.startsWith('task-')) {
    return options?.prefixLabels?.task ?? 'Starter Task';
  }
  return null;
}

/**
 * Formats an engine, validation, or repository error into a readable UI message,
 * resolving cycle/deadlock `cyclePath` IDs to node titles when `graph` is provided
 * and falling back safely on missing graphs or malformed inputs without throwing.
 */
export function formatEngineFailureMessage(
  failure: {
    error?: Pick<EngineError, 'code' | 'message'> & { nodeId?: NodeId };
    issues?: readonly ValidationIssue[];
  },
  graph?: GoalGraph,
  options?: FailureFormattingOptions,
): string {
  const primaryIssue = Array.isArray(failure?.issues) ? failure.issues[0] : undefined;
  const code = primaryIssue?.code ?? failure?.error?.code ?? 'UNKNOWN_ERROR';
  const fallbackMessage =
    primaryIssue?.message ?? failure?.error?.message ?? 'Operation failed.';
  const graphNodes = getSafeGraphNodes(graph);
  const rawCyclePath = primaryIssue?.cyclePath;

  if (
    Array.isArray(rawCyclePath) &&
    rawCyclePath.length > 0 &&
    (code === 'HIERARCHY_DEPENDENCY_DEADLOCK' || code === 'CIRCULAR_DEPENDENCY')
  ) {
    const labels = rawCyclePath.map((id) => {
      if (typeof id !== 'string') {
        return String(id);
      }
      if (graphNodes && hasOwn(graphNodes, id)) {
        const entry = getOwnEntry(graphNodes, id);
        if (entry && typeof entry.title === 'string' && entry.title.length > 0) {
          return `"${entry.title}"`;
        }
      }
      return id;
    });
    const pathText = labels.join(' → ');
    return code === 'HIERARCHY_DEPENDENCY_DEADLOCK'
      ? `Hierarchy deadlock detected: ${pathText}. A parent branch cannot depend on one of its descendants.`
      : `Circular dependency detected: ${pathText}.`;
  }

  const targetNodeId = primaryIssue?.nodeId ?? failure?.error?.nodeId;
  const subject = resolveFieldSubject(targetNodeId, graphNodes, options);

  switch (code) {
    case 'EMPTY_TITLE':
      return subject
        ? `${subject} title is required.`
        : 'A non-empty title is required.';
    case 'INVALID_DEADLINE':
      return subject
        ? `${subject} deadline must be a valid calendar date formatted strictly as YYYY-MM-DD.`
        : 'Deadline must be a valid calendar date formatted strictly as YYYY-MM-DD.';
    case 'INVALID_PRIORITY':
      return subject
        ? `${subject} priority must be Low, Medium, High, or Critical.`
        : 'Priority must be Low, Medium, High, or Critical.';
    case 'INVALID_ORDER':
      return subject
        ? `${subject} sibling order must be a valid integer (0 or greater).`
        : 'Sibling order must be a valid integer (0 or greater).';
    case 'NO_REQUIRED_CHILDREN':
      return 'Every Main Goal and Milestone must keep at least one required child step.';
    case 'EMPTY_PARENT_GOAL':
      return 'Parent Goals and Milestones cannot be left without child nodes.';
    case 'LEAF_NODE_CANNOT_HAVE_CHILDREN':
      return 'Tasks cannot contain subtasks directly. Add a Milestone branch instead.';
    case 'INVALID_APPROVAL_STATE':
      return 'Approval cannot be disabled while a node is Submitted, Approved, or Rejected.';
    case 'NODE_HAS_CHILDREN':
      return 'This branch has nested steps. Confirm cascade deletion to remove the branch and its descendants.';
    case 'NODE_IS_PREREQUISITE':
      return 'Other steps depend on this node as a prerequisite. Confirm detachment before deleting.';
    case 'INVALID_PREREQUISITE_STATE':
      return 'An incomplete prerequisite can only be attached to a Locked or Available node.';
    default:
      return fallbackMessage;
  }
}

export interface DeletionImpactNodeRef {
  id: NodeId;
  title: string;
  kind: GoalNode['kind'];
}

export interface DeletionImpactPreview {
  impact: NodeDeletionImpact;
  targetNode: GoalNode | null;
  descendants: readonly DeletionImpactNodeRef[];
  dependents: readonly DeletionImpactNodeRef[];
  hasCascadeOrDetachImpact: boolean;
  explanation: string;
}

/**
 * Resolves `analyzeNodeDeletion()` impact IDs into readable node titles and
 * plain-language invariant explanations without duplicating engine deletion rules.
 */
export function describeNodeDeletionImpact(
  graph: GoalGraph,
  nodeId: NodeId,
): DeletionImpactPreview {
  const impact = analyzeNodeDeletion(graph, nodeId);
  const graphNodes = getSafeGraphNodes(graph);
  const targetNode =
    graphNodes && typeof nodeId === 'string' && hasOwn(graphNodes, nodeId)
      ? getOwnEntry(graphNodes, nodeId) ?? null
      : null;

  const mapNodeRef = (id: NodeId): DeletionImpactNodeRef => {
    const entry =
      graphNodes && hasOwn(graphNodes, id)
        ? getOwnEntry(graphNodes, id)
        : undefined;
    return {
      id,
      title: entry?.title ?? id,
      kind: entry?.kind ?? 'task',
    };
  };

  const descendants = impact.descendantIds.map(mapNodeRef);
  const dependents = impact.dependentNodeIds.map(mapNodeRef);
  const hasCascadeOrDetachImpact =
    descendants.length > 0 || dependents.length > 0;

  let explanation: string;
  if (!impact.exists) {
    explanation = 'Target node could not be found in this Goal Tree.';
  } else if (impact.blockedReasonCode === 'EMPTY_WORKSPACE') {
    explanation =
      'Deleting this Main Goal permanently erases the entire Goal Tree from your workspace.';
  } else if (impact.blockedReasonCode === 'EMPTY_PARENT_GOAL') {
    explanation =
      'Cannot delete the sole child of a Goal or Milestone. Add another step first or delete the parent branch instead.';
  } else if (impact.blockedReasonCode === 'NO_REQUIRED_CHILDREN') {
    explanation =
      'Cannot delete the only required child of its parent. Mark another sibling as Required first, or delete the parent branch instead.';
  } else if (hasCascadeOrDetachImpact) {
    const parts: string[] = [];
    if (descendants.length > 0) {
      parts.push(
        `${descendants.length} nested child node${descendants.length === 1 ? '' : 's'} will be permanently removed`,
      );
    }
    if (dependents.length > 0) {
      parts.push(
        `prerequisite links on ${dependents.length} dependent node${dependents.length === 1 ? '' : 's'} will be detached`,
      );
    }
    explanation = `${parts.join(' and ')}. Deleted items and any saved rejection history inside them cannot be recovered.`;
  } else {
    explanation =
      'This item will be permanently removed along with any saved rejection history on it.';
  }

  return {
    impact,
    targetNode,
    descendants,
    dependents,
    hasCascadeOrDetachImpact,
    explanation,
  };
}
