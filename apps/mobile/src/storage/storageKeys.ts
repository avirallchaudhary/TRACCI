import { WORKSPACE_STORAGE_KEY } from './goalRepository.ts';

/** Pure storage-key derivation helpers with zero React Native dependencies. */
export function scopedWorkspaceStorageKey(userId: string): string {
  return `${WORKSPACE_STORAGE_KEY}.user.${userId}`;
}

export function scopedOutboxStorageKey(userId: string): string {
  return `tracci.outbox.v1.user.${userId}`;
}

export function scopedRevisionsStorageKey(userId: string): string {
  return `tracci.revisions.v1.user.${userId}`;
}

export function scopedMigrationFlagKey(userId: string): string {
  return `tracci.migrated_legacy.v1.user.${userId}`;
}
