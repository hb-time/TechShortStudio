/**
 * Offline Android render queue.
 *
 * The actual frame rasterisation/encoding happens in the Android host
 * (`MobileRenderer`): a dedicated render WebView (`render.html`) displays the
 * shared TechShort composition at the exact output size, PixelCopy captures
 * frames, and MediaCodec/MediaMuxer encode PNG, H.264 video and AAC audio.
 * This module owns job validation, immutable spec snapshots, progress/history
 * persistence, cancellation/retry, preview derivation, thumbnails and
 * verification reporting.
 */
import { compileSpec } from "../../../src/compiler/compile";
import { analyzeAvSync, evaluateLoudness } from "../../../src/compiler/avReport";
import type { Timeline } from "../../../src/compiler/timeline";
import { derivePreviewSpec } from "../../../src/compiler/preview";
import { formatDiagnostics } from "../../../src/schema/diagnostics";
import { VideoSpecSchema, type VideoSpec } from "../../../src/schema/spec";
import type { RenderJob, RenderRequest } from "../types";
import { measureLoudness, prepareMobileAudio, type MobileAudioInfo } from "./audio";
import { ApiError } from "./errors";
import {
  decodeNativeAudioToPcm,
  deleteFile,
  hasNativeBridge,
  listNativeFiles,
  nativeBridge,
  nativeFileExists,
  nativeFileSize,
  platformInfo,
  probeNativeMedia,
  readFallbackBytes,
  writeBytes,
} from "./native";
import { sha256Hex } from "./sha256";

const PREFIX = "techshort-mobile-v1:";
const memoryStore = new Map<string, string>();
const fallbackSpecs = new Map<string, string>();
const jobSpecs = new Map<string, unknown>();
const MAX_HISTORY = 40;

function storageGet(key: string): string | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage.getItem(PREFIX + key);
  } catch {
    // fall through
  }
  return memoryStore.get(PREFIX + key) ?? null;
}

function storageSet(key: string, value: string): void {
  memoryStore.set(PREFIX + key, value);
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(PREFIX + key, value);
  } catch {
    // keep in-memory copy on quota error
  }
}

function readJson<T>(key: string, fallback: T): T {
  const raw = storageGet(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    storageSet(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

let jobs: RenderJob[] = readJson<RenderJob[]>("jobs", []).filter((job) => job && typeof job.id === "string");
const pendingQueue: string[] = [];
let runningJobId: string | null = null;
const nativeWaiters = new Map<string, { resolve: (event: NativeRenderEvent) => void; reject: (error: Error) => void }>();
const cancelledJobs = new Set<string>();
const directJobs = new Set<string>();
let nativeMutex: Promise<void> = Promise.resolve();

interface NativeRenderEvent {
  type: "done" | "error" | "cancelled" | "progress";
  jobId?: string;
  kind?: string;
  file?: string;
  bytes?: number;
  width?: number;
  height?: number;
  fps?: number;
  nbFrames?: number;
  durationSec?: number;
  videoCodec?: string | null;
  audioCodec?: string | null;
  sampleRate?: number | null;
  audioChannels?: number | null;
  loudness?: { integrated: number; truePeak: number } | null;
  error?: string;
  progress?: number;
  stage?: string;
  elapsedMs?: number;
}

function isNativeEvent(payload: unknown): payload is NativeRenderEvent {
  return Boolean(payload && typeof payload === "object" && typeof (payload as { type?: unknown }).type === "string");
}

export function handleNativeRenderEvent(raw: string | NativeRenderEvent): void {
  let payload: NativeRenderEvent;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!isNativeEvent(parsed)) return;
      payload = parsed;
    } catch {
      return;
    }
  } else {
    payload = raw;
  }
  const jobId = payload.jobId ?? "";
  const waiter = nativeWaiters.get(jobId);
  if (!waiter) return;
  if (payload.type === "progress") {
    const job = jobs.find((item) => item.id === jobId);
    if (job && job.status === "running") {
      if (typeof payload.progress === "number") job.progress = Math.max(0, Math.min(1, payload.progress));
      if (typeof payload.stage === "string") job.stage = payload.stage;
      persistJobs();
    }
    return;
  }
  nativeWaiters.delete(jobId);
  if (payload.type === "done") {
    waiter.resolve(payload);
    return;
  }
  if (payload.type === "cancelled") {
    waiter.reject(new ApiError("RENDER_CANCELLED", "渲染已取消", 409));
    return;
  }
  waiter.reject(new Error(payload.error || "原生渲染失败"));
}

if (typeof window !== "undefined") {
  window.__techshortNativeRenderEvent = (payload: string) => handleNativeRenderEvent(payload);
}

function persistJobs(): void {
  jobs = jobs.slice(0, MAX_HISTORY);
  writeJson("jobs", jobs);
}

function nowIso(): string {
  return new Date().toISOString();
}

function randomId(prefix: string, length = 10): string {
  const value =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "")
      : `${Math.random()}`.replace(/\D/g, "");
  return `${prefix}_${value.slice(0, length)}`;
}

function newJobId(): string {
  return randomId("job", 8);
}

