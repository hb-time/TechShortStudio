import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { applyEditorCommand } from "../studio/src/commands";
import { compileSpec } from "../src/compiler/compile";
import { analyzeMusicAccentAlignment, applyMusicPolicy, type MusicPolicy } from "../src/compiler/musicPolicy";
import { VideoSpecSchema, type VideoSpec } from "../src/schema/spec";

function trammel(): VideoSpec {
  return VideoSpecSchema.parse(JSON.parse(readFileSync("examples/trammel-18s-2026.json", "utf8"))) as VideoSpec;
}

describe("music bed policies", () => {
  const base = {
    assetId: "bgm",
    volume: 0.5,
    duckTo: 0.1,
    startFrame: 100,
    durationFrames: 200,
  };

  it("keeps music untouched", () => {
    const spec = trammel();
    spec.music = { ...base };
    applyMusicPolicy(spec, "keep", { deltaFrames: -20, sceneStartFrame: 100, oldTotalFrames: 500, newTotalFrames: 480 });
    expect(spec.music).toMatchObject({ startFrame: 100, durationFrames: 200 });
  });

  it("follow shifts start/duration by the retime delta", () => {
    const spec = trammel();
    spec.music = { ...base, startFrame: 120, durationFrames: 200 };
    applyMusicPolicy(spec, "follow", { deltaFrames: -20, sceneStartFrame: 100, oldTotalFrames: 500, newTotalFrames: 480 });
    expect(spec.music).toMatchObject({ startFrame: 100, durationFrames: 200 });
    const early = trammel();
    early.music = { ...base, startFrame: 20, durationFrames: 200 };
    applyMusicPolicy(early, "follow", { deltaFrames: -20, sceneStartFrame: 100, oldTotalFrames: 500, newTotalFrames: 480 });
    expect(early.music).toMatchObject({ startFrame: 20, durationFrames: 180 });
  });

  it("trim clamps to the new timeline end and fit spans the new duration", () => {
    const trimmed = trammel();
    trimmed.music = { ...base, startFrame: 300, durationFrames: 200 };
    applyMusicPolicy(trimmed, "trim", { deltaFrames: -20, sceneStartFrame: 100, oldTotalFrames: 500, newTotalFrames: 450 });
    expect(trimmed.music).toMatchObject({ startFrame: 300, durationFrames: 150 });
    const fitted = trammel();
    fitted.music = { ...base, startFrame: 100, durationFrames: 200 };
    applyMusicPolicy(fitted, "fit", { deltaFrames: -20, sceneStartFrame: 100, oldTotalFrames: 500, newTotalFrames: 420 });
    expect(fitted.music).toMatchObject({ startFrame: 100, durationFrames: 320 });
  });

  it("handles missing music safely", () => {
    const spec = trammel();
    delete spec.music;
    expect(() => applyMusicPolicy(spec, "fit", { deltaFrames: -20, sceneStartFrame: 0, oldTotalFrames: 100, newTotalFrames: 80 })).not.toThrow();
  });
});

