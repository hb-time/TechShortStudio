import { describe, expect, it } from "vitest";
import { buildStaggerTracks } from "../src/motion/stagger";
import { buildMotionPresetTracks, MOTION_PRESET_PROFILES } from "../src/motion/presetParams";
import { applyEditorCommand } from "../studio/src/commands";
import { VideoSpecSchema, type VideoSpec } from "../src/schema/spec";
import demoA from "../examples/svg-demo-a-icon.json";

function demoSpec(): VideoSpec {
  return VideoSpecSchema.parse(structuredClone(demoA)) as VideoSpec;
}

function svgElement(spec: VideoSpec) {
  const element = spec.scenes[0]!.elements.find((item) => item.id === "icon-stage");
  if (!element || element.type !== "svg") throw new Error("missing svg");
  return element;
}

describe("arbitrary multi-select / cross-group stagger builder", () => {
  it("builds tracks for arbitrary nodes in custom order", () => {
    const spec = demoSpec();
    const element = svgElement(spec);
    const result = buildStaggerTracks(element, ["icon", "mark", "subtitle"], {
      property: "y",
      order: "custom",
      durationFrames: 12,
      staggerFrames: 5,
      startFrame: 10,
      sceneDurationFrames: 300,
      idPrefix: "custom",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.tracks.map((track) => track.targetId)).toEqual(["icon", "mark", "subtitle"]);
    expect(result.tracks.map((track) => track.keyframes[0]!.frame)).toEqual([10, 15, 20]);
    expect(result.tracks.map((track) => track.keyframes[1]!.frame)).toEqual([22, 27, 32]);
    expect(result.tracks.every((track) => track.id.startsWith("custom-stagger-y-"))).toBe(true);
  });

  it("supports built-in order strategies and custom from/to values", () => {
    const spec = demoSpec();
    const element = svgElement(spec);
    const reverse = buildStaggerTracks(element, ["icon", "mark", "subtitle"], {
      property: "x",
      order: "reverse",
      durationFrames: 10,
      staggerFrames: 3,
      startFrame: 0,
      sceneDurationFrames: 100,
      from: 5,
      to: 50,
    });
    expect(reverse.ok).toBe(true);
    if (!reverse.ok) return;
    // reverse: c starts first, then b, then a
    expect(reverse.tracks.map((track) => track.keyframes[0]!.frame)).toEqual([6, 3, 0]);
    expect(reverse.tracks.every((track) => track.keyframes[0]!.value === 5 && track.keyframes[1]!.value === 50)).toBe(true);
  });

  it("reports conflicts, missing nodes, duplicates and out-of-range windows", () => {
    const spec = demoSpec();
    const element = svgElement(spec);
    const base = { property: "opacity" as const, order: "forward" as const, durationFrames: 10, staggerFrames: 2, startFrame: 0, sceneDurationFrames: 100 };
    // wordmark already has an opacity track in demoA
    const conflict = buildStaggerTracks(element, ["wordmark"], base);
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.code).toBe("TRACK_CONFLICT");
    expect(buildStaggerTracks(element, [], base).ok).toBe(false);
    expect(buildStaggerTracks(element, ["icon", "icon"], base).ok).toBe(false);
    expect(buildStaggerTracks(element, ["missing"], base).ok).toBe(false);
    const out = buildStaggerTracks(element, ["icon", "mark"], { ...base, startFrame: 95 });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.code).toBe("OUT_OF_RANGE");
    expect(buildStaggerTracks(element, ["icon"], { ...base, durationFrames: 0 }).ok).toBe(false);
  });

  it("applies arbitrary selection as one atomic addSvgTracks command", () => {
    const spec = demoSpec();
    const element = svgElement(spec);
    const built = buildStaggerTracks(element, ["icon", "mark"], {
      property: "y",
      order: "custom",
      durationFrames: 10,
      staggerFrames: 4,
      startFrame: 0,
      sceneDurationFrames: 300,
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const applied = applyEditorCommand(spec, {
      type: "addSvgTracks",
      sceneId: "logo-build",
      elementId: "icon-stage",
      tracks: built.tracks,
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(svgElement(applied.spec).tracks.filter((track) => track.id.includes("-stagger-y-"))).toHaveLength(2);
    // invalid batch rolls back everything
    const badBatch = applyEditorCommand(spec, {
      type: "batch",
      commands: [
        { type: "addSvgTracks", sceneId: "logo-build", elementId: "icon-stage", tracks: built.tracks },
        { type: "updateSvgKeyframe", sceneId: "logo-build", elementId: "icon-stage", trackId: "missing", frame: 0, patch: { value: 1 } },
      ],
    });
    expect(badBatch.ok).toBe(false);
  });
});

describe("editable motion preset parameters", () => {
  it("applies duration, delay, from/to, easing and overshoot overrides", () => {
    const used = new Set<string>();
    const result = buildMotionPresetTracks(
      "overshoot",
      "icon",
      {
        startFrame: 10,
        sceneDurationFrames: 100,
        durationFrames: 20,
        delayFrames: 5,
        from: 0.5,
        to: 2,
        easing: "easeOut",
        overshoot: 0.25,
      },
      used,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.tracks).toHaveLength(2);
    const first = result.tracks[0]!;
    expect(first.keyframes[0]).toMatchObject({ frame: 15, value: 0.5, easing: "easeOut" });
    expect(first.keyframes[2]).toMatchObject({ frame: 35, value: 2 });
    // overshoot peak = to + (to-from)*0.25 = 2.375
    expect(first.keyframes[1]!.value).toBeCloseTo(2.375, 5);
    expect(first.keyframes[1]!.frame).toBe(15 + Math.round(20 * 0.62));
  });

  it("keeps default profiles compatible and validates bounds", () => {
    expect(MOTION_PRESET_PROFILES.rise.durationFrames).toBe(26);
    const ok = buildMotionPresetTracks("rise", "icon", { startFrame: 0, sceneDurationFrames: 100 });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.tracks[0]!.keyframes).toHaveLength(2);
    expect(buildMotionPresetTracks("rise", "icon", { startFrame: 0, sceneDurationFrames: 100, durationFrames: 1 }).ok).toBe(false);
    expect(buildMotionPresetTracks("rise", "icon", { startFrame: 0, sceneDurationFrames: 100, delayFrames: -1 }).ok).toBe(false);
    expect(buildMotionPresetTracks("rise", "icon", { startFrame: 95, sceneDurationFrames: 100, durationFrames: 20 }).ok).toBe(false);
    const bezier = buildMotionPresetTracks("exit", "icon", {
      startFrame: 0,
      sceneDurationFrames: 100,
      bezier: [0.16, 1, 0.3, 1],
      easing: "easeInOut",
    });
    expect(bezier.ok).toBe(true);
    if (bezier.ok) expect(bezier.tracks[0]!.keyframes[0]!.easingBezier).toEqual([0.16, 1, 0.3, 1]);
  });
});
