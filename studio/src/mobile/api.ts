/**
 * Offline mobile implementation of the Studio API.
 *
 * The Android APK embeds the same Vite/React Studio SPA and the real PM Node
 * AAR. Project files, snapshots, recovery drafts and Programatter records live
 * in localStorage (with an in-memory fallback), while VideoSpec validation,
 * compilation and design lint run in the WebView with the shared TypeScript
 * engine. Remotion/Chromium/FFmpeg rendering is intentionally not emulated:
 * render endpoints report CAPABILITY_UNAVAILABLE / NEEDS_SETUP.
 */
import { compileSpec } from "../../../src/compiler/compile";
import { lintDesign, type DesignLintResult } from "../../../src/compiler/designLint";
import { formatDiagnostics, type Diagnostic } from "../../../src/schema/diagnostics";
import { SCHEMA_VERSION, SUPPORTED_SCHEMA_VERSIONS } from "../../../src/schema/common";
import { VideoSpecSchema, type VideoSpec } from "../../../src/schema/spec";
import { scaffoldSpec } from "../../../src/prepare/scaffold";
import type {
  AssetRecord,
  MissingAsset,
  OpenProjectResult,
  ProjectSummary,
  RenderJob,
  RenderRequest,
  SaveResult,
  SnapshotInfo,
  ValidateResult,
  VideoVerificationReport,
} from "../types";
import { getMobileCatalog } from "./catalog";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const PREFIX = "techshort-mobile-v1:";
const memoryStore = new Map<string, string>();

function storageGet(key: string): string | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage.getItem(PREFIX + key);
  } catch {
    // fall through to memory
  }
  return memoryStore.get(PREFIX + key) ?? null;
}

function storageSet(key: string, value: string): void {
  memoryStore.set(PREFIX + key, value);
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(PREFIX + key, value);
  } catch {
    // localStorage quota exceeded: keep the in-memory copy for this session.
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
    // ignore serialization/quota issues; in-memory state remains authoritative
  }
}

interface MobileFile {
  spec: unknown;
  savedAtMs: number;
}

interface SnapshotPayload {
  file: string;
  savedAt: string;
  bytes: number;
  spec: unknown;
}

