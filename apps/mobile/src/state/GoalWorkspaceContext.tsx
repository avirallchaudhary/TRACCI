import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';
import { useAuthOptional } from '../auth/AuthContext.tsx';
import { createDefaultGoalRepository } from '../storage/defaultGoalRepository';
import type { GoalRepository } from '../storage/goalRepository';
import {
  createPlatformKeyValueDriver,
  createScopedGoalRepository,
  scopedWorkspaceStorageKey,
} from '../storage/userScopedDrivers.ts';
import {
  type GoalWorkspaceState,
  type GoalWorkspaceStore,
  createGoalWorkspaceStore,
} from './workspaceStore';

const GoalWorkspaceContext = createContext<GoalWorkspaceStore | null>(null);

export interface GoalWorkspaceProviderProps {
  children: React.ReactNode;
  repository?: GoalRepository;
}

export function GoalWorkspaceProvider({
  children,
  repository,
}: GoalWorkspaceProviderProps) {
  const auth = useAuthOptional();
  const authStatus = auth?.status ?? 'local_guest';
  const sessionUserId = auth?.session?.userId ?? null;
  const authApiClient = auth?.apiClient ?? null;
  const authGetValidAccessToken = auth?.getValidAccessToken ?? null;

  // Scope key changes cleanly whenever authenticated user switches, isolating cached workspaces.
  const scopeKey = repository
    ? 'custom-repository'
    : sessionUserId
      ? `user:${sessionUserId}`
      : authStatus === 'local_guest'
        ? 'local-guest'
        : 'signed-out';

  const store = useMemo<GoalWorkspaceStore>(() => {
    if (repository) {
      return createGoalWorkspaceStore(repository);
    }

    if (sessionUserId && authApiClient && authGetValidAccessToken) {
      const kvDriver = createPlatformKeyValueDriver();
      const userRepo = createScopedGoalRepository(
        scopedWorkspaceStorageKey(sessionUserId),
        kvDriver,
      );
      const legacyRepo = createDefaultGoalRepository();
      return createGoalWorkspaceStore(userRepo, {
        userId: sessionUserId,
        apiClient: authApiClient,
        getAccessToken: authGetValidAccessToken,
        kvDriver,
        legacyRepository: legacyRepo,
      });
    }

    if (authStatus === 'local_guest') {
      return createGoalWorkspaceStore(createDefaultGoalRepository());
    }

    // Signed-out shell keeps an isolated empty store until sign in completes.
    return createGoalWorkspaceStore(createScopedGoalRepository('tracci.signed_out', null));
  }, [repository, sessionUserId, authStatus, authApiClient, authGetValidAccessToken]);

  useEffect(() => {
    if (scopeKey === 'signed-out') {
      return;
    }
    void store.hydrate();
  }, [store, scopeKey]);

  return (
    <GoalWorkspaceContext.Provider value={store}>
      {children}
    </GoalWorkspaceContext.Provider>
  );
}

export interface GoalWorkspaceHookValue extends GoalWorkspaceState {
  store: GoalWorkspaceStore;
  hydrate: GoalWorkspaceStore['hydrate'];
  createMainGoal: GoalWorkspaceStore['createMainGoal'];
  deleteMainGoal: GoalWorkspaceStore['deleteMainGoal'];
  setActiveGoal: GoalWorkspaceStore['setActiveGoal'];
  executeLifecycleAction: GoalWorkspaceStore['executeLifecycleAction'];
  addGoalNode: GoalWorkspaceStore['addGoalNode'];
  addGoalSubtree: GoalWorkspaceStore['addGoalSubtree'];
  updateGoalNode: GoalWorkspaceStore['updateGoalNode'];
  deleteGoalNode: GoalWorkspaceStore['deleteGoalNode'];
  addGoalPrerequisite: GoalWorkspaceStore['addGoalPrerequisite'];
  removeGoalPrerequisite: GoalWorkspaceStore['removeGoalPrerequisite'];
  seedSampleGoal: GoalWorkspaceStore['seedSampleGoal'];
  clearCorruptWorkspace: GoalWorkspaceStore['clearCorruptWorkspace'];
  syncNow: GoalWorkspaceStore['syncNow'];
  migrateLegacyLocalWorkspace: GoalWorkspaceStore['migrateLegacyLocalWorkspace'];
  resolveConflict: GoalWorkspaceStore['resolveConflict'];
  refreshAuditEvents: GoalWorkspaceStore['refreshAuditEvents'];
}

export function useGoalWorkspace(): GoalWorkspaceHookValue {
  const store = useContext(GoalWorkspaceContext);
  if (!store) {
    throw new Error('useGoalWorkspace must be used within a GoalWorkspaceProvider.');
  }

  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState,
  );

  return useMemo(
    () => ({
      ...snapshot,
      store,
      hydrate: store.hydrate,
      createMainGoal: store.createMainGoal,
      deleteMainGoal: store.deleteMainGoal,
      setActiveGoal: store.setActiveGoal,
      executeLifecycleAction: store.executeLifecycleAction,
      addGoalNode: store.addGoalNode,
      addGoalSubtree: store.addGoalSubtree,
      updateGoalNode: store.updateGoalNode,
      deleteGoalNode: store.deleteGoalNode,
      addGoalPrerequisite: store.addGoalPrerequisite,
      removeGoalPrerequisite: store.removeGoalPrerequisite,
      seedSampleGoal: store.seedSampleGoal,
      clearCorruptWorkspace: store.clearCorruptWorkspace,
      syncNow: store.syncNow,
      migrateLegacyLocalWorkspace: store.migrateLegacyLocalWorkspace,
      resolveConflict: store.resolveConflict,
      refreshAuditEvents: store.refreshAuditEvents,
    }),
    [snapshot, store],
  );
}