function hashString(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + code + index, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function specHash(spec: unknown): string {
  return hashString(JSON.stringify(spec));
}

function normalizeOutputPath(input: string, ext: ".mp4" | ".png"): string {
  const rel = input.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!rel.endsWith(ext)) throw new ApiError("OUTPUT_EXT", `输出文件名必须以 ${ext} 结尾: ${input}`, 400);
  if (rel.includes("..") || (!rel.startsWith("out/") && !rel.startsWith("studio/exports/"))) {
    throw new ApiError("PATH_FORBIDDEN", `输出路径必须在 out/ 或 studio/exports/ 下: ${input}`, 400);
  }
  return rel;
}

function storeSpecSnapshot(jobId: string, spec: unknown): void {
  jobSpecs.set(jobId, JSON.parse(JSON.stringify(spec)) as unknown);
  const json = JSON.stringify({ spec });
  fallbackSpecs.set(jobId, json);
  writeBytes(`studio/renders/specs/${jobId}.json`, new TextEncoder().encode(json));
}

async function loadSpecSnapshot(jobId: string): Promise<unknown> {
  if (jobSpecs.has(jobId)) return jobSpecs.get(jobId);
  const fallback = fallbackSpecs.get(jobId);
  if (fallback) return (JSON.parse(fallback) as { spec?: unknown }).spec;
  const path = `studio/renders/specs/${jobId}.json`;
  const native = nativeBridge();
  if (native) {
    try {
      const res = await fetch(`/mobile-files/${path}`, { cache: "no-store" });
      if (res.ok) {
        const parsed = (await res.json()) as { spec?: unknown };
        jobSpecs.set(jobId, parsed.spec);
        return parsed.spec;
      }
    } catch {
      // fall through
    }
  }
  const bytes = readFallbackBytes(path);
  if (bytes) {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { spec?: unknown };
      jobSpecs.set(jobId, parsed.spec);
      return parsed.spec;
    } catch {
      // fall through
    }
  }
  return undefined;
}

function jobView(job: RenderJob): RenderJob {
  return {
    ...job,
    request: { ...job.request },
    logs: [...job.logs],
    metadata: job.metadata ? { ...job.metadata } : undefined,
    outputExists: job.status === "done" ? nativeFileExists(job.request.outputPath) : false,
  };
}

function setJobStage(job: RenderJob, stage: string, progress: number, log?: string): void {
  job.stage = stage;
  job.progress = Math.max(0, Math.min(1, progress));
  if (log) job.logs.push(log);
  persistJobs();
}

async function withNativeMutex<T>(fn: () => Promise<T>): Promise<T> {
  const previous = nativeMutex;
  let release!: () => void;
  nativeMutex = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await fn();
  } finally {
    release();
  }
}

async function invokeNative(request: Record<string, unknown>, options: { direct?: boolean; timeoutMs?: number } = {}): Promise<NativeRenderEvent> {
  const jobId = String(request.jobId ?? "");
  const native = nativeBridge();
  if (!native) {
    throw new ApiError("CAPABILITY_UNAVAILABLE", "当前环境没有 Android 原生渲染桥（TechShortNative）", 501);
  }
  return withNativeMutex(
    () =>
      new Promise<NativeRenderEvent>((resolve, reject) => {
        let settled = false;
        const timeoutMs = options.timeoutMs ?? 15 * 60 * 1000;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          nativeWaiters.delete(jobId);
          try {
            native.cancelRender(jobId);
          } catch {
            // ignore
          }
          reject(new Error("原生渲染超时"));
        }, timeoutMs);
        nativeWaiters.set(jobId, {
          resolve: (event) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(event);
          },
          reject: (error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(error);
          },
        });
        if (options.direct) directJobs.add(jobId);
        try {
          native.startRender(JSON.stringify(request));
        } catch (error) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          nativeWaiters.delete(jobId);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      }),
  );
}