interface PgIdentity {
  uid: string;
  path: string;
  revision: number;
  savedRevision: number;
  diskHash: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PgRecordEntry {
  value: unknown;
  updatedAtMs: number;
  expiresAtMs?: number;
}

interface PgState {
  projects: Record<string, PgIdentity>;
  records: Record<string, Record<string, PgRecordEntry>>;
}

let localFiles: Record<string, MobileFile> = readJson("files", {});
let snapshotStore: Record<string, SnapshotPayload[]> = readJson("snapshots", {});
let recoveryStore: Record<string, { savedAt: string; spec: unknown }> = readJson("recovery", {});
let pgState: PgState = readJson("pg", { projects: {}, records: {} });
const uploaded = new Map<string, { record: AssetRecord; url: string }>();

function persistFiles(): void {
  writeJson("files", localFiles);
}
function persistSnapshots(): void {
  writeJson("snapshots", snapshotStore);
}
function persistRecovery(): void {
  writeJson("recovery", recoveryStore);
}
function persistPg(): void {
  writeJson("pg", pgState);
}

export function resetMobileStoreForTests(): void {
  localFiles = {};
  snapshotStore = {};
  recoveryStore = {};
  pgState = { projects: {}, records: {} };
  uploaded.clear();
  memoryStore.clear();
}

function slug(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned : "project";
}

function randomId(prefix: string): string {
  const value = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "") : `${Math.random()}`.replace(/\D/g, "");
  return `${prefix}_${value.slice(0, 12)}`;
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

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const PROJECT_READ_ROOTS = ["examples/", "studio/projects/", "studio/exports/previews/"];
const PROJECT_WRITE_ROOTS = ["studio/projects/", "examples/", "studio/exports/"];

function normalizeProjectPath(input: string, writable = false): string {
  if (typeof input !== "string" || !input.trim() || input.includes("..") || input.includes("\\")) {
    throw new ApiError("PATH_FORBIDDEN", `项目路径非法: ${String(input)}`, 403);
  }
  const normalized = input.replace(/^\.\//, "").replace(/^\/+/, "");
  const allowed = writable ? PROJECT_WRITE_ROOTS : PROJECT_READ_ROOTS;
  if (!normalized.endsWith(".json") || !allowed.some((prefix) => normalized.startsWith(prefix))) {
    throw new ApiError("PATH_FORBIDDEN", `项目路径不在允许目录: ${normalized}`, 403);
  }
  return normalized;
}

function catalogRaw(path: string): unknown | null {
  const catalog = getMobileCatalog();
  if (!Object.prototype.hasOwnProperty.call(catalog.examples, path)) return null;
  return clone(catalog.examples[path]);
}

function readProjectRaw(path: string): { raw: unknown; source: "example" | "studio"; savedAtMs: number } | null {
  const local = localFiles[path];
  if (local) return { raw: clone(local.spec), source: path.startsWith("examples/") ? "example" : "studio", savedAtMs: local.savedAtMs };
  const raw = catalogRaw(path);
  if (raw !== null) return { raw, source: "example", savedAtMs: 0 };
  return null;
}

function projectHash(path: string): string | null {
  const entry = readProjectRaw(path);
  if (!entry) return null;
  return hashString(JSON.stringify(entry.raw));
}

function assetMime(ext: string): string {
  const map: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".woff2": "font/woff2",
    ".json": "application/json",
    ".srt": "application/x-subrip",
    ".vtt": "text/vtt",
    ".csv": "text/csv",
  };
  return map[ext.toLowerCase()] ?? "application/octet-stream";
}

function assetKind(ext: string): AssetRecord["kind"] {
  const lower = ext.toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(lower)) return "image";
  if ([".mp3", ".wav", ".m4a", ".ogg"].includes(lower)) return "audio";
  if ([".mp4", ".webm"].includes(lower)) return "video";
  if ([".ttf", ".otf", ".woff2"].includes(lower)) return "font";
  if (lower === ".json" || lower === ".csv") return "data";
  if (lower === ".srt" || lower === ".vtt") return "caption";
  return "other";
}

function allAssets(): AssetRecord[] {
  const catalog = getMobileCatalog();
  const list = catalog.assets.map((asset) => ({ ...asset, meta: { ...asset.meta } })) as AssetRecord[];
  for (const entry of uploaded.values()) list.push(entry.record);
  return list;
}

function missingAssetsFor(spec: VideoSpec): MissingAsset[] {
  const present = new Set(allAssets().map((asset) => asset.path));
  const usage = new Map<string, string[]>();
  for (const scene of spec.scenes) {
    for (const element of scene.elements) {
      if (element.type === "image") {
        const list = usage.get(element.assetId) ?? [];
        list.push(scene.id);
        usage.set(element.assetId, list);
      }
    }
  }
  for (const narration of spec.narration) {
    if (narration.audioAssetId) {
      const list = usage.get(narration.audioAssetId) ?? [];
      list.push(`narration:${narration.id}`);
      usage.set(narration.audioAssetId, list);
    }
  }
  if (spec.music) {
    const list = usage.get(spec.music.assetId) ?? [];
    list.push("music");
    usage.set(spec.music.assetId, list);
  }
  for (const scene of spec.scenes) {
    for (const action of scene.actions) {
      if (action.kind === "audio") {
        const list = usage.get(action.payload.assetId) ?? [];
        list.push(`action:${action.id}`);
        usage.set(action.payload.assetId, list);
      }
    }
  }
  const missing: MissingAsset[] = [];
  for (const asset of spec.assets) {
    if (!present.has(asset.localPath)) missing.push({ assetId: asset.id, localPath: asset.localPath, usedBy: usage.get(asset.id) ?? [] });
  }
  return missing;
}

function schemaIssues(raw: unknown): { success: boolean; spec: VideoSpec | null; diagnostics: Diagnostic[] } {
  const parsed = VideoSpecSchema.safeParse(raw);
  if (parsed.success) return { success: true, spec: parsed.data, diagnostics: [] };
  return {
    success: false,
    spec: null,
    diagnostics: parsed.error.issues.map((issue) => ({
      severity: "error" as const,
      code: "SCHEMA",
      message: issue.message,
      path: issue.path.map(String).join(".") || "(root)",
    })),
  };
}

