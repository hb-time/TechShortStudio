import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { compileSpec } from "../../src/compiler/compile";
import { lintDesign } from "../../src/compiler/designLint";
import type { Timeline } from "../../src/compiler/timeline";
import { scaffoldSpec } from "../../src/prepare/scaffold";
import { formatDiagnostics, type Diagnostic } from "../../src/schema/diagnostics";
import { VideoSpecSchema, type VideoSpec } from "../../src/schema/spec";
import { SCHEMA_VERSION, SUPPORTED_SCHEMA_VERSIONS } from "../../src/schema/common";
import { runProcessAsync, runProcessBufferAsync } from "./process";
import { resolveInside, safeAssetName, StudioError } from "./security";

export type ProjectSource = "example" | "studio";

export interface ProjectSummary {
  path: string;
  id: string;
  source: ProjectSource;
  topic: string;
  template: string;
  themeId: string;
  width: number;
  height: number;
  fps: number;
  sceneCount: number;
  durationFrames: number;
  durationSec: number;
  mtimeMs: number;
}

export interface MissingAsset {
  assetId: string;
  localPath: string;
  usedBy: string[];
}

export interface OpenProjectResult {
  ok: boolean;
  path: string;
  source: ProjectSource;
  raw: unknown;
  spec: VideoSpec | null;
  originalSchemaVersion?: string;
  needsMigration?: boolean;
  schemaDiagnostics: Diagnostic[];
  diagnostics: Diagnostic[];
  lint: ReturnType<typeof lintDesign>;
  timeline: Timeline | null;
  missingAssets: MissingAsset[];
  recovery: { spec: unknown; savedAt: string } | null;
}

export interface SnapshotInfo {
  file: string;
  savedAt: string;
  bytes: number;
  id: string;
}

const PROJECT_PREFIXES = ["examples", "studio/projects", "studio/exports/previews"];
const WRITE_PREFIXES = ["studio/projects", "examples", "studio/exports"];
const MAX_SNAPSHOTS = 30;

export function studioPaths(root: string) {
  return {
    root,
    publicDir: resolve(root, "public"),
    projectsDir: resolve(root, "studio/projects"),
    snapshotsDir: resolve(root, "studio/snapshots"),
    recoveryDir: resolve(root, "studio/recovery"),
    rendersDir: resolve(root, "studio/renders"),
    thumbsDir: resolve(root, "studio/cache/thumbs"),
    exportsDir: resolve(root, "studio/exports"),
    outDir: resolve(root, "out"),
  };
}

function slug(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned : "project";
}

function isProjectJson(relPath: string): boolean {
  return relPath.endsWith(".json") && relPath.split("/").length >= 2;
}

function walkJson(dir: string, root: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "derived") continue;
      walkJson(full, root, out);
    } else if (entry.isFile() && entry.name.endsWith(".json")) {
      out.push(relative(root, full).replace(/\\/g, "/"));
    }
  }
}

interface CachedProjectEntry {
  mtimeMs: number;
  size: number;
  summary: ProjectSummary | null;
}

const projectSummaryCache = new Map<string, CachedProjectEntry>();

export function clearProjectSummaryCache(): void {
  projectSummaryCache.clear();
}

