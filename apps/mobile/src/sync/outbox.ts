import type { DeleteNodeOptions, UpdateNodePatch } from '@tracci/goal-engine';
import type {
  EngineAction,
  GoalId,
  GoalNodeInput,
  GoalTreeInput,
  NodeId,
} from '@tracci/shared-types';
import type { CreateMainGoalInput } from '../state/workspaceStore.ts';
import type { AsyncKeyValueDriver } from '../storage/goalRepository.ts';

export type PendingMutation =
  | {
      id: string;
      idempotencyKey: string;
      goalId: GoalId;
      expectedRevision?: number;
      createdAt: string;
      kind: 'create_main_goal';
      input: CreateMainGoalInput;
    }
  | {
      id: string;
      idempotencyKey: string;
      goalId: GoalId;
      expectedRevision?: number;
      createdAt: string;
      kind: 'seed_demo_goal';
    }
  | {
      id: string;
      idempotencyKey: string;
      goalId: GoalId;
      expectedRevision?: number;
      createdAt: string;
      kind: 'delete_main_goal';
    }
  | {
      id: string;
      idempotencyKey: string;
      goalId: GoalId;
      expectedRevision?: number;
      createdAt: string;
      kind: 'add_node';
      input: GoalNodeInput;
    }
  | {
      id: string;
      idempotencyKey: string;
      goalId: GoalId;
      expectedRevision?: number;
      createdAt: string;
      kind: 'add_subtree';
      parentId: NodeId;
      subtree: GoalTreeInput;
    }
  | {
      id: string;
      idempotencyKey: string;
      goalId: GoalId;
      expectedRevision?: number;
      createdAt: string;
      kind: 'update_node';
      nodeId: NodeId;
      patch: UpdateNodePatch;
    }
  | {
      id: string;
      idempotencyKey: string;
      goalId: GoalId;
      expectedRevision?: number;
      createdAt: string;
      kind: 'delete_node';
      nodeId: NodeId;
      options: DeleteNodeOptions;
    }
  | {
      id: string;
      idempotencyKey: string;
      goalId: GoalId;
      expectedRevision?: number;
      createdAt: string;
      kind: 'add_prerequisite';
      nodeId: NodeId;
      prerequisiteId: NodeId;
    }
  | {
      id: string;
      idempotencyKey: string;
      goalId: GoalId;
      expectedRevision?: number;
      createdAt: string;
      kind: 'remove_prerequisite';
      nodeId: NodeId;
      prerequisiteId: NodeId;
    }
  | {
      id: string;
      idempotencyKey: string;
      goalId: GoalId;
      expectedRevision?: number;
      createdAt: string;
      kind: 'execute_action';
      nodeId: NodeId;
      action: EngineAction;
      rejectionReason?: string;
    };

export function createMutationId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `mut-${Date.now().toString(36)}-${rand}`;
}

export async function readOutboxQueue(
  driver: AsyncKeyValueDriver | null,
  storageKey: string,
): Promise<PendingMutation[]> {
  if (!driver) return [];
  try {
    const raw = await driver.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingMutation[]) : [];
  } catch {
    return [];
  }
}

export async function writeOutboxQueue(
  driver: AsyncKeyValueDriver | null,
  storageKey: string,
  queue: readonly PendingMutation[],
): Promise<void> {
  if (!driver) return;
  if (queue.length === 0) {
    await driver.removeItem(storageKey);
    return;
  }
  await driver.setItem(storageKey, JSON.stringify(queue));
}

export async function readGoalRevisions(
  driver: AsyncKeyValueDriver | null,
  storageKey: string,
): Promise<Record<GoalId, number>> {
  if (!driver) return {};
  try {
    const raw = await driver.getItem(storageKey);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<GoalId, number>;
  } catch {
    return {};
  }
}

export async function writeGoalRevisions(
  driver: AsyncKeyValueDriver | null,
  storageKey: string,
  revisions: Readonly<Record<GoalId, number>>,
): Promise<void> {
  if (!driver) return;
  await driver.setItem(storageKey, JSON.stringify(revisions));
}
