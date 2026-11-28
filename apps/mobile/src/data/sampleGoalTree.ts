import {
  approveNode,
  completeNode,
  createGoalGraph,
  rejectNode,
  reopenNode,
  startNode,
  submitNode,
} from '@tracci/goal-engine';
import type {
  EngineAction,
  EngineActionResult,
  GoalGraph,
  GoalId,
  GoalNodeStatus,
  GoalTreeInput,
  NodeId,
} from '@tracci/shared-types';
import { validateGoalGraph, validateNodeTransition } from '@tracci/validation';

export const SAMPLE_GOAL_ID: GoalId = 'goal-tracci-core';
export const SAMPLE_MAIN_GOAL_NODE_ID: NodeId = 'mg-launch';

const LIFECYCLE_ACTIONS: readonly EngineAction[] = [
  'start',
  'submit',
  'approve',
  'reject',
  'complete',
  'reopen',
];

function applyStep(result: EngineActionResult, stepName: string): GoalGraph {
  if (!result.ok) {
    throw new Error(
      `Sample tree step "${stepName}" failed [${result.error.code}]: ${result.error.message}`,
    );
  }
  return result.graph;
}

/** Returns the initial recursive tree blueprint used to build the prototype graph. */
export function getSampleGoalTreeBlueprint(): readonly GoalTreeInput[] {
  return [
    {
      id: SAMPLE_MAIN_GOAL_NODE_ID,
      goalId: SAMPLE_GOAL_ID,
      parentId: null,
      kind: 'main_goal',
      title: 'Launch TRACCI Command Core',
      description: 'Primary v1 milestone tree spanning engine, execution, and canvas.',
      order: 0,
      children: [
        {
          id: 'ms-architecture',
          goalId: SAMPLE_GOAL_ID,
          parentId: SAMPLE_MAIN_GOAL_NODE_ID,
          kind: 'milestone',
          title: 'System Architecture',
          description: 'Foundational types and deterministic horizontal layout.',
          order: 0,
          children: [
            {
              id: 't-types',
              goalId: SAMPLE_GOAL_ID,
              parentId: 'ms-architecture',
              kind: 'task',
              title: 'Domain Types & Contracts',
              order: 0,
            },
            {
              id: 't-layout',
              goalId: SAMPLE_GOAL_ID,
              parentId: 'ms-architecture',
              kind: 'task',
              title: 'Horizontal Layout Engine',
              order: 1,
            },
          ],
        },
        {
          id: 'ms-execution',
          goalId: SAMPLE_GOAL_ID,
          parentId: SAMPLE_MAIN_GOAL_NODE_ID,
          kind: 'milestone',
          title: 'Execution Pipeline',
          description: 'Skia rendering, gestures, and approval verification flow.',
          order: 1,
          children: [
            {
              id: 't-canvas-render',
              goalId: SAMPLE_GOAL_ID,
              parentId: 'ms-execution',
              kind: 'task',
              title: 'Skia Canvas Renderer',
              order: 0,
            },
            {
              id: 't-gesture-cam',
              goalId: SAMPLE_GOAL_ID,
              parentId: 'ms-execution',
              kind: 'task',
              title: 'Pan & Pinch Camera',
              order: 1,
              requiresApproval: true,
            },
            {
              id: 't-node-inspector',
              goalId: SAMPLE_GOAL_ID,
              parentId: 'ms-execution',
              kind: 'task',
              title: 'Node Action Inspector',
              order: 2,
              requiresApproval: true,
            },
            {
              id: 't-perf-audit',
              goalId: SAMPLE_GOAL_ID,
              parentId: 'ms-execution',
              kind: 'task',
              title: 'Frame Budget Benchmark',
              order: 3,
              requiresApproval: true,
            },
            {
              id: 't-telemetry-opt',
              goalId: SAMPLE_GOAL_ID,
              parentId: 'ms-execution',
              kind: 'task',
              title: 'Optional Debug Overlay',
              order: 4,
              isRequired: false,
            },
          ],
        },
        {
          id: 'ms-experience',
          goalId: SAMPLE_GOAL_ID,
          parentId: SAMPLE_MAIN_GOAL_NODE_ID,
          kind: 'milestone',
          title: 'Command Interface',
          description: 'Visual hierarchy, tokens, and Skia label typography.',
          order: 2,
          children: [
            {
              id: 't-status-tokens',
              goalId: SAMPLE_GOAL_ID,
              parentId: 'ms-experience',
              kind: 'task',
              title: 'TRACCI Status Palette',
              order: 0,
            },
            {
              id: 'ms-typography',
              goalId: SAMPLE_GOAL_ID,
              parentId: 'ms-experience',
              kind: 'milestone',
              title: 'Skia Typography',
              order: 1,
              children: [
                {
                  id: 't-font-bundle',
                  goalId: SAMPLE_GOAL_ID,
                  parentId: 'ms-typography',
                  kind: 'task',
                  title: 'Bundle Sans-Serif Font',
                  order: 0,
                },
                {
                  id: 't-label-fit',
                  goalId: SAMPLE_GOAL_ID,
                  parentId: 'ms-typography',
                  kind: 'task',
                  title: 'Label Truncation Rules',
                  order: 1,
                  prerequisiteIds: ['t-font-bundle'],
                },
              ],
            },
          ],
        },
        {
          id: 't-release-gate',
          goalId: SAMPLE_GOAL_ID,
          parentId: SAMPLE_MAIN_GOAL_NODE_ID,
          kind: 'task',
          title: 'Production Release Gate',
          description: 'Final sign-off after all three parallel branches complete.',
          order: 3,
          requiresApproval: true,
          prerequisiteIds: ['ms-architecture', 'ms-execution', 'ms-experience'],
        },
      ],
    },
  ];
}

