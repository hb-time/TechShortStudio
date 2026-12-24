import { describe, expect, it } from "vitest";
import { ActionSchema, type Action } from "../src/schema/actions";
import type { CompiledAction } from "../src/compiler/timeline";
import {
  actionProgress,
  cursorAt,
  elementMotion,
  scrollOffsetAt,
  typedTextAt,
} from "../src/engine/actionMath";
import { compileSpec } from "../src/compiler/compile";
import { clone, EXAMPLES } from "./helpers";

const element = {
  id: "e",
  type: "node" as const,
  rect: { x: 0, y: 0, w: 100, h: 100 },
};

function compiled(
  input: Record<string, unknown>,
  globalStart = 10,
  globalEnd = 20,
): CompiledAction {
  const action = ActionSchema.parse({
    id: "a1",
    atFrame: 10,
    durationFrames: 10,
    ...input,
  }) as Action;
  return { sceneId: "s", action, globalStart, globalEnd };
}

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

describe("action state math", () => {
  it("interpolates a move action with easing", () => {
    const move = compiled({
      kind: "move",
      targetId: "e",
      payload: { to: { x: 200, y: 100 } },
    });
    expect(elementMotion(element, [move], 5).rect.x).toBe(0);
    expect(elementMotion(element, [move], 15).rect.x).toBeCloseTo(100, 5);
    expect(elementMotion(element, [move], 20).rect.x).toBeCloseTo(200, 5);
    expect(elementMotion(element, [move], 20).rect.y).toBeCloseTo(100, 5);
  });

  it("fades in and out with enter/exit actions", () => {
    const enter = compiled({ kind: "enter", targetId: "e" }, 10, 20);
    expect(elementMotion(element, [enter], 5).presence).toBe(1);
    expect(elementMotion(element, [enter], 15).presence).toBeCloseTo(0.5, 5);
    expect(elementMotion(element, [enter], 20).presence).toBeCloseTo(1, 5);

    const exit = compiled({ kind: "exit", targetId: "e" }, 30, 40);
    expect(elementMotion(element, [enter, exit], 35).presence).toBeCloseTo(0.5, 5);
    expect(elementMotion(element, [enter, exit], 40).presence).toBe(0);
  });

  it("applies state changes as a discrete chain", () => {
    const state = compiled({
      kind: "state",
      targetId: "e",
      payload: { from: "idle", to: "done" },
    });
    expect(elementMotion(element, [state], 9).status).toBe("idle");
    expect(elementMotion(element, [state], 10).status).toBe("done");
  });

  it("scrolls UI content by offset only after the scroll action starts", () => {
    const scroll = compiled({ kind: "scroll", targetId: "ui", payload: { offset: 300 } }, 10, 30);
    expect(scrollOffsetAt([scroll], "ui", 0)).toBe(0);
    expect(scrollOffsetAt([scroll], "ui", 10)).toBe(0);
    expect(scrollOffsetAt([scroll], "ui", 20)).toBeCloseTo(150, 5);
    expect(scrollOffsetAt([scroll], "ui", 30)).toBe(300);
    expect(scrollOffsetAt([scroll], "other", 30)).toBe(0);
  });

  it("reveals typed text progressively", () => {    const type = compiled({
      kind: "type",
      targetId: "ui",
      payload: { rowIndex: 0, text: "hello" },
    });
    expect(typedTextAt([type], "ui", 0, 9)).toBe("");
    expect(typedTextAt([type], "ui", 0, 15)).toBe("he");
    expect(typedTextAt([type], "ui", 0, 20)).toBe("hello");
  });

  it("moves the cursor to the next interaction row", () => {
    const click = compiled({
      kind: "click",
      targetId: "ui",
      payload: { rowIndex: 2 },
    });
    const rowY = (index: number) => index * 50 + 25;
    expect(cursorAt([click], "ui", rowY, 9, 300, { x: 300, y: 25 }).y).toBe(25);
    expect(cursorAt([click], "ui", rowY, 20, 300, { x: 300, y: 25 }).y).toBe(125);
  });

  it("applies zero-duration actions at their start frame", () => {
    const instant = compiled({ kind: "enter", targetId: "e" }, 10, 10);
    expect(actionProgress(instant, 9)).toBe(0);
    expect(actionProgress(instant, 10)).toBe(1);
    expect(actionProgress(instant, 11)).toBe(1);
  });
});

