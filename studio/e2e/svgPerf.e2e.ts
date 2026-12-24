/**
 * SVG Motion stress benchmark: 60s / 100+ SVG nodes / 300 property tracks.
 * Measures real Studio open, seek, playback, edit and save latency in Chromium.
 */
import { chromium, type Browser, type Page } from "playwright-core";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer, type StudioServerHandle } from "../server/server";

const ROOT = resolve(".");
const PORT = Number(process.env.STUDIO_SVG_PERF_PORT ?? 4336);
const BASE = `http://127.0.0.1:${PORT}`;
const DOCS = resolve(ROOT, "docs/studio/svg-motion");
const PROJECT_PATH = "studio/projects/svg-stress-100.json";
const PROJECT_ID = "svg-stress-100";
const checks: string[] = [];

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`CHECK FAILED: ${message}`);
  checks.push(message);
  console.log(`  ✓ ${message}`);
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("请先运行 npm run studio:build");
  if (!existsSync(resolve(ROOT, "examples/svg-stress-100.json"))) throw new Error("缺少 examples/svg-stress-100.json");
  mkdirSync(resolve(ROOT, "studio/projects"), { recursive: true });
  mkdirSync(DOCS, { recursive: true });
  copyFileSync(resolve(ROOT, "examples/svg-stress-100.json"), resolve(ROOT, PROJECT_PATH));
  let handle: StudioServerHandle | null = null;
  let browser: Browser | null = null;
  try {
    handle = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
    await handle.ready;
    const executablePath = process.env.STUDIO_CHROMIUM_PATH ?? process.env.STUDIO_BROWSER_EXECUTABLE ?? null;
    browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
    const page: Page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    page.setDefaultTimeout(30000);
    const consoleIssues: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleIssues.push(msg.text());
    });
    page.on("pageerror", (error) => pageErrors.push(error.message));

    const propsTab = async () => {
      await page.locator('.right-panel [role="tab"]').filter({ hasText: /^属性$|^Props$/ }).first().click();
      await page.waitForTimeout(120);
    };
    const jsonTab = async () => {
      await page.locator('.right-panel [role="tab"]').filter({ hasText: /^JSON$/ }).first().click();
      await page.waitForTimeout(200);
    };
    const open = async (): Promise<number> => {
      await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
      await page.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first().click();
      const card = page.locator(`[data-testid="project-card"][data-project-path="${PROJECT_PATH}"]`);
      await card.scrollIntoViewIfNeeded();
      const started = Date.now();
      await card.click();
      await page.waitForFunction(
        (expected: { path: string; id: string }) => {
          const project = document.querySelector(".topbar-project");
          return project?.getAttribute("title") === expected.path && project?.querySelector(".project-name")?.textContent?.trim() === expected.id;
        },
        { path: PROJECT_PATH, id: PROJECT_ID },
        { timeout: 30000 },
      );
      await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
      await page.waitForTimeout(500);
      return Date.now() - started;
    };
    const seek = async (frame: number): Promise<number> => {
      const ppf = Number(await page.locator(".timeline-toolbar input[type=range]").inputValue());
      const started = Date.now();
      await page.evaluate(({ x }) => {
        const lane = document.querySelector('[data-testid="tl-ruler"]') as HTMLElement | null;
        if (!lane) return;
        const rect = lane.getBoundingClientRect();
        lane.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientX: rect.left + x, clientY: rect.top + 14, bubbles: true }));
        setTimeout(() => window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })), 0);
      }, { x: frame * ppf + 0.4 });
      await page.waitForFunction((expected) => Number(document.querySelector('[data-testid="player-frame"]')?.getAttribute("data-playhead")) === expected, frame, { timeout: 15000 });
      return Date.now() - started;
    };

    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    const openMs = await open();
    check(openMs < 30000, `60s / 101-node SVG project opens (${openMs} ms)`);

    const seekTimings: number[] = [];
    for (const frame of [0, 600, 1200, 1799, 400, 900]) seekTimings.push(await seek(frame));
    const maxSeek = Math.max(...seekTimings);
    check(maxSeek < 4000, `worst seek latency measured (${maxSeek} ms; samples ${seekTimings.join("/")})`);

    const playStarted = Date.now();
    const before = Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
    await page.locator('[data-testid="play-toggle"]').click();
    await page.waitForTimeout(3000);
    await page.locator('[data-testid="play-toggle"]').click();
    await page.waitForTimeout(250);
    const after = Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
    const elapsed = Date.now() - playStarted;
    const fps = (after - before) / (elapsed / 1000);
    check(after - before > 15, `3s playback advanced frames (${before} → ${after}, ~${fps.toFixed(1)} fps)`);
    check(fps > 10, `stress playback fps measured (${fps.toFixed(2)})`);

    await propsTab();
    const row = page.locator(".tl-obj-label").filter({ hasText: "stress-stage" }).first();
    await row.scrollIntoViewIfNeeded();
    await row.click();
    await page.locator(".svg-tree").waitFor({ state: "visible" });
    await page.locator('[data-svg-node-id="stress-0"]').click();
    await seek(300);
    const editStarted = Date.now();
    await page.waitForFunction(() => Boolean(document.querySelector('[data-testid="svg-add-keyframe"]')));
    await page.evaluate(() => (document.querySelector('[data-testid="svg-add-keyframe"]') as HTMLElement | null)?.click());
    await page.waitForTimeout(200);
    const editMs = Date.now() - editStarted;
    const virtualized = await page.locator('[data-testid="svg-track-block"]').getAttribute("data-virtualized");
    const renderedTrackRows = await page.locator(".tl-svg-track-block .tl-row").count();
    check(virtualized === "true" && renderedTrackRows <= 120, `SVG tracks are virtualized (${renderedTrackRows} rows rendered for 300+ tracks)`);
    await jsonTab();
    const spec = JSON.parse(await page.locator('[data-testid="json-editor"]').inputValue());
    const element = spec.scenes[0].elements.find((item: any) => item.type === "svg");
    check((element?.tracks?.length ?? 0) >= 300, `stress project has ${element?.tracks?.length ?? 0} property tracks`);
    check(editMs < 3000, `add-keyframe edit latency measured (${editMs} ms)`);
    await propsTab();

    const saveStarted = Date.now();
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => document.querySelector('[data-testid="statusbar"]')?.getAttribute("data-dirty") === "false", undefined, { timeout: 20000 });
    const saveMs = Date.now() - saveStarted;
    check(saveMs < 12000, `60s SVG project save measured (${saveMs} ms)`);

    await page.screenshot({ path: resolve(DOCS, "stress-60s-100-nodes-1366.png") });
    check(consoleIssues.length === 0, `no browser console errors during stress run (${consoleIssues.length})`);
    check(pageErrors.length === 0, "no page errors during stress run");
    const memory = await page.evaluate(`(() => {
      const m = performance.memory;
      return m ? { usedJSHeapSize: m.usedJSHeapSize, totalJSHeapSize: m.totalJSHeapSize, jsHeapSizeLimit: m.jsHeapSizeLimit } : null;
    })()`);
    const summary = {
      ranAt: new Date().toISOString(),
      browser: browser.version(),
      project: {
        path: PROJECT_PATH,
        frames: 1800,
        seconds: 60,
        topLevelNodes: element?.nodes?.length ?? 0,
        totalNodes: (() => {
          const flatten = (nodes: any[]): number => nodes.reduce((sum, node) => sum + 1 + flatten(node.children ?? []), 0);
          return flatten(element?.nodes ?? []);
        })(),
        propertyTracks: element?.tracks?.length ?? 0,
        keyframes: (element?.tracks ?? []).reduce((sum: number, track: any) => sum + track.keyframes.length, 0),
      },
      timings: { openMs, seekMs: seekTimings, maxSeekMs: maxSeek, editKeyframeMs: editMs, saveMs, playbackFrames: after - before, playbackElapsedMs: elapsed, effectiveFps: Number(fps.toFixed(2)) },
      virtualization: { virtualized: virtualized === "true", renderedTrackRows, totalTracks: element?.tracks?.length ?? 0 },
      memory,
      checks: checks.length,
      checkNames: checks,
      consoleErrors: consoleIssues,
      pageErrors,
    };
    writeFileSync(resolve(DOCS, "svg-perf.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    console.log(`[svg-perf] PASSED ${checks.length} checks`);
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (handle) await handle.close().catch(() => undefined);
    rmSync(resolve(ROOT, PROJECT_PATH), { force: true });
    rmSync(resolve(ROOT, "studio/recovery", "svg-stress-100.json"), { force: true });
  }
}

main().catch((error) => {
  console.error(`[svg-perf] FAILED after ${checks.length} checks`);
  console.error(`[svg-perf] ERROR: ${error instanceof Error ? error.stack : String(error)}`);
  process.exit(1);
});
