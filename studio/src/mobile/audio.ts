/**
 * Offline audio mixing + BS.1770 loudness normalization for Android rendering.
 *
 * Uses the WebView's WebAudio OfflineAudioContext to decode project audio and
 * render the exact timeline mix (placement, source trims, volume, fades,
 * ducking already baked by the compiler). The resulting PCM is transferred in
 * chunks to the Android host which encodes AAC with MediaCodec and muxes it
 * with H.264 video. Loudness measurements use ITU-R BS.1770 K-weighting and
 * 400ms/100ms gated blocks at 48 kHz.
 */
import type { Timeline } from "../../../src/compiler/timeline";
import { ApiError } from "./errors";
import { appendBytes, deleteFile, writeBytes } from "./native";

export const MOBILE_AUDIO_SAMPLE_RATE = 48000;
export const MOBILE_AUDIO_CHANNELS = 2;

export interface MobileAudioInfo {
  hasAudio: boolean;
  pcmPath: string;
  sampleRate: number;
  channels: number;
  frames: number;
  loudness: { integrated: number; truePeak: number } | null;
}

export interface LoudnessMeasurement {
  integrated: number;
  truePeak: number;
}

class Biquad {
  private b0: number;
  private b1: number;
  private b2: number;
  private a1: number;
  private a2: number;
  private z1 = 0;
  private z2 = 0;

  constructor(b0: number, b1: number, b2: number, a1: number, a2: number) {
    this.b0 = b0;
    this.b1 = b1;
    this.b2 = b2;
    this.a1 = a1;
    this.a2 = a2;
  }

  process(input: Float32Array): Float32Array {
    const out = new Float32Array(input.length);
    let z1 = this.z1;
    let z2 = this.z2;
    for (let i = 0; i < input.length; i += 1) {
      const x = input[i] as number;
      const y = this.b0 * x + z1;
      z1 = this.b1 * x - this.a1 * y + z2;
      z2 = this.b2 * x - this.a2 * y;
      out[i] = y;
    }
    this.z1 = z1;
    this.z2 = z2;
    return out;
  }
}

/** ITU-R BS.1770 K-weighting coefficients for 48 kHz. */
function kWeightChannel(input: Float32Array): Float32Array {
  const pre = new Biquad(1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585);
  const rlb = new Biquad(1.0, -2.0, 1.0, -1.99004745483398, 0.99007225036621);
  return rlb.process(pre.process(input));
}

export function measureLoudness(channels: Float32Array[], sampleRate: number): LoudnessMeasurement {
  let maxAbs = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i += 1) {
      const value = Math.abs(channel[i] as number);
      if (value > maxAbs) maxAbs = value;
    }
  }
  // Conservative true-peak estimate: sample peak plus 0.4 dB inter-sample margin.
  const truePeak = maxAbs > 0 ? 20 * Math.log10(maxAbs) + 0.4 : -Infinity;
  const weighted = channels.map((channel) => kWeightChannel(channel));
  const blockSamples = Math.round(sampleRate * 0.4);
  const hopSamples = Math.round(sampleRate * 0.1);
  const powers: number[] = [];
  const length = weighted[0]?.length ?? 0;
  for (let start = 0; start + blockSamples <= length; start += hopSamples) {
    let energy = 0;
    for (const channel of weighted) {
      let sum = 0;
      for (let i = start; i < start + blockSamples; i += 1) {
        const sample = channel[i] as number;
        sum += sample * sample;
      }
      energy += sum / blockSamples;
    }
    const loudness = -0.691 + 10 * Math.log10(Math.max(energy, 1e-12));
    powers.push(energy);
    void loudness;
  }
  if (powers.length === 0) {
    return { integrated: -70, truePeak };
  }
  const loudnessOf = (power: number) => -0.691 + 10 * Math.log10(Math.max(power, 1e-12));
  const absoluteGated = powers.filter((power) => loudnessOf(power) > -70);
  if (absoluteGated.length === 0) return { integrated: -70, truePeak };
  const avgAbsolute = absoluteGated.reduce((sum, value) => sum + value, 0) / absoluteGated.length;
  const relativeGate = loudnessOf(avgAbsolute) - 10;
  const gated = absoluteGated.filter((power) => loudnessOf(power) > relativeGate);
  const averagePower = (gated.length > 0 ? gated : absoluteGated).reduce((sum, value) => sum + value, 0) / (gated.length > 0 ? gated.length : absoluteGated.length);
  return { integrated: Number(loudnessOf(averagePower).toFixed(4)), truePeak: Number.isFinite(truePeak) ? Number(truePeak.toFixed(4)) : -120 };
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function normalizeLoudness(
  channels: Float32Array[],
  sampleRate: number,
  targetLufs = -15,
  ceilingDbfs = -1.5,
): LoudnessMeasurement {
  const ceiling = dbToLinear(ceilingDbfs);
  let measurement = measureLoudness(channels, sampleRate);
  for (let pass = 0; pass < 4; pass += 1) {
    if (measurement.integrated <= -69) break;
    const gainDb = targetLufs - measurement.integrated;
    const peakDb = measurement.truePeak;
    if (Math.abs(gainDb) <= 0.15 && peakDb <= -1.1) break;
    const gain = dbToLinear(gainDb);
    for (const channel of channels) {
      for (let i = 0; i < channel.length; i += 1) {
        let next = (channel[i] as number) * gain;
        if (next > ceiling) next = ceiling;
        else if (next < -ceiling) next = -ceiling;
        channel[i] = next;
      }
    }
    measurement = measureLoudness(channels, sampleRate);
  }
  return measurement;
}