function listProjectsLocal(): ProjectSummary[] {
  const catalog = getMobileCatalog();
  const paths = new Set<string>([...Object.keys(catalog.examples), ...Object.keys(localFiles)]);
  const summaries: ProjectSummary[] = [];
  for (const path of [...paths].sort()) {
    if (!path.endsWith(".json")) continue;
    const entry = readProjectRaw(path);
    if (!entry) continue;
    const raw = entry.raw as Record<string, unknown>;
    if (!SUPPORTED_SCHEMA_VERSIONS.includes(raw.schemaVersion as (typeof SUPPORTED_SCHEMA_VERSIONS)[number])) continue;
    try {
      const compiled = compileSpec(raw);
      const output = (raw.output ?? {}) as Record<string, unknown>;
      summaries.push({
        path,
        id: typeof raw.id === "string" ? raw.id : path,
        source: path.startsWith("examples/") ? "example" : "studio",
        topic: typeof raw.topic === "string" ? raw.topic : path,
        template: typeof raw.template === "string" ? raw.template : "?",
        themeId: typeof raw.themeId === "string" ? raw.themeId : "?",
        width: typeof output.width === "number" ? output.width : 1080,
        height: typeof output.height === "number" ? output.height : 1920,
        fps: typeof output.fps === "number" ? output.fps : 30,
        sceneCount: Array.isArray(raw.scenes) ? raw.scenes.length : 0,
        durationFrames: compiled.ok ? compiled.timeline.durationInFrames : 0,
        durationSec: compiled.ok ? compiled.timeline.stats.durationSec : 0,
        mtimeMs: entry.savedAtMs,
      });
    } catch {
      // skip invalid project files in listings
    }
  }
  return summaries.sort((a, b) => a.path.localeCompare(b.path));
}

