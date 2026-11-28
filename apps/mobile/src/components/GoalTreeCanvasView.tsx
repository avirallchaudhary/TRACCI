import React from 'react';
import {
  GoalTreeCanvas,
  type GoalTreeCanvasHandle,
  type GoalTreeCanvasProps,
} from './GoalTreeCanvas.tsx';

export type { GoalTreeCanvasHandle, GoalTreeCanvasProps };

/** Native entry for GoalTreeCanvas (renders directly via JSI Skia without Web overhead). */
export function GoalTreeCanvasView(props: GoalTreeCanvasProps) {
  return <GoalTreeCanvas {...props} />;
}
