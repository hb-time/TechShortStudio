/**
 * Immutable, content-addressed asset snapshots for render jobs.
 *
 * Assets are frozen eagerly at submit time (atomic directory build + rename),
 * never on demand. A job retry reuses the exact snapshot it was submitted
 * with, even when the live public/ tree has changed or files were deleted.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";

export interface AssetFile {
  path: string;
  size: number;
  hash: string;
}

export interface AssetManifest {
  version: string;
  files: AssetFile[];
}

interface SnapshotMarker {
  version: string;
  files: AssetFile[];
  frozenAt: string;
}

export interface AssetSnapshotStoreOptions {
  persistDir?: string;
  /** Soft cap for snapshots referenced by retained jobs; unreferenced ones are always reclaimed. */
  maxBytes?: number;
  now?: () => Date;
}

export interface AssetGcResult {
  removedVersions: string[];
  removedBytes: number;
  keptBytes: number;
  overCapBytes: number;
}

const LOCK_STALE_MS = 10 * 60 * 1000;
const LOCK_TIMEOUT_MS = 15_000;

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function dirSize(dir: string): number {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const absolute = resolve(dir, entry.name);
    if (entry.isDirectory()) total += dirSize(absolute);
    else if (entry.isFile()) total += statSync(absolute).size;
  }
  return total;
}

