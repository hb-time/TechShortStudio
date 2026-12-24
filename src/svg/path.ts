/**
 * Dependency-free SVG path parser/evaluator.
 *
 * Supports M/L/H/V/C/S/Q/T/A/Z (absolute and relative), converts arcs/quads to
 * cubics, flattens to arc-length samples, and morphs compatible subpaths or
 * resamples incompatible ones. All functions are pure and frame-driven.
 */
export interface Vec {
  x: number;
  y: number;
}

export interface CubicSegment {
  from: Vec;
  c1: Vec;
  c2: Vec;
  to: Vec;
}

export interface SubPath {
  start: Vec;
  segments: CubicSegment[];
  closed: boolean;
}

export interface PathSample {
  points: Vec[];
  lengths: number[];
  totalLength: number;
}

const MAX_COMMANDS = 60_000;
const MAX_ARCS = 4096;
const MAX_PATH_LENGTH = 200_000;

function isFinitePositive(value: number): boolean {
  return Number.isFinite(value);
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Parse path data into absolute cubic subpaths. Throws on malformed input. */
export function parsePathData(input: string): SubPath[] {
  if (!input || input.length > MAX_PATH_LENGTH) throw new Error("路径数据为空或过长");
  let index = 0;
  const subpaths: SubPath[] = [];
  let current: Vec = { x: 0, y: 0 };
  let start: Vec = { x: 0, y: 0 };
  let previousControl: Vec | null = null;
  let previousQuadControl: Vec | null = null;
  let active: SubPath | null = null;
  let commandCount = 0;

  const skip = () => {
    while (index < input.length && /[\s,]/.test(input[index] as string)) index += 1;
  };
  const number = (): number => {
    skip();
    const match = input.slice(index).match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
    if (!match) throw new Error(`路径在位置 ${index} 缺少数字`);
    index += match[0].length;
    const value = Number(match[0]);
    if (!Number.isFinite(value)) throw new Error(`路径包含非法数字 ${match[0]}`);
    return value;
  };
  const flag = (): number => {
    skip();
    const char = input[index];
    if (char !== "0" && char !== "1") throw new Error(`弧线 flag 必须是 0/1（位置 ${index}）`);
    index += 1;
    return Number(char);
  };
  const command = (): string => {
    skip();
    const char = input[index];
    if (!char) throw new Error("路径命令意外结束");
    index += 1;
    if (!/[MmLlHhVvCcSsQqTtAaZz]/.test(char)) throw new Error(`未知路径命令 ${char}`);
    return char;
  };
  const ensureSubpath = () => {
    if (!active) {
      active = { start, segments: [], closed: false };
      subpaths.push(active);
    }
    return active;
  };
  const addCubic = (c1: Vec, c2: Vec, to: Vec) => {
    const sub = ensureSubpath();
    sub.segments.push({ from: { ...current }, c1, c2, to: { ...to } });
    current = { ...to };
    previousControl = c2;
    previousQuadControl = null;
  };
  const addLine = (to: Vec) => {
    const from = { ...current };
    const c1 = { x: from.x + (to.x - from.x) / 3, y: from.y + (to.y - from.y) / 3 };
    const c2 = { x: from.x + ((to.x - from.x) * 2) / 3, y: from.y + ((to.y - from.y) * 2) / 3 };
    const sub = ensureSubpath();
    sub.segments.push({ from, c1, c2, to: { ...to } });
    current = { ...to };
    previousControl = null;
    previousQuadControl = null;
  };

  let pendingCommand: string | null = null;
  let implicitValues = false;
  while (true) {
    skip();
    if (index >= input.length) break;
    let cmd: string;
    const nextChar = input[index] as string;
    if (/[MmLlHhVvCcSsQqTtAaZz]/.test(nextChar)) {
      cmd = command();
      pendingCommand = null;
      implicitValues = false;
    } else if (pendingCommand && implicitValues) {
      cmd = pendingCommand;
    } else {
      throw new Error(`路径在位置 ${index} 缺少命令（${nextChar}）`);
    }
    commandCount += 1;
    if (commandCount > MAX_COMMANDS) throw new Error("路径命令过多");

    const relative = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();
    switch (upper) {
      case "M": {
        const x = number();
        const y = number();
        const point = relative ? { x: current.x + x, y: current.y + y } : { x, y };
        current = point;
        start = { ...point };
        active = { start: { ...point }, segments: [], closed: false };
        subpaths.push(active);
        previousControl = null;
        previousQuadControl = null;
        // Subsequent coordinate pairs are implicit lineto commands.
        pendingCommand = relative ? "l" : "L";
        implicitValues = true;
        break;
      }
      case "L": {
        const x = number();
        const y = number();
        addLine(relative ? { x: current.x + x, y: current.y + y } : { x, y });
        pendingCommand = relative ? "l" : "L";
        implicitValues = true;
        break;
      }
      case "H": {
        const x = number();
        addLine({ x: relative ? current.x + x : x, y: current.y });
        pendingCommand = relative ? "h" : "H";
        implicitValues = true;
        break;
      }
      case "V": {
        const y = number();
        addLine({ x: current.x, y: relative ? current.y + y : y });
        pendingCommand = relative ? "v" : "V";
        implicitValues = true;
        break;
      }
      case "C": {
        const x1 = number();
        const y1 = number();
        const x2 = number();
        const y2 = number();
        const x = number();
        const y = number();
        const c1 = relative ? { x: current.x + x1, y: current.y + y1 } : { x: x1, y: y1 };
        const c2 = relative ? { x: current.x + x2, y: current.y + y2 } : { x: x2, y: y2 };
        const to = relative ? { x: current.x + x, y: current.y + y } : { x, y };
        addCubic(c1, c2, to);
        pendingCommand = relative ? "c" : "C";
        implicitValues = true;
        break;
      }
      case "S": {
        const x2 = number();
        const y2 = number();
        const x = number();
        const y = number();
        const previous = previousControl as Vec | null;
        const c1: Vec = previous
          ? { x: current.x * 2 - previous.x, y: current.y * 2 - previous.y }
          : { ...current };
        const c2 = relative ? { x: current.x + x2, y: current.y + y2 } : { x: x2, y: y2 };
        const to = relative ? { x: current.x + x, y: current.y + y } : { x, y };
        addCubic(c1, c2, to);
        pendingCommand = relative ? "s" : "S";
        implicitValues = true;
        break;
      }
      case "Q": {
        const qx = number();
        const qy = number();
        const x = number();
        const y = number();
        const control = relative ? { x: current.x + qx, y: current.y + qy } : { x: qx, y: qy };
        const to = relative ? { x: current.x + x, y: current.y + y } : { x, y };
        addCubic(
          { x: current.x + (control.x - current.x) * (2 / 3), y: current.y + (control.y - current.y) * (2 / 3) },
          { x: to.x + (control.x - to.x) * (2 / 3), y: to.y + (control.y - to.y) * (2 / 3) },
          to,
        );
        previousQuadControl = control;
        pendingCommand = relative ? "q" : "Q";
        implicitValues = true;
        break;
      }
      case "T": {
        const x = number();
        const y = number();
        const previous = previousQuadControl;
        const control: Vec = previous
          ? { x: current.x * 2 - previous.x, y: current.y * 2 - previous.y }
          : { ...current };
        const to = relative ? { x: current.x + x, y: current.y + y } : { x, y };
        addCubic(
          { x: current.x + (control.x - current.x) * (2 / 3), y: current.y + (control.y - current.y) * (2 / 3) },
          { x: to.x + (control.x - to.x) * (2 / 3), y: to.y + (control.y - to.y) * (2 / 3) },
          to,
        );
        previousQuadControl = control;
        pendingCommand = relative ? "t" : "T";
        implicitValues = true;
        break;
      }
      case "A": {
        const rx = number();
        const ry = number();
        const rotation = number();
        const large = flag();
        const sweep = flag();
        const x = number();
        const y = number();
        const to = relative ? { x: current.x + x, y: current.y + y } : { x, y };
        for (const cubic of arcToCubics(current, { x: rx, y: ry }, rotation, large === 1, sweep === 1, to)) {
          addCubic(cubic.c1, cubic.c2, cubic.to);
        }
        pendingCommand = relative ? "a" : "A";
        implicitValues = true;
        break;
      }
      case "Z": {
        if (active) {
          if (Math.hypot(current.x - start.x, current.y - start.y) > 1e-6) addLine(start);
          active.closed = true;
        }
        current = { ...start };
        previousControl = null;
        previousQuadControl = null;
        break;
      }
      default:
        throw new Error(`未知路径命令 ${cmd}`);
    }
  }
  if (subpaths.length === 0) throw new Error("路径没有可用子路径");
  return subpaths;
}

/** Convert an SVG elliptical arc to <=90deg cubic segments. */
function arcToCubics(
  from: Vec,
  radius: Vec,
  rotationDegrees: number,
  largeArc: boolean,
  sweep: boolean,
  to: Vec,
): CubicSegment[] {
  const rx = Math.abs(radius.x);
  const ry = Math.abs(radius.y);
  if (rx < 1e-9 || ry < 1e-9) {
    const c1 = { x: from.x + (to.x - from.x) / 3, y: from.y + (to.y - from.y) / 3 };
    const c2 = { x: from.x + ((to.x - from.x) * 2) / 3, y: from.y + ((to.y - from.y) * 2) / 3 };
    return [{ from: { ...from }, c1, c2, to: { ...to } }];
  }
  const phi = toRadians(rotationDegrees % 360);
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx = (from.x - to.x) / 2;
  const dy = (from.y - to.y) / 2;
  const x1p = cosPhi * dx + sinPhi * dy;
  const y1p = -sinPhi * dx + cosPhi * dy;
  let rx2 = rx * rx;
  let ry2 = ry * ry;
  const lambda = (x1p * x1p) / rx2 + (y1p * y1p) / ry2;
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx2 *= scale * scale;
    ry2 *= scale * scale;
  }
  const sign = largeArc === sweep ? -1 : 1;
  const numerator = Math.max(0, rx2 * ry2 - rx2 * y1p * y1p - ry2 * x1p * x1p);
  const denominator = rx2 * y1p * y1p + ry2 * x1p * x1p;
  const coef = denominator === 0 ? 0 : sign * Math.sqrt(numerator / denominator);
  const cxp = (coef * (rx * y1p)) / ry;
  const cyp = (coef * -(ry * x1p)) / rx;
  const cx = cosPhi * cxp - sinPhi * cyp + (from.x + to.x) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (from.y + to.y) / 2;
  const vectorAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const angle = Math.acos(Math.max(-1, Math.min(1, dot / (len || 1))));
    return ux * vy - uy * vx < 0 ? -angle : angle;
  };
  const startAngle = vectorAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let delta = vectorAngle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && delta > 0) delta -= Math.PI * 2;
  else if (sweep && delta < 0) delta += Math.PI * 2;
  const count = Math.min(MAX_ARCS, Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2))));
  const step = delta / count;
  const result: CubicSegment[] = [];
  const alpha = (4 / 3) * Math.tan(step / 4);
  let theta = startAngle;
  for (let i = 0; i < count; i += 1) {
    const t1 = theta;
    const t2 = theta + step;
    const point = (t: number) => ({
      x: cx + cosPhi * rx * Math.cos(t) - sinPhi * ry * Math.sin(t),
      y: cy + sinPhi * rx * Math.cos(t) + cosPhi * ry * Math.sin(t),
    });
    const derivative = (t: number) => ({
      x: -cosPhi * rx * Math.sin(t) - sinPhi * ry * Math.cos(t),
      y: -sinPhi * rx * Math.sin(t) + cosPhi * ry * Math.cos(t),
    });
    const p1 = point(t1);
    const p2 = point(t2);
    const d1 = derivative(t1);
    const d2 = derivative(t2);
    result.push({
      from: p1,
      c1: { x: p1.x + alpha * d1.x, y: p1.y + alpha * d1.y },
      c2: { x: p2.x - alpha * d2.x, y: p2.y - alpha * d2.y },
      to: p2,
    });
    theta = t2;
  }
  return result;
}