/**
 * Builds the prototype GoalGraph exclusively through valid Goal Engine API calls
 * so all 7 GoalNodeStatus values are represented legally.
 */
export function createSampleGoalGraph(): GoalGraph {
  let graph = applyStep(
    createGoalGraph(getSampleGoalTreeBlueprint()),
    'createGoalGraph',
  );

  // Branch 1 -> auto-completes ms-architecture once both required tasks complete.
  graph = applyStep(startNode(graph, 't-types'), 'start t-types');
  graph = applyStep(completeNode(graph, 't-types'), 'complete t-types');
  graph = applyStep(startNode(graph, 't-layout'), 'start t-layout');
  graph = applyStep(completeNode(graph, 't-layout'), 'complete t-layout');

  // Branch 2 -> leaves tasks in in_progress, submitted, approved, and rejected.
  graph = applyStep(startNode(graph, 't-canvas-render'), 'start t-canvas-render');

  graph = applyStep(startNode(graph, 't-gesture-cam'), 'start t-gesture-cam');
  graph = applyStep(submitNode(graph, 't-gesture-cam'), 'submit t-gesture-cam');

  graph = applyStep(startNode(graph, 't-node-inspector'), 'start t-node-inspector');
  graph = applyStep(submitNode(graph, 't-node-inspector'), 'submit t-node-inspector');
  graph = applyStep(approveNode(graph, 't-node-inspector'), 'approve t-node-inspector');

  graph = applyStep(startNode(graph, 't-perf-audit'), 'start t-perf-audit');
  graph = applyStep(submitNode(graph, 't-perf-audit'), 'submit t-perf-audit');
  graph = applyStep(
    rejectNode(graph, 't-perf-audit', 'Capture 120fps Android trace before sign-off'),
    'reject t-perf-audit',
  );

  const validation = validateGoalGraph(graph);
  if (!validation.valid) {
    throw new Error(
      `Generated sample goal graph failed validation: ${validation.issues.map((i) => i.message).join('; ')}`,
    );
  }

  return graph;
}

/** Returns an empty GoalGraph for exercising the Goal Tree empty state. */
export function createEmptyGoalGraph(): GoalGraph {
  return { mainGoalIds: [], nodes: {} };
}

/**
 * Returns only the lifecycle actions permitted by @tracci/validation
 * for `nodeId`'s current state.
 */
export function getValidNodeActions(
  graph: GoalGraph,
  nodeId: NodeId,
): readonly EngineAction[] {
  const node = graph.nodes[nodeId];
  if (!node) return [];

  return LIFECYCLE_ACTIONS.filter((action) => {
    // Reopen is redundant while already in_progress.
    if (action === 'reopen' && node.status === 'in_progress') {
      return false;
    }
    return validateNodeTransition(graph, nodeId, action).valid;
  });
}

/**
 * Executes a Goal Engine lifecycle transition for `nodeId` immutably.
 * Enforces a non-empty reason for `reject` actions before calling `rejectNode`.
 */
export function executeGoalEngineAction(
  graph: GoalGraph,
  nodeId: NodeId,
  action: EngineAction,
  rejectionReason?: string,
): EngineActionResult {
  switch (action) {
    case 'start':
      return startNode(graph, nodeId);
    case 'submit':
      return submitNode(graph, nodeId);
    case 'approve':
      return approveNode(graph, nodeId);
    case 'reject': {
      const trimmed = rejectionReason?.trim() ?? '';
      if (trimmed.length === 0) {
        return {
          ok: false,
          error: {
            code: 'REJECTION_REASON_REQUIRED',
            message: 'A non-empty rejection reason is required.',
            nodeId,
          },
        };
      }
      return rejectNode(graph, nodeId, trimmed);
    }
    case 'complete':
      return completeNode(graph, nodeId);
    case 'reopen':
      return reopenNode(graph, nodeId);
  }
}

/** Counts nodes in `graph` across every GoalNodeStatus. */
export function getStatusCounts(
  graph: GoalGraph,
): Record<GoalNodeStatus, number> {
  const counts: Record<GoalNodeStatus, number> = {
    locked: 0,
    available: 0,
    in_progress: 0,
    submitted: 0,
    approved: 0,
    rejected: 0,
    completed: 0,
  };

  for (const node of Object.values(graph.nodes)) {
    counts[node.status] += 1;
  }
  return counts;
}
