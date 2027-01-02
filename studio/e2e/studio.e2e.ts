/**
 * TechShort Studio E2E — real browser (Edge/Chromium via playwright-core) +
 * real local Node server + real Remotion renders.
 *
 * Run: npm run studio:e2e
 * Screenshots and summary are written to docs/studio/.
 */
import { chromium, type Browser, type Page } from "playwright-core";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer, type StudioServerHandle } from "../server/server";

const ROOT = resolve(".");
const PORT = Number(process.env.STUDIO_E2E_PORT ?? 4325);
const BASE = `http://127.0.0.1:${PORT}`;
const DOCS_DIR = resolve(ROOT, "docs/studio");
const OUT_DIR = resolve(ROOT, "out");
const IDS = {
  rest: "studio-e2e-rest",
  fresh: "studio-e2e-new",
  broken: "studio-e2e-broken",
  missing: "studio-e2e-missing",
} as const;
const TEST_IDS = [IDS.rest, IDS.fresh, IDS.broken, IDS.missing];
const TEMP_OUTPUTS = [
  "out/studio-e2e-frame-frozen.png",
  "out/studio-e2e-clip-frozen.mp4",
  "out/studio-e2e-queue-a.mp4",
  "out/studio-e2e-queue-b.png",
  "out/studio-e2e-cancel-run.mp4",
  "out/studio-e2e-storyboard.md",
  "out/studio-e2e-captions.srt",
];
const EVIDENCE_OUTPUTS = ["out/studio-e2e-frame.png", "out/studio-e2e-clip.mp4"];
const SCREENSHOTS = {
  workspace1366: "docs/studio/01-workspace-1366.png",
  workspace1920: "docs/studio/02-workspace-1920.png",
  storyboard: "docs/studio/03-storyboard-1366.png",
  render: "docs/studio/04-render-center-1366.png",
  renderJobs: "docs/studio/04b-render-jobs-1366.png",
  palette: "docs/studio/05-command-palette-1366.png",
};

function browserCandidates(): string[] {
  const fromEnv = process.env.STUDIO_E2E_BROWSER;
  const pinned = [process.env.STUDIO_CHROMIUM_PATH, process.env.STUDIO_BROWSER_EXECUTABLE].filter(
    (value): value is string => Boolean(value),
  );
  return [
    ...pinned,
    ...(fromEnv ? [fromEnv] : []),
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ];
}

function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function sha256File(path: string): string {
  return sha256(readFileSync(path));
}

const checks: string[] = [];
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`CHECK FAILED: ${message}`);
  checks.push(message);
  console.log(`  ✓ ${message}`);
}

function fileExists(relPath: string): boolean {
  return existsSync(resolve(ROOT, relPath));
}

function cleanupProjects(): void {
  for (const id of TEST_IDS) {
    rmSync(resolve(ROOT, "studio/projects", `${id}.json`), { force: true });
    rmSync(resolve(ROOT, "studio/snapshots", id), { recursive: true, force: true });
    rmSync(resolve(ROOT, "studio/recovery", `${id}.json`), { force: true });
  }
  rmSync(resolve(ROOT, "public/assets/uploads/studio-e2e-pixel.png"), { force: true });
  rmSync(resolve(ROOT, "public/assets/uploads/studio-e2e-evil.svg"), { force: true });
  rmSync(resolve(ROOT, "public/assets/uploads/studio-e2e-evil.exe"), { force: true });
}

function cleanupOutputs(includeEvidence: boolean): void {
  for (const rel of TEMP_OUTPUTS) rmSync(resolve(ROOT, rel), { force: true });
  if (includeEvidence) {
    for (const rel of EVIDENCE_OUTPUTS) rmSync(resolve(ROOT, rel), { force: true });
  }
}

