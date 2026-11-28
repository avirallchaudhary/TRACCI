import {
  computeFitCamera,
  type CameraTransform,
  type FitCameraOptions,
  type LayoutBounds,
  type Point,
  type PositionedEdge,
} from '@tracci/graph-layout';

export const MIN_CAMERA_ZOOM = 0.35;
export const MAX_CAMERA_ZOOM = 2.0;

export interface FocusAdjustmentResult {
  camera: CameraTransform;
  appliedShiftX: number;
  appliedShiftY: number;
}

/** Clamps zoom scale to the supported [0.35x, 2.0x] range. */
export function clampZoom(scale: number): number {
  'worklet';
  return Math.min(MAX_CAMERA_ZOOM, Math.max(MIN_CAMERA_ZOOM, scale));
}

/** Converts screen-space tap coordinates into world/graph coordinates. */
export function screenToWorld(
  screenX: number,
  screenY: number,
  camera: CameraTransform,
): Point {
  'worklet';
  const safeScale = camera.scale > 0 ? camera.scale : 1;
  return {
    x: (screenX - camera.translateX) / safeScale,
    y: (screenY - camera.translateY) / safeScale,
  };
}

/**
 * Computes the next camera transform during a two-finger pinch gesture so the
 * world coordinate under the pinch focal point stays anchored under the fingers.
 */
export function computePinchCamera(
  startCamera: CameraTransform,
  startFocalX: number,
  startFocalY: number,
  currentFocalX: number,
  currentFocalY: number,
  gestureScale: number,
): CameraTransform {
  'worklet';
  const nextScale = clampZoom(startCamera.scale * gestureScale);
  const safeStartScale = startCamera.scale > 0 ? startCamera.scale : 1;
  const worldFocalX = (startFocalX - startCamera.translateX) / safeStartScale;
  const worldFocalY = (startFocalY - startCamera.translateY) / safeStartScale;

  return {
    scale: nextScale,
    translateX: currentFocalX - worldFocalX * nextScale,
    translateY: currentFocalY - worldFocalY * nextScale,
  };
}

/** Computes a zoom-centered camera transform around a screen-space anchor point. */
export function computeZoomAroundPoint(
  camera: CameraTransform,
  targetScale: number,
  anchorX: number,
  anchorY: number,
): CameraTransform {
  const nextScale = clampZoom(targetScale);
  const safeScale = camera.scale > 0 ? camera.scale : 1;
  const worldX = (anchorX - camera.translateX) / safeScale;
  const worldY = (anchorY - camera.translateY) / safeScale;

  return {
    scale: nextScale,
    translateX: anchorX - worldX * nextScale,
    translateY: anchorY - worldY * nextScale,
  };
}

/**
 * Computes the next camera transform from a browser mouse-wheel or trackpad-pinch
 * event anchored at the pointer's `(cursorX, cursorY)` canvas coordinates.
 */
export function computeWheelZoomCamera(
  camera: CameraTransform,
  cursorX: number,
  cursorY: number,
  deltaY: number,
  isTrackpadPinch = false,
): CameraTransform {
  if (!Number.isFinite(deltaY) || deltaY === 0) {
    return camera;
  }
  const sensitivity = isTrackpadPinch ? 0.01 : 0.0018;
  const rawFactor = Math.exp(-deltaY * sensitivity);
  const boundedFactor = Math.min(1.35, Math.max(0.75, rawFactor));
  return computeZoomAroundPoint(
    camera,
    camera.scale * boundedFactor,
    cursorX,
    cursorY,
  );
}

function computeAxisNudge(
  rectStart: number,
  rectSize: number,
  viewportSize: number,
  margin: number,
): number {
  if (viewportSize <= 0) return 0;
  const usableMargin = Math.min(margin, Math.max(8, (viewportSize - rectSize) / 2));
  if (rectSize + usableMargin * 2 > viewportSize) {
    return (viewportSize - rectSize) / 2 - rectStart;
  }
  const rectEnd = rectStart + rectSize;
  if (rectStart < usableMargin) {
    return usableMargin - rectStart;
  }
  if (rectEnd > viewportSize - usableMargin) {
    return (viewportSize - usableMargin) - rectEnd;
  }
  return 0;
}

/**
 * Adjusts camera translation minimally without changing zoom so `targetBounds`
 * remains visible with `margin` clearance inside `(viewportWidth x viewportHeight)`.
 * Leaves the camera untouched when the node is already comfortably in frame.
 */
export function computeCameraKeepingSelectionVisible(
  camera: CameraTransform,
  targetBounds: LayoutBounds,
  viewportWidth: number,
  viewportHeight: number,
  margin = 32,
): FocusAdjustmentResult {
  if (viewportWidth <= 0 || viewportHeight <= 0 || camera.scale <= 0) {
    return { camera, appliedShiftX: 0, appliedShiftY: 0 };
  }

  const screenLeft = targetBounds.x * camera.scale + camera.translateX;
  const screenTop = targetBounds.y * camera.scale + camera.translateY;
  const screenWidth = targetBounds.width * camera.scale;
  const screenHeight = targetBounds.height * camera.scale;

  const dx = computeAxisNudge(screenLeft, screenWidth, viewportWidth, margin);
  const dy = computeAxisNudge(screenTop, screenHeight, viewportHeight, margin);

  if (dx === 0 && dy === 0) {
    return { camera, appliedShiftX: 0, appliedShiftY: 0 };
  }

  return {
    camera: {
      translateX: camera.translateX + dx,
      translateY: camera.translateY + dy,
      scale: camera.scale,
    },
    appliedShiftX: dx,
    appliedShiftY: dy,
  };
}

