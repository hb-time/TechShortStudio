/**
 * Studio 3.0 performance baseline: 450-frame acceptance project vs a synthetic
 * 60s / 129-element project. Records real UI timings; makes no speed claim
 * beyond the measured JSON.
 */
import { chromium, type Browser, type BrowserType, type Page } from "playwright-core";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer, type StudioServerHandle } from "../server/server";
import { analyze } from "../src/model";

const ROOT = resolve(".");
const PORT = Number(process.env.STUDIO_PERF_PORT ?? 4329);
const BASE = `http://127.0.0.1:${PORT}`;
const DOCS = resolve(ROOT, "docs/studio");
const PERF_PATH = "studio/projects/perf-60s-120.json";
const checks: string[] = [];
function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`CHECK FAILED: ${message}`);
  checks.push(message);
  console.log(`  ✓ ${message}`);
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("请先运行 npm run studio:build");
  if (!existsSync(resolve(ROOT, "examples/perf-60s-120.json"))) throw new Error("缺少 examples/perf-60s-120.json");
  mkdirSync(resolve(ROOT, "studio/projects"), { recursive: true });
  copyFileSync(resolve(ROOT, "examples/perf-60s-120.json"), resolve(ROOT, PERF_PATH));
  mkdirSync(DOCS, { recursive: true });
  let handle: StudioServerHandle | null = null;
  let browser: Browser | null = null;
  try {
    handle = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
    await handle.ready;
    const rawBrowser = process.env.STUDIO_E2E_BROWSER ?? "edge";
    const choice = rawBrowser === "chromium" || rawBrowser === "firefox" || rawBrowser === "webkit" ? rawBrowser : "edge";
    const launcher: BrowserType = choice === "firefox" ? (await import("playwright-core")).firefox : choice === "webkit" ? (await import("playwright-core")).webkit : chromium;
    const defaultEdge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
    const executablePath =
      choice === "edge" ? process.env.STUDIO_EDGE_PATH ?? (existsSync(defaultEdge) ? defaultEdge : null) : choice === "chromium" ? process.env.STUDIO_CHROMIUM_PATH ?? null : null;
    browser = await launcher.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
    const page: Page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(30000);

    const ensureProjects = async () => {
      if ((await page.locator(".left-panel").count()) === 0) {
        await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
      }
      await page.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first().click();
      await page.waitForTimeout(150);
    };
    const open = async (path: string, id: string): Promise<number> => {
      await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
      await ensureProjects();
      const card = page.locator(`[data-testid="project-card"][data-project-path="${path}"]`);
      await card.scrollIntoViewIfNeeded();
      const started = Date.now();
      await card.click();
      await page.waitForFunction(
        (expected: { path: string; id: string }) => {
          const project = document.querySelector(".topbar-project");
          return project?.getAttribute("title") === expected.path && project?.querySelector(".project-name")?.textContent?.trim() === expected.id;
        },
        { path, id },
        { timeout: 30000 },
      );
      await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
      await page.waitForTimeout(500);
      return Date.now() - started;
    };
    const zoomCycle = async (): Promise<number> => {
      const slider = page.locator(".timeline-toolbar input[type=range]");
      const started = Date.now();
      for (const value of ["1", "16", "8", "4"]) {
        await slider.fill(value);
        await page.waitForTimeout(120);
      }
      return Date.now() - started;
    };
    const save = async (): Promise<number> => {
      const started = Date.now();
      await page.keyboard.press("Control+s");
      await page.waitForFunction(() => document.querySelector('[data-testid="statusbar"]')?.getAttribute("data-dirty") === "false", undefined, { timeout: 15000 });
      return Date.now() - started;
    };

    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    const baselineOpen = await open("examples/studio-3-0-acceptance.json", "studio-3-0-acceptance");
    const baselineZoom = await zoomCycle();
    check(baselineOpen < 20000 && baselineZoom < 5000, `baseline 450f open/zoom times measured (${baselineOpen}/${baselineZoom} ms)`);

    const largeOpen = await open(PERF_PATH, "perf-60s-120");
    check(largeOpen < 30000, `60s / 129 element project opens (${largeOpen} ms)`);
    const largeZoom = await zoomCycle();
    check(largeZoom < 8000, `timeline zoom cycle stays responsive (${largeZoom} ms)`);

    const boxes = page.locator('.el-box[data-element-id^="perf-"]');
    const count = await boxes.count();
    check(count >= 20, `large project renders at least 20 canvas boxes (${count})`);
    const selectStarted = Date.now();
    const first = boxes.first();
    await first.click({ position: { x: 8, y: 8 } });
    for (let index = 1; index < 12; index += 1) {
      await boxes.nth(index).click({ position: { x: 8, y: 8 }, modifiers: ["Shift"] });
    }
    const selectMs = Date.now() - selectStarted;
    check((await page.locator(".el-box.is-selected").count()) === 12, "12-element multi-select works on the large project");
    check(selectMs < 6000, `12-element multi-select measured (${selectMs} ms)`);

    const box = await first.boundingBox();
    check(Boolean(box), "large-project element is visible");
    const dragStarted = Date.now();
    await page.mouse.move(box!.x + 8, box!.y + 8);
    await page.mouse.down();
    await page.mouse.move(box!.x + 28, box!.y + 8, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(250);
    const dragMs = Date.now() - dragStarted;
    check(dragMs < 3000, `multi-element drag measured (${dragMs} ms)`);

    const largeSave = await save();
    check(largeSave < 10000, `dirty 60s project save measured (${largeSave} ms)`);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);

    const playStarted = Date.now();
    const frameBefore = Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
    await page.locator('[data-testid="play-toggle"]').click();
    await page.waitForTimeout(3000);
    await page.locator('[data-testid="play-toggle"]').click();
    await page.waitForTimeout(200);
    const frameAfter = Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
    const elapsed = Date.now() - playStarted;
    const fps = (frameAfter - frameBefore) / (elapsed / 1000);
    check(frameAfter - frameBefore > 20, `3s playback advanced frames (${frameBefore} → ${frameAfter} in ${elapsed} ms, ~${fps.toFixed(1)} fps)`);
    check(fps > 12, `measured effective playback fps (${fps.toFixed(1)})`);

    await page.screenshot({ path: resolve(DOCS, "09-perf-60s-129-elements-1366.png") });
    const perfSpec = JSON.parse(readFileSync(resolve(ROOT, "examples/perf-60s-120.json"), "utf8"));
    analyze(perfSpec);
    const analyzeStarted = Date.now();
    for (let index = 0; index < 10; index += 1) analyze(perfSpec);
    const avoidedAnalysisMs = (Date.now() - analyzeStarted) / 10;
    const summary = {
      ranAt: new Date().toISOString(),
      browser: choice,
      browserVersion: browser.version(),
      project: { path: PERF_PATH, frames: 1800, seconds: 60, elements: 129 },
      optimization: {
        change: "openProject consumes server-returned timeline/diagnostics/lint/missingAssets instead of re-running schema parse + compileSpec + lintDesign + missing-asset scan",
        avoidedClientAnalysisMs: Number(avoidedAnalysisMs.toFixed(2)),
      },
      baseline: { path: "examples/studio-3-0-acceptance.json", frames: 450, elements: 9, openMs: baselineOpen, zoomMs: baselineZoom },
      large: { openMs: largeOpen, zoomMs: largeZoom, selectMs, dragMs, saveMs: largeSave, playbackFrames: frameAfter - frameBefore, playbackElapsedMs: elapsed, effectiveFps: Number(fps.toFixed(2)) },
      checks: checks.length + 1,
      checkNames: checks,
    };
    writeFileSync(resolve(DOCS, "perf-studio30.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    check(true, "performance summary written docs/studio/perf-studio30.json");
    console.log(`[perf] PASSED ${checks.length} checks`);
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (handle) await handle.close().catch(() => undefined);
    rmSync(resolve(ROOT, PERF_PATH), { force: true });
    rmSync(resolve(ROOT, "studio/recovery", "perf-60s-120.json"), { force: true });
  }
}

main().catch((error) => {
  console.error(`[perf] FAILED after ${checks.length} checks`);
  console.error(`[perf] ERROR: ${error instanceof Error ? error.stack : String(error)}`);
  process.exit(1);
});