export function listProjects(root: string): ProjectSummary[] {
  const files: string[] = [];
  walkJson(resolve(root, "examples"), root, files);
  walkJson(resolve(root, "studio/projects"), root, files);
  const summaries: ProjectSummary[] = [];
  for (const rel of files.filter(isProjectJson)) {
    const abs = resolve(root, rel);
    try {
      const stat = statSync(abs);
      const cached = projectSummaryCache.get(abs);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        if (cached.summary) summaries.push(cached.summary);
        continue;
      }
      const raw = JSON.parse(readFileSync(abs, "utf8")) as Record<string, unknown>;
      if (!SUPPORTED_SCHEMA_VERSIONS.includes(raw.schemaVersion as (typeof SUPPORTED_SCHEMA_VERSIONS)[number])) {
        projectSummaryCache.set(abs, { mtimeMs: stat.mtimeMs, size: stat.size, summary: null });
        continue;
      }
      const compiled = compileSpec(raw);
      const output = (raw.output ?? {}) as Record<string, unknown>;
      const summary: ProjectSummary = {
        path: rel,
        id: typeof raw.id === "string" ? raw.id : rel,
        source: rel.startsWith("examples/") ? "example" : "studio",
        topic: typeof raw.topic === "string" ? raw.topic : rel,
        template: typeof raw.template === "string" ? raw.template : "?",
        themeId: typeof raw.themeId === "string" ? raw.themeId : "?",
        width: typeof output.width === "number" ? output.width : 1080,
        height: typeof output.height === "number" ? output.height : 1920,
        fps: typeof output.fps === "number" ? output.fps : 30,
        sceneCount: Array.isArray(raw.scenes) ? raw.scenes.length : 0,
        durationFrames: compiled.ok ? compiled.timeline.durationInFrames : 0,
        durationSec: compiled.ok ? compiled.timeline.stats.durationSec : 0,
        mtimeMs: stat.mtimeMs,
      };
      projectSummaryCache.set(abs, { mtimeMs: stat.mtimeMs, size: stat.size, summary });
      summaries.push(summary);
    } catch {
      // Unparseable files are skipped in the list; opening them reports the error.
    }
  }
  return summaries.sort((a, b) => a.path.localeCompare(b.path));
}

export function missingAssetsFor(root: string, spec: VideoSpec): MissingAsset[] {
  const publicDir = resolve(root, "public");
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
    if (!existsSync(resolve(publicDir, asset.localPath))) {
      missing.push({ assetId: asset.id, localPath: asset.localPath, usedBy: usage.get(asset.id) ?? [] });
    }
  }
  return missing;
}

function normalizePathForRead(root: string, input: string): string {
  const abs = resolveInside({ root, input, allowedPrefixes: PROJECT_PREFIXES, mustExist: true });
  return relative(root, abs).replace(/\\/g, "/");
}

export function openProject(root: string, inputPath: string): OpenProjectResult {
  const rel = normalizePathForRead(root, inputPath);
  const abs = resolve(root, rel);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(abs, "utf8"));
  } catch (error) {
    throw new StudioError(422, "JSON_PARSE", `无法解析 ${rel} 的 JSON: ${(error as Error).message}`);
  }
  const parsed = VideoSpecSchema.safeParse(raw);
  const schemaDiagnostics: Diagnostic[] = parsed.success
    ? []
    : parsed.error.issues.map((issue) => ({
        severity: "error" as const,
        code: "SCHEMA",
        message: issue.message,
        path: issue.path.map(String).join(".") || "(root)",
      }));
  const compiled = compileSpec(raw);
  const diagnostics = compiled.ok ? [] : compiled.diagnostics;
  const lint = lintDesign(raw);
  const recovery = readRecovery(root, typeof (raw as { id?: unknown }).id === "string" ? (raw as { id: string }).id : undefined);
  const originalSchemaVersion = parsed.success ? parsed.data.schemaVersion : undefined;
  const needsMigration = parsed.success && parsed.data.schemaVersion !== SCHEMA_VERSION;
  return {
    ok: compiled.ok && parsed.success,
    path: rel,
    source: rel.startsWith("examples/") ? "example" : "studio",
    raw,
    spec: parsed.success ? parsed.data : null,
    originalSchemaVersion,
    needsMigration,
    schemaDiagnostics,
    diagnostics,
    lint,
    timeline: compiled.ok ? compiled.timeline : null,
    missingAssets: parsed.success && compiled.ok ? missingAssetsFor(root, parsed.data) : [],
    recovery,
  };
}

