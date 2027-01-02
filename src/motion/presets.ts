/**
 * Reusable, editable motion presets.
 *
 * Presets return plain SvgTrack objects (frame/value/easing/bezier/spring), so a
 * creator can keep editing them in the Timeline/Curve lane; no baked video or
 * opaque effect is involved. All times are integer scene-local frames.
 */
import type { SvgKeyframe, SvgProperty, SvgTrack } from "../schema/svg";
import type { BezierPoints } from "../schema/common";

export const MOTION_EASE = {
  snap: [0.16, 1, 0.3, 1] as BezierPoints,
  glide: [0.22, 0.61, 0.36, 1] as BezierPoints,
  emphasis: [0.34, 1.56, 0.64, 1] as BezierPoints,
  exit: [0.55, 0, 0.85, 0.36] as BezierPoints,
} as const;

export interface PresetTrackOptions {
  id: string;
  targetId: string;
  property: SvgProperty;
  start: number;
  from: number | string;
  to: number | string;
  durationFrames: number;
  bezier?: BezierPoints;
  easing?: SvgKeyframe["easing"];
  overshoot?: number;
  staggerIndex?: number;
  staggerFrames?: number;
}

function keyframe(frame: number, value: number | string, bezier?: BezierPoints, easing: SvgKeyframe["easing"] = "easeInOut"): SvgKeyframe {
  return { frame, value, easing, ...(bezier ? { easingBezier: bezier } : {}) };
}

/** Calm entrance: from a slightly offset value into the final state. */
export function risePreset(options: PresetTrackOptions): SvgTrack {
  const start = options.start + (options.staggerIndex ?? 0) * (options.staggerFrames ?? 0);
  return {
    id: options.id,
    targetId: options.targetId,
    property: options.property,
    keyframes: [keyframe(start, options.from, options.bezier ?? MOTION_EASE.glide, options.easing ?? "easeInOut"), keyframe(start + options.durationFrames, options.to)],
  };
}

/** Impact/anticipation: settle past the target then return, with editable bezier. */
export function overshootPreset(options: PresetTrackOptions): SvgTrack {
  const start = options.start + (options.staggerIndex ?? 0) * (options.staggerFrames ?? 0);
  const numericFrom = Number(options.from);
  const numericTo = Number(options.to);
  const overshoot = numericTo + (numericTo - numericFrom) * (options.overshoot ?? 0.12);
  return {
    id: options.id,
    targetId: options.targetId,
    property: options.property,
    keyframes: [
      keyframe(start, numericFrom, options.bezier ?? MOTION_EASE.snap, options.easing ?? "easeInOut"),
      keyframe(start + Math.round(options.durationFrames * 0.62), overshoot, MOTION_EASE.emphasis),
      keyframe(start + options.durationFrames, numericTo),
    ],
  };
}

/** Quick exit that leaves a clean empty frame. */
export function exitPreset(options: PresetTrackOptions): SvgTrack {
  const start = options.start + (options.staggerIndex ?? 0) * (options.staggerFrames ?? 0);
  return {
    id: options.id,
    targetId: options.targetId,
    property: options.property,
    keyframes: [
      keyframe(start, options.from, options.bezier ?? MOTION_EASE.exit, options.easing ?? "easeInOut"),
      keyframe(start + options.durationFrames, options.to, MOTION_EASE.exit),
    ],
  };
}

/** Stagger a set of targets across one shared property. */
export function staggerPreset(
  options: Omit<PresetTrackOptions, "id" | "targetId" | "staggerIndex"> & { targets: string[]; idPrefix: string },
): SvgTrack[] {
  return options.targets.map((targetId, index) => ({
    id: `${options.idPrefix}-${index}`,
    targetId,
    property: options.property,
    keyframes: [
      keyframe(options.start + index * (options.staggerFrames ?? 0), options.from, options.bezier ?? MOTION_EASE.snap),
      keyframe(options.start + index * (options.staggerFrames ?? 0) + options.durationFrames, options.to),
    ],
  }));
}
