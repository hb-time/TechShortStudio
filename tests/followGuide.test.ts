import { describe, expect, it } from "vitest";
import { sampleFollowGuide } from "../src/compiler/followGuide";
import { applyEditorCommand } from "../studio/src/commands";
import { VideoSpecSchema, type VideoSpec } from "../src/schema/spec";
import { compileSpec } from "../src/compiler/compile";
import trammel from "../examples/trammel-18s-2026.json";

function trammelSpec(): VideoSpec {
  return VideoSpecSchema.parse(structuredClone(trammel)) as VideoSpec;
}

describe("follow-camera guide rebaking", () => {
  it("samples the evaluated source node into compressed guide keys", () => {
    const spec = trammelSpec();
    const scene = spec.scenes[0]!;
    const element = scene.elements.find((item) => item.id === "trammel-stage");
    if (!element || element.type !== "svg") throw new Error("missing svg");
    const action = scene.actions.find((item) => item.id === "cam-ellipse");
    if (!action || action.kind !== "camera") throw new Error("missing camera");
    const result = sampleFollowGuide({
      action,
      element,
      sourceNodeId: "pen",
      guideNodeId: "guide-d",
      sceneDurationFrames: scene.durationFrames,
      width: spec.output.width,
      height: spec.output.height,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.frames).toBe(action.durationFrames + 1);
    expect(result.xKeys[0]!.frame).toBe(action.atFrame);
    expect(result.xKeys[result.xKeys.length - 1]!.frame).toBe(action.atFrame + action.durationFrames);
    expect(result.xKeys.length).toBeLessThan(result.frames);
    expect(result.xKeys.every((key) => typeof key.value === "number" && Number.isFinite(key.value))).toBe(true);
  });

  it("rebakes guide tracks through one undoable command after a pen clamp edit", () => {
    const spec = trammelSpec();
    const edited = applyEditorCommand(spec, {
      type: "updateSvgKeyframe",
      sceneId: "trammel",
      elementId: "trammel-stage",
      trackId: "pen-x",
      frame: 256,
      patch: { value: 100 },
    });
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    const rebaked = applyEditorCommand(edited.spec, {
      type: "rebakeFollowGuide",
      sceneId: "trammel",
      elementId: "trammel-stage",
      actionId: "cam-ellipse",
      sourceNodeId: "pen",
    });
    expect(rebaked.ok).toBe(true);
    if (!rebaked.ok) return;
    const element = rebaked.spec.scenes[0]!.elements.find((item) => item.id === "trammel-stage");
    if (!element || element.type !== "svg") throw new Error("missing svg");
    const xTrack = element.tracks.find((track) => track.targetId === "guide-d" && track.property === "x");
    const yTrack = element.tracks.find((track) => track.targetId === "guide-d" && track.property === "y");
    expect(xTrack).toBeTruthy();
    expect(yTrack).toBeTruthy();
    expect(xTrack!.keyframes.length).toBeLessThan(139);
    expect(rebaked.message).toMatch(/guide-d/);
    // original guide-d track is unchanged in the source spec
    const original = spec.scenes[0]!.elements.find((item) => item.id === "trammel-stage");
    if (original?.type === "svg") {
      const originalX = original.tracks.find((track) => track.targetId === "guide-d" && track.property === "x");
      expect(originalX!.keyframes).not.toEqual(xTrack!.keyframes);
    }
    const compiled = compileSpec(rebaked.spec);
    expect(compiled.ok).toBe(true);
  });

  it("rejects missing nodes, non-follow actions and same source/guide", () => {
    const spec = trammelSpec();
    const scene = spec.scenes[0]!;
    const element = scene.elements.find((item) => item.id === "trammel-stage");
    if (!element || element.type !== "svg") throw new Error("missing svg");
    const action = scene.actions.find((item) => item.id === "cam-ellipse");
    if (!action || action.kind !== "camera") throw new Error("missing camera");
    const base = {
      action,
      element,
      sourceNodeId: "pen",
      guideNodeId: "guide-d",
      sceneDurationFrames: scene.durationFrames,
      width: spec.output.width,
      height: spec.output.height,
    };
    expect(sampleFollowGuide({ ...base, sourceNodeId: "missing" }).ok).toBe(false);
    expect(sampleFollowGuide({ ...base, guideNodeId: "missing" }).ok).toBe(false);
    expect(sampleFollowGuide({ ...base, guideNodeId: "pen" }).ok).toBe(false);
    const nonFollow = applyEditorCommand(spec, {
      type: "rebakeFollowGuide",
      sceneId: "trammel",
      elementId: "trammel-stage",
      actionId: "nope",
      sourceNodeId: "pen",
    });
    expect(nonFollow.ok).toBe(false);
  });
});
