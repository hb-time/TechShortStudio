/**
 * SVG Motion browser E2E: import a complex SVG through Studio, edit a child
 * node, add property keyframes, save/reopen, then render the same frame through
 * the Studio queue and the CLI and compare decoded pixels. Also checks Player
 * determinism across reverse scrubbing and a short MP4 export.
 */
import { chromium, type Browser, type BrowserType, type Page } from "playwright-core";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer, type StudioServerHandle } from "../server/server";

const ROOT = resolve(".");
const PORT = Number(process.env.STUDIO_SVG_E2E_PORT ?? 4332);
const BASE = `http://127.0.0.1:${PORT}`;
const DOCS = resolve(ROOT, "docs/studio/svg-motion");
const EXAMPLE_PATH = "examples/svg-demo-a-icon.json";
const EXAMPLE_ID = "svg-demo-a-icon";
const PROJECT_PATH = "studio/projects/svg-motion-e2e.json";
const PROJECT_ID = "svg-demo-a-icon";
const FIXTURE = resolve(ROOT, "studio/e2e/fixtures/complex-icon.svg");
const REPLACEMENT_FIXTURE = resolve(ROOT, "studio/e2e/fixtures/replacement-icon.svg");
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

function pixelDiff(
  fileA: string,
  fileB: string,
  width = 1080,
  height = 1920,
): { mean: number; ratio: number; max: number; width: number; height: number; box: string } {
  const decode = (file: string): Buffer => {
    const result = spawnSync(
      "ffmpeg",
      ["-v", "error", "-i", resolve(ROOT, file), "-vf", `scale=${width}:${height}:flags=lanczos`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
      { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 },
    );
    if (result.status !== 0) throw new Error(result.stderr.toString());
    return result.stdout as Buffer;
  };
  const a = decode(fileA);
  const b = decode(fileB);
  if (a.length !== b.length) throw new Error(`pixel buffers differ: ${a.length} vs ${b.length}`);
  let changed = 0;
  let sum = 0;
  let max = 0;
  let minX = 1e9;
  let minY = 1e9;
  let maxX = -1;
  let maxY = -1;
  for (let i = 0; i < a.length; i += 3) {
    const delta = Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!);
    sum += delta;
    if (delta > 6) {
      changed += 1;
      const pixel = i / 3;
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    if (delta > max) max = delta;
  }
  const pixels = a.length / 3;
  const box = changed > 0 ? `changed area x${minX}-${maxX} y${minY}-${maxY}` : "no changed pixels";
  return { mean: sum / pixels, ratio: changed / pixels, max, width, height, box };
}

function ffprobe(file: string): any {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("请先运行 npm run studio:build");
  mkdirSync(DOCS, { recursive: true });
  for (const file of [PROJECT_PATH, "studio/recovery/svg-motion-e2e.json", "public/assets/uploads/complex-icon.svg", "public/assets/uploads/replacement-icon.svg"]) rmSync(resolve(ROOT, file), { force: true });
  rmSync(resolve(ROOT, "studio/snapshots", PROJECT_ID), { recursive: true, force: true });
  for (const file of ["out/svg-motion-queue.png", "out/svg-motion-queue-2.png", "out/svg-motion-cli.png", "out/svg-motion-short.mp4"]) {
    rmSync(resolve(ROOT, file), { force: true });
  }
  let handle: StudioServerHandle | null = null;
  let browser: Browser | null = null;
  try {
    handle = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
    await handle.ready;
    const choice = process.env.STUDIO_E2E_BROWSER === "chromium" ? "chromium" : "edge";
    const launcher: BrowserType = chromium;
    const executablePath =
      choice === "chromium"
        ? process.env.STUDIO_CHROMIUM_PATH ?? process.env.STUDIO_BROWSER_EXECUTABLE ?? null
        : process.env.STUDIO_EDGE_PATH ?? (existsSync("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe") ? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" : null);
    browser = await launcher.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
    console.log(`[svg-e2e] browser=${choice} ${browser.version()}`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page: Page = await context.newPage();
    page.setDefaultTimeout(25000);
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
        { timeout: 20000 },
      );
      await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
      await page.waitForTimeout(400);
    };
    const seekFrame = async (frame: number) => {
      const ppf = Number(await page.locator(".timeline-toolbar input[type=range]").inputValue());
      const ruler = await page.locator('[data-testid="tl-ruler"]').boundingBox();
      await page.mouse.click(ruler!.x + frame * ppf, ruler!.y + 14);
      await page.waitForTimeout(350);
    };

    console.log("\n[1] open the icon demo and select an editable SVG child");
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await openProject(EXAMPLE_PATH, EXAMPLE_ID);
    const svgRow = page.locator(".tl-obj-label").filter({ hasText: "icon-stage" }).first();
    await svgRow.scrollIntoViewIfNeeded();
    await svgRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    check((await page.locator('[data-svg-node-id="mark"]').count()) === 1, "Inspector exposes the imported path node mark");
    await page.locator('[data-svg-node-id="mark"]').click();
    check((await page.locator('[data-testid="svg-add-keyframe"]').count()) === 1, "selected node exposes keyframe insertion");

    console.log("\n[2] import a complex local SVG through the asset input");
    await page.locator('.left-panel [role="tab"]').filter({ hasText: /素材|Assets/ }).first().click();
    const fileInput = page.locator(".left-panel input[type=file]");
    await fileInput.setInputFiles(FIXTURE);
    await page.waitForFunction(() => {
      const toast = document.querySelector(".toast")?.textContent ?? "";
      return /SVG 已解析|SVG parsed/i.test(toast);
    }, undefined, { timeout: 25000 }).catch(() => undefined);
    await page.waitForTimeout(500);
    let spec = await readSpec();
    const imported = spec.scenes[0].elements.find((element: any) => element.type === "svg" && element.id !== "icon-stage");
    check(Boolean(imported), "complex SVG was inserted as a native svg element");
    const flattenNodes = (nodes: any[]): any[] => nodes.flatMap((node) => [node, ...flattenNodes(node.children ?? [])]);
    const importedNodes = flattenNodes(imported.nodes);
    check(importedNodes.length >= 8, `complex SVG kept ${importedNodes.length} editable nodes`);
    check(importedNodes.some((node: any) => node.style?.clipPathId), "clipPath was preserved on an imported node");
    check(importedNodes.some((node: any) => String(node.style?.fill ?? "").includes("url(#")), "gradient paint was preserved");

    console.log("\n[3] edit a node and add property keyframes through the Inspector");
    await propsTab();
    await page.locator('[data-testid="svg-replace-input"]').setInputFiles(REPLACEMENT_FIXTURE);
    await page.waitForFunction(() => {
      const toast = document.querySelector(".toast")?.textContent ?? "";
      return /已替换|Replaced/.test(toast);
    }, undefined, { timeout: 25000 }).catch(() => undefined);
    await page.waitForTimeout(400);
    spec = await readSpec();
    const replaced = spec.scenes[0].elements.find((element: any) => element.id === imported.id);
    check(replaced?.assetId !== imported.assetId, "SVG asset replacement binds a new source asset");
    check(flattenNodes(replaced.nodes).some((node: any) => node.id === "e2eWave"), "SVG replacement re-imports the editable node tree");
    await propsTab();
    const importedRow = page.locator(".tl-obj-label").filter({ hasText: imported.id }).first();
    await importedRow.scrollIntoViewIfNeeded();
    await importedRow.click();
    const tlTreeToggle = page.locator('[data-testid="tl-svg-tree-toggle"]');
    await tlTreeToggle.scrollIntoViewIfNeeded();
    await tlTreeToggle.click();
    await page.waitForTimeout(200);
    check((await page.locator('[data-testid="tl-svg-tree-node-e2eRoot"]').count()) === 1, "Timeline shows top-level SVG node rows");
    await page.locator('[data-testid="tl-svg-tree-toggle-e2eRoot"]').click();
    await page.waitForTimeout(200);
    check((await page.locator('[data-testid="tl-svg-tree-node-e2eCurve"]').count()) === 1, "Timeline expands the SVG node hierarchy");
    await page.locator('[data-testid="tl-svg-tree-node-e2eCurve"]').click();
    await page.waitForTimeout(150);
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    const rootNode = imported.nodes[0];
    await page.locator(`[data-svg-node-id="${rootNode.id}"]`).click();
    const sourcePathD = importedNodes.find((node: any) => node.id === "e2eCurve")?.geometry?.d ?? "";
    const pathNodeRow = page.locator('[data-svg-node-id="e2eCurve"]');
    await pathNodeRow.click();
    check((await page.locator("[data-path-ref]").count()) >= 4, "Canvas renders draggable anchors and Bezier control handles");
    check((await page.locator('[data-testid="svg-path-tangent"]').count()) >= 2, "Canvas draws control-handle tangent guides");
    const pathHandle = page.locator("[data-path-ref]").nth(2);
    const pathHandleBox = await pathHandle.boundingBox();
    check(Boolean(pathHandleBox), "path control handle is visible");
    await page.mouse.move(pathHandleBox!.x + 2, pathHandleBox!.y + 2);
    await page.mouse.down();
    await page.mouse.move(pathHandleBox!.x + 28, pathHandleBox!.y + 18, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(250);
    spec = await readSpec();
    const draggedD = flattenNodes(spec.scenes[0].elements.find((element: any) => element.id === imported.id).nodes).find((node: any) => node.id === "e2eCurve")?.geometry.d;
    check(draggedD && draggedD !== sourcePathD, "dragging a path anchor/control rewrites path d");
    await propsTab();
    await importedRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator('[data-svg-node-id="e2eCurve"]').click();
    await page.locator('[data-testid="svg-reverse-path"]').click();
    await page.waitForTimeout(250);
    spec = await readSpec();
    const reversedD = flattenNodes(spec.scenes[0].elements.find((element: any) => element.id === imported.id).nodes).find((node: any) => node.id === "e2eCurve")?.geometry.d;
    check(reversedD && reversedD !== draggedD, "reverse-direction control rewrites the path");
    await propsTab();
    await importedRow.scrollIntoViewIfNeeded();
    await importedRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator('[data-svg-node-id="e2eCurve"]').click();
    await page.waitForTimeout(200);
    await page.locator("[data-path-ref]").first().click();
    check((await page.locator('[data-testid="svg-path-actions"]').count()) === 1, "selecting a path anchor exposes insert/delete actions");
    await page.locator('[data-testid="svg-insert-anchor"]').click();
    await page.waitForTimeout(250);
    spec = await readSpec();
    const insertedD = flattenNodes(spec.scenes[0].elements.find((element: any) => element.id === imported.id).nodes).find((node: any) => node.id === "e2eCurve")?.geometry.d;
    check(insertedD && insertedD !== reversedD, "insert anchor rewrites the path data");
    await propsTab();
    await importedRow.scrollIntoViewIfNeeded();
    await importedRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator('[data-svg-node-id="e2eCurve"]').click();
    await page.waitForTimeout(200);
    await page.locator("[data-path-ref]").last().click({ force: true });
    await page.locator('[data-testid="svg-delete-anchor"]').click({ force: true });
    await page.waitForTimeout(250);
    spec = await readSpec();
    const deletedAnchorD = flattenNodes(spec.scenes[0].elements.find((element: any) => element.id === imported.id).nodes).find((node: any) => node.id === "e2eCurve")?.geometry.d;
    check(deletedAnchorD && deletedAnchorD !== insertedD, "delete anchor rewrites the path data");
    await propsTab();
    await importedRow.scrollIntoViewIfNeeded();
    await importedRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator('[data-svg-node-id="e2eCurve"]').click();
    const anchorHandle = page.locator('[data-testid="svg-anchor-handle"]');
    check((await anchorHandle.count()) === 1, "Canvas exposes an anchor drag handle");
    const anchorBox = await anchorHandle.boundingBox();
    check(Boolean(anchorBox), "anchor handle is visible");
    await page.mouse.move(anchorBox!.x + 8, anchorBox!.y + 8);
    await page.mouse.down();
    await page.mouse.move(anchorBox!.x + 22, anchorBox!.y + 20, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(250);
    spec = await readSpec();
    const anchorNode = flattenNodes(spec.scenes[0].elements.find((element: any) => element.id === imported.id).nodes).find((node: any) => node.id === "e2eCurve");
    check(anchorNode?.transform?.anchorX !== 0 || anchorNode?.transform?.anchorY !== 0, "Canvas anchor drag writes anchorX/anchorY");
    await propsTab();
    await importedRow.scrollIntoViewIfNeeded();
    await importedRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator(`[data-svg-node-id="${rootNode.id}"]`).click();
    await seekFrame(30);
    await page.locator(".svg-add-key select").selectOption("x");
    await page.waitForTimeout(300);
    await page.waitForFunction(() => Boolean(document.querySelector('[data-testid="svg-add-keyframe"]')));
    await page.evaluate(() => (document.querySelector('[data-testid="svg-add-keyframe"]') as HTMLElement | null)?.click());
    await page.waitForTimeout(250);
    spec = await readSpec();
    const oneKey = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.targetId === rootNode.id && item.property === "x");
    check(oneKey?.keyframes.length === 1, "first keyframe added at f30");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    const undone = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.targetId === rootNode.id && item.property === "x");
    check(!undone, "Ctrl+Z removed the SVG keyframe transaction");
    await page.keyboard.press("Control+Shift+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    const redone = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.targetId === rootNode.id && item.property === "x");
    check(redone?.keyframes.length === 1, "Ctrl+Shift+Z restored the SVG keyframe transaction");
    await propsTab();
    await importedRow.scrollIntoViewIfNeeded();
    await importedRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator(`[data-svg-node-id="${rootNode.id}"]`).click();
    await seekFrame(90);
    await page.waitForTimeout(600);
    await page.locator(`[data-svg-node-id="${rootNode.id}"]`).click();
    await page.waitForTimeout(200);
    await page.waitForFunction(() => Boolean(document.querySelector('[data-testid="svg-add-keyframe"]')));
    await page.evaluate(() => (document.querySelector('[data-testid="svg-add-keyframe"]') as HTMLElement | null)?.click());
    await page.waitForTimeout(250);
    const keyDiamond = page.locator('[data-svg-track-id="e2eRoot-x"][data-key-frame="30"]');
    await keyDiamond.scrollIntoViewIfNeeded();
    const keyBox = await keyDiamond.boundingBox();
    const trackPpf = Number(await page.locator(".timeline-toolbar input[type=range]").inputValue());
    check(Boolean(keyBox), "SVG keyframe diamond is visible for drag snapping");
    const dragKeyBy = async (frames: number) => {
      const box = await keyDiamond.boundingBox();
      if (!box) throw new Error("missing keyframe diamond");
      await page.mouse.move(box.x + 5, box.y + 5);
      await page.mouse.down();
      await page.mouse.move(box.x + 5 + frames * trackPpf, box.y + 5, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(300);
    };
    await dragKeyBy(14);
    spec = await readSpec();
    const snappedTrack = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.targetId === rootNode.id && item.property === "x");
    check(snappedTrack?.keyframes.some((key: any) => key.frame === 45), "SVG keyframe drag snaps to the nearest beat");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    await page.locator('[data-testid="timeline-snap-toggle"]').click();
    await dragKeyBy(14);
    spec = await readSpec();
    const unsnappedTrack = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.targetId === rootNode.id && item.property === "x");
    check(unsnappedTrack?.keyframes.some((key: any) => key.frame === 44), "SVG keyframe drag with snapping off lands on the integer frame");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    await page.locator('[data-testid="timeline-snap-toggle"]').click();
    await propsTab();
    await page.evaluate(() => {
      const row = document.querySelector('[data-svg-gradient="e2eGrad"]');
      const button = row ? [...row.querySelectorAll("button")].find((item) => item.textContent?.includes("◆ color")) : null;
      (button as HTMLElement | null)?.click();
    });
    await page.waitForTimeout(250);
    const svgTrackRow = page.locator(".tl-row").filter({ has: page.locator(".tl-obj-label").filter({ hasText: /e2eRoot\.x/ }) }).first();
    await svgTrackRow.scrollIntoViewIfNeeded();
    const laneBox = await svgTrackRow.locator(".tl-lane").boundingBox();
    const ppf = Number(await page.locator(".timeline-toolbar input[type=range]").inputValue());
    check(Boolean(laneBox), "SVG property lane is visible for marquee selection");
    await page.mouse.move(laneBox!.x + 20 * ppf, laneBox!.y + 10);
    await page.mouse.down();
    await page.mouse.move(laneBox!.x + 100 * ppf, laneBox!.y + 10, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(250);
    check((await page.locator(".tl-svg-key.is-selected").count()) >= 2, "SVG timeline marquee selects keyframes");
    spec = await readSpec();
    const editedSvg = spec.scenes[0].elements.find((element: any) => element.id === imported.id);
    const track = editedSvg.tracks.find((item: any) => item.targetId === rootNode.id && item.property === "x");
    check(Boolean(track), "Inspector created an x property track");
    check(track.keyframes.length === 2, `property track has 2 keyframes (${track.keyframes.map((key: any) => key.frame).join(", ")})`);
    check(track.keyframes[1].frame === 90, "keyframe uses the scene-local frame for the playhead");
    check(Boolean(editedSvg.tracks.find((item: any) => item.targetId === "e2eGrad" && item.property === "gradientStopColor" && item.stopIndex === 0)), "Inspector created a per-stop gradient color track");
    await propsTab();
    await page.locator('[data-testid="svg-gradient-init-morph-e2eGrad"]').scrollIntoViewIfNeeded();
    await page.locator('[data-testid="svg-gradient-init-morph-e2eGrad"]').click();
    await page.waitForTimeout(250);
    await page.locator('[data-testid="svg-gradient-add-morph-e2eGrad"]').click();
    await page.waitForTimeout(250);
    await page.locator('[data-svg-gradient-morph="e2eGrad"]').click();
    await page.waitForTimeout(250);
    spec = await readSpec();
    const morphGrad = spec.scenes[0].elements.find((element: any) => element.id === imported.id).defs.gradients.find((gradient: any) => gradient.id === "e2eGrad");
    check(morphGrad?.morphStops?.length === 3, `Studio created a 2→3 gradient stop morph (${morphGrad?.morphStops?.length})`);
    const morphTrack = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((track: any) => track.targetId === "e2eGrad" && track.property === "gradientMorphProgress");
    check(Boolean(morphTrack), "Studio added a gradientMorphProgress track");

    console.log("\n[3b] keyframe value edit, Canvas live properties, Timeline curve lane");
    await propsTab();
    const trackRow = page.locator('.svg-track-row[data-svg-track-id="e2eRoot-x"]');
    await trackRow.scrollIntoViewIfNeeded();
    await trackRow.click();
    await page.waitForTimeout(200);
    const value90 = page.locator('[data-testid="svg-key-value-90"]');
    await value90.scrollIntoViewIfNeeded();
    await value90.fill("120");
    await value90.press("Enter");
    await page.waitForTimeout(300);
    await page.locator('[data-svg-node-id="e2eRoot"]').click();
    await seekFrame(30);
    const propsPanel = page.locator('[data-testid="canvas-svg-props"]');
    check((await propsPanel.count()) === 1, "Canvas shows live SVG keyframe properties");
    check((await page.locator('[data-svg-def="e2eGrad"]').count()) === 1, "Canvas evaluates defs-level gradient tracks");
    const defColor = await page.locator('[data-svg-def-prop="gradientStopColor[0]"]').innerText();
    check(defColor.length > 0 && !defColor.includes("—"), `Canvas shows the evaluated gradient stop (${defColor})`);
    const defFinal = await page.locator('[data-svg-def-prop="final stops"]').innerText();
    check(/final stops/.test(defFinal), `Canvas shows the final evaluated gradient stops (${defFinal.slice(0, 60)})`);
    const propX30 = await page.locator('[data-svg-prop="x"]').innerText();
    check(/x\s+0/.test(propX30), `Canvas property label reflects f30 (${propX30})`);
    await seekFrame(90);
    const propX90 = await page.locator('[data-svg-prop="x"]').innerText();
    check(/x\s+120/.test(propX90), `Canvas property label updates in real time (${propX90})`);
    const curveDiamond = page.locator('[data-svg-track-id="e2eRoot-x"][data-key-frame="30"]');
    await curveDiamond.scrollIntoViewIfNeeded();
    await curveDiamond.click();
    await page.waitForTimeout(300);
    check((await page.locator('[data-testid="tl-svg-curve"]').count()) === 1, "Timeline curve lane appears for one selected SVG keyframe");
    const curveMeta = await page.locator('[data-testid="tl-svg-curve-meta"]').innerText();
    check(/e2eRoot\.x/.test(curveMeta), `curve lane identifies the selected track/key (${curveMeta.slice(0, 60)})`);
    const curveHandle = page.locator('[data-curve-handle="2"]');
    const curveHandleBox = await curveHandle.boundingBox();
    check(Boolean(curveHandleBox), "curve lane exposes a draggable bezier handle");
    await page.mouse.move(curveHandleBox!.x + 6, curveHandleBox!.y + 6);
    await page.mouse.down();
    await page.mouse.move(curveHandleBox!.x - 40, curveHandleBox!.y + 18, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(350);
    spec = await readSpec();
    const curveKey = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.id === "e2eRoot-x").keyframes.find((key: any) => key.frame === 30);
    check(Array.isArray(curveKey?.easingBezier) && curveKey.easingBezier[2] < 0.6, `dragging the curve handle writes easingBezier (${JSON.stringify(curveKey?.easingBezier)})`);
    const draggedBezier = curveKey?.easingBezier;
    await page.locator('[data-testid="tl-svg-curve-linear"]').click();
    await page.waitForTimeout(300);
    spec = await readSpec();
    const linearKey = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.id === "e2eRoot-x").keyframes.find((key: any) => key.frame === 30);
    check(JSON.stringify(linearKey?.easingBezier) === JSON.stringify([0, 0, 1, 1]), "curve preset writes through the keyframe command");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    const undoCurveKey = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.id === "e2eRoot-x").keyframes.find((key: any) => key.frame === 30);
    check(JSON.stringify(undoCurveKey?.easingBezier) === JSON.stringify(draggedBezier), "curve edit undo restores the previous bezier");

    const x2Input = page.locator('[data-testid="tl-svg-curve-x2"]');
    await x2Input.fill("0.25");
    await x2Input.press("Enter");
    await page.waitForTimeout(300);
    spec = await readSpec();
    const numericKey = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.id === "e2eRoot-x").keyframes.find((key: any) => key.frame === 30);
    check(numericKey?.easingBezier?.[2] === 0.25, `curve numeric input commits x2 (${JSON.stringify(numericKey?.easingBezier)})`);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);

    await page.locator('[data-testid="tl-svg-curve-copy"]').click();
    await page.locator('[data-svg-track-id="e2eRoot-x"][data-key-frame="90"]').click({ modifiers: ["Shift"] });
    await page.waitForTimeout(300);
    const mixedMeta = await page.locator('[data-testid="tl-svg-curve-meta"]').innerText();
    check(/2 keys/.test(mixedMeta) && /mixed/.test(mixedMeta), `multi-select shows mixed curves instead of merging (${mixedMeta.slice(0, 70)})`);
    await page.locator('[data-testid="tl-svg-curve-paste"]').click();
    await page.waitForTimeout(300);
    spec = await readSpec();
    const pastedKeys = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.id === "e2eRoot-x").keyframes;
    check(
      JSON.stringify(pastedKeys.find((key: any) => key.frame === 30)?.easingBezier) === JSON.stringify(draggedBezier) &&
        JSON.stringify(pastedKeys.find((key: any) => key.frame === 90)?.easingBezier) === JSON.stringify(draggedBezier),
      "paste curve applies the copied bezier to every selected keyframe",
    );
    check(
      JSON.stringify(pastedKeys.find((key: any) => key.frame === 30)?.easingBezier) === JSON.stringify(pastedKeys.find((key: any) => key.frame === 90)?.easingBezier),
      "pasted keyframes share the same bezier",
    );
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    const afterPasteUndo = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.id === "e2eRoot-x").keyframes;
    check(afterPasteUndo.find((key: any) => key.frame === 90)?.easingBezier === undefined, "one undo reverts the batch paste transaction");

    await page.locator('[data-testid="tl-svg-curve-linear"]').click();
    await page.waitForTimeout(300);
    spec = await readSpec();
    const linearKeys = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.id === "e2eRoot-x").keyframes;
    check(
      JSON.stringify(linearKeys.find((key: any) => key.frame === 30)?.easingBezier) === JSON.stringify([0, 0, 1, 1]) &&
        JSON.stringify(linearKeys.find((key: any) => key.frame === 90)?.easingBezier) === JSON.stringify([0, 0, 1, 1]),
      "batch preset applies to every selected keyframe",
    );
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);

    await page.locator('[data-svg-track-id="e2eRoot-x"][data-key-frame="30"]').click();
    await page.waitForTimeout(200);
    await page.locator('[data-testid="tl-svg-curve-spring-toggle"]').click();
    await page.waitForTimeout(300);
    spec = await readSpec();
    const springKey = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.id === "e2eRoot-x").keyframes.find((key: any) => key.frame === 30);
    check(springKey?.spring?.stiffness === 170, "curve lane enables a deterministic spring");
    const stiffnessInput = page.locator('[data-testid="tl-svg-curve-stiffness"]');
    await stiffnessInput.fill("240");
    await stiffnessInput.press("Enter");
    await page.waitForTimeout(300);
    spec = await readSpec();
    const stiffKey = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.id === "e2eRoot-x").keyframes.find((key: any) => key.frame === 30);
    check(stiffKey?.spring?.stiffness === 240, "curve lane edits spring stiffness");
    const springMeta = await page.locator('[data-testid="tl-svg-curve-meta"]').innerText();
    check(/spring 240/.test(springMeta), `curve lane shows the actual spring parameters (${springMeta.slice(0, 70)})`);
    await propsTab();
    await page.locator('.svg-track-row[data-svg-track-id="e2eRoot-x"]').click();
    await page.waitForTimeout(200);
    const inspectorStiffness = await page.locator('[data-testid="svg-key-stiffness-30"]').inputValue();
    check(Number(inspectorStiffness) === 240, `Inspector spring field stays in sync (${inspectorStiffness})`);
    await page.locator('[data-svg-track-id="e2eRoot-x"][data-key-frame="30"]').click();
    await page.waitForTimeout(200);
    await page.locator('[data-testid="tl-svg-curve-unspring"]').click();
    await page.waitForTimeout(300);
    spec = await readSpec();
    const bezierKey = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.id === "e2eRoot-x").keyframes.find((key: any) => key.frame === 30);
    check(bezierKey?.spring === undefined && Array.isArray(bezierKey?.easingBezier), "switch from spring back to bezier clears spring");

    const svgFilter = page.locator('[data-testid="timeline-svg-filter"]');
    await svgFilter.fill("no-such-track");
    await page.waitForTimeout(200);
    check((await page.locator('.tl-svg-key[data-svg-track-id="e2eRoot-x"]').count()) === 0, "SVG track filter hides non-matching lanes");
    await svgFilter.fill("e2eRoot.x");
    await page.waitForTimeout(200);
    check((await page.locator('.tl-svg-key[data-svg-track-id="e2eRoot-x"]').count()) > 0, "SVG track filter keeps the matching property lane");
    check((await page.locator('.tl-svg-key[data-svg-track-id="e2eGrad-gradientStopColor-s0"]').count()) === 0, "SVG track filter hides other definition lanes");
    await svgFilter.fill("");
    await page.waitForTimeout(200);

    console.log("\n[4] save, close and reopen without losing the node tree/tracks");
    await propsTab();
    await page.keyboard.press("Control+s");
    await page.locator('[data-testid="saveas-path"]').waitFor({ state: "visible" });
    await page.locator('[data-testid="saveas-path"]').fill(PROJECT_PATH);
    await page.locator('[data-testid="saveas-confirm"]').click();
    await page.locator(".modal").waitFor({ state: "hidden" }).catch(() => page.waitForFunction(() => !document.querySelector(".modal")));
    await page.waitForTimeout(500);
    const savedOnDisk = await api("/api/projects/open", { method: "POST", body: JSON.stringify({ path: PROJECT_PATH }) });
    check(savedOnDisk.status === 200 && savedOnDisk.body.spec?.scenes[0].elements.some((element: any) => element.type === "svg" && flattenNodes(element.nodes ?? []).length >= 8), "saved JSON on disk contains the imported SVG tree");
    await page.reload({ waitUntil: "networkidle" });
    await page.locator(".topbar").waitFor({ state: "visible" });
    await openProject(PROJECT_PATH, PROJECT_ID);
    spec = await readSpec();
    check(spec.scenes[0].elements.some((element: any) => element.type === "svg" && flattenNodes(element.nodes ?? []).length >= 8), `reopen kept the editable SVG tree (${spec.scenes[0].elements.map((element: any) => `${element.type}:${element.id}`).join(", ")})`);
    check(spec.scenes[0].elements.some((element: any) => element.type === "svg" && element.tracks.some((trackItem: any) => trackItem.property === "x" && trackItem.keyframes.length === 2)), "reopen kept property keyframes");

    console.log("\n[4b] continue editing after reopen");
    await propsTab();
    const reopenedRow = page.locator(".tl-obj-label").filter({ hasText: imported.id }).first();
    await reopenedRow.scrollIntoViewIfNeeded();
    await reopenedRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator(`[data-svg-node-id="${rootNode.id}"]`).click();
    await seekFrame(150);
    await page.locator(`[data-svg-node-id="${rootNode.id}"]`).click();
    await page.waitForFunction(() => Boolean(document.querySelector('[data-testid="svg-add-keyframe"]')));
    await page.evaluate(() => (document.querySelector('[data-testid="svg-add-keyframe"]') as HTMLElement | null)?.click());
    await page.waitForTimeout(250);
    spec = await readSpec();
    const continued = spec.scenes[0].elements.find((element: any) => element.id === imported.id).tracks.find((item: any) => item.targetId === rootNode.id && item.property === "x");
    check(continued?.keyframes.length === 3, "node accepts new keyframes after save/reopen");

    console.log("\n[5] Player determinism across forward/reverse scrubbing");
    await propsTab();
    await seekFrame(120);
    await page.locator('[data-testid="player-frame"]').screenshot({ path: resolve(DOCS, "player-frame-120-a.png") });
    await seekFrame(260);
    await seekFrame(120);
    await page.locator('[data-testid="player-frame"]').screenshot({ path: resolve(DOCS, "player-frame-120-b.png") });
    const playerA = createHash("sha256").update(readFileSync(resolve(DOCS, "player-frame-120-a.png"))).digest("hex");
    const playerB = createHash("sha256").update(readFileSync(resolve(DOCS, "player-frame-120-b.png"))).digest("hex");
    check(playerA === playerB, "Player frame 120 is identical after reverse scrubbing");

    // Export the live Player composition at full 1080×1920 and compare with the
    // queue/CLI renders of the same frame pixel-for-pixel.
    await page.setViewportSize({ width: 1080, height: 1920 });
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const svg = document.querySelector('svg[data-svg-element]');
      if (!svg) throw new Error("no player SVG");
      let root: HTMLElement | null = svg as HTMLElement;
      while (root && root.parentElement) {
        const parent = root.parentElement as HTMLElement;
        if ((parent.getAttribute("style") ?? "").includes("overflow: hidden") && root.clientWidth >= 1000) {
          root = parent;
          break;
        }
        root = parent;
      }
      if (!root) throw new Error("no composition root");
      const holder = document.createElement("div");
      holder.id = "e2e-player-export";
      holder.style.cssText = "position:fixed;left:0;top:0;width:1080px;height:1920px;overflow:hidden;z-index:2147483647;background:#000;";
      const clone = root.cloneNode(true) as HTMLElement;
      clone.style.position = "absolute";
      clone.style.left = "0";
      clone.style.top = "0";
      clone.style.width = "1080px";
      clone.style.height = "1920px";
      clone.style.opacity = "1";
      clone.style.clipPath = "none";
      clone.querySelectorAll(".canvas-overlay").forEach((node) => node.remove());
      holder.appendChild(clone);
      document.body.appendChild(holder);
      const app = document.querySelector("#root") as HTMLElement | null;
      if (app) app.style.visibility = "hidden";
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: resolve(DOCS, "evidence-player-frame120.png"), clip: { x: 0, y: 0, width: 1080, height: 1920 } });
    await page.evaluate(() => {
      document.querySelector("#e2e-player-export")?.remove();
      const app = document.querySelector("#root") as HTMLElement | null;
      if (app) app.style.visibility = "";
    });
    await page.setViewportSize({ width: 1440, height: 900 });

    console.log("\n[6] queue + CLI same-frame pixels, short MP4 and determinism");
    const submit = async (request: any) => {
      const response = await api("/api/render/jobs", { method: "POST", body: JSON.stringify({ spec, request }) });
      check(response.status === 200, `job accepted: ${request.outputPath}`);
      return response.body.job;
    };
    const waitJob = async (id: string, timeoutMs = 300000) => {
      const started = Date.now();
      for (;;) {
        const { body } = await api(`/api/render/jobs/${id}`);
        if (body?.job && ["done", "failed", "cancelled"].includes(body.job.status)) return body.job;
        if (Date.now() - started > timeoutMs) throw new Error(`TIMEOUT ${id}`);
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 900));
      }
    };
    const queueA = await submit({ mode: "still", outputPath: "out/svg-motion-queue.png", frame: 120, scale: 1 });
    const doneA = await waitJob(queueA.id);
    check(doneA.status === "done", `queue still rendered (${doneA.error ?? ""})`);
    const queueB = await submit({ mode: "still", outputPath: "out/svg-motion-queue-2.png", frame: 120, scale: 1 });
    const doneB = await waitJob(queueB.id);
    check(doneB.status === "done", "second queue still rendered");
    check(decodedPixels("out/svg-motion-queue.png") === decodedPixels("out/svg-motion-queue-2.png"), "repeated queue renders are deterministic");
    const cli = spawnSync("npx", ["tsx", "scripts/still.ts", "--spec", PROJECT_PATH, "--frame", "120", "--out", "out/svg-motion-cli.png"], { encoding: "utf8", shell: true });
    check(cli.status === 0, `CLI still rendered (${cli.stderr?.slice(-120) ?? ""})`);
    check(decodedPixels("out/svg-motion-queue.png") === decodedPixels("out/svg-motion-cli.png"), "queue and CLI decode to identical pixels");
    // The Player screenshot is rasterised by Chromium at DPR 1 while the queue
    // still comes from the offline renderer, so glyph edges can differ by one
    // subpixel of antialiasing. Measured on this machine: 0.44% of raw pixels,
    // mean 1.35, and 0.69 mean after a 540×960 lanczos downscale (edge noise
    // averages out while any real layout/shape shift survives). The bounds below
    // keep both checks meaningful instead of accepting arbitrary drift.
    const playerDiff = pixelDiff("docs/studio/svg-motion/evidence-player-frame120.png", "out/svg-motion-queue.png");
    const playerDiffScaled = pixelDiff("docs/studio/svg-motion/evidence-player-frame120.png", "out/svg-motion-queue.png", 540, 960);
    check(
      playerDiff.ratio < 0.01 && playerDiff.mean < 1.5 && playerDiffScaled.mean < 1,
      `Player vs queue at 1080×1920: ${(playerDiff.ratio * 100).toFixed(2)}% raw pixels (mean ${playerDiff.mean.toFixed(2)}, max ${playerDiff.max}, ${playerDiff.box}); at 540×960: mean ${playerDiffScaled.mean.toFixed(2)}, ${(playerDiffScaled.ratio * 100).toFixed(2)}% changed, ${playerDiffScaled.box}`,
    );
    const short = await submit({ mode: "video", outputPath: "out/svg-motion-short.mp4", from: 0, to: 45, crf: 20, concurrency: 1, scale: 1, loudnorm: false });
    const doneShort = await waitJob(short.id);
    check(doneShort.status === "done", `short MP4 rendered (${doneShort.error ?? ""})`);
    const probe = ffprobe("out/svg-motion-short.mp4");
    const video = probe.streams.find((stream: any) => stream.codec_type === "video");
    check(video?.codec_name === "h264" && video?.width === 1080 && video?.height === 1920, "short MP4 is H.264 1080×1920");
    check(Number(video?.nb_frames) === 45, `short MP4 has 45 frames (${video?.nb_frames})`);

    for (const [from, to] of [
      ["out/svg-motion-queue.png", "evidence-queue-frame120.png"],
      ["out/svg-motion-cli.png", "evidence-cli-frame120.png"],
      ["out/svg-motion-short.mp4", "evidence-short.mp4"],
    ] as const) {
      copyFileSync(resolve(ROOT, from), resolve(DOCS, to));
    }
    check(consoleIssues.length === 0, `no unexpected console warnings/errors (${consoleIssues.length})${consoleIssues.length ? `: ${consoleIssues.slice(0, 3).join(" | ")}` : ""}`);
    check(pageErrors.length === 0, "no uncaught page errors");
    writeFileSync(
      resolve(DOCS, "svg-motion-e2e.json"),
      `${JSON.stringify({
        ranAt: new Date().toISOString(),
        browser: browser.version(),
        checks,
        playerHashes: { a: playerA, b: playerB, equal: playerA === playerB },
        playerExportHash: decodedPixels("docs/studio/svg-motion/evidence-player-frame120.png"),
        playerVsQueue: playerDiff,
        playerVsQueueScaled: playerDiffScaled,
        queuePixelHash: decodedPixels("out/svg-motion-queue.png"),
        cliPixelHash: decodedPixels("out/svg-motion-cli.png"),
        importedTopLevelNodes: imported.nodes.length,
        tracksAfterReopen: spec.scenes[0].elements.flatMap((element: any) => (element.type === "svg" ? element.tracks : [])).length,
        shortMp4: { codec: video?.codec_name, width: video?.width, height: video?.height, frames: Number(video?.nb_frames) },
      }, null, 2)}\n`,
      "utf8",
    );
    console.log(`\n[svg-e2e] PASSED ${checks.length} checks`);
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (handle) await handle.close().catch(() => undefined);
    for (const file of [PROJECT_PATH, "studio/recovery/svg-motion-e2e.json", "public/assets/uploads/complex-icon.svg", "public/assets/uploads/replacement-icon.svg"]) rmSync(resolve(ROOT, file), { force: true });
    for (const file of ["out/svg-motion-queue.png", "out/svg-motion-queue-2.png", "out/svg-motion-cli.png", "out/svg-motion-short.mp4"]) {
      rmSync(resolve(ROOT, file), { force: true });
    }
  }
}

main().catch((error) => {
  console.error(`\n[svg-e2e] FAILED after ${checks.length} passed checks`);
  console.error(`[svg-e2e] ERROR: ${error instanceof Error ? error.stack : String(error)}`);
  process.exit(1);
});