export function createMobileRenderQueue() {
  function pump(): void {
    if (runningJobId) return;
    const nextId = pendingQueue.shift();
    if (!nextId) return;
    const job = jobs.find((item) => item.id === nextId);
    if (!job || job.status !== "queued") {
      pump();
      return;
    }
    runningJobId = nextId;
    const spec = jobSpecs.get(nextId);
    void runJob(job, spec)
      .catch(() => undefined)
      .finally(() => {
        runningJobId = null;
        pump();
      });
  }

  async function runJob(job: RenderJob, rawSpec: unknown): Promise<void> {
    const outputPath = job.request.outputPath;
    try {
      job.status = "running";
      job.startedAt = nowIso();
      setJobStage(job, "compiling", 0.03, "校验 spec 并编译 Timeline");
      const parsed = VideoSpecSchema.safeParse(rawSpec);
      if (!parsed.success) throw new ApiError("SCHEMA_INVALID", "输入 spec 未通过 schema 校验", 422);
      const spec = parsed.data;
      const compiled = compileSpec(spec);
      if (!compiled.ok) throw new Error(`编译失败：\n${formatDiagnostics(compiled.diagnostics)}`);
      const timeline = compiled.timeline;
      const missing = missingAssetPaths(spec);
      if (missing.length > 0) throw new ApiError("MISSING_ASSETS", missing.map((item) => `${item.assetId}: public/${item.localPath}`).join("\n"), 422);
      job.logs.push(`编译通过：${timeline.durationInFrames} 帧 / ${timeline.stats.durationSec.toFixed(2)}s · ${timeline.audio.length} 音频事件`);

      if (job.request.mode === "still") {
        const frame = job.request.frame ?? 0;
        const scale = job.request.scale ?? 1;
        const width = Math.max(1, Math.round(timeline.width * scale));
        const height = Math.max(1, Math.round(timeline.height * scale));
        setJobStage(job, "rendering", 0.35, `原生 WebView 渲染单帧 ${frame} · ${width}×${height}`);
        const event = await invokeNative({
          jobId: job.id,
          kind: "still",
          spec,
          frame,
          width,
          height,
          timelineWidth: timeline.width,
          timelineHeight: timeline.height,
          outputPath,
        });
        job.metadata = {
          file: event.file ?? outputPath,
          bytes: event.bytes ?? nativeFileSize(outputPath),
          width: event.width ?? width,
          height: event.height ?? height,
          fps: null,
          durationSec: null,
          nbFrames: null,
          videoCodec: null,
          audioCodec: null,
          sampleRate: null,
          loudness: null,
          kind: "still",
        };
        setJobStage(job, "probing", 0.92, `实际输出 ${job.metadata.width}x${job.metadata.height} · ${job.metadata.bytes} bytes`);
        job.status = "done";
        job.finishedAt = nowIso();
        setJobStage(job, "done", 1, `完成（原生 Android 渲染，${event.elapsedMs ?? 0}ms）`);
        return;
      }

      await runVideoJob(job, spec, timeline);
    } catch (error) {
      const cancelled = cancelledJobs.delete(job.id) || (error instanceof ApiError && error.code === "RENDER_CANCELLED");
      if (outputPath) deleteFile(outputPath);
      if (cancelled) {
        job.status = "cancelled";
        job.stage = "cancelled";
        job.logs.push("已取消");
        job.progress = 0;
      } else {
        job.status = "failed";
        job.stage = "failed";
        job.error = error instanceof Error ? error.message : String(error);
        job.logs.push(`失败：${job.error}`);
      }
      job.finishedAt = nowIso();
      persistJobs();
    }
  }

  async function runVideoJob(job: RenderJob, spec: VideoSpec, timeline: Timeline): Promise<void> {
    const from = job.request.from ?? 0;
    const to = job.request.to ?? timeline.durationInFrames;
    const scale = job.request.scale ?? 1;
    const rawWidth = Math.max(2, Math.round(timeline.width * scale));
    const rawHeight = Math.max(2, Math.round(timeline.height * scale));
    const width = rawWidth % 2 === 0 ? rawWidth : rawWidth - 1;
    const height = rawHeight % 2 === 0 ? rawHeight : rawHeight - 1;
    if (width !== rawWidth || height !== rawHeight) {
      job.logs.push(`H.264 要求偶数尺寸：${rawWidth}×${rawHeight} → ${width}×${height}`);
    }
    const pcmPath = `studio/renders/audio/${job.id}.pcm`;
    let audioInfo: MobileAudioInfo = {
      hasAudio: false,
      pcmPath,
      sampleRate: 48000,
      channels: 2,
      frames: 0,
      loudness: null,
    };
    try {
      if (timeline.audio.some((event) => event.range.start < to && event.range.end > from)) {
        setJobStage(job, "rendering", 0.06, "WebAudio 离线混音 + BS.1770 响度归一化");
        audioInfo = await prepareMobileAudio(timeline, { from, to }, { loudnorm: job.request.loudnorm !== false, pcmPath });
        if (audioInfo.hasAudio && audioInfo.loudness) {
          job.logs.push(
            `原生音频混音：${audioInfo.frames} samples @ ${audioInfo.sampleRate}Hz · ${audioInfo.loudness.integrated.toFixed(1)} LUFS / ${audioInfo.loudness.truePeak.toFixed(1)} dBTP`,
          );
        }
        setJobStage(job, "rendering", 0.1, "Android WebView + MediaCodec H.264/AAC 渲染");
      } else {
        setJobStage(job, "rendering", 0.1, "Android WebView + MediaCodec H.264 渲染（无音频轨）");
      }
      job.logs.push(`输出尺寸 ${width}×${height} @ ${timeline.fps}fps · ${to - from} 帧 · CRF ${job.request.crf ?? 19}`);
      const event = await invokeNative(
        {
          jobId: job.id,
          kind: "video",
          spec,
          from,
          to,
          width,
          height,
          fps: timeline.fps,
          crf: job.request.crf ?? 19,
          outputPath: job.request.outputPath,
          timelineWidth: timeline.width,
          timelineHeight: timeline.height,
          audio: audioInfo.hasAudio
            ? {
                pcmPath: audioInfo.pcmPath,
                sampleRate: audioInfo.sampleRate,
                channels: audioInfo.channels,
              }
            : null,
        },
        { timeoutMs: 30 * 60 * 1000 },
      );
      const bytes = event.bytes ?? nativeFileSize(job.request.outputPath);
      const hasAudioTrack = Boolean(event.audioCodec);
      job.metadata = {
        file: event.file ?? job.request.outputPath,
        bytes,
        width: event.width ?? width,
        height: event.height ?? height,
        fps: event.fps ?? timeline.fps,
        durationSec: event.durationSec ?? (to - from) / timeline.fps,
        nbFrames: event.nbFrames ?? to - from,
        videoCodec: event.videoCodec ?? "h264",
        audioCodec: hasAudioTrack ? event.audioCodec ?? "aac" : null,
        sampleRate: hasAudioTrack ? event.sampleRate ?? 48000 : null,
        loudness: job.request.loudnorm !== false && audioInfo.hasAudio ? audioInfo.loudness : null,
        kind: "video",
      };
      setJobStage(
        job,
        "probing",
        0.94,
        `实际输出 ${job.metadata.width}x${job.metadata.height}@${job.metadata.fps} · ${job.metadata.nbFrames} 帧 · ${job.metadata.videoCodec}${job.metadata.audioCodec ? ` + ${job.metadata.audioCodec}` : " (静音)"} · ${bytes} bytes`,
      );
      job.status = "done";
      job.finishedAt = nowIso();
      setJobStage(job, "done", 1, `完成（原生 Android 渲染，${event.elapsedMs ?? 0}ms）`);
    } finally {
      deleteFile(pcmPath);
    }
  }

  function missingAssetPaths(spec: VideoSpec): Array<{ assetId: string; localPath: string }> {
    return spec.assets
      .filter((asset) => !assetExists(asset.localPath))
      .map((asset) => ({ assetId: asset.id, localPath: asset.localPath }));
  }

  function assetExists(localPath: string): boolean {
    if (assetPathProvider().has(localPath)) return true;
    if (nativeFileExists(`public/${localPath}`)) return true;
    return false;
  }

  function validateCommon(specInput: unknown, request: RenderRequest): { spec: VideoSpec; timeline: Timeline; outputPath: string } {
    const parsed = VideoSpecSchema.safeParse(specInput);
    if (!parsed.success) {
      throw new ApiError(
        "SCHEMA_INVALID",
        parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n"),
        422,
      );
    }
    const spec = parsed.data;
    const compiled = compileSpec(spec);
    if (!compiled.ok) throw new ApiError("COMPILE_FAILED", formatDiagnostics(compiled.diagnostics), 422);
    const timeline = compiled.timeline;
    const mode = request.mode === "still" ? "still" : "video";
    const outputPath = normalizeOutputPath(request.outputPath, mode === "still" ? ".png" : ".mp4");
    const from = request.from ?? 0;
    const to = request.to ?? timeline.durationInFrames;
    if (mode === "still") {
      const frame = request.frame ?? 0;
      if (!Number.isInteger(frame) || frame < 0 || frame >= timeline.durationInFrames) {
        throw new ApiError("FRAME_RANGE", `frame ${frame} 超出 0..${timeline.durationInFrames - 1}`, 400);
      }
    } else if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > timeline.durationInFrames || from >= to) {
      throw new ApiError("RANGE", `渲染区间 [${from}, ${to}) 非法，有效范围 0..${timeline.durationInFrames}`, 400);
    }
    const crf = request.crf ?? 19;
    if (!Number.isFinite(crf) || crf < 0 || crf > 51) throw new ApiError("CRF", "crf 必须在 0–51", 400);
    const scale = request.scale ?? 1;
    if (!Number.isFinite(scale) || scale <= 0 || scale > 2) throw new ApiError("SCALE", "scale 必须在 (0, 2]", 400);
    if (!hasNativeBridge()) {
      throw new ApiError("CAPABILITY_UNAVAILABLE", "当前环境没有 Android 原生渲染桥（TechShortNative）", 501);
    }
    const missing = missingAssetPaths(spec);
    if (missing.length > 0) {
      throw new ApiError("MISSING_ASSETS", missing.map((item) => `${item.assetId}: public/${item.localPath}`).join("\n"), 422);
    }
    return { spec, timeline, outputPath };
  }

  function submit(rawSpec: unknown, request: RenderRequest): RenderJob {
    const { spec, timeline, outputPath } = validateCommon(rawSpec, request);
    const mode = request.mode === "still" ? "still" : "video";
    const from = request.from ?? 0;
    const to = request.to ?? timeline.durationInFrames;
    const job: RenderJob = {
      id: newJobId(),
      status: "queued",
      stage: "queued",
      progress: 0,
      request: {
        mode,
        outputPath,
        from,
        to,
        frame: request.frame ?? 0,
        crf: request.crf ?? 19,
        concurrency: request.concurrency ?? 2,
        scale: request.scale ?? 1,
        loudnorm: request.loudnorm !== false,
      },
      specId: spec.id,
      specHash: specHash(spec),
      createdAt: nowIso(),
      logs: [
        `已提交：${mode === "still" ? `still 帧 ${request.frame ?? 0}` : `${from}–${to} 帧`} → ${outputPath}`,
        "Android 原生渲染：WebView Thumbnail + PixelCopy + MediaCodec/MediaMuxer",
      ],
    };
    jobs.unshift(job);
    persistJobs();
    storeSpecSnapshot(job.id, spec);
    pendingQueue.push(job.id);
    pump();
    return jobView(job);
  }

  function submitPreview(
    rawSpec: unknown,
    options: { durationFrames?: number; width?: number; height?: number; mute?: boolean; hideCaptions?: boolean },
    outputPath?: string,
  ): { preview: { spec: VideoSpec; notes: string[]; durationFrames: number; projectPath: string; outputPath: string }; job: RenderJob } {
    const parsed = VideoSpecSchema.safeParse(rawSpec);
    if (!parsed.success) throw new ApiError("SCHEMA_INVALID", "spec 未通过 schema 校验", 422);
    const derived = derivePreviewSpec(parsed.data, {
      durationFrames: options.durationFrames,
      width: options.width,
      height: options.height,
      mute: options.mute,
      hideCaptions: options.hideCaptions,
    });
    if (!derived.ok) throw new ApiError(derived.code, derived.error, 422);
    const stamp = nowIso().replace(/[:.]/g, "-");
    const projectPath = `studio/exports/previews/${derived.spec.id}-${stamp}.json`;
    saveLocalProject(projectPath, derived.spec);
    const resolvedOutput = outputPath && outputPath.trim().length > 0 ? outputPath.trim() : `out/previews/${derived.spec.id}-${stamp}.mp4`;
    const job = submit(derived.spec, {
      mode: "video",
      outputPath: resolvedOutput,
      from: 0,
      to: derived.durationFrames,
      crf: 20,
      concurrency: 1,
      scale: 1,
      loudnorm: options.mute ? false : true,
    });
    return {
      preview: {
        spec: derived.spec,
        notes: derived.notes,
        durationFrames: derived.durationFrames,
        projectPath,
        outputPath: resolvedOutput,
      },
      job,
    };
  }

  // Hook assigned by api.ts to reuse its saveProjectLocal without a circular import.
  let saveLocalProject: (path: string, spec: unknown) => void = () => undefined;
  function setProjectSaver(saver: (path: string, spec: unknown) => void): void {
    saveLocalProject = saver;
  }

  async function thumbnails(rawSpec: unknown, frames: number[]): Promise<{ thumbs: { frame: number; path: string; url: string }[] }> {
    const parsed = VideoSpecSchema.safeParse(rawSpec);
    if (!parsed.success) throw new ApiError("SCHEMA_INVALID", "spec 未通过 schema 校验", 422);
    const spec = parsed.data;
    const compiled = compileSpec(spec);
    if (!compiled.ok) throw new ApiError("COMPILE_FAILED", formatDiagnostics(compiled.diagnostics), 422);
    const timeline = compiled.timeline;
    if (frames.length === 0 || frames.length > 12 || frames.some((f) => !Number.isInteger(f) || f < 0 || f >= timeline.durationInFrames)) {
      throw new ApiError("FRAMES", "frames 需要 1–12 个有效整数帧", 400);
    }
    if (!hasNativeBridge()) throw new ApiError("CAPABILITY_UNAVAILABLE", "当前环境没有 Android 原生渲染桥（TechShortNative）", 501);
    const hash = specHash(spec);
    const thumbs: { frame: number; path: string; url: string }[] = [];
    for (const frame of frames) {
      const rel = `studio/cache/thumbs/${spec.id}-${hash}-${frame}.png`;
      if (!nativeFileExists(rel) || nativeFileSize(rel) === 0) {
        const jobId = randomId("thumb", 10);
        await invokeNative(
          {
            jobId,
            kind: "still",
            spec,
            frame,
            width: timeline.width,
            height: timeline.height,
            timelineWidth: timeline.width,
            timelineHeight: timeline.height,
            outputPath: rel,
          },
          { direct: true },
        );
      }
      thumbs.push({ frame, path: rel, url: `/mobile-files/${rel}` });
    }
    return { thumbs };
  }

  function cancel(id: string): RenderJob {
    const job = jobs.find((item) => item.id === id);
    if (!job) throw new ApiError("JOB_NOT_FOUND", `任务不存在: ${id}`, 404);
    if (job.status === "done" || job.status === "failed" || job.status === "cancelled") return jobView(job);
    if (job.status === "queued") {
      const index = pendingQueue.indexOf(id);
      if (index >= 0) pendingQueue.splice(index, 1);
      job.status = "cancelled";
      job.stage = "cancelled";
      job.finishedAt = nowIso();
      job.logs.push("已取消（未开始渲染）");
      persistJobs();
      return jobView(job);
    }
    cancelledJobs.add(id);
    try {
      nativeBridge()?.cancelRender(id);
    } catch {
      // ignore
    }
    job.logs.push("已请求取消");
    persistJobs();
    return jobView(job);
  }

  async function retry(id: string): Promise<RenderJob> {
    const old = jobs.find((item) => item.id === id);
    if (!old) throw new ApiError("JOB_NOT_FOUND", `任务不存在: ${id}`, 404);
    const spec = await loadSpecSnapshot(id);
    if (spec === undefined) throw new ApiError("JOB_SPEC_GONE", "该任务的历史输入已不存在，无法重试；请重新提交渲染", 410);
    return submit(spec, { ...old.request, outputPath: old.request.outputPath });
  }

  function list(): RenderJob[] {
    return jobs
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(jobView);
  }

  function get(id: string): RenderJob | undefined {
    const job = jobs.find((item) => item.id === id);
    return job ? jobView(job) : undefined;
  }

  function reclaimCache(pruneHistory: boolean): { removedJobs: number; gc: { removedVersions: string[]; removedBytes: number; keptBytes: number; overCapBytes: number }; jobs: RenderJob[] } {
    let removedJobs = 0;
    let removedBytes = 0;
    if (pruneHistory) {
      const keep: RenderJob[] = [];
      for (const job of jobs) {
        if (job.id === runningJobId || job.status === "queued" || job.status === "running") {
          keep.push(job);
          continue;
        }
        removedJobs += 1;
        deleteFile(`studio/renders/specs/${job.id}.json`);
        fallbackSpecs.delete(job.id);
        jobSpecs.delete(job.id);
      }
      jobs = keep;
    }
    for (const path of listNativeFiles("studio/cache/thumbs")) {
      const size = nativeFileSize(path);
      if (deleteFile(path)) removedBytes += size;
    }
    persistJobs();
    return {
      removedJobs,
      gc: { removedVersions: [], removedBytes, keptBytes: 0, overCapBytes: 0 },
      jobs: list(),
    };
  }

  async function renderPreflight(specInput?: unknown) {
    const info = platformInfo();
    const checks: Array<{ id: string; ok: boolean; state: string; detail: string; source: string }> = [];
    const nativeOk = hasNativeBridge() && Boolean(info?.renderEngine);
    checks.push({
      id: "render-runtime",
      ok: nativeOk,
      state: nativeOk ? "ok" : "failed",
      detail: nativeOk
        ? `Android WebView + PixelCopy + MediaCodec 离线渲染器（${info?.renderEngine}）`
        : "当前环境没有 Android 原生渲染桥",
      source: "TechShortNative",
    });
    const audioOk =
      typeof OfflineAudioContext !== "undefined" ||
      typeof (globalThis as { webkitOfflineAudioContext?: unknown }).webkitOfflineAudioContext !== "undefined";
    checks.push({
      id: "audio",
      ok: audioOk,
      state: audioOk ? "ok" : "failed",
      detail: audioOk ? "WebAudio OfflineAudioContext 音频混音与响度归一化可用" : "WebAudio OfflineAudioContext 不可用",
      source: "WebView WebAudio",
    });
    const freeBytes = Number(info?.freeStorageBytes ?? 0);
    const diskOk = freeBytes >= 64 * 1024 * 1024;
    checks.push({
      id: "disk",
      ok: diskOk,
      state: diskOk ? "ok" : "failed",
      detail: diskOk ? `应用私有存储可用 ${(freeBytes / 1024 / 1024).toFixed(0)} MB` : "应用私有存储空间不足（建议至少 64 MB）",
      source: "mobile-fs",
    });
    let assetOk = true;
    let assetDetail = "未指定当前 spec";
    if (specInput !== undefined) {
      const parsed = VideoSpecSchema.safeParse(specInput);
      if (!parsed.success) {
        assetOk = false;
        assetDetail = `当前 spec 未通过 schema 校验：${parsed.error.issues[0]?.message ?? "unknown"}`;
      } else {
        const missing = missingAssetPaths(parsed.data);
        assetOk = missing.length === 0;
        assetDetail =
          missing.length === 0
            ? `当前 spec 引用的 ${parsed.data.assets.length} 个素材均存在`
            : `缺少 ${missing.length} 个素材：${missing.slice(0, 3).map((item) => `${item.assetId} → public/${item.localPath}`).join("；")}`;
      }
    }
    checks.push({
      id: "assets",
      ok: assetOk,
      state: assetOk ? "ok" : "missing",
      detail: assetDetail,
      source: "spec.assets",
    });
    const status = checks.every((check) => check.ok) ? ("READY" as const) : ("BLOCKED" as const);
    return {
      preflight: {
        ok: status === "READY",
        status,
        node: "Android WebView (离线移动版)",
        browserExecutable: null,
        checks,
        checkedAt: nowIso(),
      },
    };
  }

  async function verifyFile(
    outputPath: string,
    rawSpec: unknown,
    options: { range?: { from: number; to: number }; jobId?: string } = {},
  ): Promise<Record<string, unknown>> {
    const parsed = VideoSpecSchema.safeParse(rawSpec);
    if (!parsed.success) throw new ApiError("SCHEMA_INVALID", `spec 未通过 schema 校验: ${parsed.error.issues.map((i) => i.message).join("; ")}`, 422);
    const compiled = compileSpec(parsed.data);
    if (!compiled.ok) throw new ApiError("COMPILE_FAILED", `spec 无法编译: ${formatDiagnostics(compiled.diagnostics)}`, 422);
    const spec = parsed.data;
    const timeline = compiled.timeline;
    const rangeFrom = Math.max(0, Math.min(timeline.durationInFrames - 1, Math.floor(options.range?.from ?? 0)));
    const rangeTo = Math.max(rangeFrom + 1, Math.min(timeline.durationInFrames, Math.floor(options.range?.to ?? timeline.durationInFrames)));
    const expectedFrames = rangeTo - rangeFrom;
    const expectedDuration = expectedFrames / timeline.fps;
    let fileBytes: Uint8Array;
    try {
      const res = await fetch(`/mobile-files/${outputPath.split("/").map(encodeURIComponent).join("/")}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fileBytes = new Uint8Array(await res.arrayBuffer());
    } catch (error) {
      throw new ApiError("FILE_NOT_FOUND", `无法读取输出视频 ${outputPath}: ${error instanceof Error ? error.message : String(error)}`, 404);
    }
    const bytes = fileBytes.length;
    const sha256 = sha256Hex(fileBytes);
    const checks: Array<{ id: string; ok: boolean; detail: string }> = [];
    const probe = probeNativeMedia(outputPath);
    const probeError = probe?.error ? String(probe.error) : undefined;
    checks.push({
      id: "probe",
      ok: Boolean(probe && !probeError),
      detail: probe && !probeError ? `${probe.hasVideo ? "video" : "no-video"}${probe.hasAudio ? " + audio" : ""}` : probeError ?? "MediaExtractor probe failed",
    });
    const video = probe?.video ?? null;
    const audio = probe?.audio ?? null;
    const fps = typeof video?.fps === "number" ? video.fps : null;
    const nbFrames = typeof video?.nbFrames === "number" ? video.nbFrames : null;
    const durationSec = typeof probe?.durationSec === "number" ? probe.durationSec : null;
    checks.push({
      id: "video_codec",
      ok: video?.codec === "h264" && video?.pixFmt === "yuv420p",
      detail: `${video?.codec ?? "?"} / ${video?.pixFmt ?? "?"}`,
    });
    checks.push({
      id: "resolution",
      ok: video?.width === timeline.width && video?.height === timeline.height,
      detail: `${video?.width ?? "?"}×${video?.height ?? "?"} expected ${timeline.width}×${timeline.height}`,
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
      detail: expectedAudio ? (audio ? `${audio.codec} ${audio.sampleRate} Hz` : "missing audio stream") : "silent timeline",
    });

    let loudness: { integrated: number; truePeak: number } | null = null;
    let loudnessCheck: ReturnType<typeof evaluateLoudness> | null = null;
    let sync: ReturnType<typeof analyzeAvSync> | null = null;
    let decodedChannels: Float32Array[] | null = null;
    if (audio) {
      const pcmPath = `studio/renders/verify/${options.jobId ?? randomId("job", 8)}.pcm`;
      try {
        const decodeResult = decodeNativeAudioToPcm(outputPath, pcmPath, 48000, 2);
        if (!decodeResult || decodeResult.error) throw new Error(decodeResult?.error ?? "native audio decode unavailable");
        const decodedRate = decodeResult.sampleRate ?? 48000;
        const channelCount = decodeResult.channels ?? 2;
        const pcmRes = await fetch(`/mobile-files/${pcmPath.split("/").map(encodeURIComponent).join("/")}`, { cache: "no-store" });
        if (!pcmRes.ok) throw new Error(`PCM fetch HTTP ${pcmRes.status}`);
        const pcmBytes = new Uint8Array(await pcmRes.arrayBuffer());
        deleteFile(pcmPath);
        const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength);
        const totalSamples = Math.floor(pcmBytes.byteLength / 2);
        const frames = Math.floor(totalSamples / Math.max(1, channelCount));
        const left = new Float32Array(frames);
        const right = new Float32Array(frames);
        for (let i = 0; i < frames; i += 1) {
          let l = 0;
          let r = 0;
          for (let ch = 0; ch < channelCount; ch += 1) {
            const sample = view.getInt16((i * channelCount + ch) * 2, true) / 32768;
            if (ch === 0) l = sample;
            else if (ch === 1) r = sample;
            else {
              l += sample / channelCount;
              r += sample / channelCount;
            }
          }
          left[i] = channelCount === 1 ? l : l;
          right[i] = channelCount === 1 ? l : r;
        }
        decodedChannels = resampleChannels([left, right], decodedRate, 48000);
        loudness = measureLoudness(decodedChannels, 48000);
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
    if (audio && syncEvents.length > 0) {
      try {
        if (!decodedChannels) throw new Error("decoded audio unavailable");
        const outputMono8k = downmixMono8k(decodedChannels, syncEvents.length > 0 ? decodedChannels[0]?.length ?? 0 : 0, 48000);
        const assetById = new Map(spec.assets.map((asset) => [asset.id, asset]));
        const eventsWithTemplates: Array<{ id: string; kind: string; frame: number; templatePcm?: Int16Array }> = [];
        for (const event of syncEvents) {
          const asset = assetById.get(event.assetId);
          let templatePcm: Int16Array | undefined;
          if (asset) {
            try {
              const templateChannels = await decodeAssetForTemplate(asset.localPath);
              if (templateChannels && templateChannels[0] && templateChannels[0].length > 0) {
                const mono8k = downmixMono8k(templateChannels, templateChannels[0].length, templateChannels.sampleRate);
                const maxSamples = Math.max(16, Math.floor((event.durationFrames / timeline.fps) * 8000));
                templatePcm = mono8k.length > maxSamples ? mono8k.subarray(0, maxSamples) : mono8k;
              }
            } catch {
              templatePcm = undefined;
            }
          }
          eventsWithTemplates.push({ id: event.id, kind: event.kind, frame: event.frame, ...(templatePcm ? { templatePcm } : {}) });
        }
        sync = analyzeAvSync({ pcm: outputMono8k, sampleRate: 8000, fps: timeline.fps, events: eventsWithTemplates, toleranceFrames: 1.5, searchFrames: 6 });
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
      checks.push({ id: "av_sync", ok: true, detail: audio ? "no SFX/voice events to sync" : "no audio stream" });
    }

    return {
      generatedAt: nowIso(),
      file: outputPath,
      bytes,
      sha256,
      ok: checks.every((check) => check.ok),
      probe,
      loudness,
      loudnessCheck,
      sync,
      timeline: {
        width: timeline.width,
        height: timeline.height,
        fps: timeline.fps,
        durationInFrames: timeline.durationInFrames,
        durationSec: timeline.durationInFrames / timeline.fps,
        audioEvents: timeline.audio.length,
        syncEvents: syncEvents.length,
      },
      checks,
    };
  }

  async function verifyJob(id: string): Promise<Record<string, unknown>> {
    const job = jobs.find((item) => item.id === id);
    if (!job) throw new ApiError("JOB_NOT_FOUND", `任务不存在: ${id}`, 404);
    if (job.status !== "done" || job.request.mode !== "video") {
      throw new ApiError("JOB_NOT_DONE", "只有已完成的视频任务可以生成验证报告", 409);
    }
    const spec = await loadSpecSnapshot(id);
    if (spec === undefined) throw new ApiError("JOB_SPEC_GONE", "该任务的历史输入已不存在", 410);
    const from = job.request.from ?? 0;
    const to = job.request.to;
    return verifyFile(job.request.outputPath, spec, { range: { from, to: to ?? Number.MAX_SAFE_INTEGER }, jobId: id });
  }

  function resetForTests(): void {
    jobs = [];
    jobSpecs.clear();
    fallbackSpecs.clear();
    pendingQueue.length = 0;
    runningJobId = null;
    nativeWaiters.clear();
    cancelledJobs.clear();
    directJobs.clear();
    nativeMutex = Promise.resolve();
    memoryStore.clear();
  }

  return {
    submit,
    submitPreview,
    thumbnails,
    cancel,
    retry,
    list,
    get,
    reclaimCache,
    renderPreflight,
    verifyJob,
    verifyFile,
    resetForTests,
    setProjectSaver,
  };
}

let assetPathProvider: () => Set<string> = () => new Set();
export function setRenderAssetPathProvider(provider: () => Set<string>): void {
  assetPathProvider = provider;
}

function resampleChannels(channels: Float32Array[], fromRate: number, toRate: number): Float32Array[] {
  if (fromRate === toRate) return channels.map((channel) => channel);
  const ratio = toRate / fromRate;
  return channels.map((input) => {
    const length = Math.max(1, Math.round(input.length * ratio));
    const output = new Float32Array(length);
    for (let i = 0; i < length; i += 1) {
      const position = i / ratio;
      const index = Math.floor(position);
      const fraction = position - index;
      const a = input[Math.min(input.length - 1, index)] ?? 0;
      const b = input[Math.min(input.length - 1, index + 1)] ?? a;
      output[i] = a + (b - a) * fraction;
    }
    return output;
  });
}

function downmixMono8k(channels: Float32Array[], length: number, sampleRate: number): Int16Array {
  const sourceRate = sampleRate > 0 ? sampleRate : 48000;
  const mono = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (const channel of channels) sum += channel[i] ?? 0;
    mono[i] = sum / Math.max(1, channels.length);
  }
  const targetLength = Math.max(1, Math.round((length / sourceRate) * 8000));
  const output = new Int16Array(targetLength);
  for (let i = 0; i < targetLength; i += 1) {
    const start = Math.floor((i / 8000) * sourceRate);
    const end = Math.min(length, Math.max(start + 1, Math.floor(((i + 1) / 8000) * sourceRate)));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j += 1) {
      sum += mono[j] ?? 0;
      count += 1;
    }
    const sample = count > 0 ? sum / count : 0;
    output[i] = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
  }
  return output;
}

async function decodeAssetForTemplate(localPath: string): Promise<(Float32Array[] & { sampleRate: number }) | null> {
  const OfflineCtor =
    (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext ??
    (globalThis as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!OfflineCtor) return null;
  const normalized = localPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const url = normalized.startsWith("assets/")
    ? `/${normalized.split("/").map(encodeURIComponent).join("/")}`
    : `/mobile-files/${normalized.split("/").map(encodeURIComponent).join("/")}`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return null;
  const bytes = await res.arrayBuffer();
  const decoder = new OfflineCtor(2, 48000, 48000);
  const buffer = await decoder.decodeAudioData(bytes.slice(0));
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) channels.push(new Float32Array(buffer.getChannelData(ch)));
  const result = channels as Float32Array[] & { sampleRate: number };
  result.sampleRate = buffer.sampleRate;
  return result;
}

export type MobileRenderQueue = ReturnType<typeof createMobileRenderQueue>;
