import { randomUUID, createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition, makeCancelSignal } from "@remotion/renderer";
import { compileSpec } from "../../src/compiler/compile";
import { MAX_OUTPUT_DIMENSION, exceedsOutputLimit, scaledOutputDimensions } from "../../src/compiler/renderLimits";
import { prepareCodeTokens } from "../../src/prepare/codeTokens";
import { formatDiagnostics, type Diagnostic } from "../../src/schema/diagnostics";
import { VideoSpecSchema, type VideoSpec } from "../../src/schema/spec";
import { normalizeLoudnessAsync, type LoudnessAsyncOptions, type LoudnessMeasurement } from "./loudness";
import { ProcessAbortError, ProcessTimeoutError, raceWithAbort, runProcessAsync } from "./process";
import { resolveBrowserExecutable } from "./renderPreflight";
import { StudioError } from "./security";
import { AssetSnapshotStore, type AssetManifest } from "./assetSnapshots";
import { missingAssetsFor, resolveOutputAbsolute, resolveOutputPath, studioPaths } from "./workspace";

export type RenderMode = "video" | "still";
export type JobStatus = "queued" | "running" | "done" | "failed" | "cancelled";
export type JobStage =
  | "queued"
  | "compiling"
  | "bundling"
  | "rendering"
  | "loudness"
  | "probing"
  | "done"
  | "failed"
  | "cancelled";

export interface RenderRequest {
  mode: RenderMode;
  outputPath: string;
  from?: number;
  to?: number;
  frame?: number;
  crf?: number;
  concurrency?: number;
  scale?: number;
  loudnorm?: boolean;
}

export interface RenderMetadata {
  file: string;
  bytes: number;
  width: number | null;
  height: number | null;
  fps: number | null;
  durationSec: number | null;
  nbFrames: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  sampleRate: number | null;
  audioChannels: number | null;
  loudness?: LoudnessMeasurement | null;
  kind: RenderMode;
}

export interface RenderJob {
  id: string;
  status: JobStatus;
  stage: JobStage;
  progress: number;
  request: RenderRequest;
  specId: string;
  specHash: string;
  assetVersion?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  diagnostics?: Diagnostic[];
  metadata?: RenderMetadata;
  outputExists?: boolean;
  logs: string[];
}

interface StoredJob {
  spec: unknown;
  assetVersion?: string;
}

export interface RenderTimeouts {
  /** Max wall-clock time for a single render job (default: 15 min). */
  jobMs: number;
  /** Max wall-clock time for bundling and composition selection (default: 3 min). */
  bundlingMs: number;
  /** Max duration without progress during rendering (default: 2 min). */
  renderStallMs: number;
  /** Max wall-clock time for loudness normalization (default: 2 min). */
  loudnessMs: number;
  /** Max wall-clock time for ffprobe metadata verification (default: 30 s). */
  probingMs: number;
}

export const DEFAULT_RENDER_TIMEOUTS: RenderTimeouts = {
  jobMs: 15 * 60 * 1000,
  bundlingMs: 3 * 60 * 1000,
  renderStallMs: 2 * 60 * 1000,
  loudnessMs: 2 * 60 * 1000,
  probingMs: 30 * 1000,
};

