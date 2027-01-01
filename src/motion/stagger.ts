/**
 * Stagger builder for arbitrary SVG node selections.
 *
 * Works across groups: targets are node ids anywhere in the element tree, in
 * the caller's explicit order. Output is plain editable SvgTrack keyframes.
 * Validation is total: missing nodes, duplicate targets, existing property
 * conflicts and out-of-range windows all fail before anything is produced.
 */
import type { SvgElement } from "../schema/elements";
import type { SvgKeyframe, SvgNode, SvgProperty, SvgTrack } from "../schema/svg";
import { basePose } from "../svg/evaluate";
import { MOTION_EASE } from "./presets";
import type { BezierPoints } from "../schema/common";

export type StaggerProperty = "opacity" | "x" | "y" | "scaleX" | "scaleY" | "rotation";
export type StaggerOrder = "forward" | "reverse" | "center" | "outside" | "custom";
export type StaggerEasing = "glide" | "snap" | "press" | "linear";

export interface StaggerOptions {
  property: StaggerProperty;
  order: StaggerOrder;
  durationFrames: number;
  staggerFrames: number;
  easing?: StaggerEasing;
  /** Prefix used for deterministic track ids (e.g. group id). */
  idPrefix?: string;
  startFrame: number;
  sceneDurationFrames: number;
  /** Optional explicit per-target start/end values; defaults derive from base pose. */
  from?: number;
  to?: number;
}

export type StaggerResult =
  | { ok: true; tracks: SvgTrack[]; order: string[] }
  | { ok: false; code: string; error: string };

function findNode(nodes: SvgNode[], id: string): SvgNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findNode(node.children, id);
    if (nested) return nested;
  }
  return null;
}

export function staggerBaseValue(node: SvgNode, property: StaggerProperty): number {
  const pose = basePose(node);
  if (property === "opacity") return pose.opacity;
  if (property === "scaleX") return pose.scaleX;
  if (property === "scaleY") return pose.scaleY;
  if (property === "rotation") return pose.rotation;
  return property === "x" ? pose.x : pose.y;
}

function defaultFrom(base: number, property: StaggerProperty): number {
  if (property === "opacity") return 0;
  if (property === "x") return base - 24;
  if (property === "y") return base + 20;
  if (property === "rotation") return base - 12;
  return base * 0.86;
}

export function buildStaggerTracks(element: SvgElement, targetIds: string[], options: StaggerOptions): StaggerResult {
  const { property, order, durationFrames, staggerFrames, easing = "glide", startFrame, sceneDurationFrames } = options;
  if (targetIds.length === 0) return { ok: false, code: "EMPTY_SELECTION", error: "至少选择一个 SVG 节点" };
  if (new Set(targetIds).size !== targetIds.length) return { ok: false, code: "DUPLICATE_TARGET", error: "Stagger 目标节点重复" };
  if (!Number.isInteger(durationFrames) || durationFrames < 1) return { ok: false, code: "BAD_DURATION", error: "时长必须是正整数帧" };
  if (!Number.isInteger(staggerFrames) || staggerFrames < 0) return { ok: false, code: "BAD_STAGGER", error: "间隔必须是非负整数帧" };
  if (!Number.isInteger(startFrame) || startFrame < 0) return { ok: false, code: "BAD_START", error: "起始帧必须是非负整数" };

  const nodes: SvgNode[] = [];
  for (const id of targetIds) {
    const node = findNode(element.nodes, id);
    if (!node) return { ok: false, code: "NODE_NOT_FOUND", error: `SVG 节点 ${id} 不存在` };
    nodes.push(node);
  }

  const conflicts = targetIds.filter((id) =>
    element.tracks.some((track) => track.targetId === id && track.property === property && track.stopIndex === undefined),
  );
  if (conflicts.length > 0) {
    return {
      ok: false,
      code: "TRACK_CONFLICT",
      error: `节点 ${conflicts.join(", ")} 已有 ${property} 轨道，未应用（避免覆盖）`,
    };
  }

  const span = durationFrames + Math.max(0, targetIds.length - 1) * staggerFrames;
  if (startFrame + span > sceneDurationFrames - 1) {
    return {
      ok: false,
      code: "OUT_OF_RANGE",
      error: `越界：需要到 f${startFrame + span}，场景只到 f${sceneDurationFrames - 1}`,
    };
  }

  const count = targetIds.length;
  const rankOf = (index: number): number => {
    if (order === "reverse") return count - 1 - index;
    if (order === "center") return Math.abs(index - (count - 1) / 2);
    if (order === "outside") return -Math.abs(index - (count - 1) / 2);
    return index;
  };
  const ranked = targetIds
    .map((id, index) => ({ id, index }))
    .sort((a, b) => rankOf(a.index) - rankOf(b.index) || a.index - b.index);
  const rank = new Map<string, number>();
  ranked.forEach((item, position) => rank.set(item.id, position));

  const bezier: BezierPoints | undefined =
    easing === "linear"
      ? undefined
      : easing === "snap"
        ? MOTION_EASE.snap
        : easing === "press"
          ? MOTION_EASE.emphasis
          : MOTION_EASE.glide;
  const used = new Set(element.tracks.map((track) => track.id));
  const tracks: SvgTrack[] = targetIds.map((id, index) => {
    const node = nodes[index] as SvgNode;
    const base = staggerBaseValue(node, property);
    const from = options.from ?? defaultFrom(base, property);
    const to = options.to ?? base;
    let trackId = `${options.idPrefix ?? "selection"}-stagger-${property}-${id}`.replace(/[^A-Za-z0-9._-]/g, "-");
    let suffix = 1;
    while (used.has(trackId)) {
      trackId = `${trackId}-${suffix}`;
      suffix += 1;
    }
    used.add(trackId);
    const delay = (rank.get(id) ?? index) * staggerFrames;
    const start = startFrame + delay;
    const keys: SvgKeyframe[] = [
      { frame: start, value: from, easing: easing === "linear" ? "linear" : "easeInOut", ...(bezier ? { easingBezier: bezier } : {}) },
      { frame: start + durationFrames, value: to, easing: "easeInOut" },
    ];
    return { id: trackId, targetId: id, property: property as SvgProperty, keyframes: keys };
  });

  return { ok: true, tracks, order: ranked.map((item) => item.id) };
}
