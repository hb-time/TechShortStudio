import type { Rect } from "../schema/common";
import type { Easing } from "../schema/common";
import type { CameraKeyframe } from "./timeline";
import { easeBezier } from "./bezier";

export interface ViewportResult {
  viewport: Rect;
  clamped: boolean;
}

export const CAMERA_PRESETS = {
  overview: 1,
  detail: 1.5,
  close: 2.2,
} as const;
export type CameraPreset = keyof typeof CAMERA_PRESETS;

/** Resolves the effective zoom of a camera action (explicit zoom wins). */
export function cameraZoom(payload: {
  zoom?: number;
  preset?: CameraPreset;
}): number {
  if (payload.zoom !== undefined) return payload.zoom;
  if (payload.preset) return CAMERA_PRESETS[payload.preset];
  return CAMERA_PRESETS.detail;
}

/** Splits a camera path duration into per-step frame counts (remainder first). */
export function splitPathDuration(durationFrames: number, steps: number): number[] {
  if (steps <= 0) return [];
  const base = Math.floor(durationFrames / steps);
  const remainder = durationFrames % steps;
  return Array.from({ length: steps }, (_, index) => base + (index < remainder ? 1 : 0));
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Viewport of the world that fills the canvas for a given zoom, anchored on
 * `target` and clamped to the canvas bounds.
 */
export function viewportForTarget(
  canvasWidth: number,
  canvasHeight: number,
  target: Rect,
  zoom: number,
): ViewportResult {
  const w = canvasWidth / zoom;
  const h = canvasHeight / zoom;
  const centerX = target.x + target.w / 2;
  const centerY = target.y + target.h / 2;
  const rawX = centerX - w / 2;
  const rawY = centerY - h / 2;
  const x = clamp(rawX, 0, canvasWidth - w);
  const y = clamp(rawY, 0, canvasHeight - h);
  return {
    viewport: { x, y, w, h },
    clamped: Math.abs(x - rawX) > 0.5 || Math.abs(y - rawY) > 0.5,
  };
}

export function canvasViewport(width: number, height: number): Rect {
  return { x: 0, y: 0, w: width, h: height };
}

function interpolateRect(a: Rect, b: Rect, t: number): Rect {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    w: a.w + (b.w - a.w) * t,
    h: a.h + (b.h - a.h) * t,
  };
}

/**
 * Viewport at a global frame, interpolated between compiled keyframes.
 * Pure and deterministic: no DOM, no timers.
 */
export function cameraAt(
  keyframes: CameraKeyframe[],
  frame: number,
  canvasWidth: number,
  canvasHeight: number,
  ease: (name: Easing, t: number) => number,
): Rect {
  if (keyframes.length === 0) return canvasViewport(canvasWidth, canvasHeight);
  const first = keyframes[0] as CameraKeyframe;
  if (frame <= first.frame) return first.viewport;
  let previous = first;
  for (let i = 1; i < keyframes.length; i += 1) {
    const next = keyframes[i] as CameraKeyframe;
    if (frame < next.frame) {
      const span = next.frame - previous.frame;
      const t = span <= 0 ? 1 : (frame - previous.frame) / span;
      const eased = next.easingBezier
        ? easeBezier(t, next.easingBezier)
        : ease(next.easing as Easing, t);
      return interpolateRect(previous.viewport, next.viewport, eased);
    }
    previous = next;
  }
  return previous.viewport;
}

export interface CameraTransform {
  scale: number;
  translateX: number;
  translateY: number;
}

/** World → screen transform. Applied once by the Camera component. */
export function cameraTransform(
  viewport: Rect,
  canvasWidth: number,
): CameraTransform {
  const scale = canvasWidth / viewport.w;
  return {
    scale,
    translateX: -viewport.x * scale,
    translateY: -viewport.y * scale,
  };
}

export function worldToScreen(
  point: { x: number; y: number },
  transform: CameraTransform,
): { x: number; y: number } {
  return {
    x: point.x * transform.scale + transform.translateX,
    y: point.y * transform.scale + transform.translateY,
  };
}
