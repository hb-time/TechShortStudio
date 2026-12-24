import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { applyEditorCommand, type EditorCommand } from "../studio/src/commands";
import { VideoSpecSchema } from "../src/schema/spec";
import { SvgElementSchema } from "../src/schema/elements";
import type { SvgTrack } from "../src/schema/svg";
import { importSvg, SvgImportError } from "../src/svg/import";
import demoA from "../examples/svg-demo-a-icon.json";

function demoSpec() {
  return VideoSpecSchema.parse(structuredClone(demoA));
}
function svgElement(spec: ReturnType<typeof demoSpec>) {
  const element = spec.scenes[0]!.elements.find((item) => item.type === "svg");
  if (!element || element.type !== "svg") throw new Error("demo svg missing");
  return element;
}
function run(spec: ReturnType<typeof demoSpec>, command: EditorCommand) {
  const result = applyEditorCommand(spec, command);
  if (!result.ok) throw new Error(`${result.code}: ${result.error}`);
  return result.spec;
}

describe("SVG Studio commands", () => {
  it("updates nodes, adds tracks/keyframes and moves them", () => {
    let spec = demoSpec();
    const element = svgElement(spec);
    spec = run(spec, {
      type: "updateSvgNode",
      sceneId: "logo-build",
      elementId: element.id,
      nodeId: "mark",
      patch: { transform: { x: 12, rotation: 8 }, style: { stroke: "#ffffff" } },
    });
    const updated = svgElement(spec).nodes.find((node) => node.id === "icon")!.children[0]!;
    expect(updated.transform.x).toBe(12);
    expect(updated.transform.rotation).toBe(8);
    expect(updated.style.stroke).toBe("#ffffff");

    const track: SvgTrack = {
      id: "mark-rotation",
      targetId: "mark",
      property: "rotation",
      keyframes: [
        { frame: 10, value: 0, easing: "easeInOut" },
        { frame: 70, value: 90, easing: "easeInOut" },
      ],
    };
    spec = run(spec, { type: "addSvgTrack", sceneId: "logo-build", elementId: element.id, track });
    expect(svgElement(spec).tracks.find((item) => item.id === "mark-rotation")?.keyframes).toHaveLength(2);

    spec = run(spec, {
      type: "addSvgKeyframe",
      sceneId: "logo-build",
      elementId: element.id,
      trackId: "mark-rotation",
      keyframe: { frame: 120, value: 180, easing: "linear" },
    });
    spec = run(spec, {
      type: "updateSvgKeyframe",
      sceneId: "logo-build",
      elementId: element.id,
      trackId: "mark-rotation",
      frame: 120,
      patch: { easingBezier: [0.1, 0.9, 0.2, 1], spring: { stiffness: 170, damping: 20, mass: 1 } },
    });
    const rotation = svgElement(spec).tracks.find((item) => item.id === "mark-rotation")!;
    expect(rotation.keyframes[2]?.easingBezier).toEqual([0.1, 0.9, 0.2, 1]);
    expect(rotation.keyframes[2]?.spring?.stiffness).toBe(170);

    spec = run(spec, {
      type: "moveSvgKeyframes",
      sceneId: "logo-build",
      elementId: element.id,
      items: [{ trackId: "mark-rotation", frame: 120 }],
      deltaFrames: -20,
    });
    expect(svgElement(spec).tracks.find((item) => item.id === "mark-rotation")?.keyframes.some((key) => key.frame === 100)).toBe(true);

    spec = run(spec, {
      type: "duplicateSvgKeyframes",
      sceneId: "logo-build",
      elementId: element.id,
      items: [{ trackId: "mark-rotation", frame: 10 }],
      offsetFrames: 5,
    });
    expect(svgElement(spec).tracks.find((item) => item.id === "mark-rotation")?.keyframes.some((key) => key.frame === 15)).toBe(true);
  });

  it("groups and ungroups sibling SVG nodes", () => {
    let spec = demoSpec();
    const element = svgElement(spec);
    spec = run(spec, {
      type: "groupSvgNodes",
      sceneId: "logo-build",
      elementId: element.id,
      nodeIds: ["bg", "glow"],
    });
    const group = svgElement(spec).nodes.find((node) => node.type === "g" && node.children.some((child) => child.id === "bg"));
    expect(group?.children.map((child) => child.id)).toEqual(["bg", "glow"]);
    spec = run(spec, {
      type: "ungroupSvgNode",
      sceneId: "logo-build",
      elementId: element.id,
      nodeId: group!.id,
    });
    expect(svgElement(spec).nodes.some((node) => node.id === "bg")).toBe(true);
  });

  it("rejects illegal nodes, duplicate frames and overwritten tracks", () => {
    const spec = demoSpec();
    const element = svgElement(spec);
    const missing = applyEditorCommand(spec, {
      type: "updateSvgNode",
      sceneId: "logo-build",
      elementId: element.id,
      nodeId: "ghost",
      patch: { hidden: true },
    });
    expect(missing.ok).toBe(false);

    const badTrack = applyEditorCommand(spec, {
      type: "addSvgTrack",
      sceneId: "logo-build",
      elementId: element.id,
      track: { id: "bad", targetId: "ghost", property: "x", keyframes: [{ frame: 0, value: 0, easing: "linear" }] },
    });
    expect(badTrack.ok).toBe(false);

    const duplicate = applyEditorCommand(spec, {
      type: "addSvgTrack",
      sceneId: "logo-build",
      elementId: element.id,
      track: { id: "dup", targetId: "mark", property: "rotation", keyframes: [{ frame: 5, value: 0, easing: "linear" }, { frame: 5, value: 10, easing: "linear" }] },
    });
    expect(duplicate.ok).toBe(false);
  });

  it("roundtrips imported nodes through the schema without flattening", () => {
    const source = readFileSync(resolve("studio/e2e/fixtures/complex-icon.svg"), "utf8");
    const imported = importSvg(source);
    const element = SvgElementSchema.parse({
      id: "imported",
      type: "svg",
      layer: 2,
      rect: { x: 0, y: 0, w: 1080, h: 1920 },
      bleed: true,
      viewBox: imported.viewBox,
      nodes: imported.nodes,
      defs: imported.defs,
      tracks: [],
    });
    expect(element.nodes[0]?.children.length).toBeGreaterThan(7);
    expect(element.defs.gradients.length).toBe(1);
    expect(element.defs.masks.length).toBe(1);
    expect(() => importSvg(`<svg><script>alert(1)</script></svg>`)).toThrow(SvgImportError);
  });
});
