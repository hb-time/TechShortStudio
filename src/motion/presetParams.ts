/**
 * Editable motion preset parameters.
 *
 * The profile defaults are shared with the Studio UI; every parameter (delay,
 * duration, start/end value, easing / bezier, overshoot) can be overridden and
 * the output remains plain editable SvgTrack keyframes.
 */
import type { SvgKeyframe, SvgProperty, SvgTrack } from "../schema/svg";
import type { BezierPoints } from "../schema/common";
import { MOTION_EASE, exitPreset, overshootPreset, risePreset, type PresetTrackOptions } from "./presets";

export type MotionPresetKind = "rise" | "overshoot" | "exit";

export interface MotionPresetTrackProfile {
  property: SvgProperty;
  from: number;
  to: number;
  builder: "rise" | "overshoot" | "exit";
}

export interface MotionPresetProfile {
  nameZh: string;
  nameEn: string;
  durationFrames: number;
  delayFrames: number;
  tracks: MotionPresetTrackProfile[];
}

/** Editable defaults for the Studio motion preset cards. */
export const MOTION_PRESET_PROFILES: Record<MotionPresetKind, MotionPresetProfile> = {
  rise: {
    nameZh: "入场跃起",
    nameEn: "Rise in",
    durationFrames: 26,
    delayFrames: 0,
    tracks: [{ property: "opacity", from: 0, to: 1, builder: "rise" }],
  },
  overshoot: {
    nameZh: "强调回弹",
    nameEn: "Impact overshoot",
    durationFrames: 22,
    delayFrames: 0,
    tracks: [
      { property: "scaleX", from: 0.86, to: 1, builder: "overshoot" },
      { property: "scaleY", from: 0.86, to: 1, builder: "overshoot" },
    ],
  },
  exit: {
    nameZh: "退场收束",
    nameEn: "Exit",
    durationFrames: 12,
    delayFrames: 0,
    tracks: [{ property: "opacity", from: 1, to: 0, builder: "exit" }],
  },
};

export interface MotionPresetOptions {
  startFrame: number;
  sceneDurationFrames: number;
  durationFrames?: number;
  delayFrames?: number;
  from?: number;
  to?: number;
  easing?: SvgKeyframe["easing"];
  bezier?: BezierPoints;
  overshoot?: number;
}

export type MotionPresetBuildResult =
  | { ok: true; tracks: SvgTrack[] }
  | { ok: false; code: string; error: string };

const DEFAULT_BEZIER: Record<MotionPresetKind, BezierPoints> = {
  rise: MOTION_EASE.glide,
  overshoot: MOTION_EASE.snap,
  exit: MOTION_EASE.exit,
};

export function buildMotionPresetTracks(
  kind: MotionPresetKind,
  nodeId: string,
  options: MotionPresetOptions,
  usedIds: Set<string> = new Set(),
): MotionPresetBuildResult {
  const profile = MOTION_PRESET_PROFILES[kind];
  const durationFrames = Math.round(options.durationFrames ?? profile.durationFrames);
  const delayFrames = Math.round(options.delayFrames ?? profile.delayFrames);
  if (!Number.isInteger(durationFrames) || durationFrames < 2) {
    return { ok: false, code: "BAD_DURATION", error: "预设时长至少为 2 帧" };
  }
  if (!Number.isInteger(delayFrames) || delayFrames < 0) {
    return { ok: false, code: "BAD_DELAY", error: "延迟必须是非负整数帧" };
  }
  if (!Number.isInteger(options.startFrame) || options.startFrame < 0) {
    return { ok: false, code: "BAD_START", error: "起始帧必须是非负整数" };
  }
  const start = options.startFrame + delayFrames;
  if (start + durationFrames > options.sceneDurationFrames - 1) {
    return {
      ok: false,
      code: "OUT_OF_RANGE",
      error: `越界：需要到 f${start + durationFrames}，场景只到 f${options.sceneDurationFrames - 1}`,
    };
  }
  const bezier = options.bezier ?? DEFAULT_BEZIER[kind];
  const tracks: SvgTrack[] = profile.tracks.map((entry) => {
    const builder = entry.builder === "overshoot" ? overshootPreset : entry.builder === "exit" ? exitPreset : risePreset;
    let id = `${nodeId}-preset-${kind}-${entry.property}`.replace(/[^A-Za-z0-9._-]/g, "-");
    let suffix = 1;
    while (usedIds.has(id)) {
      id = `${id}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
    const presetOptions: PresetTrackOptions = {
      id,
      targetId: nodeId,
      property: entry.property,
      start,
      from: options.from ?? entry.from,
      to: options.to ?? entry.to,
      durationFrames,
      easing: options.easing,
      ...(options.easing === "linear" ? {} : { bezier }),
      ...(entry.builder === "overshoot" ? { overshoot: options.overshoot ?? 0.12 } : {}),
    };
    return builder(presetOptions);
  });
  return { ok: true, tracks };
}