function writeAtomic(file: string, data: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.tmp-${randomUUID().slice(0, 8)}`;
  let renamed = false;
  try {
    writeFileSync(temp, data, "utf8");
    renameSync(temp, file);
    renamed = true;
  } finally {
    if (!renamed) {
      try {
        rmSync(temp, { force: true });
      } catch {
        // ignore cleanup failure
      }
    }
  }
}

export class AssetSnapshotStore {
  private readonly persistDir: string;
  private readonly snapshotRoot: string;
  private readonly manifestDir: string;
  private readonly lockDir: string;
  private readonly maxBytes: number;
  private readonly now: () => Date;
  private readonly verified = new Map<string, boolean>();
  private readonly corrupt = new Set<string>();

  constructor(
    private readonly root: string,
    private readonly publicDir: string,
    options: AssetSnapshotStoreOptions = {},
  ) {
    this.persistDir = options.persistDir ?? resolve(root, "studio/renders");
    this.snapshotRoot = resolve(this.persistDir, "assets");
    this.manifestDir = resolve(this.snapshotRoot, "manifests");
    this.lockDir = resolve(this.snapshotRoot, ".locks");
    this.maxBytes = Math.max(16 * 1024 * 1024, options.maxBytes ?? 2048 * 1024 * 1024);
    this.now = options.now ?? (() => new Date());
  }

  /** Whether a previously verified snapshot is known to be corrupt. */
  isCorrupt(version: string): boolean {
    return this.corrupt.has(version);
  }

  /** Content+size fingerprint of a tree; deterministic and sorted. */
  capture(publicDir = this.publicDir): AssetManifest {
    const files: AssetFile[] = [];
    const visit = (dir: string, prefix: string) => {
      if (!existsSync(dir)) return;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const absolute = resolve(dir, entry.name);
        const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) visit(absolute, relativePath);
        else if (entry.isFile()) {
          const bytes = readFileSync(absolute);
          files.push({ path: relativePath, size: bytes.length, hash: createHash("sha256").update(bytes).digest("hex") });
        }
      }
    };
    visit(publicDir, "");
    files.sort((a, b) => a.path.localeCompare(b.path));
    const version = createHash("sha256").update(JSON.stringify(files)).digest("hex").slice(0, 12);
    return { version, files };
  }

  manifestPath(version: string): string {
    return resolve(this.manifestDir, `${version}.json`);
  }

  snapshotDir(version: string): string {
    return resolve(this.snapshotRoot, version, "public");
  }

  /** Freeze the given (or freshly captured) manifest. Returns the content version. */
  freeze(manifest: AssetManifest = this.capture()): { version: string; dir: string; created: boolean } {
    const version = manifest.version;
    if (this.hasSnapshot(version)) {
      this.writeManifest(manifest);
      return { version, dir: this.snapshotDir(version), created: false };
    }
    const release = this.acquireLock(version);
    try {
      if (this.hasSnapshot(version)) {
        this.writeManifest(manifest);
        return { version, dir: this.snapshotDir(version), created: false };
      }
      const target = resolve(this.snapshotRoot, version);
      const temp = resolve(this.snapshotRoot, `.${version}.tmp-${randomUUID().slice(0, 8)}`);
      const tempPublic = resolve(temp, "public");
      rmSync(temp, { recursive: true, force: true });
      cpSync(this.publicDir, tempPublic, { recursive: true });
      const copied = this.capture(tempPublic);
      if (copied.version !== version) {
        rmSync(temp, { recursive: true, force: true });
        throw new Error(
          `素材在冻结期间发生变化（${version} → ${copied.version}）；任务未提交，请重新提交渲染。`,
        );
      }
      const marker: SnapshotMarker = { version, files: manifest.files, frozenAt: this.now().toISOString() };
      writeFileSync(resolve(temp, ".snapshot-ok"), JSON.stringify(marker), "utf8");
      rmSync(target, { recursive: true, force: true });
      renameSync(temp, target);
      this.writeManifest(manifest);
      this.verified.set(version, true);
      this.corrupt.delete(version);
      return { version, dir: this.snapshotDir(version), created: true };
    } finally {
      release();
    }
  }

  hasSnapshot(version: string): boolean {
    if (this.corrupt.has(version)) return false;
    const cached = this.verified.get(version);
    if (cached !== undefined) return cached;
    const dir = this.snapshotDir(version);
    const markerFile = resolve(this.snapshotRoot, version, ".snapshot-ok");
    if (!existsSync(dir) || !existsSync(markerFile)) {
      this.verified.set(version, false);
      return false;
    }
    let marker: SnapshotMarker | null = null;
    try {
      const raw = readFileSync(markerFile, "utf8");
      const parsed = JSON.parse(raw) as SnapshotMarker;
      if (parsed && parsed.version === version && Array.isArray(parsed.files)) marker = parsed;
    } catch {
      marker = null;
    }
    if (!marker) {
      // Legacy marker ("ok"): verify the tree against the stored manifest instead.
      const manifest = this.readManifest(version);
      if (!manifest) {
        this.verified.set(version, false);
        return false;
      }
      const current = this.capture(dir);
      const ok = current.version === version;
      this.verified.set(version, ok);
      return ok;
    }
    const manifest = this.readManifest(version);
    if (!manifest || JSON.stringify(manifest.files) !== JSON.stringify(marker.files)) {
      this.verified.set(version, false);
      return false;
    }
    for (const file of marker.files) {
      const absolute = resolve(dir, file.path);
      if (!existsSync(absolute)) {
        this.verified.set(version, false);
        return false;
      }
      try {
        if (statSync(absolute).size !== file.size) {
          this.verified.set(version, false);
          return false;
        }
      } catch {
        this.verified.set(version, false);
        return false;
      }
    }
    this.verified.set(version, true);
    return true;
  }

  /** Resolve an existing frozen snapshot or fail with an actionable message. */
  ensure(version: string): string {
    if (!this.hasSnapshot(version)) {
      throw new Error(
        `素材快照 ${version} 已不存在或被回收；为保证与历史提交一致，拒绝用当前素材重新渲染。请重新提交任务。`,
      );
    }
    return this.snapshotDir(version);
  }

  /** Whether the frozen snapshot contains a specific asset path. */
  hasFile(version: string, relativePath: string): boolean {
    if (!this.hasSnapshot(version)) return false;
    const marker = this.readMarker(version);
    const files = marker?.files ?? this.readManifest(version)?.files;
    if (!files) return false;
    const normalized = relativePath.replace(/\\/g, "/");
    return files.some((file) => file.path === normalized);
  }

  /**
   * Verifies SHA-256 hashes of specific asset paths inside a frozen snapshot
   * against the stored manifest/marker. Detects same-size corruption or tampering.
   */
  verifyFiles(version: string, relativePaths: string[]): { ok: boolean; mismatched: string[] } {
    if (!this.hasSnapshot(version)) return { ok: false, mismatched: [...relativePaths] };
    const marker = this.readMarker(version);
    const files = marker?.files ?? this.readManifest(version)?.files;
    if (!files) return { ok: false, mismatched: [...relativePaths] };
    const byPath = new Map(files.map((item) => [item.path, item]));
    const dir = this.snapshotDir(version);
    const mismatched: string[] = [];
    for (const rawPath of relativePaths) {
      const normalized = rawPath.replace(/\\/g, "/");
      const expected = byPath.get(normalized);
      if (!expected) {
        mismatched.push(normalized);
        continue;
      }
      const absolute = resolve(dir, normalized);
      try {
        const bytes = readFileSync(absolute);
        const actualHash = createHash("sha256").update(bytes).digest("hex");
        if (bytes.length !== expected.size || actualHash !== expected.hash) {
          mismatched.push(normalized);
        }
      } catch {
        mismatched.push(normalized);
      }
    }
    if (mismatched.length > 0) {
      this.verified.set(version, false);
      this.corrupt.add(version);
    }
    return { ok: mismatched.length === 0, mismatched };
  }

  private readMarker(version: string): SnapshotMarker | null {
    try {
      const parsed = JSON.parse(readFileSync(resolve(this.snapshotRoot, version, ".snapshot-ok"), "utf8")) as SnapshotMarker;
      return parsed && parsed.version === version && Array.isArray(parsed.files) ? parsed : null;
    } catch {
      return null;
    }
  }

  /** Persist reference counts derived from retained jobs (refcount file is informational). */
  syncRefcounts(versions: string[]): void {
    const counts: Record<string, { count: number; updatedAt: string }> = {};
    for (const version of versions) {
      if (!version) continue;
      const current = counts[version];
      counts[version] = { count: (current?.count ?? 0) + 1, updatedAt: this.now().toISOString() };
    }
    writeAtomic(resolve(this.snapshotRoot, "refcounts.json"), JSON.stringify({ versions: counts }, null, 2));
  }

  /** Delete unreferenced snapshots, stale temp dirs and stale locks. Referenced snapshots are never deleted. */
  gc(referenced: string[]): AssetGcResult {
    const refs = new Set(referenced.filter(Boolean));
    const removedVersions: string[] = [];
    let removedBytes = 0;
    let keptBytes = 0;
    if (existsSync(this.snapshotRoot)) {
      const now = this.now().getTime();
      for (const entry of readdirSync(this.snapshotRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        if (entry.name === "manifests" || entry.name === ".locks") continue;
        const absolute = resolve(this.snapshotRoot, entry.name);
        if (entry.name.startsWith(".") && entry.name.includes(".tmp-")) {
          if (now - statSync(absolute).mtimeMs > 60 * 60 * 1000) {
            removedBytes += dirSize(absolute);
            rmSync(absolute, { recursive: true, force: true });
          }
          continue;
        }
        if (!/^[0-9a-f]{12}$/.test(entry.name)) continue;
        if (refs.has(entry.name)) {
          keptBytes += dirSize(absolute);
          continue;
        }
        removedBytes += dirSize(absolute);
        rmSync(absolute, { recursive: true, force: true });
        removedVersions.push(entry.name);
        this.verified.delete(entry.name);
        this.corrupt.delete(entry.name);
      }
      if (existsSync(this.lockDir)) {
        for (const entry of readdirSync(this.lockDir)) {
          const absolute = resolve(this.lockDir, entry);
          try {
            if (now - statSync(absolute).mtimeMs > LOCK_STALE_MS) rmSync(absolute, { force: true });
          } catch {
            // ignore
          }
        }
      }
    }
    const overCapBytes = Math.max(0, keptBytes - this.maxBytes);
    return { removedVersions, removedBytes, keptBytes, overCapBytes };
  }

  private readManifest(version: string): AssetManifest | null {
    try {
      return JSON.parse(readFileSync(this.manifestPath(version), "utf8")) as AssetManifest;
    } catch {
      return null;
    }
  }

  private writeManifest(manifest: AssetManifest): void {
    writeAtomic(this.manifestPath(manifest.version), JSON.stringify(manifest));
  }

  private acquireLock(version: string): () => void {
    mkdirSync(this.lockDir, { recursive: true });
    const file = resolve(this.lockDir, `${version}.lock`);
    const deadline = this.now().getTime() + LOCK_TIMEOUT_MS;
    for (;;) {
      try {
        const fd = openSync(file, "wx");
        try {
          writeFileSync(file, JSON.stringify({ pid: process.pid, at: this.now().toISOString() }));
        } finally {
          closeSync(fd);
        }
        return () => {
          try {
            rmSync(file, { force: true });
          } catch {
            // ignore
          }
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        if (existsSync(file) && this.now().getTime() - statSync(file).mtimeMs > LOCK_STALE_MS) {
          rmSync(file, { force: true });
          continue;
        }
        if (this.now().getTime() >= deadline) {
          throw new Error(`素材快照锁超时：${version} 正在被其他进程冻结，请稍后重试`, { cause: error });
        }
        sleepSync(50);
      }
    }
  }
}