function cubicAt(segment: CubicSegment, t: number): Vec {
  const mt = 1 - t;
  return {
    x: mt * mt * mt * segment.from.x + 3 * mt * mt * t * segment.c1.x + 3 * mt * t * t * segment.c2.x + t * t * t * segment.to.x,
    y: mt * mt * mt * segment.from.y + 3 * mt * mt * t * segment.c1.y + 3 * mt * t * t * segment.c2.y + t * t * t * segment.to.y,
  };
}

/** Flatten one subpath to arc-length samples. */
export function sampleSubPath(subpath: SubPath, subdivisions = 24): PathSample {
  const points: Vec[] = [{ ...subpath.start }];
  for (const segment of subpath.segments) {
    for (let i = 1; i <= subdivisions; i += 1) {
      points.push(cubicAt(segment, i / subdivisions));
    }
  }
  const lengths = [0];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
    lengths.push(total);
  }
  return { points, lengths, totalLength: total };
}

export function samplePathData(input: string, subdivisions = 24): PathSample {
  const subpaths = parsePathData(input);
  const all: Vec[] = [];
  const lengths: number[] = [];
  let total = 0;
  for (const subpath of subpaths) {
    const sampled = sampleSubPath(subpath, subdivisions);
    if (all.length > 0) {
      total += Math.hypot(sampled.points[0]!.x - all[all.length - 1]!.x, sampled.points[0]!.y - all[all.length - 1]!.y);
    }
    for (let i = 0; i < sampled.points.length; i += 1) {
      all.push(sampled.points[i] as Vec);
      lengths.push(total + sampled.lengths[i]!);
    }
    total += sampled.totalLength;
  }
  return { points: all, lengths, totalLength: total };
}