function writeSnapshot(root: string, id: string, content: string): void {
  const dir = resolve(studioPaths(root).snapshotsDir, slug(id));
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  let file = join(dir, `${stamp}.json`);
  let n = 1;
  while (existsSync(file)) {
    file = join(dir, `${stamp}-${n}.json`);
    n += 1;
  }
  writeFileSync(file, content, "utf8");
  const snapshots = readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => ({ name, mtime: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  for (const stale of snapshots.slice(MAX_SNAPSHOTS)) {
    rmSync(join(dir, stale.name), { force: true });
  }
}

export function listSnapshots(root: string, id: string): SnapshotInfo[] {
  const dir = resolve(studioPaths(root).snapshotsDir, slug(id));
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      const full = join(dir, name);
      const stat = statSync(full);
      return { file: name, savedAt: new Date(stat.mtimeMs).toISOString(), bytes: stat.size, id };
    })
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export function createSnapshot(root: string, id: string, spec: unknown): { snapshot: SnapshotInfo | null; snapshots: SnapshotInfo[] } {
  if (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) {
    throw new StudioError(400, "ID", "非法项目 id");
  }
  const parsed = VideoSpecSchema.safeParse(spec);
  if (!parsed.success) {
    throw new StudioError(422, "SCHEMA_INVALID", "spec 未通过 schema 校验，无法创建快照");
  }
  const snapshotId = parsed.data.id;
  if (snapshotId !== id) {
    throw new StudioError(400, "ID_MISMATCH", "spec.id 与快照 id 不一致");
  }
  writeSnapshot(root, id, `${JSON.stringify(parsed.data, null, 2)}\n`);
  const snapshots = listSnapshots(root, id);
  return { snapshot: snapshots[0] ?? null, snapshots };
}

export function restoreSnapshot(root: string, id: string, file: string): { path: string } {
  const dir = resolve(studioPaths(root).snapshotsDir, slug(id));
  const safeFile = safeSnapshotFile(file);
  const source = join(dir, safeFile);
  if (!existsSync(source)) throw new StudioError(404, "SNAPSHOT_NOT_FOUND", `快照不存在: ${file}`);
  const raw = readFileSync(source, "utf8");
  try {
    JSON.parse(raw);
  } catch {
    throw new StudioError(422, "SNAPSHOT_BROKEN", "快照内容不是合法 JSON");
  }
  const target = resolve(studioPaths(root).projectsDir, `${slug(id)}.json`);
  mkdirSync(dirname(target), { recursive: true });
  if (existsSync(target)) writeSnapshot(root, id, readFileSync(target, "utf8"));
  writeFileSync(target, raw, "utf8");
  return { path: relative(root, target).replace(/\\/g, "/") };
}

function safeSnapshotFile(file: string): string {
  if (!/^[A-Za-z0-9._-]+\.json$/.test(file)) {
    throw new StudioError(400, "SNAPSHOT_NAME", `非法快照文件名: ${file}`);
  }
  return file;
}

export interface SaveResult {
  path: string;
  bytes: number;
  bytesWritten: number;
  snapshot: string | null;
  normalizedSpec: VideoSpec;
  diagnostics: Diagnostic[];
}

export function saveProject(
  root: string,
  params: { path: string; spec: unknown; confirmOverwriteExamples?: boolean; note?: string },
): SaveResult {
  const rel = (() => {
    const abs = resolveInside({
      root,
      input: params.path,
      allowedPrefixes: WRITE_PREFIXES,
    });
    return relative(root, abs).replace(/\\/g, "/");
  })();
  const abs = resolve(root, rel);
  const isExample = rel.startsWith("examples/");
  if (isExample && params.confirmOverwriteExamples !== true) {
    throw new StudioError(
      409,
      "CONFIRM_OVERWRITE",
      "这是 examples/ 下的示例文件；显式确认（confirmOverwriteExamples）后才会覆盖。",
    );
  }
  const parsed = VideoSpecSchema.safeParse(params.spec);
  if (!parsed.success) {
    throw new StudioError(
      422,
      "SCHEMA_INVALID",
      formatDiagnostics(
        parsed.error.issues.map((issue) => ({
          severity: "error" as const,
          code: "SCHEMA",
          message: issue.message,
          path: issue.path.map(String).join("."),
        })),
      ),
    );
  }
  const normalized = parsed.data;
  const compiled = compileSpec(normalized);
  const diagnostics = compiled.ok ? [] : compiled.diagnostics;
  const output = `${JSON.stringify(normalized, null, 2)}\n`;
  mkdirSync(dirname(abs), { recursive: true });
  let snapshot: string | null = null;
  if (existsSync(abs)) {
    const existing = readFileSync(abs, "utf8");
    writeSnapshot(root, normalized.id, existing);
    snapshot = listSnapshots(root, normalized.id)[0]?.file ?? null;
  }
  const tmp = `${abs}.tmp-${process.pid}`;
  writeFileSync(tmp, output, "utf8");
  renameSync(tmp, abs);
  clearRecovery(root, normalized.id);
  return {
    path: rel,
    bytes: output.length,
    bytesWritten: output.length,
    snapshot,
    normalizedSpec: normalized,
    diagnostics,
  };
}

export function createProject(
  root: string,
  params: { id: string; template: string; topic?: string; themeId?: string },
): SaveResult {
  const paths = studioPaths(root);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(params.id)) {
    throw new StudioError(400, "PROJECT_ID", "项目 id 只能包含字母、数字、点、下划线和短横线，且以字母或数字开头");
  }
  const target = resolve(paths.projectsDir, `${params.id}.json`);
  if (existsSync(target)) {
    throw new StudioError(409, "PROJECT_EXISTS", `项目 studio/projects/${params.id}.json 已存在`);
  }
  const spec = scaffoldSpec({
    id: params.id,
    template: params.template as Parameters<typeof scaffoldSpec>[0]["template"],
    topic: params.topic,
    themeId: params.themeId as Parameters<typeof scaffoldSpec>[0]["themeId"],
  });
  return saveProject(root, { path: `studio/projects/${params.id}.json`, spec });
}

