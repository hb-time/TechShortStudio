/**
 * Real local render-environment preflight.
 *
 * Distinguishes READY / NEEDS_SETUP / BLOCKED from actual checks: ffmpeg and
 * ffprobe versions, output-directory write, Node network interfaces, resources,
 * and a real headless browser launch (not just existsSync on the executable).
 */
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { resolveBrowserExecutable } from "../../src/renderEnvironment";

export { resolveBrowserExecutable } from "../../src/renderEnvironment";

export type PreflightStatus = "READY" | "NEEDS_SETUP" | "BLOCKED";
export type PreflightState = "ok" | "missing" | "auto" | "failed";

export interface PreflightCheck {
  id: "ffmpeg" | "ffprobe" | "network" | "output" | "resources" | "browser";
  ok: boolean;
  state: PreflightState;
  detail: string;
  source: string;
}

export interface RenderPreflight {
  ok: boolean;
  status: PreflightStatus;
  node: string;
  browserExecutable: string | null;
  checks: PreflightCheck[];
  checkedAt: string;
}

export interface PreflightDeps {
  root?: string;
  env?: NodeJS.ProcessEnv;
  exists?: (path: string) => boolean;
  spawn?: typeof spawnSync;
  launchBrowser?: (executablePath: string | null) => Promise<{ version: () => string }>;
  network?: () => NodeJS.Dict<import("node:os").NetworkInterfaceInfo[]>;
  now?: () => Date;
}

function versionCheck(id: "ffmpeg" | "ffprobe", spawn: typeof spawnSync): PreflightCheck {
  const result = spawn(id, ["-version"], { encoding: "utf8" });
  const firstLine = `${result.stdout ?? ""}${result.stderr ?? ""}`.split("\n")[0]?.trim() ?? "";
  if (result.error || result.status !== 0) {
    return { id, ok: false, state: "missing", detail: result.error ? result.error.message : firstLine || `exit ${result.status ?? "unknown"}`, source: "PATH" };
  }
  return { id, ok: true, state: "ok", detail: firstLine || `${id} available`, source: "PATH" };
}

async function browserCheck(
  env: NodeJS.ProcessEnv,
  launchBrowser: (path: string | null) => Promise<{ version: () => string }>,
  exists: (path: string) => boolean,
): Promise<{ check: PreflightCheck; path: string | null }> {
  const explicit = resolveBrowserExecutable(env);
  const candidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  const local = explicit ?? candidates.find((candidate) => exists(candidate)) ?? null;
  if (explicit && !exists(explicit)) {
    return {
      check: { id: "browser", ok: false, state: "missing", detail: `浏览器文件不存在: ${explicit}`, source: "STUDIO_BROWSER_EXECUTABLE" },
      path: explicit,
    };
  }
  try {
    const browser = await launchBrowser(local);
    const version = browser.version();
    await (browser as unknown as { close?: () => Promise<void> }).close?.();
    return {
      check: {
        id: "browser",
        ok: true,
        state: "ok",
        detail: local ? `实际启动 ${version}（${local}）` : `实际启动 Playwright Chromium ${version}（未固定路径）`,
        source: explicit ? "STUDIO_BROWSER_EXECUTABLE" : local ? "local browser candidate" : "Playwright Chromium",
      },
      path: local,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    if (explicit || local) {
      return {
        check: { id: "browser", ok: false, state: "failed", detail: `无法启动 ${local}: ${reason}`, source: explicit ? "STUDIO_BROWSER_EXECUTABLE" : "local browser candidate" },
        path: local,
      };
    }
    return {
      check: {
        id: "browser",
        ok: false,
        state: "auto",
        detail: `未找到可启动的浏览器: ${reason}；Remotion 自动下载需网络与写权限，未验证前不得视为成功`,
        source: "REMOTION_BROWSER_EXECUTABLE / auto-download",
      },
      path: null,
    };
  }
}

async function defaultLaunch(executablePath: string | null): Promise<{ version: () => string }> {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  return browser;
}

export async function runRenderPreflight(deps: PreflightDeps = {}): Promise<RenderPreflight> {
  const env = deps.env ?? process.env;
  const exists = deps.exists ?? existsSync;
  const spawn = deps.spawn ?? spawnSync;
  const root = deps.root ?? resolve(".");
  const now = deps.now ?? (() => new Date());

  const interfaces = (deps.network ?? networkInterfaces)();
  const usableInterfaces = Object.entries(interfaces).filter(([, values]) => values?.some((item) => item && !item.internal) || values?.length);
  const checks: PreflightCheck[] = [
    { id: "network", ok: usableInterfaces.length > 0, state: usableInterfaces.length > 0 ? "ok" : "failed", detail: `检测到 ${usableInterfaces.length} 个网络接口`, source: "node:os.networkInterfaces" },
    versionCheck("ffmpeg", spawn),
    versionCheck("ffprobe", spawn),
  ];

  const exportDir = resolve(root, "studio/exports");
  let writable: boolean;
  try {
    mkdirSync(exportDir, { recursive: true });
    const probe = resolve(exportDir, ".preflight-write-test");
    writeFileSync(probe, "ok", "utf8");
    writable = statSync(probe).size > 0;
    rmSync(probe, { force: true });
  } catch {
    writable = false;
  }
  checks.push({
    id: "output",
    ok: writable,
    state: writable ? "ok" : "failed",
    detail: writable ? `可写: ${exportDir}` : `输出目录不可写: ${exportDir}`,
    source: "studio/exports",
  });

  const resourcesDir = resolve(root, "public/assets");
  const resourcesOk = exists(resourcesDir);
  checks.push({
    id: "resources",
    ok: resourcesOk,
    state: resourcesOk ? "ok" : "missing",
    detail: resourcesOk ? `资源目录存在: ${resourcesDir}` : `缺少资源目录 public/assets`,
    source: "public/assets",
  });

  const browser = await browserCheck(env, deps.launchBrowser ?? defaultLaunch, exists);
  checks.push(browser.check);

  const required = checks.filter((check) => check.id !== "browser");
  const status: PreflightStatus = required.some((check) => !check.ok) ? "BLOCKED" : browser.check.ok ? "READY" : "NEEDS_SETUP";
  return {
    ok: status === "READY",
    status,
    node: process.version,
    browserExecutable: browser.path,
    checks,
    checkedAt: now().toISOString(),
  };
}
