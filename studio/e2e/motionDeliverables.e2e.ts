/**
 * Motion Design deliverable E2E.
 *
 * For one work (product / technical / brand): open it in Studio, add a real
 * keyframe + curve value through the UI, save-as/reopen, render three keyframe
 * stills, compare Player/queue/CLI at one frame, and render the full MP4 with
 * audio through the Studio queue.
 *
 * Usage:
 *   npx tsx studio/e2e/motionDeliverables.e2e.ts product
 *   npx tsx studio/e2e/motionDeliverables.e2e.ts technical
 *   npx tsx studio/e2e/motionDeliverables.e2e.ts brand
 */
import { chromium, type Browser, type BrowserType, type Page } from "playwright-core";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer, type StudioServerHandle } from "../server/server";
import { compileSpec } from "../../src/compiler/compile";
import { lintDesign } from "../../src/compiler/designLint";
import { VideoSpecSchema } from "../../src/schema/spec";
import { REVIEW_FRAMES, extractReviewFrames } from "../../scripts/motion-review";

const ROOT = resolve(".");
const BASE = "http://127.0.0.1:4338";
const DOCS = resolve(ROOT, "docs/studio/motion-design");
const checks: string[] = [];

interface Work {
  key: "product" | "technical" | "brand";
  id: string;
  example: string;
  project: string;
  stageId: string;
  nodeId: string;
  editFrame: number;
  playerFrame: number;
  keyframes: number[];
  stagger: { stageId: string; nodeId: string; frame: number; property: "opacity" | "y" | "scaleX"; children: number };
}

const WORKS: Record<Work["key"], Work> = {
  product: {
    key: "product",
    id: "motion-breeze-keys",
    example: "examples/motion-breeze-keys.json",
    project: "studio/projects/motion-breeze-keys-studio.json",
    stageId: "product-stage",
    nodeId: "key-0-0",
    editFrame: 130,
    playerFrame: 280,
    keyframes: [40, 130, 280, 360],
    stagger: { stageId: "product-stage", nodeId: "keyboard", frame: 130, property: "opacity", children: 37 },
  },
  technical: {
    key: "technical",
    id: "svg-technical-30",
    example: "examples/svg-technical-30.json",
    project: "studio/projects/svg-technical-30-studio.json",
    stageId: "icon-stage",
    nodeId: "mark",
    editFrame: 120,
    playerFrame: 420,
    keyframes: [100, 420, 760],
    stagger: { stageId: "composite-stage", nodeId: "layers", frame: 620, property: "opacity", children: 3 },
  },
  brand: {
    key: "brand",
    id: "motion-brand-10",
    example: "examples/motion-brand-10.json",
    project: "studio/projects/motion-brand-10-studio.json",
    stageId: "brand-stage",
    nodeId: "mark-path",
    editFrame: 150,
    playerFrame: 240,
    keyframes: [40, 180, 290],
    stagger: { stageId: "brand-stage", nodeId: "letters", frame: 150, property: "scaleX", children: 9 },
  },
};

const work = WORKS[(process.argv[2] as Work["key"]) ?? "product"];
if (!work) throw new Error(`unknown work ${process.argv[2]}`);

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

function pngSize(file: string): { width: number; height: number } {
  const result = spawnSync(
    "ffprobe",
    ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-print_format", "json", resolve(ROOT, file)],
    { encoding: "utf8" },
  );
  if (result.status !== 0) throw new Error(result.stderr);
  const stream = JSON.parse(result.stdout).streams?.[0];
  if (!stream) throw new Error(`no image stream in ${file}`);
  return { width: Number(stream.width), height: Number(stream.height) };
}

