/** Identifies a complete goal tree. */
export type GoalId = string;

/** Identifies an individual node inside a goal tree. */
export type NodeId = string;

/** Lifecycle statuses for goal nodes across execution and review. */
export type GoalNodeStatus =
  | 'locked'
  | 'available'
  | 'in_progress'
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'completed';

/** Structural role of a node within a goal tree. */
export type GoalNodeKind = 'main_goal' | 'milestone' | 'task';

/** Optional user-assigned priority level for a goal or task node. */
export type GoalPriority = 'low' | 'medium' | 'high' | 'critical';

/** Derived bottom-up progress breakdown for a node. */
export interface GoalProgress {
  /** Normalized progress in [0, 1], computed from required children only. */
  ratio: number;
  /** Integer percentage in [0, 100] derived from ratio. */
  percentage: number;
  completedRequiredChildren: number;
  totalRequiredChildren: number;
}

/** Canonical goal node entity stored in a normalized GoalGraph. */
export interface GoalNode {
  id: NodeId;
  goalId: GoalId;
  parentId: NodeId | null;
  kind: GoalNodeKind;
  title: string;
  description?: string;
  priority?: GoalPriority;
  /** Optional target deadline formatted strictly as YYYY-MM-DD. */
  deadline?: string;
  /** Sibling sort order (or display order among independent main_goal roots). */
  order: number;
  status: GoalNodeStatus;
  /** ALL prerequisite nodes must be completed before this node unlocks. */
  prerequisiteIds: readonly NodeId[];
  /** Whether completion requires submitted -> approved -> completed. */
  requiresApproval: boolean;
  /** Whether parent completion depends on this child completing. */
  isRequired: boolean;
  /** Bottom-up computed progress in [0, 1]; never manually assigned. */
  progress: number;
  /** Most recent rejection reason, preserved across recovery. */
  rejectionReason?: string;
  /** Chronological rejection reasons preserved across recovery. */
  rejectionHistory?: readonly string[];
}

/** Recursive goal tree representation used for hierarchical traversal/rendering. */
export interface GoalTreeNode extends GoalNode {
  children: readonly GoalTreeNode[];
}

/** Normalized graph store supporting O(1) node lookup and cross-branch prerequisites. */
export interface GoalGraph {
  /** Ordered root NodeIds of independent main_goal trees. */
  mainGoalIds: readonly NodeId[];
  nodes: Readonly<Record<NodeId, GoalNode>>;
}

/** Node input accepted when constructing or adding nodes (progress cannot be set manually). */
export interface GoalNodeInput {
  id: NodeId;
  goalId: GoalId;
  parentId: NodeId | null;
  kind: GoalNodeKind;
  title: string;
  description?: string;
  priority?: GoalPriority;
  /** Optional target deadline formatted strictly as YYYY-MM-DD. */
  deadline?: string;
  order: number;
  status?: GoalNodeStatus;
  prerequisiteIds?: readonly NodeId[];
  requiresApproval?: boolean;
  isRequired?: boolean;
}

/** Recursive input tree used by createGoalGraph and addSubtree. */
export interface GoalTreeInput extends GoalNodeInput {
  children?: readonly GoalTreeInput[];
}

/** Minimal summary shape shared with lightweight UI views. */
export interface GoalNodeSummary {
  id: NodeId;
  goalId: GoalId;
  title: string;
  status: GoalNodeStatus;
}

export type ValidationSeverity = 'error' | 'warning';

export type ValidationCode =
  | 'INVALID_ID'
  | 'EMPTY_TITLE'
  | 'EMPTY_WORKSPACE'
  | 'EMPTY_PARENT_GOAL'
  | 'NO_REQUIRED_CHILDREN'
  | 'TASK_CANNOT_BE_ROOT'
  | 'LEAF_NODE_CANNOT_HAVE_CHILDREN'
  | 'NON_MAIN_GOAL_ROOT'
  | 'MISSING_MAIN_GOAL_REF'
  | 'DUPLICATE_MAIN_GOAL_ID'
  | 'DUPLICATE_MAIN_GOAL_ORDER'
  | 'DUPLICATE_GOAL_TREE_ID'
  | 'MISSING_PARENT'
  | 'GOAL_ID_MISMATCH'
  | 'PARENT_CYCLE'
  | 'MISSING_PREREQUISITE'
  | 'SELF_PREREQUISITE'
  | 'DUPLICATE_PREREQUISITE'
  | 'CIRCULAR_DEPENDENCY'
  | 'HIERARCHY_DEPENDENCY_DEADLOCK'
  | 'CROSS_GOAL_DEPENDENCY'
  // Retained in ValidationCode for public API compatibility; superseded in Phase 1A/1B.
  | 'CROSS_GOAL_BACKWARD_DEPENDENCY'
  | 'MULTIPLE_ACTIVE_MAIN_GOALS'
  | 'SEQUENTIAL_MAIN_GOAL_VIOLATION'
  | 'LOCKED_NODE_IN_INVALID_STATE'
  | 'EMPTY_GOAL_COMPLETED'
  | 'INCOMPLETE_REQUIRED_CHILDREN'
  | 'UNAPPROVED_COMPLETION'
  | 'INVALID_TRANSITION'
  | 'REJECTION_REASON_REQUIRED'
  | 'INVALID_GRAPH'
  | 'INVALID_NODE'
  | 'INVALID_NODE_KIND'
  | 'INVALID_NODE_STATUS'
  | 'INVALID_ORDER'
  | 'INVALID_NODE_FLAG'
  | 'INVALID_PREREQUISITE_LIST'
  | 'INVALID_HIERARCHY'
  | 'INVALID_APPROVAL_STATE'
  | 'INVALID_PROGRESS'
  | 'INVALID_REJECTION_METADATA'
  | 'INVALID_PRIORITY'
  | 'INVALID_DEADLINE'
  | 'NODE_HAS_CHILDREN'
  | 'NODE_IS_PREREQUISITE';

export interface ValidationIssue {
  code: ValidationCode;
  severity: ValidationSeverity;
  message: string;
  nodeId?: NodeId;
  goalId?: GoalId;
  cyclePath?: readonly NodeId[];
}

export interface ValidationResult {
  valid: boolean;
  issues: readonly ValidationIssue[];
}

export type EngineAction =
  | 'start'
  | 'submit'
  | 'approve'
  | 'reject'
  | 'complete'
  | 'reopen';

export interface EngineError {
  code: string;
  message: string;
  nodeId?: NodeId;
}

export type EngineActionResult =
  | { ok: true; graph: GoalGraph }
  | { ok: false; error: EngineError; issues?: readonly ValidationIssue[] };
