import type { TracciColors } from '@tracci/design-tokens';
import { calculateNodeProgress } from '@tracci/goal-engine';
import type { LayoutBounds } from '@tracci/graph-layout';
import type { EngineAction, GoalId, GoalNodeStatus, NodeId } from '@tracci/shared-types';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import type { GoalTreeCanvasHandle } from '../../components/GoalTreeCanvas';
import { GoalTreeCanvasView } from '../../components/GoalTreeCanvasView';
import {
  type DeleteDialogMode,
  DeleteNodeDialog,
} from '../../components/DeleteNodeDialog.tsx';
import { GoalSwitcherBar } from '../../components/GoalSwitcherBar.tsx';
import { GoalTreeEmptyState } from '../../components/GoalTreeEmptyState.tsx';
import { GoalTreeHeader } from '../../components/GoalTreeHeader.tsx';
import { GoalTreeLegend } from '../../components/GoalTreeLegend.tsx';
import { GoalTreeMinimap } from '../../components/GoalTreeMinimap.tsx';
import { GoalTreeToolsBar } from '../../components/GoalTreeToolsBar.tsx';
import {
  computeFocusedBranchNodeIds,
  filterGoalTreeNodes,
} from '../../components/goalTreeCanvasUtils.ts';
import {
  type NodeActionDispatchResult,
  NodeDetailSheet,
} from '../../components/NodeDetailSheet.tsx';
import {
  type NodeFormMode,
  NodeFormModal,
} from '../../components/NodeFormModal.tsx';
import { useGoalWorkspace } from '../../state/GoalWorkspaceContext';
import { useAppTheme } from '../../theme/ThemeContext.tsx';
import {
  type GoalCardSummary,
  deriveGoalCardSummary,
} from '../../state/goalSummary.ts';
import {
  formatEngineFailureMessage,
  resolveDefaultParentId,
} from '../../state/nodeBuilders.ts';

