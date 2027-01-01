/**
 * TechShort Studio editing E2E — P1/P2 closed loop:
 * camera keyframes, captions, audio source trims/fades, asset drops,
 * multi-select/lock, inline text, track locks/output hide, cubic-bezier UI,
 * save/reopen persistence and preview vs real render evidence.
 */
import { chromium, firefox, webkit, type Browser, type BrowserType, type Page } from "playwright-core";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer, type StudioServerHandle } from "../server/server";

const ROOT = resolve(".");
const PORT = Number(process.env.STUDIO_EDIT_E2E_PORT ?? 4326);
const BASE = `http://127.0.0.1:${PORT}`;
const DOCS_DIR = resolve(ROOT, "docs/studio");
const PROJECT_PATH = "studio/projects/studio-e2e-edit.json";
const PROJECT_ID = "studio-e2e-edit";
const OUTPUTS = [
  "out/studio-edit-preview.png",
  "out/studio-edit-clip.mp4",
  "out/studio-edit-table.png",
];
const checks: string[] = [];

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`CHECK FAILED: ${message}`);
  checks.push(message);
  console.log(`  ✓ ${message}`);
}

async function api(path: string, init: RequestInit = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "x-techshort-studio": "techshort-studio",
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    },
  });
  const text = await res.text();
  let body: any;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: res.status, body, text };
}

async function waitFor<T>(label: string, fn: () => Promise<T | null | false | undefined>, timeout = 30000, interval = 180): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error(`TIMEOUT: ${label}`);
    await new Promise((r) => setTimeout(r, interval));
  }
}

function cleanup(): void {
  rmSync(resolve(ROOT, PROJECT_PATH), { force: true });
  rmSync(resolve(ROOT, "studio/snapshots", PROJECT_ID), { recursive: true, force: true });
  rmSync(resolve(ROOT, "studio/recovery", `${PROJECT_ID}.json`), { force: true });
  for (const file of OUTPUTS) rmSync(resolve(ROOT, file), { force: true });
  const historyFile = resolve(ROOT, "studio/renders/jobs.json");
  if (existsSync(historyFile)) {
    try {
      const jobs = JSON.parse(readFileSync(historyFile, "utf8")) as any[];
      const own = new Set(OUTPUTS);
      const kept = jobs.filter((job) => !own.has(job?.request?.outputPath));
      for (const job of jobs) {
        if (!kept.includes(job) && typeof job?.id === "string") rmSync(resolve(ROOT, "studio/renders/specs", `${job.id}.json`), { force: true });
      }
      if (kept.length !== jobs.length) writeFileSync(historyFile, JSON.stringify(kept, null, 2), "utf8");
    } catch {
      // ignore corrupt history
    }
  }
}