export function duplicateProject(root: string, params: { from: string; newId: string }): SaveResult {
  const opened = openProject(root, params.from);
  if (!opened.spec) throw new StudioError(422, "SCHEMA_INVALID", "源项目未通过 schema 校验，无法复制");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(params.newId)) {
    throw new StudioError(400, "PROJECT_ID", "新项目 id 不合法");
  }
  const copy = { ...opened.spec, id: params.newId };
  return saveProject(root, { path: `studio/projects/${params.newId}.json`, spec: copy });
}

export function readRecovery(root: string, id: string | undefined): { spec: unknown; savedAt: string } | null {
  if (!id) return null;
  const file = resolve(studioPaths(root).recoveryDir, `${slug(id)}.json`);
  if (!existsSync(file)) return null;
  try {
    const payload = JSON.parse(readFileSync(file, "utf8")) as { savedAt: string; spec: unknown };
    return { spec: payload.spec, savedAt: payload.savedAt };
  } catch {
    return null;
  }
}

export function writeRecovery(root: string, id: string, spec: unknown): { savedAt: string } {
  const dir = studioPaths(root).recoveryDir;
  mkdirSync(dir, { recursive: true });
  const savedAt = new Date().toISOString();
  writeFileSync(resolve(dir, `${slug(id)}.json`), JSON.stringify({ savedAt, spec }), "utf8");
  return { savedAt };
}

export function clearRecovery(root: string, id: string): void {
  const file = resolve(studioPaths(root).recoveryDir, `${slug(id)}.json`);
  if (existsSync(file)) rmSync(file, { force: true });
}

