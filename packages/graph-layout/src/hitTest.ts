import type {
  CameraTransform,
  FitCameraOptions,
  LayoutBounds,
  PositionedNode,
  TreeLayoutResult,
} from './types.ts';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Returns the positioned node enclosing `(worldX, worldY)`, or null if none match.
 */
export function hitTestNode(
  layout: TreeLayoutResult,
  worldX: number,
  worldY: number,
  hitPadding = 0,
): PositionedNode | null {
  for (let i = layout.nodes.length - 1; i >= 0; i--) {
    const node = layout.nodes[i];
    if (
      worldX >= node.x - hitPadding &&
      worldX <= node.x + node.width + hitPadding &&
      worldY >= node.y - hitPadding &&
      worldY <= node.y + node.height + hitPadding
    ) {
      return node;
    }
  }
  return null;
}

/**
 * Computes a readable camera transform that fits `bounds` inside the viewport.
 * For very large graphs, clamps at `minReadableScale` and anchors cleanly from
 * the top-left of the tree so the main goal and branches remain legible.
 */
export function computeFitCamera(
  bounds: LayoutBounds,
  viewportWidth: number,
  viewportHeight: number,
  options: FitCameraOptions = {},
): CameraTransform {
  if (
    bounds.width <= 0 ||
    bounds.height <= 0 ||
    viewportWidth <= 0 ||
    viewportHeight <= 0
  ) {
    return { translateX: 0, translateY: 0, scale: 1 };
  }

  const padding = options.padding ?? 22;
  const minScale = options.minScale ?? 0.35;
  const maxScale = options.maxScale ?? 1.25;
  const minReadableScale = Math.max(minScale, options.minReadableScale ?? minScale);

  const availableWidth = Math.max(1, viewportWidth - padding * 2);
  const availableHeight = Math.max(1, viewportHeight - padding * 2);

  const rawScale = Math.min(
    availableWidth / bounds.width,
    availableHeight / bounds.height,
  );
  const scale = clamp(rawScale, minReadableScale, maxScale);

  const scaledWidth = bounds.width * scale;
  const scaledHeight = bounds.height * scale;

  const translateX =
    scaledWidth <= availableWidth
      ? (viewportWidth - scaledWidth) / 2 - bounds.x * scale
      : padding - bounds.x * scale;

  const translateY =
    scaledHeight <= availableHeight
      ? (viewportHeight - scaledHeight) / 2 - bounds.y * scale
      : padding - bounds.y * scale;

  return {
    translateX,
    translateY,
    scale,
  };
}
