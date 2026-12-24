/**
 * Stable-release visual deliverable E2E.
 *
 * Opens the 25.7s three-scene SVG feature project in Studio, edits it through
 * the real UI (adds a property keyframe and a curve value), saves/reopens it,
 * then renders Player/queue/CLI at the same frame and the full 744-frame (24.8s) MP4.
 */
import { chromium, firefox, webkit, type Browser, type BrowserType, type Page } from "playwright-core";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer, type StudioServerHandle } from "../server/server";
import { compileSpec } from "../../src/compiler/compile";

const ROOT = resolve(".");
const PORT = Number(process.env.STUDIO_FEATURE_E2E_PORT ?? 4334);
const BASE = `http://127.0.0.1:${PORT}`;
const DOCS = resolve(ROOT, "docs/studio/svg-feature");
const EXAMPLE_PATH = "examples/svg-feature-film.json";
const EXAMPLE_ID = "svg-feature-film";
const PROJECT_PATH = "studio/projects/svg-feature-studio.json";
const FRAME = 600;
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
      connection: "close",
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

function decodedPixels(file: string): string {
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(ROOT, file), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return createHash("sha256").update(result.stdout as Buffer).digest("hex");
}

function pixelDiff(fileA: string, fileB: string): { mean: number; ratio: number; max: number } {
  const decode = (file: string): Buffer => {
    const result = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(ROOT, file), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
    if (result.status !== 0) throw new Error(result.stderr.toString());
    return result.stdout as Buffer;
  };
  const a = decode(fileA);
  const b = decode(fileB);
  if (a.length !== b.length) throw new Error(`pixel buffers differ: ${a.length} vs ${b.length}`);
  let changed = 0;
  let sum = 0;
  let max = 0;
  for (let i = 0; i < a.length; i += 3) {
    const delta = Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!);
    sum += delta;
    if (delta > 6) changed += 1;
    if (delta > max) max = delta;
  }
  const pixels = a.length / 3;
  return { mean: sum / pixels, ratio: changed / pixels, max };
}

