import { describe, expect, it } from "vitest";
import { compileSpec } from "../src/compiler/compile";
import { elementMotion } from "../src/engine/actionMath";
import type { CompiledAction } from "../src/compiler/timeline";
import type { Action } from "../src/schema/actions";
import { SvgElementSchema } from "../src/schema/elements";
import type { SvgElement } from "../src/schema/elements";
import type { SvgNode } from "../src/schema/svg";
import { importSvg, SvgImportError } from "../src/svg/import";
import { morphCompatibility, morphPathData, parsePathData, parsePoints, pointAtProgress, samplePathData, tangentDegreesAtProgress } from "../src/svg/path";
import { movePathPoint, pathEditPoints, pathEndpoints, reversePathData, insertPathAnchor, deletePathAnchor } from "../src/svg/pathEdit";
import { evaluateNodePose, nodeLocalBounds, gradientAt, gradientStopsAt, maskAt, springProgress, trackConflicts, trackValue, walkNodes } from "../src/svg/evaluate";
import { resolveCameraKeyframes } from "../src/svg/cameraTracking";
import { clone, EXAMPLES } from "./helpers";

function rectNode(overrides: Partial<SvgNode> = {}): SvgNode {
  return {
    id: "box",
    type: "rect",
    hidden: false,
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 },
    style: { opacity: 1, fill: "#336699", stroke: "none", strokeWidth: 1, visible: true },
    geometry: { x: 0, y: 0, width: 100, height: 100 },
    repeat: { count: 1, offsetX: 0, offsetY: 0, delayFrames: 0 },
    children: [],
    ...overrides,
  };
}

function svgElement(overrides: Record<string, unknown> = {}): SvgElement {
  return SvgElementSchema.parse({
    id: "motion",
    type: "svg",
    layer: 2,
    rect: { x: 0, y: 0, w: 1080, h: 1920 },
    bleed: true,
    viewBox: { x: 0, y: 0, w: 1080, h: 1920 },
    nodes: [rectNode()],
    tracks: [],
    defs: { gradients: [], masks: [] },
    ...overrides,
  });
}

describe("SVG path engine", () => {
  it("parses all supported commands and samples arc length", () => {
    const d = "M 0 0 H 100 V 100 Q 50 120 0 100 T -100 100 A 40 20 0 0 1 60 40 Z";
    const subpaths = parsePathData(d);
    expect(subpaths).toHaveLength(1);
    const sample = samplePathData(d, 16);
    expect(sample.totalLength).toBeGreaterThan(100);
    expect(pointAtProgress(sample, 0.5).x).toBeDefined();
    expect(Number.isFinite(tangentDegreesAtProgress(sample, 0.5))).toBe(true);
    expect(parsePoints("1,2 3 4")).toEqual([{ x: 1, y: 2 }, { x: 3, y: 4 }]);
    expect(() => parsePathData("M 0")).toThrow();
    expect(() => parsePathData("X 1 2")).toThrow();
  });

  it("computes group bounds from transformed children for camera tracking", () => {
    const element = svgElement({
      nodes: [
        {
          ...rectNode({ id: "group", type: "g", transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 }, geometry: {} }),
          children: [rectNode({ id: "child", geometry: { x: 40, y: 60, width: 100, height: 50 } })],
        },
      ],
    });
    const bounds = nodeLocalBounds(element.nodes[0]!);
    expect(bounds.x).toBeCloseTo(40, 5);
    expect(bounds.y).toBeCloseTo(60, 5);
    expect(bounds.w).toBeCloseTo(100, 5);
    expect(bounds.h).toBeCloseTo(50, 5);
  });

  it("morphs compatible paths directly and incompatible topology by resampling", () => {
    const a = "M 0 0 L 100 0 L 100 100 Z";
    const b = "M 50 50 L 150 50 L 150 150 Z";
    const direct = morphPathData(a, b, 0.5);
    expect(direct?.mode).toBe("direct");
    expect(parsePathData(direct?.d ?? "")).toHaveLength(1);
    expect(morphCompatibility(a, b).compatible).toBe(true);

    const c = "M 0 0 L 100 0 L 100 100 Z M 200 0 L 300 0 L 300 100 Z";
    const resampled = morphPathData(a, c, 0.5);
    expect(resampled?.mode).toBe("resampled");
    expect(parsePathData(resampled?.d ?? "")).toHaveLength(1);
    expect(morphCompatibility(a, c).compatible).toBe(false);
  });
});

