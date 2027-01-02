/**
 * Audio/video synchronization analysis helpers.
 *
 * Works on decoded mono PCM (s16le) and timeline audio events. Energy is
 * measured in short sliding windows, onsets are detected as sharp positive
 * envelope jumps, and each expected event frame is matched to the nearest
 * onset inside a bounded search window. All functions are pure and testable
 * with synthetic PCM; no filesystem or ffmpeg dependency here.
 */

export interface SyncEventInput {
  id: string;
  kind: string;
  frame: number;
  /** Optional source waveform for the event (decoded s16le mono). */
  templatePcm?: Int16Array | Uint8Array;
}

export interface SyncEventResult {
  id: string;
  kind: string;
  expectedFrame: number;
  detectedFrame: number | null;
  offsetFrames: number | null;
  ok: boolean;
  strength: number;
}

export interface AvSyncReport {
  sampleRate: number;
  fps: number;
  toleranceFrames: number;
  searchFrames: number;
  events: SyncEventResult[];
  anomalies: SyncEventResult[];
  maxAbsOffsetFrames: number | null;
  meanAbsOffsetFrames: number | null;
  ok: boolean;
}

export interface EnvelopeResult {
  windowFrames: number;
  windowSamples: number;
  values: number[];
}

/** Compute RMS envelope in windows of `windowSamples` over s16le PCM. */
export function computePcmEnvelope(pcm: Int16Array | Uint8Array, sampleRate: number, windowMs = 5): EnvelopeResult {
  let samples: Int16Array;
  if (pcm instanceof Int16Array) {
    samples = pcm;
  } else {
    const usable = pcm.byteLength - (pcm.byteLength % 2);
    const buffer = pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + usable);
    samples = new Int16Array(buffer);
  }
  const windowSamples = Math.max(1, Math.round((sampleRate * windowMs) / 1000));
  const values: number[] = [];
  for (let start = 0; start < samples.length; start += windowSamples) {
    const end = Math.min(samples.length, start + windowSamples);
    let sum = 0;
    for (let index = start; index < end; index += 1) {
      const value = (samples[index] as number) / 32768;
      sum += value * value;
    }
    values.push(Math.sqrt(sum / Math.max(1, end - start)));
  }
  return { windowFrames: windowMs, windowSamples, values };
}

export interface Onset {
  timeSec: number;
  strength: number;
}

/** Detect positive envelope jumps above an adaptive noise floor. */
export function detectOnsets(envelope: EnvelopeResult, sampleRate: number, options: { minStrength?: number; ratio?: number } = {}): Onset[] {
  const values = envelope.values;
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
  const peak = sorted[sorted.length - 1] ?? 0;
  const floor = Math.max(options.minStrength ?? 0.004, median * 2, peak * (options.ratio ? 1 / options.ratio : 0.02));
  const onsets: Onset[] = [];
  let lastTime = -Infinity;
  for (let index = 1; index < values.length; index += 1) {
    const current = values[index] as number;
    const previous = values[index - 1] as number;
    const delta = current - previous;
    if (current >= floor && delta >= Math.max(floor * 0.35, 0.002)) {
      const timeSec = (index * envelope.windowSamples) / sampleRate;
      if (timeSec - lastTime >= 0.03) {
        onsets.push({ timeSec, strength: delta });
        lastTime = timeSec;
      }
    }
  }
  return onsets;
}

function toFloatSamples(pcm: Int16Array | Uint8Array): Float32Array {
  let samples: Int16Array;
  if (pcm instanceof Int16Array) samples = pcm;
  else {
    const usable = pcm.byteLength - (pcm.byteLength % 2);
    const buffer = pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + usable);
    samples = new Int16Array(buffer);
  }
  const out = new Float32Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) out[index] = (samples[index] as number) / 32768;
  return out;
}

/** Box-decimate float samples by an integer factor for fast correlation. */
function decimate(samples: Float32Array, factor: number): Float32Array {
  if (factor <= 1) return samples;
  const length = Math.floor(samples.length / factor);
  const out = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    let sum = 0;
    const start = index * factor;
    for (let offset = 0; offset < factor; offset += 1) sum += samples[start + offset] as number;
    out[index] = sum / factor;
  }
  return out;
}

interface CorrelationResult {
  offsetFrames: number;
  score: number;
}

/**
 * Locate a known event waveform inside the decoded output using normalized
 * cross-correlation over a bounded search window. Robust to a music bed
 * because only the event's own waveform contributes to the correlation peak.
 */
