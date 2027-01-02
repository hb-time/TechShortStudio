/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Studio memory probe on the 60s / 100-node SVG stress project.
 *
 * Measures page JS heap (via CDP + explicit GC), the Studio server RSS
 * (same Node process) and the sum of chrome.exe working sets, across 30
 * seek/edit-undo cycles and project reopen cycles.
 *
 * Usage: npm run studio:memory
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { createStudioServer, type StudioServerHandle } from "../studio/server/server";

const ROOT = resolve(".");
const OUT = resolve(ROOT, "docs/studio/memory");
const PROJECT_PATH = "studio/projects/memory-stress.json";
const PROJECT_ID = "svg-stress-100";
const CYCLES = 30;

function chromeRssMb(): number {
  if (process.platform === "win32") {
    const result = spawnSync("powershell", ["-NoProfile", "-Command", "(Get-Process chrome -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum"], { encoding: "utf8" });
    const value = Number((result.stdout ?? "").trim());
    return Number.isFinite(value) ? value / 1024 / 1024 : 0;
  }
  // Linux/macOS: sum RSS (KiB) of Chromium descendants of this Node process
  // only, excluding unrelated browsers on the same machine.
  const result = spawnSync("ps", ["-eo", "pid=,ppid=,rss=,comm="], { encoding: "utf8" });
  const rows = (result.stdout ?? "")
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/.exec(line))
    .filter((match): match is RegExpExecArray => Boolean(match))
    .map((match) => ({ pid: Number(match[1]), ppid: Number(match[2]), rssKb: Number(match[3]), comm: (match[4] ?? "").toLowerCase() }));
  const children = new Map<number, typeof rows>();
  for (const row of rows) {
    const list = children.get(row.ppid) ?? [];
    list.push(row);
    children.set(row.ppid, list);
  }
  const queue = [process.pid];
  const seen = new Set<number>();
  let totalKb = 0;
  while (queue.length > 0) {
    const parent = queue.shift() as number;
    for (const child of children.get(parent) ?? []) {
      if (seen.has(child.pid)) continue;
      seen.add(child.pid);
      queue.push(child.pid);
      if (child.comm.includes("chrome") || child.comm.includes("chromium") || child.comm.includes("headless")) totalKb += child.rssKb;
    }
  }
  return totalKb / 1024;
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("run npm run studio:build first");
  mkdirSync(resolve(ROOT, "studio/projects"), { recursive: true });
  mkdirSync(OUT, { recursive: true });
  copyFileSync(resolve(ROOT, "examples/svg-stress-100.json"), resolve(ROOT, PROJECT_PATH));
  const spec = JSON.parse(readFileSync(resolve(ROOT, "examples/svg-stress-100.json"), "utf8"));

  let handle: StudioServerHandle | null = null;
  let browser: Browser | null = null;
  try {
    handle = createStudioServer({ root: ROOT, port: 4339, host: "127.0.0.1", quiet: true });
    await handle.ready;
    browser = await chromium.launch({ headless: true, executablePath: process.env.STUDIO_CHROMIUM_PATH ?? process.env.STUDIO_BROWSER_EXECUTABLE ?? undefined, args: ["--enable-precise-memory-info", "--js-flags=--expose-gc"] });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page: Page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    const rssBefore = chromeRssMb();

    await page.goto("http://127.0.0.1:4339", { waitUntil: "networkidle" });
    await page.locator("[data-testid=\"project-card\"]").first().waitFor({ state: "visible" });
    const card = page.locator(`[data-testid="project-card"][data-project-path="${PROJECT_PATH}"]`);
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await page.waitForFunction(
      (expected: { path: string; id: string }) => {
        const project = document.querySelector(".topbar-project");
        const name = project?.querySelector(".project-name")?.textContent?.trim() ?? "";
        return project?.getAttribute("title") === expected.path && name === expected.id;
      },
      { path: PROJECT_PATH, id: PROJECT_ID },
      { timeout: 30000 },
    );
    await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });

    const frames = Number(spec.scenes.reduce((sum: number, scene: any) => sum + scene.durationFrames, 0));
    const sample = async (label: string) => {
      await cdp.send("HeapProfiler.collectGarbage");
      const metrics = await cdp.send("Performance.getMetrics");
      const heap = metrics.metrics.find((item: { name: string }) => item.name === "JSHeapUsedSize")?.value ?? 0;
      const used = process.memoryUsage();
      return {
        label,
        heapMb: Number((heap / 1024 / 1024).toFixed(2)),
        serverRssMb: Number((used.rss / 1024 / 1024).toFixed(2)),
        chromeRssMb: Number(chromeRssMb().toFixed(2)),
      };
    };

    // Select the stress SVG node once so each cycle can add/undo a real keyframe.
    await page.locator('.left-panel [role="tab"]').filter({ hasText: /场景|Scenes/ }).first().click();
    await page.locator('.scene-row[data-scene-id="stress"]').click();
    await page.locator('.layer-row[data-element-id="stress-stage"]').click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator('[data-testid="svg-tree"] [data-svg-node-id="stress-0"]').click();
    await page.waitForTimeout(300);

    // One real edit + undo per cycle: delete the camera clip, then undo it.
    const cameraClip = page.locator('.tl-clip[data-action-id="camera-stress"]').first();
    await cameraClip.click({ timeout: 8000 });

    const samples = [await sample("baseline")];
    let peakChrome = samples[0]!.chromeRssMb;
    for (let cycle = 1; cycle <= CYCLES; cycle += 1) {
      // One real clip edit + undo per cycle.
      await cameraClip.click({ timeout: 5000 });
      await page.keyboard.press("Delete");
      await page.waitForTimeout(30);
      await page.keyboard.press("Control+z");
      // Seek deep into the timeline, then back; every 5th cycle reopens the project.
      await page.locator(".timeline-toolbar input[type=range]").focus();
      await page.keyboard.press("Home");
      for (let jump = 0; jump < 6; jump += 1) await page.keyboard.press("Shift+ArrowRight");
      for (let jump = 0; jump < 6; jump += 1) await page.keyboard.press("Shift+ArrowLeft");
      await page.keyboard.press("End");
      if (cycle % 5 === 0) {
        await page.locator(".left-panel [role=\"tab\"]").filter({ hasText: /项目|Projects/ }).first().click();
        await card.scrollIntoViewIfNeeded();
        await card.click();
        await page.waitForTimeout(400);
      }
      if (cycle % 10 === 0) {
        const s = await sample(`cycle-${cycle}`);
        peakChrome = Math.max(peakChrome, s.chromeRssMb);
        samples.push(s);
      }
    }
    samples.push(await sample("end"));

    const heapTrend = samples[samples.length - 1]!.heapMb - samples[0]!.heapMb;
    const report = {
      ranAt: new Date().toISOString(),
      machine: {
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        browser: browser.version(),
        viewport: "1440×900",
        note: "JS heap from CDP JSHeapUsedSize after explicit GC; server RSS from Node process; chrome RSS is the sum of chrome.exe working sets on this machine (no other Chrome instance running during the probe).",
      },
      project: { path: PROJECT_PATH, frames, scenes: spec.scenes.length },
      cycles: CYCLES,
      samples,
      heapTrendMb: Number(heapTrend.toFixed(2)),
      chromePeakMb: Number(peakChrome.toFixed(2)),
      chromeDeltaMb: Number((samples[samples.length - 1]!.chromeRssMb - rssBefore).toFixed(2)),
      threshold: { maxHeapGrowthMb: 16, maxChromeGrowthMb: 512 },
    };
    writeFileSync(resolve(OUT, "memory-report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    for (const s of samples) console.log(`${s.label}: heap ${s.heapMb}MB · server ${s.serverRssMb}MB · chrome ${s.chromeRssMb}MB`);
    console.log(`trend ${report.heapTrendMb}MB over ${CYCLES} cycles · chrome peak ${report.chromePeakMb}MB`);
    if (report.heapTrendMb > report.threshold.maxHeapGrowthMb || report.chromeDeltaMb > report.threshold.maxChromeGrowthMb) {
      throw new Error("memory grew beyond the threshold");
    }
  } finally {
    await browser?.close().catch(() => undefined);
    await handle?.close().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
