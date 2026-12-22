export interface Point {
  x: number;
  y: number;
}

export interface FlowEdge {
  fromId: string;
  toId: string;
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