function probe(file: string): any {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  const data = JSON.parse(result.stdout) as { streams?: any[] };
  return { video: data.streams?.find((s) => s.codec_type === "video"), audio: data.streams?.find((s) => s.codec_type === "audio") };
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("请先运行 npm run studio:build");
  mkdirSync(DOCS_DIR, { recursive: true });
  rmSync(resolve(ROOT, PROJECT_PATH), { force: true });
  cleanup();
  let handle: StudioServerHandle | null = null;
  let browser: Browser | null = null;
  let succeeded = false;
  try {
    handle = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
    await handle.ready;
    const rawBrowser = process.env.STUDIO_E2E_BROWSER ?? "edge";
    const browserChoice = rawBrowser === "chromium" || rawBrowser === "firefox" || rawBrowser === "webkit" ? rawBrowser : "edge";
    const launcher: BrowserType = browserChoice === "firefox" ? firefox : browserChoice === "webkit" ? webkit : chromium;
    const defaultEdge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
    const edgePath = process.env.STUDIO_EDGE_PATH ?? (existsSync(defaultEdge) ? defaultEdge : null);
    const browserPath =
      browserChoice === "edge"
        ? edgePath
        : browserChoice === "chromium"
          ? (process.env.STUDIO_CHROMIUM_PATH ?? null)
          : null;
    if (browserPath && !existsSync(browserPath)) throw new Error(`E2E browser not found: ${browserPath} (STUDIO_E2E_BROWSER=${browserChoice})`);
    console.log(`[edit-e2e] browser=${browserChoice}${browserPath ? ` ${browserPath}` : ""}`);
    const browserSuffix = browserChoice === "edge" ? "" : `-${browserChoice}`;
    browser = await launcher.launch({ ...(browserPath ? { executablePath: browserPath } : {}), headless: true });
    console.log(`[edit-e2e] browser version ${browser.version()}`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page: Page = await context.newPage();
    page.setDefaultTimeout(20000);
    const dialogs: string[] = [];
    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.message());
      await dialog.accept();
    });
    const consoleIssues: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
    page.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") consoleIssues.push(`[${msg.type()}] ${msg.text()}`);
    });

    async function statusBar(): Promise<LocatorState> {
      return {
        frame: Number(await page.locator('[data-testid="statusbar"]').getAttribute("data-playhead")),
        dirty: (await page.locator('[data-testid="statusbar"]').getAttribute("data-dirty")) === "true",
      };
    }
    type LocatorState = { frame: number; dirty: boolean };    async function waitDirty(expected: boolean): Promise<void> {
      await page.waitForFunction((v) => document.querySelector('[data-testid="statusbar"]')?.getAttribute("data-dirty") === String(v), expected, { timeout: 10000 });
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
      await page.waitForTimeout(350);
      const recovery = page.locator(".recovery-banner button").last();
      if ((await recovery.count()) > 0) await recovery.click();
    }
    async function ensureProjectsTab(): Promise<void> {
      if ((await page.locator(".left-panel").count()) === 0) {
        await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
      }
      await page.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first().click();
      await page.waitForTimeout(150);
    }
    async function openProject(path: string, id: string): Promise<void> {
      await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
      await ensureProjectsTab();
      const card = page.locator(`[data-testid="project-card"][data-project-path="${path}"]`);
      await card.waitFor({ state: "visible" });
      await card.scrollIntoViewIfNeeded();
      await card.click();
      await waitProject(path, id);
      await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
      await page.waitForTimeout(450);
    }
    async function propsTab(): Promise<void> {
      await page.locator('.right-panel [role="tab"]').filter({ hasText: /属性|Props/ }).first().click();
      await page.waitForTimeout(150);
    }
    async function jsonTab(): Promise<void> {
      await page.locator('.right-panel [role="tab"]').filter({ hasText: /^JSON$/ }).first().click();
      await page.waitForTimeout(150);
    }
    async function readSpec(): Promise<any> {
      await jsonTab();
      return JSON.parse(await page.locator('[data-testid="json-editor"]').inputValue());
    }
    async function setInlineText(value: string): Promise<void> {
      await page.locator(".inline-text-editor").evaluate((element, next) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
        setter?.call(element, next);
        element.dispatchEvent(new Event("input", { bubbles: true }));
      }, value);
      await page.waitForTimeout(120);
    }
    async function applyJsonMutation(mutator: (spec: any) => void): Promise<any> {
      await jsonTab();
      const spec = JSON.parse(await page.locator('[data-testid="json-editor"]').inputValue());
      mutator(spec);
      await page.locator('[data-testid="json-editor"]').evaluate((element, next) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
        setter?.call(element, next);
        element.dispatchEvent(new Event("input", { bubbles: true }));
      }, JSON.stringify(spec, null, 2));
      await page.waitForTimeout(120);
      await page.locator('[data-testid="json-apply"]').click();
      await page.waitForTimeout(300);
      return spec;
    }
    async function resetTimelineScroll(): Promise<void> {
      await page.locator(".timeline-body").evaluate((el) => {
        el.scrollLeft = 0;
        el.scrollTop = 0;
      });
      await page.waitForTimeout(120);
    }
    async function revealInTimeline(locator: ReturnType<Page["locator"]>): Promise<void> {
      await locator.scrollIntoViewIfNeeded();
      await page.waitForTimeout(160);
      const body = page.locator(".timeline-body");
      const bodyBox = await body.boundingBox();
      const itemBox = await locator.boundingBox();
      if (bodyBox && itemBox && itemBox.y < bodyBox.y + 32) {
        await body.evaluate((el, delta) => {
          el.scrollTop = Math.max(0, el.scrollTop - delta);
        }, 32 - (itemBox.y - bodyBox.y) + 2);
        await page.waitForTimeout(140);
      }
    }
    async function seekFrame(frame: number): Promise<void> {
      await page.locator(".timeline-body").evaluate((el) => {
        el.scrollLeft = 0;
      });
      const ppf = Number(await page.locator(".timeline-toolbar input[type=range]").inputValue());
      const ruler = page.locator('[data-testid="tl-ruler"]');
      const box = await ruler.boundingBox();
      check(Boolean(box), "timeline ruler visible");
      await page.mouse.click(box!.x + frame * ppf, box!.y + 14);
      await page.waitForTimeout(250);
    }
    async function screenshot(path: string): Promise<void> {
      await page.screenshot({ path: resolve(ROOT, path) });
      check(existsSync(resolve(ROOT, path)), `screenshot ${path}`);
    }
    function scene(spec: any, id: string): any {
      return spec.scenes.find((item: any) => item.id === id);
    }
    function action(spec: any, id: string): any {
      for (const sc of spec.scenes) {
        const found = sc.actions.find((item: any) => item.id === id);
        if (found) return found;
      }
      return null;
    }
    function sha(file: string): string {
      return createHash("sha256").update(readFileSync(resolve(ROOT, file))).digest("hex");
    }

    // ============================================================
    // 1. Create an editable studio project from the rest-api example
    // ============================================================
    console.log("\n[1] Create project from example");
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await openProject("examples/rest-api.json", "rest-api");
    await applyJsonMutation((spec) => {
      spec.id = PROJECT_ID;
      spec.topic = "E2E 编辑闭环：镜头、字幕、音频、曲线";
    });
    check(await statusBar().then((s) => s.dirty), "JSON id/topic edit marks project dirty");
    await page.keyboard.press("Control+s");
    await page.locator('[data-testid="saveas-path"]').waitFor({ state: "visible" });
    await page.locator('[data-testid="saveas-path"]').fill(PROJECT_PATH);
    await page.locator('[data-testid="saveas-confirm"]').click();
    await page.locator(".modal").waitFor({ state: "hidden" }).catch(() => page.waitForFunction(() => !document.querySelector(".modal")));
    await waitProject(PROJECT_PATH, PROJECT_ID);
    await waitDirty(false);
    check(existsSync(resolve(ROOT, PROJECT_PATH)), "studio-e2e-edit project file created");
    check(JSON.parse(readFileSync(resolve(ROOT, PROJECT_PATH), "utf8")).id === PROJECT_ID, "project file carries the new stable id");

    // ============================================================
    // 2. Camera keyframe add / drag / copy / delete strings
    // ============================================================
    console.log("\n[2] Camera keyframes");
    await resetTimelineScroll();
    await seekFrame(30);
    await page.locator('[data-testid="add-camera-keyframe"]').click();
    await page.waitForTimeout(400);
    await propsTab();
    let spec = await readSpec();
    const cameraActions = scene(spec, "hook").actions.filter((item: any) => item.kind === "camera");
    check(cameraActions.length === 1, "camera keyframe added to hook scene");
    const camera = cameraActions[0];
    const camStart = page.locator(`.tl-key[data-action-id="${camera.id}"][data-camera-role="shot-start"]`).first();
    check((await camStart.count()) === 1, "compiled camera keyframe has stable action id + shot-start role");
    await revealInTimeline(camStart);
    await page.waitForFunction(() => Array.from(document.querySelectorAll(".tl-key")).some((el) => el.classList.contains("is-selected")), undefined, { timeout: 10000 });
    let b = await camStart.boundingBox();
    check(Boolean(b), "camera shot-start marker visible");
    await page.mouse.move(b!.x + b!.width / 2, b!.y + b!.height / 2);
    await page.mouse.down();
    await page.mouse.move(b!.x + b!.width / 2 + 20, b!.y + b!.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    spec = await readSpec();
    const movedCamera = action(spec, camera.id);
    check(movedCamera && Number.isInteger(movedCamera.atFrame) && movedCamera.atFrame !== camera.atFrame, `camera atFrame changed by timeline drag (${camera.atFrame} → ${movedCamera.atFrame})`);
    await propsTab();
    const atField = page.locator('.right-panel label.field').filter({ hasText: /起始 \(场景帧\)|atFrame/ }).locator("input").first();
    check((await atField.inputValue()) === String(movedCamera.atFrame), "Inspector atFrame matches JSON after camera drag");
    check((await page.locator(`.tl-key[data-action-id="${camera.id}"]`).count()) >= 2, "camera start/end keyframes stay linked to the same action");
    const beforeInvalidInspector = action(await readSpec(), camera.id).atFrame;
    await propsTab();
    await atField.fill("59");
    await atField.blur();
    await page.waitForTimeout(350);
    const afterInvalidInspector = action(await readSpec(), camera.id).atFrame;
    check(afterInvalidInspector === beforeInvalidInspector, "Inspector atFrame edit that would overflow the scene is rejected without changing JSON");
    check((await page.locator(".toast-stack").innerText()).match(/未应用|Not applied|超出|exceeds/) !== null, "invalid Inspector frame shows a rejection message");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    check(action(spec, camera.id).atFrame === camera.atFrame, "undo restores camera atFrame");
    await page.keyboard.press("Control+Shift+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    check(action(spec, camera.id).atFrame === movedCamera.atFrame, "redo restores moved camera atFrame");

    // marquee-select on the camera lane: rubber band over the start key only
    const camLane = page.locator(".tl-row").filter({ hasText: /镜头关键帧|Camera keys/ }).locator(".tl-lane");
    await page.locator(".timeline-body").evaluate((el) => {
      el.scrollLeft = 0;
      const row = Array.from(el.querySelectorAll(".tl-row")).find(
        (item) => item.textContent?.includes("镜头关键帧") || item.textContent?.includes("Camera keys"),
      ) as HTMLElement | undefined;
      if (row) el.scrollTop = Math.max(0, row.offsetTop - 90);
    });
    await page.waitForTimeout(200);
    const laneBox = await camLane.boundingBox();
    const startBox = await page.locator(`.tl-key[data-action-id="${camera.id}"][data-camera-role="shot-start"]`).first().boundingBox();
    check(Boolean(laneBox) && Boolean(startBox), "camera lane and start key are visible for marquee");
    const marqueeY = laneBox!.y + laneBox!.height / 2;
    const startCenterX = startBox!.x + startBox!.width / 2;
    const marqueeStartX = startCenterX - 34;
    const marqueeEndX = startCenterX + 34;
    await page.mouse.move(marqueeStartX, marqueeY);
    await page.mouse.down();
    await page.mouse.move(marqueeEndX, marqueeY, { steps: 6 });
    await page.waitForTimeout(120);
    check((await page.locator(".tl-marquee").count()) === 1, "timeline rubber band renders while dragging");
    await page.mouse.up();
    await page.waitForTimeout(300);
    check((await page.locator(".tl-marquee").count()) === 0, "timeline rubber band clears after release");
    check((await page.locator(`.tl-key[data-action-id="${camera.id}"][data-camera-role="shot-start"].is-selected`).count()) === 1, "marquee selects the camera keyframe action inside the band");
    check((await page.locator(`.tl-key[data-action-id="${camera.id}"].is-selected`).count()) === 2, "both shot-start/shot-end markers of the selected action are highlighted");
    check((await page.locator(".timeline-toolbar").innerText()).match(/1 (选中|selected)/) !== null, "marquee selection is reflected in the timeline toolbar");

    // ============================================================
    // 3. Caption action: add, trim, split, text edit
    // ============================================================
    console.log("\n[3] Caption actions");
    await resetTimelineScroll();
    await page.locator(".timeline-toolbar input[type=range]").fill("8");
    await page.waitForTimeout(200);
    await propsTab();
    await page.locator(".right-panel button", { hasText: /字幕动作|Caption/ }).first().click();
    await page.waitForTimeout(400);
    spec = await readSpec();
    const caption = scene(spec, "hook").actions.find((item: any) => item.kind === "caption");
    check(Boolean(caption) && Number.isInteger(caption.durationFrames), "caption action added through Inspector");
    await propsTab();
    const capClip = page.locator(`.clip-caption[data-action-id="${caption.id}"]`);
    await revealInTimeline(capClip);
    b = await capClip.boundingBox();
    check(Boolean(b), "caption clip visible in timeline");
    const capLeft = capClip.locator(".clip-handle-left");
    b = await capLeft.boundingBox();
    await page.mouse.move(b!.x + 3, b!.y + 6);
    await page.mouse.down();
    await page.mouse.move(b!.x + 19, b!.y + 6, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    spec = await readSpec();
    const trimmed = action(spec, caption.id);
    check(trimmed.atFrame > caption.atFrame && trimmed.durationFrames === caption.durationFrames - (trimmed.atFrame - caption.atFrame), "caption left trim moves start and shortens duration by the same frames");
    check(trimmed.durationFrames >= 1, "caption remains at least one frame");
    await propsTab();
    await seekFrame(trimmed.atFrame + Math.floor(trimmed.durationFrames / 2));
    const splitButton = page.locator('[data-testid="split-caption"]');
    check(await splitButton.isEnabled(), "split-caption button enabled inside selected caption");
    await splitButton.click();
    await page.waitForTimeout(400);
    spec = await readSpec();
    const captions = scene(spec, "hook").actions.filter((item: any) => item.kind === "caption");
    check(
      captions.length === 2,
      `caption split into two stable action ids (got ${captions.length}: ${JSON.stringify(captions)}; toasts: ${(await page.locator(".toast-stack").innerText().catch(() => "")).replace(/\n/g, " | ")})`,
    );
    const [leftCap, rightCap] = captions.sort((x: any, y: any) => x.atFrame - y.atFrame);
    check(leftCap.durationFrames >= 1 && rightCap.durationFrames >= 1, "split halves both at least one frame");
    await propsTab();
    const textField = page.locator(".right-panel .action-editor textarea").first();
    await textField.waitFor({ state: "visible" });
    await textField.fill("拆分后的字幕文本");
    await textField.blur();
    await page.waitForTimeout(300);
    spec = await readSpec();
    check(action(spec, rightCap.id)?.payload.text === "拆分后的字幕文本", "caption text edit persists to JSON");

    // Caption-lane marquee → group scale → undo
    await propsTab();
    await resetTimelineScroll();
    await page.locator(".timeline-toolbar input[type=range]").fill("8");
    await page.locator(".timeline-body").evaluate((el) => {
      el.scrollLeft = 0;
      const row = Array.from(el.querySelectorAll(".tl-row")).find((item) => {
        const label = item.querySelector(".tl-label")?.textContent ?? "";
        return label.includes("字幕") || label.includes("Captions");
      }) as HTMLElement | undefined;
      if (row) el.scrollTop = Math.max(0, row.offsetTop - 90);
    });
    await page.waitForTimeout(250);
    const captionLane = page.locator(".tl-row").filter({ has: page.locator(".tl-label").filter({ hasText: /字幕|Captions/ }) }).locator(".tl-lane");
    const captionLaneBox = await captionLane.boundingBox();
    const leftClipBox = await page.locator(`.clip-caption[data-action-id="${leftCap.id}"]`).boundingBox();
    const rightClipBox = await page.locator(`.clip-caption[data-action-id="${rightCap.id}"]`).boundingBox();
    check(Boolean(captionLaneBox) && Boolean(leftClipBox) && Boolean(rightClipBox), "caption lane and both split clips are visible");
    // Use the very top of the lane: narration-derived read-only caption clips can
    // overlap the editable halves, but the lane background above them is always free.
    const captionLaneY = captionLaneBox!.y + 2.5;
    const captionMarqueeStart = Math.max(captionLaneBox!.x + 3, leftClipBox!.x - 8);
    const captionMarqueeEnd = Math.min(captionLaneBox!.x + captionLaneBox!.width - 3, rightClipBox!.x + rightClipBox!.width + 8);
    await page.mouse.move(captionMarqueeStart, captionLaneY);
    await page.mouse.down();
    await page.mouse.move(captionMarqueeEnd, captionLaneY, { steps: 6 });
    await page.waitForTimeout(120);
    check((await page.locator(".tl-marquee").count()) === 1, "caption lane marquee renders a rubber band");
    await page.mouse.up();
    await page.waitForTimeout(350);
    check((await page.locator(".tl-marquee").count()) === 0, "caption lane marquee clears after release");
    check((await page.locator(".timeline-toolbar").innerText()).match(/2 (选中|selected)/) !== null, "caption marquee selects both split halves");
    check((await page.locator(`.clip-caption[data-action-id="${leftCap.id}"].is-selected`).count()) === 1, "left caption half is selected");
    check((await page.locator(`.clip-caption[data-action-id="${rightCap.id}"].is-selected`).count()) === 1, "right caption half is selected");

    const beforeScale = scene(await readSpec(), "hook").actions.filter((item: any) => item.kind === "caption");
    const beforeLeft = beforeScale.find((item: any) => item.id === leftCap.id);
    const beforeRight = beforeScale.find((item: any) => item.id === rightCap.id);
    await propsTab();
    await page.locator('[data-testid="scale-actions-0.5"]').click();
    await page.waitForTimeout(400);
    spec = await readSpec();
    const scaledCaps = scene(spec, "hook").actions.filter((item: any) => item.kind === "caption");
    const scaledLeft = scaledCaps.find((item: any) => item.id === leftCap.id);
    const scaledRight = scaledCaps.find((item: any) => item.id === rightCap.id);
    check(Boolean(scaledLeft) && Boolean(scaledRight), "scaled group keeps both stable caption ids");
    check(scaledLeft.atFrame === beforeLeft.atFrame, "group scale anchors the first action start");
    check(scaledLeft.durationFrames === Math.max(1, Math.round(beforeLeft.durationFrames * 0.5)), "first caption duration halves");
    check(
      scaledRight.atFrame === beforeLeft.atFrame + Math.round((beforeRight.atFrame - beforeLeft.atFrame) * 0.5),
      `second caption start scales toward the anchor (${beforeRight.atFrame} → ${scaledRight.atFrame})`,
    );
    check(scaledRight.durationFrames === Math.max(1, Math.round(beforeRight.durationFrames * 0.5)), "second caption duration halves");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    const restoredScale = scene(await readSpec(), "hook").actions.filter((item: any) => item.kind === "caption");
    check(
      restoredScale.find((item: any) => item.id === leftCap.id).durationFrames === beforeLeft.durationFrames &&
        restoredScale.find((item: any) => item.id === rightCap.id).durationFrames === beforeRight.durationFrames &&
        restoredScale.find((item: any) => item.id === rightCap.id).atFrame === beforeRight.atFrame,
      "undo restores the whole group scale exactly",
    );

    // ============================================================
    // 4. Audio asset drop + source trims + fades
    // ============================================================
    console.log("\n[4] Audio clip editing");
    await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
    await page.locator('.clip-scene[data-scene-id="request"]').dblclick();
    await page.waitForTimeout(300);
    await page.locator('.left-panel [role="tab"]').filter({ hasText: /素材|Assets/ }).click();
    await page.waitForTimeout(250);
    await resetTimelineScroll();
    await page.locator(".timeline-toolbar input[type=range]").fill("8");
    await page.waitForTimeout(200);
    const sfxLane = page.locator(".tl-row").filter({ hasText: /音效|SFX/ }).last().locator(".tl-lane");
    await revealInTimeline(sfxLane);
    const audioAsset = page.locator(".asset-row", { hasText: "click.mp3" }).first();
    const beforeAudioIds = new Set(scene(await readSpec(), "request").actions.filter((item: any) => item.kind === "audio").map((item: any) => item.id));
    await audioAsset.dragTo(sfxLane, { targetPosition: { x: 300 * 8, y: 10 } });
    await page.waitForTimeout(600);
    spec = await readSpec();
    const newAudio = scene(spec, "request").actions.find((item: any) => item.kind === "audio" && !beforeAudioIds.has(item.id));
    check(Boolean(newAudio), "audio asset drag creates a new audio action with stable id");
    check(newAudio.payload.sourceInFrame === 0 && newAudio.durationFrames >= 1, "dropped audio starts at source frame 0 and has a real timeline duration");
    const audioClip = page.locator(`.clip-audio[data-action-id="${newAudio.id}"]`);
    await revealInTimeline(audioClip);
    check((await audioClip.count()) === 1, "dropped audio clip appears on the SFX timeline track");
    await page.locator(".timeline-body").evaluate((el) => {
      el.scrollLeft = Math.max(0, 300 * 8 - 120);
    });
    await page.waitForTimeout(200);
    const sfxLaneBox = await sfxLane.boundingBox();
    const audioBox = await audioClip.boundingBox();
    check(Boolean(sfxLaneBox) && Boolean(audioBox), "SFX lane exposes the dropped clip geometry");
    const sfxY = sfxLaneBox!.y + 2.5;
    const sfxMarqueeStart = Math.max(sfxLaneBox!.x + 3, audioBox!.x - 8);
    const sfxMarqueeEnd = Math.min(sfxLaneBox!.x + sfxLaneBox!.width - 3, audioBox!.x + audioBox!.width + 8);
    await page.mouse.move(sfxMarqueeStart, sfxY);
    await page.mouse.down();
    await page.mouse.move(sfxMarqueeEnd, sfxY, { steps: 6 });
    await page.waitForTimeout(120);
    check((await page.locator(".tl-marquee").count()) === 1, "SFX lane marquee renders a rubber band");
    await page.mouse.up();
    await page.waitForTimeout(320);
    check((await page.locator(".tl-marquee").count()) === 0, "SFX lane marquee clears after release");
    check((await page.locator(".timeline-toolbar").innerText()).match(/1 (选中|selected)/) !== null, "SFX marquee selects the dropped audio action");
    check((await audioClip.evaluate((el) => el.classList.contains("is-selected"))), "dropped audio clip shows the selection state");
    const audioLeft = audioClip.locator(".clip-handle-left");
    b = await audioLeft.boundingBox();
    await page.mouse.move(b!.x + 3, b!.y + 6);
    await page.mouse.down();
    await page.mouse.move(b!.x + 11, b!.y + 6, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    spec = await readSpec();
    const trimmedAudio = action(spec, newAudio.id);
    const startDelta = trimmedAudio.atFrame - newAudio.atFrame;
    check(startDelta === 1, `audio left trim moved timelineStart by 1 frame (${startDelta})`);
    check(trimmedAudio.payload.sourceInFrame === 1 && trimmedAudio.payload.sourceOutFrame === newAudio.payload.sourceOutFrame, "left trim advances sourceIn without moving sourceOut");
    check(trimmedAudio.durationFrames === newAudio.durationFrames - 1, "left trim reduces timeline duration");
    await propsTab();
    const trimmedAudioBox = await audioClip.boundingBox();
    check(Boolean(trimmedAudioBox) && trimmedAudioBox!.width > 0, "trimmed audio clip keeps a clickable box");
    await audioClip.click({
      position: {
        x: Math.max(1, Math.min(trimmedAudioBox!.width - 1, trimmedAudioBox!.width / 2)),
        y: Math.max(1, Math.min(trimmedAudioBox!.height - 1, trimmedAudioBox!.height / 2)),
      },
    });
    await page.waitForTimeout(250);
    const volume = page.locator('.right-panel label.field').filter({ hasText: /volume/ }).locator("input").first();
    await volume.fill("0.72");
    await volume.blur();
    const fadeIn = page.locator('.right-panel label.field').filter({ hasText: /淡入|fadeInFrames/ }).locator("input").first();
    await fadeIn.fill("2");
    await fadeIn.blur();
    const fadeOut = page.locator('.right-panel label.field').filter({ hasText: /淡出|fadeOutFrames/ }).locator("input").first();
    await fadeOut.fill("2");
    await fadeOut.blur();
    await page.waitForTimeout(350);
    spec = await readSpec();
    const editedAudio = action(spec, newAudio.id);
    check(editedAudio.payload.volume === 0.72 && editedAudio.payload.fadeInFrames === 2 && editedAudio.payload.fadeOutFrames === 2, "audio volume and frame fades persist to JSON");
    const assetPath = spec.assets.find((asset: any) => asset.id === editedAudio.payload.assetId)?.localPath;
    check(assetPath === "assets/audio/click.mp3", "audio trim never rewrites the source asset path");

    // ============================================================
    // 5. Image asset drop
    // ============================================================
    console.log("\n[5] Image drop");
    await page.locator('.left-panel [role="tab"]').filter({ hasText: /素材|Assets/ }).click();
    await page.waitForTimeout(200);
    const imageAsset = page.locator(".asset-row", { hasText: "techshort-mark.svg" }).first();
    const playerFrame = page.locator('[data-testid="player-frame"]');
    const beforeImages = scene(await readSpec(), "request").elements.filter((element: any) => element.type === "image").length;
    await imageAsset.dragTo(playerFrame, { targetPosition: { x: 120, y: 240 } });
    await page.waitForTimeout(500);
    spec = await readSpec();
    const images = scene(spec, "request").elements.filter((element: any) => element.type === "image");
    check(images.length === beforeImages + 1, "image asset dropped onto canvas creates one image element");
    check(spec.assets.some((asset: any) => asset.id === images[images.length - 1]?.assetId && asset.type === "image"), "dropped image registers a stable image asset id");
    check(await statusBar().then((s) => s.dirty), "asset drop marks project dirty");

    // ============================================================
    // 6. Multi-select, batch move, lock rejection, undo/redo
    // ============================================================
    console.log("\n[6] Multi-select & locks");
    await page.locator('.clip-scene[data-scene-id="hook"]').dblclick();
    await page.waitForTimeout(250);
    await seekFrame(30);
    const titleBox = page.locator('.el-box[data-element-id="title"]');
    await titleBox.click({ position: { x: 20, y: 8 } });
    await page.locator('.el-box[data-element-id="note"]').click({ position: { x: 20, y: 8 }, modifiers: ["Shift"] });
    await page.waitForTimeout(250);
    check((await page.locator(".el-box.is-selected").count()) === 2, "Shift-click selects two elements");
    await propsTab();
    const beforeRects = Object.fromEntries(
      (await readSpec()).scenes[0].elements.filter((element: any) => ["title", "note"].includes(element.id)).map((element: any) => [element.id, { ...element.rect }]),
    );
    await propsTab();
    b = await titleBox.boundingBox();
    await page.mouse.move(b!.x + 20, b!.y + 8);
    await page.mouse.down();
    await page.mouse.move(b!.x + 20, b!.y + 18, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    spec = await readSpec();
    const afterRects = Object.fromEntries(spec.scenes[0].elements.filter((element: any) => ["title", "note"].includes(element.id)).map((element: any) => [element.id, { ...element.rect }]));
    check(afterRects.title.y !== beforeRects.title.y && afterRects.note.y !== beforeRects.note.y, "batch drag moves both selected elements in one transaction");
    check(afterRects.title.y - beforeRects.title.y === afterRects.note.y - beforeRects.note.y, "batch move uses the same delta for all selected elements");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    const undoneRects = Object.fromEntries(spec.scenes[0].elements.filter((element: any) => ["title", "note"].includes(element.id)).map((element: any) => [element.id, { ...element.rect }]));
    check(undoneRects.title.y === beforeRects.title.y && undoneRects.note.y === beforeRects.note.y, "undo restores both moved elements exactly");
    await page.keyboard.press("Control+Shift+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    const redoRects = Object.fromEntries(spec.scenes[0].elements.filter((element: any) => ["title", "note"].includes(element.id)).map((element: any) => [element.id, { ...element.rect }]));
    check(redoRects.title.y === afterRects.title.y && redoRects.note.y === afterRects.note.y, "redo re-applies the batch move");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(250);

    // 3-element align / distribute / duplicate / delete through the real toolbar buttons
    const hookIds = ["title", "ui-panel", "note"];
    const rectsOf = (input: any) =>
      Object.fromEntries(
        scene(input, "hook").elements
          .filter((element: any) => hookIds.includes(element.id))
          .map((element: any) => [element.id, { ...element.rect }]),
      );
    await propsTab();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    await titleBox.click({ position: { x: 20, y: 8 } });
    await page.locator('.el-box[data-element-id="ui-panel"]').click({ position: { x: 20, y: 8 }, modifiers: ["Shift"] });
    await page.locator('.el-box[data-element-id="note"]').click({ position: { x: 20, y: 8 }, modifiers: ["Shift"] });
    await page.waitForTimeout(250);
    check((await page.locator(".el-box.is-selected").count()) === 3, "Shift-click selects three elements");
    const beforeAlign = rectsOf(await readSpec());
    await propsTab();
    await page.selectOption('[data-testid="align-elements"]', "vcenter");
    await page.waitForTimeout(400);
    const afterAlign = rectsOf(await readSpec());
    const alignMinY = Math.min(...hookIds.map((id) => beforeAlign[id].y));
    const alignMaxY = Math.max(...hookIds.map((id) => beforeAlign[id].y + beforeAlign[id].h));
    const alignCenter = (alignMinY + alignMaxY) / 2;
    check(
      hookIds.every((id) => Math.abs(afterAlign[id].y + afterAlign[id].h / 2 - alignCenter) <= 1),
      "align vcenter puts all three element centers on the same line",
    );
    check(afterAlign.note.y !== beforeAlign.note.y, "align moved the note vertically by a real transform");
    check(afterAlign.title.y !== beforeAlign.title.y, "align moved the title vertically by a real transform");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    const undoneAlign = rectsOf(await readSpec());
    check(
      hookIds.every((id) => undoneAlign[id].y === beforeAlign[id].y && undoneAlign[id].x === beforeAlign[id].x),
      "undo restores every rect after alignment",
    );
    await propsTab();
    const beforeDist = rectsOf(await readSpec());
    await propsTab();
    await page.locator('[data-testid="distribute-y"]').click();
    await page.waitForTimeout(400);
    const afterDist = rectsOf(await readSpec());
    const gapTop = afterDist["ui-panel"].y - (afterDist.title.y + afterDist.title.h);
    const gapBottom = afterDist.note.y - (afterDist["ui-panel"].y + afterDist["ui-panel"].h);
    check(Math.abs(gapTop - gapBottom) <= 1, `vertical distribute yields equal gaps (${gapTop}/${gapBottom})`);
    check(afterDist["ui-panel"].y !== beforeDist["ui-panel"].y, "distribute moved the middle element by a real transform");
    check(afterDist.title.y === beforeDist.title.y && afterDist.note.y === beforeDist.note.y, "distribute keeps the outer anchors fixed");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    await propsTab();
    const afterDistUndo = rectsOf(await readSpec());
    check(
      hookIds.every((id) => afterDistUndo[id].y === beforeDist[id].y && afterDistUndo[id].x === beforeDist[id].x),
      "undo restores every rect after distribution",
    );

    await propsTab();
    const originalIds = scene(await readSpec(), "hook").elements.map((element: any) => element.id);
    await propsTab();
    await page.locator('[data-testid="duplicate-elements"]').click();
    await page.waitForTimeout(400);
    const duplicated = await readSpec();
    const duplicatedIds = scene(duplicated, "hook").elements.map((element: any) => element.id);
    const createdIds = duplicatedIds.filter((id: string) => !originalIds.includes(id));
    check(duplicatedIds.length === originalIds.length + 3, "batch duplicate adds three elements");
    check(createdIds.length === 3 && !createdIds.some((id: string) => originalIds.includes(id)), "batch duplicate creates fresh stable ids");
    const selectedIds = await page.locator(".el-box.is-selected").evaluateAll((elements) => elements.map((element) => element.getAttribute("data-element-id")));
    check(selectedIds.length === 3 && createdIds.every((id: string) => (selectedIds as string[]).includes(id)), "duplicated elements become the active selection");
    await propsTab();
    await page.locator('[data-testid="delete-elements"]').click();
    await page.waitForTimeout(400);
    const afterBatchDelete = await readSpec();
    const remainingIds = scene(afterBatchDelete, "hook").elements.map((element: any) => element.id);
    check(remainingIds.length === originalIds.length, "batch delete removes exactly the duplicated elements");
    check(createdIds.every((id: string) => !remainingIds.includes(id)), "batch delete removes the created ids from JSON");
    check(originalIds.every((id: string) => remainingIds.includes(id)), "batch delete keeps the original elements");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    const restoredAfterDelete = scene(await readSpec(), "hook").elements.map((element: any) => element.id);
    check(restoredAfterDelete.length === originalIds.length + 3, "undo restores the deleted duplicates");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    const restoredAfterDuplicateUndo = scene(await readSpec(), "hook").elements.map((element: any) => element.id);
    check(restoredAfterDuplicateUndo.length === originalIds.length, "second undo removes the whole duplicate transaction");

    // Playback must pause when an edit commits, and keep the committed frame
    await propsTab();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    await titleBox.click({ position: { x: 20, y: 8 } });
    await page.locator('.el-box[data-element-id="note"]').click({ position: { x: 20, y: 8 }, modifiers: ["Shift"] });
    await page.waitForTimeout(250);
    check((await page.locator(".el-box.is-selected").count()) === 2, "two elements selected for the playback edit");
    const beforePlayAlign = rectsOf(await readSpec());
    await propsTab();
    const playToggle = page.locator('[data-testid="play-toggle"]');
    const playheadOf = async () => Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
    await seekFrame(30);
    await page.bringToFront();
    const frameBeforePlay = await playheadOf();
    await playToggle.click();
    await page.waitForTimeout(500);
    const frameDuringPlay = await playheadOf();
    check(frameDuringPlay > frameBeforePlay, `playback advances the shared playhead (${frameBeforePlay} → ${frameDuringPlay})`);
    await page.selectOption('[data-testid="align-elements"]', "vcenter");
    await page.waitForTimeout(250);
    const frameAtCommit = await playheadOf();
    await page.waitForTimeout(800);
    const frameAfterWait = await playheadOf();
    const afterPlayAlign = rectsOf(await readSpec());
    check(afterPlayAlign.note.y !== beforePlayAlign.note.y, "the edit committed while playback was running");
    check(frameAfterWait === frameAtCommit, `editing pauses playback at the committed frame (${frameAtCommit})`);
    check((await playToggle.innerText()).includes("▶"), "play button returns to the play state after the edit pause");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    const restoredPlayAlign = rectsOf(await readSpec());
    check(restoredPlayAlign.note.y === beforePlayAlign.note.y, "undo restores rects after the playback edit");

    await propsTab();
    await titleBox.click({ position: { x: 20, y: 8 } });
    await propsTab();
    await page.locator(".right-panel .inspector-head button", { hasText: /锁定|Lock/ }).first().click();
    await page.waitForTimeout(200);
    check((await page.locator('.right-panel .inspector-head button', { hasText: /已锁定|Locked/ }).count()) === 1, "Inspector lock button locks the title element");
    await page.keyboard.press("Escape");
    await titleBox.click({ position: { x: 20, y: 8 } });
    await page.locator('.el-box[data-element-id="note"]').click({ position: { x: 20, y: 8 }, modifiers: ["Shift"] });
    await page.waitForTimeout(200);
    await propsTab();
    const lockedNotesBefore = scene(await readSpec(), "hook").elements.find((element: any) => element.id === "note").rect;
    b = await page.locator('.el-box[data-element-id="note"]').boundingBox();
    await page.mouse.move(b!.x + 20, b!.y + 8);
    await page.mouse.down();
    await page.mouse.move(b!.x + 20, b!.y + 28, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    spec = await readSpec();
    const lockedNotesAfter = scene(spec, "hook").elements.find((element: any) => element.id === "note").rect;
    check(lockedNotesAfter.y === lockedNotesBefore.y, "batch drag containing a locked element is rejected with no partial move");
    check((await page.locator(".toast-stack").innerText()).includes("锁定") || (await page.locator(".toast-stack").innerText()).includes("locked"), "locked batch shows a real rejection message");
    await propsTab();
    await page.keyboard.press("Escape");
    await titleBox.click({ position: { x: 20, y: 8 } });
    await propsTab();
    await page.locator(".right-panel .inspector-head button", { hasText: /已锁定|Locked/ }).first().click();
    await page.waitForTimeout(200);

    // ============================================================
    // 7. Inline text (Esc cancel, Enter commit, blur commit)
    // ============================================================
    console.log("\n[7] Inline text");
    const originalContent = scene(await readSpec(), "hook").elements.find((element: any) => element.id === "title").content;
    await propsTab();
    await titleBox.click({ position: { x: 20, y: 8 } });
    await titleBox.dblclick({ position: { x: 20, y: 8 } });
    await page.locator(".inline-text-editor").waitFor({ state: "visible" });
    await setInlineText("ESC 不应提交");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    spec = await readSpec();
    check(scene(spec, "hook").elements.find((element: any) => element.id === "title").content === originalContent, "Esc cancels inline text without changing JSON");

    await propsTab();
    await titleBox.dblclick({ position: { x: 20, y: 8 } });
    await page.locator(".inline-text-editor").waitFor({ state: "visible" });
    await setInlineText("Enter 提交的内联标题");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    spec = await readSpec();
    check(scene(spec, "hook").elements.find((element: any) => element.id === "title").content === "Enter 提交的内联标题", "Enter commits inline text into the VideoSpec");

    await propsTab();
    await titleBox.dblclick({ position: { x: 20, y: 8 } });
    await page.locator(".inline-text-editor").waitFor({ state: "visible" });
    await setInlineText("失焦提交的内联标题");
    await page.mouse.click(1200, 60);
    await page.waitForTimeout(300);
    spec = await readSpec();
    check(scene(spec, "hook").elements.find((element: any) => element.id === "title").content === "失焦提交的内联标题", "blur commits inline text into the VideoSpec");

    // ============================================================
    // 8. Track preview hide vs output hide, track locks
    // ============================================================
    console.log("\n[8] Track controls");
    await propsTab();
    await page.locator('[data-testid="track-hide-objects"]').click();
    await page.waitForTimeout(250);
    check((await page.locator(".el-box").count()) === 0, "preview-hide objects removes editor boxes");
    check((await page.locator('[data-testid="player-frame"]').innerText()).includes("失焦提交的内联标题"), "preview-hide leaves the rendered Player content untouched");
    const hiddenPreviewSpec = await readSpec();
    check(hiddenPreviewSpec.scenes[0].hideElements === undefined, "preview-hide does not write hideElements to the spec");
    await propsTab();
    await page.locator('[data-testid="track-hide-objects"]').click();
    await page.locator('[data-testid="output-hide-objects"]').click();
    await page.waitForTimeout(400);
    spec = await readSpec();
    check(spec.scenes[0].hideElements === true, "output-hide writes hideElements=true to the video spec");
    check((await page.locator(".el-box").count()) === 0, "output-hidden elements are not shown in the editor preview");
    check(!(await page.locator('[data-testid="player-frame"]').innerText()).includes("失焦提交的内联标题"), "output-hidden elements are skipped by the same Player renderer used for export");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    check(spec.scenes[0].hideElements !== true, "undo restores visible output for objects track");
    await propsTab();
    await page.locator('[data-testid="output-hide-captions"]').click();
    await page.waitForTimeout(300);
    spec = await readSpec();
    check(spec.captions.enabled === false && (await page.locator(".clip-caption").count()) === 0, "output-hide captions disables captions in the compiled preview");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(250);

    await propsTab();
    await page.locator('[data-testid="track-lock-actions"]').click();
    const lockedAction = page.locator('.clip-action[data-action-id="hook-click"]');
    await revealInTimeline(lockedAction);
    b = await lockedAction.boundingBox();
    await page.mouse.move(b!.x + 4, b!.y + 8);
    await page.mouse.down();
    await page.mouse.move(b!.x + 44, b!.y + 8, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    check((await lockedAction.getAttribute("data-at-frame")) === "8", "locked action track rejects timeline drag without moving the action");
    await page.locator('[data-testid="track-lock-actions"]').click();

    // ============================================================
    // 9. Cubic-bezier UI + JSON
    // ============================================================
    console.log("\n[9] Cubic-bezier editor");
    await propsTab();
    await lockedAction.click();
    await page.waitForTimeout(300);
    const easingSelect = page.locator('.right-panel label.field').filter({ hasText: /缓动|Easing/ }).locator("select").first();
    await easingSelect.selectOption("custom");
    await page.waitForTimeout(300);
    check((await page.locator('[data-testid="bezier-curve"]').count()) === 1, "custom easing opens the cubic-bezier curve editor");
    const control = page.locator('[data-testid="bezier-control-1"]');
    b = await control.boundingBox();
    await page.mouse.move(b!.x + b!.width / 2, b!.y + b!.height / 2);
    await page.mouse.down();
    await page.mouse.move(b!.x + b!.width / 2 + 16, b!.y + b!.height / 2 - 20, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    spec = await readSpec();
    const bezier = action(spec, "hook-click")?.easingBezier;
    check(Array.isArray(bezier) && bezier.length === 4 && bezier.every((n: unknown) => Number.isFinite(n)), "curve handle drag commits four finite bezier numbers to JSON");
    check(bezier[0] >= 0 && bezier[0] <= 1 && bezier[2] >= 0 && bezier[2] <= 1, "bezier x control points stay inside [0,1]");
    check(await statusBar().then((s) => s.dirty), "curve edit marks project dirty");

    // ============================================================
    // 10. Save, reload, and persistence checks
    // ============================================================
    console.log("\n[10] Save & reopen");
    await page.keyboard.press("Control+s");
    await waitDirty(false);
    await page.waitForTimeout(250);
    check(existsSync(resolve(ROOT, PROJECT_PATH)), "Ctrl+S wrote the studio project");
    await page.reload({ waitUntil: "networkidle" });
    await page.locator(".topbar").waitFor({ state: "visible" });
    await ensureProjectsTab();
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await openProject(PROJECT_PATH, PROJECT_ID);
    await propsTab();
    spec = await readSpec();
    const persistedCamera = action(spec, camera.id);
    const persistedCaption = scene(spec, "hook").actions.filter((item: any) => item.kind === "caption");
    const persistedAudio = action(spec, newAudio.id);
    const persistedImage = scene(spec, "request").elements.find((element: any) => element.type === "image");
    const persistedTitle = scene(spec, "hook").elements.find((element: any) => element.id === "title");
    check(persistedCamera?.kind === "camera" && persistedCamera.atFrame === movedCamera.atFrame, "reopened project keeps the camera keyframe and atFrame");
    check(persistedCaption.length === 2 && persistedCaption.some((item: any) => item.payload.text === "拆分后的字幕文本"), "reopened project keeps both caption halves and edited text");
    check(persistedAudio?.payload.sourceInFrame === 1 && persistedAudio.payload.fadeInFrames === 2 && persistedAudio.payload.volume === 0.72, "reopened project keeps audio source trim, volume and fades");
    check(Boolean(persistedImage), "reopened project keeps the dropped image element");
    check(persistedTitle?.content === "失焦提交的内联标题", "reopened project keeps inline-edited text");
    check(action(spec, "hook-click")?.easingBezier?.length === 4, "reopened project keeps the custom bezier curve");
    check(!(await statusBar().then((s) => s.dirty)), "reopened project starts clean");

    // ============================================================
    // 11. Preview vs real render + boundary / capture evidence
    // ============================================================
    console.log("\n[11] Preview vs render evidence");
    await propsTab();
    await page.locator(".canvas-toolbar button", { hasText: /安全区|Safe/ }).click();
    await page.locator(".canvas-toolbar button", { hasText: "cover" }).click();
    await page.locator(".canvas-toolbar button", { hasText: /选框|Boxes/ }).click();
    await page.waitForTimeout(250);
    await seekFrame(45);
    await page.locator('[data-testid="player-frame"]').screenshot({ path: resolve(DOCS_DIR, `06-editing-player-frame45${browserSuffix}.png`) });
    check(existsSync(resolve(DOCS_DIR, `06-editing-player-frame45${browserSuffix}.png`)), "player frame screenshot at frame 45");
    await screenshot(`docs/studio/06-editing${browserSuffix}-1366.png`);

    const openRes = await api("/api/projects/open", { method: "POST", body: JSON.stringify({ path: PROJECT_PATH }) });
    check(openRes.status === 200 && openRes.body.spec?.id === PROJECT_ID, "server opens persisted edit project");
    const submit = async (request: any) => {
      const res = await api("/api/render/jobs", { method: "POST", body: JSON.stringify({ spec: openRes.body.spec, request }) });
      check(res.status === 200, `render accepted ${request.outputPath}`);
      return res.body.job.id as string;
    };
    const jobState = async (id: string, timeout = 180000) =>
      waitFor(
        `job ${id}`,
        async () => {
          const res = await api(`/api/render/jobs/${id}`);
          const job = res.body.job;
          return job.status === "done" || job.status === "failed" ? job : null;
        },
        timeout,
        300,
      );
    const stillId = await submit({ mode: "still", outputPath: "out/studio-edit-preview.png", frame: 45, scale: 1 });
    const stillJob = await jobState(stillId);
    check(stillJob.status === "done" && stillJob.metadata?.width === 1080 && stillJob.metadata?.height === 1920, "real still render at preview frame 45 is 1080×1920");
    copyFileSync(resolve(ROOT, "out/studio-edit-preview.png"), resolve(DOCS_DIR, "evidence-edit-still.png"));
    check(probe("out/studio-edit-preview.png").video?.width === 1080, "ffprobe confirms preview still dimensions");

    const clipId = await submit({ mode: "video", outputPath: "out/studio-edit-clip.mp4", from: 0, to: 60, crf: 21, concurrency: 2, scale: 1, loudnorm: true });
    const clipJob = await jobState(clipId, 240000);
    check(clipJob.status === "done" && clipJob.metadata?.nbFrames === 60 && clipJob.metadata?.audioCodec === "aac", "real 2s export has 60 frames and AAC audio");
    copyFileSync(resolve(ROOT, "out/studio-edit-clip.mp4"), resolve(DOCS_DIR, "evidence-edit-clip.mp4"));
    check(sha("docs/studio/evidence-edit-clip.mp4") === sha("out/studio-edit-clip.mp4"), "export evidence copy is byte-identical");

    // Frame boundary / invalid trim rejection after save
    await propsTab();
    const audioClipAgain = page.locator(`.clip-audio[data-action-id="${newAudio.id}"]`);
    await revealInTimeline(audioClipAgain);
    b = await audioClipAgain.locator(".clip-handle-left").boundingBox();
    const beforeInvalid = action(await readSpec(), newAudio.id);
    await page.mouse.move(b!.x + 3, b!.y + 6);
    await page.mouse.down();
    await page.mouse.move(b!.x - 30, b!.y + 6, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(350);
    const afterInvalid = action(await readSpec(), newAudio.id);
    check(afterInvalid.atFrame === beforeInvalid.atFrame && afterInvalid.durationFrames === beforeInvalid.durationFrames, "trim beyond source/timeline boundary is rejected without half update");
    check((await page.locator(".toast-stack").innerText()).match(/未应用|Not applied|超出|minimum|最短/) !== null, "invalid trim gives a real rejection message");

    const allowedConsole = browserChoice === "webkit" ? ["AudioContext is not supported in this browser"] : [];
    const unexpectedConsole = consoleIssues.filter((issue) => !allowedConsole.some((pattern) => issue.includes(pattern)));
    const allowedConsoleIssues = consoleIssues.filter((issue) => !unexpectedConsole.includes(issue));
    check(unexpectedConsole.length === 0, `no unexpected console errors/warnings during editing E2E (${unexpectedConsole.length})${unexpectedConsole.length ? `: ${unexpectedConsole.join(" | ").slice(0, 900)}` : ""}`);
    check(pageErrors.length === 0, `no uncaught page errors (${pageErrors.length})`);

    const summary = {
      ranAt: new Date().toISOString(),
      browser: browserChoice,
      browserVersion: browser.version(),
      allowedConsoleIssues,
      checks: checks.length + 1,
      checkNames: [...checks, "editing summary written"],
      project: PROJECT_PATH,
      camera: { id: camera.id, beforeAtFrame: camera.atFrame, afterAtFrame: movedCamera.atFrame },
      captions: persistedCaption.map((item: any) => ({ id: item.id, atFrame: item.atFrame, durationFrames: item.durationFrames, text: item.payload.text })),
      audio: { id: newAudio.id, payload: persistedAudio.payload, durationFrames: persistedAudio.durationFrames },
      image: persistedImage ? { id: persistedImage.id, assetId: persistedImage.assetId, rect: persistedImage.rect } : null,
      inlineText: persistedTitle.content,
      bezier: action(spec, "hook-click")?.easingBezier,
      still: { path: "docs/studio/evidence-edit-still.png", metadata: stillJob.metadata },
      clip: { path: "docs/studio/evidence-edit-clip.mp4", metadata: clipJob.metadata },
      screenshots: [`docs/studio/06-editing-player-frame45${browserSuffix}.png`, `docs/studio/06-editing${browserSuffix}-1366.png`],
      dialogs,
    };
    writeFileSync(resolve(DOCS_DIR, `editing-summary${browserSuffix}.json`), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    check(existsSync(resolve(DOCS_DIR, `editing-summary${browserSuffix}.json`)), "editing E2E summary written");
    succeeded = true;
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (handle) await handle.close().catch(() => undefined);
    rmSync(resolve(ROOT, PROJECT_PATH), { force: true });
    rmSync(resolve(ROOT, "studio/snapshots", PROJECT_ID), { recursive: true, force: true });
    rmSync(resolve(ROOT, "studio/recovery", `${PROJECT_ID}.json`), { force: true });
    for (const file of OUTPUTS.filter((file) => file !== "out/studio-edit-preview.png" && file !== "out/studio-edit-clip.mp4")) {
      rmSync(resolve(ROOT, file), { force: true });
    }
    if (!succeeded) console.error(`[edit-e2e] FAILED after ${checks.length} passed checks`);
  }
}

main()
  .then(() => console.log(`\n[edit-e2e] PASSED ${checks.length} checks`))
  .catch((error) => {
    console.error("\n[edit-e2e] ERROR:", error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