export interface AssetRecord {
  path: string;
  name: string;
  kind: "image" | "audio" | "video" | "font" | "data" | "caption" | "other";
  bytes: number;
  mtimeMs: number;
  mime: string;
  meta: Record<string, unknown>;
}

const MIME: Record<string, string> = {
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

export function mimeFor(ext: string): string {
  return MIME[ext.toLowerCase()] ?? "application/octet-stream";
}

export function assetKind(ext: string): AssetRecord["kind"] {
  if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(ext)) return "image";
  if ([".mp3", ".wav", ".m4a", ".ogg"].includes(ext)) return "audio";
  if ([".mp4", ".webm"].includes(ext)) return "video";
  if ([".ttf", ".otf", ".woff2"].includes(ext)) return "font";
  if (ext === ".json" || ext === ".csv") return "data";
  if (ext === ".srt" || ext === ".vtt") return "caption";
  return "other";
}

interface CachedAssetMeta {
  mtimeMs: number;
  size: number;
  meta: Record<string, unknown>;
}

interface CachedProjectRefs {
  mtimeMs: number;
  size: number;
  paths: string[];
}

const assetMetaCache = new Map<string, CachedAssetMeta>();
const projectRefsCache = new Map<string, CachedProjectRefs>();

export function clearAssetMetaCache(): void {
  assetMetaCache.clear();
  projectRefsCache.clear();
}

function parseAudioProbeJson(out: string): { durationSec: number | null; sampleRate: number | null; channels: number | null } {
  const data = JSON.parse(out) as {
    format?: { duration?: string };
    streams?: { sample_rate?: string; channels?: number }[];
  };
  return {
    durationSec: data.format?.duration ? Number(data.format.duration) : null,
    sampleRate: data.streams?.[0]?.sample_rate ? Number(data.streams[0].sample_rate) : null,
    channels: data.streams?.[0]?.channels ?? null,
  };
}

function parseSvgMeta(file: string): Record<string, unknown> {
  try {
    const text = readFileSync(file, "utf8");
    const svg = /<svg[^>]*>/i.exec(text)?.[0] ?? "";
    const width = /width="([\d.]+)/.exec(svg)?.[1];
    const height = /height="([\d.]+)/.exec(svg)?.[1];
    const viewBox = /viewBox="([^"]+)"/.exec(svg)?.[1];
    return {
      width: width ? Number(width) : null,
      height: height ? Number(height) : null,
      viewBox: viewBox ?? null,
    };
  } catch {
    return {};
  }
}

function parseImageProbeJson(out: string): Record<string, unknown> {
  const data = JSON.parse(out) as { streams?: { width?: number; height?: number }[] };
  return { width: data.streams?.[0]?.width ?? null, height: data.streams?.[0]?.height ?? null };
}

export function probeAudioDuration(file: string): { durationSec: number | null; sampleRate: number | null; channels: number | null } {
  try {
    const out = execFileSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration:stream=sample_rate,channels", "-of", "json", file],
      { encoding: "utf8", timeout: 15000 },
    );
    return parseAudioProbeJson(out);
  } catch {
    return { durationSec: null, sampleRate: null, channels: null };
  }
}

export async function probeAudioDurationAsync(
  file: string,
): Promise<{ durationSec: number | null; sampleRate: number | null; channels: number | null }> {
  try {
    const res = await runProcessAsync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration:stream=sample_rate,channels", "-of", "json", file],
      { timeoutMs: 15_000 },
    );
    if (res.code !== 0) return { durationSec: null, sampleRate: null, channels: null };
    return parseAudioProbeJson(res.stdout);
  } catch {
    return { durationSec: null, sampleRate: null, channels: null };
  }
}

export function probeImageMeta(file: string, ext: string): Record<string, unknown> {
  if (ext === ".svg") return parseSvgMeta(file);
  try {
    const out = execFileSync(
      "ffprobe",
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", file],
      { encoding: "utf8", timeout: 15000 },
    );
    return parseImageProbeJson(out);
  } catch {
    return {};
  }
}

