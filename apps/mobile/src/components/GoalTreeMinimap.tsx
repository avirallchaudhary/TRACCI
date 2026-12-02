import type { TracciColors } from '@tracci/design-tokens';
import {
  type LayoutBounds,
  layoutHorizontalTree,
} from '@tracci/graph-layout';
import type { GoalGraph, NodeId } from '@tracci/shared-types';
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAppTheme } from '../theme/ThemeContext.tsx';
import { computeMinimapProjection } from './goalTreeCanvasUtils.ts';

export interface GoalTreeMinimapProps {
  graph: GoalGraph;
  selectedNodeId: NodeId | null;
  visibleBounds: LayoutBounds | null;
  onSelectNode: (nodeId: NodeId) => void;
}

const MINIMAP_WIDTH = 148;
const MINIMAP_HEIGHT = 88;

/** Compact floating canvas overview showing tree topology and current camera frame. */
export function GoalTreeMinimap({
  graph,
  selectedNodeId,
  visibleBounds,
  onSelectNode,
}: GoalTreeMinimapProps) {
  const { colors, statusTokens } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const layout = useMemo(() => layoutHorizontalTree(graph), [graph]);
  const projection = useMemo(
    () =>
      computeMinimapProjection(
        layout.bounds,
        visibleBounds,
        MINIMAP_WIDTH,
        MINIMAP_HEIGHT,
      ),
    [layout.bounds, visibleBounds],
  );

  if (layout.nodes.length === 0) {
    return null;
  }

  return (
    <View
      pointerEvents="box-none"
      style={styles.container}
      accessibilityLabel="Goal tree minimap"
    >
      <View style={styles.frame}>
        {layout.nodes.map((positioned) => {
          const isSelected = positioned.node.id === selectedNodeId;
          const token = statusTokens[positioned.node.status];
          const left = positioned.x * projection.scale + projection.offsetX;
          const top = positioned.y * projection.scale + projection.offsetY;
          const width = Math.max(4, positioned.width * projection.scale);
          const height = Math.max(3, positioned.height * projection.scale);

          return (
            <Pressable
              key={positioned.node.id}
              accessibilityRole="button"
              accessibilityLabel={`Minimap node ${positioned.node.title}`}
              onPress={() => onSelectNode(positioned.node.id)}
              style={[
                styles.nodeDot,
                {
                  left,
                  top,
                  width,
                  height,
                  backgroundColor: token.accent,
                  borderColor: isSelected ? colors.text : 'transparent',
                  borderWidth: isSelected ? 1 : 0,
                  opacity: isSelected ? 1 : 0.78,
                },
              ]}
            />
          );
        })}

        {projection.viewportRect ? (
          <View
            pointerEvents="none"
            style={[
              styles.viewportRect,
              {
                left: projection.viewportRect.left,
                top: projection.viewportRect.top,
                width: projection.viewportRect.width,
                height: projection.viewportRect.height,
              },
            ]}
          />
        ) : null}
      </View>
    </View>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    container: {
      position: 'absolute',
      top: 10,
      right: 10,
      zIndex: 4,
    },
    frame: {
      width: MINIMAP_WIDTH,
      height: MINIMAP_HEIGHT,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 10,
      overflow: 'hidden',
      opacity: 0.94,
    },
    nodeDot: {
      position: 'absolute',
      borderRadius: 2,
    },
    viewportRect: {
      position: 'absolute',
      borderWidth: 1.5,
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
      borderRadius: 3,
    },
  });
