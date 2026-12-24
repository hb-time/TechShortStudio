import { describe, expect, it } from "vitest";
import { compileSpec } from "../src/compiler/compile";
import { VideoSpecSchema } from "../src/schema/spec";
import { applyEditorCommand } from "../studio/src/commands";
import { runRenderPreflight } from "../studio/server/renderPreflight";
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

  it("reports local render environment without faking a browser download", () => {
    const spawn = ((binary: string) => ({
      status: 0,
      stdout: `${binary} version 7.0`,
      stderr: "",
      error: undefined,
      pid: 1,
      output: [],
      signal: null,
    })) as any;
    const auto = runRenderPreflight({ spawn, env: {}, exists: () => false, now: () => new Date("2026-12-24T00:00:00Z") });
    expect(auto.ok).toBe(true);
    expect(auto.checks.find((check) => check.id === "browser")?.state).toBe("auto");
    expect(auto.checks.filter((check) => check.id === "ffmpeg" || check.id === "ffprobe").every((check) => check.ok)).toBe(true);

    const pinned = runRenderPreflight({
      spawn,
      env: { STUDIO_BROWSER_EXECUTABLE: "C:/chrome/chrome.exe" },
      exists: () => true,
      now: () => new Date("2026-12-24T00:00:00Z"),
    });
    expect(pinned.browserExecutable).toBe("C:/chrome/chrome.exe");
    expect(pinned.checks.find((check) => check.id === "browser")?.state).toBe("ok");

    const missing = runRenderPreflight({
      spawn,
      env: { STUDIO_BROWSER_EXECUTABLE: "C:/missing/chrome.exe" },
      exists: () => false,
      now: () => new Date("2026-12-24T00:00:00Z"),
    });
    expect(missing.ok).toBe(false);
    expect(missing.checks.find((check) => check.id === "browser")?.detail).toContain("不存在");

    const noFfmpeg = runRenderPreflight({
      spawn: ((binary: string) => ({
        status: binary === "ffmpeg" ? 1 : 0,
        stdout: "",
        stderr: "not found",
        error: undefined,
        pid: 1,
        output: [],
        signal: null,
      })) as any,
      env: {},
      exists: () => false,
      now: () => new Date("2026-12-24T00:00:00Z"),
    });
    expect(noFfmpeg.ok).toBe(false);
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
});
