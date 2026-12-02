import { calculateNodeProgress } from '@tracci/goal-engine';
import type {
  GoalGraph,
  GoalId,
  GoalNodeKind,
  GoalNodeStatus,
  GoalPriority,
  NodeId,
} from '@tracci/shared-types';

export type ScheduleBucket = 'overdue' | 'due_today' | 'upcoming' | 'later' | 'completed';

export interface ScheduleNodeItem {
  goalId: GoalId;
  goalTitle: string;
  nodeId: NodeId;
  title: string;
  kind: GoalNodeKind;
  status: GoalNodeStatus;
  priority?: GoalPriority;
  deadline: string;
  isRequired: boolean;
  bucket: ScheduleBucket;
  daysFromToday: number;
}

export interface WorkspaceScheduleSummary {
  referenceDate: string;
  overdue: ScheduleNodeItem[];
  dueToday: ScheduleNodeItem[];
  upcoming: ScheduleNodeItem[];
  later: ScheduleNodeItem[];
  completed: ScheduleNodeItem[];
  undatedIncompleteCount: number;
}

export interface WorkspaceAnalyticsSummary {
  totalMainGoals: number;
  completedMainGoals: number;
  totalMilestones: number;
  completedMilestones: number;
  totalTasks: number;
  completedTasks: number;
  requiredTasks: number;
  completedRequiredTasks: number;
  optionalTasks: number;
  approvalGatedNodes: number;
  rejectedCountTotal: number;
  averageMainGoalProgressPct: number;
  statusCounts: Record<GoalNodeStatus, number>;
  priorityCounts: Record<GoalPriority | 'none', number>;
}

export interface ReviewQueueItem {
  goalId: GoalId;
  goalTitle: string;
  nodeId: NodeId;
  title: string;
  kind: GoalNodeKind;
  status: GoalNodeStatus;
  requiresApproval: boolean;
  rejectionReason?: string;
  rejectionHistory: readonly string[];
}