export function pointAtProgress(sample: PathSample, progress: number): Vec {
  if (sample.points.length === 0) return { x: 0, y: 0 };
  if (progress <= 0 || sample.totalLength <= 0) return { ...sample.points[0]! };
  if (progress >= 1) return { ...sample.points[sample.points.length - 1]! };
  const target = progress * sample.totalLength;
  let low = 0;
  let high = sample.lengths.length - 1;
  while (low < high - 1) {
    const mid = Math.floor((low + high) / 2);
    if (sample.lengths[mid]! <= target) low = mid;
    else high = mid;
  }
  const a = sample.points[low]!;
  const b = sample.points[high]!;
  const span = sample.lengths[high]! - sample.lengths[low]!;
  const t = span <= 0 ? 0 : (target - sample.lengths[low]!) / span;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function tangentDegreesAtProgress(sample: PathSample, progress: number): number {
  if (sample.points.length < 2) return 0;
  const epsilon = Math.max(0.0001, 0.5 / Math.max(1, sample.totalLength));
  const a = pointAtProgress(sample, Math.max(0, progress - epsilon));
  const b = pointAtProgress(sample, Math.min(1, progress + epsilon));
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
}

/** Path data for a partial polyline (used by flow signals). */
export function partialPathFromPoints(points: Vec[], progress: number): string {
  if (points.length < 2 || progress <= 0) return "";
  const clamped = Math.min(1, Math.max(0, progress));
  const { points: sampled, lengths, totalLength } = samplePolyline(points);
  const target = clamped * totalLength;
  const out: Vec[] = [sampled[0]!];
  for (let i = 1; i < sampled.length; i += 1) {
    if (lengths[i]! <= target) out.push(sampled[i] as Vec);
    else {
      const prev = sampled[i - 1]!;
      const next = sampled[i]!;
      const span = lengths[i]! - lengths[i - 1]!;
      const t = span <= 0 ? 0 : (target - lengths[i - 1]!) / span;
      out.push({ x: prev.x + (next.x - prev.x) * t, y: prev.y + (next.y - prev.y) * t });
      break;
    }
  }
  return out.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ");
}

function samplePolyline(points: Vec[]): { points: Vec[]; lengths: number[]; totalLength: number } {
  const lengths = [0];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
    lengths.push(total);
  }
  return { points, lengths, totalLength: total };
}

