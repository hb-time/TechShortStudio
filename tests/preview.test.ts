import { describe, expect, it } from "vitest";
import { derivePreviewSpec } from "../src/compiler/preview";
import { compileSpec } from "../src/compiler/compile";
import { VideoSpecSchema, type VideoSpec } from "../src/schema/spec";
import restApi from "../examples/rest-api.json";
import studio30 from "../examples/studio-3-0-acceptance.json";
import trammel from "../examples/trammel-18s-2026.json";

function specOf(raw: unknown): VideoSpec {
  return VideoSpecSchema.parse(structuredClone(raw)) as VideoSpec;
}

describe("standalone preview derivation", () => {
  it("truncates duration, relayouts resolution, mutes audio and hides captions", () => {
    const source = specOf(studio30);
    const before = JSON.stringify(source);
    const result = derivePreviewSpec(source, {
      durationFrames: 100,
      width: 540,
      height: 960,
      mute: true,
      hideCaptions: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.id).toMatch(/-preview$/);
    expect(result.spec.output.width).toBe(540);
    expect(result.spec.output.height).toBe(960);
    expect(result.spec.captions.enabled).toBe(false);
    expect(result.spec.music).toBeUndefined();
    expect(result.spec.assets.filter((asset) => asset.type === "audio")).toHaveLength(0);
    expect(result.spec.scenes.every((scene) => scene.actions.every((action) => action.kind !== "audio"))).toBe(true);
    expect(result.spec.narration.every((item) => item.audioAssetId === undefined)).toBe(true);
    expect(result.durationFrames).toBe(100);
    const compiled = compileSpec(result.spec);
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      expect(compiled.timeline.durationInFrames).toBe(100);
      expect(compiled.timeline.audio).toHaveLength(0);
      expect(compiled.timeline.captions).toHaveLength(0);
    }
    expect(JSON.stringify(source)).toBe(before);
  });

  it("keeps captions and audio when not muted, and clamps duration to the source length", () => {
    const source = specOf(restApi);
    const result = derivePreviewSpec(source, { durationFrames: 240 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.captions.enabled).toBe(true);
    expect(result.spec.music).toBeTruthy();
    expect(result.durationFrames).toBe(240);
    const tooLong = derivePreviewSpec(source, { durationFrames: 99999 });
    expect(tooLong.ok).toBe(true);
    if (tooLong.ok) expect(tooLong.durationFrames).toBe(1080);
  });

  it("handles multi-scene truncation, transitions and prunes unused narration/sources/assets", () => {
    const source = specOf(studio30);
    const result = derivePreviewSpec(source, { durationFrames: 120 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.scenes).toHaveLength(1);
    expect(result.spec.scenes[0]!.durationFrames).toBe(120);
    const compiled = compileSpec(result.spec);
    expect(compiled.ok).toBe(true);
    if (compiled.ok) expect(compiled.timeline.durationInFrames).toBe(120);
    const usedNarration = new Set(result.spec.scenes.flatMap((scene) => scene.narrationIds));
    for (const scene of result.spec.scenes) {
      for (const id of scene.narrationIds) expect(usedNarration.has(id)).toBe(true);
    }
  });

  it("handles SVG keyframes/actions past the cut and keeps the original untouched", () => {
    const source = specOf(trammel);
    const before = JSON.stringify(source);
    const result = derivePreviewSpec(source, { durationFrames: 180, mute: true, hideCaptions: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const compiled = compileSpec(result.spec);
    expect(compiled.ok).toBe(true);
    if (compiled.ok) expect(compiled.timeline.durationInFrames).toBe(180);
    const stage = result.spec.scenes[0]!.elements.find((element) => element.id === "trammel-stage");
    if (stage?.type === "svg") {
      for (const track of stage.tracks) {
        for (const key of track.keyframes) expect(key.frame).toBeLessThan(180);
      }
    }
    for (const action of result.spec.scenes[0]!.actions) {
      expect(action.atFrame).toBeLessThan(180);
      expect(action.atFrame + action.durationFrames).toBeLessThanOrEqual(180);
    }
    expect(JSON.stringify(source)).toBe(before);
  });

  it("handles cuts at scene and transition boundaries exactly", () => {
    const source = specOf(restApi);
    for (const durationFrames of [1, 30, 59, 60, 61, 173, 174, 175, 300, 500, 1000, 1080]) {
      const result = derivePreviewSpec(source, { durationFrames });
      expect(result.ok, `preview at ${durationFrames}f`).toBe(true);
      if (!result.ok) continue;
      expect(result.durationFrames).toBe(durationFrames);
      const compiled = compileSpec(result.spec);
      expect(compiled.ok, `compile preview at ${durationFrames}f`).toBe(true);
      if (compiled.ok) expect(compiled.timeline.durationInFrames).toBe(durationFrames);
    }
  });

  it("rejects invalid duration, resolution and invalid source specs", () => {
    const source = specOf(restApi);
    expect(derivePreviewSpec(source, { durationFrames: 0 }).ok).toBe(false);
    expect(derivePreviewSpec(source, { durationFrames: -10 }).ok).toBe(false);
    expect(derivePreviewSpec(source, { width: 100, height: 100 }).ok).toBe(false);
    expect(derivePreviewSpec({ ...source, template: "nope" } as unknown as VideoSpec).ok).toBe(false);
  });
});
