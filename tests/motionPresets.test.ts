import { describe, expect, it } from "vitest";
import { MOTION_EASE, exitPreset, overshootPreset, risePreset, staggerPreset } from "../src/motion/presets";

describe("motion presets", () => {
  it("returns editable deterministic tracks with explicit curves", () => {
    const rise = risePreset({ id: "rise", targetId: "n1", property: "opacity", start: 10, from: 0, to: 1, durationFrames: 24, bezier: MOTION_EASE.snap });
    expect(rise.keyframes).toHaveLength(2);
    expect(rise.keyframes[0]?.easingBezier).toEqual(MOTION_EASE.snap);
    expect(rise.keyframes[1]?.frame).toBe(34);

    const overshoot = overshootPreset({ id: "pop", targetId: "n2", property: "scaleX", start: 20, from: 0.8, to: 1, durationFrames: 20, overshoot: 0.1 });
    expect(overshoot.keyframes).toHaveLength(3);
    expect(overshoot.keyframes[1]?.value).toBeCloseTo(1.02, 6);
    expect(overshoot.keyframes[2]?.value).toBe(1);

    const exit = exitPreset({ id: "out", targetId: "n3", property: "opacity", start: 40, from: 1, to: 0, durationFrames: 12, bezier: MOTION_EASE.exit });
    expect(exit.keyframes[1]?.frame).toBe(52);
    expect(exit.keyframes[1]?.value).toBe(0);

    const stagger = staggerPreset({ targets: ["a", "b", "c"], idPrefix: "st", property: "opacity", start: 10, from: 0, to: 1, durationFrames: 18, staggerFrames: 4 });
    expect(stagger.map((track) => track.keyframes[0]?.frame)).toEqual([10, 14, 18]);
    expect(stagger.every((track) => track.keyframes[1]?.easing === "easeInOut" || track.keyframes[1]?.easingBezier !== undefined)).toBe(true);
  });
});