export function serializeSubPaths(subpaths: SubPath[]): string {
  return pathToString(subpaths);
}

function pathToString(subpaths: SubPath[]): string {
  const parts: string[] = [];
  for (const subpath of subpaths) {
    parts.push(`M ${round(subpath.start.x)} ${round(subpath.start.y)}`);
    for (const segment of subpath.segments) {
      parts.push(
        `C ${round(segment.c1.x)} ${round(segment.c1.y)} ${round(segment.c2.x)} ${round(segment.c2.y)} ${round(segment.to.x)} ${round(segment.to.y)}`,
      );
    }
    if (subpath.closed) parts.push("Z");
  }
  return parts.join(" ");
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export interface MorphResult {
  d: string;
  mode: "direct" | "resampled";
  samples: number;
}

/**
 * Morph two paths. Compatible cubic structures interpolate control points
 * directly; otherwise both paths are resampled by arc length (same count) so
 * the result is always a valid path, never a mixed/duplicated command soup.
 */
export function morphPathData(from: string, to: string, progress: number): MorphResult | null {
  const t = Math.min(1, Math.max(0, progress));
  let a: SubPath[];
  let b: SubPath[];
  try {
    a = parsePathData(from);
    b = parsePathData(to);
  } catch {
    return null;
  }
  if (a.length !== b.length) {
    // Different subpath topology: fall back to one arc-length resampled outline.
    const count = 96;
    const sa = samplePathData(from, 24);
    const sb = samplePathData(to, 24);
    const parts: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const pa = pointAtProgress(sa, i / (count - 1));
      const pb = pointAtProgress(sb, i / (count - 1));
      parts.push(`${i === 0 ? "M" : "L"} ${round(pa.x + (pb.x - pa.x) * t)} ${round(pa.y + (pb.y - pa.y) * t)}`);
    }
    return { d: parts.join(" "), mode: "resampled", samples: count };
  }
  const compatible = a.every((sub, i) => sub.segments.length === b[i]!.segments.length);
  if (compatible) {
    const out = a.map((sub, i) => {
      const other = b[i]!;
      return {
        start: lerpVec(sub.start, other.start, t),
        closed: sub.closed && other.closed,
        segments: sub.segments.map((segment, j) => {
          const target = other.segments[j]!;
          return {
            from: lerpVec(segment.from, target.from, t),
            c1: lerpVec(segment.c1, target.c1, t),
            c2: lerpVec(segment.c2, target.c2, t),
            to: lerpVec(segment.to, target.to, t),
          };
        }),
      };
    });
    return { d: pathToString(out), mode: "direct", samples: a.reduce((sum, sub) => sum + sub.segments.length, 0) };
  }
  const count = Math.max(32, Math.min(512, 16 * Math.max(...a.map((s) => s.segments.length), ...b.map((s) => s.segments.length))));
  const resampled = resampleBoth(a, b, count, t);
  return { d: resampled, mode: "resampled", samples: count };
}