function assetUrl(localPath: string, assetBaseUrl?: string | null): string {
  const normalized = localPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const encoded = normalized.split("/").map(encodeURIComponent).join("/");
  if (assetBaseUrl) return `${assetBaseUrl.replace(/\/+$/, "")}/${encoded}`;
  if (normalized.startsWith("assets/")) return `/${encoded}`;
  if (normalized.startsWith("out/") || normalized.startsWith("studio/")) return `/mobile-files/${encoded}`;
  return `/${encoded}`;
}

async function decodeAsset(decoder: BaseAudioContext, url: string, cache: Map<string, AudioBuffer>): Promise<AudioBuffer> {
  const cached = cache.get(url);
  if (cached) return cached;
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store" });
  } catch (error) {
    throw new ApiError("AUDIO_FETCH", `无法读取音频素材 ${url}: ${error instanceof Error ? error.message : String(error)}`, 500);
  }
  if (!response.ok) throw new ApiError("AUDIO_FETCH", `无法读取音频素材 ${url}: HTTP ${response.status}`, 404);
  const bytes = await response.arrayBuffer();
  try {
    const buffer = await decoder.decodeAudioData(bytes.slice(0));
    cache.set(url, buffer);
    return buffer;
  } catch (error) {
    throw new ApiError("AUDIO_DECODE", `无法解码音频素材 ${url}: ${error instanceof Error ? error.message : String(error)}`, 422);
  }
}