/**
 * Computes a Fit camera transform that keeps `selectedBounds` cleanly visible
 * even when `minReadableScale` prevents fitting the entire width/height at once.
 */
export function computeFitForSelection(
  graphBounds: LayoutBounds,
  selectedBounds: LayoutBounds | null,
  viewportWidth: number,
  viewportHeight: number,
  options: FitCameraOptions = {},
): CameraTransform {
  const fit = computeFitCamera(graphBounds, viewportWidth, viewportHeight, options);
  if (!selectedBounds) {
    return fit;
  }

  const padding = options.padding ?? 22;
  const adjusted = computeCameraKeepingSelectionVisible(
    fit,
    selectedBounds,
    viewportWidth,
    viewportHeight,
    padding,
  );
  return adjusted.camera;
}

/** Returns true when two camera transforms are visually indistinguishable. */
export function areCamerasClose(
  a: CameraTransform,
  b: CameraTransform,
  posEpsilon = 0.5,
  scaleEpsilon = 0.002,
): boolean {
  return (
    Math.abs(a.translateX - b.translateX) <= posEpsilon &&
    Math.abs(a.translateY - b.translateY) <= posEpsilon &&
    Math.abs(a.scale - b.scale) <= scaleEpsilon
  );
}

export interface FontMeasurer {
  measureText(text: string): { width: number };
}

/**
 * Predictably truncates `text` to fit within `maxWidth` pixels using `font.measureText`,
 * falling back to `fallbackMaxChars` before font loading completes.
 */
export function truncateLabel(
  text: string,
  maxWidth: number,
  font: FontMeasurer | null,
  fallbackMaxChars = 22,
): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) return '';

  if (!font) {
    if (trimmed.length <= fallbackMaxChars) return trimmed;
    return `${trimmed.slice(0, Math.max(1, fallbackMaxChars - 1))}…`;
  }

  if (font.measureText(trimmed).width <= maxWidth) {
    return trimmed;
  }

  const ellipsis = '…';
  let low = 1;
  let high = trimmed.length;
  let best = ellipsis;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = `${trimmed.slice(0, mid).trimEnd()}${ellipsis}`;
    if (font.measureText(candidate).width <= maxWidth) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return best;
}

/** Builds a smooth cubic Bezier SVG path string for a laid-out edge. */
export function buildEdgeSvgPath(edge: PositionedEdge): string {
  return `M ${edge.from.x} ${edge.from.y} C ${edge.control1.x} ${edge.control1.y} ${edge.control2.x} ${edge.control2.y} ${edge.to.x} ${edge.to.y}`;
}

/** Builds a single batched SVG path of subtle world-space grid hairlines. */
export function buildGridSvgPath(
  bounds: LayoutBounds,
  step = 64,
  margin = 640,
): string {
  const minX = Math.floor((bounds.x - margin) / step) * step;
  const minY = Math.floor((bounds.y - margin) / step) * step;
  const maxX = Math.ceil((bounds.x + Math.max(bounds.width, 800) + margin) / step) * step;
  const maxY = Math.ceil((bounds.y + Math.max(bounds.height, 600) + margin) / step) * step;

  const segments: string[] = [];
  for (let x = minX; x <= maxX; x += step) {
    segments.push(`M ${x} ${minY} L ${x} ${maxY}`);
  }
  for (let y = minY; y <= maxY; y += step) {
    segments.push(`M ${minX} ${y} L ${maxX} ${y}`);
  }
  return segments.join(' ');
}

/** Checks whether a world-space rectangle intersects a world-space viewport rect. */
export function isRectVisible(
  x: number,
  y: number,
  width: number,
  height: number,
  viewportRect: LayoutBounds | null,
): boolean {
  if (!viewportRect) return true;
  return (
    x + width >= viewportRect.x &&
    x <= viewportRect.x + viewportRect.width &&
    y + height >= viewportRect.y &&
    y <= viewportRect.y + viewportRect.height
  );
}

/** Computes world-space viewport bounds with buffer padding for culling. */
export function getVisibleWorldBounds(
  camera: CameraTransform,
  viewportWidth: number,
  viewportHeight: number,
  bufferScreenPx = 320,
): LayoutBounds | null {
  if (viewportWidth <= 0 || viewportHeight <= 0 || camera.scale <= 0) {
    return null;
  }
  const topLeft = screenToWorld(-bufferScreenPx, -bufferScreenPx, camera);
  const bottomRight = screenToWorld(
    viewportWidth + bufferScreenPx,
    viewportHeight + bufferScreenPx,
    camera,
  );
  return {
    x: topLeft.x,
    y: topLeft.y,
    width: bottomRight.x - topLeft.x,
    height: bottomRight.y - topLeft.y,
  };
}
