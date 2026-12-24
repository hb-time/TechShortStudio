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

function ffprobe(file: string): any {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("请先运行 npm run studio:build");
  mkdirSync(DOCS, { recursive: true });
  for (const file of [PROJECT_PATH, "studio/recovery/svg-motion-e2e.json", "public/assets/uploads/complex-icon.svg"]) rmSync(resolve(ROOT, file), { force: true });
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
    const importedRow = page.locator(".tl-obj-label").filter({ hasText: imported.id }).first();
    await importedRow.scrollIntoViewIfNeeded();
    await importedRow.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    const rootNode = imported.nodes[0];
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
    spec = await readSpec();
    const editedSvg = spec.scenes[0].elements.find((element: any) => element.id === imported.id);
    const track = editedSvg.tracks.find((item: any) => item.targetId === rootNode.id && item.property === "x");
    check(Boolean(track), "Inspector created an x property track");
    check(track.keyframes.length === 2, `property track has 2 keyframes (${track.keyframes.map((key: any) => key.frame).join(", ")})`);
    check(track.keyframes[1].frame === 90, "keyframe uses the scene-local frame for the playhead");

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
    writeFileSync(
      resolve(DOCS, "svg-motion-e2e.json"),
      `${JSON.stringify({
        ranAt: new Date().toISOString(),
        browser: browser.version(),
        checks,
        playerHashes: { a: playerA, b: playerB, equal: playerA === playerB },
        queuePixelHash: decodedPixels("out/svg-motion-queue.png"),
        cliPixelHash: decodedPixels("out/svg-motion-cli.png"),
        importedTopLevelNodes: imported.nodes.length,
        tracksAfterReopen: spec.scenes[0].elements.flatMap((element: any) => (element.type === "svg" ? element.tracks : [])).length,
        shortMp4: { codec: video?.codec_name, width: video?.width, height: video?.height, frames: Number(video?.nb_frames) },
      }, null, 2)}\n`,
      "utf8",
    );
    check(consoleIssues.length === 0, `no unexpected console warnings/errors (${consoleIssues.length})${consoleIssues.length ? `: ${consoleIssues.slice(0, 3).join(" | ")}` : ""}`);
    check(pageErrors.length === 0, "no uncaught page errors");
    console.log(`\n[svg-e2e] PASSED ${checks.length} checks`);
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (handle) await handle.close().catch(() => undefined);
    for (const file of [PROJECT_PATH, "studio/recovery/svg-motion-e2e.json", "public/assets/uploads/complex-icon.svg"]) rmSync(resolve(ROOT, file), { force: true });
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
