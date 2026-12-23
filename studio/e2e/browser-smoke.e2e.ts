/**
 * TechShort Studio cross-browser smoke — opens the real workspace, loads a real
 * example project, seeks on the timeline and screenshots the rendered Player.
 *
 * Run:  STUDIO_E2E_BROWSER=edge|chromium|firefox|webkit node node_modules/tsx/dist/cli.mjs studio/e2e/browser-smoke.e2e.ts
 *        (defaults to the local Edge install; reports the actual browser version)
 */
import { chromium, firefox, webkit, type Browser, type BrowserType, type Page } from "playwright-core";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer, type StudioServerHandle } from "../server/server";

const ROOT = resolve(".");
const PORT = Number(process.env.STUDIO_SMOKE_PORT ?? 4327);
const BASE = `http://127.0.0.1:${PORT}`;
const DOCS_DIR = resolve(ROOT, "docs/studio");
type Choice = "edge" | "chromium" | "firefox" | "webkit";
const rawChoice = process.env.STUDIO_E2E_BROWSER ?? "edge";
const choice: Choice = rawChoice === "chromium" || rawChoice === "firefox" || rawChoice === "webkit" ? rawChoice : "edge";
const launcher: BrowserType = choice === "firefox" ? firefox : choice === "webkit" ? webkit : chromium;
const defaultEdge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const edgePath = process.env.STUDIO_EDGE_PATH ?? (existsSync(defaultEdge) ? defaultEdge : null);
const executablePath =
  choice === "edge" ? edgePath : choice === "chromium" ? (process.env.STUDIO_CHROMIUM_PATH ?? null) : null;
const checks: string[] = [];

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`CHECK FAILED: ${message}`);
  checks.push(message);
  console.log(`  ✓ ${message}`);
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("请先运行 npm run studio:build");
  if (executablePath && !existsSync(executablePath)) throw new Error(`Browser not found: ${executablePath}`);
  mkdirSync(DOCS_DIR, { recursive: true });
  let handle: StudioServerHandle | null = null;
  let browser: Browser | null = null;
  try {
    handle = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
    await handle.ready;
    browser = await launcher.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
    console.log(`[smoke] browser=${choice} version=${browser.version()}${executablePath ? ` path=${executablePath}` : ""}`);
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page: Page = await context.newPage();
    page.setDefaultTimeout(20000);
    const consoleIssues: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
    page.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") consoleIssues.push(`[${msg.type()}] ${msg.text()}`);
    });

    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    check(true, "project list rendered");

    const card = page.locator('[data-testid="project-card"][data-project-path="examples/rest-api.json"]');
    await card.waitFor({ state: "visible" });
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await page.waitForFunction(
      () => document.querySelector(".topbar-project")?.getAttribute("title") === "examples/rest-api.json",
      undefined,
      { timeout: 20000 },
    );
    check(true, "example project opened through the real UI");

    await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
    await page.locator('[data-testid="tl-ruler"]').waitFor({ state: "visible" });
    await page.waitForTimeout(600);
    const playerBox = await page.locator('[data-testid="player-frame"]').boundingBox();
    check(Boolean(playerBox && playerBox.width > 200 && playerBox.height > 200), "Player mount has a real size");
    check((await page.locator(".el-box").count()) >= 1, "canvas overlays render selection boxes");
    check((await page.locator('[data-testid="statusbar"]').getAttribute("data-dirty")) === "false", "opened example is clean");

    const readHead = async () => Number(await page.locator('[data-testid="statusbar"]').getAttribute("data-playhead"));
    await page.locator('[data-testid="statusbar"]').waitFor({ state: "visible" });
    const startFrame = await readHead();
    check(Number.isInteger(startFrame) && startFrame >= 0, `statusbar exposes an integer playhead (${startFrame})`);

    // Seek through the real ruler, then nudge one frame with the keyboard.
    const ppf = Number(await page.locator(".timeline-toolbar input[type=range]").inputValue());
    const ruler = page.locator('[data-testid="tl-ruler"]');
    const rulerBox = await ruler.boundingBox();
    check(Boolean(rulerBox), "timeline ruler visible");
    await page.mouse.click(rulerBox!.x + 45 * ppf, rulerBox!.y + 14);
    await page.waitForTimeout(250);
    const seeked = await readHead();
    check(seeked >= 44 && seeked <= 46, `ruler click seeks near frame 45 (${seeked})`);
    check(Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead")) === seeked, "Player frame matches the shared playhead");
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(200);
    const nudged = await readHead();
    check(nudged === seeked + 1 || nudged === seeked, `ArrowRight advances or holds at the last frame (${seeked} → ${nudged})`);

    const shot = `docs/studio/07-browser-${choice}-1366.png`;
    await page.screenshot({ path: resolve(ROOT, shot) });
    check(existsSync(resolve(ROOT, shot)), `screenshot ${shot}`);
    const allowed = choice === "webkit" ? ["AudioContext is not supported in this browser"] : [];
    const unexpected = consoleIssues.filter((issue) => !allowed.some((pattern) => issue.includes(pattern)));
    const allowedIssues = consoleIssues.filter((issue) => !unexpected.includes(issue));
    check(unexpected.length === 0, `no unexpected console errors/warnings in ${choice} (${unexpected.length})${unexpected.length ? `: ${unexpected.join(" | ").slice(0, 900)}` : ""}`);
    check(pageErrors.length === 0, `no uncaught page errors in ${choice} (${pageErrors.length})${pageErrors.length ? `: ${pageErrors.join(" | ").slice(0, 900)}` : ""}`);

    const summary = {
      browser: choice,
      version: browser.version(),
      executablePath,
      checks: checks.length,
      checkNames: checks,
      seekedFrame: seeked,
      screenshot: shot,
      consoleIssues,
      allowedConsoleIssues: allowedIssues,
      pageErrors,
      ranAt: new Date().toISOString(),
    };
    writeFileSync(resolve(DOCS_DIR, `browser-smoke-${choice}.json`), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    console.log(`[smoke] PASSED ${checks.length} checks on ${choice} ${summary.version}`);
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (handle) await handle.close().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(`[smoke] FAILED after ${checks.length} passed checks`);
  console.error(`[smoke] ERROR: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exit(1);
});
