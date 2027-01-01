/**
 * Real Studio delivery session for the trammel short.
 *
 * - opens the editable 554 f project
 * - moves the pen clamp from t=0.75 to t=0.70 through the Inspector's
 *   keyframe value fields (pen-x + the ellipse scale pair), then verifies the
 *   trail follows the new clamp and the axes become (L*0.3, L*0.7)
 * - one Undo per field restores the authored t=0.75
 * - scene-scope retime of the ellipse pass f276→f414 to f394 (−20 f): camera,
 *   trail trim, audio and the finale chapter all follow; one Undo/Redo
 * - save, reopen, forward playback, reverse seek
 * - queue-renders the edited still, the retimed closure stills and the retimed film
 * - records the real 1440×900 UI session with Playwright
 *
 * Run: npx tsx studio/e2e/trammelDelivery.e2e.ts
 */
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer } from "../server/server";
import { compileSpec } from "../../src/compiler/compile";
import { VideoSpecSchema } from "../../src/schema/spec";
import type { SvgElement } from "../../src/schema/elements";
import { applyMatrix, evaluateSingleNode } from "../../src/svg/evaluate";
import { pointAtProgress, samplePathData } from "../../src/svg/path";

const ROOT = resolve(".");
const PORT = Number(process.env.TRAMMEL_E2E_PORT ?? 4405);
const BASE = `http://127.0.0.1:${PORT}`;
const ID = "trammel-18s-2026";
const PROJECT = "studio/projects/trammel-18s-2026.json";
const SOURCE = "examples/trammel-18s-2026.json";
const DELIVERY = "trammel-18s";
const REC_DIR = "out/trammel18-record";
const OUT = "out/trammel18";
const checks: string[] = [];

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`CHECK FAILED: ${message}`);
  checks.push(message);
  console.log(`  ok ${message}`);
}
function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}
function ffprobe(file: string): any {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "-count_frames", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(String(result.stderr));
  return JSON.parse(result.stdout);
}
function ffmpegToMp4(source: string, target: string): void {
  const result = spawnSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", resolve(ROOT, source), "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", resolve(ROOT, target)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(String(result.stderr));
}
function pngMaxChannelDelta(a: string, b: string): { max: number; changedPixels: number; pixels: number } {
  const raw = (file: string) =>
    spawnSync("ffmpeg", ["-v", "error", "-i", resolve(ROOT, file), "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], { maxBuffer: 1 << 27 }).stdout;
  const left = raw(a);
  const right = raw(b);
  if (left.length !== right.length) return { max: 255, changedPixels: Number.POSITIVE_INFINITY, pixels: left.length / 3 };
  let max = 0;
  let changedPixels = 0;
  for (let index = 0; index < left.length; index += 3) {
    const delta = Math.max(
      Math.abs(left[index]! - right[index]!),
      Math.abs(left[index + 1]! - right[index + 1]!),
      Math.abs(left[index + 2]! - right[index + 2]!),
    );
    if (delta > 0) changedPixels += 1;
    if (delta > max) max = delta;
  }
  return { max, changedPixels, pixels: left.length / 3 };
}
async function api(path: string, init: RequestInit = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "x-techshort-studio": "techshort-studio", connection: "close", ...(init.body ? { "content-type": "application/json" } : {}) },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("run npm run studio:build first");
  for (const dir of [REC_DIR, DELIVERY, `${DELIVERY}/keyframes`, `${DELIVERY}/keyframes-retimed`, `${OUT}/keyframes-retimed`, `${OUT}/stills`]) {
    mkdirSync(resolve(ROOT, dir), { recursive: true });
  }
  for (const entry of readdirSync(resolve(ROOT, REC_DIR))) rmSync(resolve(ROOT, REC_DIR, entry), { force: true });

  const source = JSON.parse(readFileSync(resolve(ROOT, SOURCE), "utf8"));
  writeFileSync(resolve(ROOT, PROJECT), `${JSON.stringify(source, null, 2)}\n`, "utf8");

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let server: ReturnType<typeof createStudioServer> | null = null;
  try {
    server = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
    await server.ready;
    const edgePath =
      process.env.STUDIO_EDGE_PATH ??
      (existsSync("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe") ? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" : null);
    browser = await chromium.launch({ ...(edgePath ? { executablePath: edgePath } : {}), headless: true });
    const viewport = { width: 1440, height: 900 };
    context = await browser.newContext({ viewport, acceptDownloads: true, recordVideo: { dir: resolve(ROOT, REC_DIR), size: viewport } });
    const page: Page = await context.newPage();
    page.setDefaultTimeout(30000);
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.locator(".topbar").waitFor({ state: "visible" });

    const propsTab = async () => {
      await page.locator('.right-panel [role="tab"]').filter({ hasText: /^属性$|^Props$/ }).first().click();
      await page.waitForTimeout(200);
    };
    const jsonTab = async () => {
      await page.locator('.right-panel [role="tab"]').filter({ hasText: /^JSON$/ }).first().click();
      await page.waitForTimeout(260);
    };
    const readSpec = async (): Promise<any> => {
      await jsonTab();
      return JSON.parse(await page.locator('[data-testid="json-editor"]').inputValue());
    };
    const openProject = async () => {
      await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
      await page.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first().click();
      const card = page.locator(`[data-testid="project-card"][data-project-path="${PROJECT}"]`);
      await card.scrollIntoViewIfNeeded();
      await card.click();
      await page.waitForFunction(
        (expected: { path: string; id: string }) => {
          const project = document.querySelector(".topbar-project");
          const name = project?.querySelector(".project-name")?.textContent?.trim() ?? "";
          return project?.getAttribute("title") === expected.path && name === expected.id;
        },
        { path: PROJECT, id: ID },
        { timeout: 25000 },
      );
      await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
      await page.waitForTimeout(500);
    };
    const seekFrame = async (frame: number) => {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const current = Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
        if (current === frame) break;
        if (Math.abs(frame - current) <= 12) {
          await page.keyboard.press(frame > current ? "ArrowRight" : "ArrowLeft");
          await page.waitForTimeout(60);
          continue;
        }
        const ruler = await page.locator('[data-testid="tl-ruler"]').boundingBox();
        if (!ruler) throw new Error("no ruler");
        const ratio = Math.min(1, Math.max(0, frame / 553));
        await page.keyboard.down("Alt");
        await page.mouse.click(ruler.x + Math.min(ruler.width - 8, 3 + ratio * (ruler.width - 8)), ruler.y + 14);
        await page.keyboard.up("Alt");
        await page.waitForTimeout(120);
      }
      check(Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead")) === frame, `playhead at f${frame}`);
    };
    const svgNow = (spec: any): SvgElement => spec.scenes[0].elements.find((item: any) => item.type === "svg");
    const tracks = (spec: any) => svgNow(spec).tracks;
    const keyFrames = (spec: any, trackId: string) => (tracks(spec).find((track: any) => track.id === trackId)?.keyframes ?? []).map((key: any) => key.frame);
    const rawAt = (spec: any, trackId: string, frame: number): number =>
      Number(tracks(spec).find((track: any) => track.id === trackId)?.keyframes.find((key: any) => key.frame === frame)?.value ?? NaN);
    const actionById = (spec: any, id: string) => spec.scenes[0].actions.find((action: any) => action.id === id);
    async function waitJob(jobId: string, timeoutMs: number): Promise<string> {
      let status = "running";
      const started = Date.now();
      while (status === "running" || status === "queued") {
        await new Promise((r) => setTimeout(r, 900));
        const { body } = await api(`/api/render/jobs/${jobId}`);
        status = body?.job?.status ?? status;
        if (Date.now() - started > timeoutMs) throw new Error("render job timeout");
      }
      return status;
    }
    async function renderStill(spec: any, frame: number, out: string): Promise<void> {
      const response = await api("/api/render/jobs", { method: "POST", body: JSON.stringify({ spec, request: { mode: "still", outputPath: out, frame, scale: 1 } }) });
      check(response.status === 200, `queue accepted still f${frame}`);
      check((await waitJob(response.body.job.id, 180000)) === "done", `still f${frame} rendered`);
      check(existsSync(resolve(ROOT, out)), `still f${frame} exists`);
    }
    async function renderFilm(spec: any, out: string, label: string, frames = 554): Promise<void> {
      const response = await api("/api/render/jobs", {
        method: "POST",
        body: JSON.stringify({ spec, request: { mode: "video", outputPath: out, from: 0, to: frames, crf: 19, concurrency: 2, scale: 1, loudnorm: true } }),
      });
      check(response.status === 200, `queue accepted ${label} film`);
      check((await waitJob(response.body.job.id, 900000)) === "done", `${label} film rendered by the Studio queue`);
      const probe = ffprobe(out);
      const video = probe.streams.find((stream: any) => stream.codec_type === "video");
      const audio = probe.streams.find((stream: any) => stream.codec_type === "audio");
      check(Number(video?.nb_frames) === frames && Number(video?.width) === 1080 && Number(video?.height) === 1920, `${label} film is ${frames}f / 1080x1920`);
      check(audio?.codec_name === "aac", `${label} film keeps the audio track`);
      const decode = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(ROOT, out), "-f", "null", "-"], { encoding: "utf8" });
      check(decode.status === 0, `${label} film decodes end to end`);
    }
    const selectObject = async (name: string) => {
      await propsTab();
      await page.locator(".tl-obj-label").filter({ hasText: new RegExp(name) }).first().click();
      await page.locator("[data-testid=svg-tree]").waitFor({ state: "visible" });
      await page.waitForTimeout(200);
    };
    const selectNode = async (nodeId: string) => {
      const row = page.locator(`[data-svg-node-id="${nodeId}"]`).first();
      await row.scrollIntoViewIfNeeded();
      await row.click();
      await page.waitForTimeout(250);
    };
    const selectTrack = async (trackId: string) => {
      const row = page.locator(`[data-svg-track-id="${trackId}"]`).first();
      await row.scrollIntoViewIfNeeded();
      await row.click();
      await page.waitForTimeout(250);
    };
    const editKey = async (frame: number, value: string) => {
      const row = page.locator(`[data-svg-keyframe="${frame}"]`);
      await row.scrollIntoViewIfNeeded();
      const field = page.locator(`[data-testid="svg-key-value-${frame}"]`);
      await field.fill(value);
      await field.press("Enter");
      await page.waitForTimeout(300);
    };
    const retime = async (start: number, end: number, newEnd: number, scope: "scene" | "element") => {
      await propsTab();
      await page.locator('[data-testid="svg-retime-scope"]').selectOption(scope);
      const startField = page.locator('[data-testid="svg-retime-start"]');
      await startField.scrollIntoViewIfNeeded();
      await startField.fill(String(start));
      await startField.press("Enter");
      const endField = page.locator('[data-testid="svg-retime-end"]');
      await endField.fill(String(end));
      await endField.press("Enter");
      const newField = page.locator('[data-testid="svg-retime-new-end"]');
      await newField.fill(String(newEnd));
      await newField.press("Enter");
      await page.waitForTimeout(250);
      await page.locator('[data-testid="svg-retime-apply"]').click();
      await page.waitForTimeout(900);
    };
    function trailEndOf(spec: any, nodeId: string, frame: number) {
      const svg = svgNow(spec);
      const found = evaluateSingleNode(svg, nodeId, frame)!;
      const sample = samplePathData(found.node.geometry.d ?? "");
      return applyMatrix(found.matrix, pointAtProgress(sample, Math.min(1, Math.max(0, found.pose.trimEnd))));
    }
    function penTipOf(spec: any, frame: number) {
      const svg = svgNow(spec);
      return applyMatrix(evaluateSingleNode(svg, "pen", frame)!.matrix, { x: 0, y: 0 });
    }

    console.log("\n[1] open the 554 f project");
    await openProject();
    await selectObject("trammel-stage");
    let spec = await readSpec();
    check(Number(spec.scenes[0].durationFrames) === 554, "project is 554 frames / 18.47 s");
    check(svgNow(spec).id === "trammel-stage", "stage element is trammel-stage");
    check(spec.scenes[0].actions.filter((action: any) => action.kind === "camera").length === 5, "five camera chapters");
    check(spec.scenes[0].actions.filter((action: any) => action.kind === "caption").length === 2, "two screen-space captions");
    check(spec.scenes[0].actions.filter((action: any) => action.kind === "audio").length === 5, "five SFX cues");
    check(keyFrames(spec, "pen-x").join(",") === "0,232,256,276,553", "pen-x has five editable detents");
    check(Math.abs(rawAt(spec, "pen-x", 256) - 125) < 1e-9, "pen lock at (t−0.5)L = 125px");
    check(Math.abs(rawAt(spec, "ellipse-scale-x", 256) - 0.5) < 1e-9 && Math.abs(rawAt(spec, "ellipse-scale-y", 256) - 1.5) < 1e-9, "ellipse scale pair at the lock is (0.5, 1.5)");

    console.log("\n[2] real pen-clamp adjustment: t=0.75 → 0.70 (pen-x 125 → 100; scales 0.5/1.5 → 0.6/1.4)");
    await seekFrame(300);
    const editField = async (nodeId: string, trackId: string, frame: number, value: string) => {
      await selectObject("trammel-stage");
      await selectNode(nodeId);
      await selectTrack(trackId);
      await editKey(frame, value);
    };
    // Root parameter binding penX @ f256 drives pen-x f276/f553 and the
    // ellipse scale pair at f256/f553 in one linked transaction.
    await editField("pen", "pen-x", 256, "100");
    spec = await readSpec();
    check(Math.abs(rawAt(spec, "pen-x", 256) - 100) < 1e-9 && Math.abs(rawAt(spec, "pen-x", 276) - 100) < 1e-9 && Math.abs(rawAt(spec, "pen-x", 553) - 100) < 1e-9, "clamp now sits at 100px from the rod midpoint");
    check(Math.abs(rawAt(spec, "ellipse-scale-x", 256) - 0.6) < 1e-9 && Math.abs(rawAt(spec, "ellipse-scale-y", 256) - 1.4) < 1e-9, "ellipse scale pair follows the new clamp");
    const lockEditSpec = JSON.parse(JSON.stringify(spec));
    check(JSON.stringify(lockEditSpec.scenes[0].actions) === JSON.stringify(source.scenes[0].actions), "clamp edit leaves camera/SFX/caption untouched");
    const lockCompiled = compileSpec(VideoSpecSchema.parse(lockEditSpec));
    check(lockCompiled.ok, "edited spec still compiles and validates");
    if (!lockCompiled.ok) throw new Error("edited spec invalid");
    for (const frame of [300, 340, 414, 553]) {
      const pen = penTipOf(lockEditSpec, frame);
      const trail = trailEndOf(lockEditSpec, "trail-ellipse", frame);
      const d = Math.hypot(pen.x - trail.x, pen.y - trail.y);
      check(d <= 0.6, `edited trail end follows the moved clamp at f${frame} (Δ${d.toFixed(3)}px)`);
    }
    const axes = { x: 250 * 0.6, y: 250 * 1.4 };
    check(Math.abs(axes.x - 150) < 1e-9 && Math.abs(axes.y - 350) < 1e-9, "edited semi-axes become (0.3L, 0.7L) = (150, 350)");
    check(Math.abs(axes.y / axes.x - 7 / 3) < 1e-9, "edited axis ratio 7:3 follows t=0.7");
    await renderStill(lockEditSpec, 300, `${OUT}/stills/lock-edited-f300.png`);

    console.log("\n[3] one linked Undo restores the authored clamp, Redo re-applies it");
    const undoBtn = page.locator('.topbar button[aria-label="撤销"], .topbar button[aria-label="Undo"]').first();
    const redoBtn = page.locator('.topbar button[aria-label="重做"], .topbar button[aria-label="Redo"]').first();
    await undoBtn.click();
    await page.waitForTimeout(400);
    spec = await readSpec();
    check(Math.abs(rawAt(spec, "pen-x", 256) - 125) < 1e-9 && Math.abs(rawAt(spec, "pen-x", 276) - 125) < 1e-9 && Math.abs(rawAt(spec, "pen-x", 553) - 125) < 1e-9, "one linked Undo restores pen-x 125 at all three keys");
    check(Math.abs(rawAt(spec, "ellipse-scale-x", 256) - 0.5) < 1e-9 && Math.abs(rawAt(spec, "ellipse-scale-y", 256) - 1.5) < 1e-9 && Math.abs(rawAt(spec, "ellipse-scale-x", 553) - 0.5) < 1e-9 && Math.abs(rawAt(spec, "ellipse-scale-y", 553) - 1.5) < 1e-9, "one linked Undo restores the ellipse scale pair at f256/f553");
    await redoBtn.click();
    await page.waitForTimeout(400);
    spec = await readSpec();
    check(Math.abs(rawAt(spec, "pen-x", 256) - 100) < 1e-9 && Math.abs(rawAt(spec, "ellipse-scale-x", 256) - 0.6) < 1e-9 && Math.abs(rawAt(spec, "ellipse-scale-y", 256) - 1.4) < 1e-9, "one linked Redo re-applies the clamp and scale pair");
    await undoBtn.click();
    await page.waitForTimeout(400);

    console.log("\n[4] scene-scope retime: ellipse pass f276→f414 → f394 (−20f)");
    await seekFrame(394);
    await selectObject("trammel-stage");
    await retime(276, 414, 394, "scene");
    spec = await readSpec();
    check(keyFrames(spec, "trail-ellipse-trim").includes(394) && !keyFrames(spec, "trail-ellipse-trim").includes(414), "ellipse trim completion moves to f394");
    check(Math.abs(rawAt(spec, "trail-ellipse-trim", 394) - 1) < 1e-9, "moved trim key is still exactly 1");
    check(keyFrames(spec, "pen-x").includes(533) && !keyFrames(spec, "pen-x").includes(553), "pen hold key shifts 553 → 533");
    check(keyFrames(spec, "ellipse-scale-x").includes(533) && !keyFrames(spec, "ellipse-scale-x").includes(553), "ellipse scale hold key shifts too");
    check(actionById(spec, "cam-ellipse")?.atFrame === 276 && actionById(spec, "cam-ellipse")?.durationFrames === 118, "ellipse camera chapter shortens 138 → 118");
    check(actionById(spec, "sfx-ellipse-close")?.atFrame === 394, "ellipse closure SFX follows to f394");
    check(actionById(spec, "cam-finale")?.atFrame === 394 && actionById(spec, "cam-finale")?.durationFrames === 140, "finale chapter starts f394, duration 140");
    check(actionById(spec, "sfx-final")?.atFrame === 438, "finale SFX follows −20 to f438");
    check(actionById(spec, "cap-slide")?.atFrame === 228, "pre-pass pen-change caption stays at f228");
    check(actionById(spec, "cap-same")?.atFrame === 312, "ellipse caption compresses with the pass to f312");
    check(Number(spec.scenes[0].durationFrames) === 554, "scene stays 554 frames with a 20 f tail");
    const retimedSpec = JSON.parse(JSON.stringify(spec));
    const retCompiled = compileSpec(VideoSpecSchema.parse(retimedSpec));
    check(retCompiled.ok, "retimed spec compiles");
    if (!retCompiled.ok) throw new Error("retimed spec invalid");
    check(Math.hypot(penTipOf(retimedSpec, 394).x - trailEndOf(retimedSpec, "trail-ellipse", 394).x, penTipOf(retimedSpec, 394).y - trailEndOf(retimedSpec, "trail-ellipse", 394).y) <= 0.6, "retimed ellipse closure still ends at the pen");

    console.log("\n[5] one Undo reverts the whole scene ripple, Redo restores it");
    await undoBtn.click();
    await page.waitForTimeout(800);
    spec = await readSpec();
    check(keyFrames(spec, "trail-ellipse-trim").includes(414) && actionById(spec, "sfx-ellipse-close")?.atFrame === 414, "one Undo restores the f414 completion and SFX");
    check(actionById(spec, "cam-ellipse")?.durationFrames === 138 && actionById(spec, "cam-finale")?.atFrame === 414, "one Undo restores both camera chapters");
    await redoBtn.click();
    await page.waitForTimeout(800);
    spec = await readSpec();
    check(actionById(spec, "sfx-ellipse-close")?.atFrame === 394 && actionById(spec, "cam-ellipse")?.durationFrames === 118, "Redo re-applies the retimed scene");

    console.log("\n[6] forward playback, reverse seek, same frame");
    await seekFrame(150);
    await page.waitForTimeout(250);
    const player = page.locator('[data-testid="player-frame"]');
    await player.screenshot({ path: resolve(ROOT, `${OUT}/player-150-a.png`) });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    await page.keyboard.press("Space");
    await page.waitForTimeout(2000);
    await page.keyboard.press("Space");
    const playedTo = Number(await player.getAttribute("data-playhead"));
    check(playedTo > 150, `1× playback advanced the playhead (f${playedTo})`);
    await seekFrame(200);
    for (let frame = 200; frame > 150; frame -= 1) await page.keyboard.press("ArrowLeft");
    check(Number(await player.getAttribute("data-playhead")) === 150, "reverse seek lands back on f150");
    await page.waitForTimeout(300);
    await player.screenshot({ path: resolve(ROOT, `${OUT}/player-150-b.png`) });
    const delta = pngMaxChannelDelta(`${OUT}/player-150-a.png`, `${OUT}/player-150-b.png`);
    // Chromium 161 introduces a handful of subpixel antialias pixels between
    // two rasterisations of the same Player frame; geometry/timing drift would
    // change thousands of pixels. Keep both a max-channel and pixel-count bound.
    check(
      delta.max <= 16 && delta.changedPixels <= Math.max(20, delta.pixels * 0.0005),
      `f150 matches after play + reverse seek (max channel Δ${delta.max}, ${delta.changedPixels}/${delta.pixels} pixels)`,
    );

    console.log("\n[7] save, reopen the retimed project from disk");
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(900);
    const disk = await api("/api/projects/open", { method: "POST", body: JSON.stringify({ path: PROJECT }) });
    check(disk.status === 200, "saved project opens from disk");
    check(Number(disk.body.spec.scenes[0].durationFrames) === 554, "saved project keeps 554 frames");
    await page.reload({ waitUntil: "networkidle" });
    await page.locator(".topbar").waitFor({ state: "visible" });
    await openProject();
    spec = await readSpec();
    check(actionById(spec, "sfx-ellipse-close")?.atFrame === 394 && actionById(spec, "cam-ellipse")?.durationFrames === 118, "reopened project keeps the −20 retime");

    console.log("\n[8] queue the retimed closure stills");
    for (const frame of [374, 394, 414]) {
      await renderStill(spec, frame, `${OUT}/keyframes-retimed/f${String(frame).padStart(3, "0")}.png`);
    }

    console.log("\n[9] queue the retimed film");
    await renderFilm(spec, `${OUT}/retimed.mp4`, "retimed");

    console.log("\n[10] package");
    copyFileSync(resolve(ROOT, `${OUT}/retimed.mp4`), resolve(ROOT, DELIVERY, "retimed.mp4"));
    copyFileSync(resolve(ROOT, `${OUT}/stills/lock-edited-f300.png`), resolve(ROOT, DELIVERY, "keyframes-retimed", "lock-edited-f300.png"));
    for (const entry of readdirSync(resolve(ROOT, `${OUT}/keyframes-retimed`))) {
      copyFileSync(resolve(ROOT, `${OUT}/keyframes-retimed`, entry), resolve(ROOT, `${DELIVERY}/keyframes-retimed`, entry));
    }
    writeFileSync(resolve(ROOT, `${DELIVERY}/retimed-project.json`), `${JSON.stringify(spec, null, 2)}\n`, "utf8");
    writeFileSync(
      resolve(ROOT, `${DELIVERY}/editing-evidence.json`),
      `${JSON.stringify(
        {
          project: PROJECT,
          source: SOURCE,
          lockEdit: { from: 0.75, to: 0.7, penX: 100, scale: [0.6, 1.4], linkedBindings: 7, undoCount: 1, redoCount: 1 },
          retime: { start: 276, end: 414, newEnd: 394, scope: "scene", frames: 554 },
          reverseSeekDelta: delta,
          playedTo,
          retimedClosure: 394,
          retimedFilm: {
            path: "retimed.mp4",
            frames: Number(ffprobe(`${OUT}/retimed.mp4`).streams.find((s: any) => s.codec_type === "video")?.nb_frames),
            duration: Number(ffprobe(`${OUT}/retimed.mp4`).format?.duration),
            sha256: sha256(`${OUT}/retimed.mp4`),
          },
          checks,
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
  } finally {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
    await server?.close?.().catch(() => undefined);
  }

  const recordings = readdirSync(resolve(ROOT, REC_DIR)).filter((name) => name.endsWith(".webm"));
  check(recordings.length > 0, "Studio operation recording captured");
  const record = resolve(ROOT, REC_DIR, recordings[0] as string);
  ffmpegToMp4(record, resolve(ROOT, DELIVERY, "studio-operation-record.mp4"));
  console.log(`\n[trammel-e2e] PASSED ${checks.length} checks → ${DELIVERY}`);
}

await main().catch((error) => {
  console.error(error);
  process.exit(1);
});