export async function prepareMobileAudio(
  timeline: Timeline,
  range: { from: number; to: number },
  options: { loudnorm: boolean; pcmPath: string; assetBaseUrl?: string | null },
): Promise<MobileAudioInfo> {
  const fps = timeline.fps;
  const from = range.from;
  const to = range.to;
  const events = timeline.audio.filter((event) => event.range.start < to && event.range.end > from);
  if (events.length === 0) {
    return {
      hasAudio: false,
      pcmPath: options.pcmPath,
      sampleRate: MOBILE_AUDIO_SAMPLE_RATE,
      channels: MOBILE_AUDIO_CHANNELS,
      frames: 0,
      loudness: null,
    };
  }
  const OfflineCtor =
    (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext ??
    (globalThis as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!OfflineCtor) {
    throw new ApiError("CAPABILITY_UNAVAILABLE", "当前 WebView 不支持 WebAudio OfflineAudioContext，无法离线混音", 501);
  }
  const sampleRate = MOBILE_AUDIO_SAMPLE_RATE;
  const frameCount = Math.max(1, Math.round(((to - from) / fps) * sampleRate));
  const context = new OfflineCtor(MOBILE_AUDIO_CHANNELS, frameCount, sampleRate);
  const decoder = new OfflineCtor(2, sampleRate, sampleRate);
  const cache = new Map<string, AudioBuffer>();
  const assetsById = new Map(timeline.assets.map((asset) => [asset.id, asset]));
  for (const event of events) {
    const asset = assetsById.get(event.assetId);
    if (!asset) continue;
    const buffer = await decodeAsset(decoder, assetUrl(asset.localPath, options.assetBaseUrl), cache);
    const clampedStart = Math.max(event.range.start, from);
    const clampedEnd = Math.min(event.range.end, to);
    if (clampedEnd <= clampedStart) continue;
    const eventStartOffsetFrames = clampedStart - event.range.start;
    const eventTotalFrames = event.range.end - event.range.start;
    const outputStartSec = (clampedStart - from) / fps;
    const sourceOffsetSec = (event.sourceInFrame + eventStartOffsetFrames) / fps;
    const playedFrames = clampedEnd - clampedStart;
    const wantedDurationSec = playedFrames / fps;
    if (sourceOffsetSec >= buffer.duration) continue;
    const playedDurationSec = Math.min(wantedDurationSec, buffer.duration - sourceOffsetSec);
    if (playedDurationSec <= 0) continue;
    const source = context.createBufferSource();
    source.buffer = buffer;
    const gain = context.createGain();
    const hasFade = event.fadeInFrames > 0 || event.fadeOutFrames > 0;
    if (hasFade && playedFrames > 0) {
      const points = new Float32Array(playedFrames + 1);
      for (let step = 0; step <= playedFrames; step += 1) {
        const localFrame = eventStartOffsetFrames + Math.min(step, playedFrames - 1);
        const fadeIn = event.fadeInFrames > 0 ? Math.min(1, localFrame / event.fadeInFrames) : 1;
        const fadeOut =
          event.fadeOutFrames > 0 ? Math.min(1, Math.max(0, (eventTotalFrames - 1 - localFrame) / event.fadeOutFrames)) : 1;
        points[step] = Math.max(0, Math.min(1, event.volume * fadeIn * fadeOut));
      }
      try {
        gain.gain.setValueCurveAtTime(points, outputStartSec, playedDurationSec);
      } catch {
        gain.gain.setValueAtTime(event.volume, outputStartSec);
      }
    } else {
      gain.gain.setValueAtTime(event.volume, outputStartSec);
    }
    source.connect(gain);
    gain.connect(context.destination);
    source.start(outputStartSec, sourceOffsetSec, playedDurationSec);
  }
  const rendered = await context.startRendering();
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < MOBILE_AUDIO_CHANNELS; channel += 1) {
    const source = rendered.numberOfChannels > channel ? rendered.getChannelData(channel) : rendered.getChannelData(0);
    channels.push(new Float32Array(source));
  }
  let measurement: LoudnessMeasurement;
  if (options.loudnorm) {
    measurement = normalizeLoudness(channels, sampleRate, -15, -1.5);
  } else {
    measurement = measureLoudness(channels, sampleRate);
  }
  const interleaved = new Int16Array(frameCount * MOBILE_AUDIO_CHANNELS);
  let cursor = 0;
  for (let i = 0; i < frameCount; i += 1) {
    for (let channel = 0; channel < MOBILE_AUDIO_CHANNELS; channel += 1) {
      const sample = channels[channel]?.[i] ?? 0;
      const clamped = Math.max(-1, Math.min(1, sample));
      interleaved[cursor++] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    }
  }
  const bytes = new Uint8Array(interleaved.buffer);
  const pcmPath = options.pcmPath;
  deleteFile(pcmPath);
  const chunkSize = 256 * 1024;
  let wroteAny = false;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize));
    if (!wroteAny && offset === 0) {
      if (!writeBytes(pcmPath, chunk)) throw new ApiError("IO_ERROR", `无法写入混音 PCM: ${pcmPath}`, 500);
      wroteAny = true;
    } else if (!appendBytes(pcmPath, chunk)) {
      throw new ApiError("IO_ERROR", `无法追加混音 PCM: ${pcmPath}`, 500);
    }
    // Yield so the WebView UI / JS bridge can process callbacks between chunks.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return {
    hasAudio: true,
    pcmPath,
    sampleRate,
    channels: MOBILE_AUDIO_CHANNELS,
    frames: frameCount,
    loudness: measurement,
  };
}
