import { describe, expect, it } from "vitest";
import { VideoSpecSchema } from "../src/schema/spec";
import { SvgElementSchema } from "../src/schema/elements";
import { compileSpec } from "../src/compiler/compile";
import { cameraViewportAt } from "../src/compiler/cameraFollow";
import { cameraTransform, worldToScreen } from "../src/compiler/camera";
import { evaluateSingleNode, nodeMorphData, svgWorldCenter } from "../src/svg/evaluate";
import { pointAtProgress, samplePathData } from "../src/svg/path";

const transform = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 };
const style = { opacity: 1, fill: "none", stroke: "none", strokeWidth: 1, visible: true };

function followSpec(mode: "exact" | "smooth" = "exact") {
  return VideoSpecSchema.parse({
    schemaVersion: "0.3",
    id: "camera-follow-test",
    language: "en-US",
    topic: "camera follow",
    audience: "test",
    keyQuestion: "anchor?",
    takeaway: "anchor",
    template: "mechanism",
    output: { width: 1920, height: 1080, fps: 30, format: "mp4" },
    themeId: "clean-light",
    targetDurationSec: 1,
    bpm: 120,
    beatOffsetSec: 0,
    sources: [],
    assets: [],
    narration: [],
    captions: { enabled: false, position: "bottom", maxLines: 2, style: "boxed" },
    scenes: [
      {
        id: "flow-scene",
        kind: "mechanism",
        purpose: "test",
        durationFrames: 30,
        transitionIn: { type: "cut", durationFrames: 0 },
        focusIds: ["stage"],
        contextIds: ["tpl-flow", "tpl-a", "tpl-b"],
        elements: [
          { id: "tpl-flow", type: "flow", layer: 0, rect: { x: 0, y: 0, w: 1, h: 1 }, bleed: true, tone: "neutral", edges: [{ fromId: "tpl-a", toId: "tpl-b" }] },
          { id: "tpl-a", type: "node", layer: 0, rect: { x: 0, y: 0, w: 1, h: 1 }, bleed: true, title: "A", variant: "plain", tone: "neutral" },
          { id: "tpl-b", type: "node", layer: 0, rect: { x: 0, y: 0, w: 1, h: 1 }, bleed: true, title: "B", variant: "plain", tone: "neutral" },
          {
            id: "stage",
            type: "svg",
            layer: 2,
            rect: { x: 0, y: 0, w: 1920, h: 1080 },
            bleed: true,
            viewBox: { x: 0, y: 0, w: 1920, h: 1080 },
            preserveAspectRatio: "xMidYMid meet",
            nodes: [
              {
                id: "parent",
                type: "g",
                transform: { x: 100, y: 50, scaleX: 1, scaleY: 1, rotation: 15, anchorX: 0, anchorY: 0 },
                style,
                children: [
                  {
                    id: "target",
                    type: "path",
                    transform,
                    style: { ...style, stroke: "#E4572E", strokeWidth: 2 },
                    geometry: { d: "M 0 0 L 100 0 L 100 100 L 0 100 Z" },
                    morph: { d: "M 50 0 L 150 0 L 150 100 L 50 100 Z", mode: "resample" },
                  },
                ],
              },
            ],
            tracks: [
              { id: "target-morph", targetId: "target", property: "morphProgress", keyframes: [{ frame: 0, value: 0 }, { frame: 20, value: 1 }] },
            ],
            defs: { gradients: [], masks: [] },
          },
        ],
        actions: [
          {
            id: "follow",
            atFrame: 0,
            durationFrames: 30,
            easing: "linear",
            kind: "camera",
            payload: {
              targetId: "stage",
              follow: {
                targetId: "stage",
                nodeId: "target",
                mode,
                anchorX: 1 / 3,
                anchorY: 0.5,
                offsetX: 0,
                offsetY: 0,
                zoom: 2,
                smoothingFrames: 4,
                zoomStages: [],
              },
            },
          },
        ],
        narrationIds: [],
        sourceIds: [],
        props: {},
      },
    ],
  });
}