describe("trammel scene retime strategies and music policy", () => {
  const commandBase = {
    type: "retimeSegment" as const,
    sceneId: "trammel",
    elementId: "trammel-stage",
    startFrame: 276,
    endFrame: 414,
    newEndFrame: 394,
    scope: "scene" as const,
  };

  for (const [mode, expectedFrames] of [["keep", 554], ["sync", 534], ["trim", 534]] as const) {
    it(`retime durationMode=${mode} produces ${expectedFrames} frames and shifts cues`, () => {
      const spec = trammel();
      const result = applyEditorCommand(spec, { ...commandBase, durationMode: mode, musicPolicy: "follow" });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const compiled = compileSpec(result.spec);
      expect(compiled.ok).toBe(true);
      if (!compiled.ok) return;
      expect(compiled.timeline.durationInFrames).toBe(expectedFrames);
      const scene = result.spec.scenes[0]!;
      expect(scene.durationFrames).toBe(expectedFrames);
      const action = (id: string) => scene.actions.find((item) => item.id === id);
      expect(action("sfx-ellipse-close")?.atFrame).toBe(394);
      expect(action("cam-finale")?.atFrame).toBe(394);
      expect(action("cam-ellipse")?.durationFrames).toBe(118);
      expect(action("sfx-final")?.atFrame).toBe(438);
      expect(action("cap-same")?.atFrame).toBe(312);
      expect(action("cap-same")?.durationFrames).toBe(55);
      // music policy follow adjusts duration by delta (no explicit duration originally)
      expect(result.spec.music?.startFrame ?? 0).toBe(0);
      expect(result.spec.music?.durationFrames).toBe(534);
    });
  }

  it("sync mode shrinks to the exact warped length and rejects invalid ranges", () => {
    const spec = trammel();
    const result = applyEditorCommand(spec, { ...commandBase, endFrame: 414, newEndFrame: 394, durationMode: "sync", scope: "scene" });
    expect(result.ok).toBe(true);
    const shrunk = applyEditorCommand(spec, {
      ...commandBase,
      startFrame: 0,
      endFrame: 553,
      newEndFrame: 100,
      durationMode: "sync",
      scope: "scene",
    });
    expect(shrunk.ok).toBe(true);
    if (shrunk.ok) {
      expect(shrunk.spec.scenes[0]!.durationFrames).toBe(101);
      const compiled = compileSpec(shrunk.spec);
      expect(compiled.ok).toBe(true);
      if (compiled.ok) expect(compiled.timeline.durationInFrames).toBe(101);
    }
    const invalid = applyEditorCommand(spec, { ...commandBase, startFrame: 0, endFrame: 553, newEndFrame: 0, durationMode: "sync", scope: "scene" });
    expect(invalid.ok).toBe(false);
  });

  it("music policies differ after retime and alignment report stays deterministic", () => {
    const policies: MusicPolicy[] = ["keep", "follow", "trim", "fit"];
    const reports = policies.map((musicPolicy) => {
      const result = applyEditorCommand(trammel(), { ...commandBase, durationMode: "sync", musicPolicy });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("failed");
      const alignment = analyzeMusicAccentAlignment(result.spec);
      expect(alignment.cues.length).toBeGreaterThan(0);
      return { policy: musicPolicy, music: result.spec.music, alignment };
    });
    expect(reports[0]!.music?.durationFrames).toBeUndefined();
    expect(reports[1]!.music?.durationFrames).toBe(534);
    expect(reports[2]!.music?.durationFrames).toBe(534);
    expect(reports[3]!.music?.durationFrames).toBe(534);
    expect(reports[0]!.alignment.cues.length).toBe(reports[3]!.alignment.cues.length);
    expect(reports[0]!.alignment.maxDistanceFrames).toBe(reports[3]!.alignment.maxDistanceFrames);
  });

  it("shifts narration of later scenes on a multi-scene retime", () => {
    const spec = trammel();
    const second = structuredClone(spec.scenes[0]!);
    second.id = "second";
    second.purpose = "second scene";
    second.transitionIn = { type: "cut", durationFrames: 0 };
    second.durationFrames = 600;
    second.elements = second.elements.map((element) => {
      if (element.type === "flow") {
        return { ...element, id: `${element.id}-b`, edges: element.edges.map((edge) => ({ ...edge, fromId: `${edge.fromId}-b`, toId: `${edge.toId}-b` })) };
      }
      return { ...element, id: `${element.id}-b` };
    });
    second.actions = [];
    second.focusIds = [];
    second.contextIds = [];
    second.narrationIds = ["late"];
    second.sourceIds = [];
    spec.scenes.push(second);
    spec.narration = [{ id: "late", text: "late voice", startMs: (600 / 30) * 1000, endMs: (700 / 30) * 1000 }];
    spec.scenes[0]!.narrationIds = [];
    const result = applyEditorCommand(spec, { ...commandBase, durationMode: "sync", scope: "scene", musicPolicy: "keep" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.scenes[1]!.durationFrames).toBe(600);
    expect(result.spec.narration[0]!.startMs).toBeCloseTo((580 / 30) * 1000, 1);
    const compiled = compileSpec(result.spec);
    expect(compiled.ok).toBe(true);
    if (compiled.ok) expect(compiled.timeline.durationInFrames).toBe(534 + 600);
  });
});