function toIsoDateOnly(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffCalendarDays(targetIso: string, refIso: string): number {
  const [ty, tm, td] = targetIso.split('-').map(Number);
  const [ry, rm, rd] = refIso.split('-').map(Number);
  const targetMs = Date.UTC(ty, tm - 1, td);
  const refMs = Date.UTC(ry, rm - 1, rd);
  return Math.round((targetMs - refMs) / 86_400_000);
}

/**
 * Computes deadline-based schedule buckets strictly from nodes that have valid deadlines.
 * Never fabricates calendar events or auto-completes overdue items.
 */
export function deriveWorkspaceSchedule(
  goalOrder: readonly GoalId[],
  goalsById: Readonly<Record<GoalId, GoalGraph>>,
  referenceDateIso: string = toIsoDateOnly(new Date()),
): WorkspaceScheduleSummary {
  const overdue: ScheduleNodeItem[] = [];
  const dueToday: ScheduleNodeItem[] = [];
  const upcoming: ScheduleNodeItem[] = [];
  const later: ScheduleNodeItem[] = [];
  const completed: ScheduleNodeItem[] = [];
  let undatedIncompleteCount = 0;

  for (const goalId of goalOrder) {
    if (!Object.hasOwn(goalsById, goalId)) continue;
    const graph = goalsById[goalId];
    const rootId = graph.mainGoalIds[0];
    const root = rootId && Object.hasOwn(graph.nodes, rootId) ? graph.nodes[rootId] : null;
    const goalTitle = root?.title ?? goalId;

    for (const node of Object.values(graph.nodes)) {
      if (!node.deadline) {
        if (node.status !== 'completed') {
          undatedIncompleteCount += 1;
        }
        continue;
      }

      const delta = diffCalendarDays(node.deadline, referenceDateIso);
      const bucket: ScheduleBucket =
        node.status === 'completed'
          ? 'completed'
          : delta < 0
            ? 'overdue'
            : delta === 0
              ? 'due_today'
              : delta <= 7
                ? 'upcoming'
                : 'later';

      const entry: ScheduleNodeItem = {
        goalId,
        goalTitle,
        nodeId: node.id,
        title: node.title,
        kind: node.kind,
        status: node.status,
        ...(node.priority ? { priority: node.priority } : {}),
        deadline: node.deadline,
        isRequired: node.isRequired,
        bucket,
        daysFromToday: delta,
      };

      if (bucket === 'overdue') overdue.push(entry);
      else if (bucket === 'due_today') dueToday.push(entry);
      else if (bucket === 'upcoming') upcoming.push(entry);
      else if (bucket === 'later') later.push(entry);
      else completed.push(entry);
    }
  }

  const sortByDeadline = (a: ScheduleNodeItem, b: ScheduleNodeItem) =>
    a.deadline.localeCompare(b.deadline) || a.goalTitle.localeCompare(b.goalTitle) || a.title.localeCompare(b.title);

  overdue.sort(sortByDeadline);
  dueToday.sort(sortByDeadline);
  upcoming.sort(sortByDeadline);
  later.sort(sortByDeadline);
  completed.sort(sortByDeadline);

  return {
    referenceDate: referenceDateIso,
    overdue,
    dueToday,
    upcoming,
    later,
    completed,
    undatedIncompleteCount,
  };
}

/**
 * Computes factual workspace telemetry directly from persisted GoalGraphs.
 */
export function deriveWorkspaceAnalytics(
  goalOrder: readonly GoalId[],
  goalsById: Readonly<Record<GoalId, GoalGraph>>,
): WorkspaceAnalyticsSummary {
  const statusCounts: Record<GoalNodeStatus, number> = {
    locked: 0,
    available: 0,
    in_progress: 0,
    submitted: 0,
    approved: 0,
    rejected: 0,
    completed: 0,
  };
  const priorityCounts: Record<GoalPriority | 'none', number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    none: 0,
  };

  let totalMainGoals = 0;
  let completedMainGoals = 0;
  let totalMilestones = 0;
  let completedMilestones = 0;
  let totalTasks = 0;
  let completedTasks = 0;
  let requiredTasks = 0;
  let completedRequiredTasks = 0;
  let optionalTasks = 0;
  let approvalGatedNodes = 0;
  let rejectedCountTotal = 0;
  let pctSum = 0;

  for (const goalId of goalOrder) {
    if (!Object.hasOwn(goalsById, goalId)) continue;
    const graph = goalsById[goalId];
    const rootId = graph.mainGoalIds[0];
    if (rootId && Object.hasOwn(graph.nodes, rootId)) {
      totalMainGoals += 1;
      const root = graph.nodes[rootId];
      if (root.status === 'completed') completedMainGoals += 1;
      pctSum += calculateNodeProgress(graph, rootId).percentage;
    }

    for (const node of Object.values(graph.nodes)) {
      statusCounts[node.status] += 1;
      priorityCounts[node.priority ?? 'none'] += 1;
      if (node.requiresApproval) approvalGatedNodes += 1;
      if (Array.isArray(node.rejectionHistory)) {
        rejectedCountTotal += node.rejectionHistory.length;
      }

      if (node.kind === 'milestone') {
        totalMilestones += 1;
        if (node.status === 'completed') completedMilestones += 1;
      } else if (node.kind === 'task') {
        totalTasks += 1;
        if (node.status === 'completed') completedTasks += 1;
        if (node.isRequired) {
          requiredTasks += 1;
          if (node.status === 'completed') completedRequiredTasks += 1;
        } else {
          optionalTasks += 1;
        }
      }
    }
  }

  return {
    totalMainGoals,
    completedMainGoals,
    totalMilestones,
    completedMilestones,
    totalTasks,
    completedTasks,
    requiredTasks,
    completedRequiredTasks,
    optionalTasks,
    approvalGatedNodes,
    rejectedCountTotal,
    averageMainGoalProgressPct: totalMainGoals > 0 ? Math.round(pctSum / totalMainGoals) : 0,
    statusCounts,
    priorityCounts,
  };
}

/**
 * Lists approval-relevant nodes (`submitted`, `approved`, `rejected`, or any node with saved rejection history).
 */
export function deriveReviewQueue(
  goalOrder: readonly GoalId[],
  goalsById: Readonly<Record<GoalId, GoalGraph>>,
): ReviewQueueItem[] {
  const items: ReviewQueueItem[] = [];
  for (const goalId of goalOrder) {
    if (!Object.hasOwn(goalsById, goalId)) continue;
    const graph = goalsById[goalId];
    const rootId = graph.mainGoalIds[0];
    const goalTitle =
      rootId && Object.hasOwn(graph.nodes, rootId) ? graph.nodes[rootId].title : goalId;

    for (const node of Object.values(graph.nodes)) {
      const history = Array.isArray(node.rejectionHistory) ? node.rejectionHistory : [];
      if (
        node.status === 'submitted' ||
        node.status === 'approved' ||
        node.status === 'rejected' ||
        history.length > 0
      ) {
        items.push({
          goalId,
          goalTitle,
          nodeId: node.id,
          title: node.title,
          kind: node.kind,
          status: node.status,
          requiresApproval: node.requiresApproval,
          ...(node.rejectionReason ? { rejectionReason: node.rejectionReason } : {}),
          rejectionHistory: history,
        });
      }
    }
  }
  return items;
}