function ffprobe(file: string): any {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "-count_frames", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("请先运行 npm run studio:build");
  const dir = resolve(DOCS, work.key);
  mkdirSync(dir, { recursive: true });
  rmSync(resolve(ROOT, work.project), { force: true });
  rmSync(resolve(ROOT, "studio/recovery", `${work.id}.json`), { force: true });
  const outPrefix = `motion-${work.key}`;
  const files = [
    `out/${outPrefix}-queue.png`,
    `out/${outPrefix}-queue-2.png`,
    `out/${outPrefix}-cli.png`,
    `out/${outPrefix}-player.png`,
    `out/${outPrefix}-film.mp4`,
    ...work.keyframes.map((frame) => `out/${outPrefix}-key-${frame}.png`),
  ];
  for (const file of files) rmSync(resolve(ROOT, file), { force: true });

  let handle: StudioServerHandle | null = null;
  let browser: Browser | null = null;
  try {
    handle = createStudioServer({ root: ROOT, port: 4338, host: "127.0.0.1", quiet: true });
    await handle.ready;
    const launcher: BrowserType = chromium;
    const executablePath = process.env.STUDIO_CHROMIUM_PATH ?? process.env.STUDIO_BROWSER_EXECUTABLE ?? null;
    browser = await launcher.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
    console.log(`[motion:${work.key}] browser=${browser.version()}`);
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
      await page.waitForTimeout(200);
    };
    const readSpec = async (): Promise<any> => {
      await jsonTab();
      await page.waitForTimeout(250);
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
      await page.waitForTimeout(250);
    };
    const seekFrame = async (frame: number) => {
      const ppf = Number(await page.locator(".timeline-toolbar input[type=range]").inputValue());
      const ruler = await page.locator('[data-testid="tl-ruler"]').boundingBox();
      await page.mouse.click(ruler!.x + frame * ppf, ruler!.y + 14);
      await page.waitForTimeout(180);
      for (let attempt = 0; attempt < 16; attempt += 1) {
        const current = Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
        if (current === frame) break;
        const delta = frame - current;
        if (Math.abs(delta) >= 10) await page.keyboard.press(delta > 0 ? "Shift+ArrowRight" : "Shift+ArrowLeft");
        else await page.keyboard.press(delta > 0 ? "ArrowRight" : "ArrowLeft");
        await page.waitForTimeout(70);
      }
      await page.waitForTimeout(300);
    };

    console.log(`\n[1] ${work.key}: open and verify the compiled motion work`);
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await openProject(work.example, work.id);
    let spec = await readSpec();
    const compiled = compileSpec(VideoSpecSchema.parse(spec));
    check(compiled.ok, `${work.key} compiles`);
    if (!compiled.ok) throw new Error("compile failed");
    const timeline = compiled.timeline;
    const lint = lintDesign(spec);
    check(lint.ok, `${work.key} passes design lint (${lint.checked.scenes} scenes / ${lint.checked.elements} elements)`);
    check(timeline.captions.length > 0, `${work.key} has ${timeline.captions.length} caption events`);
    check(timeline.stats.audioEventCount > 0, `${work.key} has ${timeline.stats.audioEventCount} audio events`);
    check((await page.locator(".clip-scene[data-scene-id]").count()) === spec.scenes.length, "Studio shows every scene");
    check((await page.locator('[data-testid="canvas-camera-viewfinder"]').count()) === 1, "Canvas exposes the camera viewfinder");

    console.log("\n[2] Studio edit: add a keyframe and set its curve");
    await propsTab();
    await fitTimeline();
    await seekFrame(work.editFrame);
    const stageRow = page.locator(".tl-obj-label").filter({ hasText: work.stageId }).first();
    await stageRow.scrollIntoViewIfNeeded();
    await stageRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator(`[data-svg-node-id="${work.nodeId}"]`).click();
    await page.waitForTimeout(200);
    await page.locator(".svg-add-key select").selectOption("anchorX");
    await page.waitForTimeout(150);
    await page.locator('[data-testid="svg-add-keyframe"]').click();
    await page.waitForTimeout(300);
    spec = await readSpec();
    const editedTrack = spec.scenes.flatMap((scene: any) => scene.elements).find((element: any) => element.id === work.stageId)?.tracks.find((track: any) => track.targetId === work.nodeId && track.property === "anchorX");
    check(Boolean(editedTrack), "Studio added an anchorX property track through the Inspector");
    const keyFrame = editedTrack.keyframes[0].frame;
    const diamond = page.locator(`[data-svg-track-id="${editedTrack.id}"][data-key-frame="${keyFrame}"]`).first();
    await diamond.scrollIntoViewIfNeeded();
    await diamond.click();
    await page.waitForTimeout(250);
    check((await page.locator('[data-testid="tl-svg-curve"]').count()) === 1, "the new keyframe opens the Curve lane");
    await page.locator('[data-testid="tl-svg-curve-x2"]').fill("0.22");
    await page.locator('[data-testid="tl-svg-curve-x2"]').press("Enter");
    await page.waitForTimeout(300);

    console.log("\n[3] save-as, reopen, keep the Studio edit");
    await page.keyboard.press("Control+s");
    await page.locator('[data-testid="saveas-path"]').waitFor({ state: "visible" });
    await page.locator('[data-testid="saveas-path"]').fill(work.project);
    await page.locator('[data-testid="saveas-confirm"]').click();
    await page.waitForTimeout(800);
    await page.reload({ waitUntil: "networkidle" });
    await page.locator(".topbar").waitFor({ state: "visible" });
    await openProject(work.project, work.id);
    spec = await readSpec();
    const reopened = spec.scenes.flatMap((scene: any) => scene.elements).find((element: any) => element.id === work.stageId)?.tracks.find((track: any) => track.targetId === work.nodeId && track.property === "anchorX");
    check(Boolean(reopened), "reopened work kept the Studio property track");
    check(Number(reopened.keyframes[0].easingBezier?.[2]) === 0.22, "reopened work kept the Studio curve");

    console.log("\n[3b] apply an editable motion preset from the Presets tab, then undo it");
    await propsTab();
    await fitTimeline();
    await seekFrame(work.editFrame);
    const presetStageRow = page.locator(".tl-obj-label").filter({ hasText: work.stageId }).first();
    await presetStageRow.scrollIntoViewIfNeeded();
    await presetStageRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator(`[data-svg-node-id="${work.nodeId}"]`).click();
    await page.waitForTimeout(200);
    await page.locator('.left-panel [role="tab"]').filter({ hasText: /预设|Presets/ }).first().click();
    await page.locator('[data-testid="motion-preset-overshoot"]').click();
    await page.waitForTimeout(400);
    spec = await readSpec();
    const presetTracks = spec.scenes
      .flatMap((scene: any) => scene.elements)
      .find((element: any) => element.id === work.stageId)
      ?.tracks.filter((track: any) => track.targetId === work.nodeId && track.id.includes("-preset-overshoot-"));
    check(Boolean(presetTracks && presetTracks.length === 2), "motion preset added editable scaleX/scaleY tracks");
    check(presetTracks.every((track: any) => track.keyframes.length === 3 && Array.isArray(track.keyframes[0].easingBezier)), "preset keyframes keep explicit overshoot curves");
    await page.locator('.left-panel [role="tab"]').filter({ hasText: /预设|Presets/ }).first().click();
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    spec = await readSpec();
    const afterUndo = spec.scenes
      .flatMap((scene: any) => scene.elements)
      .find((element: any) => element.id === work.stageId)
      ?.tracks.some((track: any) => track.id.includes("-preset-overshoot-"));
    check(!afterUndo, "one undo removes the whole preset in a single step");

    console.log("\n[3c] stagger from the Inspector, one undo reverts it");
    await propsTab();
    await fitTimeline();
    await seekFrame(work.stagger.frame);
    const staggerStageRow = page.locator(".tl-obj-label").filter({ hasText: work.stagger.stageId }).first();
    await staggerStageRow.scrollIntoViewIfNeeded();
    await staggerStageRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator(`[data-svg-node-id="${work.stagger.nodeId}"]`).click();
    await page.waitForTimeout(250);
    await page.locator('[data-testid="svg-stagger"]').waitFor({ state: "visible" });
    if (work.stagger.property !== "opacity") {
      await page.locator('[data-testid="svg-stagger"] select').nth(0).selectOption(work.stagger.property);
      await page.waitForTimeout(150);
    }
    await page.locator('[data-testid="svg-apply-stagger"]').click();
    await page.waitForTimeout(400);
    spec = await readSpec();
    const staggerTracks = spec.scenes
      .flatMap((scene: any) => scene.elements)
      .find((element: any) => element.id === work.stagger.stageId)
      ?.tracks.filter((track: any) => track.id.includes(`-stagger-${work.stagger.property}-`));
    check(Boolean(staggerTracks && staggerTracks.length === work.stagger.children), `stagger created ${work.stagger.children} editable tracks`);
    const starts = new Set(staggerTracks.map((track: any) => track.keyframes[0].frame));
    check(starts.size === work.stagger.children, "each child starts on its own frame");
    await propsTab();
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    spec = await readSpec();
    const staggerLeft = spec.scenes
      .flatMap((scene: any) => scene.elements)
      .find((element: any) => element.id === work.stagger.stageId)
      ?.tracks.some((track: any) => track.id.includes(`-stagger-${work.stagger.property}-`));
    check(!staggerLeft, "one undo removes every stagger track");

    console.log("\n[4] Player determinism and native export");
    await propsTab();
    await seekFrame(work.playerFrame);
    // Web fonts finish asynchronously after the reload; wait for them before the
    // determinism screenshot so the comparison measures rendering, not font load.
    await page.evaluate(() => (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready);
    await page.waitForTimeout(600);
    const actualFrame = Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
    check(actualFrame === work.playerFrame, `playhead is exactly frame ${actualFrame}`);
    await page.locator('[data-testid="player-frame"]').screenshot({ path: resolve(ROOT, `out/${outPrefix}-player-a.png`) });
    await seekFrame(work.playerFrame + 30);
    await seekFrame(work.playerFrame);
    await page.waitForTimeout(400);
    await page.locator('[data-testid="player-frame"]').screenshot({ path: resolve(ROOT, `out/${outPrefix}-player-b.png`) });
    const playerSize = pngSize(`out/${outPrefix}-player-a.png`);
    const playerAB = pixelDiff(`out/${outPrefix}-player-a.png`, `out/${outPrefix}-player-b.png`);
    // Byte equality is stricter than the rasteriser allows: repeated screenshots of
    // the same frame can differ by one colour level on antialiased edges. A visible
    // drift (shifted element, missing shape) would raise mean/max far above this.
    check(
      playerAB.mean < 0.05 && playerAB.max <= 3,
      `Player is deterministic after reverse scrubbing (${playerSize.width}×${playerSize.height}, mean ${playerAB.mean.toFixed(3)}, max ${playerAB.max})`,
    );

    const nativeWidth = timeline.width;
    const nativeHeight = timeline.height;
    await page.setViewportSize({ width: nativeWidth, height: nativeHeight });
    await page.evaluate(({ width, height }) => {
      const style = document.createElement("style");
      style.id = "e2e-player-native";
      style.textContent = `[data-testid="player-frame"]{position:fixed!important;left:0!important;top:0!important;width:${width}px!important;height:${height}px!important;z-index:2147483647!important;background:#000!important;}`;
      document.head.appendChild(style);
      for (const node of document.querySelectorAll(".canvas-overlay")) (node as HTMLElement).style.display = "none";
    }, { width: nativeWidth, height: nativeHeight });
    await page.waitForTimeout(1100);
    const playerBox = await page.locator('[data-testid="player-frame"]').boundingBox();
    check(
      Boolean(playerBox && Math.round(playerBox.width) === nativeWidth && Math.round(playerBox.height) === nativeHeight),
      `Player exports at native ${nativeWidth}×${nativeHeight}`,
    );
    await page.locator('[data-testid="player-frame"]').screenshot({ path: resolve(ROOT, `out/${outPrefix}-player.png`) });
    await page.evaluate(() => {
      document.querySelector("#e2e-player-native")?.remove();
      for (const node of document.querySelectorAll(".canvas-overlay")) (node as HTMLElement).style.display = "";
    });
    await page.setViewportSize({ width: 1440, height: 900 });

    console.log("\n[5] keyframe stills, queue/CLI comparison and full MP4");
    for (const frame of work.keyframes) {
      const cli = spawnSync("npx", ["tsx", "scripts/still.ts", "--spec", work.project, "--frame", String(frame), "--out", `out/${outPrefix}-key-${frame}.png`], { encoding: "utf8", shell: true });
      check(cli.status === 0, `keyframe still ${frame} rendered (${cli.stderr?.slice(-120) ?? ""})`);
      copyFileSync(resolve(ROOT, `out/${outPrefix}-key-${frame}.png`), resolve(dir, `keyframe-${frame}.png`));
    }
    const submit = async (request: any) => {
      const response = await api("/api/render/jobs", { method: "POST", body: JSON.stringify({ spec, request }) });
      check(response.status === 200, `job accepted: ${request.outputPath}`);
      return response.body.job;
    };
    const waitJob = async (id: string, timeoutMs = 900000) => {
      const started = Date.now();
      for (;;) {
        const { body } = await api(`/api/render/jobs/${id}`);
        if (body?.job && ["done", "failed", "cancelled"].includes(body.job.status)) return body.job;
        if (Date.now() - started > timeoutMs) throw new Error(`TIMEOUT ${id}`);
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 1000));
      }
    };
    const queueA = await submit({ mode: "still", outputPath: `out/${outPrefix}-queue.png`, frame: work.playerFrame, scale: 1 });
    const doneA = await waitJob(queueA.id);
    check(doneA.status === "done", `queue still rendered (${doneA.error ?? ""})`);
    const queueB = await submit({ mode: "still", outputPath: `out/${outPrefix}-queue-2.png`, frame: work.playerFrame, scale: 1 });
    const doneB = await waitJob(queueB.id);
    check(doneB.status === "done", "second queue still rendered");
    check(decodedPixels(`out/${outPrefix}-queue.png`) === decodedPixels(`out/${outPrefix}-queue-2.png`), "queue stills are deterministic");
    const cli = spawnSync("npx", ["tsx", "scripts/still.ts", "--spec", work.project, "--frame", String(work.playerFrame), "--out", `out/${outPrefix}-cli.png`], { encoding: "utf8", shell: true });
    check(cli.status === 0, `CLI still rendered (${cli.stderr?.slice(-120) ?? ""})`);
    check(decodedPixels(`out/${outPrefix}-queue.png`) === decodedPixels(`out/${outPrefix}-cli.png`), "queue and CLI decode identically");
    const playerDiff = pixelDiff(resolve(ROOT, `out/${outPrefix}-player.png`), resolve(ROOT, `out/${outPrefix}-queue.png`));
    check(playerDiff.ratio < 0.025 && playerDiff.mean < 8, `Player vs queue: ${(playerDiff.ratio * 100).toFixed(2)}% changed, mean ${playerDiff.mean.toFixed(2)}`);

    const film = await submit({ mode: "video", outputPath: `out/${outPrefix}-film.mp4`, from: 0, to: timeline.durationInFrames, crf: 20, concurrency: 2, scale: 1, loudnorm: true });
    const doneFilm = await waitJob(film.id);
    check(doneFilm.status === "done", `full MP4 rendered (${doneFilm.error ?? ""})`);
    const probe = ffprobe(`out/${outPrefix}-film.mp4`);
    const video = probe.streams.find((stream: any) => stream.codec_type === "video");
    const audio = probe.streams.find((stream: any) => stream.codec_type === "audio");
    check(video?.codec_name === "h264" && video?.width === nativeWidth && video?.height === nativeHeight, `full MP4 is H.264 ${nativeWidth}×${nativeHeight}`);
    check(Math.abs(Number(video?.nb_frames) - timeline.durationInFrames) <= 2, `full MP4 has ${video?.nb_frames} frames`);
    check(Math.abs(Number(probe.format?.duration) - timeline.durationInFrames / 30) < 0.1, "full MP4 duration matches the timeline");
    check(audio?.codec_name === "aac" && Number(audio?.sample_rate) === 48000, "full MP4 has AAC 48kHz audio");
    check(Boolean(doneFilm.metadata?.loudness), "full MP4 loudness was measured");

    for (const [from, to] of [
      [`out/${outPrefix}-queue.png`, "player-frame-queue.png"],
      [`out/${outPrefix}-cli.png`, "cli-frame.png"],
      [`out/${outPrefix}-player.png`, "player-native.png"],
      [`out/${outPrefix}-film.mp4`, `${work.key}.mp4`],
      [work.project, "final-video-spec.json"],
      [work.example, "source-video-spec.json"],
    ] as const) copyFileSync(resolve(ROOT, from), resolve(dir, to));

    console.log("\n[6] review evidence from the delivered MP4");
    const reviewEvidence = extractReviewFrames({
      work: work.key,
      specPath: work.project,
      filmPath: `out/${outPrefix}-film.mp4`,
      outDir: resolve(dir, "review-frames"),
      frames: REVIEW_FRAMES[work.key],
    });
    check(reviewEvidence.frames.length === REVIEW_FRAMES[work.key].length, `reviewed ${reviewEvidence.frames.length} delivered frames`);
    for (const frame of reviewEvidence.frames) {
      check(frame.ssim >= 0.95, `frame ${frame.frame} matches the spec (SSIM ${frame.ssim.toFixed(4)})`);
    }
    check(reviewEvidence.mobile.captionFontPx >= 12, `caption renders ${reviewEvidence.mobile.captionFontPx}px at 375px width`);
    const reviewPath = resolve(dir, "review.json");
    check(existsSync(reviewPath), "human review record exists (review.json)");
    const reviewDoc = JSON.parse(readFileSync(reviewPath, "utf8")) as {
      scores?: Record<string, { value?: number; rationale?: string }>;
      frames?: number[];
      mobileReadability?: string;
      noAccidentalCrop?: string;
      noMeaninglessMotion?: string;
      issues?: string[];
    };
    const scoreNames = ["composition", "visualUnity", "narrativeClarity", "rhythm", "motionSmoothness"] as const;
    const reviewScores: Record<string, number> = {};
    for (const name of scoreNames) {
      const entry = reviewDoc.scores?.[name];
      check(Boolean(entry && Number.isInteger(entry.value) && (entry.value as number) >= 8), `${name} scored ${entry?.value} (>=8)`);
      check(Boolean(entry?.rationale && entry.rationale.length >= 40), `${name} score cites frame evidence`);
      reviewScores[name] = entry!.value as number;
    }
    check(
      Array.isArray(reviewDoc.frames) && reviewDoc.frames.length === reviewEvidence.frames.length && reviewDoc.frames.every((frame) => reviewEvidence.frames.some((item) => item.frame === frame)),
      "review.json scores the same frames that were extracted from the MP4",
    );
    check(Boolean(reviewDoc.mobileReadability && reviewDoc.mobileReadability.length >= 40), "mobile readability observation recorded");

    check(consoleIssues.length === 0, `no unexpected console warnings/errors (${consoleIssues.length})`);
    check(pageErrors.length === 0, "no uncaught page errors");
    const report = {
      work: work.key,
      ranAt: new Date().toISOString(),
      browser: browser.version(),
      checks,
      durationFrames: timeline.durationInFrames,
      durationSec: timeline.durationInFrames / 30,
      scenes: timeline.stats.sceneCount,
      captions: timeline.stats.captionCount,
      audioEvents: timeline.stats.audioEventCount,
      tracks: spec.scenes.flatMap((scene: any) => scene.elements.flatMap((element: any) => (element.type === "svg" ? element.tracks : []))).length,
      lint: { ok: lint.ok, diagnostics: lint.diagnostics.length, checked: lint.checked },
      playerVsQueue: playerDiff,
      playerVsPlayer: { size: playerSize, ...playerAB },
      queuePixelHash: decodedPixels(`out/${outPrefix}-queue.png`),
      cliPixelHash: decodedPixels(`out/${outPrefix}-cli.png`),
      mp4: { codec: video?.codec_name, width: video?.width, height: video?.height, frames: Number(video?.nb_frames), duration: Number(probe.format?.duration), audioCodec: audio?.codec_name, sampleRate: Number(audio?.sample_rate), loudness: doneFilm.metadata?.loudness ?? null },
      keyframes: work.keyframes,
      review: {
        source: `docs/studio/motion-design/${work.key}/review.json`,
        scores: reviewScores,
        rationales: Object.fromEntries(scoreNames.map((name) => [name, reviewDoc.scores?.[name]?.rationale ?? ""])),
        mobileReadability: reviewDoc.mobileReadability,
        noAccidentalCrop: reviewDoc.noAccidentalCrop,
        noMeaninglessMotion: reviewDoc.noMeaninglessMotion,
        issues: reviewDoc.issues ?? [],
        frames: reviewEvidence.frames.map((frame) => ({ frame: frame.frame, second: frame.second, ssim: Number(frame.ssim.toFixed(4)), caption: frame.caption })),
        mobile: reviewEvidence.mobile,
      },
      evidence: ["keyframe-*.png", "player-frame-queue.png", "cli-frame.png", "player-native.png", `${work.key}.mp4`, "final-video-spec.json", "source-video-spec.json", "review.json", "review-frames/", "review-frames/review-evidence.json"],
    };
    writeFileSync(resolve(dir, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(`\n[motion:${work.key}] PASSED ${checks.length} checks`);
  } finally {
    await browser?.close().catch(() => undefined);
    await handle?.close().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(`\n[motion:${work.key}] FAILED after ${checks.length} passed checks`);
  console.error(`[motion:${work.key}] ERROR: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exit(1);
});