export async function probeImageMetaAsync(file: string, ext: string): Promise<Record<string, unknown>> {
  if (ext === ".svg") return parseSvgMeta(file);
  try {
    const res = await runProcessAsync(
      "ffprobe",
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", file],
      { timeoutMs: 15_000 },
    );
    if (res.code !== 0) return {};
    return parseImageProbeJson(res.stdout);
  } catch {
    return {};
  }
}

function walkFiles(dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
}

function collectProjectAssetReferences(root: string): Record<string, string[]> {
  const references: Record<string, string[]> = {};
  const projects: string[] = [];
  walkJson(resolve(root, "examples"), root, projects);
  walkJson(resolve(root, "studio/projects"), root, projects);
  for (const rel of projects.filter(isProjectJson)) {
    const abs = resolve(root, rel);
    try {
      const stat = statSync(abs);
      const cached = projectRefsCache.get(abs);
      let paths: string[];
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        paths = cached.paths;
      } else {
        const raw = JSON.parse(readFileSync(abs, "utf8")) as { assets?: { localPath?: string }[] };
        paths = (raw.assets ?? [])
          .map((asset) => asset.localPath)
          .filter((value): value is string => typeof value === "string");
        projectRefsCache.set(abs, { mtimeMs: stat.mtimeMs, size: stat.size, paths });
      }
      for (const localPath of paths) {
        const list = references[localPath] ?? [];
        list.push(rel);
        references[localPath] = list;
      }
    } catch {
      // skip broken projects
    }
  }
  return references;
}

export function scanAssets(root: string): { assets: AssetRecord[]; references: Record<string, string[]> } {
  const publicDir = resolve(root, "public");
  const files: string[] = [];
  walkFiles(resolve(publicDir, "assets"), files);
  const references = collectProjectAssetReferences(root);
  const assets: AssetRecord[] = files.map((full) => {
    const rel = relative(publicDir, full).replace(/\\/g, "/");
    const ext = extname(full).toLowerCase();
    const stat = statSync(full);
    const kind = assetKind(ext);
    const cached = assetMetaCache.get(full);
    let meta: Record<string, unknown>;
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      meta = cached.meta;
    } else {
      meta = kind === "audio" ? { ...probeAudioDuration(full) } : kind === "image" ? probeImageMeta(full, ext) : {};
      assetMetaCache.set(full, { mtimeMs: stat.mtimeMs, size: stat.size, meta });
    }
    return {
      path: rel,
      name: rel.split("/").pop() ?? rel,
      kind,
      bytes: stat.size,
      mtimeMs: stat.mtimeMs,
      mime: mimeFor(ext),
      meta,
    };
  });
  return { assets: assets.sort((a, b) => a.path.localeCompare(b.path)), references };
}

/** Non-blocking asset library scan with mtime+size metadata caching and bounded ffprobe concurrency. */
export async function scanAssetsAsync(
  root: string,
  options: { concurrency?: number } = {},
): Promise<{ assets: AssetRecord[]; references: Record<string, string[]> }> {
  const publicDir = resolve(root, "public");
  const files: string[] = [];
  walkFiles(resolve(publicDir, "assets"), files);
  const references = collectProjectAssetReferences(root);
  const concurrency = Math.max(1, Math.min(8, options.concurrency ?? 4));
  const assets: AssetRecord[] = new Array(files.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < files.length) {
      const index = cursor;
      cursor += 1;
      const full = files[index] as string;
      const rel = relative(publicDir, full).replace(/\\/g, "/");
      const ext = extname(full).toLowerCase();
      const stat = statSync(full);
      const kind = assetKind(ext);
      const cached = assetMetaCache.get(full);
      let meta: Record<string, unknown>;
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        meta = cached.meta;
      } else {
        meta =
          kind === "audio"
            ? { ...(await probeAudioDurationAsync(full)) }
            : kind === "image"
              ? await probeImageMetaAsync(full, ext)
              : {};
        assetMetaCache.set(full, { mtimeMs: stat.mtimeMs, size: stat.size, meta });
      }
      assets[index] = {
        path: rel,
        name: rel.split("/").pop() ?? rel,
        kind,
        bytes: stat.size,
        mtimeMs: stat.mtimeMs,
        mime: mimeFor(ext),
        meta,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, () => worker()));
  return { assets: assets.sort((a, b) => a.path.localeCompare(b.path)), references };
}