describe("SVG node property tracks", () => {
  const element = svgElement({
    tracks: [
      { id: "t-x", targetId: "box", property: "x", keyframes: [{ frame: 0, value: 0 }, { frame: 10, value: 100 }] },
      { id: "t-opacity", targetId: "box", property: "opacity", keyframes: [{ frame: 0, value: 0, easing: "linear" }, { frame: 10, value: 1, easing: "linear" }] },
      { id: "t-fill", targetId: "box", property: "fill", keyframes: [{ frame: 0, value: "#000000" }, { frame: 10, value: "#ffffff" }] },
    ],
  });
  it("interpolates numbers and colors from integer frames", () => {
    expect(trackValue(element, "box", "x", 5)).toBeCloseTo(50, 6);
    expect(trackValue(element, "box", "opacity", 5)).toBeCloseTo(0.5, 6);
    expect(trackValue(element, "box", "fill", 5)).toBe("#808080");
    expect(trackValue(element, "box", "x", 0)).toBe(0);
    expect(trackValue(element, "box", "x", 100)).toBe(100);
    expect(trackValue(element, "box", "stroke", 5)).toBeNull();
    const pose = evaluateNodePose(element, rectNode(), 5);
    expect(pose.x).toBeCloseTo(50, 6);
    expect(pose.opacity).toBeCloseTo(0.5, 6);
  });

  it("detects duplicate target/property tracks", () => {
    const conflict = svgElement({
      tracks: [
        { id: "a", targetId: "box", property: "x", keyframes: [{ frame: 0, value: 0 }] },
        { id: "b", targetId: "box", property: "x", keyframes: [{ frame: 0, value: 1 }] },
      ],
    });
    expect(trackConflicts(conflict)).toHaveLength(1);
  });

  it("computes deterministic spring values", () => {
    const config = { stiffness: 170, damping: 20, mass: 1 };
    const at5 = springProgress(5, 30, config);
    expect(at5).toBe(springProgress(5, 30, config));
    expect(at5).toBeGreaterThan(0);
    expect(springProgress(0, 30, config)).toBe(0);
    expect(springProgress(40, 30, config)).toBeCloseTo(1, 2);
  });

  it("supports repeat/stagger and path following", () => {
    const pathElement = svgElement({
      nodes: [
        { ...rectNode(), id: "curve", type: "path", style: { opacity: 1, fill: "none", stroke: "#ff0000", strokeWidth: 4, visible: true }, geometry: { d: "M 0 0 C 0 300 300 300 300 0" } },
        { ...rectNode({ id: "dot", geometry: { x: -10, y: -10, width: 20, height: 20 } }), pathMotion: { nodeId: "curve", orient: true, offset: 0 }, repeat: { count: 3, offsetX: 0, offsetY: 0, delayFrames: 5 } },
      ],
      tracks: [{ id: "prog", targetId: "dot", property: "pathProgress", keyframes: [{ frame: 0, value: 0 }, { frame: 30, value: 1, easing: "linear" }] }],
    });
    const nodes = walkNodes(pathElement, 15);
    const dots = nodes.filter((entry) => entry.node.id === "dot");
    expect(dots).toHaveLength(3);
    expect(dots[0]!.pose.pathProgress).toBeCloseTo(0.5, 6);
    expect(dots[1]!.pose.pathProgress).toBeCloseTo(2 / 6, 6);
    expect(dots[0]!.pose.rotation).toBeGreaterThan(0);
    expect(new Set(dots.map((entry) => entry.matrix[4])).size).toBeGreaterThan(1);
  });
});

