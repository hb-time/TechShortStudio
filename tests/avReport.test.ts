import { describe, expect, it } from "vitest";
import { analyzeAvSync, computePcmEnvelope, detectOnsets, evaluateLoudness } from "../src/compiler/avReport";

function burstPcm(params: { sampleRate: number; durationSec: number; bursts: { atSec: number; durationSec: number; amplitude?: number }[] }): Int16Array {
  const total = Math.floor(params.sampleRate * params.durationSec);
  const pcm = new Int16Array(total);
  for (const burst of params.bursts) {
    const start = Math.floor(burst.atSec * params.sampleRate);
    const length = Math.floor(burst.durationSec * params.sampleRate);
    const amplitude = burst.amplitude ?? 12000;
    for (let index = 0; index < length && start + index < total; index += 1) {
      pcm[start + index] = Math.round(Math.sin((2 * Math.PI * 440 * index) / params.sampleRate) * amplitude);
    }
  }
  return pcm;
}

describe("audio/video sync analysis", () => {
  const sampleRate = 8000;
  const fps = 30;

  it("computes an RMS envelope and detects onsets", () => {
    const pcm = burstPcm({ sampleRate, durationSec: 1, bursts: [{ atSec: 0.2, durationSec: 0.1 }, { atSec: 0.6, durationSec: 0.1 }] });
    const envelope = computePcmEnvelope(pcm, sampleRate, 5);
    expect(envelope.values.length).toBeGreaterThan(150);
    const onsets = detectOnsets(envelope, sampleRate);
    expect(onsets.length).toBeGreaterThanOrEqual(2);
    expect(onsets[0]!.timeSec).toBeGreaterThan(0.18);
    expect(onsets[0]!.timeSec).toBeLessThan(0.24);
  });

  it("reports near-zero offsets for aligned events and locates anomalies", () => {
    const pcm = burstPcm({
      sampleRate,
      durationSec: 2,
      bursts: [
        { atSec: 15 / fps, durationSec: 0.12 },
        { atSec: 45 / fps, durationSec: 0.12 },
      ],
    });
    const report = analyzeAvSync({
      pcm,
      sampleRate,
      fps,
      events: [
        { id: "sfx-a", kind: "sfx", frame: 15 },
        { id: "sfx-b", kind: "sfx", frame: 45 },
        { id: "sfx-missing", kind: "sfx", frame: 30 },
      ],
      toleranceFrames: 1.5,
      searchFrames: 4,
    });
    expect(report.events[0]!.ok).toBe(true);
    expect(Math.abs(report.events[0]!.offsetFrames ?? 99)).toBeLessThan(1.5);
    expect(report.events[1]!.ok).toBe(true);
    expect(report.events[2]!.detectedFrame).toBeNull();
    expect(report.anomalies.map((item) => item.id)).toEqual(["sfx-missing"]);
    expect(report.ok).toBe(false);
    expect(report.maxAbsOffsetFrames).not.toBeNull();
  });

  it("flags shifted events outside tolerance", () => {
    const pcm = burstPcm({ sampleRate, durationSec: 1, bursts: [{ atSec: 10 / fps, durationSec: 0.1 }] });
    const report = analyzeAvSync({
      pcm,
      sampleRate,
      fps,
      events: [{ id: "late", kind: "sfx", frame: 5 }],
      toleranceFrames: 1.5,
      searchFrames: 8,
    });
    expect(report.events[0]!.detectedFrame).not.toBeNull();
    expect(Math.abs(report.events[0]!.offsetFrames ?? 0)).toBeGreaterThan(3);
    expect(report.anomalies).toHaveLength(1);
  });

  it("correlates a known event template under a music bed and measures subframe offset", () => {
    const sampleRate = 8000;
    const total = sampleRate * 2;
    const output = new Int16Array(total);
    // background music bed (continuous 220 Hz sine)
    for (let index = 0; index < total; index += 1) {
      output[index] = Math.round(Math.sin((2 * Math.PI * 220 * index) / sampleRate) * 3000);
    }
    const template = new Int16Array(Math.floor(sampleRate * 0.25));
    for (let index = 0; index < template.length; index += 1) {
      const env = Math.min(1, index / 40) * Math.max(0, 1 - index / template.length);
      template[index] = Math.round(Math.sin((2 * Math.PI * 880 * index) / sampleRate) * 14000 * env);
    }
    // place the event 2 frames late at 30fps (66.67ms)
    const expectedFrame = 15;
    const start = Math.floor((expectedFrame + 2) / 30 * sampleRate);
    for (let index = 0; index < template.length && start + index < total; index += 1) {
      output[start + index] = Math.max(-32768, Math.min(32767, (output[start + index] as number) + (template[index] as number)));
    }
    const report = analyzeAvSync({
      pcm: output,
      sampleRate,
      fps: 30,
      events: [{ id: "event", kind: "sfx", frame: expectedFrame, templatePcm: template }],
      toleranceFrames: 1.5,
      searchFrames: 5,
    });
    expect(report.events[0]!.detectedFrame).not.toBeNull();
    expect(report.events[0]!.offsetFrames!).toBeGreaterThan(1.5);
    expect(report.events[0]!.offsetFrames!).toBeLessThan(2.6);
    expect(report.events[0]!.ok).toBe(false);
    expect(report.anomalies).toHaveLength(1);
    expect(report.events[0]!.strength).toBeGreaterThan(0.3);
  });

  it("accepts Uint8Array PCM and handles empty input", () => {
    const pcm = burstPcm({ sampleRate, durationSec: 1, bursts: [{ atSec: 0.5, durationSec: 0.1 }] });
    const bytes = new Uint8Array(pcm.buffer);
    const report = analyzeAvSync({ pcm: bytes, sampleRate, fps, events: [{ id: "a", kind: "sfx", frame: 15 }] });
    expect(report.events[0]!.ok).toBe(true);
    const empty = analyzeAvSync({ pcm: new Uint8Array(0), sampleRate, fps, events: [{ id: "a", kind: "sfx", frame: 0 }] });
    expect(empty.ok).toBe(false);
  });
});

describe("loudness / true-peak checks", () => {
  it("passes inside target range and reports actionable issues", () => {
    expect(evaluateLoudness({ integrated: -15, truePeak: -1.5 }).ok).toBe(true);
    const quiet = evaluateLoudness({ integrated: -25, truePeak: -1.5 });
    expect(quiet.ok).toBe(false);
    expect(quiet.issues.join(" ")).toMatch(/outside/);
    const peaky = evaluateLoudness({ integrated: -15, truePeak: -0.2 });
    expect(peaky.ok).toBe(false);
    expect(peaky.issues.join(" ")).toMatch(/true peak/);
    expect(evaluateLoudness({ integrated: Number.NaN, truePeak: Number.NaN }).issues).toHaveLength(2);
  });
});
