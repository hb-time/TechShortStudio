import { describe, expect, it } from "vitest";
import { compileAudioEvents } from "../src/compiler/audio";
import { compileCaptions } from "../src/compiler/captions";
import { compileSpec } from "../src/compiler/compile";
import { clone, compileOk, EXAMPLES } from "./helpers";

function rest(): any {
  return clone(EXAMPLES["rest-api"]);
}

function expectCode(spec: unknown, code: string): void {
  const result = compileSpec(spec);
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.diagnostics.map((item) => item.code)).toContain(code);
  }
}

describe("audio compilation", () => {
  it("splits the music track at narration boundaries and ducks it", () => {
    const result = compileAudioEvents({
      fps: 30,
      durationInFrames: 90,
      narration: [
        {
          id: "n",
          text: "旁白",
          startMs: 1000,
          endMs: 2000,
          audioAssetId: "voice",
        },
      ],
      music: { assetId: "bgm", volume: 0.2, duckTo: 0.05 },
      audioActions: [],
    });
    const music = result.events.filter((event) => event.kind === "music");
    expect(music.map((event) => [event.range.start, event.range.end, event.volume])).toEqual([
      [0, 30, 0.2],
      [30, 60, 0.05],
      [60, 90, 0.2],
    ]);
    expect(music[1]?.ducked).toBe(true);
    expect(music[1]?.sourceInFrame).toBe(30);
    expect(music[1]?.sourceOutFrame).toBe(60);
    expect(result.voiceRanges).toEqual([{ start: 30, end: 60 }]);
  });

  it("places sound effects at their exact frame", () => {
    const result = compileAudioEvents({
      fps: 30,
      durationInFrames: 90,
      narration: [],
      audioActions: [
        { id: "hit", frame: 42, durationFrames: 6, assetId: "sfx", volume: 0.4 },
      ],
    });
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      id: "sfx-hit",
      range: { start: 42, end: 48 },
      volume: 0.4,
      kind: "sfx",
      sourceInFrame: 0,
      sourceOutFrame: 6,
      fadeInFrames: 0,
      fadeOutFrames: 0,
    });
  });

  it("trims audio in the source without moving the timeline and applies frame-driven fades", () => {
    const result = compileAudioEvents({
      fps: 30,
      durationInFrames: 120,
      narration: [],
      audioActions: [
        {
          id: "trimmed",
          frame: 20,
          durationFrames: 12,
          assetId: "sfx",
          volume: 0.5,
          sourceInFrame: 50,
          sourceOutFrame: 62,
          fadeInFrames: 3,
          fadeOutFrames: 4,
        },
      ],
    });
    expect(result.events[0]).toMatchObject({
      range: { start: 20, end: 32 },
      sourceInFrame: 50,
      sourceOutFrame: 62,
      fadeInFrames: 3,
      fadeOutFrames: 4,
    });
  });

  it("allows a completely silent spec", () => {
    const timeline = compileOk(EXAMPLES["code-execution"]);
    expect(timeline.audio).toEqual([]);
    expect(timeline.music).toBeUndefined();
  });

  it("rejects narration that overlaps another narration", () => {
    const spec = rest();
    spec.narration[1].startMs = 1000;
    expectCode(spec, "NARRATION_OVERLAP");
  });

  it("rejects narration beyond the compiled duration", () => {
    const spec = rest();
    spec.narration[6].endMs = 40000;
    expectCode(spec, "NARRATION_RANGE");
  });

  it("rejects a narration audio asset that does not exist", () => {
    const spec = rest();
    spec.narration[0].audioAssetId = "missing-voice";
    expectCode(spec, "ASSET_REF");
  });

  it("rejects a non-audio asset used as narration audio", () => {
    const spec = rest();
    spec.assets.push({
      id: "still-image",
      localPath: "assets/audio/cover.png",
      type: "image",
      license: "CC0-1.0",
      attribution: "",
      synthetic: true,
    });
    spec.narration[0].audioAssetId = "still-image";
    expectCode(spec, "ASSET_TYPE");
  });

  it("rejects music whose asset is missing", () => {
    const spec = rest();
    spec.assets = spec.assets.filter((asset: any) => asset.id !== "bgm-calm");
    expectCode(spec, "ASSET_REF");
  });

  it("warns when ducking would make music louder", () => {
    const spec = rest();
    spec.music.duckTo = 0.9;
    const result = compileSpec(spec);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.diagnostics.some((item) => item.code === "MUSIC_DUCK")).toBe(true);
    }
  });
});

describe("captions and assets", () => {
  it("compiles narration and caption actions into frame ranges", () => {
    const captions = compileCaptions({
      fps: 30,
      durationInFrames: 300,
      narration: [{ id: "n", text: "旁白", startMs: 0, endMs: 1000 }],
      captionActions: [
        { id: "extra", frame: 60, durationFrames: 30, text: "补充" },
      ],
      enabled: true,
    });
    expect(captions.map((item) => [item.id, item.range.start, item.range.end])).toEqual([
      ["cap-n", 0, 30],
      ["cap-extra", 60, 90],
    ]);
  });

  it("returns no captions when captions are disabled", () => {
    const captions = compileCaptions({
      fps: 30,
      durationInFrames: 300,
      narration: [{ id: "n", text: "旁白", startMs: 0, endMs: 1000 }],
      captionActions: [],
      enabled: false,
    });
    expect(captions).toEqual([]);
  });

  it("rejects unreferenced sources", () => {
    const spec = rest();
    spec.sources.push({
      id: "orphan",
      title: "未引用",
      url: "https://example.com",
      checkedAt: "2026-12-22",
      claimNote: "没有被任何场景引用",
    });
    expectCode(spec, "SOURCE_UNUSED");
  });

  it("rejects unreferenced assets", () => {
    const spec = rest();
    spec.assets.push({
      id: "orphan-audio",
      localPath: "assets/audio/click.mp3",
      type: "audio",
      license: "CC0-1.0",
      attribution: "",
      synthetic: true,
    });
    expectCode(spec, "ASSET_UNUSED");
  });

  it("rejects network and traversal asset paths", () => {
    const network = rest();
    network.assets[0].localPath = "https://example.com/audio.mp3";
    expectCode(network, "ASSET_PATH");

    const traversal = rest();
    traversal.assets[0].localPath = "../secret.mp3";
    expectCode(traversal, "ASSET_PATH");

    const absolute = rest();
    absolute.assets[0].localPath = "/etc/passwd";
    expectCode(absolute, "ASSET_PATH");

    const windows = rest();
    windows.assets[0].localPath = "C:\\secret.mp3";
    expectCode(windows, "ASSET_PATH");
  });
});