describe("action validation", () => {
  it("rejects actions outside the scene range", () => {
    const spec = rest();
    spec.scenes[0].actions[0].atFrame = 60;
    expectCode(spec, "ACTION_FRAME");
  });

  it("rejects a missing target", () => {
    const spec = rest();
    spec.scenes[2].actions[0].targetId = "nope";
    expectCode(spec, "ACTION_TARGET");
  });

  it("rejects an action on the wrong element type", () => {
    const spec = rest();
    const flow = spec.scenes[2].actions.find((action: any) => action.kind === "flow");
    flow.targetId = "client";
    expectCode(spec, "ACTION_TARGET_TYPE");
  });

  it("rejects a broken state chain", () => {
    const spec = rest();
    spec.scenes[2].actions[0].payload.from = "wrong";
    expectCode(spec, "STATE_CHAIN");
  });

  it("rejects node state changes before the packet arrives", () => {
    const spec = rest();
    spec.scenes[2].actions.push({
      id: "too-early",
      kind: "state",
      targetId: "server",
      atFrame: 40,
      durationFrames: 0,
      payload: { from: "idle", to: "太早" },
    });
    expectCode(spec, "FLOW_ORDER");
  });

  it("rejects overlapping actions of the same kind on one target", () => {
    const spec = rest();
    spec.scenes[3].actions.push({
      id: "overlap-flow",
      kind: "flow",
      targetId: "flow-main",
      atFrame: 25,
      durationFrames: 10,
      payload: { fromNodeId: "server-node", toNodeId: "route" },
    });
    expectCode(spec, "ACTION_OVERLAP");
  });

  it("rejects a missing camera target", () => {
    const spec = rest();
    const camera = spec.scenes[3].actions.find((action: any) => action.kind === "camera");
    camera.payload.targetId = "nope";
    expectCode(spec, "CAMERA_TARGET");
  });

  it("rejects a move outside the canvas", () => {
    const spec = rest();
    spec.scenes[3].actions.push({
      id: "move-away",
      kind: "move",
      targetId: "server-node",
      atFrame: 10,
      durationFrames: 10,
      payload: { to: { x: -100, y: 0 } },
    });
    expectCode(spec, "MOVE_OUT_OF_CANVAS");
  });

  it("rejects a code highlight past the last line", () => {
    const spec = clone(EXAMPLES["code-execution"]) as any;
    spec.scenes[0].actions[0].payload.line = 99;
    expectCode(spec, "HIGHLIGHT_LINE");
  });

  it("rejects more output lines than exist", () => {
    const spec = clone(EXAMPLES["code-execution"]) as any;
    spec.scenes[1].actions.find((action: any) => action.kind === "output").payload.count = 5;
    expectCode(spec, "OUTPUT_COUNT");
  });

  it("compiles a camera path into sequential keyframes", () => {
    const spec = rest();
    spec.scenes[2].actions.push({
      id: "camera-path",
      kind: "camera",
      atFrame: 100,
      durationFrames: 60,
      easing: "easeInOut",
      payload: {
        path: [
          { targetId: "client", zoom: 1.2 },
          { targetId: "request-pill", zoom: 1.8 },
          { targetId: "server", zoom: 2.4 },
        ],
      },
    });
    const result = compileSpec(spec);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const scene = result.timeline.scenes.find((item) => item.id === "request");
    expect(scene?.camera.map((keyframe) => keyframe.frame)).toEqual([
      174, 274, 294, 314, 334,
    ]);
    const widths = scene?.camera.map((keyframe) => Math.round(keyframe.viewport.w));
    expect(widths).toEqual([1080, 1080, 900, 600, 450]);
  });

  it("rejects a camera path with targetId or a too short duration", () => {
    const conflicting = rest();
    conflicting.scenes[2].actions.push({
      id: "camera-bad",
      kind: "camera",
      atFrame: 100,
      durationFrames: 60,
      payload: { targetId: "client", path: [{ targetId: "server" }] },
    });
    expectCode(conflicting, "CAMERA_PAYLOAD");

    const tooShort = rest();
    tooShort.scenes[2].actions.push({
      id: "camera-short",
      kind: "camera",
      atFrame: 100,
      durationFrames: 1,
      payload: { path: [{ targetId: "client" }, { targetId: "server" }] },
    });
    expectCode(tooShort, "CAMERA_DURATION");

    const missing = rest();
    missing.scenes[2].actions.push({
      id: "camera-missing",
      kind: "camera",
      atFrame: 100,
      durationFrames: 60,
      payload: { path: [{ targetId: "nope" }] },
    });
    expectCode(missing, "CAMERA_TARGET");
  });

  it("rejects a chart highlight index out of range", () => {
    const spec = clone(EXAMPLES["data-story"]) as any;
    spec.scenes[1].actions[0].payload.highlightIndex = 9;
    expectCode(spec, "CHART_INDEX");
  });

  it("rejects a missing audio asset", () => {
    const spec = rest();
    const audio = spec.scenes[2].actions.find((action: any) => action.kind === "audio");
    audio.payload.assetId = "missing";
    expectCode(spec, "ASSET_REF");
  });
});