describe("safe SVG import", () => {
  const complex = `<svg viewBox="0 0 200 100" width="200" height="100">
    <defs>
      <linearGradient id="g1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>
      <clipPath id="clip1"><rect x="0" y="0" width="100" height="100"/></clipPath>
    </defs>
    <g id="group" transform="translate(10 20) rotate(15)" opacity="0.8">
      <path id="curve" d="M 0 0 C 0 50 50 50 50 0" fill="none" stroke="url(#g1)" stroke-width="3"/>
      <rect id="r" x="10" y="10" width="20" height="30" fill="#ff0000" clip-path="url(#clip1)"/>
      <circle cx="50" cy="50" r="10" fill="url(#g1)"/>
      <ellipse cx="80" cy="20" rx="10" ry="5"/>
      <line x1="0" y1="0" x2="100" y2="0"/>
      <polyline points="0,0 10,10 20,0"/>
      <polygon points="0,0 10,10 20,0"/>
      <text x="0" y="90" font-size="12">Hello</text>
    </g>
  </svg>`;
  it("imports supported shapes, groups, gradients, masks and rewrites ids", () => {
    const imported = importSvg(complex);
    expect(imported.viewBox).toEqual({ x: 0, y: 0, w: 200, h: 100 });
    expect(imported.nodes[0]?.type).toBe("g");
    expect(imported.nodes[0]?.children.map((child) => child.type)).toEqual(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text"]);
    expect(imported.defs.gradients).toHaveLength(1);
    expect(imported.defs.masks[0]?.usage).toBe("clip");
    const all = imported.nodes[0]!.children;
    expect(all.find((node) => node.type === "rect")?.style.clipPathId).toBe(imported.defs.masks[0]?.id);
    expect(all.find((node) => node.id === "curve")?.style.stroke).toContain("url(#");
    expect(imported.nodes[0]!.transform.rotation).toBeCloseTo(15, 5);
  });

  it("rejects scripts, events, external refs and invalid geometry", () => {
    expect(() => importSvg(`<svg viewBox="0 0 10 10"><script>alert(1)</script></svg>`)).toThrow(SvgImportError);
    expect(() => importSvg(`<svg viewBox="0 0 10 10"><rect onClick="x()" width="1" height="1"/></svg>`)).toThrow(SvgImportError);
    expect(() => importSvg(`<svg viewBox="0 0 10 10"><rect fill="url(https://evil/x)" width="1" height="1"/></svg>`)).toThrow(SvgImportError);
    expect(() => importSvg(`<svg viewBox="0 0 10 10"><path d="M 0" /></svg>`)).toThrow(SvgImportError);
  });

  it("documents unsupported features as explicit import failures (no silent loss)", () => {
    expect(() => importSvg(`<svg viewBox="0 0 10 10"><rect transform="skewX(12)" width="1" height="1"/></svg>`)).toThrow(/skew/i);
    expect(() => importSvg(`<svg viewBox="0 0 10 10"><use href="#x"/></svg>`)).toThrow(/禁止|不支持|unsupported/i);
    expect(() => importSvg(`<svg viewBox="0 0 10 10"><rect filter="url(#f)" width="1" height="1"/></svg>`)).toThrow(/禁止|不支持|unsupported|属性/i);
    expect(() => importSvg(`<svg viewBox="0 0 10 10"><foreignObject width="1" height="1"/></svg>`)).toThrow(/禁止|不支持|unsupported/i);
  });
});

describe("SVG path editing", () => {
  it("moves anchors/controls and reverses direction with valid path data", () => {
    const d = "M 0 0 C 10 0 20 10 30 10 L 40 0";
    const points = pathEditPoints(d);
    expect(points.length).toBeGreaterThan(4);
    const anchor = points.find((point) => point.ref.segment === 1 && point.ref.field === "to")!;
    const moved = movePathPoint(d, anchor.ref, { x: 42, y: 12 });
    const parsed = parsePathData(moved);
    expect(parsed[0]?.segments[1]?.to).toEqual({ x: 42, y: 12 });
    const reversed = reversePathData(d);
    const before = pathEndpoints(d);
    const after = pathEndpoints(reversed);
    expect(after.start).toEqual(before.end);
    expect(after.end).toEqual(before.start);
    expect(parsePathData(reversed)[0]?.segments.length).toBe(before.segments);
  });

  it("keeps a closed path closed when the start anchor moves (no extra segment/gap)", () => {
    const d = "M 0 0 L 100 0 L 100 100 L 0 100 Z";
    const before = parsePathData(d)[0]!;
    const start = pathEditPoints(d).find((point) => point.ref.field === "start")!;
    const moved = movePathPoint(d, start.ref, { x: 10, y: 10 });
    const after = parsePathData(moved)[0]!;
    expect(after.closed).toBe(true);
    expect(after.segments.length).toBe(before.segments.length);
    expect(after.start).toEqual({ x: 10, y: 10 });
    expect(after.segments.at(-1)?.to).toEqual(after.start);
    const gap = Math.hypot(
      (after.segments.at(-1)?.to.x ?? 0) - after.start.x,
      (after.segments.at(-1)?.to.y ?? 0) - after.start.y,
    );
    expect(gap).toBeLessThan(1e-9);
  });

  it("inserts and deletes anchors while keeping valid cubic geometry", () => {
    const d = "M 0 0 C 10 0 20 10 30 10 L 40 0";
    const inserted = insertPathAnchor(d, { subpath: 0, segment: 0, field: "start" });
    expect(() => parsePathData(inserted)).not.toThrow();
    const beforeAnchors = pathEditPoints(d).filter((point) => point.kind === "anchor").length;
    const afterAnchors = pathEditPoints(inserted).filter((point) => point.kind === "anchor").length;
    expect(afterAnchors).toBe(beforeAnchors + 1);
    const deleted = deletePathAnchor(inserted, { subpath: 0, segment: 0, field: "to" });
    expect(deleted).not.toBeNull();
    expect(() => parsePathData(deleted ?? "")).not.toThrow();
    expect(pathEditPoints(deleted ?? "").filter((point) => point.kind === "anchor").length).toBe(afterAnchors - 1);
    const startDeleted = deletePathAnchor(d, { subpath: 0, segment: 0, field: "start" });
    expect(startDeleted).not.toBeNull();
    expect(() => parsePathData(startDeleted ?? "")).not.toThrow();
  });
});

describe("SVG defs animation", () => {
  const element = svgElement({
    defs: {
      gradients: [
        { id: "grad", type: "linear", x1: 0, y1: 0, x2: 1, y2: 0, cx: 0.5, cy: 0.5, r: 0.5, stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#ffffff" }] },
      ],
      masks: [
        { id: "veil", usage: "mask", shape: "path", x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0, r: 0, d: "M 0 0 L 100 0 L 100 100 L 0 100 Z", morph: { d: "M 20 20 L 80 20 L 100 100 L 0 80 Z", mode: "resample" }, opacity: 1 },
      ],
    },
    tracks: [
      { id: "stop-color", targetId: "grad", property: "gradientStopColor", stopIndex: 0, keyframes: [{ frame: 0, value: "#000000" }, { frame: 10, value: "#ff0000" }] },
      { id: "stop-offset", targetId: "grad", property: "gradientStopOffset", stopIndex: 1, keyframes: [{ frame: 0, value: 1 }, { frame: 10, value: 0.6 }] },
      { id: "veil-progress", targetId: "veil", property: "maskMorphProgress", keyframes: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }] },
    ],
  });

  it("animates per-stop gradient colors and positions", () => {
    const gradient = element.defs.gradients[0]!;
    const at5 = gradientAt(element, gradient, 5);
    expect(at5.stops.some((stop) => stop.color === "#800000")).toBe(true);
    expect(at5.stops.some((stop) => Math.abs(stop.offset - 0.8) < 0.001)).toBe(true);
    const at10 = gradientAt(element, gradient, 10);
    expect(at10.stops.some((stop) => stop.color === "#ff0000")).toBe(true);
    expect(at10.stops.some((stop) => Math.abs(stop.offset - 0.6) < 0.001)).toBe(true);
  });

  it("morphs gradient stop counts with the documented resampling contract", () => {
    const from = [{ offset: 0, color: "#000000" }, { offset: 1, color: "#ffffff" }];
    const to = [{ offset: 0, color: "#ff0000" }, { offset: 0.5, color: "#00ff00" }, { offset: 1, color: "#0000ff" }];
    expect(gradientStopsAt(from, to, 0)).toEqual(from);
    expect(gradientStopsAt(from, to, 1)).toEqual(to);
    const mid = gradientStopsAt(from, to, 0.5);
    expect(mid.length).toBeGreaterThanOrEqual(3);
    expect(mid.every((stop) => stop.offset >= 0 && stop.offset <= 1)).toBe(true);
    expect(mid.filter((stop) => stop.offset === 0.5)).toHaveLength(1);

    const el = svgElement({
      defs: {
        gradients: [{ id: "count-grad", type: "linear", x1: 0, y1: 0, x2: 1, y2: 0, cx: 0.5, cy: 0.5, r: 0.5, stops: from, morphStops: to, morphMode: "resample" }],
        masks: [],
      },
      tracks: [{ id: "count-progress", targetId: "count-grad", property: "gradientMorphProgress", keyframes: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }] }],
    });
    const gradient = el.defs.gradients[0]!;
    expect(gradientAt(el, gradient, 10).stops).toEqual(to);
  });

  it("morphs a path mask and keeps valid clip geometry", () => {
    const mask = element.defs.masks[0]!;
    const at0 = maskAt(element, mask, 0);
    const at10 = maskAt(element, mask, 10);
    expect(() => parsePathData(at0.d ?? "")).not.toThrow();
    expect(() => parsePathData(at10.d ?? "")).not.toThrow();
    expect(at10.d).not.toBe(at0.d);
  });

  it("morphs non-path rect and circle masks through documented base paths", () => {
    for (const shape of ["rect", "circle"] as const) {
      const mask = {
        id: `mask-${shape}`,
        usage: "clip" as const,
        shape,
        x: 10,
        y: 10,
        w: 80,
        h: 40,
        cx: 50,
        cy: 40,
        r: 25,
        opacity: 1,
        morph: { d: "M 20 20 L 80 20 L 100 100 L 0 80 Z", mode: "resample" as const },
      };
      const el = svgElement({
        defs: { gradients: [], masks: [mask] },
        tracks: [{ id: `${mask.id}-p`, targetId: mask.id, property: "maskMorphProgress", keyframes: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }] }],
      });
      const def = el.defs.masks[0]!;
      const at0 = maskAt(el, def, 0);
      const at10 = maskAt(el, def, 10);
      expect(at0.shape).toBe("path");
      expect(at10.shape).toBe("path");
      expect(() => parsePathData(at0.d ?? "")).not.toThrow();
      expect(() => parsePathData(at10.d ?? "")).not.toThrow();
      expect(at10.d).not.toBe(at0.d);
    }
  });
});

