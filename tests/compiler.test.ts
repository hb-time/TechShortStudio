import { describe, expect, it } from "vitest";
import { compileSpec } from "../src/compiler/compile";
import { computeSceneRanges } from "../src/compiler/validate";
import type { SceneSpec } from "../src/schema/scene";
import { clone, compileOk, EXAMPLES } from "./helpers";

describe("compiler timeline", () => {
  it("compiles the 36s main example to exactly 1080 frames", () => {
    const timeline = compileOk(EXAMPLES["rest-api"]);
    expect(timeline.durationInFrames).toBe(1080);
    expect(timeline.stats.durationSec).toBe(36);
    expect(timeline.beatFrames.length).toBe(72);
  });

  it("computes scene ranges with a declared 6-frame transition overlap", () => {
    const timeline = compileOk(EXAMPLES["rest-api"]);
    expect(timeline.scenes.map((scene) => [scene.range.start, scene.range.end])).toEqual([
      [0, 60],
      [60, 180],
      [174, 354],
      [354, 594],
      [594, 774],
      [774, 954],
      [954, 1080],
    ]);
    const sum = timeline.scenes.reduce(
      (total, scene) => total + (scene.range.end - scene.range.start),
      0,
    );
    expect(sum - 6).toBe(timeline.durationInFrames);
  });

  it("converts scene-relative action frames to global frames", () => {
    const timeline = compileOk(EXAMPLES["rest-api"]);
    const request = timeline.scenes.find((scene) => scene.id === "request");
    const flow = request?.actions.find((entry) => entry.action.id === "request-flow");
    expect(flow?.globalStart).toBe(174 + 30);
    expect(flow?.globalEnd).toBe(174 + 75);
  });

  it("keeps the same frame count at 60fps while seconds change", () => {
    const spec = clone(EXAMPLES["rest-api"]);
    (spec as any).output.fps = 60;
    (spec as any).narration = [];
    for (const scene of (spec as any).scenes) scene.narrationIds = [];
    const timeline = compileOk(spec);
    expect(timeline.durationInFrames).toBe(1080);
    expect(timeline.stats.durationSec).toBe(18);
    expect(timeline.beatFrames[1]).toBe(30);
  });

  it("sums durations minus overlaps for a different overlap", () => {
    const scenes = [
      clone(EXAMPLES["rest-api"].scenes[0]),
      clone(EXAMPLES["rest-api"].scenes[1]),
    ] as unknown as SceneSpec[];
    scenes[1]!.transitionIn = { type: "fade", durationFrames: 20 };
    const result = computeSceneRanges(scenes);
    expect(result.totalFrames).toBe(160);
    expect(result.ranges).toEqual([
      { start: 0, end: 60 },
      { start: 40, end: 160 },
    ]);
  });

  it("rejects a transition longer than the previous scene", () => {
    const spec = clone(EXAMPLES["rest-api"]);
    spec.scenes[1]!.transitionIn = { type: "fade", durationFrames: 60 } as never;
    const result = compileSpec(spec);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.diagnostics.some((item) => item.code === "TRANSITION_TOO_LONG")).toBe(true);
    }
  });

  it("rejects a transition on the first scene", () => {
    const spec = clone(EXAMPLES["rest-api"]);
    spec.scenes[0]!.transitionIn = { type: "fade", durationFrames: 10 } as never;
    const result = compileSpec(spec);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.diagnostics.some((item) => item.code === "FIRST_TRANSITION")).toBe(true);
    }
  });

  it("rejects a cut with a non-zero duration", () => {
    const spec = clone(EXAMPLES["rest-api"]);
    spec.scenes[1]!.transitionIn = { type: "cut", durationFrames: 10 } as never;
    const result = compileSpec(spec);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.diagnostics.some((item) => item.code === "CUT_WITH_DURATION")).toBe(true);
    }
  });

  it("warns when the target duration differs by more than one second", () => {
    const spec = clone(EXAMPLES["rest-api"]);
    spec.targetDurationSec = 40;
    const result = compileSpec(spec);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.diagnostics.some((item) => item.code === "TARGET_DURATION")).toBe(true);
    }
  });

  it("is deterministic: compiling twice gives the same timeline", () => {
    const a = compileOk(EXAMPLES["rest-api"]);
    const b = compileOk(EXAMPLES["rest-api"]);
    expect(a).toEqual(b);
  });

  it("exports total frames from the compiled timeline, not the target", () => {
    const timeline = compileOk(EXAMPLES["comparison"]);
    expect(timeline.durationInFrames).toBe(300);
    expect(timeline.stats.durationSec).toBe(10);
  });
});
