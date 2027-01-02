/**
 * Built-in final-video verification report.
 *
 * Probes real MP4 output with ffprobe, decodes audio to PCM for onset-vs-event
 * sync analysis, measures EBU R128 loudness / true peak, and hashes the file.
 * Used by the Studio Render Center, the HTTP API and `npm run av-report`.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";
import { compileSpec } from "../../src/compiler/compile";
import { analyzeAvSync, evaluateLoudness, type AvSyncReport, type LoudnessEvaluation } from "../../src/compiler/avReport";
import { scaledOutputDimensions } from "../../src/compiler/renderLimits";
import { VideoSpecSchema, type VideoSpec } from "../../src/schema/spec";
import { measureLoudnessAsync, type LoudnessMeasurement } from "./loudness";
import { runProcessAsync, runProcessBufferAsync } from "./process";

export interface MediaProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  color_range?: string;
  color_space?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  nb_frames?: string;
  sample_rate?: string;
  channels?: number;
  duration?: string;
}

export interface MediaProbeResult {
  streams: MediaProbeStream[];
  format?: { duration?: string; size?: string; format_name?: string };
}

export interface VerificationCheck {
  id: string;
  ok: boolean;
  detail: string;
}

export interface VideoVerificationReport {
  generatedAt: string;
  file: string;
  bytes: number;
  sha256: string;
  ok: boolean;
  probe: MediaProbeResult | null;
  probeError?: string;
  timeline: {
    width: number;
    height: number;
    fps: number;
    durationInFrames: number;
    durationSec: number;
    audioEvents: number;
    syncEvents: number;
  };
  expectedOutput?: { width: number; height: number; scale: number };
  loudness: LoudnessMeasurement | null;
  loudnessCheck: LoudnessEvaluation | null;
  sync: AvSyncReport | null;
  checks: VerificationCheck[];
}

function parseRate(value: string | undefined): number | null {
  if (!value) return null;
  const [a, b] = value.split("/").map(Number);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  return (a as number) / (b as number);
}

export async function probeMediaFile(file: string): Promise<MediaProbeResult> {
  const result = await runProcessAsync(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file],
    { timeoutMs: 30_000 },
  );
  if (result.code !== 0) throw new Error(`ffprobe 失败: ${result.stderr.trim() || `exit ${result.code}`}`);
  return JSON.parse(result.stdout) as MediaProbeResult;
}

export async function analyzeVideoFile(
  file: string,
  rawSpec: unknown,
  options: {
    assetRoot?: string;
    range?: { from: number; to: number };
    scale?: number;
    expectedWidth?: number;
    expectedHeight?: number;
  } = {},
): Promise<VideoVerificationReport> {
  const abs = resolve(file);
  if (!existsSync(abs)) throw new Error(`文件不存在: ${abs}`);
  const parsed = VideoSpecSchema.safeParse(rawSpec);
  if (!parsed.success) {
    throw new Error(`spec 未通过 schema 校验: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`);
  }
  const spec = parsed.data as VideoSpec;
  const compiled = compileSpec(spec);
  if (!compiled.ok) {
    throw new Error(`spec 无法编译: ${compiled.diagnostics.map((item) => item.message).join("; ")}`);
  }
  const timeline = compiled.timeline;
  const rangeFrom = Math.max(0, Math.min(timeline.durationInFrames - 1, Math.floor(options.range?.from ?? 0)));
  const rangeTo = Math.max(rangeFrom + 1, Math.min(timeline.durationInFrames, Math.floor(options.range?.to ?? timeline.durationInFrames)));
  const expectedFrames = rangeTo - rangeFrom;
  const expectedDuration = expectedFrames / timeline.fps;
  const scale = options.scale ?? 1;
  const scaledExpected = scaledOutputDimensions(timeline.width, timeline.height, scale);
  const expectedWidth = options.expectedWidth ?? scaledExpected.width;
  const expectedHeight = options.expectedHeight ?? scaledExpected.height;
  const bytes = statSync(abs).size;
  const sha256 = createHash("sha256").update(readFileSync(abs)).digest("hex");
  const checks: VerificationCheck[] = [];
  let probe: MediaProbeResult | null = null;
  let probeError: string | undefined;
  try {
    probe = await probeMediaFile(abs);
  } catch (error) {
    probeError = error instanceof Error ? error.message : String(error);
  }
  const video = probe?.streams.find((stream) => stream.codec_type === "video");
  const audio = probe?.streams.find((stream) => stream.codec_type === "audio");
  const fps = parseRate(video?.r_frame_rate) ?? parseRate(video?.avg_frame_rate);
  const nbFrames = video?.nb_frames ? Number(video.nb_frames) : null;
  const durationSec = probe?.format?.duration ? Number(probe.format.duration) : null;

  checks.push({
    id: "probe",
    ok: Boolean(probe),
    detail: probe ? `${probe.streams.length} streams` : probeError ?? "ffprobe failed",
  });
  checks.push({
    id: "video_codec",
    ok: video?.codec_name === "h264" && video?.pix_fmt === "yuv420p",
    detail: `${video?.codec_name ?? "?"} / ${video?.pix_fmt ?? "?"}`,
  });
  checks.push({
    id: "resolution",
    ok: video?.width === expectedWidth && video?.height === expectedHeight,
    detail: `${video?.width ?? "?"}×${video?.height ?? "?"} expected ${expectedWidth}×${expectedHeight}`,
  });
  checks.push({
    id: "fps",
    ok: fps !== null && Math.abs(fps - timeline.fps) < 0.01,
    detail: `${fps?.toFixed(3) ?? "?"} expected ${timeline.fps}`,
  });
  checks.push({
    id: "frames",
    ok: nbFrames === expectedFrames,
    detail: `${nbFrames ?? "?"} frames expected ${expectedFrames}`,
  });
  checks.push({
    id: "duration",
    ok: durationSec !== null && Math.abs(durationSec - expectedDuration) <= 0.08,
    detail: `${durationSec?.toFixed(3) ?? "?"}s expected ${expectedDuration.toFixed(3)}s`,
  });
  const rangedAudio = timeline.audio.filter((event) => event.range.start < rangeTo && event.range.end > rangeFrom);
  const expectedAudio = rangedAudio.length > 0;
  checks.push({
    id: "audio_stream",
    ok: expectedAudio ? Boolean(audio) : true,
    detail: expectedAudio ? (audio ? `${audio.codec_name} ${audio.sample_rate} Hz` : "missing audio stream") : "silent timeline",
  });

  let loudness: LoudnessMeasurement | null = null;
  let loudnessCheck: LoudnessEvaluation | null = null;
  if (audio) {
    try {
      loudness = await measureLoudnessAsync(abs, { timeoutMs: 120_000 });
      loudnessCheck = evaluateLoudness(loudness, { targetLufs: -15, lufsTolerance: 2, maxTruePeak: -1 });
      checks.push({
        id: "loudness",
        ok: loudnessCheck.ok,
        detail: `${loudness.integrated.toFixed(1)} LUFS / ${loudness.truePeak.toFixed(1)} dBTP${loudnessCheck.issues.length ? ` — ${loudnessCheck.issues.join("; ")}` : ""}`,
      });
    } catch (error) {
      checks.push({ id: "loudness", ok: false, detail: error instanceof Error ? error.message : String(error) });
    }
  }

  const syncEvents = timeline.audio
    .filter((event) => (event.kind === "sfx" || event.kind === "voice") && event.range.start < rangeTo && event.range.end > rangeFrom)
    .map((event) => ({
      id: event.id,
      kind: event.kind,
      frame: event.range.start - rangeFrom,
      durationFrames: Math.max(1, Math.min(event.range.end, rangeTo) - Math.max(event.range.start, rangeFrom)),
      assetId: event.assetId,
    }));
  let sync: AvSyncReport | null = null;
  if (audio && syncEvents.length > 0) {
    try {
      const sampleRate = 8000;
      const pcm = await runProcessBufferAsync(
        "ffmpeg",
        ["-v", "error", "-i", abs, "-ac", "1", "-ar", String(sampleRate), "-f", "s16le", "pipe:1"],
        { timeoutMs: 120_000, maxBufferBytes: 256 * 1024 * 1024 },
      );
      if (pcm.code !== 0) throw new Error(pcm.stderr.toString("utf8").trim() || `ffmpeg exit ${pcm.code}`);
      const assetById = new Map(spec.assets.map((asset) => [asset.id, asset]));
      const eventsWithTemplates = [] as Array<{ id: string; kind: string; frame: number; templatePcm?: Uint8Array }>;
      for (const event of syncEvents) {
        const asset = assetById.get(event.assetId);
        let templatePcm: Uint8Array | undefined;
        if (asset) {
          const assetPath = resolve(options.assetRoot ?? process.cwd(), "public", asset.localPath);
          if (existsSync(assetPath)) {
            const template = await runProcessBufferAsync(
              "ffmpeg",
              ["-v", "error", "-i", assetPath, "-ac", "1", "-ar", String(sampleRate), "-f", "s16le", "pipe:1"],
              { timeoutMs: 30_000, maxBufferBytes: 64 * 1024 * 1024 },
            );
            if (template.code === 0 && template.stdout.length >= 32) {
              // The timeline clips each event to its durationFrames; correlate
              // only the same source window, not the asset's full tail.
              const maxBytes = Math.max(32, Math.floor((event.durationFrames / timeline.fps) * sampleRate) * 2);
              templatePcm = template.stdout.length > maxBytes ? template.stdout.subarray(0, maxBytes) : template.stdout;
            }
          }
        }
        eventsWithTemplates.push({ id: event.id, kind: event.kind, frame: event.frame, ...(templatePcm ? { templatePcm } : {}) });
      }
      sync = analyzeAvSync({
        pcm: pcm.stdout,
        sampleRate,
        fps: timeline.fps,
        events: eventsWithTemplates,
        toleranceFrames: 1.5,
        searchFrames: 6,
      });
      checks.push({
        id: "av_sync",
        ok: sync.ok,
        detail: sync.ok
          ? `${sync.events.length} events, max |offset| ${sync.maxAbsOffsetFrames ?? 0}f`
          : `${sync.anomalies.length}/${sync.events.length} anomalies: ${sync.anomalies.map((item) => `${item.id}@${item.offsetFrames ?? "none"}f`).join(", ")}`,
      });
    } catch (error) {
      checks.push({ id: "av_sync", ok: false, detail: error instanceof Error ? error.message : String(error) });
    }
  } else {
    checks.push({
      id: "av_sync",
      ok: true,
      detail: audio ? "no SFX/voice events to sync" : "no audio stream",
    });
  }

  if (probe?.format && "filename" in probe.format) {
    const relativeFile = relative(process.cwd(), abs);
    (probe.format as { filename?: string }).filename = relativeFile.startsWith("..") ? abs : relativeFile;
  }
  const displayFile = (() => {
    const rel = relative(process.cwd(), abs);
    return rel.startsWith("..") ? abs : rel;
  })();
  return {
    generatedAt: new Date().toISOString(),
    file: displayFile,
    bytes,
    sha256,
    ok: checks.every((check) => check.ok),
    probe,
    ...(probeError ? { probeError } : {}),
    timeline: {
      width: timeline.width,
      height: timeline.height,
      fps: timeline.fps,
      durationInFrames: timeline.durationInFrames,
      durationSec: timeline.durationInFrames / timeline.fps,
      audioEvents: timeline.audio.length,
      syncEvents: syncEvents.length,
    },
    expectedOutput: { width: expectedWidth, height: expectedHeight, scale },
    loudness,
    loudnessCheck,
    sync,
    checks,
  };
}
