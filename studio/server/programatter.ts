import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { StudioError } from "./security";

export interface ProjectIdentity {
  uid: string;
  path: string;
  revision: number;
  savedRevision: number;
  diskHash: string | null;
  createdAt: string;
  updatedAt: string;
}

interface RecordEntry {
  value: unknown;
  updatedAtMs: number;
  expiresAtMs?: number;
}

interface ProgramatterStateFile {
  version: 1;
  projects: Record<string, ProjectIdentity>;
  records: Record<string, Record<string, RecordEntry>>;
}

export const ALLOWED_RECORD_COLLECTIONS = new Set([
  "plan",
  "transaction",
  "idempotency",
  "report",
  "draft",
  "preview",
  "session",
  "snapshot",
  "revision",
  "event",
  "approval",
]);

const PROJECT_READ_ROOTS = ["examples/", "studio/projects/", "studio/exports/previews/"];
const PROJECT_WRITE_ROOTS = ["studio/projects/", "studio/exports/"];

function statePath(root: string): string {
  return resolve(root, "studio/programatter/state.json");
}

function defaultState(): ProgramatterStateFile {
  return { version: 1, projects: {}, records: {} };
}

function loadState(root: string): ProgramatterStateFile {
  const file = statePath(root);
  if (!existsSync(file)) return defaultState();
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as ProgramatterStateFile;
    if (!parsed || parsed.version !== 1 || typeof parsed.projects !== "object" || typeof parsed.records !== "object") return defaultState();
    return parsed;
  } catch {
    return defaultState();
  }
}

function saveState(root: string, state: ProgramatterStateFile): void {
  const file = statePath(root);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  try {
    renameSync(tmp, file);
  } catch (error) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      // ignore cleanup
    }
    throw error;
  }
}

function normalizeProjectPath(root: string, input: string, writable = false): string {
  if (typeof input !== "string" || !input.trim()) throw new StudioError(400, "VALIDATION", "缺少项目路径");
  const normalized = input.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
  const abs = resolve(root, normalized);
  const rootAbs = resolve(root);
  if (!abs.startsWith(`${rootAbs}/`)) throw new StudioError(403, "PATH_FORBIDDEN", "项目路径越界");
  const allowed = writable ? PROJECT_WRITE_ROOTS : PROJECT_READ_ROOTS;
  if (!allowed.some((prefix) => normalized.startsWith(prefix)) || !normalized.endsWith(".json")) {
    throw new StudioError(403, "PATH_FORBIDDEN", `项目路径不在允许目录: ${normalized}`);
  }
  return normalized;
}

