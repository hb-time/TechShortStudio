/**
 * Local render environment preflight. Separates environment limits (missing
 * ffmpeg/ffprobe/browser) from product data errors, and lets a local Chromium
 * binary be pinned via env instead of relying on Remotion's download.
 */
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

export type PreflightState = "ok" | "missing" | "auto";

export interface PreflightCheck {
  id: "ffmpeg" | "ffprobe" | "browser" | "node";
  ok: boolean;
  state: PreflightState;
  detail: string;
  /** Environment variable or auto-download source that controls this check. */
  source: string;
}

export interface RenderPreflight {
  ok: boolean;
  node: string;
  browserExecutable: string | null;
  checks: PreflightCheck[];
  checkedAt: string;
}

export interface PreflightDeps {
  env?: NodeJS.ProcessEnv;
  exists?: (path: string) => boolean;
  spawn?: typeof spawnSync;
  now?: () => Date;
}

/** Resolves an explicit local Chromium/Chrome path; Remotion download stays the fallback. */
export function resolveBrowserExecutable(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.STUDIO_BROWSER_EXECUTABLE ?? env.REMOTION_BROWSER_EXECUTABLE ?? "";
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function binaryCheck(
  id: "ffmpeg" | "ffprobe",
  deps: Required<Pick<PreflightDeps, "spawn">>,
): PreflightCheck {
  const result = deps.spawn(id, ["-version"], { encoding: "utf8" });
  const firstLine = `${result.stdout ?? ""}${result.stderr ?? ""}`.split("\n")[0]?.trim() ?? "";
  if (result.error || result.status !== 0) {
    return {
      id,
      ok: false,
      state: "missing",
      detail: result.error ? result.error.message : firstLine || `exit ${result.status ?? "unknown"}`,
      source: "PATH",
    };
  }
  return { id, ok: true, state: "ok", detail: firstLine || `${id} available`, source: "PATH" };
}

/** Runs the real preflight. Pure enough to test through injected deps. */
export function runRenderPreflight(deps: PreflightDeps = {}): RenderPreflight {
  const env = deps.env ?? process.env;
  const exists = deps.exists ?? existsSync;
  const spawn = deps.spawn ?? spawnSync;
  const now = deps.now ?? (() => new Date());
  const browserExecutable = resolveBrowserExecutable(env);
  const checks: PreflightCheck[] = [
    {
      id: "node",
      ok: true,
      state: "ok",
      detail: `Node ${process.version}`,
      source: "runtime",
    },
    binaryCheck("ffmpeg", { spawn }),
    binaryCheck("ffprobe", { spawn }),
  ];
  if (browserExecutable) {
    const present = exists(browserExecutable);
    checks.push({
      id: "browser",
      ok: present,
      state: present ? "ok" : "missing",
      detail: present ? browserExecutable : `STUDIO_BROWSER_EXECUTABLE 指向的文件不存在: ${browserExecutable}`,
      source: "STUDIO_BROWSER_EXECUTABLE / REMOTION_BROWSER_EXECUTABLE",
    });
  } else {
    checks.push({
      id: "browser",
      ok: true,
      state: "auto",
      detail: "未指定本地浏览器；Remotion 首次渲染会下载 Chrome Headless Shell（需要网络与写权限）",
      source: "Remotion auto-download",
    });
  }
  return {
    ok: checks.every((check) => check.ok),
    node: process.version,
    browserExecutable,
    checks,
    checkedAt: now().toISOString(),
  };
}
