import { colors } from '@tracci/design-tokens';
import { calculateNodeProgress } from '@tracci/goal-engine';
import type {
  EngineAction,
  EngineActionResult,
  GoalGraph,
  NodeId,
} from '@tracci/shared-types';
import { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import type { GoalTreeCanvasHandle } from '../components/GoalTreeCanvas';
import { GoalTreeCanvasView } from '../components/GoalTreeCanvasView';
import { GoalTreeEmptyState } from '../components/GoalTreeEmptyState.tsx';
import { GoalTreeHeader } from '../components/GoalTreeHeader.tsx';
import { GoalTreeLegend } from '../components/GoalTreeLegend.tsx';
import { NodeDetailSheet } from '../components/NodeDetailSheet.tsx';
import {
  createEmptyGoalGraph,
  createSampleGoalGraph,
  executeGoalEngineAction,
} from '../data/sampleGoalTree.ts';

/** Main TRACCI Goal Tree command screen integrating Header, Legend, Canvas, Inspector, and Empty State. */
export default function HomeScreen() {
  const canvasRef = useRef<GoalTreeCanvasHandle>(null);
  const { width: windowWidth } = useWindowDimensions();
  const isWideViewport = windowWidth >= 768;

  const [graph, setGraph] = useState<GoalGraph>(() => createSampleGoalGraph());
  const [selectedNodeId, setSelectedNodeId] = useState<NodeId | null>(null);
  const [showLegend, setShowLegend] = useState<boolean>(() => windowWidth >= 768);

  const hasTree = graph.mainGoalIds.length > 0;
  const activeMainGoal = hasTree
    ? graph.nodes[graph.mainGoalIds[0]] ?? null
    : null;

  const mainGoalProgress = useMemo(
    () =>
      activeMainGoal ? calculateNodeProgress(graph, activeMainGoal.id) : null,
    [graph, activeMainGoal],
  );

  const handleLoadSample = useCallback(() => {
    setGraph(createSampleGoalGraph());
    setSelectedNodeId(null);
  }, []);

  const handleToggleEmpty = useCallback(() => {
    setGraph((prev) =>
      prev.mainGoalIds.length > 0
        ? createEmptyGoalGraph()
        : createSampleGoalGraph(),
    );
    setSelectedNodeId(null);
  }, []);

  const handleExecuteAction = useCallback(
    (
      nodeId: NodeId,
      action: EngineAction,
      rejectionReason?: string,
    ): EngineActionResult => {
      const result = executeGoalEngineAction(
        graph,
        nodeId,
        action,
        rejectionReason,
      );
      if (result.ok) {
        setGraph(result.graph);
      }
      return result;
    },
    [graph],
  );

  const selectedNode =
    hasTree && selectedNodeId ? graph.nodes[selectedNodeId] ?? null : null;

  return (
    <View style={styles.screen}>
      <GoalTreeHeader
        title={activeMainGoal?.title ?? null}
        progress={mainGoalProgress}
        status={activeMainGoal?.status ?? null}
        hasTree={hasTree}
        showLegend={showLegend}
        onToggleLegend={() => setShowLegend((prev) => !prev)}
        onZoomOut={() => canvasRef.current?.zoomOut()}
        onFitToScreen={() => canvasRef.current?.fitToScreen()}
        onZoomIn={() => canvasRef.current?.zoomIn()}
        onToggleEmpty={handleToggleEmpty}
        onResetSample={handleLoadSample}
      />

      {hasTree && showLegend ? <GoalTreeLegend /> : null}

      {hasTree ? (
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
              onSelectNode={setSelectedNodeId}
            />
          </View>
          {selectedNode ? (
            <NodeDetailSheet
              graph={graph}
              nodeId={selectedNode.id}
              variant={isWideViewport ? 'sidebar' : 'bottom'}
              onClose={() => setSelectedNodeId(null)}
              onSelectNode={setSelectedNodeId}
              onExecuteAction={handleExecuteAction}
            />
          ) : null}
        </View>
      ) : (
        <GoalTreeEmptyState onLoadSample={handleLoadSample} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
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
});
