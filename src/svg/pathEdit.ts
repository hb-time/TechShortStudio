import { parsePathData, serializeSubPaths, type SubPath, type Vec } from "./path";

export type PathField = "start" | "to" | "c1" | "c2";

export interface PathPointRef {
  subpath: number;
  segment: number;
  field: PathField;
}

/** All draggable anchors/control handles for a path. */
export function pathEditPoints(d: string): { ref: PathPointRef; point: Vec; kind: "anchor" | "control" }[] {
  const subpaths = parsePathData(d);
  const points: { ref: PathPointRef; point: Vec; kind: "anchor" | "control" }[] = [];
  subpaths.forEach((sub, subpath) => {
    points.push({ ref: { subpath, segment: 0, field: "start" }, point: { ...sub.start }, kind: "anchor" });
    sub.segments.forEach((segment, index) => {
      points.push({ ref: { subpath, segment: index, field: "c1" }, point: { ...segment.c1 }, kind: "control" });
      points.push({ ref: { subpath, segment: index, field: "c2" }, point: { ...segment.c2 }, kind: "control" });
      points.push({ ref: { subpath, segment: index, field: "to" }, point: { ...segment.to }, kind: "anchor" });
    });
  });
  return points;
}

function setAnchor(subpaths: SubPath[], subpath: number, segment: number, field: "start" | "to", point: Vec): void {
  const sub = subpaths[subpath];
  if (!sub) return;
  if (field === "start") {
    sub.start = { ...point };
    if (sub.segments[0]) sub.segments[0].from = { ...point };
    // A closed subpath repeats the start as its final segment endpoint. Moving
    // only sub.start leaves that endpoint behind and the next serialization
    // opens a gap/adds a synthetic segment. Move the closing endpoint with it.
    if (sub.closed) {
      const closing = sub.segments[sub.segments.length - 1];
      if (closing) closing.to = { ...point };
    }
    return;
  }
  const current = sub.segments[segment];
  if (!current) return;
  current.to = { ...point };
  const next = sub.segments[segment + 1];
  if (next) next.from = { ...point };
}

/** Move one anchor/control point and return a valid serialized path. */
export function movePathPoint(d: string, ref: PathPointRef, point: Vec): string {
  const subpaths = parsePathData(d);
  const sub = subpaths[ref.subpath];
  if (!sub) return d;
  if (ref.field === "start" || ref.field === "to") {
    setAnchor(subpaths, ref.subpath, ref.segment, ref.field, point);
  } else {
    const segment = sub.segments[ref.segment];
    if (!segment) return d;
    segment[ref.field] = { ...point };
    if (ref.segment === 0 && ref.field === "c1") segment.from = { ...segment.from };
  }
  return serializeSubPaths(subpaths);
}

/** Insert a new anchor at the midpoint of the segment adjacent to the given point. */
export function insertPathAnchor(d: string, ref: PathPointRef): string {
  const subpaths = parsePathData(d);
  const sub = subpaths[ref.subpath];
  if (!sub) return d;
  const segmentIndex = ref.field === "start" ? 0 : ref.segment;
  const segment = sub.segments[segmentIndex];
  if (!segment) return d;
  const mid = (a: Vec, b: Vec): Vec => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const p01 = mid(segment.from, segment.c1);
  const p12 = mid(segment.c1, segment.c2);
  const p23 = mid(segment.c2, segment.to);
  const p012 = mid(p01, p12);
  const p123 = mid(p12, p23);
  const center = mid(p012, p123);
  const first = { from: { ...segment.from }, c1: p01, c2: p012, to: center };
  const second = { from: { ...center }, c1: p123, c2: p23, to: { ...segment.to } };
  sub.segments.splice(segmentIndex, 1, first, second);
  return serializeSubPaths(subpaths);
}

/** Delete an anchor segment and keep the path valid; returns null when the subpath itself is removed. */
export function deletePathAnchor(d: string, ref: PathPointRef): string | null {
  const subpaths = parsePathData(d);
  const sub = subpaths[ref.subpath];
  if (!sub) return d;
  if (ref.field === "start") {
    if (sub.segments.length === 0) {
      const remaining = subpaths.filter((_, index) => index !== ref.subpath);
      return remaining.length > 0 ? serializeSubPaths(remaining) : null;
    }
    sub.start = { ...sub.segments[0]!.to };
    sub.segments.shift();
    if (sub.segments[0]) sub.segments[0].from = { ...sub.start };
  } else if (ref.field === "to") {
    const index = ref.segment;
    if (!sub.segments[index]) return d;
    const previous = sub.segments[index - 1];
    sub.segments.splice(index, 1);
    const next = sub.segments[index];
    if (previous && next) next.from = { ...previous.to };
  } else {
    return d;
  }
  if (sub.segments.length === 0 && !sub.closed) {
    const remaining = subpaths.filter((_, itemIndex) => itemIndex !== ref.subpath);
    return remaining.length > 0 ? serializeSubPaths(remaining) : null;
  }
  return serializeSubPaths(subpaths);
}

/** Reverse the drawing direction of every subpath. */
export function reversePathData(d: string): string {
  const subpaths = parsePathData(d);
  const reversed = subpaths.map((sub) => {
    const last = sub.segments[sub.segments.length - 1];
    const start = last ? last.to : sub.start;
    const segments = [...sub.segments].reverse().map((segment) => ({
      from: segment.to,
      c1: segment.c2,
      c2: segment.c1,
      to: segment.from,
    }));
    return { start, segments, closed: sub.closed };
  });
  return serializeSubPaths(reversed);
}

/** Start/end points and direction metadata for Inspector/Canvas labels. */
export function pathEndpoints(d: string): { start: Vec; end: Vec; closed: boolean; segments: number } {
  const subpaths = parsePathData(d);
  const first = subpaths[0];
  const lastSub = subpaths[subpaths.length - 1];
  return {
    start: first ? first.start : { x: 0, y: 0 },
    end: lastSub ? lastSub.segments[lastSub.segments.length - 1]?.to ?? lastSub.start : { x: 0, y: 0 },
    closed: subpaths.every((sub) => sub.closed),
    segments: subpaths.reduce((sum, sub) => sum + sub.segments.length, 0),
  };
}
