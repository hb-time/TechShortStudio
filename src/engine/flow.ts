export interface Point {
  x: number;
  y: number;
}

export interface FlowEdge {
  fromId: string;
  toId: string;
  d?: string;
}

import { samplePathData, type PathSample } from "../svg/path";

/** Path data for a flow edge; falls back to a straight segment between centers. */
export function edgePathData(edge: FlowEdge, from: Point, to: Point): string {
  if (edge.d) return edge.d;
  return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
}

/** Concatenated arc-length sample for a route, following each edge's d curve. */
export function routePathSample(
  route: string[],
  edges: FlowEdge[],
  center: (id: string) => Point | null,
): PathSample | null {
  if (route.length < 2) return null;
  const allPoints: Point[] = [];
  const lengths: number[] = [];
  let total = 0;
  for (let i = 1; i < route.length; i += 1) {
    const fromId = route[i - 1] as string;
    const toId = route[i] as string;
    const from = center(fromId);
    const to = center(toId);
    if (!from || !to) return null;
    const edge =
      edges.find((item) => item.fromId === fromId && item.toId === toId) ??
      edges.find((item) => item.fromId === toId && item.toId === fromId);
    const d = edge ? edgePathData(edge, from, to) : `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
    let sample: PathSample;
    try {
      sample = samplePathData(d, 24);
    } catch {
      sample = samplePathData(`M ${from.x} ${from.y} L ${to.x} ${to.y}`, 4);
    }
    const startPoint = sample.points[0] ?? from;
    if (allPoints.length > 0) {
      total += Math.hypot(startPoint.x - (allPoints[allPoints.length - 1] as Point).x, startPoint.y - (allPoints[allPoints.length - 1] as Point).y);
    }
    sample.points.forEach((point, index) => {
      allPoints.push(point);
      lengths.push(total + sample.lengths[index]!);
    });
    total += sample.totalLength;
  }
  return { points: allPoints, lengths, totalLength: total };
}

/** Shortest directed path between two nodes, inclusive endpoints. */
export function shortestPath(
  edges: FlowEdge[],
  from: string,
  to: string,
): string[] {
  if (from === to) return [from];
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const list = adjacency.get(edge.fromId) ?? [];
    list.push(edge.toId);
    adjacency.set(edge.fromId, list);
  }
  const previous = new Map<string, string>();
  const queue = [from];
  const seen = new Set([from]);
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const next of adjacency.get(current) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      previous.set(next, current);
      if (next === to) {
        const path = [to];
        let node = to;
        while (node !== from) {
          node = previous.get(node) as string;
          path.unshift(node);
        }
        return path;
      }
      queue.push(next);
    }
  }
  return [];
}

export function segmentLengths(points: Point[]): number[] {
  const lengths: number[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i] as Point;
    const b = points[i + 1] as Point;
    lengths.push(Math.hypot(b.x - a.x, b.y - a.y));
  }
  return lengths;
}

export function polylineLength(points: Point[]): number {
  return segmentLengths(points).reduce((sum, length) => sum + length, 0);
}

/** Point at a normalized progress (0..1) along a polyline. */
export function pointAtProgress(points: Point[], progress: number): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0] as Point;
  const clamped = Math.min(1, Math.max(0, progress));
  const lengths = segmentLengths(points);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total === 0) return points[0] as Point;
  let remaining = clamped * total;
  for (let i = 0; i < lengths.length; i += 1) {
    const length = lengths[i] as number;
    if (remaining <= length) {
      const a = points[i] as Point;
      const b = points[i + 1] as Point;
      const t = length === 0 ? 0 : remaining / length;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    remaining -= length;
  }
  return points[points.length - 1] as Point;
}

/** SVG path data for the first `progress` fraction of a polyline. */
export function partialPathData(points: Point[], progress: number): string {
  if (points.length < 2) return "";
  const clamped = Math.min(1, Math.max(0, progress));
  if (clamped <= 0) return "";
  const end = pointAtProgress(points, clamped);
  const lengths = segmentLengths(points);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let remaining = clamped * total;
  const parts = [`M ${(points[0] as Point).x} ${(points[0] as Point).y}`];
  for (let i = 0; i < lengths.length; i += 1) {
    const length = lengths[i] as number;
    const next = points[i + 1] as Point;
    if (remaining >= length) {
      parts.push(`L ${next.x} ${next.y}`);
      remaining -= length;
    } else {
      parts.push(`L ${end.x} ${end.y}`);
      break;
    }
  }
  return parts.join(" ");
}