function parseEnvTimeout(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function resolveRenderTimeouts(overrides: Partial<RenderTimeouts> = {}): RenderTimeouts {
  return {
    jobMs: overrides.jobMs ?? parseEnvTimeout("STUDIO_RENDER_TIMEOUT_MS", DEFAULT_RENDER_TIMEOUTS.jobMs),
    bundlingMs: overrides.bundlingMs ?? DEFAULT_RENDER_TIMEOUTS.bundlingMs,
    renderStallMs:
      overrides.renderStallMs ?? parseEnvTimeout("STUDIO_RENDER_STALL_TIMEOUT_MS", DEFAULT_RENDER_TIMEOUTS.renderStallMs),
    loudnessMs: overrides.loudnessMs ?? DEFAULT_RENDER_TIMEOUTS.loudnessMs,
    probingMs: overrides.probingMs ?? DEFAULT_RENDER_TIMEOUTS.probingMs,
  };
}

export class RenderTimeoutError extends Error {
  readonly code = "RENDER_TIMEOUT";
  constructor(
    readonly scope: "job" | JobStage,
    readonly timeoutMs: number,
    readonly stalled = false,
  ) {
    const seconds = timeoutMs >= 1000 ? `${(timeoutMs / 1000).toFixed(timeoutMs % 1000 === 0 ? 0 : 1)}s` : `${timeoutMs}ms`;
    const detail =
      scope === "job"
        ? `渲染总耗时超过 ${seconds}`
        : stalled
          ? `渲染阶段（${scope}）超过 ${seconds} 无进度停滞`
          : `阶段 ${scope} 执行超时（>${seconds}）`;
    super(detail);
    this.name = "RenderTimeoutError";
  }
}

class JobWatchdog {
  private jobTimer: ReturnType<typeof setTimeout> | null = null;
  private stageTimer: ReturnType<typeof setTimeout> | null = null;
  private currentStage: JobStage = "compiling";
  private disposed = false;

  constructor(
    private readonly timeouts: RenderTimeouts,
    private readonly onTimeout: (error: RenderTimeoutError) => void,
  ) {
    if (timeouts.jobMs > 0) {
      this.jobTimer = setTimeout(() => this.trigger("job", timeouts.jobMs, false), timeouts.jobMs);
      this.jobTimer.unref?.();
    }
  }

  enterStage(stage: JobStage): void {
    if (this.disposed) return;
    this.currentStage = stage;
    this.armStageTimer();
  }

  /** Resets the stall timer when rendering emits real forward progress. */
  touch(): void {
    if (this.disposed || this.currentStage !== "rendering") return;
    this.armStageTimer();
  }

  dispose(): void {
    this.disposed = true;
    if (this.jobTimer) {
      clearTimeout(this.jobTimer);
      this.jobTimer = null;
    }
    if (this.stageTimer) {
      clearTimeout(this.stageTimer);
      this.stageTimer = null;
    }
  }

  private armStageTimer(): void {
    if (this.stageTimer) {
      clearTimeout(this.stageTimer);
      this.stageTimer = null;
    }
    let limitMs = 0;
    let stalled = false;
    if (this.currentStage === "bundling") limitMs = this.timeouts.bundlingMs;
    else if (this.currentStage === "rendering") {
      limitMs = this.timeouts.renderStallMs;
      stalled = true;
    } else if (this.currentStage === "loudness") limitMs = this.timeouts.loudnessMs;
    else if (this.currentStage === "probing") limitMs = this.timeouts.probingMs;
    if (limitMs <= 0) return;
    const stage = this.currentStage;
    this.stageTimer = setTimeout(() => this.trigger(stage, limitMs, stalled), limitMs);
    this.stageTimer.unref?.();
  }

  private trigger(scope: "job" | JobStage, timeoutMs: number, stalled: boolean): void {
    if (this.disposed) return;
    this.dispose();
    this.onTimeout(new RenderTimeoutError(scope, timeoutMs, stalled));
  }
}

export interface RenderQueueHooks {
  ensureBundle: (assetVersion?: string, signal?: AbortSignal) => Promise<string>;
  selectComposition: (args: { serveUrl: string; inputProps: Record<string, unknown>; browserExecutable?: string; signal: AbortSignal; cancelSignal?: ReturnType<typeof makeCancelSignal>["cancelSignal"] }) => Promise<Awaited<ReturnType<typeof selectComposition>>>;
  renderStill: (args: { composition: Awaited<ReturnType<typeof selectComposition>>; serveUrl: string; output: string; frame: number; inputProps: Record<string, unknown>; scale: number; cancelSignal: ReturnType<typeof makeCancelSignal>["cancelSignal"]; signal: AbortSignal; browserExecutable?: string }) => Promise<void>;
  renderMedia: (args: { composition: Awaited<ReturnType<typeof selectComposition>>; serveUrl: string; output: string; inputProps: Record<string, unknown>; crf: number; concurrency: number; frameRange?: [number, number]; scale: number; cancelSignal: ReturnType<typeof makeCancelSignal>["cancelSignal"]; signal: AbortSignal; browserExecutable?: string; onProgress: (progress: number) => void }) => Promise<void>;
  normalizeLoudness: (file: string, durationSec: number, options: LoudnessAsyncOptions) => Promise<LoudnessMeasurement>;
  probeFile: (file: string, kind: RenderMode, options: { signal?: AbortSignal; timeoutMs?: number }) => Promise<RenderMetadata>;
}

interface ActiveJob {
  cancel?: () => void;
  abortController: AbortController;
  watchdog?: JobWatchdog;
  aborted: boolean;
  timedOutError?: RenderTimeoutError;
}

const MAX_HISTORY = 40;
const HISTORY_RENAME_ATTEMPTS = 4;
const HISTORY_RENAME_DELAY_MS = 15;

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  nb_frames?: string;
  sample_rate?: string;
  channels?: number;
}

function parseRate(value: string | undefined): number | null {
  if (!value) return null;
  const [a, b] = value.split("/").map(Number);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  return (a as number) / (b as number);
}

/** Best-effort cleanup for files a just-cancelled writer may still be closing. */
async function removeFileWithRetry(file: string, attempts = 5, delayMs = 80): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      rmSync(file, { force: true });
      return;
    } catch {
      if (attempt === attempts - 1) return;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, delayMs));
    }
  }
}

export async function probeFileAsync(
  file: string,
  kind: RenderMode,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<RenderMetadata> {
  const stat = statSync(file);
  if (kind === "still") {
    const probe = await runProcessAsync(
      "ffprobe",
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", file],
      { signal: options.signal, timeoutMs: options.timeoutMs },
    );
    let width: number | null = null;
    let height: number | null = null;
    try {
      const data = JSON.parse(probe.stdout) as { streams?: ProbeStream[] };
      width = data.streams?.[0]?.width ?? null;
      height = data.streams?.[0]?.height ?? null;
    } catch {
      // keep nulls; metadata stays honest
    }
    return {
      file,
      bytes: stat.size,
      width,
      height,
      fps: null,
      durationSec: null,
      nbFrames: null,
      videoCodec: null,
      audioCodec: null,
      sampleRate: null,
      audioChannels: null,
      loudness: null,
      kind,
    };
  }
  const probe = await runProcessAsync(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file],
    { signal: options.signal, timeoutMs: options.timeoutMs },
  );
  let width: number | null = null;
  let height: number | null = null;
  let fps: number | null = null;
  let durationSec: number | null = null;
  let nbFrames: number | null = null;
  let videoCodec: string | null = null;
  let audioCodec: string | null = null;
  let sampleRate: number | null = null;
  let audioChannels: number | null = null;
  try {
    const data = JSON.parse(probe.stdout) as {
      streams?: ProbeStream[];
      format?: { duration?: string };
    };
    const video = data.streams?.find((s) => s.codec_type === "video");
    const audio = data.streams?.find((s) => s.codec_type === "audio");
    width = video?.width ?? null;
    height = video?.height ?? null;
    fps = parseRate(video?.r_frame_rate) ?? parseRate(video?.avg_frame_rate);
    nbFrames = video?.nb_frames ? Number(video.nb_frames) : null;
    videoCodec = video?.codec_name ?? null;
    audioCodec = audio?.codec_name ?? null;
    sampleRate = audio?.sample_rate ? Number(audio.sample_rate) : null;
    audioChannels = audio?.channels ?? null;
    durationSec = data.format?.duration ? Number(data.format.duration) : null;
  } catch {
    // keep partial metadata
  }
  return {
    file,
    bytes: stat.size,
    width,
    height,
    fps,
    durationSec,
    nbFrames,
    videoCodec,
    audioCodec,
    sampleRate,
    audioChannels,
    loudness: null,
    kind,
  };
}