export function assertSafeSvgBytes(bytes: Buffer): void {
  const text = bytes.toString("utf8");
  if (/<script|on[a-z]+\s*=|javascript:|<foreignObject|<iframe/i.test(text)) {
    throw new StudioError(400, "SVG_UNSAFE", "SVG 包含脚本、事件属性或外部嵌入，已拒绝");
  }
}

function writeValidatedUpload(
  root: string,
  params: { name: string; bytes: Buffer; overwrite?: boolean },
): { target: string; rel: string; name: string; ext: string; kind: AssetRecord["kind"] } {
  const name = safeAssetName(params.name);
  const ext = extname(name).toLowerCase();
  if (params.bytes.length > 20 * 1024 * 1024) {
    throw new StudioError(413, "ASSET_TOO_LARGE", "单个素材不得超过 20 MB");
  }
  if (ext === ".svg") {
    assertSafeSvgBytes(params.bytes);
  }
  const dir = resolve(studioPaths(root).publicDir, "assets/uploads");
  mkdirSync(dir, { recursive: true });
  const target = resolveInside({
    root,
    input: `public/assets/uploads/${name}`,
    allowedPrefixes: ["public/assets/uploads"],
  });
  if (existsSync(target) && params.overwrite !== true) {
    throw new StudioError(409, "ASSET_EXISTS", `素材已存在: ${name}（加 overwrite 才覆盖）`);
  }
  writeFileSync(target, params.bytes);
  return { target, rel: `assets/uploads/${name}`, name, ext, kind: assetKind(ext) };
}

export function saveUploadedAsset(
  root: string,
  params: { name: string; bytes: Buffer; overwrite?: boolean },
): AssetRecord {
  const { target, rel, name, ext, kind } = writeValidatedUpload(root, params);
  const meta = kind === "audio" ? { ...probeAudioDuration(target) } : kind === "image" ? probeImageMeta(target, ext) : {};
  const stat = statSync(target);
  assetMetaCache.set(target, { mtimeMs: stat.mtimeMs, size: stat.size, meta });
  return {
    path: rel,
    name,
    kind,
    bytes: params.bytes.length,
    mtimeMs: stat.mtimeMs,
    mime: mimeFor(ext),
    meta,
  };
}

export async function saveUploadedAssetAsync(
  root: string,
  params: { name: string; bytes: Buffer; overwrite?: boolean },
): Promise<AssetRecord> {
  const { target, rel, name, ext, kind } = writeValidatedUpload(root, params);
  const meta =
    kind === "audio"
      ? { ...(await probeAudioDurationAsync(target)) }
      : kind === "image"
        ? await probeImageMetaAsync(target, ext)
        : {};
  const stat = statSync(target);
  assetMetaCache.set(target, { mtimeMs: stat.mtimeMs, size: stat.size, meta });
  return {
    path: rel,
    name,
    kind,
    bytes: params.bytes.length,
    mtimeMs: stat.mtimeMs,
    mime: mimeFor(ext),
    meta,
  };
}

const MAX_WAVEFORM_CACHE = 128;
const waveformCache = new Map<string, number[]>();

export function clearWaveformCache(): void {
  waveformCache.clear();
}

