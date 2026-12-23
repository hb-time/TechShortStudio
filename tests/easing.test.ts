import { describe, expect, it } from "vitest";
import { easeBezier } from "../src/compiler/bezier";
import { actionProgress } from "../src/engine/actionMath";
import { ease } from "../src/engine/easing";
import { cameraAt } from "../src/compiler/camera";
import type { CompiledAction, CameraKeyframe } from "../src/compiler/timeline";
import type { Action } from "../src/schema/actions";
import type { BezierPoints } from "../src/schema/common";

const custom: BezierPoints = [0.42, 0, 0.58, 1];

function actionFixture(easingBezier?: BezierPoints): CompiledAction {
  const action = {
    id: "a",
    kind: "camera",
    atFrame: 0,
    durationFrames: 30,
    easing: "easeInOut",
    ...(easingBezier ? { easingBezier } : {}),
    payload: { preset: "detail" },
  } as Action;
  return { sceneId: "s", action, globalStart: 100, globalEnd: 130 };
}

describe("cubic-bezier easing", () => {
  it("hits exact 0/1 boundaries and clamps out-of-range progress", () => {
    expect(easeBezier(0, custom)).toBe(0);
    expect(easeBezier(1, custom)).toBe(1);
    expect(easeBezier(-1, custom)).toBe(0);
    expect(easeBezier(2, custom)).toBe(1);
    expect(easeBezier(0, [0, 0, 1, 1])).toBe(0);
    expect(easeBezier(1, [0, 0, 1, 1])).toBe(1);
  });

  it("matches a linear control curve and is deterministic", () => {
    const linear: BezierPoints = [0, 0, 1, 1];
    for (const t of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      expect(easeBezier(t, linear)).toBeCloseTo(t, 4);
      expect(easeBezier(t, custom)).toBe(easeBezier(t, custom));
    }
  });

  it("handles extreme control points without NaN and allows deliberate overshoot", () => {
    const extremes: BezierPoints = [1, -2, 0, 3];
    for (const t of [0, 0.01, 0.2, 0.5, 0.8, 0.99, 1]) {
      expect(Number.isFinite(easeBezier(t, extremes))).toBe(true);
    }
    const values = [0.25, 0.5, 0.75, 0.95].map((t) => easeBezier(t, extremes));
    expect(Math.min(...values)).toBeLessThan(0.25);
    expect(Math.max(...values)).toBeGreaterThan(0.95);
  });

  it("returns identical keys at duplicate-frame camera keyframes", () => {
    const viewport = { x: 0, y: 0, w: 1080, h: 1920 };
    const keyframes: CameraKeyframe[] = [
      { id: "k0", sceneId: "s", actionId: null, role: "scene-start", frame: 0, viewport, easing: "linear" },
      { id: "k1", sceneId: "s", actionId: "a", role: "shot-start", frame: 10, viewport, easing: "linear" },
      { id: "k2", sceneId: "s", actionId: "a", role: "shot-end", frame: 10, viewport: { ...viewport, w: 540, h: 960 }, easing: "easeOut", easingBezier: custom },
    ];
    for (const frame of [0, 9, 10, 11, 20]) {
      const value = cameraAt(keyframes, frame, 1080, 1920, ease);
      expect(Number.isFinite(value.w)).toBe(true);
      expect(value.w).toBeGreaterThan(0);
    }
    expect(cameraAt(keyframes, 10, 1080, 1920, ease).w).toBe(540);
  });

  it("applies the custom curve to element actions and hits frame boundaries", () => {
    const entry = actionFixture(custom);
    expect(actionProgress(entry, 99)).toBe(0);
    expect(actionProgress(entry, 100)).toBe(0);
    expect(actionProgress(entry, 115)).toBeCloseTo(easeBezier(0.5, custom), 6);
    expect(actionProgress(entry, 130)).toBe(1);
    expect(actionProgress(entry, 131)).toBe(1);
    // repeated frame evaluations are stable
    expect(actionProgress(entry, 115)).toBe(actionProgress(entry, 115));
  });

  it("normalizes progress across different FPS frame counts", () => {
    const fpsCases = [
      { fps: 24, frames: 24 * 2 },
      { fps: 30, frames: 30 * 2 },
      { fps: 60, frames: 60 * 2 },
    ];
    const atOneSecond = fpsCases.map(({ fps, frames }) => {
      const entry = actionFixture(custom);
      entry.globalEnd = entry.globalStart + frames;
      return actionProgress(entry, entry.globalStart + fps);
    });
    expect(atOneSecond[0]).toBeCloseTo(atOneSecond[1] as number, 8);
    expect(atOneSecond[1]).toBeCloseTo(atOneSecond[2] as number, 8);
    expect(atOneSecond[0]).toBeGreaterThan(0);
    expect(atOneSecond[0]).toBeLessThan(1);
  });
});