type AssetGcStatus = { removedVersions: string[]; removedBytes: number; keptBytes: number; overCapBytes: number } | null;

export type RenderQueueListener = (
  jobs: RenderJob[],
  assets: { referencedVersions: string[]; lastGc: AssetGcStatus },
) => void;

export class RenderQueue {
  private jobs: RenderJob[] = [];
  private stored = new Map<string, StoredJob>();
  private pending: string[] = [];
  private active = new Map<string, ActiveJob>();
  private readonly listeners = new Set<RenderQueueListener>();
  private readonly bundleByVersion = new Map<string, Promise<string>>();
  private readonly bundlePins = new Set<string>();
  private readonly snapshots: AssetSnapshotStore;
  private readonly autoStart: boolean;
  private readonly timeouts: RenderTimeouts;
  private readonly hooks: Partial<RenderQueueHooks>;
  private lastGc: AssetGcStatus = null;
  private lastGcAt = 0;
  private maxConcurrent: number;
  private readonly entryPoint: string;
  private readonly publicDir: string;
  private readonly persistDir: string;

  constructor(
    private readonly root: string,
    options: {
      maxConcurrent?: number;
      entryPoint?: string;
      publicDir?: string;
      autoStart?: boolean;
      assetCacheBytes?: number;
      timeouts?: Partial<RenderTimeouts>;
      hooks?: Partial<RenderQueueHooks>;
    } = {},
  ) {
    this.maxConcurrent = Math.max(1, options.maxConcurrent ?? 1);
    this.entryPoint = options.entryPoint ?? resolve(root, "src/index.ts");
    this.publicDir = options.publicDir ?? resolve(root, "public");
    this.persistDir = resolve(root, "studio/renders");
    this.autoStart = options.autoStart !== false;
    this.timeouts = resolveRenderTimeouts(options.timeouts);
    this.hooks = options.hooks ?? {};
    this.snapshots = new AssetSnapshotStore(root, this.publicDir, { maxBytes: options.assetCacheBytes });
    this.loadHistory();
    this.syncAssetCache();
  }

  /** Subscribes to job list / progress / cache status changes (used by SSE). */
  subscribe(listener: RenderQueueListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    if (this.listeners.size === 0) return;
    const jobs = this.list();
    const assets = this.assetStoreStatus();
    for (const listener of [...this.listeners]) {
      try {
        listener(jobs, assets);
      } catch {
        // Listener errors must never disrupt queue execution.
      }
    }
  }

  /** Cancels all queued and running jobs and disposes all watchdog timers. */
  shutdown(): void {
    for (const id of [...this.pending]) {
      this.cancel(id);
    }
    for (const id of [...this.active.keys()]) {
      this.cancel(id);
    }
  }

  setMaxConcurrent(value: number): void {
    this.maxConcurrent = Math.max(1, Math.min(3, Math.floor(value) || 1));
    this.pump();
  }

  /** Current content fingerprint of the render asset tree (add/overwrite/delete change it). */
  assetFingerprint(): string {
    return this.snapshots.capture().version;
  }

  /** Snapshot store accounting for diagnostics (never used as a substitute for hasSnapshot). */
  assetStoreStatus(): { referencedVersions: string[]; lastGc: AssetGcStatus } {
    return {
      referencedVersions: this.jobs.map((job) => job.assetVersion).filter((version): version is string => Boolean(version)),
      lastGc: this.lastGc,
    };
  }

  list(): RenderJob[] {
    return [...this.jobs]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((job) => ({
        ...job,
        outputExists: job.status === "done" && existsSync(resolve(this.root, job.request.outputPath)),
      }));
  }

  get(id: string): RenderJob | undefined {
    return this.jobs.find((job) => job.id === id);
  }

  /** Stored spec snapshot for a job (in-memory or persisted input). */
  getStoredSpec(id: string): unknown | undefined {
    const stored = this.stored.get(id);
    if (stored) return stored.spec;
    try {
      const raw = JSON.parse(readFileSync(resolve(this.persistDir, "specs", `${id}.json`), "utf8")) as StoredJob;
      return raw.spec;
    } catch {
      return undefined;
    }
  }