/** Isolated Goal Tree workspace route (`/goals/[goalId]`) with Goal Switcher and Skia Canvas. */
export default function GoalTreeScreen() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const params = useLocalSearchParams<{
    goalId?: string | string[];
    focusNodeId?: string | string[];
  }>();
  const resolvedGoalId = useMemo<GoalId | null>(() => {
    const raw = Array.isArray(params.goalId) ? params.goalId[0] : params.goalId;
    return typeof raw === 'string' && raw.length > 0 ? raw : null;
  }, [params.goalId]);
  const focusNodeIdParam = useMemo<NodeId | null>(() => {
    const raw = Array.isArray(params.focusNodeId) ? params.focusNodeId[0] : params.focusNodeId;
    return typeof raw === 'string' && raw.length > 0 ? raw : null;
  }, [params.focusNodeId]);

  const canvasRef = useRef<GoalTreeCanvasHandle>(null);
  const { width: windowWidth } = useWindowDimensions();
  const isWideViewport = windowWidth >= 768;

  const targetFocusKey =
    resolvedGoalId && focusNodeIdParam ? `${resolvedGoalId}:${focusNodeIdParam}` : null;

  const [selectionState, setSelectionState] = useState<{
    goalId: GoalId | null;
    nodeId: NodeId | null;
    touchedFocusKey: string | null;
  }>({ goalId: null, nodeId: null, touchedFocusKey: null });

  const setSelectedNodeId = useCallback(
    (nodeId: NodeId | null) => {
      setSelectionState({
        goalId: resolvedGoalId,
        nodeId,
        touchedFocusKey: targetFocusKey,
      });
    },
    [resolvedGoalId, targetFocusKey],
  );
  const [showLegend, setShowLegend] = useState<boolean>(() => windowWidth >= 768);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<GoalNodeStatus | 'all'>('all');
  const [focusMode, setFocusMode] = useState(false);
  const [showMinimap, setShowMinimap] = useState<boolean>(() => windowWidth >= 768);
  const [visibleBounds, setVisibleBounds] = useState<LayoutBounds | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [nodeFormState, setNodeFormState] = useState<{
    visible: boolean;
    mode: NodeFormMode;
    parentId: NodeId;
    editNodeId: NodeId | null;
    sessionCounter: number;
  }>({
    visible: false,
    mode: 'add_task',
    parentId: '',
    editNodeId: null,
    sessionCounter: 0,
  });
  const [deleteDialogState, setDeleteDialogState] = useState<{
    visible: boolean;
    mode: DeleteDialogMode;
    nodeId: NodeId | null;
    sessionCounter: number;
  }>({
    visible: false,
    mode: 'node',
    nodeId: null,
    sessionCounter: 0,
  });

  const {
    hydrated,
    isMutating,
    goalOrder,
    goalsById,
    sampleGoalIds,
    activeGoalId,
    storageError,
    corruptStorageDetected,
    hydrate,
    setActiveGoal,
    executeLifecycleAction,
    addGoalPrerequisite,
    removeGoalPrerequisite,
    deleteGoalNode,
    deleteMainGoal,
    clearCorruptWorkspace,
  } = useGoalWorkspace();

  const sampleSet = useMemo(() => new Set(sampleGoalIds), [sampleGoalIds]);

  const goalSummaries = useMemo<GoalCardSummary[]>(() => {
    const list: GoalCardSummary[] = [];
    for (const id of goalOrder) {
      if (!Object.hasOwn(goalsById, id)) {
        continue;
      }
      const summary = deriveGoalCardSummary(
        id,
        goalsById[id],
        sampleSet.has(id),
      );
      if (summary) {
        list.push(summary);
      }
    }
    return list;
  }, [goalOrder, goalsById, sampleSet]);

  const graph = useMemo(
    () =>
      hydrated && resolvedGoalId && Object.hasOwn(goalsById, resolvedGoalId)
        ? goalsById[resolvedGoalId]
        : null,
    [hydrated, resolvedGoalId, goalsById],
  );

  const selectedNodeId = useMemo<NodeId | null>(() => {
    if (
      selectionState.goalId === resolvedGoalId &&
      selectionState.touchedFocusKey === targetFocusKey
    ) {
      return selectionState.nodeId;
    }
    if (
      targetFocusKey &&
      hydrated &&
      graph &&
      focusNodeIdParam &&
      Object.hasOwn(graph.nodes, focusNodeIdParam)
    ) {
      return focusNodeIdParam;
    }
    return null;
  }, [selectionState, resolvedGoalId, targetFocusKey, hydrated, graph, focusNodeIdParam]);

  // Persist activeGoalId only after hydration confirms the route target exists.
  useEffect(() => {
    if (
      hydrated &&
      resolvedGoalId &&
      graph &&
      activeGoalId !== resolvedGoalId
    ) {
      void setActiveGoal(resolvedGoalId);
    }
  }, [hydrated, resolvedGoalId, graph, activeGoalId, setActiveGoal]);

  const activeMainGoal = useMemo(() => {
    if (!graph || graph.mainGoalIds.length === 0) {
      return null;
    }
    const rootId = graph.mainGoalIds[0];
    return Object.hasOwn(graph.nodes, rootId) ? graph.nodes[rootId] : null;
  }, [graph]);

  const mainGoalProgress = useMemo(
    () =>
      graph && activeMainGoal
        ? calculateNodeProgress(graph, activeMainGoal.id)
        : null,
    [graph, activeMainGoal],
  );

  const handleBackToDashboard = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/goals');
    }
  }, [router]);

  const handleSwitchGoal = useCallback(
    (nextGoalId: GoalId) => {
      if (nextGoalId === resolvedGoalId) {
        return;
      }
      void setActiveGoal(nextGoalId);
      router.replace({
        pathname: '/goals/[goalId]',
        params: { goalId: nextGoalId },
      });
    },
    [resolvedGoalId, setActiveGoal, router],
  );

  const handleExecuteAction = useCallback(
    async (
      nodeId: NodeId,
      action: EngineAction,
      rejectionReason?: string,
    ): Promise<NodeActionDispatchResult> => {
      if (!resolvedGoalId) {
        return {
          ok: false,
          error: { message: 'Goal ID is missing for this route.' },
        };
      }
      const res = await executeLifecycleAction(
        resolvedGoalId,
        nodeId,
        action,
        rejectionReason,
      );
      if (!res.ok) {
        return { ok: false, error: { message: res.error.message } };
      }
      return { ok: true };
    },
    [resolvedGoalId, executeLifecycleAction],
  );

  const handleClearCorrupt = useCallback(async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    const res = await clearCorruptWorkspace();
    if (res.ok) {
      setConfirmReset(false);
      router.replace('/(tabs)/goals');
    }
  }, [confirmReset, clearCorruptWorkspace, router]);

  const selectedNode =
    graph && selectedNodeId && Object.hasOwn(graph.nodes, selectedNodeId)
      ? graph.nodes[selectedNodeId]
      : null;

  const openAddNodeModal = useCallback(
    (mode: 'add_task' | 'add_milestone', parentId: NodeId) => {
      setNodeFormState((prev) => ({
        visible: true,
        mode,
        parentId,
        editNodeId: null,
        sessionCounter: prev.sessionCounter + 1,
      }));
    },
    [],
  );

  const openEditNodeModal = useCallback((nodeId: NodeId) => {
    setNodeFormState((prev) => ({
      visible: true,
      mode: 'edit',
      parentId: '',
      editNodeId: nodeId,
      sessionCounter: prev.sessionCounter + 1,
    }));
  }, []);

  const isSample = resolvedGoalId ? sampleSet.has(resolvedGoalId) : false;

  const currentGoalSummary = useMemo(
    () =>
      resolvedGoalId && graph
        ? deriveGoalCardSummary(resolvedGoalId, graph, isSample)
        : null,
    [resolvedGoalId, graph, isSample],
  );

  const handleAddPrerequisite = useCallback(
    async (
      nodeId: NodeId,
      prerequisiteId: NodeId,
    ): Promise<NodeActionDispatchResult> => {
      if (!resolvedGoalId || !graph) {
        return {
          ok: false,
          error: { message: 'Goal workspace is unavailable.' },
        };
      }
      const res = await addGoalPrerequisite(resolvedGoalId, nodeId, prerequisiteId);
      if (!res.ok) {
        return {
          ok: false,
          error: { message: formatEngineFailureMessage(res, graph) },
        };
      }
      return { ok: true };
    },
    [resolvedGoalId, graph, addGoalPrerequisite],
  );

  const handleRemovePrerequisite = useCallback(
    async (
      nodeId: NodeId,
      prerequisiteId: NodeId,
    ): Promise<NodeActionDispatchResult> => {
      if (!resolvedGoalId || !graph) {
        return {
          ok: false,
          error: { message: 'Goal workspace is unavailable.' },
        };
      }
      const res = await removeGoalPrerequisite(resolvedGoalId, nodeId, prerequisiteId);
      if (!res.ok) {
        return {
          ok: false,
          error: { message: formatEngineFailureMessage(res, graph) },
        };
      }
      return { ok: true };
    },
    [resolvedGoalId, graph, removeGoalPrerequisite],
  );

  const openDeleteDialog = useCallback(
    (nodeId: NodeId) => {
      const isRootMainGoal =
        activeMainGoal !== null && nodeId === activeMainGoal.id;
      setDeleteDialogState((prev) => ({
        visible: true,
        mode: isRootMainGoal ? 'main_goal' : 'node',
        nodeId,
        sessionCounter: prev.sessionCounter + 1,
      }));
    },
    [activeMainGoal],
  );

  const focusedTargetId = selectedNodeId ?? activeMainGoal?.id ?? null;
  const focusedNodeIds = useMemo(
    () =>
      graph && focusMode
        ? computeFocusedBranchNodeIds(graph, focusedTargetId)
        : null,
    [graph, focusMode, focusedTargetId],
  );
  const focusedLabel =
    focusMode && graph && focusedTargetId && Object.hasOwn(graph.nodes, focusedTargetId)
      ? graph.nodes[focusedTargetId].title
      : null;

  const searchMatches = useMemo(
    () =>
      graph ? filterGoalTreeNodes(graph, searchQuery, statusFilter) : [],
    [graph, searchQuery, statusFilter],
  );
  const hasActiveFilter = searchQuery.trim().length > 0 || statusFilter !== 'all';
  const matchedNodeIds = useMemo(
    () => (hasActiveFilter ? new Set(searchMatches.map((node) => node.id)) : null),
    [hasActiveFilter, searchMatches],
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (nodeFormState.visible || deleteDialogState.visible) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (event.key === 'Escape') {
        if (searchOpen || hasActiveFilter) {
          setSearchOpen(false);
          setSearchQuery('');
          setStatusFilter('all');
        } else if (selectedNodeId) {
          setSelectedNodeId(null);
        } else if (focusMode) {
          setFocusMode(false);
        }
        return;
      }

      if (isEditable || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      if (event.key === '/' || (event.key === 'k' && event.shiftKey)) {
        event.preventDefault();
        setSearchOpen(true);
      } else if (event.key === '=' || event.key === '+') {
        event.preventDefault();
        canvasRef.current?.zoomIn();
      } else if (event.key === '-') {
        event.preventDefault();
        canvasRef.current?.zoomOut();
      } else if (event.key === '0') {
        event.preventDefault();
        canvasRef.current?.fitToScreen();
      } else if (event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setFocusMode((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    nodeFormState.visible,
    deleteDialogState.visible,
    searchOpen,
    hasActiveFilter,
    selectedNodeId,
    setSelectedNodeId,
    focusMode,
  ]);

  if (!hydrated) {
    return (
      <View style={styles.screen}>
        <GoalTreeHeader
          title="Loading Goal Tree…"
          progress={null}
          status={null}
          hasTree={false}
          showLegend={false}
          onBackToDashboard={handleBackToDashboard}
          onToggleLegend={() => {}}
          onZoomOut={() => {}}
          onFitToScreen={() => {}}
          onZoomIn={() => {}}
        />
        <View style={styles.loadingState}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={styles.loadingText}>Restoring persisted Goal Graph…</Text>
        </View>
      </View>
    );
  }

  if (corruptStorageDetected) {
    return (
      <View style={styles.screen}>
        <GoalTreeHeader
          title="Workspace Recovery"
          progress={null}
          status={null}
          hasTree={false}
          showLegend={false}
          onBackToDashboard={handleBackToDashboard}
          onToggleLegend={() => {}}
          onZoomOut={() => {}}
          onFitToScreen={() => {}}
          onZoomIn={() => {}}
        />
        <GoalTreeEmptyState
          tone="danger"
          badge="STORAGE RECOVERY REQUIRED"
          title="Stored Workspace Data Is Corrupted"
          body={
            confirmReset
              ? 'Stored bytes remain untouched. Confirm only to permanently clear corrupted storage and return to the dashboard.'
              : `${storageError?.message ?? 'Stored workspace data failed integrity checks.'} Nothing was overwritten.`
          }
          primaryLabel={
            confirmReset
              ? 'Confirm Clear Corrupted Storage'
              : 'Reset Corrupted Storage…'
          }
          onPrimaryPress={() => void handleClearCorrupt()}
          secondaryLabel="Return to Dashboard"
          onSecondaryPress={() => {
            if (confirmReset) {
              setConfirmReset(false);
            } else {
              void hydrate();
              router.replace('/(tabs)/goals');
            }
          }}
        />
      </View>
    );
  }

  if (!graph || !activeMainGoal || !resolvedGoalId) {
    return (
      <View style={styles.screen}>
        <GoalTreeHeader
          title="Goal Not Found"
          progress={null}
          status={null}
          hasTree={false}
          showLegend={false}
          onBackToDashboard={handleBackToDashboard}
          onToggleLegend={() => {}}
          onZoomOut={() => {}}
          onFitToScreen={() => {}}
          onZoomIn={() => {}}
        />
        <GoalTreeEmptyState
          badge="MISSING GOAL"
          title="Goal Tree Not Found"
          body={
            resolvedGoalId
              ? `No saved Goal Tree exists with ID "${resolvedGoalId}". It may have been deleted or not created in this workspace.`
              : 'No goal ID was provided in the route.'
          }
          primaryLabel="Return to Dashboard"
          onPrimaryPress={() => router.replace('/(tabs)/goals')}
        />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <GoalTreeHeader
        title={activeMainGoal.title}
        progress={mainGoalProgress}
        status={activeMainGoal.status}
        isSample={isSample}
        hasTree
        showLegend={showLegend}
        onBackToDashboard={handleBackToDashboard}
        onAddNode={() =>
          openAddNodeModal(
            'add_task',
            resolveDefaultParentId(graph, selectedNodeId) ?? activeMainGoal.id,
          )
        }
        onToggleLegend={() => setShowLegend((prev) => !prev)}
        onZoomOut={() => canvasRef.current?.zoomOut()}
        onFitToScreen={() => canvasRef.current?.fitToScreen()}
        onZoomIn={() => canvasRef.current?.zoomIn()}
      />

      {storageError ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>
            [{storageError.code}] {storageError.message}
          </Text>
        </View>
      ) : null}

      <GoalTreeToolsBar
        searchOpen={searchOpen}
        onToggleSearch={() => setSearchOpen((prev) => !prev)}
        searchQuery={searchQuery}
        onChangeSearchQuery={setSearchQuery}
        statusFilter={statusFilter}
        onChangeStatusFilter={setStatusFilter}
        matches={searchMatches}
        onSelectMatch={setSelectedNodeId}
        focusMode={focusMode}
        onToggleFocusMode={() => setFocusMode((prev) => !prev)}
        focusedLabel={focusedLabel}
        showMinimap={showMinimap}
        onToggleMinimap={() => setShowMinimap((prev) => !prev)}
      />

      {!focusMode ? (
        <>
          <GoalSwitcherBar
            goals={goalSummaries}
            currentGoalId={resolvedGoalId}
            onSelectGoal={handleSwitchGoal}
          />
          {showLegend ? <GoalTreeLegend /> : null}
        </>
      ) : null}

      <View
        style={[
          styles.workspace,
          isWideViewport ? styles.workspaceRow : styles.workspaceColumn,
        ]}
      >
        <View style={styles.canvasPane}>
          <GoalTreeCanvasView
            canvasRef={canvasRef}
            graph={graph}
            selectedNodeId={selectedNodeId}
            focusedNodeIds={focusedNodeIds}
            matchedNodeIds={matchedNodeIds}
            onSelectNode={setSelectedNodeId}
            onLongPressNode={(nodeId) => {
              setSelectedNodeId(nodeId);
              setFocusMode(true);
            }}
            onViewportBoundsChange={setVisibleBounds}
          />
          {showMinimap ? (
            <GoalTreeMinimap
              graph={graph}
              selectedNodeId={selectedNodeId}
              visibleBounds={visibleBounds}
              onSelectNode={setSelectedNodeId}
            />
          ) : null}
        </View>
        {selectedNode ? (
          <NodeDetailSheet
            graph={graph}
            nodeId={selectedNode.id}
            variant={isWideViewport ? 'sidebar' : 'bottom'}
            onClose={() => setSelectedNodeId(null)}
            onSelectNode={setSelectedNodeId}
            onEditNode={openEditNodeModal}
            onAddTask={(parentId) => openAddNodeModal('add_task', parentId)}
            onAddMilestone={(parentId) => openAddNodeModal('add_milestone', parentId)}
            onDeleteNode={openDeleteDialog}
            onAddPrerequisite={handleAddPrerequisite}
            onRemovePrerequisite={handleRemovePrerequisite}
            onExecuteAction={handleExecuteAction}
          />
        ) : null}
      </View>

      <NodeFormModal
        visible={nodeFormState.visible}
        goalId={resolvedGoalId}
        graph={graph}
        mode={nodeFormState.mode}
        initialParentId={nodeFormState.parentId || activeMainGoal.id}
        editNode={
          nodeFormState.editNodeId &&
          Object.hasOwn(graph.nodes, nodeFormState.editNodeId)
            ? graph.nodes[nodeFormState.editNodeId]
            : null
        }
        sessionKey={`${resolvedGoalId}-${nodeFormState.mode}-${nodeFormState.editNodeId ?? nodeFormState.parentId}-${nodeFormState.sessionCounter}`}
        onClose={() =>
          setNodeFormState((prev) => ({ ...prev, visible: false }))
        }
        onSaved={(savedNodeId) => {
          setNodeFormState((prev) => ({ ...prev, visible: false }));
          setSelectedNodeId(savedNodeId);
        }}
      />

      <DeleteNodeDialog
        visible={deleteDialogState.visible}
        mode={deleteDialogState.mode}
        graph={graph}
        targetNodeId={deleteDialogState.nodeId}
        goalSummary={currentGoalSummary}
        isMutating={isMutating}
        sessionKey={`tree-del-${resolvedGoalId}-${deleteDialogState.mode}-${deleteDialogState.nodeId ?? 'none'}-${deleteDialogState.sessionCounter}`}
        onClose={() =>
          setDeleteDialogState((prev) => ({ ...prev, visible: false }))
        }
        onConfirmDeleteNode={(nodeId, options) =>
          deleteGoalNode(resolvedGoalId, nodeId, options)
        }
        onConfirmDeleteMainGoal={(goalIdToDelete) => deleteMainGoal(goalIdToDelete)}
        onDeleted={(deletedMode) => {
          setDeleteDialogState((prev) => ({
            ...prev,
            visible: false,
            nodeId: null,
          }));
          setSelectedNodeId(null);
          if (deletedMode === 'main_goal') {
            router.replace('/(tabs)/goals');
          }
        }}
      />
    </View>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    workspace: {
      flex: 1,
    },
    workspaceRow: {
      flexDirection: 'row',
    },
    workspaceColumn: {
      flexDirection: 'column',
    },
    canvasPane: {
      flex: 1,
    },
    loadingState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
    },
    loadingText: {
      color: colors.textSecondary,
      fontSize: 13,
      fontWeight: '600',
    },
    errorBanner: {
      backgroundColor: colors.dangerSurface,
      borderBottomWidth: 1,
      borderBottomColor: colors.dangerBorder,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    errorBannerText: {
      color: colors.dangerText,
      fontSize: 12,
      fontWeight: '600',
    },
  });