function cacheWaveform(key: string, peaks: number[]): void {
  if (waveformCache.has(key)) waveformCache.delete(key);
  waveformCache.set(key, peaks);
  if (waveformCache.size > MAX_WAVEFORM_CACHE) {
    const oldest = waveformCache.keys().next().value;
    if (oldest !== undefined) waveformCache.delete(oldest);
  }
}

function computePeaksFromPcm(pcm: Buffer, bins: number): number[] {
  const samples = Math.floor(pcm.length / 2);
  const peaks: number[] = [];
  const step = Math.max(1, Math.floor(samples / bins));
  for (let bin = 0; bin < bins; bin += 1) {
    let max = 0;
    const start = bin * step;
    for (let i = start; i < Math.min(samples, start + step); i += 1) {
      const value = Math.abs(pcm.readInt16LE(i * 2)) / 32768;
      if (value > max) max = value;
    }
    peaks.push(Math.round(max * 100) / 100);
  }
  const maxPeak = Math.max(...peaks, 0.0001);
  return peaks.map((value) => Math.round((value / maxPeak) * 100) / 100);
}

/** Normalized audio peaks (0..1) computed with ffmpeg; cached per file mtime+size. */
export function audioWaveform(root: string, input: string, bins = 320): number[] {
  const abs = resolveInside({
    root,
    input: `public/${input.replace(/^\/+/, "")}`,
    allowedPrefixes: ["public/assets"],
    mustExist: true,
  });
  const stat = statSync(abs);
  const key = `${abs}:${stat.mtimeMs}:${stat.size}:${bins}`;
  const cached = waveformCache.get(key);
  if (cached) return cached;
  const pcm = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", abs, "-ac", "1", "-ar", "4000", "-f", "s16le", "-"],
    { maxBuffer: 64 * 1024 * 1024, timeout: 30000 },
  );
  const normalized = computePeaksFromPcm(pcm, bins);
  cacheWaveform(key, normalized);
  return normalized;
}

/** Non-blocking normalized audio peaks (0..1) computed with async ffmpeg. */
export async function audioWaveformAsync(
  root: string,
  input: string,
  bins = 320,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<number[]> {
  const abs = resolveInside({
    root,
    input: `public/${input.replace(/^\/+/, "")}`,
    allowedPrefixes: ["public/assets"],
    mustExist: true,
  });
  const stat = statSync(abs);
  const key = `${abs}:${stat.mtimeMs}:${stat.size}:${bins}`;
  const cached = waveformCache.get(key);
  if (cached) return cached;
  const res = await runProcessBufferAsync(
    "ffmpeg",
    ["-v", "error", "-i", abs, "-ac", "1", "-ar", "4000", "-f", "s16le", "-"],
    { signal: options.signal, timeoutMs: options.timeoutMs ?? 30_000, maxBufferBytes: 64 * 1024 * 1024 },
  );
  if (res.code !== 0) {
    throw new StudioError(500, "WAVEFORM_FAILED", `ffmpeg 波形解码失败: ${res.stderr.toString("utf8").trim() || `exit ${res.code}`}`);
  }
  const normalized = computePeaksFromPcm(res.stdout, bins);
  cacheWaveform(key, normalized);
  return normalized;
}

/** Resolves an allowed output path for renders (out/ or studio/exports/). */
export function resolveOutputPath(root: string, input: string, ext: ".mp4" | ".png"): string {
  const rel = input.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!rel.endsWith(ext)) {
    throw new StudioError(400, "OUTPUT_EXT", `输出文件名必须以 ${ext} 结尾: ${input}`);
  }
  resolveInside({ root, input: rel, allowedPrefixes: ["out", "studio/exports"] });
  return rel;
}

export function resolveOutputAbsolute(root: string, outputRel: string): string {
  return resolveInside({
    root,
    input: outputRel,
    allowedPrefixes: ["out", "studio/exports"],
    mustExist: false,
  });
}

export function guessRole(elementId: string): string {
  return elementId;
}