/** Removes only this E2E's previous jobs from the persisted studio history (keeps user jobs untouched). */
function cleanupRenderHistory(): void {
  const historyFile = resolve(ROOT, "studio/renders/jobs.json");
  if (!existsSync(historyFile)) return;
  try {
    const parsed = JSON.parse(readFileSync(historyFile, "utf8")) as any[];
    if (!Array.isArray(parsed)) return;
    const ownOutputs = new Set([...TEMP_OUTPUTS, ...EVIDENCE_OUTPUTS]);
    const kept = parsed.filter((job) => !ownOutputs.has(job?.request?.outputPath));
    for (const job of parsed) {
      if (!kept.includes(job) && typeof job?.id === "string") {
        rmSync(resolve(ROOT, "studio/renders/specs", `${job.id}.json`), { force: true });
      }
    }
    if (kept.length !== parsed.length) writeFileSync(historyFile, JSON.stringify(kept, null, 2), "utf8");
  } catch {
    // Corrupt history is ignored by the server too.
  }
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) {
    throw new Error("studio/dist 尚未构建，请先运行 npm run studio:build，或直接运行 npm run studio:e2e");
  }
  mkdirSync(DOCS_DIR, { recursive: true });
  mkdirSync(OUT_DIR, { recursive: true });
  const recoveryPreexisting = new Set(
    ["rest-api", "data-story"].filter((id) => existsSync(resolve(ROOT, `studio/recovery/${id}.json`))),
  );
  cleanupProjects();
  cleanupRenderHistory();
  cleanupOutputs(true);

  const browserPath = browserCandidates().find((candidate) => existsSync(candidate));
  if (!browserPath) throw new Error("找不到 Edge/Chrome，请设置 STUDIO_E2E_BROWSER 指向浏览器可执行文件");

  let handle: StudioServerHandle | null = null;
  let browser: Browser | null = null;
  let succeeded = false;
  try {
    handle = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
    await handle.ready;
    console.log(`[e2e] server ${BASE} browser ${browserPath}`);

    // ---------------- HTTP helpers ----------------
    async function api(path: string, init: RequestInit = {}): Promise<{ status: number; body: any; text: string; headers: Headers }> {
      const headers: Record<string, string> = { "x-techshort-studio": "techshort-studio" };
      if (typeof init.body === "string") headers["content-type"] = "application/json";
      return rawApi(path, { ...init, headers: { ...headers, ...((init.headers as Record<string, string> | undefined) ?? {}) } });
    }
    async function rawApi(path: string, init: RequestInit = {}): Promise<{ status: number; body: any; text: string; headers: Headers }> {
      const res = await fetch(`${BASE}${path}`, init);
      const text = await res.text();
      let body: any;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = null;
      }
      return { status: res.status, body, text, headers: res.headers };
    }
    async function waitFor<T>(label: string, fn: () => Promise<T | null | undefined | false>, timeoutMs = 30000, intervalMs = 200): Promise<T> {
      const started = Date.now();
      for (;;) {
        const value = await fn();
        if (value) return value;
        if (Date.now() - started > timeoutMs) throw new Error(`TIMEOUT waiting for ${label} (${timeoutMs}ms)`);
        await new Promise((resolveWait) => setTimeout(resolveWait, intervalMs));
      }
    }
    async function currentJobIds(): Promise<Set<string>> {
      const res = await api("/api/render/jobs");
      return new Set<string>((res.body?.jobs ?? []).map((job: any) => job.id as string));
    }
    async function findNewJob(before: Set<string>, outputPath: string): Promise<any> {
      let found: any = null;
      await waitFor(
        `new render job for ${outputPath}`,
        async () => {
          const res = await api("/api/render/jobs");
          found = (res.body?.jobs ?? []).find((job: any) => !before.has(job.id) && job.request?.outputPath === outputPath);
          return Boolean(found);
        },
        15000,
        250,
      );
      return found;
    }
    async function getJob(id: string): Promise<any> {
      const res = await api(`/api/render/jobs/${id}`);
      if (res.status !== 200 || res.body?.job?.id !== id) throw new Error(`GET /api/render/jobs/${id} failed (${res.status})`);
      return res.body.job;
    }
    async function waitJob(id: string, predicate: (job: any) => boolean, label: string, timeoutMs = 180000): Promise<any> {
      return waitFor(
        label,
        async () => {
          const job = await getJob(id);
          return predicate(job) ? job : null;
        },
        timeoutMs,
        300,
      );
    }
    async function waitActiveIdle(timeoutMs = 60000): Promise<void> {
      await waitFor(
        "render queue idle",
        async () => {
          const res = await api("/api/render/jobs");
          return !(res.body?.jobs ?? []).some((job: any) => job.status === "queued" || job.status === "running");
        },
        timeoutMs,
        400,
      );
    }
    function probe(fileRel: string): any {
      const result = spawnSync(
        "ffprobe",
        ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", resolve(ROOT, fileRel)],
        { encoding: "utf8" },
      );
      if (result.status !== 0) throw new Error(`ffprobe failed: ${result.stderr}`);
      const data = JSON.parse(result.stdout) as { streams?: any[]; format?: any };
      const video = data.streams?.find((s) => s.codec_type === "video");
      const audio = data.streams?.find((s) => s.codec_type === "audio");
      return { video, audio, format: data.format };
    }

    // ---------------- browser helpers ----------------
    browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
    const page: Page = await context.newPage();
    page.setDefaultTimeout(20000);
    const dialogs: string[] = [];
    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.message());
      await dialog.accept();
    });
    let phase: "main" | "validation" = "main";
    const consoleIssues: string[] = [];
    const validationConsole: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
    page.on("console", (msg) => {
      if (msg.type() !== "error" && msg.type() !== "warning") return;
      const line = `[${msg.type()}] ${msg.text()}`;
      if (phase === "validation") validationConsole.push(line);
      else consoleIssues.push(line);
    });

    const statusBar = page.locator('[data-testid="statusbar"]');
    async function frameNow(): Promise<number> {
      return Number(await statusBar.getAttribute("data-playhead"));
    }
    async function isDirty(): Promise<boolean> {
      return (await statusBar.getAttribute("data-dirty")) === "true";
    }
    async function waitDirty(expected: boolean): Promise<void> {
      await page.waitForFunction(
        (value) => document.querySelector('[data-testid="statusbar"]')?.getAttribute("data-dirty") === String(value),
        expected,
        { timeout: 10000 },
      );
    }
    async function waitFrame(frame: number): Promise<void> {
      await page.waitForFunction(
        (value) => document.querySelector('[data-testid="statusbar"]')?.getAttribute("data-playhead") === String(value),
        frame,
        { timeout: 10000 },
      );
    }
    async function gotoView(re: RegExp): Promise<void> {
      const tab = page.locator('.view-tabs [role="tab"]').filter({ hasText: re }).first();
      await tab.click();
      await page.waitForTimeout(250);
    }
    async function rightTab(re: RegExp): Promise<void> {
      await page.locator('.right-panel [role="tab"]').filter({ hasText: re }).first().click();
      await page.waitForTimeout(200);
    }
    async function leftTab(re: RegExp): Promise<void> {
      await page.locator('.left-panel [role="tab"]').filter({ hasText: re }).first().click();
      await page.waitForTimeout(200);
    }
    async function dismissToasts(): Promise<void> {
      for (let i = 0; i < 12; i += 1) {
        const close = page.locator(".toast .mini-btn").first();
        if ((await close.count()) === 0) break;
        await close.click().catch(() => undefined);
        await page.waitForTimeout(80);
      }
    }
    async function dismissRecovery(): Promise<void> {
      const banner = page.locator(".recovery-banner");
      if ((await banner.count()) === 0) return;
      const ignore = banner.locator("button").last();
      await ignore.click().catch(() => undefined);
      await page.waitForTimeout(150);
    }
    async function waitProject(path: string, id: string): Promise<void> {
      await page.waitForFunction(
        (expected: { path: string; id: string }) => {
          const project = document.querySelector(".topbar-project");
          const name = project?.querySelector(".project-name")?.textContent?.trim() ?? "";
          return project?.getAttribute("title") === expected.path && name === expected.id;
        },
        { path, id },
        { timeout: 20000 },
      );
      await page.waitForTimeout(400);
      await dismissRecovery();
    }
    async function ensureProjectsPanel(): Promise<void> {
      if ((await page.locator(".left-panel").count()) === 0) await gotoView(/工作区|Workspace/);
      const tab = page.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first();
      if ((await tab.count()) > 0) await tab.click();
      await page.waitForTimeout(150);
    }
    async function openCard(path: string, expectedId: string): Promise<void> {
      await gotoView(/工作区|Workspace/);
      await ensureProjectsPanel();
      const card = page.locator(`[data-testid="project-card"][data-project-path="${path}"]`);
      await card.waitFor({ state: "visible" });
      await card.scrollIntoViewIfNeeded();
      await card.click();
      await waitProject(path, expectedId);
    }
    async function waitPlayer(): Promise<void> {
      await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
      await page.waitForTimeout(450);
    }
    async function playerText(): Promise<string> {
      return (await page.locator('[data-testid="player-frame"]').innerText()).replace(/\s+/g, " ");
    }
    async function screenshot(relPath: string): Promise<void> {
      await page.screenshot({ path: resolve(ROOT, relPath) });
      check(fileExists(relPath), `screenshot saved ${relPath}`);
    }
    async function clickRuler(px: number): Promise<number> {
      await page.locator(".timeline-body").evaluate((el) => {
        el.scrollLeft = 0;
      });
      const ruler = page.locator('[data-testid="tl-ruler"]');
      const box = await ruler.boundingBox();
      check(Boolean(box), "timeline ruler has a bounding box");
      await page.mouse.click(box!.x + px, box!.y + 14);
      await page.waitForTimeout(280);
      return frameNow();
    }
    async function setJsonTab(): Promise<void> {
      await rightTab(/JSON/);
      await page.locator('[data-testid="json-editor"]').waitFor({ state: "visible" });
      await page.waitForTimeout(150);
    }
    async function readJsonSpec(): Promise<any> {
      await setJsonTab();
      return JSON.parse(await page.locator('[data-testid="json-editor"]').inputValue());
    }
    async function applyJsonText(text: string): Promise<void> {
      await setJsonTab();
      await page.locator('[data-testid="json-editor"]').fill(text);
      await page.locator('[data-testid="json-apply"]').click();
      await page.waitForTimeout(350);
    }
    async function applyJsonMutation(mutator: (spec: any) => void): Promise<any> {
      const spec = await readJsonSpec();
      mutator(spec);
      await applyJsonText(JSON.stringify(spec, null, 2));
      return spec;
    }
    async function propField(re: RegExp): Promise<string> {
      await rightTab(/属性|Props/);
      return page.locator(".right-panel label.field").filter({ hasText: re }).locator("input").first().inputValue();
    }
    async function selectLayer(sceneId: string, elementId: string): Promise<void> {
      await leftTab(/场景|Scenes/);
      const sceneRow = page.locator(`.scene-row[data-scene-id="${sceneId}"]`);
      await sceneRow.scrollIntoViewIfNeeded();
      await sceneRow.click();
      await page.waitForTimeout(180);
      const layer = page.locator(`.layer-row[data-element-id="${elementId}"]`);
      await layer.scrollIntoViewIfNeeded();
      await layer.click();
      await page.waitForTimeout(200);
      await rightTab(/属性|Props/);
    }
    async function submitAndFindJob(outputPath: string, clickSubmit: () => Promise<void>): Promise<any> {
      const before = await currentJobIds();
      await clickSubmit();
      return findNewJob(before, outputPath);
    }

    // ============================================================
    // 1. Boot & empty workspace
    // ============================================================
    phase = "main";
    console.log("\n[1] Boot & project list");
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    const health = await api("/api/health");
    check(health.status === 200 && health.body.ok === true && health.body.staticReady === true, "health endpoint reports static build ready");
    const projectPaths = await page
      .locator('[data-testid="project-card"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-project-path")));
    for (const example of ["examples/rest-api.json", "examples/code-execution.json", "examples/data-story.json", "examples/v02-features.json"]) {
      check(projectPaths.includes(example), `project list includes ${example}`);
    }
    check((await page.locator(".topbar").textContent() ?? "").includes("TechShort Studio"), "top bar renders");

    // ============================================================
    // 2. Open rest-api example: Player, timeline, inspector
    // ============================================================
    console.log("\n[2] Open rest-api example");
    await openCard("examples/rest-api.json", "rest-api");
    await waitPlayer();
    check((await page.locator(".clip-scene").count()) === 7, "timeline renders 7 scene clips for rest-api");
    check((await page.locator(".clip-action").count()) > 0, "timeline renders real actions from the compiled Timeline");
    check((await page.locator(".el-box").count()) > 0, "canvas overlay renders element boxes");
    check((await page.locator(".guide-safe").count()) > 0, "safe-area guides render");
    check((await playerText()).includes("页面先出现"), "Remotion Player renders scene 1 DOM text at frame 0");
    check((await frameNow()) === 0, "playhead starts at frame 0");

    // Screenshot evidence at 1366x768 and 1920x1080
    const shotFrame = await clickRuler(60);
    check(shotFrame >= 25 && shotFrame <= 35, `ruler click seeks to ~frame 30 (got ${shotFrame})`);
    check((await playerText()).includes("页面先出现"), "Player still shows scene 1 at frame ~30");
    await dismissToasts();
    await page.waitForTimeout(300);
    await screenshot(SCREENSHOTS.workspace1366);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(600);
    await screenshot(SCREENSHOTS.workspace1920);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(500);
    check(consoleIssues.length === 0, `no console errors while opening/rendering workspace (got ${consoleIssues.length})`);
    check(pageErrors.length === 0, "no uncaught page errors in workspace");

    // ============================================================
    // 3. Other templates open and render
    // ============================================================
    console.log("\n[3] Other templates");
    await openCard("examples/data-story.json", "data-story");
    await waitPlayer();
    check((await page.locator(".clip-scene").count()) === 3, "data-story timeline has 3 scenes");
    check((await playerText()).includes("构建时间花在哪"), "data-story renders its landscape chart scene");
    await openCard("examples/code-execution.json", "code-execution");
    await waitPlayer();
    check((await page.locator(".clip-scene").count()) === 3, "code-execution timeline has 3 scenes");
    const codeText = await playerText();
    check(codeText.length > 20, "code-execution renders code DOM in Player");

    // ============================================================
    // 4. Timeline seek / playback / In-Out
    // ============================================================
    console.log("\n[4] Timeline seek & playback");
    await openCard("examples/rest-api.json", "rest-api");
    await waitPlayer();
    const f1 = await clickRuler(40);
    check(f1 >= 15 && f1 < 60, `ruler click at 40px lands inside hook scene (frame ${f1})`);
    check((await playerText()).includes("页面先出现"), "frame in hook scene renders hook content");
    const f2 = await clickRuler(160);
    check(f2 >= 60 && f2 < 174, `ruler click at 160px lands inside problem scene (frame ${f2})`);
    await page.waitForFunction(
      () => document.querySelector('[data-testid="player-frame"]')?.textContent?.includes("数据从哪里来") ?? false,
      undefined,
      { timeout: 10000 },
    );
    check((await playerText()).includes("数据从哪里来"), "Player content changes with seek (problem scene text)");
    check(Number(await page.locator('[data-testid="tl-playhead"]').getAttribute("data-frame")) === f2, "timeline playhead matches status bar");
    check(await page.locator(".el-box[data-element-id=\"title\"]").count() > 0, "canvas overlay highlights active scene elements at new frame");

    // keyboard frame stepping
    await page.locator(".canvas-area").click({ position: { x: 8, y: 8 } });
    await page.keyboard.press("Home");
    await waitFrame(0);
    check((await frameNow()) === 0, "Home jumps to frame 0");
    await page.keyboard.press("ArrowRight");
    await waitFrame(1);
    check((await frameNow()) === 1, "ArrowRight steps one frame");
    await page.keyboard.press("End");
    await waitFrame(1079);
    check((await frameNow()) === 1079, "End jumps to last frame");
    await page.keyboard.press("Home");
    await waitFrame(0);

    // playback
    await clickRuler(80);
    const playStart = await frameNow();
    await page.locator('[data-testid="play-toggle"]').click();
    await page.waitForTimeout(900);
    const playEnd = await frameNow();
    check(playEnd > playStart + 5, `Player plays and advances the playhead (${playStart} → ${playEnd})`);
    await page.locator('[data-testid="play-toggle"]').click();
    await page.waitForTimeout(250);
    const pausedAt = await frameNow();
    await page.waitForTimeout(450);
    check((await frameNow()) === pausedAt, "Player pauses and playhead stops");
    check((await page.locator('[data-testid="play-toggle"]').innerText()).includes("▶"), "play button returns to play state");

    // In / Out
    await clickRuler(40);
    await page.locator(".canvas-toolbar button", { hasText: /^入点$|^In$/ }).click();
    await clickRuler(100);
    await page.locator(".canvas-toolbar button", { hasText: /^出点$|^Out$/ }).click();
    await page.waitForTimeout(200);
    check((await page.locator(".ruler-loop").count()) === 1, "In/Out range is drawn on the ruler");
    await page.locator(".canvas-toolbar button").filter({ hasText: /✕/ }).first().click();
    await page.waitForTimeout(200);
    check((await page.locator(".ruler-loop").count()) === 0, "Clear removes the In/Out range");
    check((await page.locator(".recovery-banner").count()) === 0, "no recovery banner on clean open");

    // ============================================================
    // 5. Timeline drag: move action, resize action, resize scene, undo/redo
    // ============================================================
    console.log("\n[5] Timeline drag & undo/redo");
    const problemClip = page.locator('.clip-scene[data-scene-id="problem"]');
    await problemClip.dblclick();
    await waitFrame(60);
    check((await frameNow()) === 60, "double-click scene clip seeks to scene start (frame 60)");
    const clickAction = page.locator('.clip-action[data-action-id="problem-click"]');
    await clickAction.scrollIntoViewIfNeeded();
    let box = await clickAction.boundingBox();
    check(Boolean(box), "action clip has a bounding box");
    await page.mouse.move(box!.x + 4, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + 44, box!.y + box!.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    check((await clickAction.getAttribute("data-at-frame")) === "60", "dragging action clip moves atFrame 40 → 60");
    check(await isDirty(), "timeline drag marks project dirty");
    check((await page.locator(".action-editor").innerText()).includes("problem-click"), "Inspector opens the dragged action editor");
    check((await page.locator('[data-testid="player-frame"]').count()) === 1, "Player stays mounted after valid action drag");

    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    check((await clickAction.getAttribute("data-at-frame")) === "40", "Ctrl+Z restores action atFrame 40");
    check(!(await isDirty()), "undo returns to saved state");
    await page.keyboard.press("Control+Shift+z");
    await page.waitForTimeout(400);
    check((await clickAction.getAttribute("data-at-frame")) === "60", "Ctrl+Shift+Z redoes the action move");
    check(await isDirty(), "redo marks dirty again");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    check((await clickAction.getAttribute("data-at-frame")) === "40", "second undo restores original action position");

    // resize action duration
    const actionHandle = clickAction.locator(".clip-handle");
    await actionHandle.scrollIntoViewIfNeeded();
    box = await actionHandle.boundingBox();
    check(Boolean(box), "action resize handle has a bounding box");
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2 + 20, box!.y + box!.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const resizedDur = await clickAction.getAttribute("data-duration");
    check(resizedDur === "20", `dragging action handle resizes duration 8 → 20 frames with beat snap at frame 120 (got ${resizedDur})`);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    check((await clickAction.getAttribute("data-duration")) === "8", "undo restores action duration 8 frames");

    // resize scene duration
    const hookClip = page.locator('.clip-scene[data-scene-id="hook"]');
    const sceneHandle = hookClip.locator(".clip-handle");
    await page.locator(".timeline-body").evaluate((el) => {
      el.scrollTop = 0;
      el.scrollLeft = 0;
    });
    await page.waitForTimeout(150);
    box = await sceneHandle.boundingBox();
    check(Boolean(box), "scene resize handle has a bounding box");
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2 + 20, box!.y + box!.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(450);
    const resizedSceneText = (await hookClip.innerText()).replace(/\s+/g, " ");
    check(resizedSceneText.includes("70f"), `dragging scene edge resizes hook scene 60 → 70 frames (got ${resizedSceneText})`);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(450);
    check((await hookClip.innerText()).includes("60f"), "undo restores hook scene duration 60 frames");
    check(!(await isDirty()), "timeline edits fully undone to clean state");

    // ============================================================
    // 6. Canvas drag/resize on landscape template + undo
    // ============================================================
    console.log("\n[6] Canvas drag/resize");
    await openCard("examples/data-story.json", "data-story");
    await waitPlayer();
    const titleBox = page.locator('.el-box[data-element-id="title"]');
    await titleBox.click({ position: { x: 24, y: 12 } });
    await page.waitForTimeout(250);
    await rightTab(/属性|Props/);
    const beforeX = await propField(/^X/);
    const beforeY = await propField(/^Y/);
    check(beforeX === "100" && beforeY === "132", "Inspector shows title X=100 Y=132");
    box = await titleBox.boundingBox();
    check(Boolean(box), "canvas element box has a bounding box");
    await page.mouse.move(box!.x + 24, box!.y + 12);
    await page.mouse.down();
    await page.mouse.move(box!.x + 24 + 15, box!.y + 12 + 12, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(450);
    const afterX = await propField(/^X/);
    const afterY = await propField(/^Y/);
    check(afterX !== beforeX && afterY !== beforeY, `canvas drag moved element rect (${beforeX},${beforeY} → ${afterX},${afterY})`);
    check(await isDirty(), "canvas drag marks project dirty");
    check((await page.locator('[data-testid="player-frame"]').count()) === 1, "Player stays mounted after canvas drag");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(450);
    check((await propField(/^X/)) === "100" && (await propField(/^Y/)) === "132", "undo restores exact element position");
    check(!(await isDirty()), "undo after canvas drag is clean");

    const handleEl = page.locator('.el-box[data-element-id="title"] .el-handle');
    box = await handleEl.boundingBox();
    check(Boolean(box), "canvas resize handle has a bounding box");
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2 + 12, box!.y + box!.height / 2 + 8, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(450);
    const newW = await propField(/^宽|^W/);
    const newH = await propField(/^高|^H/);
    check(newW !== "1200" && newH !== "92", `canvas resize changed element size (1200×92 → ${newW}×${newH})`);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(450);
    check((await propField(/^宽|^W/)) === "1200" && (await propField(/^高|^H/)) === "92", "undo restores exact element size");
    check(!(await isDirty()), "canvas resize undone cleanly");

    // ============================================================
    // 7. Inspector text edit + undo/redo
    // ============================================================
    console.log("\n[7] Inspector element edit");
    await openCard("examples/rest-api.json", "rest-api");
    await waitPlayer();
    await selectLayer("hook", "title");
    check((await page.locator(".right-panel .inspector-head").innerText()).includes("title"), "layer selection opens title in Inspector");
    const contentArea = page.locator(".right-panel label.field").filter({ hasText: /内容|Content/ }).locator("textarea").first();
    await contentArea.waitFor({ state: "visible" });
    const originalContent = await contentArea.inputValue();
    check(originalContent.includes("页面先出现"), "Inspector content field holds the real title text");
    await contentArea.fill(`${originalContent}（已编辑）`);
    await contentArea.blur();
    await page.waitForTimeout(400);
    check(await isDirty(), "editing text marks project dirty");
    check((await playerText()).includes("已编辑"), "Player live-updates with edited text");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    check(!(await isDirty()), "undo after text edit is clean");
    check(!(await playerText()).includes("已编辑"), "undo restores Player text");
    await page.keyboard.press("Control+Shift+z");
    await page.waitForTimeout(400);
    check((await playerText()).includes("已编辑"), "redo re-applies text edit");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    check(!(await isDirty()) && (await contentArea.inputValue()) === originalContent, "second undo restores exact original content");

    // ============================================================
    // 8. JSON editor: invalid rejected, valid applied, undo
    // ============================================================
    console.log("\n[8] JSON editor validation");
    await setJsonTab();
    const jsonBefore = await page.locator('[data-testid="json-editor"]').inputValue();
    check(JSON.parse(jsonBefore).id === "rest-api", "JSON tab shows the full VideoSpec");
    await page.locator('[data-testid="json-editor"]').fill("{ not valid json");
    await page.locator('[data-testid="json-apply"]').click();
    await page.waitForTimeout(250);
    check((await page.locator(".right-panel .error-text").first().innerText()).includes("JSON"), "invalid JSON reports a parse error");
    check(!(await isDirty()), "invalid JSON does not mutate the project");
    await page.locator('[data-testid="json-editor"]').fill(JSON.stringify({ schemaVersion: "0.2", id: "x" }, null, 2));
    await page.locator('[data-testid="json-apply"]').click();
    await page.waitForTimeout(300);
    check(await page.locator(".right-panel .error-text").count() > 0, "schema-invalid JSON is rejected with an inline error");
    check(!(await isDirty()), "schema-invalid JSON leaves project clean");
    // restore original draft text, then apply a valid mutation
    await page.locator('[data-testid="json-editor"]').fill(jsonBefore);
    await page.waitForTimeout(150);
    const mutated = JSON.parse(jsonBefore);
    mutated.topic = "E2E：从 REST 请求到用户列表（Studio 编辑）";
    mutated.id = IDS.rest;
    await applyJsonText(JSON.stringify(mutated, null, 2));
    check(await isDirty(), "valid JSON apply marks project dirty");
    check((await page.locator(".topbar-project .project-name").innerText()) === IDS.rest, "valid JSON apply updates spec id in UI");
    check((await page.locator(".right-panel .notice-text").innerText()).includes("可撤销"), "valid JSON apply shows undoable notice");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(350);
    check((await page.locator(".topbar-project .project-name").innerText()) === "rest-api", "undo restores original spec id");
    check(!(await isDirty()), "undo after JSON apply is clean");
    await page.keyboard.press("Control+Shift+z");
    await page.waitForTimeout(350);
    check((await page.locator(".topbar-project .project-name").innerText()) === IDS.rest, "redo re-applies JSON edit");
    check(await isDirty(), "JSON redo dirty again");

    // ============================================================
    // 9. New project dialog
    // ============================================================
    console.log("\n[9] New project dialog");
    await page.locator(".topbar button", { hasText: /新建|New/ }).first().click();
    await page.locator('[data-testid="new-project-id"]').waitFor({ state: "visible" });
    await page.locator('[data-testid="new-project-id"]').fill(IDS.fresh);
    await page.locator('[data-testid="new-project-template"]').selectOption("comparison");
    await page.locator(".modal label.field", { hasText: /主题内容|Topic/ }).locator("input").fill("E2E 新建项目");
    await page.locator('[data-testid="new-project-create"]').click();
    await page.waitForFunction(() => !document.querySelector(".modal"), undefined, { timeout: 15000 });
    await waitProject(`studio/projects/${IDS.fresh}.json`, IDS.fresh);
    await waitPlayer();
    check(fileExists(`studio/projects/${IDS.fresh}.json`), "new project writes studio/projects/<id>.json");
    const freshSpec = JSON.parse(readFileSync(resolve(ROOT, `studio/projects/${IDS.fresh}.json`), "utf8"));
    check(freshSpec.id === IDS.fresh && freshSpec.template === "comparison" && freshSpec.topic === "E2E 新建项目", "new project file contains chosen template/topic/id");
    check((await page.locator(".clip-scene").count()) >= 1, "new project compiles and renders timeline");
    check((await page.locator(".save-state").innerText()).match(/已保存|Saved/) !== null, "new project opens in saved state");
    await ensureProjectsPanel();
    const freshPath = `studio/projects/${IDS.fresh}.json`;
    check(
      await page
        .locator('[data-testid="project-card"]')
        .evaluateAll((els, expected) => els.some((el) => el.getAttribute("data-project-path") === expected), freshPath),
      "new project appears in project list",
    );

    // ============================================================
    // 10. Asset library upload (safe PNG)
    // ============================================================
    console.log("\n[10] Asset upload");
    await openCard("examples/rest-api.json", "rest-api");
    await waitPlayer();
    await leftTab(/素材|Assets/);
    const pixelPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );
    await page.locator('.left-panel input[type="file"]').first().setInputFiles({
      name: "studio-e2e-pixel.png",
      mimeType: "image/png",
      buffer: pixelPng,
    });
    await page.waitForTimeout(700);
    check(fileExists("public/assets/uploads/studio-e2e-pixel.png"), "uploaded PNG is stored in public/assets/uploads");
    check((await page.locator(".asset-list").innerText()).includes("studio-e2e-pixel.png"), "uploaded asset appears in asset library");
    await ensureProjectsPanel();

    // ============================================================
    // 11. Save As, snapshots, restore, reload persistence
    // ============================================================
    console.log("\n[11] Save as / snapshots / reload");
    // Current project is rest-api opened in section 10 (clean, example path). Apply a Studio edit (id + topic) before Save As.
    await applyJsonMutation((spec) => {
      spec.topic = "E2E：从 REST 请求到用户列表（Studio 编辑）";
      spec.id = IDS.rest;
    });
    check(await isDirty(), "Studio JSON edit marks the example dirty before Save As");
    check((await page.locator(".topbar-project .project-name").innerText()) === IDS.rest, "Studio edit renames spec id to studio project id");
    await page.keyboard.press("Control+s");
    await page.locator('[data-testid="saveas-path"]').waitFor({ state: "visible" });
    check(true, "Ctrl+S on an example opens the Save As dialog");
    const savePath = `studio/projects/${IDS.rest}.json`;
    await page.locator('[data-testid="saveas-path"]').fill(savePath);
    await page.locator('[data-testid="saveas-confirm"]').click();
    await page.waitForFunction(() => !document.querySelector(".modal"), undefined, { timeout: 15000 });
    await waitProject(savePath, IDS.rest);
    check(!(await isDirty()), "Save As succeeds and clears dirty state");
    check(fileExists(savePath), "Save As writes the studio project file");
    let savedSpec = JSON.parse(readFileSync(resolve(ROOT, savePath), "utf8"));
    check(savedSpec.id === IDS.rest && savedSpec.topic.includes("Studio 编辑") && savedSpec.scenes.length === 7, "saved JSON is a full VideoSpec with edit persisted");
    check((await page.locator(`[data-testid="project-card"][data-project-path="${savePath}"]`).count()) === 1, "saved project appears in project list");

    // manual snapshot
    await page.locator(".topbar button", { hasText: /快照|Snapshots/ }).first().click();
    await page.locator(".modal").waitFor({ state: "visible" });
    await page.locator('[data-testid="create-snapshot"]').click();
    await page.waitForTimeout(500);
    check((await page.locator(".modal .modal-row").count()) >= 1, "manual snapshot appears in snapshot dialog");
    await page.keyboard.press("Escape");
    await page.locator(".modal").waitFor({ state: "hidden" });
    const snaps1 = await api(`/api/projects/snapshots?id=${IDS.rest}`);
    check(snaps1.status === 200 && snaps1.body.snapshots.length >= 1, "snapshot exists on server");

    // edit topic to v2 and save (overwrite creates snapshot)
    await applyJsonMutation((spec) => {
      spec.topic = "E2E topic v2";
    });
    check(await isDirty(), "JSON topic change marks dirty");
    await page.keyboard.press("Control+s");
    await waitDirty(false);
    await page.waitForTimeout(300);
    check(JSON.parse(readFileSync(resolve(ROOT, savePath), "utf8")).topic === "E2E topic v2", "Ctrl+S overwrites studio project with v2");
    const snaps2 = await api(`/api/projects/snapshots?id=${IDS.rest}`);
    check(snaps2.body.snapshots.length >= 2, "overwrite save creates another snapshot");

    // edit to v3 and save
    await applyJsonMutation((spec) => {
      spec.topic = "E2E topic v3";
    });
    await page.keyboard.press("Control+s");
    await waitDirty(false);
    await page.waitForTimeout(250);
    check(JSON.parse(readFileSync(resolve(ROOT, savePath), "utf8")).topic === "E2E topic v3", "second save writes v3");

    // restore newest snapshot (= v2 content)
    await page.locator(".topbar button", { hasText: /快照|Snapshots/ }).first().click();
    await page.locator(".modal").waitFor({ state: "visible" });
    const rows = page.locator(".modal .modal-row");
    check((await rows.count()) >= 1, "snapshot dialog lists snapshots");
    const rowText = await rows.first().innerText();
    check(rowText.includes(".json"), "snapshot row shows file name");
    await rows.first().locator("button").click();
    await page.locator(".modal").waitFor({ state: "hidden", timeout: 15000 });
    await waitDirty(false);
    await page.waitForTimeout(400);
    check(dialogs.length > 0, "snapshot restore asked for confirmation");
    savedSpec = JSON.parse(readFileSync(resolve(ROOT, savePath), "utf8"));
    check(savedSpec.topic === "E2E topic v2", `restoring newest snapshot reverts file to v2 (got ${savedSpec.topic})`);
    check((await page.locator(".topbar-project").getAttribute("title")) === savePath, "restored project remains the studio project");
    await ensureProjectsPanel();

    // reload & reopen persistence
    await gotoView(/工作区|Workspace/);
    await dismissToasts();
    await page.reload({ waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await openCard(savePath, IDS.rest);
    await waitPlayer();
    const reopened = await readJsonSpec();
    check(reopened.id === IDS.rest && reopened.topic === "E2E topic v2", "reloaded page reopens persisted project with v2 topic");
    check(!(await isDirty()), "reopened project is clean");

    // ============================================================
    // 12. Broken/missing projects, diagnostics, security
    // ============================================================
    console.log("\n[12] Validation, diagnostics, security");
    writeFileSync(
      resolve(ROOT, `studio/projects/${IDS.broken}.json`),
      JSON.stringify({ schemaVersion: "0.2", id: IDS.broken, template: "nope" }, null, 2),
      "utf8",
    );
    const missingSpec = structuredClone(JSON.parse(readFileSync(resolve(ROOT, "examples/rest-api.json"), "utf8")));
    missingSpec.id = IDS.missing;
    missingSpec.topic = "E2E 缺失素材诊断";
    missingSpec.assets[0].localPath = "assets/audio/no-such-e2e-file.mp3";
    writeFileSync(resolve(ROOT, `studio/projects/${IDS.missing}.json`), JSON.stringify(missingSpec, null, 2), "utf8");

    phase = "validation";
    await page.reload({ waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await openCard(savePath, IDS.rest);
    await waitPlayer();

    // broken schema project: click shows error toast and keeps current project
    const brokenCard = page.locator(`[data-testid="project-card"][data-project-path="studio/projects/${IDS.broken}.json"]`);
    check((await brokenCard.count()) === 1, "schema-broken project is still discoverable from the list");
    await brokenCard.click();
    await page.waitForTimeout(600);
    check((await page.locator(".toast-error").count()) >= 1, "opening schema-broken project shows an error toast");
    check((await page.locator(".topbar-project").getAttribute("title")) === savePath, "broken project does not replace the current project");
    check((await page.locator('[data-testid="player-frame"]').count()) === 1, "current Player remains mounted after failed open");

    // missing asset project: diagnostics + render blocked
    const ignore = page.locator(".recovery-banner button").last();
    if ((await ignore.count()) > 0) await ignore.click();
    await page.locator(`[data-testid="project-card"][data-project-path="studio/projects/${IDS.missing}.json"]`).click();
    await waitProject(`studio/projects/${IDS.missing}.json`, IDS.missing);
    await waitPlayer();
    await rightTab(/诊断|Diagnostics/);
    await page.waitForFunction(() => document.querySelectorAll(".diag-row").length > 0, undefined, { timeout: 10000 });
    const diagText = await page.locator(".diag-list").innerText();
    check(diagText.includes("ASSET_MISSING") && diagText.includes("no-such-e2e-file.mp3"), "diagnostics pinpoints missing asset id and path");
    check((await page.locator(".diag-badge").innerText()).includes("1"), "top bar error badge counts missing asset");
    await page.locator(".right-panel button", { hasText: /运行诊断|Run diagnostics/ }).click();
    await page.waitForTimeout(800);
    check((await page.locator(".right-panel .notice-text").innerText()).includes("缺失素材 1"), "server diagnostics confirms 1 missing asset");
    await gotoView(/^渲染$|^Render$/);
    await page.locator(".render-view").waitFor({ state: "visible" });
    check((await page.locator(".render-form .error-box").innerText()).includes("no-such-e2e-file.mp3"), "Render center explains blocking missing asset");
    check(await page.locator('[data-testid="submit-render"]').isDisabled(), "Render submit is disabled while missing assets exist");
    await page.locator(".right-panel").waitFor({ state: "detached" }).catch(() => undefined);

    // security API checks
    const noToken = await rawApi("/api/projects");
    check(noToken.status === 403, "API rejects requests without Studio header");
    const queryToken = await rawApi("/api/projects?token=techshort-studio");
    check(queryToken.status === 403, "query token is not accepted on non-media API routes");
    const mediaOk = await rawApi("/api/media/file?path=public/assets/audio/click.mp3&token=techshort-studio", { headers: { range: "bytes=0-15" } });
    check(mediaOk.status === 206 || mediaOk.status === 200, "media endpoint serves local asset with query token (img/video src)");
    const staticAsset = await rawApi("/assets/audio/click.mp3", { headers: { range: "bytes=0-15" } });
    check(staticAsset.status === 206 || staticAsset.status === 200, "public asset library paths are served statically for previews");
    const mediaTraversal = await rawApi("/api/media/file?path=../../package.json&token=techshort-studio");
    check(mediaTraversal.status === 400, "media endpoint rejects path traversal");
    const mediaDisallowed = await rawApi("/api/media/file?path=examples/rest-api.json&token=techshort-studio");
    check(mediaDisallowed.status === 400, "media endpoint rejects files outside media prefixes");
    const badSvg = await rawApi("/api/assets/upload?name=studio-e2e-evil.svg", {
      method: "POST",
      headers: { "x-techshort-studio": "techshort-studio", "content-type": "application/octet-stream" },
      body: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    });
    check(badSvg.status === 400 && !fileExists("public/assets/uploads/studio-e2e-evil.svg"), "upload rejects SVG containing scripts");
    const badExt = await rawApi("/api/assets/upload?name=studio-e2e-evil.exe", {
      method: "POST",
      headers: { "x-techshort-studio": "techshort-studio", "content-type": "application/octet-stream" },
      body: "MZ",
    });
    check(badExt.status === 400, "upload rejects non-whitelisted extensions");
    const exampleHashBefore = sha256File("examples/rest-api.json");
    const overwriteExample = await api("/api/projects/save", {
      method: "POST",
      body: JSON.stringify({ path: "examples/rest-api.json", spec: missingSpec }),
    });
    check(overwriteExample.status === 409, "saving over an example without explicit confirmation is refused");
    check(sha256File("examples/rest-api.json") === exampleHashBefore, "examples/rest-api.json bytes are unchanged after refused overwrite");
    // Validation-only projects are no longer needed; remove them and refresh the real list before storyboard screenshots.
    for (const id of [IDS.fresh, IDS.broken, IDS.missing]) {
      rmSync(resolve(ROOT, "studio/projects", `${id}.json`), { force: true });
      rmSync(resolve(ROOT, "studio/snapshots", id), { recursive: true, force: true });
      rmSync(resolve(ROOT, "studio/recovery", `${id}.json`), { force: true });
    }
    await page.reload({ waitUntil: "networkidle" });
    await page.locator(".topbar").waitFor({ state: "visible" });
    await gotoView(/工作区|Workspace/);
    await ensureProjectsPanel();
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await openCard("examples/rest-api.json", "rest-api");
    await waitPlayer();
    await page.waitForTimeout(500);
    phase = "main";
    await gotoView(/分镜|Storyboard/);
    await page.locator(".scene-cards").waitFor({ state: "visible" });
    check((await page.locator(".scene-card").count()) === 7, "storyboard renders one card per scene");
    const thumbStart = Date.now();
    await page.locator("button", { hasText: /生成场景缩略图|Generate thumbnails/ }).click();
    await page.waitForFunction(() => document.querySelectorAll(".scene-thumb img").length === 7, undefined, { timeout: 180000 });
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll(".scene-thumb img")).every((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0),
      undefined,
      { timeout: 30000 },
    );
    const thumbInfo = await page
      .locator(".scene-thumb img")
      .evaluateAll((imgs) => imgs.map((img) => ({ w: (img as HTMLImageElement).naturalWidth, h: (img as HTMLImageElement).naturalHeight, src: (img as HTMLImageElement).src })));
    check(
      thumbInfo.length === 7 && thumbInfo.every((t) => t.w === 1080 && t.h === 1920 && t.src.includes("/api/media/file?")),
      `7 real 1080×1920 thumbnails loaded via media endpoint (${Date.now() - thumbStart}ms)`,
    );
    await dismissToasts();
    await screenshot(SCREENSHOTS.storyboard);
    await page.locator("button", { hasText: /^Markdown$/ }).click();
    await page.locator(".markdown-preview").waitFor({ state: "visible" });
    const markdown = await page.locator(".markdown-preview").innerText();
    check(markdown.includes("hook") && markdown.includes("problem") && markdown.length > 800, "storyboard Markdown preview reflects compiled scenes");
    const [mdDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("button", { hasText: /下载 \.md|Download \.md/ }).click(),
    ]);
    const mdPath = resolve(ROOT, "out/studio-e2e-storyboard.md");
    await mdDownload.saveAs(mdPath);
    check(existsSync(mdPath) && readFileSync(mdPath, "utf8").includes("problem"), "storyboard .md download writes real file");
    const srtButton = page.locator("button", { hasText: /导出 SRT|Export SRT/ });
    if (!(await srtButton.isDisabled())) {
      const [srtDownload] = await Promise.all([page.waitForEvent("download"), srtButton.click()]);
      const srtPath = resolve(ROOT, "out/studio-e2e-captions.srt");
      await srtDownload.saveAs(srtPath);
      check(existsSync(srtPath) && readFileSync(srtPath, "utf8").includes("-->"), "SRT download contains real subtitle cues");
    } else {
      check(false, "rest-api storyboard should export SRT captions");
    }
    await dismissToasts();

    // ============================================================
    // 14. Render center via UI: still + 6s MP4
    // ============================================================
    console.log("\n[14] Render center via UI");
    await openCard(savePath, IDS.rest);
    await waitPlayer();
    await gotoView(/^渲染$|^Render$/);
    await page.locator(".render-view").waitFor({ state: "visible" });
    check((await page.locator(".render-form .error-box").count()) === 0, "Render center is unblocked for saved clean project");
    const openedRest = await api("/api/projects/open", { method: "POST", body: JSON.stringify({ path: savePath }) });
    check(openedRest.status === 200 && openedRest.body.spec?.id === IDS.rest, "server opens saved studio project for hashing");
    const baselineHash = createHash("sha256").update(JSON.stringify(openedRest.body.spec)).digest("hex").slice(0, 12);

    await page.locator(".render-form .segmented button", { hasText: /单帧 PNG|Still PNG/ }).click();
    await page.waitForTimeout(250);
    const frameField = page.locator(".render-form label.field").filter({ hasText: /帧号|Frame/ }).locator("input").first();
    await frameField.fill("30");
    await frameField.blur();
    await page.locator('[data-testid="render-output"]').fill("out/studio-e2e-frame.png");
    const stillJob = await submitAndFindJob("out/studio-e2e-frame.png", async () => {
      await page.locator('[data-testid="submit-render"]').click();
    });
    check(stillJob.request.mode === "still" && stillJob.request.frame === 30, "UI submits still job at frame 30");
    check(stillJob.specHash === baselineHash, "still job freezes the submitted spec hash");
    const stillDone = await waitJob(stillJob.id, (job) => job.status === "done" || job.status === "failed", "still job done", 120000);
    check(stillDone.status === "done", `still job completes (${stillDone.error ?? "ok"})`);
    check(fileExists("out/studio-e2e-frame.png"), "still PNG file exists");
    const stillStat = stillDone.metadata;
    check(stillStat.kind === "still" && stillStat.width === 1080 && stillStat.height === 1920 && stillStat.bytes > 10000, "still metadata reports real 1080×1920 PNG bytes");
    const stillProbe = probe("out/studio-e2e-frame.png");
    check(stillProbe.video?.width === 1080 && stillProbe.video?.height === 1920, "independent ffprobe confirms still dimensions");
    await page.waitForFunction(
      (id: string) => document.querySelector(`.job-card[data-job-id="${id}"]`)?.getAttribute("data-job-status") === "done",
      stillDone.id,
      { timeout: 15000 },
    );
    await page.waitForFunction(
      (id: string) => {
        const img = document.querySelector(`.job-card[data-job-id="${id}"] .job-preview img`) as HTMLImageElement | null;
        return Boolean(img && img.complete && img.naturalWidth === 1080 && img.naturalHeight === 1920);
      },
      stillDone.id,
      { timeout: 15000 },
    );
    check(true, "UI job card polls to done and loads real PNG preview");

    // video 6s clip
    await page.locator(".render-form .segmented button", { hasText: /视频 MP4|Video MP4/ }).click();
    await page.waitForTimeout(300);
    await page.locator('[data-testid="render-output"]').fill("out/studio-e2e-clip.mp4");
    await page.locator(".render-form button", { hasText: /6s/ }).first().click();
    await page.waitForTimeout(250);
    const clipJob = await submitAndFindJob("out/studio-e2e-clip.mp4", async () => {
      await page.locator('[data-testid="submit-render"]').click();
    });
    check(clipJob.request.mode === "video" && clipJob.request.from === 0 && clipJob.request.to === 180, "UI submits 6s video clip [0,180) from playhead 0");
    check(clipJob.request.loudnorm === true, "video job requests loudness normalization");
    const clipDone = await waitJob(clipJob.id, (job) => job.status === "done" || job.status === "failed", "6s clip render done", 240000);
    check(clipDone.status === "done", `6s clip job completes (${clipDone.error ?? "ok"})`);
    const clipMeta = clipDone.metadata;
    check(clipMeta.kind === "video" && clipMeta.width === 1080 && clipMeta.height === 1920, "clip metadata reports 1080×1920");
    check(Math.abs(clipMeta.fps - 30) < 0.01 && clipMeta.nbFrames === 180 && clipMeta.videoCodec === "h264", "clip metadata: 30fps, 180 frames, h264");
    check(clipMeta.audioCodec === "aac" && clipMeta.sampleRate === 48000, "clip metadata: AAC 48kHz audio track");
    check(clipMeta.loudness && Math.abs(clipMeta.loudness.integrated + 15) <= 1.5 && clipMeta.loudness.truePeak <= -1, `clip loudness normalized (${clipMeta.loudness?.integrated} LUFS / ${clipMeta.loudness?.truePeak} dBTP)`);
    check(Math.abs(clipMeta.durationSec - 6) < 0.1 && clipMeta.bytes > 50000, "clip duration ≈ 6s and file non-empty");
    const clipProbe = probe("out/studio-e2e-clip.mp4");
    check(clipProbe.video?.codec_name === "h264" && Number(clipProbe.video?.nb_frames) === 180, "independent ffprobe confirms h264 180 frames");
    check(clipProbe.audio?.codec_name === "aac" && Number(clipProbe.audio?.sample_rate) === 48000, "independent ffprobe confirms AAC 48kHz");
    check(clipProbe.video?.pix_fmt === "yuv420p", "ffprobe confirms yuv420p pixel format");
    const mediaRange = await rawApi("/api/media/file?path=out/studio-e2e-clip.mp4&token=techshort-studio", { headers: { range: "bytes=0-99" } });
    check(mediaRange.status === 206 && mediaRange.headers.get("content-type") === "video/mp4", "rendered MP4 streams via media endpoint with Range support");
    await page.waitForFunction(
      (id: string) => document.querySelector(`.job-card[data-job-id="${id}"]`)?.getAttribute("data-job-status") === "done",
      clipDone.id,
      { timeout: 15000 },
    );
    await page.waitForFunction(
      (id: string) => {
        const card = document.querySelector(`.job-card[data-job-id="${id}"]`);
        const text = card?.textContent ?? "";
        const video = card?.querySelector("video") as HTMLVideoElement | null;
        return text.includes("180 帧") && text.includes("h264 + aac") && Boolean(video && (video.readyState >= 1 || video.error === null));
      },
      clipDone.id,
      { timeout: 20000 },
    );
    check(true, "UI job card shows real ffprobe metadata and video preview element");
    await dismissToasts();
    await page.locator(".render-view").evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.waitForTimeout(250);
    await screenshot(SCREENSHOTS.render);
    await page.locator(".render-view").evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(300);
    await screenshot(SCREENSHOTS.renderJobs);

    // ============================================================
    // 15. Deterministic still & frozen spec while editing
    // ============================================================
    console.log("\n[15] Deterministic output & frozen submit-time spec");
    const frozenStillResp = await api("/api/render/jobs", {
      method: "POST",
      body: JSON.stringify({
        spec: openedRest.body.spec,
        request: { mode: "still", outputPath: "out/studio-e2e-frame-frozen.png", frame: 30, scale: 1 },
      }),
    });
    check(frozenStillResp.status === 200, "API submits second identical still job");
    const frozenStillDone = await waitJob(frozenStillResp.body.job.id, (job) => job.status === "done" || job.status === "failed", "frozen still done", 120000);
    check(frozenStillDone.status === "done" && frozenStillDone.specHash === baselineHash, "frozen still completes with same specHash");
    check(sha256File("out/studio-e2e-frame.png") === sha256File("out/studio-e2e-frame-frozen.png"), "two independent still renders are byte-identical (deterministic)");

    // Submit a 6s clip, edit the spec in UI while it renders, verify job uses submit-time snapshot.
    await gotoView(/工作区|Workspace/);
    await waitPlayer();
    const beforeFrozenJobs = await currentJobIds();
    const frozenClipResp = await api("/api/render/jobs", {
      method: "POST",
      body: JSON.stringify({
        spec: openedRest.body.spec,
        request: { mode: "video", outputPath: "out/studio-e2e-clip-frozen.mp4", from: 30, to: 210, crf: 21, concurrency: 2, scale: 1, loudnorm: true },
      }),
    });
    check(frozenClipResp.status === 200, "API submits long render job for snapshot isolation test");
    const frozenClipId = frozenClipResp.body.job.id as string;
    await selectLayer("hook", "title");
    const frozenContent = page.locator(".right-panel label.field").filter({ hasText: /内容|Content/ }).locator("textarea").first();
    const frozenOriginal = await frozenContent.inputValue();
    await frozenContent.fill(`${frozenOriginal}（渲染中编辑）`);
    await frozenContent.blur();
    await waitDirty(true);
    const duringJob = await getJob(frozenClipId);
    check(
      (duringJob.status === "running" || duringJob.status === "queued") && duringJob.status !== "done",
      `UI edit completed while render job still active (status=${duringJob.status}, stage=${duringJob.stage})`,
    );
    check((await playerText()).includes("渲染中编辑"), "Player shows the edit while render is in flight");
    const frozenClipDone = await waitJob(frozenClipId, (job) => job.status === "done" || job.status === "failed", "frozen clip done", 240000);
    check(frozenClipDone.status === "done" && frozenClipDone.specHash === baselineHash, "in-flight job finishes with original submit-time specHash");
    check(frozenClipDone.metadata.nbFrames === 180 && frozenClipDone.metadata.width === 1080, "in-flight job rendered original 180-frame 1080×1920 clip");
    check((await playerText()).includes("渲染中编辑") && (await isDirty()), "current editor state is still the user's edit, untouched by render");
    await page.keyboard.press("Control+z");
    await waitDirty(false);
    await page.waitForTimeout(300);
    check((await playerText()).includes("页面先出现") && !(await playerText()).includes("渲染中编辑"), "undo returns editor to saved spec after isolation test");
    const allFrozenJobs = await currentJobIds();
    check(frozenClipId !== stillDone.id && allFrozenJobs.has(clipDone.id) && !beforeFrozenJobs.has(frozenClipId), "render job ids are unique per submission");
    await dismissToasts();

    // ============================================================
    // 16. Cancel running/queued jobs and retry
    // ============================================================
    console.log("\n[16] Cancel & retry");
    await dismissToasts();
    const runJobResp = await api("/api/render/jobs", {
      method: "POST",
      body: JSON.stringify({
        spec: openedRest.body.spec,
        request: { mode: "video", outputPath: "out/studio-e2e-cancel-run.mp4", from: 0, to: 1080, crf: 23, concurrency: 2, scale: 1, loudnorm: false },
      }),
    });
    check(runJobResp.status === 200, "API accepts long running job for cancel test");
    const runJobId = runJobResp.body.job.id as string;
    await waitJob(runJobId, (job) => job.status === "running", "long job enters running", 30000);
    await page.waitForTimeout(700);
    const cancelRunning = await api(`/api/render/jobs/${runJobId}/cancel`, { method: "POST" });
    check(cancelRunning.status === 200, "cancel request accepted for running job");
    const cancelledRun = await waitJob(runJobId, (job) => job.status === "cancelled" || job.status === "done" || job.status === "failed", "running job cancelled", 60000);
    check(cancelledRun.status === "cancelled", `running job ends cancelled (status=${cancelledRun.status})`);
    await waitActiveIdle();
    check(!fileExists("out/studio-e2e-cancel-run.mp4"), "cancelled running job leaves no output file");

    // running A + queued B; cancel queued B first, then A
    const jobAResp = await api("/api/render/jobs", {
      method: "POST",
      body: JSON.stringify({
        spec: openedRest.body.spec,
        request: { mode: "video", outputPath: "out/studio-e2e-queue-a.mp4", from: 0, to: 1080, crf: 23, concurrency: 2, scale: 1, loudnorm: false },
      }),
    });
    const jobAId = jobAResp.body.job.id as string;
    const jobBResp = await api("/api/render/jobs", {
      method: "POST",
      body: JSON.stringify({
        spec: openedRest.body.spec,
        request: { mode: "still", outputPath: "out/studio-e2e-queue-b.png", frame: 12, scale: 1 },
      }),
    });
    check(jobAResp.status === 200 && jobBResp.status === 200, "queue accepts second job while first renders");
    const jobBId = jobBResp.body.job.id as string;
    const jobBInitial = await getJob(jobBId);
    check(jobBInitial.status === "queued", "second job stays queued behind active job (maxConcurrent=1)");
    const cancelB = await api(`/api/render/jobs/${jobBId}/cancel`, { method: "POST" });
    check(cancelB.status === 200 && cancelB.body.job.status === "cancelled", "queued job is cancelled immediately");
    check(!fileExists("out/studio-e2e-queue-b.png"), "cancelled queued job has no output");
    await waitJob(jobAId, (job) => job.status === "running" || job.status === "cancelled", "job A running", 20000);
    await api(`/api/render/jobs/${jobAId}/cancel`, { method: "POST" });
    const cancelledA = await waitJob(jobAId, (job) => job.status === "cancelled" || job.status === "done" || job.status === "failed", "job A cancelled", 60000);
    check(cancelledA.status === "cancelled" && !fileExists("out/studio-e2e-queue-a.mp4"), "cancelling active job A leaves no output");

    // retry the cancelled queued job B, then cancel the retried job
    await waitActiveIdle();
    const retryB = await api(`/api/render/jobs/${jobBId}/retry`, { method: "POST" });
    check(retryB.status === 200 && retryB.body.job.id !== jobBId, "retry of cancelled job creates a new job id");
    const retried = retryB.body.job;
    check(retried.request.outputPath === "out/studio-e2e-queue-b.png" && retried.specHash === jobBResp.body.job.specHash, "retried job keeps submitted request and spec snapshot");
    await waitJob(retried.id, (job) => job.status === "queued" || job.status === "running" || job.status === "done", "retried job starts", 20000);
    const cancelRetry = await api(`/api/render/jobs/${retried.id}/cancel`, { method: "POST" });
    check(cancelRetry.status === 200, "retried job can be cancelled");
    const cancelledRetry = await waitJob(retried.id, (job) => job.status === "cancelled" || job.status === "done" || job.status === "failed", "retried job cancelled", 60000);
    check(cancelledRetry.status === "cancelled" && !fileExists("out/studio-e2e-queue-b.png"), "cancelled retry leaves no output");
    await waitActiveIdle();

    // ============================================================
    // 17. Command palette, shortcuts, theme, language, focus mode
    // ============================================================
    console.log("\n[17] Command palette, shortcuts, themes, language");
    await gotoView(/工作区|Workspace/);
    await ensureProjectsPanel();
    await page.locator(".left-panel .panel-body").evaluate((el) => {
      el.scrollTop = 0;
    });
    await waitPlayer();
    await page.keyboard.press("Control+k");
    await page.locator(".palette").waitFor({ state: "visible" });
    await page.locator(".palette-input").fill("渲染");
    await page.waitForTimeout(250);
    check((await page.locator(".palette-item").count()) >= 2, "command palette filters commands");
    await dismissToasts();
    await screenshot(SCREENSHOTS.palette);
    await page.locator(".palette-input").fill("分镜");
    await page.waitForTimeout(200);
    await page.locator(".palette-item").first().click();
    await page.waitForTimeout(350);
    check((await page.locator(".app").getAttribute("data-view")) === "storyboard", "command palette switches to storyboard view");
    await gotoView(/工作区|Workspace/);
    await page.keyboard.press("Control+k");
    await page.locator(".palette").waitFor({ state: "visible" });
    await page.keyboard.press("Escape");
    await page.locator(".palette").waitFor({ state: "hidden" });
    check(true, "Escape closes command palette");

    await page.locator(".topbar button[title*='快捷键'], .topbar button[aria-label='Shortcuts']").first().click();
    await page.locator(".modal").waitFor({ state: "visible" });
    check((await page.locator(".shortcut-table tr").count()) >= 8, "shortcuts dialog lists keyboard shortcuts");
    await page.keyboard.press("Escape");
    await page.locator(".modal").waitFor({ state: "hidden" });

    const themeButton = page.locator('.topbar button[aria-label="UI theme"]');
    const themeBefore = await page.locator(".app").getAttribute("data-ui-theme");
    await themeButton.click();
    await page.waitForTimeout(250);
    const themeAfter = await page.locator(".app").getAttribute("data-ui-theme");
    check(themeAfter !== undefined && themeAfter !== themeBefore, `UI theme toggles (${themeBefore} → ${themeAfter})`);
    await themeButton.click();
    await page.waitForTimeout(200);
    check((await page.locator(".app").getAttribute("data-ui-theme")) === themeBefore, "UI theme toggles back");

    const langButton = page.locator('.topbar button[aria-label="Language"]');
    await langButton.click();
    await page.waitForTimeout(300);
    check((await page.locator(".topbar").innerText()).includes("Workspace") && (await page.locator(".topbar").innerText()).includes("Save"), "language toggle switches UI to English");
    await langButton.click();
    await page.waitForTimeout(300);
    check((await page.locator(".topbar").innerText()).includes("工作区") && (await page.locator(".topbar").innerText()).includes("保存"), "language toggle returns UI to Chinese");

    await page.locator(".topbar button[title*='专注']").first().click();
    await page.waitForTimeout(250);
    check((await page.locator(".app.is-focus").count()) === 1, "focus mode hides panels");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    check((await page.locator(".app.is-focus").count()) === 0, "Escape exits focus mode");

    // ============================================================
    // 18. Render history persists across server restart
    // ============================================================
    console.log("\n[18] Persistence across server restart");
    const secondHandle = createStudioServer({ root: ROOT, port: 0, host: "127.0.0.1", quiet: true });
    await secondHandle.ready;
    const persistedClip = secondHandle.queue.list().find((job) => job.id === clipDone.id);
    check(Boolean(persistedClip && persistedClip.status === "done" && persistedClip.metadata?.nbFrames === 180), "render history persists on disk across server restart");
    await secondHandle.close();

    // ============================================================
    // Final assertions, evidence copy, summary
    // ============================================================
    console.log(`[e2e] main-phase console issues: ${JSON.stringify(consoleIssues)}`);
    console.log(`[e2e] validation-phase console messages (intentional missing-asset errors etc.): ${validationConsole.length}`);
    check(consoleIssues.length === 0, `no unexpected console errors/warnings during main flows (${consoleIssues.length})`);
    check(pageErrors.length === 0, `no uncaught page errors (${pageErrors.length})`);
    check(consoleIssues.every((line) => !line.includes("Minified React error")), "no React runtime errors");
    console.log(`[e2e] validation-phase console messages (intentional missing-asset 404s etc.): ${validationConsole.length}`);

    copyFileSync(resolve(ROOT, "out/studio-e2e-frame.png"), resolve(DOCS_DIR, "evidence-still.png"));
    copyFileSync(resolve(ROOT, "out/studio-e2e-clip.mp4"), resolve(DOCS_DIR, "evidence-clip.mp4"));
    const summaryCheckName = "E2E summary written to docs/studio/e2e-summary.json";
    const summary = {
      ranAt: new Date().toISOString(),
      browser: browserPath,
      checks: checks.length + 1,
      checkNames: [...checks, summaryCheckName],
      examples: ["rest-api", "data-story", "code-execution"],
      still: { outputPath: "out/studio-e2e-frame.png", metadata: stillDone.metadata, sha256: sha256File("out/studio-e2e-frame.png") },
      clip: { outputPath: "out/studio-e2e-clip.mp4", metadata: clipDone.metadata, sha256: sha256File("out/studio-e2e-clip.mp4") },
      determinism: {
        secondStillSha256: sha256File("out/studio-e2e-frame-frozen.png"),
        identical: sha256File("out/studio-e2e-frame.png") === sha256File("out/studio-e2e-frame-frozen.png"),
      },
      frozenRender: { jobId: frozenClipId, specHash: frozenClipDone.specHash, nbFrames: frozenClipDone.metadata.nbFrames, editedDuringRender: true },
      cancel: { runningJob: runJobId, retriedJob: retried.id, queuedCancelledJob: jobBId },
      snapshots: { total: snaps2.body.snapshots.length, restoredTopic: "E2E topic v2" },
      security: {
        invalidSvgRejected: true,
        traversalRejected: true,
        exampleOverwriteRefused: true,
        uploadQueryTokenScope: "media-only",
      },
      screenshots: Object.values(SCREENSHOTS),
      evidence: { still: "docs/studio/evidence-still.png", clip: "docs/studio/evidence-clip.mp4" },
      validationConsoleMessages: validationConsole,
      dialogs,
    };
    writeFileSync(resolve(DOCS_DIR, "e2e-summary.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    check(fileExists("docs/studio/e2e-summary.json"), summaryCheckName);
    succeeded = true;
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (handle) await handle.close().catch(() => undefined);
    cleanupProjects();
    cleanupOutputs(false);
    for (const id of ["rest-api", "data-story"]) {
      if (!recoveryPreexisting.has(id)) rmSync(resolve(ROOT, "studio/recovery", `${id}.json`), { force: true });
    }
    if (!succeeded) console.error(`[e2e] FAILED after ${checks.length} passed checks`);
  }
}

main()
  .then(() => {
    console.log(`\n[e2e] PASSED ${checks.length} checks`);
  })
  .catch((error) => {
    console.error("\n[e2e] ERROR:", error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