describe("camera node lock semantics", () => {
  it("tracks a node when locked and stops tracking when unlocked", () => {
    const spec = clone(EXAMPLES["rest-api"]) as any;
    const scene = spec.scenes[0];
    scene.elements.push(svgElement({ rect: { x: 0, y: 0, w: 1080, h: 1920 }, bleed: true }));
    const locked = clone(spec);
    locked.scenes[0].actions.push({ id: "lock", kind: "camera", atFrame: 10, durationFrames: 20, payload: { targetId: "motion", nodeId: "box", zoom: 2, lock: "center" } });
    const unlocked = clone(spec);
    unlocked.scenes[0].actions.push({ id: "unlock", kind: "camera", atFrame: 10, durationFrames: 20, payload: { targetId: "motion", nodeId: "box", zoom: 2, lock: "unlock" } });
    const a = compileSpec(locked);
    const b = compileSpec(unlocked);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.timeline.scenes[0]?.camera.some((keyframe) => keyframe.trackNodeId === "box")).toBe(true);
    expect(b.timeline.scenes[0]?.camera.some((keyframe) => keyframe.trackNodeId === "box")).toBe(false);
  });

  it("follow mode translates the camera with node movement without re-centering", () => {
    const spec = clone(EXAMPLES["rest-api"]) as any;
    const scene = spec.scenes[0];
    const svg = svgElement({
      tracks: [{ id: "box-x", targetId: "box", property: "x", keyframes: [{ frame: 0, value: 0 }, { frame: 30, value: 300 }] }],
    });
    scene.elements.push(svg);
    scene.actions.push({ id: "follow", kind: "camera", atFrame: 0, durationFrames: 30, payload: { targetId: "motion", nodeId: "box", zoom: 1, lock: "follow" } });
    const result = compileSpec(spec);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const compiledScene = result.timeline.scenes[0]!;
    const camera = resolveCameraKeyframes(compiledScene, result.timeline.width, result.timeline.height);
    const start = camera.find((keyframe) => keyframe.role === "shot-start") ?? camera[0]!;
    const end = camera.find((keyframe) => keyframe.role === "shot-end") ?? camera[camera.length - 1]!;
    expect(end.viewport.w).toBeCloseTo(start.viewport.w, 3);
    expect(end.viewport.x - start.viewport.x).toBeCloseTo(300, 1);
    expect(end.viewport.y - start.viewport.y).toBeCloseTo(0, 1);
  });
});

