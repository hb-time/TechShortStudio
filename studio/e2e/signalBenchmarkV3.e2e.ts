/**
 * The Shape of a Signal V3 — 15s motion benchmark, produced in the real Studio.
 *
 * V3 removes the V2 75-action dense camera workaround and replaces it with a
 * single continuous follow action, plus engine/Studio capabilities:
 *
 *   - closed-path start-anchor drag (48 segments stay closed, no gap)
 *   - Studio Morph target selection (module-outer -> module-alt node)
 *   - continuous follow Inspector (anchor 0.34 -> 0.30, zoom 1.6 -> 1.7)
 *   - expanded Stagger (rotation + press easing) with one-command undo/redo
 *
 * The session is recorded, the project is saved, reloaded and re-verified, a
 * still is exported through the Render Center UI (modified export), then stills
 * and the full 450-frame film are rendered through the real queue. A separate
 * 1x playback of the complete 15s film is recorded.
 *
 * Run:
 *   npm run studio:build
 *   npx tsx studio/e2e/signalBenchmarkV3.e2e.ts
 */
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer } from "../server/server";
import { compileSpec } from "../../src/compiler/compile";
import { cameraViewportAt } from "../../src/compiler/cameraFollow";
import { cameraTransform, worldToScreen } from "../../src/compiler/camera";
import { svgWorldCenter } from "../../src/svg/evaluate";
import { pathEndpoints } from "../../src/svg/pathEdit";
import { VideoSpecSchema } from "../../src/schema/spec";

const ROOT = resolve(".");
const PORT = Number(process.env.SIGNAL_BENCH_V3_PORT ?? 4348);
const BASE = `http://127.0.0.1:${PORT}`;
const ID = "shape-of-a-signal-v3";
const EXAMPLE = "examples/shape-of-a-signal-v3.json";
const PROJECT = "studio/projects/shape-of-a-signal-v3-benchmark.json";
const DELIVERY = "motion-v3-verification";
const V3 = `${DELIVERY}/V3`;
const STILLS = [20, 85, 100, 120, 140, 149, 205, 290, 345, 440];
const FOLLOW_STILLS = [85, 100, 120, 140, 149];
const checks: string[] = [];

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`CHECK FAILED: ${message}`);
  checks.push(message);
  console.log(`  ok ${message}`);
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

function ffprobe(file: string): any {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "-count_frames", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(String(result.stderr));
  return JSON.parse(result.stdout);
}

function decode(file: string): void {
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(ROOT, file), "-f", "null", "-"], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(String(result.stderr));
}

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(resolve(ROOT, file))).digest("hex");
}

function pngSize(file: string): { width: number; height: number } {
  const result = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(String(result.stderr));
  const stream = (JSON.parse(result.stdout) as { streams?: { width?: number; height?: number }[] }).streams?.[0];
  return { width: stream?.width ?? 0, height: stream?.height ?? 0 };
}

function ffmpegToMp4(source: string, target: string): void {
  const result = spawnSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", resolve(ROOT, source), "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", resolve(ROOT, target)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(String(result.stderr));
}

function findNode(nodes: any[], id: string): any {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = findNode(node.children ?? [], id);
    if (child) return child;
  }
  return null;
}

/** Independent pixel check: centroid of the largest orange blob (the pulse dot). */
function measureOrangeDot(pngPath: string, width = 1920, height = 1080): { x: number; y: number; area: number } {
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(ROOT, pngPath), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], {
    maxBuffer: width * height * 3 + 4096,
  });
  if (result.status !== 0) throw new Error(String(result.stderr));
  const buf = result.stdout as Buffer;
  const mask = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < buf.length; i += 3, p += 1) {
    const r = buf[i]!;
    const g = buf[i + 1]!;
    const b = buf[i + 2]!;
    if (r >= 180 && g >= 55 && g <= 115 && b <= 90 && r - g > 90) mask[p] = 1;
  }
  const visited = new Uint8Array(width * height);
  let best = { area: 0, x: 0, y: 0 };
  const stack: number[] = [];
  for (let p = 0; p < mask.length; p += 1) {
    if (!mask[p] || visited[p]) continue;
    stack.length = 0;
    stack.push(p);
    visited[p] = 1;
    let area = 0;
    let sx = 0;
    let sy = 0;
    while (stack.length > 0) {
      const q = stack.pop()!;
      const x = q % width;
      const y = (q - x) / width;
      area += 1;
      sx += x;
      sy += y;
      for (const n of [q - 1, q + 1, q - width, q + width]) {
        if (n < 0 || n >= mask.length || visited[n] || !mask[n]) continue;
        if ((n === q - 1 && x === 0) || (n === q + 1 && x === width - 1)) continue;
        visited[n] = 1;
        stack.push(n);
      }
    }
    if (area > best.area) best = { area, x: sx / area, y: sy / area };
  }
  return best;
}