function listSnapshotsLocal(id: string): SnapshotInfo[] {
  return (snapshotStore[id] ?? [])
    .map((snap) => ({ file: snap.file, savedAt: snap.savedAt, bytes: snap.bytes, id }))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

function pushSnapshot(id: string, spec: unknown): SnapshotInfo {
  const parsed = VideoSpecSchema.safeParse(spec);
  if (!parsed.success) throw new ApiError("SCHEMA_INVALID", "spec 未通过 schema 校验，无法创建快照", 422);
  if (parsed.data.id !== id) throw new ApiError("ID_MISMATCH", "spec.id 与快照 id 不一致", 400);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  let file = `${stamp}.json`;
  const existing = snapshotStore[id] ?? [];
  let counter = 1;
  while (existing.some((item) => item.file === file)) {
    file = `${stamp}-${counter}.json`;
    counter += 1;
  }
  const content = `${JSON.stringify(parsed.data, null, 2)}\n`;
  const entry: SnapshotPayload = { file, savedAt: new Date().toISOString(), bytes: content.length, spec: parsed.data };
  const next = [entry, ...existing].slice(0, 30);
  snapshotStore[id] = next;
  persistSnapshots();
  return { file, savedAt: entry.savedAt, bytes: entry.bytes, id };
}

function openProjectLocal(inputPath: string): OpenProjectResult {
  const path = normalizeProjectPath(inputPath, false);
  const entry = readProjectRaw(path);
  if (!entry) throw new ApiError("PROJECT_NOT_FOUND", `项目不存在: ${path}`, 404);
  const parsed = schemaIssues(entry.raw);
  const compiled = compileSpec(entry.raw);
  const diagnostics = compiled.ok ? [] : compiled.diagnostics;
  let lint: DesignLintResult;
  try {
    lint = lintDesign(entry.raw);
  } catch {
    lint = { ok: false, diagnostics: [], contrast: [], checked: { scenes: 0, elements: 0, captions: 0 } };
  }
  const rawRecord = entry.raw as { id?: unknown };
  const id = typeof rawRecord.id === "string" ? rawRecord.id : undefined;
  const recovery = id ? (recoveryStore[slug(id)] ?? null) : null;
  return {
    ok: compiled.ok && parsed.success,
    path,
    source: entry.source,
    raw: entry.raw,
    spec: parsed.spec,
    originalSchemaVersion: parsed.spec?.schemaVersion,
    needsMigration: Boolean(parsed.spec && parsed.spec.schemaVersion !== SCHEMA_VERSION),
    schemaDiagnostics: parsed.diagnostics,
    diagnostics,
    lint,
    timeline: compiled.ok ? compiled.timeline : null,
    missingAssets: parsed.spec && compiled.ok ? missingAssetsFor(parsed.spec) : [],
    recovery,
  };
}

function saveProjectLocal(pathInput: string, spec: unknown, confirmOverwriteExamples: boolean): SaveResult {
  const path = normalizeProjectPath(pathInput, true);
  if (path.startsWith("examples/") && !confirmOverwriteExamples) {
    throw new ApiError("CONFIRM_OVERWRITE", "这是 examples/ 下的示例文件；显式确认后才会覆盖。", 409);
  }
  const parsed = VideoSpecSchema.safeParse(spec);
  if (!parsed.success) {
    const diagnostics: Diagnostic[] = parsed.error.issues.map((issue) => ({
      severity: "error" as const,
      code: "SCHEMA",
      message: issue.message,
      path: issue.path.map(String).join(".") || "(root)",
    }));
    throw new ApiError("SCHEMA_INVALID", formatDiagnostics(diagnostics), 422);
  }
  const normalized = parsed.data;
  const compiled = compileSpec(normalized);
  const diagnostics = compiled.ok ? [] : compiled.diagnostics;
  const existing = readProjectRaw(path);
  let snapshot: string | null = null;
  if (existing) {
    const created = pushSnapshot(normalized.id, existing.raw);
    snapshot = created.file;
  }
  const content = `${JSON.stringify(normalized, null, 2)}\n`;
  localFiles[path] = { spec: normalized, savedAtMs: Date.now() };
  persistFiles();
  delete recoveryStore[slug(normalized.id)];
  persistRecovery();
  return {
    path,
    bytes: content.length,
    snapshot,
    normalizedSpec: normalized,
    diagnostics,
    snapshots: listSnapshotsLocal(normalized.id),
  };
}

function pgHashForPath(path: string): string | null {
  try {
    return projectHash(path);
  } catch {
    return null;
  }
}

function pgEnsureProject(pathInput: string): { identity: PgIdentity } {
  const path = normalizeProjectPath(pathInput, false);
  const existing = Object.values(pgState.projects).find((item) => item.path === path);
  if (existing) {
    existing.diskHash = pgHashForPath(path);
    existing.updatedAt = new Date().toISOString();
    persistPg();
    return { identity: { ...existing } };
  }
  if (!readProjectRaw(path)) throw new ApiError("PROJECT_NOT_FOUND", `项目文件不存在: ${path}`, 404);
  const now = new Date().toISOString();
  const identity: PgIdentity = {
    uid: randomId("proj"),
    path,
    revision: 0,
    savedRevision: 0,
    diskHash: pgHashForPath(path),
    createdAt: now,
    updatedAt: now,
  };
  pgState.projects[identity.uid] = identity;
  persistPg();
  return { identity: { ...identity } };
}

function cleanExpiredRecords(collection: string): void {
  const records = pgState.records[collection];
  if (!records) return;
  const now = Date.now();
  let changed = false;
  for (const [id, entry] of Object.entries(records)) {
    if (entry.expiresAtMs !== undefined && now > entry.expiresAtMs) {
      delete records[id];
      changed = true;
    }
  }
  if (changed) persistPg();
}

function abortRenderUnsupported(): never {
  throw new ApiError(
    "CAPABILITY_UNAVAILABLE",
    "移动离线版不包含 Remotion / Chromium / FFmpeg 渲染运行时；可编辑、预览、保存并与内嵌 PM Node 协作，正式视频渲染请使用桌面 Studio server。",
    501,
  );
}

function base64FromBytes(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index] as number);
  return typeof btoa === "function" ? btoa(binary) : "";
}

