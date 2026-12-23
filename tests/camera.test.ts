import { describe, expect, it } from "vitest";
import {
  cameraAt,
  cameraTransform,
  cameraZoom,
  splitPathDuration,
  viewportForTarget,
  worldToScreen,
} from "../src/compiler/camera";
import { ease } from "../src/engine/easing";

const canvas = { width: 1080, height: 1920 };

describe("camera geometry", () => {
  it("centers a zoomed viewport on the target", () => {
    const result = viewportForTarget(canvas.width, canvas.height, { x: 340, y: 760, w: 400, h: 400 }, 2);
    expect(result.clamped).toBe(false);
    expect(result.viewport).toEqual({ x: 270, y: 480, w: 540, h: 960 });
  });

  it("clamps the viewport inside the canvas near an edge", () => {
    const result = viewportForTarget(canvas.width, canvas.height, { x: 0, y: 0, w: 100, h: 100 }, 2);
    expect(result.clamped).toBe(true);
    expect(result.viewport.x).toBe(0);
    expect(result.viewport.y).toBe(0);
    expect(result.viewport.w).toBe(540);
    expect(result.viewport.h).toBe(960);
  });

  it("interpolates between camera keyframes with the destination easing", () => {
    const keyframes = [
      { id: "k0", sceneId: "s", actionId: null, role: "scene-start" as const, frame: 0, viewport: { x: 0, y: 0, w: 1080, h: 1920 }, easing: "linear" as const },
      { id: "k1", sceneId: "s", actionId: "cam", role: "shot-end" as const, frame: 10, viewport: { x: 270, y: 480, w: 540, h: 960 }, easing: "linear" as const },
    ];
    expect(cameraAt(keyframes, 0, 1080, 1920, ease).w).toBe(1080);
    expect(cameraAt(keyframes, 5, 1080, 1920, ease).w).toBeCloseTo(810, 5);
    expect(cameraAt(keyframes, 15, 1080, 1920, ease).w).toBe(540);

    const eased = keyframes.map((keyframe, index) =>
      index === 1 ? { ...keyframe, easing: "easeInOut" as const } : keyframe,
    );
    expect(cameraAt(eased, 5, 1080, 1920, ease).w).toBeCloseTo(810, 5);
    expect(cameraAt(eased, 2, 1080, 1920, ease).w).toBeLessThan(1080);
  });

  it("maps the viewport to the full screen exactly once", () => {
    const viewport = { x: 100, y: 200, w: 540, h: 960 };
    const transform = cameraTransform(viewport, 1080);
    expect(transform.scale).toBe(2);
    expect(worldToScreen({ x: 100, y: 200 }, transform)).toEqual({ x: 0, y: 0 });
    expect(worldToScreen({ x: 640, y: 1160 }, transform)).toEqual({ x: 1080, y: 1920 });
    expect(worldToScreen({ x: 370, y: 680 }, transform)).toEqual({ x: 540, y: 960 });
  });

  it("resolves named camera presets with explicit zoom taking priority", () => {
    expect(cameraZoom({ preset: "overview" })).toBe(1);
    expect(cameraZoom({ preset: "detail" })).toBe(1.5);
    expect(cameraZoom({ preset: "close" })).toBe(2.2);
    expect(cameraZoom({})).toBe(1.5);
    expect(cameraZoom({ preset: "overview", zoom: 2 })).toBe(2);
    const viewport = viewportForTarget(1080, 1920, { x: 340, y: 760, w: 400, h: 400 }, cameraZoom({ preset: "close" }));
    expect(viewport.viewport.w).toBeCloseTo(1080 / 2.2, 5);
  });

  it("splits path durations without losing frames", () => {
    expect(splitPathDuration(100, 3)).toEqual([34, 33, 33]);
    expect(splitPathDuration(10, 2)).toEqual([5, 5]);
    expect(splitPathDuration(5, 5)).toEqual([1, 1, 1, 1, 1]);
    expect(splitPathDuration(0, 2)).toEqual([0, 0]);
    expect(splitPathDuration(10, 0)).toEqual([]);
  });
});
