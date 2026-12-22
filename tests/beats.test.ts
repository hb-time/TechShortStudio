import { describe, expect, it } from "vitest";
import {
  beatFrame,
  beatFrames,
  idealBeatFrame,
  type BeatConfig,
} from "../src/compiler/beats";

const config = (bpm: number, fps: number, beatOffsetSec = 0): BeatConfig => ({
  bpm,
  fps,
  beatOffsetSec,
});

describe("beat math", () => {
  it("is exactly 15 frames per beat at 120 BPM / 30fps", () => {
    expect(beatFrame(0, config(120, 30))).toBe(0);
    expect(beatFrame(1, config(120, 30))).toBe(15);
    expect(beatFrame(8, config(120, 30))).toBe(120);
  });

  it("rounds absolute time, never accumulating error (130 BPM)", () => {
    const cfg = config(130, 30);
    for (let i = 0; i < 40; i += 1) {
      const frame = beatFrame(i, cfg);
      expect(Math.abs(frame - idealBeatFrame(i, cfg))).toBeLessThanOrEqual(0.5);
    }
    expect(beatFrame(10, cfg)).toBe(Math.round(idealBeatFrame(10, cfg)));
    expect(beatFrame(10, cfg)).not.toBe(beatFrame(1, cfg) * 10);
  });

  it("handles 140 BPM at 24fps and 120 BPM at 60fps", () => {
    for (const [bpm, fps] of [
      [140, 24],
      [120, 60],
      [130, 60],
      [140, 30],
    ] as const) {
      const cfg = config(bpm, fps);
      for (let i = 0; i < 24; i += 1) {
        expect(Math.abs(beatFrame(i, cfg) - idealBeatFrame(i, cfg))).toBeLessThanOrEqual(0.5);
      }
    }
    expect(beatFrame(1, config(120, 60))).toBe(30);
  });

  it("applies a beat offset in seconds", () => {
    const cfg = config(120, 30, 0.25);
    expect(beatFrame(0, cfg)).toBe(8);
    expect(beatFrame(1, cfg)).toBe(23);
  });

  it("lists only beats inside the timeline", () => {
    const frames = beatFrames(1080, config(120, 30));
    expect(frames.length).toBe(72);
    expect(frames[0]).toBe(0);
    expect(frames[frames.length - 1]).toBe(1065);
    expect(frames.every((frame) => frame < 1080)).toBe(true);
  });
});