  /** Validates and enqueues a render. Rejects invalid spec/request immediately. */
  submit(rawSpec: unknown, request: RenderRequest, options: { assetVersion?: string } = {}): RenderJob {
    const parsed = VideoSpecSchema.safeParse(rawSpec);
    if (!parsed.success) {
      throw new StudioError(
        422,
        "SCHEMA_INVALID",
        parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n"),
      );
    }
    const spec = parsed.data;
    const compiled = compileSpec(spec);
    if (!compiled.ok) {
      throw new StudioError(422, "COMPILE_FAILED", formatDiagnostics(compiled.diagnostics));
    }
    const timeline = compiled.timeline;
    const mode = request.mode === "still" ? "still" : "video";
    const outputPath = resolveOutputPath(this.root, request.outputPath, mode === "still" ? ".png" : ".mp4");
    const from = request.from ?? 0;
    const to = request.to ?? timeline.durationInFrames;
    if (mode === "still") {
      const frame = request.frame ?? 0;
      if (!Number.isInteger(frame) || frame < 0 || frame >= timeline.durationInFrames) {
        throw new StudioError(400, "FRAME_RANGE", `frame ${frame} 超出 0..${timeline.durationInFrames - 1}`);
      }
    } else {
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > timeline.durationInFrames || from >= to) {
        throw new StudioError(400, "RANGE", `渲染区间 [${from}, ${to}) 非法，有效范围 0..${timeline.durationInFrames}`);
      }
    }
    const crf = request.crf ?? 19;
    if (!Number.isFinite(crf) || crf < 0 || crf > 51) throw new StudioError(400, "CRF", "crf 必须在 0–51");
    const concurrency = request.concurrency ?? 2;
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4) {
      throw new StudioError(400, "CONCURRENCY", "concurrency 必须在 1–4");
    }
    const scale = request.scale ?? 1;
    if (!Number.isFinite(scale) || scale <= 0 || scale > 2) {
      throw new StudioError(400, "SCALE", "scale 必须在 (0, 2]");
    }
    const outputDimensions = scaledOutputDimensions(timeline.width, timeline.height, scale);
    if (exceedsOutputLimit(outputDimensions)) {
      throw new StudioError(
        400,
        "OUTPUT_TOO_LARGE",
        `scale 后输出尺寸 ${outputDimensions.width}×${outputDimensions.height} 超过上限 ${MAX_OUTPUT_DIMENSION}×${MAX_OUTPUT_DIMENSION}`,
      );
    }
    const now = new Date().toISOString();
    const requestedVersion = options.assetVersion;
    let assetVersion: string;
    let frozenCreated = false;
    if (requestedVersion) {
      if (this.snapshots.isCorrupt(requestedVersion)) {
        throw new StudioError(
          410,
          "ASSET_SNAPSHOT_CORRUPT",
          `原素材快照 ${requestedVersion} 校验失败（内容已损坏或变更）；请重新提交渲染`,
        );
      }
      try {
        this.snapshots.ensure(requestedVersion);
      } catch (error) {
        if (this.snapshots.isCorrupt(requestedVersion)) {
          throw new StudioError(
            410,
            "ASSET_SNAPSHOT_CORRUPT",
            `原素材快照 ${requestedVersion} 校验失败（内容已损坏或变更）；请重新提交渲染`,
          );
        }
        throw new StudioError(410, "ASSET_SNAPSHOT_MISSING", (error as Error).message);
      }
      const missingInSnapshot = spec.assets.filter((asset) => !this.snapshots.hasFile(requestedVersion, asset.localPath));
      if (missingInSnapshot.length > 0) {
        throw new StudioError(
          410,
          "ASSET_SNAPSHOT_INCOMPLETE",
          `原素材快照缺少：${missingInSnapshot.map((asset) => `${asset.id}: ${asset.localPath}`).join("、")}；请重新提交渲染`,
        );
      }
      const verified = this.snapshots.verifyFiles(
        requestedVersion,
        spec.assets.map((asset) => asset.localPath),
      );
      if (!verified.ok) {
        throw new StudioError(
          410,
          "ASSET_SNAPSHOT_CORRUPT",
          `原素材快照校验失败（内容已损坏或变更）：${verified.mismatched.join("、")}；请重新提交渲染`,
        );
      }
      assetVersion = requestedVersion;
    } else {
      const missing = missingAssetsFor(this.root, spec);
      if (missing.length > 0) {
        throw new StudioError(
          422,
          "MISSING_ASSETS",
          missing.map((m) => `${m.assetId}: public/${m.localPath}`).join("\n"),
        );
      }
      const manifest: AssetManifest = this.snapshots.capture();
      try {
        const frozen = this.snapshots.freeze(manifest);
        assetVersion = frozen.version;
        frozenCreated = frozen.created;
      } catch (error) {
        throw new StudioError(409, "ASSET_RACE", (error as Error).message);
      }
    }
    const job: RenderJob = {
      id: `job_${randomUUID().slice(0, 8)}`,
      status: "queued",
      stage: "queued",
      progress: 0,
      request: { mode, outputPath, from, to, frame: request.frame ?? 0, crf, concurrency, scale, loudnorm: request.loudnorm !== false },
      specId: spec.id,
      specHash: createHash("sha256").update(JSON.stringify(spec)).digest("hex").slice(0, 12),
      assetVersion,
      createdAt: now,
      logs: [
        `已提交：${mode === "still" ? `still 帧 ${request.frame ?? 0}` : `${from}–${to} 帧`} → ${outputPath}`,
        `素材已冻结快照 ${assetVersion}${requestedVersion ? "（沿用历史提交快照）" : frozenCreated ? "（新建）" : "（复用同内容快照）"}`,
      ],
    };
    this.jobs.push(job);
    this.stored.set(job.id, { spec: JSON.parse(JSON.stringify(spec)) as unknown, assetVersion: job.assetVersion });
    this.persist(job, spec);
    this.saveHistory();
    this.pending.push(job.id);
    this.pump();
    return job;
  }

  cancel(id: string): RenderJob {
    const job = this.get(id);
    if (!job) throw new StudioError(404, "JOB_NOT_FOUND", `任务不存在: ${id}`);
    if (job.status === "done" || job.status === "failed" || job.status === "cancelled") return job;
    if (job.status === "queued") {
      this.pending = this.pending.filter((item) => item !== id);
      job.status = "cancelled";
      job.stage = "cancelled";
      job.finishedAt = new Date().toISOString();
      job.logs.push("已取消（未开始渲染）");
      // Keep the stored input spec so the cancelled job can be retried.
      this.saveHistory();
      return job;
    }
    const active = this.active.get(id);
    if (active) {
      active.aborted = true;
      // User cancellation wins over a watchdog timeout that fired in the same turn.
      active.timedOutError = undefined;
      active.watchdog?.dispose();
      active.cancel?.();
      if (!active.abortController.signal.aborted) {
        active.abortController.abort(new ProcessAbortError("用户取消渲染"));
      }
    }
    job.logs.push("已请求取消");
    this.saveHistory();
    return job;
  }

  retry(id: string): RenderJob {
    const old = this.get(id);
    if (!old) throw new StudioError(404, "JOB_NOT_FOUND", `任务不存在: ${id}`);
    const stored = this.stored.get(id);
    let spec: unknown = stored?.spec;
    let assetVersion = old.assetVersion ?? stored?.assetVersion;
    if (spec === undefined) {
      try {
        const raw = JSON.parse(readFileSync(resolve(this.persistDir, "specs", `${id}.json`), "utf8")) as StoredJob;
        spec = raw.spec;
        assetVersion = assetVersion ?? raw.assetVersion;
      } catch {
        throw new StudioError(410, "JOB_SPEC_GONE", "该任务的历史输入已不存在，无法重试；请重新提交渲染");
      }
    }
    return this.submit(spec, { ...old.request, outputPath: old.request.outputPath }, { assetVersion });
  }

  /** Renders a still with timeout protection (used for scene thumbnails). */
  async renderThumbnail(rawSpec: VideoSpec, frame: number): Promise<string> {
    const compiled = compileSpec(rawSpec);
    if (!compiled.ok) throw new StudioError(422, "COMPILE_FAILED", formatDiagnostics(compiled.diagnostics));
    const dir = studioPaths(this.root).thumbsDir;
    mkdirSync(dir, { recursive: true });
    const hash = createHash("sha256").update(JSON.stringify(rawSpec)).digest("hex").slice(0, 12);
    const file = resolve(dir, `${rawSpec.id}-${hash}-${frame}.png`);
    if (existsSync(file) && statSync(file).size > 0) return file;
    const controller = new AbortController();
    const cancel = makeCancelSignal();
    const bundleKey = `live:${this.snapshots.capture().version}`;
    this.bundlePins.add(bundleKey);
    const timeoutMs = Math.max(15_000, this.timeouts.probingMs * 2);
    const timer = setTimeout(() => {
      cancel.cancel();
      controller.abort(new RenderTimeoutError("rendering", timeoutMs));
    }, timeoutMs);
    timer.unref?.();
    let completed = false;
    try {
      const serveUrl = await raceWithAbort(this.ensureBundle(bundleKey, { live: true }), controller.signal);
      const inputProps = await raceWithAbort(this.buildInputProps(rawSpec), controller.signal);
      const browserExecutable = resolveBrowserExecutable();
      const composition = await raceWithAbort(
        selectComposition({
          serveUrl,
          id: "TechShort",
          inputProps,
          cancelSignal: cancel.cancelSignal,
          ...(browserExecutable ? { browserExecutable } : {}),
        }),
        controller.signal,
      );
      await raceWithAbort(
        renderStill({
          composition,
          serveUrl,
          output: file,
          frame,
          inputProps,
          imageFormat: "png",
          cancelSignal: cancel.cancelSignal,
          ...(browserExecutable ? { browserExecutable } : {}),
        }),
        controller.signal,
      );
      completed = true;
      return file;
    } finally {
      clearTimeout(timer);
      this.bundlePins.delete(bundleKey);
      if (!completed) await removeFileWithRetry(file);
    }
  }

  private async buildInputProps(spec: VideoSpec, assetVersion?: string): Promise<Record<string, unknown>> {
    let codeTokens;
    try {
      codeTokens = await prepareCodeTokens(spec);
    } catch {
      codeTokens = undefined;
    }
    const fontPath = "assets/fonts/techshort-sans.woff2";
    const hasFont = assetVersion
      ? this.snapshots.hasFile(assetVersion, fontPath)
      : existsSync(resolve(this.publicDir, fontPath));
    return {
      spec,
      debug: false,
      codeTokens,
      useSubsetFont: hasFont,
    };
  }

  private evictBundleCacheIfNeeded(): void {
    const maxCachedBundles = 3;
    if (this.bundleByVersion.size <= maxCachedBundles) return;
    const activeVersions = new Set(
      this.jobs
        .filter((job) => this.active.has(job.id) || job.status === "queued")
        .map((job) => job.assetVersion)
        .filter((version): version is string => Boolean(version)),
    );
    for (const pinned of this.bundlePins) activeVersions.add(pinned);
    for (const [version, bundlePromise] of [...this.bundleByVersion.entries()]) {
      if (this.bundleByVersion.size <= maxCachedBundles) break;
      if (activeVersions.has(version)) continue;
      this.bundleByVersion.delete(version);
      void bundlePromise
        .then((dir) => {
          if (dir && existsSync(dir)) rmSync(dir, { recursive: true, force: true });
        })
        .catch(() => undefined);
    }
  }

  private async ensureBundle(version?: string, options: { live?: boolean } = {}): Promise<string> {
    let resolvedVersion = version;
    if (!resolvedVersion) {
      const manifest = this.snapshots.capture();
      resolvedVersion = options.live ? `live:${manifest.version}` : manifest.version;
    }
    const cached = this.bundleByVersion.get(resolvedVersion);
    if (cached) {
      // Refresh LRU position on cache hit.
      this.bundleByVersion.delete(resolvedVersion);
      this.bundleByVersion.set(resolvedVersion, cached);
      return cached;
    }
    const versionKey = resolvedVersion;
    const promise = Promise.resolve().then(() => {
      let publicDir: string;
      if (options.live) {
        publicDir = this.publicDir;
      } else {
        try {
          publicDir = this.snapshots.ensure(versionKey);
        } catch (error) {
          throw new StudioError(410, "ASSET_SNAPSHOT_MISSING", (error as Error).message);
        }
      }
      return bundle({ entryPoint: this.entryPoint, publicDir });
    });
    this.bundleByVersion.set(versionKey, promise);
    promise.catch(() => this.bundleByVersion.delete(versionKey));
    this.evictBundleCacheIfNeeded();
    return promise;
  }

  /** Sync refcounts and reclaim unreferenced snapshots after every history change. */
  private syncAssetCache(): void {
    const versions = this.jobs.map((job) => job.assetVersion).filter((version): version is string => Boolean(version));
    try {
      this.snapshots.syncRefcounts(versions);
      const now = Date.now();
      if (now - this.lastGcAt >= 60_000) {
        this.lastGc = this.snapshots.gc(versions);
        this.lastGcAt = now;
      }
    } catch {
      // Cache maintenance must never break submission or rendering.
    }
  }

  /** Force immediate reclamation (used by tests and maintenance endpoints). */
  reclaimAssets(): AssetGcStatus {
    const versions = this.jobs.map((job) => job.assetVersion).filter((version): version is string => Boolean(version));
    this.snapshots.syncRefcounts(versions);
    this.lastGc = this.snapshots.gc(versions);
    this.lastGcAt = Date.now();
    this.emit();
    return this.lastGc;
  }

  /** Drops finished (done/failed/cancelled) job records and reclaims unreferenced snapshots & thumbs. */
  clearFinishedHistory(): { removedJobs: number; gc: AssetGcStatus } {
    const removable = this.jobs.filter(
      (job) => !this.active.has(job.id) && job.status !== "queued" && job.status !== "running",
    );
    for (const job of removable) {
      this.stored.delete(job.id);
      this.removeStored(job.id);
    }
    if (removable.length > 0) {
      const removableIds = new Set(removable.map((job) => job.id));
      this.jobs = this.jobs.filter((job) => !removableIds.has(job.id));
      this.saveHistory();
    }
    try {
      rmSync(studioPaths(this.root).thumbsDir, { recursive: true, force: true });
    } catch {
      // ignore thumbnail cache cleanup errors
    }
    const gc = this.reclaimAssets();
    return { removedJobs: removable.length, gc };
  }

  private pump(): void {
    if (!this.autoStart) return;
    while (this.active.size < this.maxConcurrent && this.pending.length > 0) {
      const id = this.pending.shift() as string;
      const job = this.get(id);
      if (!job || job.status !== "queued") continue;
      const cancel = makeCancelSignal();
      const abortController = new AbortController();
      const active: ActiveJob = {
        aborted: false,
        cancel: cancel.cancel,
        abortController,
      };
      const watchdog = new JobWatchdog(this.timeouts, (timeoutError) => {
        active.timedOutError = timeoutError;
        active.cancel?.();
        if (!abortController.signal.aborted) {
          abortController.abort(timeoutError);
        }
      });
      active.watchdog = watchdog;
      this.active.set(id, active);
      void this.run(job, active, cancel.cancelSignal).finally(() => {
        watchdog.dispose();
        this.active.delete(id);
        this.pump();
      });
    }
  }

  private setStage(job: RenderJob, stage: JobStage, progress: number, log?: string): void {
    job.stage = stage;
    job.progress = Math.max(0, Math.min(1, progress));
    if (log) job.logs.push(log);
    if (job.status !== "done" && job.status !== "failed" && job.status !== "cancelled") {
      this.saveHistory();
    }
  }

  private async run(
    job: RenderJob,
    active: ActiveJob,
    cancelSignal: ReturnType<typeof makeCancelSignal>["cancelSignal"],
  ): Promise<void> {
    const stored = this.stored.get(job.id);
    const request = job.request;
    const signal = active.abortController.signal;
    const watchdog = active.watchdog;
    const enterStage = (stage: JobStage, progress: number, log?: string) => {
      watchdog?.enterStage(stage);
      this.setStage(job, stage, progress, log);
    };
    const checkAborted = () => {
      if (active.timedOutError) throw active.timedOutError;
      if (active.aborted || signal.aborted) {
        throw signal.reason instanceof Error ? signal.reason : new ProcessAbortError("用户取消渲染");
      }
    };
    job.status = "running";
    job.startedAt = new Date().toISOString();
    enterStage("compiling", 0.03, "校验 spec 并编译 Timeline");
    let outputAbs = "";
    try {
      outputAbs = resolveOutputAbsolute(this.root, request.outputPath);
      const parsed = VideoSpecSchema.safeParse(stored?.spec);
      if (!parsed.success) throw new StudioError(422, "SCHEMA_INVALID", "输入 spec 未通过 schema 校验");
      const spec = parsed.data;
      const compiled = compileSpec(spec);
      if (!compiled.ok) {
        job.diagnostics = compiled.diagnostics;
        throw new Error(`编译失败：\n${formatDiagnostics(compiled.diagnostics)}`);
      }
      const timeline = compiled.timeline;
      job.logs.push(
        `编译通过：${timeline.durationInFrames} 帧 / ${timeline.stats.durationSec.toFixed(2)}s · ${timeline.audio.length} 音频事件`,
      );
      checkAborted();
      enterStage("bundling", 0.08, "打包 Remotion bundle（首次较慢，随后复用）");
      const serveUrl = await raceWithAbort(
        this.hooks.ensureBundle ? this.hooks.ensureBundle(job.assetVersion, signal) : this.ensureBundle(job.assetVersion),
        signal,
      );
      const inputProps = await raceWithAbort(this.buildInputProps(spec, job.assetVersion), signal);
      const browserExecutable = resolveBrowserExecutable();
      const composition = await raceWithAbort(
        this.hooks.selectComposition
          ? this.hooks.selectComposition({ serveUrl, inputProps, ...(browserExecutable ? { browserExecutable } : {}), signal, cancelSignal })
          : selectComposition({
              serveUrl,
              id: "TechShort",
              inputProps,
              cancelSignal,
              ...(browserExecutable ? { browserExecutable } : {}),
            }),
        signal,
      );
      checkAborted();
      job.logs.push(
        `Remotion composition ${composition.id}: ${composition.width}x${composition.height}@${composition.fps} · ${composition.durationInFrames} 帧`,
      );
      job.logs.push(
        browserExecutable
          ? `本地浏览器: ${browserExecutable}`
          : "本地浏览器: 未指定 STUDIO_BROWSER_EXECUTABLE，使用 Remotion 自动下载/缓存",
      );
      mkdirSync(dirname(outputAbs), { recursive: true });

      const probeRunner = this.hooks.probeFile ?? probeFileAsync;
      const loudnessRunner = this.hooks.normalizeLoudness ?? normalizeLoudnessAsync;

      if (request.mode === "still") {
        enterStage("rendering", 0.35, `渲染单帧 ${request.frame ?? 0}`);
        await raceWithAbort(
          this.hooks.renderStill
            ? this.hooks.renderStill({
                composition,
                serveUrl,
                output: outputAbs,
                frame: request.frame ?? 0,
                inputProps,
                scale: request.scale ?? 1,
                cancelSignal,
                signal,
                ...(browserExecutable ? { browserExecutable } : {}),
              })
            : renderStill({
                composition,
                serveUrl,
                output: outputAbs,
                frame: request.frame ?? 0,
                inputProps,
                imageFormat: "png",
                cancelSignal,
                scale: request.scale ?? 1,
                overwrite: true,
                ...(browserExecutable ? { browserExecutable } : {}),
              }).then(() => undefined),
          signal,
        );
        checkAborted();
        enterStage("probing", 0.92, "读取输出文件元数据");
        const metadata = await probeRunner(outputAbs, "still", { signal, timeoutMs: this.timeouts.probingMs });
        checkAborted();
        job.metadata = metadata;
        job.logs.push(`输出 ${basename(outputAbs)}: ${metadata.width}x${metadata.height}，${(metadata.bytes / 1024).toFixed(0)} KB`);
        if (!metadata.bytes) throw new Error("输出文件为空");
        watchdog?.dispose();
        job.status = "done";
        this.setStage(job, "done", 1, "完成");
        job.finishedAt = new Date().toISOString();
        this.saveHistory();
        return;
      }

      const from = request.from ?? 0;
      const to = request.to ?? timeline.durationInFrames;
      const frameRange: [number, number] | undefined =
        from === 0 && to === timeline.durationInFrames ? undefined : [from, to - 1];
      enterStage("rendering", 0.12, `渲染 H.264 视频帧 ${from}–${to - 1}`);
      let lastProgress = 0.12;
      let lastStallProgress = -1;
      const onRenderProgress = (progress: number) => {
        if (Number.isFinite(progress) && progress > lastStallProgress) {
          lastStallProgress = progress;
          watchdog?.touch();
        }
        const scaled = 0.12 + progress * 0.68;
        if (scaled - lastProgress >= 0.02) {
          lastProgress = scaled;
          job.progress = Math.min(0.8, scaled);
          this.emit();
        }
      };
      await raceWithAbort(
        this.hooks.renderMedia
          ? this.hooks.renderMedia({
              composition,
              serveUrl,
              output: outputAbs,
              inputProps,
              crf: request.crf ?? 19,
              concurrency: request.concurrency ?? 2,
              frameRange,
              scale: request.scale ?? 1,
              cancelSignal,
              signal,
              ...(browserExecutable ? { browserExecutable } : {}),
              onProgress: onRenderProgress,
            })
          : renderMedia({
              composition,
              serveUrl,
              codec: "h264",
              audioCodec: "aac",
              outputLocation: outputAbs,
              inputProps,
              crf: request.crf ?? 19,
              concurrency: request.concurrency ?? 2,
              pixelFormat: "yuv420p",
              colorSpace: "bt709",
              frameRange,
              scale: request.scale ?? 1,
              overwrite: true,
              cancelSignal,
              ...(browserExecutable ? { browserExecutable } : {}),
              onProgress: ({ progress }) => onRenderProgress(progress),
            }).then(() => undefined),
        signal,
      );
      checkAborted();

      let loudness: LoudnessMeasurement | null = null;
      const hasAudio = timeline.audio.some((event) => event.range.start < to && event.range.end > from);
      if (request.loudnorm !== false && hasAudio) {
        enterStage("loudness", 0.82, "响度归一化（ebur128 → 增益 + 限幅 → 复测）");
        const frames = to - from;
        loudness = await loudnessRunner(outputAbs, frames / timeline.fps, { signal, timeoutMs: this.timeouts.loudnessMs });
        checkAborted();
        job.logs.push(`响度：${loudness.integrated.toFixed(1)} LUFS / ${loudness.truePeak.toFixed(1)} dBTP`);
      }
      enterStage("probing", 0.94, "ffprobe 核对输出");
      const metadata = await probeRunner(outputAbs, "video", { signal, timeoutMs: this.timeouts.probingMs });
      checkAborted();
      metadata.loudness = loudness;
      job.metadata = metadata;
      job.logs.push(
        `输出 ${basename(outputAbs)}: ${metadata.width}x${metadata.height}@${metadata.fps?.toFixed(2)} · ${metadata.nbFrames ?? "?"} 帧 · ${metadata.videoCodec ?? "?"}${metadata.audioCodec ? ` + ${metadata.audioCodec}` : " (静音)"} · ${(metadata.bytes / 1024 / 1024).toFixed(2)} MB`,
      );
      if (!metadata.bytes || !metadata.width) throw new Error("输出文件无效（元数据为空）");
      const expectedFrames = to - from;
      if (metadata.nbFrames !== null && Math.abs(metadata.nbFrames - expectedFrames) > 2) {
        throw new Error(`帧数不符：期望 ${expectedFrames}，ffprobe 报告 ${metadata.nbFrames}`);
      }
      watchdog?.dispose();
      job.status = "done";
      this.setStage(job, "done", 1, "完成");
      job.finishedAt = new Date().toISOString();
      this.saveHistory();
      return;
    } catch (error) {
      watchdog?.dispose();
      const timedOutError =
        active.timedOutError ??
        (error instanceof RenderTimeoutError || error instanceof ProcessTimeoutError ? error : null);
      const aborted =
        active.aborted ||
        error instanceof ProcessAbortError ||
        (timedOutError === null && /cancel|取消/i.test((error as Error).message ?? ""));
      if (aborted) {
        job.status = "cancelled";
        job.stage = "cancelled";
        job.logs.push("已取消");
        if (outputAbs) await removeFileWithRetry(outputAbs);
      } else if (timedOutError) {
        job.status = "failed";
        job.stage = "failed";
        job.error = timedOutError.message;
        job.logs.push(`超时熔断：${timedOutError.message}`);
        if (outputAbs) await removeFileWithRetry(outputAbs);
      } else {
        job.status = "failed";
        job.stage = "failed";
        job.error = (error as Error).message;
        job.logs.push(`失败：${job.error}`);
        if (outputAbs && existsSync(outputAbs)) {
          try {
            // Never leave a half-written file that looks like a successful render.
            const stat = statSync(outputAbs);
            if (stat.size === 0) rmSync(outputAbs, { force: true });
          } catch {
            // ignore
          }
        }
      }
      job.finishedAt = new Date().toISOString();
      this.saveHistory();
    }
  }

  private persist(job: RenderJob, spec: unknown): void {
    mkdirSync(resolve(this.persistDir, "specs"), { recursive: true });
    writeFileSync(resolve(this.persistDir, "specs", `${job.id}.json`), JSON.stringify({ spec, assetVersion: job.assetVersion }), "utf8");
  }

  private removeStored(id: string): void {
    try {
      rmSync(resolve(this.persistDir, "specs", `${id}.json`), { force: true });
    } catch {
      // ignore
    }
  }

  private saveHistory(): void {
    try {
      mkdirSync(this.persistDir, { recursive: true });
      const kept = this.list().slice(0, MAX_HISTORY);
      const keptIds = new Set(kept.map((job) => job.id));
      for (const job of this.jobs) {
        if (!keptIds.has(job.id) && !this.active.has(job.id) && job.status !== "queued") {
          this.removeStored(job.id);
        }
      }
      this.jobs = this.jobs.filter(
        (job) => keptIds.has(job.id) || this.active.has(job.id) || job.status === "queued",
      );
      const historyFile = resolve(this.persistDir, "jobs.json");
      const tmpFile = `${historyFile}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
      let renamed = false;
      try {
        writeFileSync(tmpFile, JSON.stringify(this.list(), null, 2), "utf8");
        for (let attempt = 0; attempt < HISTORY_RENAME_ATTEMPTS; attempt += 1) {
          try {
            renameSync(tmpFile, historyFile);
            renamed = true;
            break;
          } catch (error) {
            const code = (error as NodeJS.ErrnoException).code;
            const retryable = code === "EPERM" || code === "EBUSY" || code === "EACCES";
            if (!retryable || attempt === HISTORY_RENAME_ATTEMPTS - 1) throw error;
            sleepSync(HISTORY_RENAME_DELAY_MS);
          }
        }
      } finally {
        if (!renamed) {
          try {
            rmSync(tmpFile, { force: true });
          } catch {
            // ignore cleanup failure
          }
        }
      }
    } catch {
      // history persistence must never break rendering
    }
    this.syncAssetCache();
    this.emit();
  }

  private loadHistory(): void {
    try {
      const file = resolve(this.persistDir, "jobs.json");
      if (!existsSync(file)) return;
      const loaded = JSON.parse(readFileSync(file, "utf8")) as RenderJob[];
      const now = new Date().toISOString();
      for (const job of loaded) {
        if (job.status === "queued" || job.status === "running") {
          job.status = "failed";
          job.stage = "failed";
          job.error = "服务重启中断了该任务（可点击重试）";
          job.finishedAt = now;
          job.logs = [...(job.logs ?? []), "服务重启，标记为失败"];
        }
        this.jobs.push(job);
      }
    } catch {
      // ignore corrupt history
    }
  }
}

// Persist history on every state change (small file, cheap enough at this scale).

export function summarizeJobs(jobs: RenderJob[]): { total: number; running: number; queued: number; failed: number } {
  return {
    total: jobs.length,
    running: jobs.filter((j) => j.status === "running").length,
    queued: jobs.filter((j) => j.status === "queued").length,
    failed: jobs.filter((j) => j.status === "failed").length,
  };
}