/** Analytical cross-check of the follow anchor through the render camera path. */
function analyticFollowError(spec: any, anchorX: number): { maxPx: number; avgPx: number; frames: number } {
  const compiled = compileSpec(VideoSpecSchema.parse(spec));
  if (!compiled.ok) throw new Error("analyticFollowError: spec does not compile");
  const scene = (compiled.timeline as any).scenes[0];
  const element = scene.elements.find((item: any) => item.id === "signal-stage");
  let max = 0;
  let sum = 0;
  let count = 0;
  for (let frame = 75; frame < 150; frame += 1) {
    const viewport = cameraViewportAt(scene, frame, 1920, 1080, (_name: any, t: number) => t);
    const transform = cameraTransform(viewport, 1920);
    const center = svgWorldCenter(element, "pulse", frame);
    if (!center) continue;
    const point = worldToScreen(center, transform);
    const distance = Math.hypot(point.x - anchorX * 1920, point.y - 540);
    max = Math.max(max, distance);
    sum += distance;
    count += 1;
  }
  return { maxPx: Number(max.toFixed(2)), avgPx: Number((sum / Math.max(1, count)).toFixed(2)), frames: count };
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("run npm run studio:build first");
  const executablePath = process.env.STUDIO_CHROMIUM_PATH ?? process.env.STUDIO_BROWSER_EXECUTABLE ?? null;
  if (!process.env.STUDIO_BROWSER_EXECUTABLE) process.env.STUDIO_BROWSER_EXECUTABLE = executablePath ?? "";
  for (const dir of [V3, `${V3}/assets`, `${V3}/assets/keyframes`, "out/studio-record"]) {
    mkdirSync(resolve(ROOT, dir), { recursive: true });
  }
  rmSync(resolve(ROOT, PROJECT), { force: true });
  rmSync(resolve(ROOT, "studio/recovery", `${ID}.json`), { force: true });
  for (const frame of STILLS) rmSync(resolve(ROOT, `out/v3-still-${frame}.png`), { force: true });
  rmSync(resolve(ROOT, "out/shape-of-a-signal-v3-final.mp4"), { force: true });
  rmSync(resolve(ROOT, "out/v3-operation-export.png"), { force: true });
  for (const file of ["studio-v3-session.webm", "studio-v3-playback.webm"]) rmSync(resolve(ROOT, "out/studio-record", file), { force: true });

  let browser: Browser | null = null;
  let recordedContext: BrowserContext | null = null;
  let workingContext: BrowserContext | null = null;
  let playbackContext: BrowserContext | null = null;
  try {
    const handle = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
    await handle.ready;
    browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true });

    const viewport = { width: 1440, height: 900 };
    recordedContext = await browser.newContext({
      viewport,
      acceptDownloads: true,
      recordVideo: { dir: resolve(ROOT, "out/studio-record"), size: viewport },
    });
    const page: Page = await recordedContext.newPage();
    page.setDefaultTimeout(30000);
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
    const editEvidence: any = {};

    const propsTab = async () => {
      await page.locator('.right-panel [role="tab"]').filter({ hasText: /^属性$|^Props$/ }).first().click();
      await page.waitForTimeout(180);
    };
    const jsonTab = async () => {
      await page.locator('.right-panel [role="tab"]').filter({ hasText: /^JSON$/ }).first().click();
      await page.waitForTimeout(220);
    };
    const readSpec = async (): Promise<any> => {
      await jsonTab();
      await page.waitForTimeout(260);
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
      check(Boolean(await page.locator('[data-testid="tl-ruler"]').count()), "timeline ruler is visible");
      const altClick = async (x: number, y: number) => {
        await page.keyboard.down("Alt");
        await page.mouse.click(x, y);
        await page.keyboard.up("Alt");
      };
      for (let attempt = 0; attempt < 24; attempt += 1) {
        const current = Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
        if (current === frame) break;
        const ppf = Number(await page.locator(".timeline-toolbar input[type=range]").inputValue());
        const ruler = await page.locator('[data-testid="tl-ruler"]').boundingBox();
        // Alt bypasses beat/playhead snapping. Attempt 0 clicks the target;
        // later attempts subtract the measured mapping offset (current-frame).
        const targetFrames = attempt === 0 ? frame : 2 * frame - current;
        await altClick(ruler!.x + targetFrames * ppf + 2, ruler!.y + 14);
        await page.waitForTimeout(160);
      }
      const current = Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
      check(current === frame, `playhead seeks to f${frame} (got f${current})`);
    };
    const selectStage = async () => {
      await propsTab();
      const stageRow = page.locator(".tl-obj-label").filter({ hasText: "signal-stage" }).first();
      await stageRow.scrollIntoViewIfNeeded();
      await stageRow.click();
      await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
      await page.waitForTimeout(220);
    };
    const ensureGroupOpen = async (groupId: string, childId: string) => {
      if ((await page.locator(`[data-svg-node-id="${childId}"]`).count()) > 0) return;
      const row = page.locator(`[data-svg-node-id="${groupId}"]`);
      await row.locator(".svg-node-toggle").click();
      await page.waitForTimeout(220);
    };
    const selectSvgNode = async (nodeId: string) => {
      const row = page.locator(`[data-svg-node-id="${nodeId}"]`);
      await row.scrollIntoViewIfNeeded();
      await row.click();
      await page.waitForTimeout(280);
    };
    const waitJob = async (id: string, timeoutMs = 1_500_000) => {
      const started = Date.now();
      for (;;) {
        const { body } = await api(`/api/render/jobs/${id}`);
        if (body?.job && ["done", "failed", "cancelled"].includes(body.job.status)) return body.job;
        if (Date.now() - started > timeoutMs) throw new Error(`TIMEOUT ${id}`);
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 1000));
      }
    };
    const currentJobIds = async (): Promise<Set<string>> => {
      const { body } = await api("/api/render/jobs");
      return new Set<string>((body?.jobs ?? []).map((job: any) => job.id as string));
    };
    const findNewJob = async (before: Set<string>, outputPath: string) => {
      const started = Date.now();
      for (;;) {
        const { body } = await api("/api/render/jobs");
        const found = (body?.jobs ?? []).find((job: any) => !before.has(job.id) && job.request?.outputPath === outputPath);
        if (found) return found;
        if (Date.now() - started > 15000) throw new Error(`no new job for ${outputPath}`);
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
      }
    };
    const submitJob = async (spec: any, request: any) => {
      const response = await api("/api/render/jobs", { method: "POST", body: JSON.stringify({ spec, request }) });
      check(response.status === 200, `queue accepted ${request.mode} ${request.outputPath}`);
      return response.body.job;
    };

    console.log("\n[1] open the V3 example and save a Studio project copy");
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await openProject(EXAMPLE, ID);
    check(existsSync(resolve(ROOT, EXAMPLE)), "generated V3 example exists");
    await page.keyboard.press("Control+s");
    await page.locator('[data-testid="saveas-path"]').waitFor({ state: "visible" });
    await page.locator('[data-testid="saveas-path"]').fill(PROJECT);
    await page.locator('[data-testid="saveas-confirm"]').click();
    await page.waitForTimeout(900);
    check(existsSync(resolve(ROOT, PROJECT)), "Studio wrote the V3 benchmark project copy");

    console.log("\n[2] closed-path start-anchor drag on module-outer (f205)");
    await fitTimeline();
    await seekFrame(205);
    await selectStage();
    await ensureGroupOpen("module", "module-rot");
    await ensureGroupOpen("module-rot", "module-outer");
    await selectSvgNode("module-outer");
    const beforeSpec = await readSpec();
    await propsTab();
    await selectStage();
    await ensureGroupOpen("module", "module-rot");
    await ensureGroupOpen("module-rot", "module-outer");
    await selectSvgNode("module-outer");
    const beforeNode = findNode(beforeSpec.scenes[0].elements.find((e: any) => e.id === "signal-stage").nodes, "module-outer");
    const beforeD = beforeNode.geometry.d as string;
    const beforeEndpoints = pathEndpoints(beforeD);
    check(beforeEndpoints.closed && beforeEndpoints.segments === 48, `module-outer starts closed with 48 segments (${beforeEndpoints.segments})`);
    const startMarker = page.locator(".svg-path-handle.is-anchor.is-start").first();
    await startMarker.waitFor({ state: "visible" });
    const markerBox = await startMarker.boundingBox();
    check(Boolean(markerBox), "closed-path start anchor is visible (start badge) and draggable");
    await page.mouse.move(markerBox!.x + markerBox!.width / 2, markerBox!.y + markerBox!.height / 2);
    await page.waitForTimeout(160);
    await page.mouse.down();
    await page.mouse.move(markerBox!.x + markerBox!.width / 2 + 30, markerBox!.y + markerBox!.height / 2 - 10, { steps: 5 });
    await page.waitForTimeout(120);
    await page.mouse.up();
    await page.waitForTimeout(500);
    const closedSpec = await readSpec();
    await propsTab();
    const closedNode = findNode(closedSpec.scenes[0].elements.find((e: any) => e.id === "signal-stage").nodes, "module-outer");
    const afterD = closedNode.geometry.d as string;
    const afterEndpoints = pathEndpoints(afterD);
    editEvidence.closedPath = { nodeId: "module-outer", before: beforeEndpoints, after: afterEndpoints, changed: beforeD !== afterD };
    check(afterD !== beforeD, "start-anchor drag changed module-outer geometry");
    check(afterEndpoints.closed === true, "module-outer stays closed after start drag");
    check(afterEndpoints.segments === beforeEndpoints.segments, `module-outer keeps ${beforeEndpoints.segments} segments (no 49th gap segment)`);
    check(Math.hypot(afterEndpoints.start.x - afterEndpoints.end.x, afterEndpoints.start.y - afterEndpoints.end.y) <= 0.5, "closing endpoint follows the start anchor (no gap)");

    console.log("\n[3] Morph target: module-outer -> module-alt node (f205)");
    await selectStage();
    await ensureGroupOpen("module", "module-rot");
    await ensureGroupOpen("module-rot", "module-outer");
    await selectSvgNode("module-outer");
    const morphSelect = page.locator('[data-testid="svg-morph-target-node"]');
    await morphSelect.waitFor({ state: "visible" });
    await morphSelect.selectOption("module-alt");
    await page.waitForTimeout(450);
    const morphSpec = await readSpec();
    await propsTab();
    const morphNode = findNode(morphSpec.scenes[0].elements.find((e: any) => e.id === "signal-stage").nodes, "module-outer");
    editEvidence.morph = { nodeId: "module-outer", targetNode: morphNode?.morph?.nodeId, inlineD: morphNode?.morph?.d ?? null };
    check(morphNode?.morph?.nodeId === "module-alt", "Morph target node stored as module-alt");
    check(!morphNode?.morph?.d, "inline morph d cleared so the target node is authoritative");

    console.log("\n[4] continuous follow: anchor 0.34 -> 0.30, zoom 1.6 -> 1.7 (f100)");
    await seekFrame(100);
    await propsTab();
    const camKey = page.locator('.tl-key[data-action-id="cam-track"]').first();
    await camKey.scrollIntoViewIfNeeded();
    await camKey.click();
    await page.waitForTimeout(450);
    await page.locator('[data-testid="camera-follow-editor"]').waitFor({ state: "visible" });
    const anchorInput = page.locator('[data-testid="follow-anchor-x"]');
    check((await anchorInput.inputValue()) === "0.34", "follow Inspector shows the original anchor 0.34");
    await anchorInput.fill("0.3");
    await anchorInput.press("Enter");
    await page.waitForTimeout(250);
    const zoomInput = page.locator('[data-testid="follow-zoom"]');
    await zoomInput.fill("1.7");
    await zoomInput.press("Enter");
    await page.waitForTimeout(300);
    const followSpec = await readSpec();
    await propsTab();
    const camTrack = followSpec.scenes[0].actions.find((a: any) => a.id === "cam-track");
    editEvidence.follow = { action: "cam-track", anchorX: camTrack?.payload?.follow?.anchorX, zoom: camTrack?.payload?.follow?.zoom };
    check(Number(camTrack?.payload?.follow?.anchorX) === 0.3, "follow anchorX 0.30 stored");
    check(Number(camTrack?.payload?.follow?.zoom) === 1.7, "follow zoom 1.7 stored");
    const cameraActionCount = followSpec.scenes[0].actions.filter((a: any) => a.kind === "camera").length;
    const followActionCount = followSpec.scenes[0].actions.filter((a: any) => a.kind === "camera" && a.payload?.follow).length;
    editEvidence.cameraActions = { total: cameraActionCount, follow: followActionCount };
    check(followActionCount === 1, `exactly one continuous follow action (${followActionCount})`);
    check(cameraActionCount <= 6, `no dense one-frame camera workaround (${cameraActionCount} camera actions total)`);
    check(followSpec.scenes[0].actions.filter((a: any) => a.kind === "camera").every((a: any) => a.durationFrames >= 20), "every camera action spans >= 20 frames");

    console.log("\n[5] expanded Stagger: rotation + press easing on module-cells (f196)");
    await seekFrame(196);
    await selectStage();
    await ensureGroupOpen("module", "module-rot");
    await ensureGroupOpen("module-rot", "module-cells");
    await selectSvgNode("module-cells");
    await page.locator('[data-testid="svg-stagger"]').waitFor({ state: "visible" });
    const staggerSelects = page.locator('[data-testid="svg-stagger"] select');
    await staggerSelects.nth(0).selectOption("rotation");
    await page.waitForTimeout(160);
    await staggerSelects.nth(1).selectOption("center");
    await page.waitForTimeout(160);
    await staggerSelects.nth(2).selectOption("press");
    await page.waitForTimeout(160);
    await page.locator('[data-testid="svg-apply-stagger"]').click();
    await page.waitForTimeout(500);
    const staggerSpec = await readSpec();
    await propsTab();
    const rotationTracks = staggerSpec.scenes[0].elements
      .find((element: any) => element.id === "signal-stage")
      .tracks.filter((track: any) => String(track.id).includes("module-cells-stagger-rotation-"));
    editEvidence.stagger = {
      tracks: rotationTracks.length,
      starts: rotationTracks.map((track: any) => track.keyframes[0]?.frame),
      properties: [...new Set(rotationTracks.map((track: any) => track.property))],
      easing: rotationTracks[0]?.keyframes?.[0]?.easingBezier,
    };
    check(rotationTracks.length === 6, `Stagger created six editable rotation tracks (${rotationTracks.length})`);
    check(rotationTracks.every((track: any) => track.property === "rotation"), "Stagger tracks animate rotation");
    check(new Set(rotationTracks.map((track: any) => track.keyframes[0]?.frame)).size === 6, "the six cells start on six different frames (center-out order)");

    console.log("\n[6] undo / redo the whole Stagger command");
    await page.getByRole("button", { name: /^撤销$|^Undo$/ }).first().click();
    await page.waitForTimeout(400);
    const undone = await readSpec();
    await propsTab();
    const undoneTracks = undone.scenes[0].elements.find((element: any) => element.id === "signal-stage").tracks.filter((track: any) => String(track.id).includes("module-cells-stagger-rotation-"));
    check(undoneTracks.length === 0, "one undo removes all six Stagger tracks");
    await page.getByRole("button", { name: /^重做$|^Redo$/ }).first().click();
    await page.waitForTimeout(400);
    const redone = await readSpec();
    await propsTab();
    const redoneTracks = redone.scenes[0].elements.find((element: any) => element.id === "signal-stage").tracks.filter((track: any) => String(track.id).includes("module-cells-stagger-rotation-"));
    check(redoneTracks.length === 6, "one redo restores all six Stagger tracks");

    console.log("\n[7] save, reopen and verify all four Studio edits");
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(800);
    await page.reload({ waitUntil: "networkidle" });
    await page.locator(".topbar").waitFor({ state: "visible" });
    await openProject(PROJECT, ID);
    const reopened = await readSpec();
    await propsTab();
    const reopenedStage = reopened.scenes[0].elements.find((element: any) => element.id === "signal-stage");
    check(findNode(reopenedStage.nodes, "module-outer").geometry.d !== beforeD, "reopened project keeps the closed-path start edit");
    check(pathEndpoints(findNode(reopenedStage.nodes, "module-outer").geometry.d).closed === true, "reopened closed path is still closed");
    check(findNode(reopenedStage.nodes, "module-outer").morph?.nodeId === "module-alt", "reopened project keeps the Morph target node");
    const reopenedCam = reopened.scenes[0].actions.find((action: any) => action.id === "cam-track");
    check(Number(reopenedCam?.payload?.follow?.anchorX) === 0.3 && Number(reopenedCam?.payload?.follow?.zoom) === 1.7, "reopened project keeps the follow anchor/zoom");
    const reopenedRotation = reopenedStage.tracks.filter((track: any) => String(track.id).includes("module-cells-stagger-rotation-"));
    check(reopenedRotation.length === 6, "reopened project keeps six Stagger rotation tracks");
    const compiled = compileSpec(VideoSpecSchema.parse(reopened));
    check(compiled.ok, "final project compiles");
    const timeline = compiled.ok ? compiled.timeline : null;
    check(timeline?.durationInFrames === 450 && timeline?.width === 1920 && timeline?.height === 1080, "final timeline is 1920x1080 ·450f");
    check((timeline?.scenes[0] as any)?.cameraFollows?.length === 1, "compiled timeline exposes exactly one camera follow");
    const drift = analyticFollowError(reopened, 0.3);
    editEvidence.analyticFollow = drift;
    check(drift.frames === 75 && drift.maxPx <= 1, `render-camera anchor error max ${drift.maxPx}px over ${drift.frames} frames`);

    console.log("\n[8] modified export in the recorded session: Render Center still f205");
    await page.locator(".topbar").waitFor({ state: "visible" });
    await page.locator('.view-tabs [role="tab"]').filter({ hasText: /^渲染$|^Render$/ }).first().click();
    await page.waitForTimeout(400);
    await page.locator(".render-view").waitFor({ state: "visible" });
    await page.locator(".render-form .segmented button", { hasText: /单帧 PNG|Still PNG/ }).click();
    await page.waitForTimeout(250);
    const frameField = page.locator(".render-form label.field").filter({ hasText: /帧号|Frame/ }).locator("input").first();
    await frameField.fill("205");
    await frameField.blur();
    await page.locator('[data-testid="render-output"]').fill("out/v3-operation-export.png");
    const warnConfirm = page.locator(".render-form .warn-box input[type=checkbox]");
    if ((await warnConfirm.count()) > 0) await warnConfirm.check().catch(() => undefined);
    await page.waitForTimeout(200);
    const jobBefore = await currentJobIds();
    await page.locator('[data-testid="submit-render"]').click();
    const exportJob = await findNewJob(jobBefore, "out/v3-operation-export.png");
    const exportDone = await waitJob(exportJob.id, 180000);
    check(exportDone.status === "done", `modified still export completes (${exportDone.error ?? "ok"})`);
    check(existsSync(resolve(ROOT, "out/v3-operation-export.png")), "modified still export wrote a PNG");
    await page.waitForFunction(
      (id: string) => document.querySelector(`.job-card[data-job-id="${id}"]`)?.getAttribute("data-job-status") === "done",
      exportDone.id,
      { timeout: 20000 },
    ).catch(() => undefined);
    await page.waitForTimeout(900);
    editEvidence.export = { frame: 205, output: "out/v3-operation-export.png", jobStatus: exportDone.status };

    console.log("\n[9] close the recorded session and transcode the operation record");
    const video = page.video();
    await recordedContext.close();
    recordedContext = null;
    const webm = await video?.path();
    check(Boolean(webm && existsSync(webm)), "Playwright wrote the Studio session video");
    const recordMp4 = resolve(ROOT, V3, "studio-operation-record.mp4");
    ffmpegToMp4(webm as string, recordMp4);
    const recordProbe = ffprobe(recordMp4);
    const recordVideo = recordProbe.streams.find((stream: any) => stream.codec_type === "video");
    check(recordVideo?.codec_name === "h264" && Number(recordVideo?.width) === 1440 && Number(recordVideo?.height) === 900, "operation record is H.264 1440x900");
    decode(recordMp4);
    check(Number(recordProbe.format?.duration) > 5, `operation record duration ${Number(recordProbe.format?.duration).toFixed(1)}s`);

    console.log("\n[10] render stills and the full 450f film through the Studio queue");
    workingContext = await browser.newContext({ viewport, acceptDownloads: true });
    const workPage = await workingContext.newPage();
    workPage.setDefaultTimeout(30000);
    const workErrors: string[] = [];
    workPage.on("pageerror", (error) => workErrors.push(error.stack ?? error.message));
    await workPage.goto(BASE, { waitUntil: "networkidle" });
    await workPage.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await workPage.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
    await workPage.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first().click();
    const workCard = workPage.locator(`[data-testid="project-card"][data-project-path="${PROJECT}"]`);
    await workCard.scrollIntoViewIfNeeded();
    await workCard.click();
    await workPage.waitForFunction(
      (expected: { path: string; id: string }) => {
        const project = document.querySelector(".topbar-project");
        const name = project?.querySelector(".project-name")?.textContent?.trim() ?? "";
        return project?.getAttribute("title") === expected.path && name === expected.id;
      },
      { path: PROJECT, id: ID },
      { timeout: 25000 },
    );
    await workPage.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
    await workPage.waitForTimeout(500);
    const workReadSpec = async (): Promise<any> => {
      await workPage.locator('.right-panel [role="tab"]').filter({ hasText: /^JSON$/ }).first().click();
      await workPage.waitForTimeout(300);
      return JSON.parse(await workPage.locator('[data-testid="json-editor"]').inputValue());
    };
    const anchorResults: any[] = [];
    for (const frame of STILLS) {
      const stillSpec = await workReadSpec();
      const job = await submitJob(stillSpec, { mode: "still", outputPath: `out/v3-still-${frame}.png`, frame, scale: 1 });
      const done = await waitJob(job.id, 300000);
      check(done.status === "done", `still f${frame} rendered (${done.error ?? ""})`);
      const file = `out/v3-still-${frame}.png`;
      check(pngSize(file).width === 1920 && pngSize(file).height === 1080, `still f${frame} is 1920x1080`);
      copyFileSync(resolve(ROOT, file), resolve(ROOT, V3, "assets", "keyframes", `f${String(frame).padStart(3, "0")}.png`));
      if (FOLLOW_STILLS.includes(frame)) {
        const dot = measureOrangeDot(file);
        const errorPx = Math.hypot(dot.x - 0.3 * 1920, dot.y - 540);
        anchorResults.push({ frame, dot, expected: { x: 0.3 * 1920, y: 540 }, errorPx: Number(errorPx.toFixed(3)) });
        check(errorPx <= 1, `f${frame}: pulse dot centroid is within 1px of the 0.30 anchor (${errorPx.toFixed(3)}px)`);
      }
    }
    editEvidence.pixelAnchor = anchorResults;
    const filmSpec = await workReadSpec();
    const filmJob = await submitJob(filmSpec, { mode: "video", outputPath: "out/shape-of-a-signal-v3-final.mp4", from: 0, to: 450, crf: 19, concurrency: 2, scale: 1, loudnorm: false });
    const filmDone = await waitJob(filmJob.id, 1_800_000);
    check(filmDone.status === "done", `final MP4 rendered (${filmDone.error ?? ""})`);
    const mp4 = "out/shape-of-a-signal-v3-final.mp4";
    const probe = ffprobe(mp4);
    const stream = probe.streams.find((item: any) => item.codec_type === "video");
    const audio = probe.streams.find((item: any) => item.codec_type === "audio");
    check(stream?.codec_name === "h264", "final MP4 is H.264");
    check(Number(stream?.width) === 1920 && Number(stream?.height) === 1080, "final MP4 is 1920x1080");
    check(Math.abs(Number(stream?.nb_frames) - 450) <= 2, `final MP4 has ${stream?.nb_frames} frames`);
    check(Math.abs(Number(probe.format?.duration) - 15) < 0.15, "final MP4 duration is 15s");
    check(audio === undefined, "final MP4 is intentionally silent (no audio stream)");
    check(stream?.pix_fmt === "yuv420p" && stream?.color_range === "tv" && stream?.color_space === "bt709", `final MP4 is yuv420p limited bt709 (${stream?.pix_fmt}/${stream?.color_range}/${stream?.color_space})`);
    decode(mp4);
    check(true, "final MP4 decodes end-to-end");
    copyFileSync(resolve(ROOT, mp4), resolve(ROOT, V3, "final.mp4"));
    copyFileSync(resolve(ROOT, PROJECT), resolve(ROOT, V3, "project.json"));
    copyFileSync(resolve(ROOT, EXAMPLE), resolve(ROOT, V3, "assets", "source-spec.json"));

    console.log("\n[11] record a complete 1x playback of the 15s film");
    playbackContext = await browser.newContext({
      viewport,
      recordVideo: { dir: resolve(ROOT, "out/studio-record"), size: viewport },
    });
    const playPage = await playbackContext.newPage();
    playPage.setDefaultTimeout(30000);
    const playErrors: string[] = [];
    playPage.on("pageerror", (error) => playErrors.push(error.stack ?? error.message));
    await playPage.goto(BASE, { waitUntil: "networkidle" });
    await playPage.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await playPage.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
    await playPage.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first().click();
    const playCard = playPage.locator(`[data-testid="project-card"][data-project-path="${PROJECT}"]`);
    await playCard.scrollIntoViewIfNeeded();
    await playCard.click();
    await playPage.waitForFunction(
      (expected: { path: string; id: string }) => {
        const project = document.querySelector(".topbar-project");
        const name = project?.querySelector(".project-name")?.textContent?.trim() ?? "";
        return project?.getAttribute("title") === expected.path && name === expected.id;
      },
      { path: PROJECT, id: ID },
      { timeout: 25000 },
    );
    await playPage.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
    await playPage.waitForTimeout(400);
    await playPage.locator(".canvas-toolbar select").first().selectOption("1");
    await playPage.waitForTimeout(200);
    const ruler = await playPage.locator('[data-testid="tl-ruler"]').boundingBox();
    await playPage.mouse.click(ruler!.x + 1, ruler!.y + 14);
    await playPage.waitForTimeout(300);
    await playPage.locator('[data-testid="play-toggle"]').click();
    const playback = await (async () => {
      const started = Date.now();
      let max = 0;
      let last = 0;
      let stalledFor = 0;
      for (;;) {
        const current = Number(await playPage.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
        max = Math.max(max, current);
        if (current === last) stalledFor += 1;
        else stalledFor = 0;
        last = current;
        if (current >= 449) break;
        if (Date.now() - started > 20000) break;
        if (stalledFor > 120) break;
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
      }
      return { maxFrame: max, seconds: (Date.now() - started) / 1000 };
    })();
    await playPage.locator('[data-testid="play-toggle"]').click().catch(() => undefined);
    await playPage.waitForTimeout(600);
    check(playback.maxFrame >= 440, `1x playback reached the final frame region (max f${playback.maxFrame})`);
    const playbackVideo = playPage.video();
    await playbackContext.close();
    playbackContext = null;
    const playbackWebm = await playbackVideo?.path();
    check(Boolean(playbackWebm && existsSync(playbackWebm)), "Playwright wrote the 1x playback video");
    const playbackMp4 = resolve(ROOT, V3, "playback-1x.mp4");
    ffmpegToMp4(playbackWebm as string, playbackMp4);
    const playbackProbe = ffprobe(playbackMp4);
    const playbackStream = playbackProbe.streams.find((item: any) => item.codec_type === "video");
    check(playbackStream?.codec_name === "h264" && Number(playbackStream?.width) === 1440 && Number(playbackStream?.height) === 900, "playback-1x is H.264 1440x900");
    decode(playbackMp4);
    check(Number(playbackProbe.format?.duration) >= 14, `playback-1x duration ${Number(playbackProbe.format?.duration).toFixed(1)}s covers the 15s film`);
    editEvidence.playback = { ...playback, videoDuration: Number(playbackProbe.format?.duration) };

    const report = {
      id: ID,
      ranAt: new Date().toISOString(),
      browser: browser.version(),
      example: EXAMPLE,
      project: PROJECT,
      edits: editEvidence,
      timeline: { width: timeline!.width, height: timeline!.height, frames: timeline!.durationInFrames, seconds: timeline!.stats.durationSec },
      cameraActions: editEvidence.cameraActions,
      stills: STILLS,
      followStills: FOLLOW_STILLS,
      mp4: {
        path: "final.mp4",
        codec: stream?.codec_name,
        width: Number(stream?.width),
        height: Number(stream?.height),
        frames: Number(stream?.nb_frames),
        duration: Number(probe.format?.duration),
        pixFmt: stream?.pix_fmt,
        colorSpace: stream?.color_space,
        audio: audio?.codec_name ?? null,
        sha256: sha256(mp4),
      },
      record: { path: "studio-operation-record.mp4", sha256: sha256(recordMp4), duration: Number(recordProbe.format?.duration) },
      playback: { path: "playback-1x.mp4", sha256: sha256(playbackMp4), duration: Number(playbackProbe.format?.duration), maxFrame: playback.maxFrame },
      checks,
      pageErrors,
      workErrors,
      playErrors,
    };
    writeFileSync(resolve(ROOT, V3, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    check(pageErrors.length === 0, "no page errors in the recorded editing session");
    check(workErrors.length === 0, "no page errors in the render session");
    check(playErrors.length === 0, "no page errors in the playback session");
    console.log(`\n[shape-of-a-signal-v3] PASSED ${checks.length} checks · ${timeline!.durationInFrames}f · ${V3}/final.mp4`);
  } finally {
    await playbackContext?.close().catch(() => undefined);
    await workingContext?.close().catch(() => undefined);
    await recordedContext?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(`[shape-of-a-signal-v3] FAILED after ${checks.length} passed checks`);
  console.error(error);
  process.exit(1);
});
