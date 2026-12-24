/**
 * Studio 3.0 acceptance E2E: narration/voice/music timeline editing, camera
 * path step dragging, rotation, IME, narrow window, preflight, save/reopen and
 * a real 450-frame (15s, 30fps, 130 BPM) still + H.264/AAC export.
 */
import { chromium, type Browser, type BrowserType, type Page } from "playwright-core";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer, type StudioServerHandle } from "../server/server";

const ROOT = resolve(".");
const PORT = Number(process.env.STUDIO30_E2E_PORT ?? 4328);
const BASE = `http://127.0.0.1:${PORT}`;
const DOCS = resolve(ROOT, "docs/studio");
const EXAMPLE_PATH = "examples/studio-3-0-acceptance.json";
const EXAMPLE_ID = "studio-3-0-acceptance";
const PROJECT_PATH = "studio/projects/studio-3-0-acceptance.json";
const PROJECT_ID = "studio-3-0-acceptance";
const checks: string[] = [];

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`CHECK FAILED: ${message}`);
  checks.push(message);
  console.log(`  ✓ ${message}`);
}

async function api(path: string, init: RequestInit = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "x-techshort-studio": "techshort-studio",
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

function ffprobe(file: string): any {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}

function decodedHash(file: string): string {
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(ROOT, file), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return createHash("sha256").update(result.stdout as Buffer).digest("hex");
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("请先运行 npm run studio:build");
  mkdirSync(DOCS, { recursive: true });
  rmSync(resolve(ROOT, PROJECT_PATH), { force: true });
  rmSync(resolve(ROOT, "studio/snapshots", PROJECT_ID), { recursive: true, force: true });
  rmSync(resolve(ROOT, "studio/recovery", `${PROJECT_ID}.json`), { force: true });
  for (const file of ["out/studio30-frame45.png", "out/studio30-cli-frame45.png", "out/studio30-acceptance.mp4"]) {
    rmSync(resolve(ROOT, file), { force: true });
  }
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
      choice === "edge"
        ? process.env.STUDIO_EDGE_PATH ?? (existsSync(defaultEdge) ? defaultEdge : null)
        : choice === "chromium"
          ? process.env.STUDIO_CHROMIUM_PATH ?? null
          : null;
    browser = await launcher.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
    console.log(`[studio30] browser=${choice} ${browser.version()}`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page: Page = await context.newPage();
    page.setDefaultTimeout(20000);
    const consoleIssues: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on("response", (response) => {
      if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
    });
    page.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") consoleIssues.push(`[${msg.type()}] ${msg.text()}`);
    });
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));

    const ensureProjectsTab = async () => {
      if ((await page.locator(".left-panel").count()) === 0) {
        await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
      }
      await page.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first().click();
      await page.waitForTimeout(150);
    };
    const waitProject = async (path: string, id: string) => {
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
    };
    const openProject = async (path: string, id: string) => {
      await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
      await ensureProjectsTab();
      const card = page.locator(`[data-testid="project-card"][data-project-path="${path}"]`);
      await card.waitFor({ state: "visible" });
      await card.scrollIntoViewIfNeeded();
      await card.click();
      await waitProject(path, id);
      await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
      await page.waitForTimeout(500);
    };
    const propsTab = async () => {
      await page.locator('.right-panel [role="tab"]').filter({ hasText: /^属性$|^Props$/ }).first().click();
      await page.waitForTimeout(150);
    };
    const jsonTab = async () => {
      await page.locator('.right-panel [role="tab"]').filter({ hasText: /^JSON$/ }).first().click();
      await page.waitForTimeout(150);
    };
    const readSpec = async (): Promise<any> => {
      await jsonTab();
      return JSON.parse(await page.locator('[data-testid="json-editor"]').inputValue());
    };
    const focusRow = async (label: RegExp) => {
      await page.locator(".timeline-body").evaluate((el, pattern) => {
        el.scrollLeft = 0;
        const regex = new RegExp(pattern);
        const row = [...el.querySelectorAll(".tl-row")].find((item) => regex.test(item.querySelector(".tl-label")?.textContent ?? "")) as HTMLElement | undefined;
        if (row) el.scrollTop = Math.max(0, row.offsetTop - 90);
      }, label.source);
      await page.waitForTimeout(220);
      return page.locator(".tl-row").filter({ has: page.locator(".tl-label").filter({ hasText: label }) }).locator(".tl-lane");
    };
    const seekFrame = async (frame: number) => {
      const ppf = Number(await page.locator(".timeline-toolbar input[type=range]").inputValue());
      const ruler = await page.locator('[data-testid="tl-ruler"]').boundingBox();
      await page.mouse.click(ruler!.x + frame * ppf, ruler!.y + 14);
      await page.waitForTimeout(300);
    };
    const scene = (spec: any, id: string) => spec.scenes.find((item: any) => item.id === id);
    const narration = (spec: any, id: string) => spec.narration.find((item: any) => item.id === id);
    const laneDrag = async (locator: ReturnType<Page["locator"]>, dx: number, dy = 0, choose?: "left" | "right") => {
      const handle = choose ? locator.locator(choose === "left" ? ".clip-handle-left" : ".clip-handle-right") : locator;
      const box = await handle.boundingBox();
      check(Boolean(box), "drag target visible");
      const y = choose ? box!.y + 6 : box!.y + 8;
      const x = choose ? box!.x + 3 : box!.x + 10;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(400);
    };

    console.log("\n[1] Open 450-frame acceptance project");
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await openProject(EXAMPLE_PATH, EXAMPLE_ID);
    let spec = await readSpec();
    const frames = spec.scenes.reduce((sum: number, item: any) => sum + item.durationFrames, 0);
    check(frames === 450, `project is 450 frames (15s @ 30fps) (${frames})`);
    check(spec.bpm === 130, "project uses 130 BPM");
    check(Boolean(spec.music && spec.narration.length === 4), "project has music + 4 narration entries");
    check((await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead")) === "0", "Player starts at frame 0");

    console.log("\n[2] Narration caption + voice lane edits");
    await propsTab();
    await focusRow(/字幕|Captions/);
    const cap = page.locator('.clip-caption[data-caption-id="cap-n1"]');
    await cap.scrollIntoViewIfNeeded();
    check((await cap.count()) === 1, "narration n1 has a derived caption clip");
    const beforeN1 = { ...narration(spec, "n1") };
    await laneDrag(cap, 20);
    spec = await readSpec();
    check(narration(spec, "n1").startMs > beforeN1.startMs, `caption drag moved narration start (${beforeN1.startMs} → ${narration(spec, "n1").startMs})`);
    check(
      narration(spec, "n1").endMs - narration(spec, "n1").startMs === beforeN1.endMs - beforeN1.startMs,
      "caption move kept narration duration",
    );
    check((await cap.getAttribute("data-start")) !== null, "caption clip is still rendered after the edit");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    check(narration(spec, "n1").startMs === beforeN1.startMs, "undo restored narration start");

    await propsTab();
    await cap.click({ position: { x: 8, y: 8 } });
    await page.waitForTimeout(250);
    check((await page.locator(".right-panel .field-label").filter({ hasText: /旁白文本|Narration text/ }).count()) === 1, "Inspector shows narration text field");
    const text = page.locator(".right-panel textarea").first();
    await text.fill("旁白改字：字幕与 JSON 同步");
    await text.blur();
    await page.waitForTimeout(350);
    spec = await readSpec();
    check(narration(spec, "n1").text.includes("旁白改字"), "narration text edit persisted to JSON");
    await seekFrame(45);
    const playerCaption = await page.locator('[data-testid="player-frame"]').innerText();
    check(playerCaption.includes("旁白改字"), "edited narration text is reflected in the rendered Player caption at frame 45");

    await propsTab();
    await focusRow(/旁白|Voice/);
    const voice = page.locator('.clip-audio[data-audio-id="voice-n2"]');
    check((await voice.count()) === 1, "narration n2 has an editable voice clip");
    const beforeN2 = { ...narration(spec, "n2") };
    await laneDrag(voice, 24, 0, "left");
    spec = await readSpec();
    check(narration(spec, "n2").startMs > beforeN2.startMs, `voice trim moved narration start (${beforeN2.startMs} → ${narration(spec, "n2").startMs})`);
    check(narration(spec, "n2").endMs === beforeN2.endMs, "voice trim kept narration end");
    check((narration(spec, "n2").sourceInFrame ?? 0) > (beforeN2.sourceInFrame ?? 0), `voice left trim advanced sourceIn (${beforeN2.sourceInFrame ?? 0} → ${narration(spec, "n2").sourceInFrame ?? 0})`);
    check(narration(spec, "n2").audioAssetId === beforeN2.audioAssetId, "voice trim did not replace the audio asset");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    check(narration(spec, "n2").startMs === beforeN2.startMs, "undo restored voice timing");
    check((narration(spec, "n2").sourceInFrame ?? 0) === (beforeN2.sourceInFrame ?? 0), "undo restored voice sourceIn");

    console.log("\n[3] Music lane + Inspector");
    await propsTab();
    await focusRow(/音乐|Music/);
    const musicClip = page.locator('.clip-audio.audio-music').last();
    check((await musicClip.count()) >= 1, "music lane renders the background bed");
    const beforeMusic = { ...spec.music };
    await laneDrag(musicClip, -24, 0, "right");
    spec = await readSpec();
    check(spec.music.durationFrames < beforeMusic.durationFrames, `music right trim shortened the bed (${beforeMusic.durationFrames} → ${spec.music.durationFrames})`);
    check(spec.music.startFrame === 0, "music start stayed at 0");
    check((spec.music.sourceInFrame ?? 0) === (beforeMusic.sourceInFrame ?? 0), "music right trim kept sourceIn");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    check(spec.music.durationFrames === beforeMusic.durationFrames, "undo restored music duration");

    const beforeMusicLeft = { ...spec.music };
    const musicHead = page.locator('.clip-audio.audio-music').first();
    check((await musicHead.locator('[data-handle="music-left"]').count()) === 1, "music head handle is available");
    await laneDrag(musicHead, 24, 0, "left");
    spec = await readSpec();
    check((spec.music.sourceInFrame ?? 0) > (beforeMusicLeft.sourceInFrame ?? 0), `music left trim advanced sourceIn (${beforeMusicLeft.sourceInFrame ?? 0} → ${spec.music.sourceInFrame ?? 0})`);
    check(spec.music.startFrame > beforeMusicLeft.startFrame, `music left trim moved start (${beforeMusicLeft.startFrame} → ${spec.music.startFrame})`);
    check(spec.music.durationFrames < beforeMusicLeft.durationFrames, "music left trim shortened the bed");
    check(spec.music.assetId === beforeMusicLeft.assetId, "music left trim did not replace the asset");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    check(
      spec.music.startFrame === beforeMusicLeft.startFrame &&
        spec.music.durationFrames === beforeMusicLeft.durationFrames &&
        (spec.music.sourceInFrame ?? 0) === (beforeMusicLeft.sourceInFrame ?? 0),
      "undo restored music start/duration/sourceIn",
    );

    await propsTab();
    await musicClip.click({ position: { x: 12, y: 8 } });
    await page.waitForTimeout(250);
    const volume = page.locator('.right-panel label.field').filter({ hasText: /^Volume$/ }).locator("input").first();
    check((await volume.count()) === 1, "Inspector shows music volume");
    await volume.fill("0.34");
    await volume.blur();
    await page.waitForTimeout(350);
    spec = await readSpec();
    check(Math.abs(spec.music.volume - 0.34) < 0.001, "music volume edit persisted");

    console.log("\n[4] Camera path middle keyframe");
    await page.locator('.clip-scene[data-scene-id="conclusion"]').dblclick();
    await page.waitForTimeout(300);
    await propsTab();
    await focusRow(/镜头关键帧|Camera keys/);
    const step = page.locator('.tl-key[data-action-id="accept-camera-path"][data-camera-role="shot-step"]');
    check((await step.count()) === 1, "camera path exposes a middle step keyframe");
    const beforeSteps = [...scene(await readSpec(), "conclusion").actions.find((item: any) => item.id === "accept-camera-path").payload.pathStepFrames];
    await laneDrag(step, 20, 0);
    spec = await readSpec();
    const afterSteps = scene(spec, "conclusion").actions.find((item: any) => item.id === "accept-camera-path").payload.pathStepFrames;
    check(afterSteps.join(",") !== beforeSteps.join(","), `middle keyframe drag changed path steps (${beforeSteps.join(",")} → ${afterSteps.join(",")})`);
    check(afterSteps.reduce((sum: number, value: number) => sum + value, 0) === 225, "path step durations still sum to 225");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    check(scene(spec, "conclusion").actions.find((item: any) => item.id === "accept-camera-path").payload.pathStepFrames.join(",") === beforeSteps.join(","), "undo restored path steps");
    await propsTab();
    await step.click({ position: { x: 5, y: 5 } });
    await propsTab();
    const stepEasing = page.locator('.right-panel label.field').filter({ hasText: /该 step 缓动|Step easing/ }).locator("select");
    check((await stepEasing.count()) === 1, "camera path exposes per-step easing control");
    await stepEasing.selectOption("linear");
    await page.waitForTimeout(350);
    spec = await readSpec();
    const easedPath = scene(spec, "conclusion").actions.find((item: any) => item.id === "accept-camera-path").payload.pathEasing;
    check(easedPath?.[0]?.easing === "linear", "per-step easing persists to pathEasing JSON");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);

    console.log("\n[5] Rotation, IME, narrow window");
    await page.locator('.clip-scene[data-scene-id="overview"]').dblclick();
    await page.waitForTimeout(250);
    await propsTab();
    const titleBox = page.locator('.el-box[data-element-id="title"]');
    await titleBox.click({ position: { x: 16, y: 8 } });
    await propsTab();
    const rotation = page.locator('.right-panel label.field').filter({ hasText: /旋转|Rotation/ }).locator("input").first();
    check((await rotation.count()) === 1, "Inspector exposes rotation");
    await rotation.fill("18");
    await rotation.blur();
    await page.waitForTimeout(350);
    spec = await readSpec();
    check(scene(spec, "overview").elements.find((item: any) => item.id === "title").rotation === 18, "rotation persisted to JSON");
    check((await titleBox.evaluate((el) => (el as HTMLElement).style.transform)).includes("rotate(18deg)"), "canvas element applies the rotation transform");

    await propsTab();
    await titleBox.click({ position: { x: 16, y: 8 } });
    await titleBox.dblclick({ position: { x: 16, y: 8 } });
    await page.locator(".inline-text-editor").waitFor({ state: "visible" });
    const editor = page.locator(".inline-text-editor");
    if (choice === "firefox") {
      // Documented Firefox contract: Playwright's synthetic composition events
      // leave the browser's internal IME session active, so the synthetic guard is
      // covered on Chromium/WebKit and Firefox verifies the normal Chinese commit.
      await editor.evaluate((element: HTMLTextAreaElement) => {
        element.focus();
        element.select();
        document.execCommand("insertText", false, "中文输入法完成");
      });
      await page.keyboard.press("Enter");
      await page.waitForTimeout(300);
      spec = await readSpec();
      check(scene(spec, "overview").elements.find((item: any) => item.id === "title").content === "中文输入法完成", "Firefox commits Chinese inline text without a synthetic IME session");
    } else {
      await editor.fill("中文输入法组合中");
      await editor.dispatchEvent("compositionstart");
      await page.waitForTimeout(180);
      await page.keyboard.press("Enter");
      await page.waitForTimeout(200);
      check((await editor.count()) === 1, "Enter during IME composition does not close the editor");
      await editor.dispatchEvent("compositionend");
      await editor.fill("中文输入法完成");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(300);
      spec = await readSpec();
      check(scene(spec, "overview").elements.find((item: any) => item.id === "title").content === "中文输入法完成", "Enter after composition commits the Chinese text");
    }

    await page.setViewportSize({ width: 1024, height: 800 });
    await page.waitForTimeout(400);
    const playerBox = await page.locator('[data-testid="player-frame"]').boundingBox();
    check(Boolean(playerBox && playerBox.width >= 120 && playerBox.height >= 120), "Player remains usable in a 1024px window");
    check((await page.locator('[data-testid="tl-ruler"]').count()) === 1, "timeline ruler remains visible in a narrow window");
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "narrow window does not overflow horizontally");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);

    console.log("\n[6] Preflight + save/reopen");
    const preflight = await api("/api/render/preflight");
    check(preflight.status === 200 && preflight.body.preflight.status === "READY", `preflight READY (${JSON.stringify(preflight.body.preflight.checks?.map((item: any) => `${item.id}:${item.state}`))})`);
    check(preflight.body.preflight.checks.some((item: any) => item.id === "ffmpeg" && item.ok), "preflight verifies ffmpeg");
    check(preflight.body.preflight.checks.some((item: any) => item.id === "ffprobe" && item.ok), "preflight verifies ffprobe");
    check(preflight.body.preflight.checks.some((item: any) => item.id === "browser" && item.ok && /实际启动/.test(item.detail)), "preflight actually launches the browser");
    await page.locator('.view-tabs [role="tab"]').filter({ hasText: /渲染|Render/ }).first().click();
    await page.locator('[data-testid="render-preflight"]').waitFor({ state: "visible" });
    await page.waitForFunction(
      () => {
        const text = document.querySelector('[data-testid="render-preflight"]')?.textContent ?? "";
        return /READY|NEEDS_SETUP|BLOCKED/.test(text);
      },
      undefined,
      { timeout: 30000 },
    );
    const preflightText = await page.locator('[data-testid="render-preflight"]').innerText();
    check(preflightText.includes("READY"), `render center shows preflight READY (${preflightText.slice(0, 120)})`);
    await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();

    await page.keyboard.press("Control+s");
    await page.locator('[data-testid="saveas-path"]').waitFor({ state: "visible" });
    await page.locator('[data-testid="saveas-path"]').fill(PROJECT_PATH);
    await page.locator('[data-testid="saveas-confirm"]').click();
    await page.locator(".modal").waitFor({ state: "hidden" }).catch(() => page.waitForFunction(() => !document.querySelector(".modal")));
    await waitProject(PROJECT_PATH, PROJECT_ID);
    check(existsSync(resolve(ROOT, PROJECT_PATH)), "acceptance project saved");
    await page.reload({ waitUntil: "networkidle" });
    await page.locator(".topbar").waitFor({ state: "visible" });
    await ensureProjectsTab();
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await openProject(PROJECT_PATH, PROJECT_ID);
    spec = await readSpec();
    check(narration(spec, "n1").text.includes("旁白改字"), "reopen kept narration text");
    check(Math.abs(spec.music.volume - 0.34) < 0.001, "reopen kept music volume");
    check(scene(spec, "overview").elements.find((item: any) => item.id === "title").rotation === 18, "reopen kept rotation");
    check(scene(spec, "overview").elements.find((item: any) => item.id === "title").content === "中文输入法完成", "reopen kept inline text");

    console.log("\n[7] Real 450-frame renders via Studio queue");
    const submit = (request: any) => api("/api/render/jobs", { method: "POST", body: JSON.stringify({ spec, request }) });
    const waitJob = async (id: string, timeoutMs = 240000) => {
      const started = Date.now();
      for (;;) {
        const { body } = await api(`/api/render/jobs/${id}`);
        const job = body?.job;
        if (job && (job.status === "done" || job.status === "failed" || job.status === "cancelled")) return job;
        if (Date.now() - started > timeoutMs) throw new Error(`TIMEOUT waiting for job ${id}`);
        await new Promise((r) => setTimeout(r, 1200));
      }
    };

    const stillResponse = await submit({ mode: "still", outputPath: "out/studio30-frame45.png", frame: 45, scale: 1 });
    check(stillResponse.status === 200, "Studio accepted a still render");
    const stillJob = await waitJob(stillResponse.body.job.id);
    check(stillJob.status === "done", `still render completed (${stillJob.error ?? ""})`);
    const stillProbe = ffprobe("out/studio30-frame45.png");
    const stillStream = stillProbe.streams.find((item: any) => item.codec_type === "video");
    check(stillStream.width === 1080 && stillStream.height === 1920, "Studio still is 1080x1920");

    const videoResponse = await submit({ mode: "video", outputPath: "out/studio30-acceptance.mp4", from: 0, to: 450, crf: 19, concurrency: 2, scale: 1, loudnorm: true });
    check(videoResponse.status === 200, "Studio accepted a 450-frame video render");
    const videoJob = await waitJob(videoResponse.body.job.id, 300000);
    check(videoJob.status === "done", `450-frame render completed (${videoJob.error ?? ""})`);
    const videoProbe = ffprobe("out/studio30-acceptance.mp4");
    const videoStream = videoProbe.streams.find((item: any) => item.codec_type === "video");
    const audioStream = videoProbe.streams.find((item: any) => item.codec_type === "audio");
    check(videoStream.codec_name === "h264" && videoStream.width === 1080 && videoStream.height === 1920, "video is H.264 1080x1920");
    check(Number(videoStream.nb_frames) === 450, `video has 450 frames (${videoStream.nb_frames})`);
    check(Math.abs(Number(videoProbe.format.duration) - 15) < 0.05, `video duration is 15s (${videoProbe.format.duration})`);
    check(Boolean(audioStream && audioStream.codec_name === "aac"), "video has an AAC audio track");

    const cliStill = "out/studio30-cli-frame45.png";
    const cli = spawnSync("npx", ["tsx", "scripts/still.ts", "--spec", PROJECT_PATH, "--frame", "45", "--out", cliStill], { encoding: "utf8", shell: true });
    check(cli.status === 0, `CLI still rendered for keyframe comparison (${cli.stderr?.slice(-160) ?? ""})`);
    check(decodedHash("out/studio30-frame45.png") === decodedHash(cliStill), "Studio still and CLI still decode to identical pixels at frame 45");
    await page.screenshot({ path: resolve(DOCS, "08-studio30-acceptance-1366.png") });
    check(existsSync(resolve(DOCS, "08-studio30-acceptance-1366.png")), "acceptance screenshot saved");
    writeFileSync(
      resolve(DOCS, "studio30-summary.json"),
      `${JSON.stringify({ checks: checks.length + 3, browser: choice, version: browser.version(), frames, still: stillJob.metadata, video: videoJob.metadata, preflight: preflight.body.preflight, checksNames: checks }, null, 2)}\n`,
      "utf8",
    );
    check(true, "Studio 3.0 acceptance summary written");
    const allowed = choice === "webkit" ? ["AudioContext is not supported"] : [];
    const unexpected = consoleIssues.filter((issue) => !allowed.some((pattern) => issue.includes(pattern)));
    check(unexpected.length === 0, `no unexpected console warnings/errors (${unexpected.length})${unexpected.length ? `: ${unexpected.join(" | ")} · responses: ${failedResponses.join(" | ")}` : ""}`);
    check(pageErrors.length === 0, "no uncaught page errors");
    console.log(`\n[studio30] PASSED ${checks.length} checks`);
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (handle) await handle.close().catch(() => undefined);
    rmSync(resolve(ROOT, PROJECT_PATH), { force: true });
    rmSync(resolve(ROOT, "studio/recovery", `${PROJECT_ID}.json`), { force: true });
  }
}

main().catch((error) => {
  console.error(`\n[studio30] FAILED after ${checks.length} passed checks`);
  console.error(`[studio30] ERROR: ${error instanceof Error ? error.stack : String(error)}`);
  process.exit(1);
});