describe("SVG compile + custom easing", () => {
  it("compiles an SVG element with tracks and camera node tracking", () => {
    const spec = clone(EXAMPLES["rest-api"]) as any;
    const scene = spec.scenes[0];
    const svg = svgElement({ rect: { x: 0, y: 0, w: 1080, h: 1920 }, bleed: true });
    scene.elements.push(svg);
    scene.actions.push({
      id: "cam-node",
      kind: "camera",
      atFrame: 10,
      durationFrames: 20,
      payload: { targetId: "motion", nodeId: "box", zoom: 2 },
    });
    const result = compileSpec(spec);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const compiled = result.timeline.scenes[0]!;
    expect(compiled.elements.some((element) => element.id === "motion" && element.type === "svg")).toBe(true);
    expect(compiled.camera.some((keyframe) => keyframe.trackNodeId === "box")).toBe(true);
  });

  it("rejects invalid SVG tracks, paths and camera node refs", () => {
    const spec = clone(EXAMPLES["rest-api"]) as any;
    const scene = spec.scenes[0];
    const bad = svgElement({
      tracks: [
        { id: "bad-target", targetId: "ghost", property: "x", keyframes: [{ frame: 0, value: 0 }] },
        { id: "dup-frame", targetId: "box", property: "opacity", keyframes: [{ frame: 5, value: 0 }, { frame: 5, value: 1 }] },
      ],
    });
    const node = bad.nodes[0] as SvgNode;
    node.geometry = { ...node.geometry, width: 0 };
    scene.elements.push(bad);
    scene.actions.push({ id: "cam-bad", kind: "camera", atFrame: 5, durationFrames: 10, payload: { targetId: "motion", nodeId: "ghost", zoom: 2 } });
    const result = compileSpec(spec);
    expect(result.ok).toBe(false);
    const codes = result.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes).toContain("SVG_TRACK_TARGET");
    expect(codes).toContain("SVG_KEYFRAME_FRAME");
    expect(codes).toContain("SVG_GEOMETRY");
    expect(codes).toContain("CAMERA_NODE");
  });

  it("honours custom cubic-bezier easing for enter/exit", () => {
    const element = {
      id: "e",
      type: "text",
      rect: { x: 0, y: 0, w: 10, h: 10 },
      layer: 1,
      bleed: false,
      role: "body",
      content: "x",
      align: "left",
      tone: "neutral",
      animation: "fade",
    };
    const action = { id: "enter", kind: "enter", atFrame: 0, durationFrames: 10, easing: "linear", easingBezier: [0, 0, 1, 1], targetId: "e" } as Action;
    const compiledAction: CompiledAction = { sceneId: "s", action, globalStart: 0, globalEnd: 10 };
    expect(elementMotion(element as any, [compiledAction], 5).presence).toBeCloseTo(0.5, 5);
  });
});