export function sha256FileSync(file: string): string | null {
  if (!existsSync(file)) return null;
  try {
    return createHash("sha256").update(readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}

function identityForPath(state: ProgramatterStateFile, root: string, path: string): ProjectIdentity | null {
  for (const project of Object.values(state.projects)) {
    if (project.path === path) return project;
  }
  void root;
  return null;
}

export function ensureProjectIdentity(root: string, inputPath: string, options: { create?: boolean } = {}): ProjectIdentity {
  const path = normalizeProjectPath(root, inputPath, false);
  const state = loadState(root);
  const existing = identityForPath(state, root, path);
  const abs = resolve(root, path);
  if (existing) {
    existing.diskHash = sha256FileSync(abs);
    existing.updatedAt = new Date().toISOString();
    saveState(root, state);
    return existing;
  }
  if (options.create === false && !existsSync(abs)) throw new StudioError(404, "PROJECT_NOT_FOUND", `项目文件不存在: ${path}`);
  if (!existsSync(abs)) throw new StudioError(404, "PROJECT_NOT_FOUND", `项目文件不存在: ${path}`);
  const now = new Date().toISOString();
  const uid = `proj_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const identity: ProjectIdentity = {
    uid,
    path,
    revision: 0,
    savedRevision: 0,
    diskHash: sha256FileSync(abs),
    createdAt: now,
    updatedAt: now,
  };
  state.projects[uid] = identity;
  saveState(root, state);
  return identity;
}

export function getProjectIdentity(root: string, ref: { uid?: string; path?: string }): ProjectIdentity | null {
  const state = loadState(root);
  if (ref.uid) {
    const item = state.projects[ref.uid];
    if (!item) return null;
    return { ...item, diskHash: sha256FileSync(resolve(root, item.path)) };
  }
  if (ref.path) {
    const normalized = normalizeProjectPath(root, ref.path, false);
    const item = identityForPath(state, root, normalized);
    if (!item) return null;
    return { ...item, diskHash: sha256FileSync(resolve(root, item.path)) };
  }
  return null;
}

export function updateProjectIdentity(
  root: string,
  uid: string,
  patch: Partial<Pick<ProjectIdentity, "path" | "revision" | "savedRevision" | "diskHash">> & { recomputeHash?: boolean },
): ProjectIdentity {
  const state = loadState(root);
  const current = state.projects[uid];
  if (!current) throw new StudioError(404, "PROJECT_NOT_FOUND", `未知项目身份: ${uid}`);
  if (patch.path !== undefined) {
    const normalized = normalizeProjectPath(root, patch.path, true);
    current.path = normalized;
  }
  if (patch.revision !== undefined) {
    if (!Number.isInteger(patch.revision) || patch.revision < 0) throw new StudioError(400, "VALIDATION", "revision 必须是非负整数");
    current.revision = patch.revision;
  }
  if (patch.savedRevision !== undefined) {
    if (!Number.isInteger(patch.savedRevision) || patch.savedRevision < 0) throw new StudioError(400, "VALIDATION", "savedRevision 必须是非负整数");
    current.savedRevision = patch.savedRevision;
  }
  if (patch.diskHash !== undefined) current.diskHash = patch.diskHash;
  if (patch.recomputeHash) current.diskHash = sha256FileSync(resolve(root, current.path));
  current.updatedAt = new Date().toISOString();
  saveState(root, state);
  return current;
}

export function checkProjectDisk(root: string, uid: string): { identity: ProjectIdentity; exists: boolean; currentHash: string | null } {
  const state = loadState(root);
  const identity = state.projects[uid];
  if (!identity) throw new StudioError(404, "PROJECT_NOT_FOUND", `未知项目身份: ${uid}`);
  const abs = resolve(root, identity.path);
  const exists = existsSync(abs);
  return { identity, exists, currentHash: exists ? sha256FileSync(abs) : null };
}

export function getRecord(root: string, collection: string, id: string): { value: unknown; updatedAtMs: number; expiresAtMs?: number } | null {
  if (!ALLOWED_RECORD_COLLECTIONS.has(collection)) throw new StudioError(400, "VALIDATION", `未知记录集合: ${collection}`);
  const state = loadState(root);
  const entry = state.records[collection]?.[id];
  if (!entry) return null;
  if (entry.expiresAtMs !== undefined && Date.now() > entry.expiresAtMs) {
    delete state.records[collection]?.[id];
    saveState(root, state);
    return null;
  }
  return entry;
}

export function putRecord(root: string, collection: string, id: string, value: unknown, ttlMs?: number): void {
  if (!ALLOWED_RECORD_COLLECTIONS.has(collection)) throw new StudioError(400, "VALIDATION", `未知记录集合: ${collection}`);
  if (typeof id !== "string" || !id || id.length > 240 || id.includes("..") || !/^[A-Za-z0-9._:@/-]+$/.test(id)) {
    throw new StudioError(400, "VALIDATION", "记录 id 非法");
  }
  const state = loadState(root);
  // Opportunistic TTL pruning in the target collection.
  const collectionRecords = state.records[collection] ?? {};
  const now = Date.now();
  for (const [key, entry] of Object.entries(collectionRecords)) {
    if (entry.expiresAtMs !== undefined && now > entry.expiresAtMs) delete collectionRecords[key];
  }
  collectionRecords[id] = {
    value,
    updatedAtMs: now,
    ...(typeof ttlMs === "number" && Number.isFinite(ttlMs) && ttlMs > 0 ? { expiresAtMs: now + ttlMs } : {}),
  };
  state.records[collection] = collectionRecords;
  saveState(root, state);
}

export function deleteRecord(root: string, collection: string, id: string): void {
  if (!ALLOWED_RECORD_COLLECTIONS.has(collection)) throw new StudioError(400, "VALIDATION", `未知记录集合: ${collection}`);
  const state = loadState(root);
  if (state.records[collection]?.[id]) {
    delete state.records[collection][id];
    saveState(root, state);
  }
}

export function listRecords(root: string, collection: string): Array<{ id: string; value: unknown; updatedAtMs: number; expiresAtMs?: number }> {
  if (!ALLOWED_RECORD_COLLECTIONS.has(collection)) throw new StudioError(400, "VALIDATION", `未知记录集合: ${collection}`);
  const state = loadState(root);
  const now = Date.now();
  const out: Array<{ id: string; value: unknown; updatedAtMs: number; expiresAtMs?: number }> = [];
  for (const [id, entry] of Object.entries(state.records[collection] ?? {})) {
    if (entry.expiresAtMs !== undefined && now > entry.expiresAtMs) continue;
    out.push({ id, ...entry });
  }
  return out;
}

export function projectFileInfo(root: string, relPath: string): { path: string; bytes: number; sha256: string | null } | null {
  const normalized = normalizeProjectPath(root, relPath, false);
  const abs = resolve(root, normalized);
  if (!existsSync(abs)) return null;
  try {
    return { path: normalized, bytes: statSync(abs).size, sha256: sha256FileSync(abs) };
  } catch {
    return null;
  }
}