function lerpVec(a: Vec, b: Vec, t: number): Vec {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function resampleBoth(a: SubPath[], b: SubPath[], count: number, t: number): string {
  const parts: string[] = [];
  // Re-join subpaths by sampling each subpath separately and combining into one
  // continuous path only when both are single subpaths; otherwise emit one M/L
  // block per subpath with matched sample counts.
  for (let i = 0; i < a.length; i += 1) {
    const sa = sampleSubPath(a[i]!, Math.max(4, Math.ceil(count / Math.max(1, a[i]!.segments.length))));
    const sb = sampleSubPath(b[i]!, Math.max(4, Math.ceil(count / Math.max(1, b[i]!.segments.length))));
    const pointsA = resampleSample(sa, count);
    const pointsB = resampleSample(sb, count);
    pointsA.forEach((point, index) => {
      const target = pointsB[index]!;
      parts.push(`${index === 0 ? "M" : "L"} ${round(point.x + (target.x - point.x) * t)} ${round(point.y + (target.y - point.y) * t)}`);
    });
    if (a[i]!.closed && b[i]!.closed) parts.push("Z");
  }
  return parts.join(" ");
}

function resampleSample(sample: PathSample, count: number): Vec[] {
  if (sample.points.length === 0) return [];
  if (sample.points.length === 1) return new Array(count).fill(sample.points[0]);
  const points: Vec[] = [];
  for (let i = 0; i < count; i += 1) points.push(pointAtProgress(sample, i / Math.max(1, count - 1)));
  return points;
}

export interface MorphCompatibility {
  compatible: boolean;
  reason: string;
  subpaths: number;
}

export function morphCompatibility(from: string, to: string): MorphCompatibility {
  const a = parsePathData(from);
  const b = parsePathData(to);
  if (a.length !== b.length) {
    return { compatible: false, reason: `子路径数量不同（${a.length} vs ${b.length}）`, subpaths: Math.max(a.length, b.length) };
  }
  const compatible = a.every((sub, i) => sub.segments.length === b[i]!.segments.length);
  return {
    compatible,
    reason: compatible ? "命令结构兼容，可直接插值" : "命令结构不同，将按弧长重采样",
    subpaths: a.length,
  };
}

/** Validate path data without keeping derived data (throws on malformed). */
export function assertValidPath(d: string): void {
  parsePathData(d);
}

/** Bounding box of a flattened path. */
/**
 * Deterministic base path for non-path mask shapes:
 * - rect: sharp-corner rectangle path (no rounded corner is representable today)
 * - circle: 4 cubic Bézier segments with the standard kappa approximation
 * This is the documented contract for non-path mask morph.
 */
export function shapeToPathData(shape: "rect" | "circle", box: { x: number; y: number; w: number; h: number; cx: number; cy: number; r: number }): string {
  if (shape === "rect") {
    const { x, y, w, h } = box;
    return `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;
  }
  const kappa = 0.5522847498307936;
  const { cx, cy, r } = box;
  const k = r * kappa;
  return [
    `M ${cx + r} ${cy}`,
    `C ${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r}`,
    `C ${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy}`,
    `C ${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r}`,
    `C ${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy}`,
    "Z",
  ].join(" ");
}

export function pathBounds(d: string): { x: number; y: number; w: number; h: number } {
  const sample = samplePathData(d, 16);
  if (sample.points.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of sample.points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Points string ("x1,y1 x2,y2 ...") to vectors. */
export function parsePoints(value: string): Vec[] {
  const numbers = value.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g);
  if (!numbers || numbers.length < 4 || numbers.length % 2 !== 0) return [];
  const points: Vec[] = [];
  for (let i = 0; i < numbers.length; i += 2) {
    const x = Number(numbers[i]);
    const y = Number(numbers[i + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
    points.push({ x, y });
  }
  return points;
}

export function isFiniteNumber(value: number): boolean {
  return isFinitePositive(value);
}
