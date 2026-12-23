import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";

export class StudioError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "StudioError";
  }
}

/**
 * Resolves a user-supplied relative path inside the project root and guarantees
 * it cannot escape: rejects absolute paths, `..`, NUL bytes, symlink escapes
 * and paths outside the allowed prefixes.
 */
export function resolveInside(params: {
  root: string;
  input: string;
  allowedPrefixes: string[];
  /** When true the path must already exist (follows symlinks for the check). */
  mustExist?: boolean;
}): string {
  const { root, input, allowedPrefixes, mustExist = false } = params;
  if (typeof input !== "string" || input.length === 0) {
    throw new StudioError(400, "PATH_EMPTY", "路径不能为空");
  }
  if (input.includes("\0")) {
    throw new StudioError(400, "PATH_INVALID", "路径包含非法字符");
  }
  const normalized = input.replace(/\\/g, "/").replace(/^\.\//, "");
  if (isAbsolute(normalized) || /^[a-zA-Z]:/.test(normalized)) {
    throw new StudioError(400, "PATH_ABSOLUTE", `只允许相对路径: ${input}`);
  }
  if (normalized.split("/").some((part) => part === "..")) {
    throw new StudioError(400, "PATH_TRAVERSAL", `不允许 .. 路径: ${input}`);
  }
  const realRoot = realpathSync(root);
  const candidate = resolve(realRoot, normalized);
  const rel = relative(realRoot, candidate);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new StudioError(400, "PATH_OUTSIDE", `路径越出项目根目录: ${input}`);
  }
  const slashRel = rel.replace(/\\/g, "/");
  const allowed = allowedPrefixes.some(
    (prefix) => slashRel === prefix.replace(/\/$/, "") || slashRel.startsWith(`${prefix.replace(/\/$/, "")}/`),
  );
  if (!allowed) {
    throw new StudioError(
      400,
      "PATH_NOT_ALLOWED",
      `路径不在允许目录内（允许: ${allowedPrefixes.join(", ")}）: ${slashRel}`,
    );
  }
  if (mustExist) {
    if (!existsSync(candidate)) {
      throw new StudioError(404, "PATH_NOT_FOUND", `文件不存在: ${slashRel}`);
    }
    const real = realpathSync(candidate);
    const realRel = relative(realRoot, real);
    if (realRel.startsWith("..") || isAbsolute(realRel)) {
      throw new StudioError(400, "PATH_SYMLINK_ESCAPE", `符号链接指向项目外: ${input}`);
    }
  } else if (existsSync(candidate)) {
    // Existing targets (e.g. overwrite) must not be symlinks escaping the root.
    const real = realpathSync(candidate);
    const realRel = relative(realRoot, real);
    if (realRel.startsWith("..") || isAbsolute(realRel)) {
      throw new StudioError(400, "PATH_SYMLINK_ESCAPE", `目标是指向项目外的符号链接: ${input}`);
    }
  }
  return candidate;
}

/** Validates an inline file name for uploads (no separators or hidden tricks). */
export function safeAssetName(raw: string): string {
  const base = raw.replace(/\\/g, "/").split("/").pop() ?? "";
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(png|jpg|jpeg|svg|webp|gif|mp3|wav|m4a|ogg|ttf|otf|woff2|json|srt|vtt|mp4|webm)$/i.test(base)) {
    throw new StudioError(400, "ASSET_NAME", `不支持的素材文件名: ${raw}`);
  }
  return base;
}

export function assertJsonSize(body: string, maxBytes = 4 * 1024 * 1024): void {
  if (Buffer.byteLength(body, "utf8") > maxBytes) {
    throw new StudioError(413, "BODY_TOO_LARGE", `请求体超过 ${Math.round(maxBytes / 1024)} KB 限制`);
  }
}