describe("camera follow", () => {
  it("keeps the evaluated node centre on the screen anchor with parent transform + morph", () => {
    const compiled = compileSpec(followSpec("exact"));
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const scene = compiled.timeline.scenes[0]!;
    const element = scene.elements.find((item) => item.id === "stage");
    expect(element?.type).toBe("svg");
    if (element?.type !== "svg") return;
    expect(scene.cameraFollows?.length).toBe(1);
    for (const frame of [0, 5, 10, 15, 20, 25, 29]) {
      const center = svgWorldCenter(element, "target", frame);
      expect(center).not.toBeNull();
      const viewport = cameraViewportAt(scene, frame, 1920, 1080, (_name, t) => t);
      const point = worldToScreen(center!, cameraTransform(viewport, 1920));
      expect(Math.abs(point.x - 1920 / 3)).toBeLessThanOrEqual(1);
      expect(Math.abs(point.y - 1080 / 2)).toBeLessThanOrEqual(1);
    }
  });

  it("is deterministic for random seeks in exact and smooth modes", () => {
    for (const mode of ["exact", "smooth"] as const) {
      const compiled = compileSpec(followSpec(mode));
      expect(compiled.ok).toBe(true);
      if (!compiled.ok) continue;
      const scene = compiled.timeline.scenes[0]!;
      const frames = [29, 4, 18, 11, 29, 4];
      const first = frames.map((frame) => cameraViewportAt(scene, frame, 1920, 1080, (_name, t) => t));
      const second = [...frames].reverse().map((frame) => cameraViewportAt(scene, frame, 1920, 1080, (_name, t) => t)).reverse();
      expect(first).toEqual(second);
    }
  });

  it("computes a zoom stage without changing the anchor", () => {
    const spec = followSpec("exact");
    const scene = spec.scenes[0]!;
    const action = scene.actions[0]!;
    if (action.kind !== "camera" || !action.payload.follow) throw new Error("expected follow");
    action.payload.follow.zoom = 1;
    action.payload.follow.zoomStages = [
      { atFrame: 0, zoom: 1.2, easing: "linear" },
      { atFrame: 20, zoom: 2.2, easing: "easeInOut" },
    ];
    const compiled = compileSpec(spec);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const compiledScene = compiled.timeline.scenes[0]!;
    const element = compiledScene.elements.find((item) => item.id === "stage");
    if (element?.type !== "svg") return;
    const frame = 10;
    const center = svgWorldCenter(element, "target", frame)!;
    const viewport = cameraViewportAt(compiledScene, frame, 1920, 1080, (_name, t) => t);
    const point = worldToScreen(center, cameraTransform(viewport, 1920));
    expect(Math.abs(point.x - 640)).toBeLessThanOrEqual(1);
    expect(Math.abs(point.y - 540)).toBeLessThanOrEqual(1);
    expect(viewport.w).toBeCloseTo(1920 / 1.7, 1);
  });
});

describe("path motion follows morph", () => {
  it("uses the evaluated morph geometry, length/tangent, and offset", () => {
    const element = SvgElementSchema.parse({
      id: "stage",
      type: "svg",
      layer: 2,
      rect: { x: 0, y: 0, w: 1920, h: 1080 },
      bleed: true,
      viewBox: { x: 0, y: 0, w: 1920, h: 1080 },
      preserveAspectRatio: "xMidYMid meet",
      nodes: [
        {
          id: "route",
          type: "path",
          transform,
          style,
          geometry: { d: "M 0 0 L 100 0" },
          morph: { d: "M 100 0 L 100 100", mode: "resample" },
        },
        {
          id: "marker",
          type: "path",
          transform,
          style,
          geometry: { d: "M -4 -4 L 4 0 L -4 4 Z" },
          pathMotion: { nodeId: "route", followMorph: true, orient: true, offset: 0 },
        },
      ],
      tracks: [
        { id: "route-morph", targetId: "route", property: "morphProgress", keyframes: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }] },
        { id: "marker-progress", targetId: "marker", property: "pathProgress", keyframes: [{ frame: 0, value: 0.5 }, { frame: 10, value: 0.5 }] },
      ],
      defs: { gradients: [], masks: [] },
    });

    const routeNode = element.nodes[0]!;
    const morphed = nodeMorphData(element, routeNode, 10)!;
    const point = pointAtProgress(samplePathData(morphed.d), 0.5);
    expect(point.x).toBeCloseTo(100, 0);
    expect(point.y).toBeCloseTo(50, 0);
    const markerAt0 = evaluateSingleNode(element, "marker", 0)!;
    const markerAt10 = evaluateSingleNode(element, "marker", 10)!;
    expect(markerAt0.pose.x).toBeCloseTo(50, 0);
    expect(markerAt0.pose.y).toBeCloseTo(0, 0);
    expect(markerAt10.pose.x).toBeCloseTo(100, 0);
    expect(markerAt10.pose.y).toBeCloseTo(50, 0);
    expect(markerAt10.pose.rotation).toBeCloseTo(90, 0);
  });
});