function ffprobe(file: string): any {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("请先运行 npm run studio:build");
  mkdirSync(DOCS, { recursive: true });
  rmSync(resolve(ROOT, "studio/recovery/svg-feature-studio.json"), { force: true });
  rmSync(resolve(ROOT, "studio/snapshots/svg-feature-film"), { recursive: true, force: true });
  for (const file of [PROJECT_PATH, "out/svg-feature-queue.png", "out/svg-feature-queue-2.png", "out/svg-feature-cli.png", "out/svg-feature-film.mp4"]) rmSync(resolve(ROOT, file), { force: true });

  let handle: StudioServerHandle | null = null;
  let browser: Browser | null = null;
  try {
    const rawBrowser = process.env.STUDIO_E2E_BROWSER ?? "chromium";
    const choice = rawBrowser === "firefox" || rawBrowser === "webkit" ? rawBrowser : "chromium";
    const launcher: BrowserType = choice === "firefox" ? firefox : choice === "webkit" ? webkit : chromium;
    const executablePath = choice === "chromium" ? process.env.STUDIO_CHROMIUM_PATH ?? process.env.STUDIO_BROWSER_EXECUTABLE ?? null : null;
    handle = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
    await handle.ready;
    browser = await launcher.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
    console.log(`[feature-e2e] browser=${choice} ${browser.version()}`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page: Page = await context.newPage();
    page.setDefaultTimeout(30000);
    const consoleIssues: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") consoleIssues.push(`[${msg.type()}] ${msg.text()}`);
    });
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));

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
      await page.waitForTimeout(300);
      return JSON.parse(await page.locator('[data-testid="json-editor"]').inputValue());
    };
    const openProject = async (path: string, id: string) => {
      await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
      await page.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first().click();
      const card = page.locator(`[data-testid="project-card"][data-project-path="${path}"]`);
      await card.scrollIntoViewIfNeeded();
      await card.click();
      await page.waitForFunction(
        (expected: { path: string; id: string }) => {
          const project = document.querySelector(".topbar-project");
          const name = project?.querySelector(".project-name")?.textContent?.trim() ?? "";
          return project?.getAttribute("title") === expected.path && name === expected.id;
        },
        { path, id },
        { timeout: 25000 },
      );
      await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
      await page.waitForTimeout(500);
    };
    const fitTimeline = async () => {
      await page.locator(".timeline-toolbar button").filter({ hasText: /适配|Fit/ }).first().click();
      await page.waitForTimeout(300);
    };
    const seekFrame = async (frame: number) => {
      const ppf = Number(await page.locator(".timeline-toolbar input[type=range]").inputValue());
      const ruler = await page.locator('[data-testid="tl-ruler"]').boundingBox();
      await page.mouse.click(ruler!.x + frame * ppf, ruler!.y + 14);
      await page.waitForTimeout(200);
      for (let attempts = 0; attempts < 12; attempts += 1) {
        const current = Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
        if (current === frame) break;
        const delta = frame - current;
        if (Math.abs(delta) >= 10) await page.keyboard.press(delta > 0 ? "Shift+ArrowRight" : "Shift+ArrowLeft");
        else await page.keyboard.press(delta > 0 ? "ArrowRight" : "ArrowLeft");
        await page.waitForTimeout(80);
      }
      await page.waitForTimeout(350);
    };

    console.log("\n[1] open the three-scene feature and verify compiled structure");
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await openProject(EXAMPLE_PATH, EXAMPLE_ID);
    check((await page.locator(".clip-scene[data-scene-id]").count()) === 3, "Studio shows the three feature scenes");
    let spec = await readSpec();
    const compiled = compileSpec(spec);
    check(compiled.ok, `feature compiles (${!compiled.ok ? compiled.diagnostics.map((item) => item.code).join(",") : "ok"})`);
    if (!compiled.ok) throw new Error("feature did not compile");
    const timeline = compiled.timeline;
    check(timeline.durationInFrames >= 700 && timeline.durationInFrames <= 900, `full film is ${timeline.durationInFrames} frames / ${(timeline.durationInFrames / 30).toFixed(2)}s`);
    check(timeline.captions.length >= 9, `feature has ${timeline.captions.length} caption events`);
    check(timeline.stats.captionCount >= 9, `compiled stats count ${timeline.stats.captionCount} captions`);
    check(spec.scenes[1].transitionIn.type === "fade" && spec.scenes[2].transitionIn.type === "slide", "scene transitions include fade and slide");
    const svgElements = spec.scenes.flatMap((scene: any) => scene.elements.filter((element: any) => element.type === "svg"));
    const allTracks = svgElements.flatMap((element: any) => element.tracks);
    check(allTracks.some((track: any) => track.property === "morphProgress"), "feature includes path morph tracks");
    check(allTracks.some((track: any) => track.keyframes.some((key: any) => key.easingBezier)), "feature includes custom cubic-bezier curves");
    check(allTracks.some((track: any) => track.keyframes.some((key: any) => key.spring)), "feature includes deterministic springs");
    check(allTracks.every((track: any) => track.keyframes.every((key: any) => key.frame < timeline.durationInFrames)), "every keyframe is inside the film timeline");
    check(spec.captions.enabled, "captions are enabled");
    check(Boolean(spec.music?.assetId), `feature carries a licensed music bed (${spec.music?.assetId})`);
    check(timeline.stats.audioEventCount >= 3, `compiled feature has ${timeline.stats.audioEventCount} audio events`);

    console.log("\n[2] edit through the Studio UI: add a keyframe and a curve value");
    await propsTab();
    await fitTimeline();
    await seekFrame(120);
    const svgRow = page.locator(".tl-obj-label").filter({ hasText: "icon-stage" }).first();
    await svgRow.scrollIntoViewIfNeeded();
    await svgRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator('[data-svg-node-id="wordmark"]').click();
    await page.waitForTimeout(200);
    await page.locator(".svg-add-key select").selectOption("anchorX");
    await page.waitForTimeout(200);
    await page.locator('[data-testid="svg-add-keyframe"]').click();
    await page.waitForTimeout(350);
    spec = await readSpec();
    const anchorTrack = spec.scenes[0].elements.find((element: any) => element.id === "icon-stage").tracks.find((track: any) => track.targetId === "wordmark" && track.property === "anchorX");
    check(Boolean(anchorTrack), "Studio added an anchorX keyframe through the Inspector");
    const newKeyFrame = anchorTrack.keyframes[0].frame;
    const curveKey = page.locator(`[data-svg-track-id][data-key-frame="${newKeyFrame}"]`).first();
    await curveKey.scrollIntoViewIfNeeded();
    await curveKey.click();
    await page.waitForTimeout(300);
    const curveLane = page.locator('[data-testid="tl-svg-curve"]');
    check((await curveLane.count()) === 1, "editing the new keyframe opens the Curve lane");
    const curveX2 = page.locator('[data-testid="tl-svg-curve-x2"]');
    await curveX2.fill("0.22");
    await curveX2.press("Enter");
    await page.waitForTimeout(350);
    spec = await readSpec();
    const savedCurve = spec.scenes[0].elements.find((element: any) => element.id === "icon-stage").tracks.find((track: any) => track.targetId === "wordmark" && track.property === "anchorX");
    check(Math.abs(savedCurve.keyframes[0].easingBezier?.[2] - 0.22) < 0.001, "Studio curve input wrote the keyframe bezier");

    console.log("\n[3] save-as, close/reopen and keep editing");
    await page.keyboard.press("Control+s");
    await page.locator('[data-testid="saveas-path"]').waitFor({ state: "visible" });
    await page.locator('[data-testid="saveas-path"]').fill(PROJECT_PATH);
    await page.locator('[data-testid="saveas-confirm"]').click();
    await page.waitForTimeout(800);
    await page.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first().click();
    await page.waitForTimeout(300);
    const savedCard = page.locator(`[data-testid="project-card"][data-project-path="${PROJECT_PATH}"]`);
    await savedCard.waitFor({ state: "visible" });
    await savedCard.click();
    await page.waitForTimeout(900);
    spec = await readSpec();
    const reopened = spec.scenes[0].elements.find((element: any) => element.id === "icon-stage").tracks.find((track: any) => track.targetId === "wordmark" && track.property === "anchorX");
    check(Boolean(reopened), "saved feature reopened with the Studio-added track");
    check(spec.scenes.length === 3, "reopened feature kept all three scenes");
    check(Number(reopened.keyframes[0].easingBezier?.[2]) === 0.22, "reopened feature kept the Studio curve value");

    console.log("\n[4] Player determinism and full-size Player export at frame 600");
    await propsTab();
    await page.locator('.clip-scene[data-scene-id="composite"]').dblclick();
    await page.waitForTimeout(400);
    await seekFrame(FRAME);
    const actualFrame = Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
    check(actualFrame === FRAME, `timeline is exactly at frame ${actualFrame}`);
    await page.locator('[data-testid="player-frame"]').screenshot({ path: resolve(DOCS, "player-frame600-a.png") });
    await seekFrame(700);
    await seekFrame(FRAME);
    await page.locator('[data-testid="player-frame"]').screenshot({ path: resolve(DOCS, "player-frame600-b.png") });
    const playerA = createHash("sha256").update(readFileSync(resolve(DOCS, "player-frame600-a.png"))).digest("hex");
    const playerB = createHash("sha256").update(readFileSync(resolve(DOCS, "player-frame600-b.png"))).digest("hex");
    check(playerA === playerB, "Player frame 600 is identical after reverse scrubbing");
    await page.setViewportSize({ width: 1080, height: 1920 });
    await page.evaluate(() => {
      const style = document.createElement("style");
      style.id = "e2e-player-native";
      style.textContent = '[data-testid="player-frame"]{position:fixed!important;left:0!important;top:0!important;width:1080px!important;height:1920px!important;z-index:2147483647!important;background:#000!important;}';
      document.head.appendChild(style);
      for (const node of document.querySelectorAll(".canvas-overlay")) (node as HTMLElement).style.display = "none";
    });
    await page.waitForTimeout(1200);
    const playerFrame = page.locator('[data-testid="player-frame"]');
    const playerBox = await playerFrame.boundingBox();
    check(Boolean(playerBox && Math.round(playerBox.width) === 1080 && Math.round(playerBox.height) === 1920), `Player renders at native 1080×1920 (${Math.round(playerBox?.width ?? 0)}×${Math.round(playerBox?.height ?? 0)})`);
    const playerW = 1080;
    const playerH = 1920;
    await playerFrame.screenshot({ path: resolve(DOCS, "feature-player-frame600.png") });
    await page.setViewportSize({ width: 1440, height: 900 });

    console.log("\n[5] queue + CLI same-frame pixels, then the full 744-frame MP4");
    const submit = async (request: any) => {
      const response = await api("/api/render/jobs", { method: "POST", body: JSON.stringify({ spec, request }) });
      check(response.status === 200, `job accepted: ${request.outputPath}`);
      return response.body.job;
    };
    const waitJob = async (id: string, timeoutMs = 600000) => {
      const started = Date.now();
      for (;;) {
        const { body } = await api(`/api/render/jobs/${id}`);
        if (body?.job && ["done", "failed", "cancelled"].includes(body.job.status)) return body.job;
        if (Date.now() - started > timeoutMs) throw new Error(`TIMEOUT ${id}`);
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 1000));
      }
    };
    const queueA = await submit({ mode: "still", outputPath: "out/svg-feature-queue.png", frame: FRAME, scale: 1 });
    const doneA = await waitJob(queueA.id);
    check(doneA.status === "done", `queue still rendered (${doneA.error ?? ""})`);
    const queueB = await submit({ mode: "still", outputPath: "out/svg-feature-queue-2.png", frame: FRAME, scale: 1 });
    const doneB = await waitJob(queueB.id);
    check(doneB.status === "done", "second queue still rendered");
    check(decodedPixels("out/svg-feature-queue.png") === decodedPixels("out/svg-feature-queue-2.png"), "repeated feature queue renders are deterministic");
    const cli = spawnSync("npx", ["tsx", "scripts/still.ts", "--spec", PROJECT_PATH, "--frame", String(FRAME), "--out", "out/svg-feature-cli.png"], { encoding: "utf8", shell: true });
    check(cli.status === 0, `CLI still rendered (${cli.stderr?.slice(-120) ?? ""})`);
    check(decodedPixels("out/svg-feature-queue.png") === decodedPixels("out/svg-feature-cli.png"), "feature queue and CLI decode to identical pixels");
    const playerDiff = pixelDiff(resolve(DOCS, "feature-player-frame600.png"), "out/svg-feature-queue.png");
    check(playerDiff.ratio < 0.02 && playerDiff.mean < 8, `Player vs queue at native 1080×1920 frame 600: ${(playerDiff.ratio * 100).toFixed(2)}% changed, mean ${playerDiff.mean.toFixed(2)}, max ${playerDiff.max}`);

    const film = await submit({ mode: "video", outputPath: "out/svg-feature-film.mp4", from: 0, to: timeline.durationInFrames, crf: 20, concurrency: 2, scale: 1, loudnorm: true });
    const doneFilm = await waitJob(film.id, 900000);
    check(doneFilm.status === "done", `full feature MP4 rendered (${doneFilm.error ?? ""})`);
    const probe = ffprobe("out/svg-feature-film.mp4");
    const video = probe.streams.find((stream: any) => stream.codec_type === "video");
    check(video?.codec_name === "h264" && video?.width === 1080 && video?.height === 1920, "feature MP4 is H.264 1080×1920");
    check(Math.abs(Number(video?.nb_frames) - timeline.durationInFrames) <= 2, `feature MP4 has ~${timeline.durationInFrames} frames (${video?.nb_frames})`);
    check(Math.abs(Number(probe.format?.duration) - timeline.durationInFrames / 30) < 0.1, `feature MP4 duration is ${(timeline.durationInFrames / 30).toFixed(2)}s`);
    const audio = probe.streams.find((stream: any) => stream.codec_type === "audio");
    check(audio?.codec_name === "aac", `feature MP4 has a real AAC audio track (${audio?.codec_name ?? "none"})`);
    check(Number(audio?.sample_rate) === 48000, `feature MP4 audio sample rate is ${audio?.sample_rate ?? "none"} Hz`);
    check(Boolean(doneFilm.metadata?.loudness), `feature MP4 loudness measured (${doneFilm.metadata?.loudness?.integrated.toFixed(1) ?? "?"} LUFS / ${doneFilm.metadata?.loudness?.truePeak.toFixed(1) ?? "?"} dBTP)`);

    for (const [from, to] of [
      ["out/svg-feature-queue.png", "feature-queue-frame600.png"],
      ["out/svg-feature-cli.png", "feature-cli-frame600.png"],
      ["out/svg-feature-film.mp4", "svg-feature-film.mp4"],
      [PROJECT_PATH, "final-video-spec.json"],
      [EXAMPLE_PATH, "source-video-spec.json"],
    ] as const) copyFileSync(resolve(ROOT, from), resolve(DOCS, to));
    check(consoleIssues.length === 0, `no unexpected console warnings/errors (${consoleIssues.length})`);
    check(pageErrors.length === 0, "no uncaught page errors");
    writeFileSync(
      resolve(DOCS, "feature-e2e.json"),
      `${JSON.stringify({
        ranAt: new Date().toISOString(),
        browser: `${choice} ${browser.version()}`,
        checks,
        durationFrames: timeline.durationInFrames,
        captions: timeline.stats.captionCount,
        transitions: [spec.scenes[1].transitionIn, spec.scenes[2].transitionIn],
        playerHash: playerA,
        playerSize: { width: playerW, height: playerH },
        playerVsQueue: playerDiff,
        queuePixelHash: decodedPixels("out/svg-feature-queue.png"),
        cliPixelHash: decodedPixels("out/svg-feature-cli.png"),
        mp4: { codec: video?.codec_name, width: video?.width, height: video?.height, frames: Number(video?.nb_frames), duration: Number(probe.format?.duration), audioCodec: audio?.codec_name, sampleRate: Number(audio?.sample_rate), loudness: doneFilm.metadata?.loudness ?? null },
        evidence: ["feature-player-frame600.png", "feature-queue-frame600.png", "feature-cli-frame600.png", "svg-feature-film.mp4", "final-video-spec.json", "source-video-spec.json"],
      }, null, 2)}\n`,
      "utf8",
    );
    console.log(`\n[feature-e2e] PASSED ${checks.length} checks`);
  } finally {
    await browser?.close().catch(() => undefined);
    await handle?.close().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(`\n[feature-e2e] FAILED after ${checks.length} passed checks`);
  console.error(`[feature-e2e] ERROR: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exit(1);
});