export const api = {
  health: async () => ({ ok: true as const, name: "TechShort Studio Mobile", version: "3.0.0", root: "android-assets", staticReady: true }),
  projects: async () => ({ projects: listProjectsLocal() }),
  open: async (path: string) => openProjectLocal(path),
  save: async (path: string, spec: unknown, confirmOverwriteExamples = false) => saveProjectLocal(path, spec, confirmOverwriteExamples),
  create: async (params: { id: string; template: string; topic?: string; themeId?: string }) => {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(params.id)) throw new ApiError("PROJECT_ID", "项目 id 只能包含字母、数字、点、下划线和短横线，且以字母或数字开头", 400);
    const path = `studio/projects/${params.id}.json`;
    if (readProjectRaw(path)) throw new ApiError("PROJECT_EXISTS", `项目 ${path} 已存在`, 409);
    const spec = scaffoldSpec({
      id: params.id,
      template: params.template as Parameters<typeof scaffoldSpec>[0]["template"],
      topic: params.topic,
      themeId: params.themeId as Parameters<typeof scaffoldSpec>[0]["themeId"],
    });
    const result = saveProjectLocal(path, spec, false);
    return { ...result, projects: listProjectsLocal() };
  },
  duplicate: async (from: string, newId: string) => {
    const opened = openProjectLocal(from);
    if (!opened.spec) throw new ApiError("SCHEMA_INVALID", "源项目未通过 schema 校验，无法复制", 422);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(newId)) throw new ApiError("PROJECT_ID", "新项目 id 不合法", 400);
    const copy = { ...opened.spec, id: newId };
    const result = saveProjectLocal(`studio/projects/${newId}.json`, copy, false);
    return { ...result, projects: listProjectsLocal() };
  },
  snapshots: async (id: string) => ({ snapshots: listSnapshotsLocal(id) }),
  snapshot: async (id: string, spec: unknown) => {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) throw new ApiError("ID", "非法项目 id", 400);
    const created = pushSnapshot(id, spec);
    return { snapshot: created, snapshots: listSnapshotsLocal(id) };
  },
  restore: async (id: string, file: string) => {
    if (!/^[A-Za-z0-9._-]+\.json$/.test(file)) throw new ApiError("SNAPSHOT_NAME", `非法快照文件名: ${file}`, 400);
    const list = snapshotStore[id] ?? [];
    const snap = list.find((item) => item.file === file);
    if (!snap) throw new ApiError("SNAPSHOT_NOT_FOUND", `快照不存在: ${file}`, 404);
    const path = `studio/projects/${slug(id)}.json`;
    const current = readProjectRaw(path);
    if (current) pushSnapshot(id, current.raw);
    localFiles[path] = { spec: clone(snap.spec), savedAtMs: Date.now() };
    persistFiles();
    return { path, opened: openProjectLocal(path) };
  },
  writeRecovery: async (id: string, spec: unknown) => {
    const savedAt = new Date().toISOString();
    recoveryStore[slug(id)] = { savedAt, spec };
    persistRecovery();
    return { savedAt };
  },
  clearRecovery: async (id: string) => {
    delete recoveryStore[slug(id)];
    persistRecovery();
    return { ok: true as const };
  },
  validate: async (spec: unknown): Promise<ValidateResult> => {
    const parsed = schemaIssues(spec);
    const compiled = compileSpec(spec);
    let lint: DesignLintResult;
    try {
      lint = lintDesign(spec);
    } catch {
      lint = { ok: false, diagnostics: [], contrast: [], checked: { scenes: 0, elements: 0, captions: 0 } };
    }
    return {
      schemaDiagnostics: parsed.diagnostics,
      compileDiagnostics: compiled.ok ? [] : compiled.diagnostics,
      lint,
      timeline: compiled.ok
        ? {
            durationInFrames: compiled.timeline.durationInFrames,
            fps: compiled.timeline.fps,
            width: compiled.timeline.width,
            height: compiled.timeline.height,
            scenes: compiled.timeline.scenes.length,
            captions: compiled.timeline.captions.length,
            audio: compiled.timeline.audio.length,
          }
        : null,
      missingAssets: parsed.spec && compiled.ok ? missingAssetsFor(parsed.spec) : [],
    };
  },
  assets: async () => ({ assets: allAssets(), references: {} as Record<string, string[]> }),
  uploadAsset: async (name: string, file: File, overwrite = false) => {
    const safe = name.replace(/[^A-Za-z0-9._-]+/g, "-");
    const path = `assets/uploads/${safe}`;
    if (uploaded.has(path) && !overwrite) throw new ApiError("ASSET_EXISTS", `素材已存在: ${path}`, 409);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const extIndex = safe.lastIndexOf(".");
    const ext = extIndex >= 0 ? safe.slice(extIndex) : "";
    const mime = file.type || assetMime(ext);
    const blob = new Blob([bytes], { type: mime });
    const url = typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? URL.createObjectURL(blob) : `data:${mime};base64,${base64FromBytes(bytes)}`;
    const record: AssetRecord = {
      path,
      name: safe,
      kind: assetKind(ext),
      bytes: bytes.length,
      mtimeMs: Date.now(),
      mime,
      meta: {},
    };
    uploaded.set(path, { record, url });
    return { asset: record, svgImport: null, assets: allAssets(), references: {} as Record<string, string[]> };
  },
  waveform: async (path: string, bins = 320) => {
    const url = mediaUrl(path);
    const AudioCtor = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ??
      (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor || !url.startsWith("/") && !url.startsWith("blob:") && !url.startsWith("data:")) throw new ApiError("CAPABILITY_UNAVAILABLE", "当前环境无法解码音频波形", 501);
    const response = await fetch(url);
    if (!response.ok) throw new ApiError("NOT_FOUND", `无法读取音频: ${path}`, 404);
    const data = await response.arrayBuffer();
    const ctx = new AudioCtor();
    try {
      const audio = await ctx.decodeAudioData(data);
      const channel = audio.getChannelData(0);
      const peaks = new Array<number>(bins).fill(0);
      const stride = Math.max(1, Math.floor(channel.length / bins));
      for (let bin = 0; bin < bins; bin += 1) {
        let peak = 0;
        const start = bin * stride;
        const end = Math.min(channel.length, start + stride);
        for (let index = start; index < end; index += 1) {
          const value = Math.abs(channel[index] ?? 0);
          if (value > peak) peak = value;
        }
        peaks[bin] = Math.round(peak * 1000) / 1000;
      }
      return { peaks };
    } finally {
      if (typeof ctx.close === "function") void ctx.close();
    }
  },
  submitJob: async (spec: unknown, request: RenderRequest): Promise<{ job: RenderJob }> => {
    void spec;
    void request;
    abortRenderUnsupported();
  },
  renderPreflight: async (spec?: unknown) => {
    void spec;
    return {
      preflight: {
        ok: false,
        status: "NEEDS_SETUP" as const,
        node: "Android WebView (离线移动版)",
        browserExecutable: null,
        checks: [
          {
            id: "render-runtime",
            ok: false,
            state: "NEEDS_SETUP",
            detail: "APK 内不含 Remotion/Chromium/FFmpeg 渲染运行时；可在桌面 Studio server 渲染。离线版可打开/编辑/预览/保存工程并通过内嵌 PM Node AAR 协作。",
            source: "mobile",
          },
        ],
      },
    };
  },
  jobs: async () => ({ jobs: [] as RenderJob[] }),
  renderCache: async () => ({ assets: { referencedVersions: [] as string[], lastGc: null as { removedVersions: string[]; removedBytes: number; keptBytes: number; overCapBytes: number } | null } }),
  reclaimCache: async (pruneHistory = false) => {
    void pruneHistory;
    return { removedJobs: 0, gc: null, jobs: [] as RenderJob[] };
  },
  renderEventsUrl: () => "",
  cancelJob: async (id: string): Promise<{ job: RenderJob }> => {
    void id;
    abortRenderUnsupported();
  },
  retryJob: async (id: string): Promise<{ job: RenderJob }> => {
    void id;
    abortRenderUnsupported();
  },
  verifyJob: async (id: string): Promise<{ report: VideoVerificationReport }> => {
    void id;
    abortRenderUnsupported();
  },
  submitPreview: async (
    spec: unknown,
    options: { durationFrames?: number; width?: number; height?: number; mute?: boolean; hideCaptions?: boolean },
    outputPath?: string,
  ) => {
    void spec;
    void options;
    void outputPath;
    abortRenderUnsupported();
  },
  pmBridgeConfig: async () => ({ enabled: false, url: "", token: "", siteId: "techshort-mobile", pollWaitMs: 15000 }),
  pgEnsureProject: async (path: string) => pgEnsureProject(path),
  pgUpdateProject: async (input: { uid: string; path?: string; revision?: number; savedRevision?: number; diskHash?: string; recomputeHash?: boolean }) => {
    const identity = pgState.projects[input.uid];
    if (!identity) throw new ApiError("PROJECT_NOT_FOUND", `未知项目身份: ${input.uid}`, 404);
    if (input.path !== undefined) identity.path = normalizeProjectPath(input.path, true);
    if (input.revision !== undefined) identity.revision = input.revision;
    if (input.savedRevision !== undefined) identity.savedRevision = input.savedRevision;
    if (input.diskHash !== undefined) identity.diskHash = input.diskHash;
    if (input.recomputeHash) identity.diskHash = pgHashForPath(identity.path);
    identity.updatedAt = new Date().toISOString();
    persistPg();
    return { identity: { ...identity } };
  },
  pgCheckProjectDisk: async (uid: string) => {
    const identity = pgState.projects[uid];
    if (!identity) throw new ApiError("PROJECT_NOT_FOUND", `未知项目身份: ${uid}`, 404);
    const hash = pgHashForPath(identity.path);
    return { identity: { ...identity }, exists: hash !== null, currentHash: hash };
  },
  pgLookupProject: async (input: { uid?: string; path?: string }) => {
    let identity: PgIdentity | undefined;
    if (input.uid) identity = pgState.projects[input.uid];
    else if (input.path) {
      const path = normalizeProjectPath(input.path, false);
      identity = Object.values(pgState.projects).find((item) => item.path === path);
    }
    if (!identity) return { identity: null };
    return { identity: { ...identity, diskHash: pgHashForPath(identity.path) } };
  },
  pgGetRecord: async (collection: string, id: string) => {
    cleanExpiredRecords(collection);
    const entry = pgState.records[collection]?.[id];
    if (!entry) return { record: null };
    if (entry.expiresAtMs !== undefined && Date.now() > entry.expiresAtMs) {
      delete pgState.records[collection]?.[id];
      persistPg();
      return { record: null };
    }
    return { record: { ...entry } };
  },
  pgPutRecord: async (collection: string, id: string, value: unknown, ttlMs?: number) => {
    if (typeof id !== "string" || !id || id.length > 240 || id.includes("..") || !/^[A-Za-z0-9._:@/-]+$/.test(id)) {
      throw new ApiError("VALIDATION", "记录 id 非法", 400);
    }
    cleanExpiredRecords(collection);
    const target = (pgState.records[collection] ??= {});
    const now = Date.now();
    target[id] = {
      value,
      updatedAtMs: now,
      ...(typeof ttlMs === "number" && Number.isFinite(ttlMs) && ttlMs > 0 ? { expiresAtMs: now + ttlMs } : {}),
    };
    persistPg();
    return { ok: true as const };
  },
  pgDeleteRecord: async (collection: string, id: string) => {
    if (pgState.records[collection]?.[id]) {
      delete pgState.records[collection][id];
      persistPg();
    }
    return { ok: true as const };
  },
  pgListRecords: async (collection: string) => {
    cleanExpiredRecords(collection);
    const records = Object.entries(pgState.records[collection] ?? {}).map(([id, entry]) => ({ id, ...entry }));
    return { records };
  },
  thumbnails: async (spec: unknown, frames: number[]) => {
    void spec;
    void frames;
    throw new ApiError("CAPABILITY_UNAVAILABLE", "移动离线版不包含 Remotion 缩略图渲染；请使用桌面 Studio server。", 501);
  },
};

export function mediaUrl(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/^\/+/, "");
  const uploadedEntry = uploaded.get(normalized);
  if (uploadedEntry) return uploadedEntry.url;
  if (normalized.startsWith("assets/")) return `/${normalized.split("/").map(encodeURIComponent).join("/")}`;
  return `/__mobile_unavailable__/${normalized.split("/").map(encodeURIComponent).join("/")}`;
}