export function correlateEventTemplate(params: {
  output: Int16Array | Uint8Array;
  template: Int16Array | Uint8Array;
  sampleRate: number;
  fps: number;
  expectedFrame: number;
  searchFrames?: number;
}): CorrelationResult | null {
  const { sampleRate, fps, expectedFrame } = params;
  const searchFrames = params.searchFrames ?? 6;
  const targetRate = 1000;
  const factor = Math.max(1, Math.round(sampleRate / targetRate));
  const output = decimate(toFloatSamples(params.output), factor);
  const template = decimate(toFloatSamples(params.template), factor);
  if (template.length < 8 || output.length < template.length) return null;
  const effectiveRate = sampleRate / factor;
  const samplesPerFrame = effectiveRate / fps;
  const expectedSample = expectedFrame * samplesPerFrame;
  const maxLag = Math.ceil(searchFrames * samplesPerFrame);
  let templateNorm = 0;
  for (const value of template) templateNorm += value * value;
  if (templateNorm <= 1e-9) return null;
  let best: { lag: number; score: number } | null = null;
  for (let lag = -maxLag; lag <= maxLag; lag += 1) {
    const start = Math.round(expectedSample + lag);
    if (start < 0 || start + template.length > output.length) continue;
    let dot = 0;
    let energy = 0;
    for (let index = 0; index < template.length; index += 1) {
      const value = output[start + index] as number;
      dot += value * (template[index] as number);
      energy += value * value;
    }
    if (energy <= 1e-9) continue;
    const score = dot / Math.sqrt(templateNorm * energy);
    if (!best || score > best.score) best = { lag, score };
  }
  if (!best || best.score < 0.15) return null;
  return {
    offsetFrames: Number((best.lag / samplesPerFrame).toFixed(3)),
    score: Number(best.score.toFixed(4)),
  };
}

export function analyzeAvSync(params: {
  pcm: Int16Array | Uint8Array;
  sampleRate: number;
  fps: number;
  events: SyncEventInput[];
  toleranceFrames?: number;
  searchFrames?: number;
  windowMs?: number;
}): AvSyncReport {
  const { pcm, sampleRate, fps, events } = params;
  const toleranceFrames = params.toleranceFrames ?? 1.5;
  const searchFrames = params.searchFrames ?? 6;
  const envelope = computePcmEnvelope(pcm, sampleRate, params.windowMs ?? 5);
  const onsets = detectOnsets(envelope, sampleRate);
  const results: SyncEventResult[] = events.map((event) => {
    if (event.templatePcm) {
      const correlated = correlateEventTemplate({
        output: pcm,
        template: event.templatePcm,
        sampleRate,
        fps,
        expectedFrame: event.frame,
        searchFrames,
      });
      if (correlated) {
        return {
          id: event.id,
          kind: event.kind,
          expectedFrame: event.frame,
          detectedFrame: Number((event.frame + correlated.offsetFrames).toFixed(3)),
          offsetFrames: correlated.offsetFrames,
          ok: Math.abs(correlated.offsetFrames) <= toleranceFrames,
          strength: correlated.score,
        };
      }
    }
    const expectedSec = event.frame / fps;
    const windowSec = searchFrames / fps;
    let best: Onset | null = null;
    for (const onset of onsets) {
      const offset = onset.timeSec - expectedSec;
      if (Math.abs(offset) <= windowSec) {
        if (!best || Math.abs(offset) < Math.abs(best.timeSec - expectedSec) || (Math.abs(offset) === Math.abs(best.timeSec - expectedSec) && onset.strength > best.strength)) {
          best = onset;
        }
      }
    }
    if (!best) {
      return {
        id: event.id,
        kind: event.kind,
        expectedFrame: event.frame,
        detectedFrame: null,
        offsetFrames: null,
        ok: false,
        strength: 0,
      };
    }
    const detectedFrame = best.timeSec * fps;
    const offsetFrames = detectedFrame - event.frame;
    return {
      id: event.id,
      kind: event.kind,
      expectedFrame: event.frame,
      detectedFrame: Number(detectedFrame.toFixed(3)),
      offsetFrames: Number(offsetFrames.toFixed(3)),
      ok: Math.abs(offsetFrames) <= toleranceFrames,
      strength: Number(best.strength.toFixed(4)),
    };
  });
  const anomalies = results.filter((item) => !item.ok);
  const offsets = results.map((item) => item.offsetFrames).filter((value): value is number => value !== null);
  return {
    sampleRate,
    fps,
    toleranceFrames,
    searchFrames,
    events: results,
    anomalies,
    maxAbsOffsetFrames: offsets.length > 0 ? Number(Math.max(...offsets.map((value) => Math.abs(value))).toFixed(3)) : null,
    meanAbsOffsetFrames: offsets.length > 0 ? Number((offsets.reduce((sum, value) => sum + Math.abs(value), 0) / offsets.length).toFixed(3)) : null,
    ok: anomalies.length === 0,
  };
}

export interface LoudnessThresholds {
  targetLufs?: number;
  lufsTolerance?: number;
  maxTruePeak?: number;
}

export interface LoudnessEvaluation {
  ok: boolean;
  issues: string[];
  integrated: number;
  truePeak: number;
}

export function evaluateLoudness(
  measurement: { integrated: number; truePeak: number },
  thresholds: LoudnessThresholds = {},
): LoudnessEvaluation {
  const target = thresholds.targetLufs ?? -15;
  const tolerance = thresholds.lufsTolerance ?? 2;
  const maxPeak = thresholds.maxTruePeak ?? -1;
  const issues: string[] = [];
  if (!Number.isFinite(measurement.integrated)) issues.push("integrated loudness missing");
  else if (Math.abs(measurement.integrated - target) > tolerance) {
    issues.push(`integrated ${measurement.integrated.toFixed(1)} LUFS outside ${target}±${tolerance}`);
  }
  if (!Number.isFinite(measurement.truePeak)) issues.push("true peak missing");
  else if (measurement.truePeak > maxPeak) issues.push(`true peak ${measurement.truePeak.toFixed(1)} dBTP above ${maxPeak}`);
  return { ok: issues.length === 0, issues, integrated: measurement.integrated, truePeak: measurement.truePeak };
}
