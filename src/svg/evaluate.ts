import type { SvgElement } from "../schema/elements";
import type { SvgKeyframe, SvgProperty, SvgTrack, SvgNode, SvgGradient, SvgMask } from "../schema/svg";
import { ease } from "../engine/easing";
import { easeBezier } from "../compiler/bezier";
import { parsePathData, pointAtProgress, samplePathData, tangentDegreesAtProgress, pathBounds, parsePoints, morphPathData, shapeToPathData, type PathSample, type Vec } from "./path";

export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

export interface SvgNodePose {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  anchorX: number;
  anchorY: number;
  opacity: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  trimStart: number;
  trimEnd: number;
  trimOffset: number;
  dashOffset: number;
  pathProgress: number;
  maskX: number;
  maskY: number;
  maskScale: number;
  maskOpacity: number;
  gradientAngle: number;
  gradientStopOffset: number;
}

export interface EvaluatedNode {
  node: SvgNode;
  pose: SvgNodePose;
  repeatIndex: number;
  matrix: Matrix;
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export function multiplyMatrix(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function applyMatrix(m: Matrix, point: Vec): Vec {
  return { x: m[0] * point.x + m[2] * point.y + m[4], y: m[1] * point.x + m[3] * point.y + m[5] };
}

export function localMatrix(pose: SvgNodePose): Matrix {
  const rad = (pose.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const sx = pose.scaleX;
  const sy = pose.scaleY;
  // translate(x+anchor) rotate scale translate(-anchor)
  const a = cos * sx;
  const b = sin * sx;
  const c = -sin * sy;
  const d = cos * sy;
  const tx = pose.x + pose.anchorX - (a * pose.anchorX + c * pose.anchorY);
  const ty = pose.y + pose.anchorY - (b * pose.anchorX + d * pose.anchorY);
  return [a, b, c, d, tx, ty];
}

export function basePose(node: SvgNode): SvgNodePose {
  return {
    x: node.transform.x,
    y: node.transform.y,
    scaleX: node.transform.scaleX,
    scaleY: node.transform.scaleY,
    rotation: node.transform.rotation,
    anchorX: node.transform.anchorX,
    anchorY: node.transform.anchorY,
    opacity: node.style.opacity,
    fill: node.style.fill,
    stroke: node.style.stroke,
    strokeWidth: node.style.strokeWidth,
    trimStart: 0,
    trimEnd: 1,
    trimOffset: 0,
    dashOffset: 0,
    pathProgress: 0,
    maskX: 0,
    maskY: 0,
    maskScale: 1,
    maskOpacity: 1,
    gradientAngle: 0,
    gradientStopOffset: 0,
  };
}

const NUMERIC_PROPERTIES = new Set<SvgProperty>([
  "x",
  "y",
  "scaleX",
  "scaleY",
  "rotation",
  "anchorX",
  "anchorY",
  "letterSpacing",
  "opacity",
  "strokeWidth",
  "trimStart",
  "trimEnd",
  "trimOffset",
  "pathProgress",
  "dashOffset",
  "gradientAngle",
  "gradientStopOffset",
  "gradientMorphProgress",
  "maskX",
  "maskY",
  "maskScale",
  "maskOpacity",
  "maskMorphProgress",
  "morphProgress",
]);

export function isNumericProperty(property: SvgProperty): boolean {
  return NUMERIC_PROPERTIES.has(property);
}

/** Deterministic spring: damped oscillator evaluated by elapsed frames. */
export function springProgress(frames: number, fps: number, config: { stiffness: number; damping: number; mass: number }): number {
  if (frames <= 0) return 0;
  const omega = Math.sqrt(config.stiffness / config.mass);
  const zeta = config.damping / (2 * Math.sqrt(config.stiffness * config.mass));
  const t = frames / Math.max(1, fps);
  if (zeta >= 1) {
    const decay = Math.exp(-omega * t);
    return Math.max(0, 1 - decay * (1 + omega * t));
  }
  const omegaD = omega * Math.sqrt(1 - zeta * zeta);
  const decay = Math.exp(-zeta * omega * t);
  return 1 - decay * (Math.cos(omegaD * t) + (zeta * omega / omegaD) * Math.sin(omegaD * t));
}

function colorToRgba(value: string): [number, number, number, number] | null {
  const v = value.trim().toLowerCase();
  const named: Record<string, string> = {
    black: "#000000",
    white: "#ffffff",
    red: "#ff0000",
    green: "#008000",
    blue: "#0000ff",
    yellow: "#ffff00",
    transparent: "#00000000",
    none: "#00000000",
  };
  const resolved = named[v] ?? v;
  const hex = resolved.match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    let digits = hex[1] as string;
    if (digits.length === 3 || digits.length === 4) digits = digits.split("").map((d) => d + d).join("");
    const r = parseInt(digits.slice(0, 2), 16);
    const g = parseInt(digits.slice(2, 4), 16);
    const b = parseInt(digits.slice(4, 6), 16);
    const a = digits.length >= 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1;
    return [r, g, b, a];
  }
  const rgba = resolved.match(/^rgba?\(([^)]+)\)$/);
  if (rgba) {
    const parts = (rgba[1] as string).split(",").map((part) => Number(part.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      return [parts[0] as number, parts[1] as number, parts[2] as number, Number.isFinite(parts[3]) ? (parts[3] as number) : 1];
    }
  }
  return null;
}

function rgbaToHex([r, g, b, a]: [number, number, number, number]): string {
  const channel = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${channel(r)}${channel(g)}${channel(b)}${a < 0.999 ? channel(a * 255) : ""}`;
}

function interpolateValue(from: number | string, to: number | string, t: number): number | string {
  if (typeof from === "number" && typeof to === "number") return from + (to - from) * t;
  if (typeof from === "string" && typeof to === "string") {
    const a = colorToRgba(from);
    const b = colorToRgba(to);
    if (a && b) {
      return rgbaToHex([
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
        a[3] + (b[3] - a[3]) * t,
      ]);
    }
  }
  return t >= 1 ? to : from;
}

function keyframePlayhead(keyframes: SvgKeyframe[], frame: number): { from: SvgKeyframe; to: SvgKeyframe; t: number } | null {
  if (keyframes.length === 0) return null;
  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0]!.frame) return { from: sorted[0]!, to: sorted[0]!, t: 0 };
  const last = sorted[sorted.length - 1] as SvgKeyframe;
  if (frame >= last.frame) return { from: last, to: last, t: 1 };
  for (let i = 1; i < sorted.length; i += 1) {
    const target = sorted[i] as SvgKeyframe;
    const source = sorted[i - 1] as SvgKeyframe;
    if (frame < target.frame) {
      const span = target.frame - source.frame;
      let raw = span <= 0 ? 1 : (frame - source.frame) / span;
      if (target.spring) raw = springProgress((frame - source.frame), 30, target.spring);
      else raw = target.easingBezier ? easeBezier(raw, target.easingBezier) : ease(target.easing, raw);
      return { from: source, to: target, t: raw };
    }
  }
  return { from: last, to: last, t: 1 };
}

const trackIndexCache = new WeakMap<SvgElement, Map<string, SvgTrack>>();

function trackIndex(element: SvgElement): Map<string, SvgTrack> {
  const cached = trackIndexCache.get(element);
  if (cached) return cached;
  const index = new Map<string, SvgTrack>();
  for (const track of element.tracks) index.set(trackKey(track.targetId, track.property, track.stopIndex), track);
  trackIndexCache.set(element, index);
  return index;
}

function trackKey(targetId: string, property: SvgProperty, stopIndex?: number): string {
  return `${targetId}:${property}${stopIndex === undefined ? "" : `:stop-${stopIndex}`}`;
}

export function trackValue(element: SvgElement, targetId: string, property: SvgProperty, frame: number, stopIndex?: number): number | string | null {
  const track = trackIndex(element).get(trackKey(targetId, property, stopIndex));
  if (!track) return null;
  const playhead = keyframePlayhead(track.keyframes, frame);
  if (!playhead) return null;
  return interpolateValue(playhead.from.value, playhead.to.value, playhead.t);
}

export function trackConflicts(element: SvgElement): string[] {
  const seen = new Map<string, string>();
  const conflicts: string[] = [];
  for (const track of element.tracks) {
    const key = trackKey(track.targetId, track.property, track.stopIndex);
    const other = seen.get(key);
    if (other) conflicts.push(`${key} 同时由 ${other} 和 ${track.id} 动画`);
    else seen.set(key, track.id);
  }
  return conflicts;
}

function findPathNode(element: SvgElement, nodeId: string): SvgNode | null {
  const visit = (nodes: SvgNode[]): SvgNode | null => {
    for (const node of nodes) {
      if (node.id === nodeId) return node;
      const nested = visit(node.children);
      if (nested) return nested;
    }
    return null;
  };
  return visit(element.nodes);
}

const pathSampleCache = new Map<string, PathSample>();

function sampleForPath(d: string): PathSample {
  const cached = pathSampleCache.get(d);
  if (cached) return cached;
  const sample = samplePathData(d, 32);
  if (pathSampleCache.size < 200) pathSampleCache.set(d, sample);
  return sample;
}

export function nodePathMotion(
  element: SvgElement,
  node: SvgNode,
  pose: SvgNodePose,
  frame = 0,
): { point: Vec; tangent: number } | null {
  const motion = node.pathMotion;
  if (!motion) return null;
  let d: string | null = motion.path ?? null;
  if (!d && motion.nodeId) {
    const source = findPathNode(element, motion.nodeId);
    if (source && motion.followMorph) {
      const morphed = nodeMorphData(element, source, frame);
      d = morphed?.d ?? source.geometry.d ?? null;
    } else {
      d = source?.geometry.d ?? null;
    }
  }
  if (!d) return null;
  try {
    const sample = sampleForPath(d);
    const progress = Math.min(1, Math.max(0, pose.pathProgress + motion.offset));
    return { point: pointAtProgress(sample, progress), tangent: tangentDegreesAtProgress(sample, progress) };
  } catch {
    return null;
  }
}

export function nodeMorphData(element: SvgElement, node: SvgNode, frame: number): { d: string; mode: "direct" | "resampled" } | null {
  const morph = node.morph;
  if (!morph || node.type !== "path" || !node.geometry.d) return null;
  let target = morph.d ?? null;
  if (!target && morph.nodeId) target = findPathNode(element, morph.nodeId)?.geometry.d ?? null;
  if (!target) return null;
  const progress = trackValue(element, node.id, "morphProgress", frame);
  if (typeof progress !== "number") return null;
  const result = morphPathData(node.geometry.d, target, progress);
  if (!result) return null;
  return { d: result.d, mode: result.mode };
}

export function evaluateNodePose(element: SvgElement, node: SvgNode, frame: number, repeatIndex = 0, repeatOffset = { x: 0, y: 0 }): SvgNodePose {  const pose = basePose(node);
  const playFrame = Math.max(0, frame - repeatIndex * node.repeat.delayFrames);
  const value = (property: SvgProperty) => trackValue(element, node.id, property, playFrame);
  pose.x += repeatOffset.x;
  pose.y += repeatOffset.y;
  const xv = value("x");
  if (typeof xv === "number") pose.x = xv;
  const yv = value("y");
  if (typeof yv === "number") pose.y = yv;
  if (repeatIndex > 0) {
    pose.x += node.repeat.offsetX * repeatIndex;
    pose.y += node.repeat.offsetY * repeatIndex;
  }
  const numeric: SvgProperty[] = [
    "scaleX",
    "scaleY",
    "rotation",
    "anchorX",
    "anchorY",
    "opacity",
    "strokeWidth",
    "trimStart",
    "trimEnd",
    "trimOffset",
    "pathProgress",
    "dashOffset",
    "gradientAngle",
    "gradientStopOffset",
    "maskX",
    "maskY",
    "maskScale",
    "maskOpacity",
  ];
  for (const property of numeric) {
    const v = value(property);
    if (typeof v === "number") (pose as unknown as Record<string, number>)[property] = v;
  }
  const fill = value("fill");
  if (typeof fill === "string") pose.fill = fill;
  const stroke = value("stroke");
  if (typeof stroke === "string") pose.stroke = stroke;
  pose.opacity = Math.max(0, Math.min(1, pose.opacity));
  pose.trimStart = Math.max(0, Math.min(1, pose.trimStart));
  pose.trimEnd = Math.max(0, Math.min(1, pose.trimEnd));
  if (pose.trimEnd < pose.trimStart) [pose.trimStart, pose.trimEnd] = [pose.trimEnd, pose.trimStart];
  const motion = nodePathMotion(element, node, pose, playFrame);
  if (motion) {
    pose.x += motion.point.x;
    pose.y += motion.point.y;
    if (node.pathMotion?.orient) pose.rotation += motion.tangent;
  }
  return pose;
}

export function walkNodes(element: SvgElement, frame: number): EvaluatedNode[] {
  const result: EvaluatedNode[] = [];
  const visit = (nodes: SvgNode[], parentMatrix: Matrix) => {
    for (const node of nodes) {
      if (node.hidden) continue;
      const count = Math.max(1, Math.round(node.repeat.count));
      for (let index = 0; index < count; index += 1) {
        const pose = evaluateNodePose(element, node, frame, index, {
          x: index === 0 ? 0 : 0,
          y: 0,
        });
        const matrix = multiplyMatrix(parentMatrix, localMatrix(pose));
        result.push({ node, pose, repeatIndex: index, matrix });
        if (node.children.length > 0) visit(node.children, matrix);
      }
    }
  };
  visit(element.nodes, IDENTITY);
  return result;
}

/** One node's evaluated pose (first repeat copy) and its ancestor matrix. */
export function evaluateSingleNode(element: SvgElement, nodeId: string, frame: number): { node: SvgNode; pose: SvgNodePose; matrix: Matrix } | null {
  const visit = (nodes: SvgNode[], parentMatrix: Matrix): { node: SvgNode; pose: SvgNodePose; matrix: Matrix } | null => {
    for (const node of nodes) {
      const pose = evaluateNodePose(element, node, frame);
      const matrix = multiplyMatrix(parentMatrix, localMatrix(pose));
      if (node.id === nodeId) return { node, pose, matrix };
      const nested = visit(node.children, matrix);
      if (nested) return nested;
    }
    return null;
  };
  return visit(element.nodes, IDENTITY);
}

export function nodeLocalBounds(node: SvgNode): { x: number; y: number; w: number; h: number } {
  const g = node.geometry;
  if (node.type === "g" && node.children.length > 0) {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const child of node.children) {
      const local = nodeLocalBounds(child);
      if (local.w <= 0 && local.h <= 0) continue;
      const matrix = localMatrix(basePose(child));
      for (const corner of [
        { x: local.x, y: local.y },
        { x: local.x + local.w, y: local.y },
        { x: local.x, y: local.y + local.h },
        { x: local.x + local.w, y: local.y + local.h },
      ]) {
        const point = applyMatrix(matrix, corner);
        minX = Math.min(minX, point.x);
        minY = Math.min(minY, point.y);
        maxX = Math.max(maxX, point.x);
        maxY = Math.max(maxY, point.y);
      }
    }
    if (Number.isFinite(minX)) return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    return { x: 0, y: 0, w: 0, h: 0 };
  }
  if (node.type === "path" && g.d) {
    try {
      return pathBounds(g.d);
    } catch {
      return { x: 0, y: 0, w: 0, h: 0 };
    }
  }
  if (node.type === "rect") return { x: g.x ?? 0, y: g.y ?? 0, w: g.width ?? 0, h: g.height ?? 0 };
  if (node.type === "circle") {
    const r = g.r ?? 0;
    return { x: (g.cx ?? 0) - r, y: (g.cy ?? 0) - r, w: r * 2, h: r * 2 };
  }
  if (node.type === "ellipse") {
    const rx = g.rx ?? 0;
    const ry = g.ry ?? 0;
    return { x: (g.cx ?? 0) - rx, y: (g.cy ?? 0) - ry, w: rx * 2, h: ry * 2 };
  }
  if (node.type === "line") {
    const x1 = g.x1 ?? 0;
    const y1 = g.y1 ?? 0;
    const x2 = g.x2 ?? 0;
    const y2 = g.y2 ?? 0;
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
  }
  if ((node.type === "polyline" || node.type === "polygon") && g.points) {
    const points = parsePoints(g.points);
    if (points.length > 0) {
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    }
  }
  if (node.type === "text") {
    const size = g.fontSize ?? 32;
    const estimate = (g.text?.length ?? 0) * size * 0.6;
    const x = g.textAnchor === "middle" ? (g.x ?? 0) - estimate / 2 : g.textAnchor === "end" ? (g.x ?? 0) - estimate : (g.x ?? 0);
    return { x, y: (g.y ?? 0) - size, w: estimate, h: size * 1.3 };
  }
  return { x: 0, y: 0, w: 0, h: 0 };
}

export function nodeEvaluatedLocalBounds(
  element: SvgElement,
  node: SvgNode,
  frame: number,
): { x: number; y: number; w: number; h: number } {
  if (node.type === "path" && node.geometry.d) {
    const morphed = nodeMorphData(element, node, frame)?.d ?? node.geometry.d;
    try {
      const pose = evaluateNodePose(element, node, frame);
      const trimStart = Math.max(0, Math.min(1, pose.trimStart + pose.trimOffset));
      const trimEnd = Math.max(trimStart, Math.min(1, pose.trimEnd + pose.trimOffset));
      if (trimStart > 0 || trimEnd < 1) {
        const sample = samplePathData(morphed);
        if (sample.points.length > 0 && sample.totalLength > 0) {
          const startLength = trimStart * sample.totalLength;
          const endLength = trimEnd * sample.totalLength;
          const points = sample.points.filter((_point, index) => {
            const length = sample.lengths[index] ?? 0;
            return length >= startLength - 1e-6 && length <= endLength + 1e-6;
          });
          if (points.length > 0) {
            const xs = points.map((point) => point.x);
            const ys = points.map((point) => point.y);
            return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
          }
        }
      }
      return pathBounds(morphed);
    } catch {
      return nodeLocalBounds(node);
    }
  }
  if (node.type === "g" && node.children.length > 0) {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const child of node.children) {
      if (child.hidden) continue;
      const local = nodeEvaluatedLocalBounds(element, child, frame);
      if (local.w <= 0 && local.h <= 0) continue;
      const matrix = localMatrix(evaluateNodePose(element, child, frame));
      for (const corner of [
        { x: local.x, y: local.y },
        { x: local.x + local.w, y: local.y },
        { x: local.x, y: local.y + local.h },
        { x: local.x + local.w, y: local.y + local.h },
      ]) {
        const point = applyMatrix(matrix, corner);
        minX = Math.min(minX, point.x);
        minY = Math.min(minY, point.y);
        maxX = Math.max(maxX, point.x);
        maxY = Math.max(maxY, point.y);
      }
    }
    if (Number.isFinite(minX)) return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  return nodeLocalBounds(node);
}

/** Centre of the node as actually evaluated at this frame (morph/pathMotion/parent matrices included). */
export function svgWorldCenter(
  element: SvgElement,
  nodeId: string,
  frame: number,
): Vec | null {
  const found = evaluateSingleNode(element, nodeId, frame);
  if (!found) return null;
  const local = nodeEvaluatedLocalBounds(element, found.node, frame);
  const corners = [
    { x: local.x, y: local.y },
    { x: local.x + local.w, y: local.y },
    { x: local.x, y: local.y + local.h },
    { x: local.x + local.w, y: local.y + local.h },
  ].map((point) => applyMatrix(found.matrix, point));
  const box = viewBoxToRect(element, {
    x: Math.min(...corners.map((point) => point.x)),
    y: Math.min(...corners.map((point) => point.y)),
    w: Math.max(...corners.map((point) => point.x)) - Math.min(...corners.map((point) => point.x)),
    h: Math.max(...corners.map((point) => point.y)) - Math.min(...corners.map((point) => point.y)),
  });
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

export function nodeWorldBounds(
  element: SvgElement,
  nodeId: string,
  frame: number,
): { x: number; y: number; w: number; h: number } | null {
  const found = evaluateSingleNode(element, nodeId, frame);
  if (!found) return null;
  // Use the evaluated (morph/trim/parent-pose aware) local box; the static
  // geometry box caused camera tracking and hit-testing to drift on animated
  // nodes.
  const local = nodeEvaluatedLocalBounds(element, found.node, frame);
  const corners = [
    { x: local.x, y: local.y },
    { x: local.x + local.w, y: local.y },
    { x: local.x, y: local.y + local.h },
    { x: local.x + local.w, y: local.y + local.h },
  ].map((point) => applyMatrix(found.matrix, point));
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

/** Map a viewBox-space rect into the element's canvas rect. */
export function viewBoxToRect(element: SvgElement, box: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const vb = element.viewBox;
  const scale = Math.min(element.rect.w / vb.w, element.rect.h / vb.h);
  const offsetX = element.rect.x + (element.rect.w - vb.w * scale) / 2;
  const offsetY = element.rect.y + (element.rect.h - vb.h * scale) / 2;
  return {
    x: offsetX + (box.x - vb.x) * scale,
    y: offsetY + (box.y - vb.y) * scale,
    w: box.w * scale,
    h: box.h * scale,
  };
}

export function svgWorldRect(element: SvgElement, nodeId: string, frame: number): { x: number; y: number; w: number; h: number } | null {
  const local = nodeWorldBounds(element, nodeId, frame);
  return local ? viewBoxToRect(element, local) : null;
}

/** All visible SVG node boxes at a frame (for editor hit-testing). */
export function svgNodeBoxes(element: SvgElement, frame: number): { id: string; parentId: string | null; type: SvgNode["type"]; name?: string; depth: number; box: { x: number; y: number; w: number; h: number } }[] {
  const result: ReturnType<typeof svgNodeBoxes> = [];
  const visit = (nodes: SvgNode[], parentId: string | null, depth: number, parentMatrix: Matrix) => {
    for (const node of nodes) {
      if (node.hidden || node.style.visible === false) continue;
      const pose = evaluateNodePose(element, node, frame);
      const matrix = multiplyMatrix(parentMatrix, localMatrix(pose));
      const local = nodeEvaluatedLocalBounds(element, node, frame);
      const corners = [
        { x: local.x, y: local.y },
        { x: local.x + local.w, y: local.y },
        { x: local.x, y: local.y + local.h },
        { x: local.x + local.w, y: local.y + local.h },
      ].map((point) => applyMatrix(matrix, point));
      const xs = corners.map((p) => p.x);
      const ys = corners.map((p) => p.y);
      result.push({
        id: node.id,
        parentId,
        type: node.type,
        name: node.name,
        depth,
        box: viewBoxToRect(element, { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }),
      });
      visit(node.children, node.id, depth + 1, matrix);
    }
  };
  visit(element.nodes, null, 0, IDENTITY);
  return result;
}

type GradientStop = SvgGradient["stops"][number];

/**
 * Deterministic stop-count morph contract:
 * - same count: pair by index (offset/color lerp)
 * - different count: union of offsets; each union offset samples both stop
 *   lists by position and lerps the color
 * - progress 0/1 returns the exact source/target list
 */
export function gradientStopsAt(from: GradientStop[], to: GradientStop[], progress: number): GradientStop[] {
  const p = Math.min(1, Math.max(0, progress));
  if (p <= 0) return from.map((stop) => ({ ...stop }));
  if (p >= 1) return to.map((stop) => ({ ...stop }));
  const sample = (stops: GradientStop[], offset: number): string => {
    if (stops.length === 0) return "#000000";
    if (offset <= stops[0]!.offset) return stops[0]!.color;
    const lastStop = stops[stops.length - 1]!;
    if (offset >= lastStop.offset) return lastStop.color;
    for (let index = 1; index < stops.length; index += 1) {
      const right = stops[index]!;
      const left = stops[index - 1]!;
      if (offset <= right.offset) {
        const span = right.offset - left.offset;
        const t = span <= 1e-9 ? 1 : (offset - left.offset) / span;
        return interpolateValue(left.color, right.color, t) as string;
      }
    }
    return lastStop.color;
  };
  if (from.length === to.length) {
    return from.map((stop, index) => {
      const target = to[index]!;
      return {
        offset: stop.offset + (target.offset - stop.offset) * p,
        color: interpolateValue(stop.color, target.color, p) as string,
      };
    });
  }
  const offsets = [...new Set([...from, ...to].map((stop) => Math.min(1, Math.max(0, stop.offset))))].sort((a, b) => a - b);
  return offsets.map((offset) => ({
    offset,
    color: interpolateValue(sample(from, offset), sample(to, offset), p) as string,
  }));
}

export function gradientAt(element: SvgElement, gradient: SvgGradient, frame: number): SvgGradient {
  const angle = trackValue(element, gradient.id, "gradientAngle", frame);
  const offset = trackValue(element, gradient.id, "gradientStopOffset", frame);
  const morphProgress = trackValue(element, gradient.id, "gradientMorphProgress", frame);
  const sourceStops: GradientStop[] =
    gradient.morphStops && typeof morphProgress === "number"
      ? gradientStopsAt(gradient.stops, gradient.morphStops, morphProgress)
      : gradient.stops;
  const next = { ...gradient, stops: sourceStops.map((stop) => ({ ...stop })) };
  if (typeof angle === "number" && gradient.type === "linear") {
    const rad = (angle * Math.PI) / 180;
    const length = 0.5;
    next.x1 = 0.5 - Math.cos(rad) * length;
    next.y1 = 0.5 - Math.sin(rad) * length;
    next.x2 = 0.5 + Math.cos(rad) * length;
    next.y2 = 0.5 + Math.sin(rad) * length;
  }
  if (typeof offset === "number") {
    const shift = ((offset % 1) + 1) % 1;
    next.stops = sourceStops.map((stop, index) => {
      const perStopOffset = trackValue(element, gradient.id, "gradientStopOffset", frame, index);
      const perStopColor = trackValue(element, gradient.id, "gradientStopColor", frame, index);
      return {
        offset: typeof perStopOffset === "number" ? Math.min(1, Math.max(0, perStopOffset)) : (stop.offset + shift) % 1,
        color: typeof perStopColor === "string" ? perStopColor : stop.color,
      };
    }).sort((a, b) => a.offset - b.offset);
  } else {
    next.stops = sourceStops.map((stop, index) => {
      const perStopOffset = trackValue(element, gradient.id, "gradientStopOffset", frame, index);
      const perStopColor = trackValue(element, gradient.id, "gradientStopColor", frame, index);
      return {
        offset: typeof perStopOffset === "number" ? Math.min(1, Math.max(0, perStopOffset)) : stop.offset,
        color: typeof perStopColor === "string" ? perStopColor : stop.color,
      };
    }).sort((a, b) => a.offset - b.offset);
  }
  return next;
}

export function maskAt(element: SvgElement, mask: SvgMask, frame: number): SvgMask {
  const x = trackValue(element, mask.id, "maskX", frame);
  const y = trackValue(element, mask.id, "maskY", frame);
  const scale = trackValue(element, mask.id, "maskScale", frame);
  const opacity = trackValue(element, mask.id, "maskOpacity", frame);
  const morph = trackValue(element, mask.id, "maskMorphProgress", frame);
  let d = mask.d;
  if (mask.morph && typeof morph === "number") {
    const basePath = mask.shape === "path" ? mask.d : shapeToPathData(mask.shape, { x: mask.x, y: mask.y, w: mask.w, h: mask.h, cx: mask.cx, cy: mask.cy, r: mask.r });
    if (basePath) {
      const result = morphPathData(basePath, mask.morph.d, morph);
      if (result) {
        d = result.d;
        return {
          ...mask,
          shape: "path",
          x: typeof x === "number" ? x : mask.x,
          y: typeof y === "number" ? y : mask.y,
          cx: typeof x === "number" ? mask.cx + x : mask.cx,
          cy: typeof y === "number" ? mask.cy + y : mask.cy,
          r: typeof scale === "number" ? mask.r * scale : mask.r,
          opacity: typeof opacity === "number" ? opacity : mask.opacity,
          d,
        };
      }
    }
  }
  return {
    ...mask,
    x: typeof x === "number" ? x : mask.x,
    y: typeof y === "number" ? y : mask.y,
    cx: typeof x === "number" ? mask.cx + x : mask.cx,
    cy: typeof y === "number" ? mask.cy + y : mask.cy,
    r: typeof scale === "number" ? mask.r * scale : mask.r,
    opacity: typeof opacity === "number" ? opacity : mask.opacity,
    d,
  };
}

/** Validate a node geometry path (returns null when valid). */
export function nodePathError(node: SvgNode): string | null {
  if (node.type === "path" || node.pathMotion?.path) {
    const d = node.type === "path" ? node.geometry.d : node.pathMotion?.path;
    if (!d) return null;
    try {
      parsePathData(d);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }
  return null;
}
