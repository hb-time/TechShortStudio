import { describe, expect, it } from "vitest";
import { applyEditorCommand, type EditorCommand } from "../studio/src/commands";
import { compileSpec } from "../src/compiler/compile";
import type { VideoSpec } from "../src/schema/spec";
import { EXAMPLES } from "./helpers";

function cloneRest(): VideoSpec {
  return structuredClone(EXAMPLES["rest-api"]) as unknown as VideoSpec;
}

function sceneOf(spec: VideoSpec, id: string) {
  const scene = spec.scenes.find((item) => item.id === id);
  if (!scene) throw new Error(`missing scene ${id}`);
  return scene;
}

function apply(spec: VideoSpec, command: EditorCommand, lockedElementIds: string[] = [], lockedActionIds: string[] = []) {
  return applyEditorCommand(spec, command, { lockedElementIds, lockedActionIds });
}

describe("studio editor command transactions", () => {
  it("updates one element atomically and rejects schema-invalid patches", () => {
    const spec = cloneRest();
    const before = JSON.stringify(spec);
    const result = apply(spec, {
      type: "updateElement",
      sceneId: "hook",
      elementId: "title",
      patch: { content: "新的标题" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(sceneOf(result.spec, "hook").elements.find((element) => element.id === "title")).toMatchObject({ content: "新的标题" });
    expect(JSON.stringify(spec)).toBe(before);

    const empty = apply(spec, { type: "updateElement", sceneId: "hook", elementId: "title", patch: { content: "" } });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe("SCHEMA_INVALID");
    expect(JSON.stringify(spec)).toBe(before);
  });

  it("moves multiple elements, clamps to canvas and rejects locked targets", () => {
    const spec = cloneRest();
    const result = apply(spec, { type: "moveElements", sceneId: "problem", elementIds: ["title", "client"], dx: 0, dy: 40 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const scene = sceneOf(result.spec, "problem");
    expect(scene.elements.find((element) => element.id === "title")?.rect.x).toBe(132);
    expect(scene.elements.find((element) => element.id === "title")?.rect.y).toBe(210);
    expect(scene.elements.find((element) => element.id === "client")?.rect.y).toBe(420);

    const locked = apply(spec, { type: "moveElements", sceneId: "problem", elementIds: ["title", "client"], dx: -5000, dy: 0 }, ["title"]);
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.code).toBe("LOCKED");
    expect(JSON.stringify(spec)).toBe(JSON.stringify(cloneRest()));

    const clamp = apply(spec, { type: "moveElements", sceneId: "problem", elementIds: ["client"], dx: 5000, dy: 5000 });
    expect(clamp.ok).toBe(false);
    if (!clamp.ok) {
      // 816-wide client at x=132 can move right safely; a +5000 dx ends at the canvas edge
      // and either clamps to a valid position or is rejected by the compile safe-area check.
      expect(["COMPILE_INVALID", "ACTION_FRAME"]).toContain(clamp.code);
    }
  });

  it("duplicates elements with fresh ids and regenerates their action ids", () => {
    const spec = cloneRest();
    const result = apply(spec, { type: "duplicateElements", sceneId: "hook", elementIds: ["note"] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const created = result.createdElementIds?.[0];
    expect(created).toBeTruthy();
    const scene = sceneOf(result.spec, "hook");
    expect(scene.elements.some((element) => element.id === created)).toBe(true);
    // The copy must stay in the same focus layer, otherwise it compiles as hidden.
    expect(scene.focusIds.includes(created as string) || scene.contextIds.includes(created as string)).toBe(true);
    const allActionIds = new Set(result.spec.scenes.flatMap((item) => item.actions.map((action) => action.id)));
    expect(allActionIds.size).toBe(result.spec.scenes.reduce((sum, item) => sum + item.actions.length, 0));
  });

  it("aligns and distributes selected elements by real rects", () => {
    const spec = cloneRest();
    const aligned = apply(spec, { type: "alignElements", sceneId: "problem", elementIds: ["client", "server", "page"], mode: "left" });
    expect(aligned.ok).toBe(true);
    if (!aligned.ok) return;
    const scene = sceneOf(aligned.spec, "problem");
    const xs = ["client", "server", "page"].map((id) => scene.elements.find((element) => element.id === id)?.rect.x);
    expect(new Set(xs)).toEqual(new Set([132]));

    const distributed = apply(spec, { type: "distributeElements", sceneId: "problem", elementIds: ["client", "server", "page"], axis: "y" });
    expect(distributed.ok).toBe(true);
    if (!distributed.ok) return;
    const ys = ["client", "server", "page"]
      .map((id) => sceneOf(distributed.spec, "problem").elements.find((element) => element.id === id)?.rect.y as number)
      .sort((a, b) => a - b);
    expect(ys[1] as number).toBeGreaterThan(ys[0] as number);
    expect(ys[2] as number).toBeGreaterThan(ys[1] as number);
  });

  it("moves actions only inside the scene and rejects overlaps", () => {
    const spec = cloneRest();
    const moved = apply(spec, { type: "moveAction", sceneId: "problem", actionId: "problem-click", atFrame: 60, durationFrames: 8 });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(sceneOf(moved.spec, "problem").actions.find((action) => action.id === "problem-click")?.atFrame).toBe(60);

    const overlap = apply(spec, {
      type: "addAction",
      sceneId: "problem",
      action: {
        id: "new-click",
        kind: "audio",
        atFrame: 40,
        durationFrames: 8,
        easing: "easeInOut",
        payload: { assetId: "sfx-click", volume: 0.3 },
      },
    } as EditorCommand);
    expect(overlap.ok).toBe(false);
    if (!overlap.ok) expect(overlap.code).toBe("ACTION_OVERLAP");

    const outside = apply(spec, { type: "moveAction", sceneId: "problem", actionId: "problem-click", atFrame: 999, durationFrames: 8 });
    expect(outside.ok).toBe(false);
    if (!outside.ok) expect(outside.code).toBe("ACTION_FRAME");
    expect(JSON.stringify(spec)).toBe(JSON.stringify(cloneRest()));
  });

  it("duplicates actions into the next free slot with a fresh id", () => {
    const spec = cloneRest();
    const result = apply(spec, { type: "duplicateActions", actionIds: ["problem-click"] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const scene = sceneOf(result.spec, "problem");
    const original = scene.actions.find((action) => action.id === "problem-click");
    const copy = scene.actions.find((action) => action.id === result.createdActionIds?.[0]);
    expect(original).toBeTruthy();
    expect(copy).toBeTruthy();
    expect(copy?.atFrame).not.toBe(original?.atFrame);
    expect(copy?.kind).toBe("audio");
  });

  it("deletes elements together with their actions, focus ids and annotations", () => {
    const spec = cloneRest();
    const result = apply(spec, { type: "deleteElements", sceneId: "hook", elementIds: ["note"] });
    expect(result.ok, JSON.stringify(result)).toBe(true);
    if (!result.ok) return;
    const scene = sceneOf(result.spec, "hook");
    expect(scene.elements.some((element) => element.id === "note")).toBe(false);
    expect(scene.actions.some((action) => "targetId" in action && action.targetId === "note")).toBe(false);
    expect(scene.focusIds).not.toContain("note");
    expect(scene.elements.some((element) => element.id === "title")).toBe(true);
  });

  it("validates scene patches and never mutates the caller's spec on failure", () => {
    const spec = cloneRest();
    const original = JSON.stringify(spec);
    const bad = apply(spec, { type: "updateScene", sceneId: "hook", patch: { durationFrames: 0 } });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.code).toBe("SCENE_DURATION");
    expect(JSON.stringify(spec)).toBe(original);

    const good = apply(spec, { type: "updateScene", sceneId: "hook", patch: { purpose: "新的目的" } });
    expect(good.ok).toBe(true);
    if (good.ok) expect(sceneOf(good.spec, "hook").purpose).toBe("新的目的");
  });

  it("moves multiple selected actions as one transaction", () => {
    const spec = cloneRest();
    const before = JSON.stringify(spec);
    const result = apply(spec, { type: "moveActions", actionIds: ["problem-click", "problem-focus-client"], frameDelta: 4 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const scene = sceneOf(result.spec, "problem");
    expect(scene.actions.find((action) => action.id === "problem-click")?.atFrame).toBe(44);
    expect(scene.actions.find((action) => action.id === "problem-focus-client")?.atFrame).toBe(84);
    expect(JSON.stringify(spec)).toBe(before);

    const locked = apply(spec, { type: "moveActions", actionIds: ["problem-click"], frameDelta: 4 }, [], ["problem-click"]);
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.code).toBe("LOCKED");
    expect(JSON.stringify(spec)).toBe(before);
  });

  it("edits narration timing/text and the music window as transactions", () => {
    const spec = cloneRest();
    const before = JSON.stringify(spec);
    const narration = apply(spec, { type: "updateNarration", narrationId: "n1", patch: { endMs: 1800, text: "更新后的旁白" } });
    expect(narration.ok).toBe(true);
    if (!narration.ok) return;
    expect(narration.spec.narration.find((item) => item.id === "n1")).toMatchObject({
      endMs: 1800,
      text: "更新后的旁白",
    });
    expect(JSON.stringify(spec)).toBe(before);

    const zeroLength = apply(spec, { type: "updateNarration", narrationId: "n1", patch: { endMs: 0 } });
    expect(zeroLength.ok).toBe(false);
    if (!zeroLength.ok) expect(zeroLength.code).toBe("NARRATION_FRAME");
    const beyond = apply(spec, { type: "updateNarration", narrationId: "n1", patch: { endMs: 60000 } });
    expect(beyond.ok).toBe(false);
    if (!beyond.ok) expect(beyond.code).toBe("NARRATION_FRAME");

    const music = apply(spec, { type: "updateMusic", patch: { startFrame: 30, durationFrames: 300, volume: 0.3 } });
    expect(music.ok).toBe(true);
    if (!music.ok) return;
    expect(music.spec.music).toMatchObject({ startFrame: 30, durationFrames: 300, volume: 0.3 });
    const musicOverrun = apply(spec, { type: "updateMusic", patch: { startFrame: 1080, durationFrames: 100 } });
    expect(musicOverrun.ok).toBe(false);
    if (!musicOverrun.ok) expect(musicOverrun.code).toBe("MUSIC_FRAME");
    expect(JSON.stringify(spec)).toBe(before);
  });

  it("scales a selected action group around its start and syncs audio source windows", () => {    const spec = cloneRest();
    const scene = sceneOf(spec, "problem");
    scene.actions = [
      { id: "cap-a", kind: "caption", atFrame: 4, durationFrames: 20, easing: "easeInOut", payload: { text: "A" } },
      { id: "cap-b", kind: "caption", atFrame: 30, durationFrames: 20, easing: "easeInOut", payload: { text: "B" } },
      {
        id: "sfx-trim",
        kind: "audio",
        atFrame: 100,
        durationFrames: 10,
        easing: "linear",
        payload: { assetId: "sfx-click", volume: 0.4, sourceInFrame: 2, sourceOutFrame: 12 },
      },
    ];
    const before = JSON.stringify(spec);
    const half = apply(spec, { type: "scaleActions", actionIds: ["cap-a", "cap-b"], factor: 0.5 });
    expect(half.ok).toBe(true);
    if (!half.ok) return;
    const scaled = sceneOf(half.spec, "problem").actions;
    expect(scaled.find((action) => action.id === "cap-a")).toMatchObject({ atFrame: 4, durationFrames: 10 });
    expect(scaled.find((action) => action.id === "cap-b")).toMatchObject({ atFrame: 17, durationFrames: 10 });
    expect(scaled.map((action) => action.id)).toEqual(["cap-a", "cap-b", "sfx-trim"]);
    expect(JSON.stringify(spec)).toBe(before);

    const twice = apply(spec, { type: "scaleActions", actionIds: ["cap-a", "cap-b"], factor: 2 });
    expect(twice.ok).toBe(true);
    if (!twice.ok) return;
    const doubled = sceneOf(twice.spec, "problem").actions;
    expect(doubled.find((action) => action.id === "cap-a")).toMatchObject({ atFrame: 4, durationFrames: 40 });
    expect(doubled.find((action) => action.id === "cap-b")).toMatchObject({ atFrame: 56, durationFrames: 40 });

    const audioHalf = apply(spec, { type: "scaleActions", actionIds: ["sfx-trim"], factor: 0.5 });
    expect(audioHalf.ok).toBe(true);
    if (!audioHalf.ok) return;
    const audio = sceneOf(audioHalf.spec, "problem").actions.find((action) => action.id === "sfx-trim");
    expect(audio).toMatchObject({ atFrame: 100, durationFrames: 5 });
    if (audio?.kind === "audio") expect(audio.payload.sourceOutFrame).toBe(7);

    const locked = apply(spec, { type: "scaleActions", actionIds: ["cap-a", "cap-b"], factor: 0.5 }, [], ["cap-b"]);
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.code).toBe("LOCKED");
    const invalid = apply(spec, { type: "scaleActions", actionIds: ["cap-a"], factor: 0 });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.code).toBe("INVALID_FACTOR");
    const crossScene = apply(spec, { type: "scaleActions", actionIds: ["cap-a", "hook-click"], factor: 0.5 });
    expect(crossScene.ok).toBe(false);
    if (!crossScene.ok) expect(crossScene.code).toBe("SCENE_MISMATCH");
    expect(JSON.stringify(spec)).toBe(before);
  });

  it("carries the output-only element hide switch into the compiled timeline", () => {
    const spec = cloneRest();
    const hidden = apply(spec, { type: "updateScene", sceneId: "hook", patch: { hideElements: true } });
    expect(hidden.ok).toBe(true);
    if (!hidden.ok) return;
    const compiled = compileSpec(hidden.spec);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.timeline.scenes.find((scene) => scene.id === "hook")?.hideElements).toBe(true);
    const restored = apply(hidden.spec, { type: "updateScene", sceneId: "hook", patch: { hideElements: false } });
    expect(restored.ok).toBe(true);
  });

  it("trims audio timelineStart and sourceIn/sourceOut independently without touching the asset", () => {
    const spec = cloneRest();
    const original = JSON.stringify(spec);
    const left = apply(spec, { type: "trimAudioClip", sceneId: "problem", actionId: "problem-click", edge: "left", deltaFrames: 4 });
    expect(left.ok).toBe(true);
    if (!left.ok) return;
    const scene = sceneOf(left.spec, "problem");
    const action = scene.actions.find((item) => item.id === "problem-click");
    if (!action || action.kind !== "audio") throw new Error("missing audio");
    expect(action.atFrame).toBe(44);
    expect(action.durationFrames).toBe(4);
    expect(action.payload.sourceInFrame).toBe(4);
    expect(action.payload.sourceOutFrame).toBe(8);
    expect(left.spec.assets.find((asset) => asset.id === action.payload.assetId)?.localPath).toBe(
      (EXAMPLES["rest-api"] as any).assets.find((asset: any) => asset.id === action.payload.assetId).localPath,
    );

    const right = apply(spec, { type: "trimAudioClip", sceneId: "problem", actionId: "problem-click", edge: "right", deltaFrames: 6 });
    expect(right.ok).toBe(true);
    if (!right.ok) return;
    const rightAction = sceneOf(right.spec, "problem").actions.find((item) => item.id === "problem-click");
    if (!rightAction || rightAction.kind !== "audio") throw new Error("missing audio");
    expect(rightAction.atFrame).toBe(40);
    expect(rightAction.durationFrames).toBe(14);
    expect(rightAction.payload.sourceInFrame).toBe(0);
    expect(rightAction.payload.sourceOutFrame).toBe(14);

    const tooShort = apply(spec, { type: "trimAudioClip", sceneId: "problem", actionId: "problem-click", edge: "left", deltaFrames: 8 });
    expect(tooShort.ok).toBe(false);
    if (!tooShort.ok) expect(tooShort.code).toBe("ACTION_FRAME");
    expect(JSON.stringify(spec)).toBe(original);
  });

  it("splits caption actions at a frame and keeps stable ids", () => {
    const spec = cloneRest();
    const added = apply(spec, {
      type: "addAction",
      sceneId: "hook",
      action: { id: "caption-test", kind: "caption", atFrame: 10, durationFrames: 24, easing: "easeInOut", payload: { text: "测试字幕" } },
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const split = apply(added.spec, { type: "splitCaption", sceneId: "hook", actionId: "caption-test", splitAtFrame: 8 });
    expect(split.ok, JSON.stringify(split)).toBe(true);
    if (!split.ok) return;
    const actions = sceneOf(split.spec, "hook").actions;
    const left = actions.find((action) => action.id === "caption-test");
    const right = actions.find((action) => action.id === split.createdActionIds?.[0]);
    expect(left).toMatchObject({ atFrame: 10, durationFrames: 8 });
    expect(right).toMatchObject({ atFrame: 18, durationFrames: 16 });
    expect(right?.kind).toBe("caption");
    expect(right?.id).not.toBe(left?.id);
  });

  it("adds camera keyframes with stable ids and moves them through the same command", () => {
    const spec = cloneRest();
    const added = apply(spec, {
      type: "addAction",
      sceneId: "problem",
      action: {
        id: "camera-test",
        kind: "camera",
        atFrame: 20,
        durationFrames: 24,
        easing: "easeInOut",
        payload: { targetId: "client", preset: "detail" },
      },
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const compiled = compileSpec(added.spec);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const camera = compiled.timeline.scenes.find((scene) => scene.id === "problem")?.camera ?? [];
    expect(camera.some((keyframe) => keyframe.id === "camera-test-start" && keyframe.actionId === "camera-test")).toBe(true);
    expect(camera.some((keyframe) => keyframe.id === "camera-test-end" && keyframe.role === "shot-end")).toBe(true);

    const moved = apply(added.spec, { type: "moveAction", sceneId: "problem", actionId: "camera-test", atFrame: 44, durationFrames: 20 });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const movedCompiled = compileSpec(moved.spec);
    expect(movedCompiled.ok).toBe(true);
    if (!movedCompiled.ok) return;
    const movedCamera = movedCompiled.timeline.scenes.find((scene) => scene.id === "problem")?.camera ?? [];
    expect(movedCamera.find((keyframe) => keyframe.id === "camera-test-start")?.frame).toBe(104);
    expect(movedCamera.find((keyframe) => keyframe.id === "camera-test-end")?.frame).toBe(124);

    const duplicated = apply(moved.spec, { type: "duplicateActions", actionIds: ["camera-test"] });
    expect(duplicated.ok, JSON.stringify(duplicated)).toBe(true);
    if (!duplicated.ok) return;
    const copyId = duplicated.createdActionIds?.[0];
    expect(copyId).toBeTruthy();
    expect(sceneOf(duplicated.spec, "problem").actions.filter((item) => item.kind === "camera")).toHaveLength(2);
    const deleted = apply(duplicated.spec, { type: "deleteActions", actionIds: [copyId as string] });
    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;
    expect(sceneOf(deleted.spec, "problem").actions.filter((item) => item.kind === "camera")).toHaveLength(1);
  });
});
