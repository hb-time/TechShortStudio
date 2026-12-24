import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileSpec } from "../src/compiler/compile";
import { VideoSpecSchema } from "../src/schema/spec";
import { applyEditorCommand } from "../studio/src/commands";
import { runRenderPreflight } from "../studio/server/renderPreflight";
import { RenderQueue } from "../studio/server/renderQueue";
import { clampLeftTrimDelta } from "../studio/src/timelineMath";
import { EXAMPLES } from "./helpers";

function cloneRest(): any {
  return structuredClone(EXAMPLES["rest-api"]);
}

function withRotation(rotation: number): any {
  const spec = cloneRest();
  const title = spec.scenes.find((scene: any) => scene.id === "hook").elements.find((element: any) => element.id === "title");
  title.rotation = rotation;
  return spec;
}

describe("Studio 3.0 data extensions", () => {
  it("accepts element rotation in schema and keeps it in the compiled timeline", () => {
    const spec = withRotation(12.5);
    const parsed = VideoSpecSchema.safeParse(spec);
    expect(parsed.success).toBe(true);
    const compiled = compileSpec(spec);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const scene = compiled.timeline.scenes.find((item) => item.id === "hook");
    expect(scene?.elements.find((element) => element.id === "title")).toMatchObject({ rotation: 12.5 });

    const invalid = withRotation(181);
    expect(VideoSpecSchema.safeParse(invalid).success).toBe(false);
  });

  it("compiles a timed music window relative to its own start", () => {
    const spec = cloneRest();
    spec.music = { ...spec.music, startFrame: 30, durationFrames: 300 };
    const compiled = compileSpec(spec);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const music = compiled.timeline.audio.filter((event) => event.kind === "music");
    expect(music.length).toBeGreaterThan(0);
    expect(music[0]).toMatchObject({ range: { start: 30, end: 330 }, sourceInFrame: 0 });
    expect(music[music.length - 1]?.range.end).toBe(330);

    const overrun = cloneRest();
    overrun.music = { ...overrun.music, startFrame: 1000, durationFrames: 200 };
    const failed = compileSpec(overrun);
    expect(failed.ok).toBe(false);
  });

  it("compiles custom multi-step camera path durations and rejects mismatched sums", () => {
    const spec = cloneRest();
    const problem = spec.scenes.find((scene: any) => scene.id === "problem");
    problem.actions.push({
      id: "path-test",
      kind: "camera",
      atFrame: 0,
      durationFrames: 120,
      easing: "easeInOut",
      payload: {
        path: [{ targetId: "client", preset: "overview" }, { targetId: "server", preset: "overview" }],
        pathStepFrames: [40, 80],
      },
    });
    const compiled = compileSpec(spec);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const camera = compiled.timeline.scenes.find((item) => item.id === "problem")?.camera ?? [];
    const problemRange = compiled.timeline.scenes.find((item) => item.id === "problem")?.range;
    const problemStart = problemRange?.start ?? 0;
    expect(camera.find((keyframe) => keyframe.role === "shot-step")?.frame).toBe(problemStart + 40);
    expect(camera.find((keyframe) => keyframe.role === "shot-end")?.frame).toBe(problemStart + 120);

    const eased = structuredClone(spec);
    const easedProblem = eased.scenes.find((scene: any) => scene.id === "problem");
    const easedAction = easedProblem.actions.find((item: any) => item.id === "path-test");
    easedAction.payload.pathEasing = [{ easing: "linear" }, { easing: "easeOut", bezier: [0.42, 0, 0.58, 1] }];
    const easedCompile = compileSpec(eased);
    expect(easedCompile.ok).toBe(true);
    if (!easedCompile.ok) return;
    const easedCamera = easedCompile.timeline.scenes.find((item) => item.id === "problem")?.camera ?? [];
    expect(easedCamera.find((keyframe) => keyframe.role === "shot-step")).toMatchObject({ easing: "linear" });
    expect(easedCamera.find((keyframe) => keyframe.role === "shot-end")).toMatchObject({ easing: "easeOut", easingBezier: [0.42, 0, 0.58, 1] });

    const bad = structuredClone(spec);
    const badProblem = bad.scenes.find((scene: any) => scene.id === "problem");
    const action = badProblem.actions.find((item: any) => item.id === "path-test");
    action.payload.pathStepFrames = [30, 30];
    const failed = compileSpec(bad);
    expect(failed.ok).toBe(false);
    expect(failed.diagnostics.some((diagnostic) => diagnostic.code === "CAMERA_STEPS")).toBe(true);
  });

  it("reports local render environment without faking a browser download", async () => {
    const spawn = ((binary: string) => ({
      status: 0,
      stdout: `${binary} version 7.0`,
      stderr: "",
      error: undefined,
      pid: 1,
      output: [],
      signal: null,
    })) as any;
    const network = (() => ({ eth0: [{ internal: false, address: "127.0.0.1" }] })) as any;
    const existsAssets = (path: string) => path.endsWith("assets");
    const launchBrowser = async (path: string | null) => {
      if (!path) throw new Error("no local browser");
      return { version: () => "Chromium 131", close: async () => undefined };
    };
    const auto = await runRenderPreflight({ spawn, network, env: {}, exists: existsAssets, launchBrowser, now: () => new Date("2026-12-24T00:00:00Z") });
    expect(auto.ok).toBe(false);
    expect(auto.status).toBe("NEEDS_SETUP");
    expect(auto.checks.find((check) => check.id === "browser")?.state).toBe("auto");

    const pinned = await runRenderPreflight({
      spawn,
      network,
      env: { STUDIO_BROWSER_EXECUTABLE: "C:/chrome/chrome.exe" },
      exists: () => true,
      launchBrowser,
      now: () => new Date("2026-12-24T00:00:00Z"),
    });
    expect(pinned.ok).toBe(true);
    expect(pinned.status).toBe("READY");
    expect(pinned.browserExecutable).toBe("C:/chrome/chrome.exe");
    expect(pinned.checks.find((check) => check.id === "browser")?.state).toBe("ok");

    const missing = await runRenderPreflight({
      spawn,
      network,
      env: { STUDIO_BROWSER_EXECUTABLE: "C:/missing/chrome.exe" },
      exists: existsAssets,
      launchBrowser,
      now: () => new Date("2026-12-24T00:00:00Z"),
    });
    expect(missing.ok).toBe(false);
    expect(missing.status).toBe("NEEDS_SETUP");
    expect(missing.checks.find((check) => check.id === "browser")?.detail).toContain("不存在");

    const noFfmpeg = await runRenderPreflight({
      spawn: ((binary: string) => ({
        status: binary === "ffmpeg" ? 1 : 0,
        stdout: "",
        stderr: "not found",
        error: undefined,
        pid: 1,
        output: [],
        signal: null,
      })) as any,
      network,
      env: {},
      exists: () => true,
      launchBrowser,
      now: () => new Date("2026-12-24T00:00:00Z"),
    });
    expect(noFfmpeg.ok).toBe(false);
    expect(noFfmpeg.status).toBe("BLOCKED");
    expect(noFfmpeg.checks.find((check) => check.id === "ffmpeg")?.detail).toBe("not found");
  });

  it("reflects narration and music edits in compiled captions and audio events", () => {
    const spec = cloneRest();
    const narrationEdit = applyEditorCommand(spec, { type: "updateNarration", narrationId: "n1", patch: { text: "编辑后的旁白字幕", endMs: 1800 } });
    expect(narrationEdit.ok).toBe(true);
    if (!narrationEdit.ok) return;
    const musicEdit = applyEditorCommand(narrationEdit.spec, { type: "updateMusic", patch: { startFrame: 60, durationFrames: 200 } });
    expect(musicEdit.ok).toBe(true);
    if (!musicEdit.ok) return;
    const compiled = compileSpec(musicEdit.spec);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const captions = compiled.timeline.captions.filter((item) => item.narrationId === "n1");
    expect(captions[0]?.text).toBe("编辑后的旁白字幕");
    expect(captions[0]?.range).toMatchObject({ start: 0, end: Math.round((1800 / 1000) * 30) });
    const music = compiled.timeline.audio.filter((event) => event.kind === "music");
    expect(music[0]?.range.start).toBe(60);
    expect(music[music.length - 1]?.range.end).toBe(260);
  });

  it("advances music and voice source in-points without touching assets", () => {
    const spec = cloneRest();
    spec.narration.find((item: any) => item.id === "n2").audioAssetId = "sfx-click";
    const music = applyEditorCommand(spec, { type: "updateMusic", patch: { startFrame: 60, durationFrames: 200, sourceInFrame: 30 } });
    expect(music.ok).toBe(true);
    if (!music.ok) return;
    const narration = applyEditorCommand(music.spec, { type: "updateNarration", narrationId: "n2", patch: { sourceInFrame: 15 } });
    expect(narration.ok).toBe(true);
    if (!narration.ok) return;
    const compiled = compileSpec(narration.spec);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const musicEvents = compiled.timeline.audio.filter((event) => event.kind === "music");
    expect(musicEvents[0]).toMatchObject({ range: { start: 60 }, sourceInFrame: 30 });
    expect(musicEvents[musicEvents.length - 1]?.sourceOutFrame).toBe(230);
    const voice = compiled.timeline.audio.find((event) => event.id === "voice-n2");
    expect(voice).toMatchObject({ sourceInFrame: 15 });
    expect((voice?.sourceOutFrame ?? 0) - 15).toBe((voice?.range.end ?? 0) - (voice?.range.start ?? 0));
    expect(music.spec.assets).toEqual(spec.assets);

    const reopened = VideoSpecSchema.parse(JSON.parse(JSON.stringify(narration.spec)));
    const recompiled = compileSpec(reopened);
    expect(recompiled.ok).toBe(true);
    if (!recompiled.ok) return;
    expect(recompiled.timeline.audio.find((event) => event.id === "voice-n2")?.sourceInFrame).toBe(15);
    expect(recompiled.timeline.audio.find((event) => event.kind === "music")?.sourceInFrame).toBe(30);
  });

  it("invalidates the render asset fingerprint on add, overwrite, delete and concurrent writes", () => {
    const root = mkdtempSync(join(tmpdir(), "studio-assets-"));
    const publicDir = join(root, "public");
    mkdirSync(join(publicDir, "assets"), { recursive: true });
    writeFileSync(join(publicDir, "assets", "a.svg"), "<svg>red</svg>", "utf8");
    const queue = new RenderQueue(root, { publicDir });
    const initial = queue.assetFingerprint();
    expect(queue.assetFingerprint()).toBe(initial);

    writeFileSync(join(publicDir, "assets", "a.svg"), "<svg>green</svg>", "utf8");
    const overwritten = queue.assetFingerprint();
    expect(overwritten).not.toBe(initial);

    writeFileSync(join(publicDir, "assets", "b.svg"), "<svg>blue</svg>", "utf8");
    writeFileSync(join(publicDir, "assets", "c.svg"), "<svg>yellow</svg>", "utf8");
    const added = queue.assetFingerprint();
    expect(added).not.toBe(overwritten);

    rmSync(join(publicDir, "assets", "b.svg"));
    const deleted = queue.assetFingerprint();
    expect(deleted).not.toBe(added);

    // Deterministic even when uploads happen back-to-back: same final bytes => same version.
    writeFileSync(join(publicDir, "assets", "c.svg"), "<svg>cyan</svg>", "utf8");
    const first = queue.assetFingerprint();
    writeFileSync(join(publicDir, "assets", "c.svg"), "<svg>cyan</svg>", "utf8");
    expect(queue.assetFingerprint()).toBe(first);
    rmSync(root, { recursive: true, force: true });
  });

  it("keeps left-trim timeline and source in-point in lockstep at every boundary", () => {
    const base = { start: 10, sourceIn: 30, duration: 100 };
    expect(clampLeftTrimDelta(-30, base)).toBe(-10);
    const moved = clampLeftTrimDelta(-40, base);
    expect(moved).toBe(-10);
    expect(base.start + moved).toBe(0);
    expect(base.sourceIn + moved).toBe(20);
    const sourceBound = { start: 100, sourceIn: 30, duration: 100 };
    expect(clampLeftTrimDelta(-40, sourceBound)).toBe(-30);
    expect(sourceBound.sourceIn + clampLeftTrimDelta(-40, sourceBound)).toBe(0);
    expect(clampLeftTrimDelta(200, base)).toBe(99);
    const atZero = clampLeftTrimDelta(-5, { start: 0, sourceIn: 30, duration: 100 });
    expect(atZero).toBe(0);
    expect(clampLeftTrimDelta(5, { start: 0, sourceIn: 0, duration: 100 })).toBe(5);
    expect(clampLeftTrimDelta(-5, { start: 20, sourceIn: 0, duration: 100 })).toBe(0);
    expect(clampLeftTrimDelta(0, base)).toBe(0);
  });
});
