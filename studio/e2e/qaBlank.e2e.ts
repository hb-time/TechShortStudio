/**
 * From-blank production flow (audit harness, 2026-12-25).
 *
 * Creates a new Studio project through the UI (no demo project), uploads a
 * local SVG, edits a child node, adds a keyframe, edits its curve, applies a
 * preset and a group stagger, edits text, saves/reopens, then renders a real
 * 30-frame MP4 through the queue and probes it with ffprobe.
 *
 * Writes the spec, a workspace screenshot and the clip to docs/studio/qa/.
 */
import { chromium, type Browser, type Page } from "playwright-core";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer, type StudioServerHandle } from "../server/server";

const ROOT = resolve(".");
const PORT = Number(process.env.STUDIO_QA_BLANK_PORT ?? 4340);
const BASE = `http://127.0.0.1:${PORT}`;
const DOCS = resolve(ROOT, "docs/studio/qa");
const PROJECT_PATH = "studio/projects/qa-blank-flow.json";
const PROJECT_ID = "qa-blank-flow";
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

function ffprobe(file: string): any {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "-count_frames", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(String(result.stderr));
  return JSON.parse(result.stdout);
}

async function main(): Promise<void> {
  if (!existsSync(resolve(ROOT, "studio/dist/index.html"))) throw new Error("run npm run studio:build first");
  mkdirSync(DOCS, { recursive: true });
  rmSync(resolve(ROOT, PROJECT_PATH), { force: true });
  rmSync(resolve(ROOT, "studio/recovery", `${PROJECT_ID}.json`), { force: true });
  rmSync(resolve(ROOT, "studio/exports/qa-blank-clip.mp4"), { force: true });
  rmSync(resolve(ROOT, "public/assets/uploads/complex-icon.svg"), { force: true });

  let handle: StudioServerHandle | null = null;
  let browser: Browser | null = null;
  try {
    handle = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
    await handle.ready;
    const executablePath = process.env.STUDIO_CHROMIUM_PATH ?? process.env.STUDIO_BROWSER_EXECUTABLE ?? null;
    browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page: Page = await context.newPage();
    page.setDefaultTimeout(30000);
    const pageErrors: string[] = [];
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
    const seekFrame = async (frame: number) => {
      const ppf = Number(await page.locator(".timeline-toolbar input[type=range]").inputValue());
      const ruler = await page.locator('[data-testid="tl-ruler"]').boundingBox();
      await page.mouse.click(ruler!.x + frame * ppf, ruler!.y + 14);
      await page.waitForTimeout(200);
      for (let attempt = 0; attempt < 16; attempt += 1) {
        const current = Number(await page.locator('[data-testid="player-frame"]').getAttribute("data-playhead"));
        if (current === frame) break;
        const delta = frame - current;
        await page.mouse.click(ruler!.x + (frame + (delta > 0 ? 1 : -1)) * ppf, ruler!.y + 14);
        await page.waitForTimeout(150);
      }
    };
    const importedElement = (spec: any) => spec.scenes.flatMap((scene: any) => scene.elements).find((element: any) => element.type === "svg" && element.id !== "title" && element.id !== "flow-main");
    const flatten = (nodes: any[]): any[] => nodes.flatMap((node) => [node, ...flatten(node.children ?? [])]);

    console.log("\n[1] create a new project through the UI");
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible" });
    await page.locator(".topbar button", { hasText: /新建|New/ }).first().click();
    await page.locator('[data-testid="new-project-id"]').fill(PROJECT_ID);
    await page.locator('[data-testid="new-project-template"]').selectOption("mechanism");
    await page.locator(".modal label.field", { hasText: /主题内容|Topic/ }).locator("input").fill("QA blank production flow");
    await page.locator('[data-testid="new-project-create"]').click();
    await page.waitForFunction(
      (expected: string) => document.querySelector(".topbar-project")?.getAttribute("title") === expected,
      PROJECT_PATH,
      { timeout: 25000 },
    );
    await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
    await page.waitForTimeout(400);
    let spec = await readSpec();
    check(spec.id === PROJECT_ID && spec.topic === "QA blank production flow", "new project has the chosen id and topic");
    check(spec.scenes.length === 2, `scaffold created ${spec.scenes.length} editable scenes`);

    console.log("\n[2] import a local SVG and keep an editable node tree");
    await page.locator('.left-panel [role="tab"]').filter({ hasText: /素材|Assets/ }).first().click();
    await page.locator(".left-panel input[type=file]").setInputFiles(FIXTURE);
    await page.waitForFunction(() => /SVG 已解析|SVG parsed/i.test(document.querySelector(".toast")?.textContent ?? ""), undefined, { timeout: 25000 }).catch(() => undefined);
    await page.waitForTimeout(500);
    spec = await readSpec();
    const imported = importedElement(spec);
    check(Boolean(imported), "uploaded SVG became a native svg element");
    check(flatten(imported.nodes).length >= 8, `imported tree keeps ${flatten(imported.nodes).length} editable nodes`);
    check(flatten(imported.nodes).some((node: any) => node.style?.clipPathId), "imported clipPath preserved");
    check(flatten(imported.nodes).some((node: any) => String(node.style?.fill ?? "").includes("url(#")), "imported gradient paint preserved");

    await propsTab();
    const row = page.locator(".tl-obj-label").filter({ hasText: imported.id }).first();
    await row.scrollIntoViewIfNeeded();
    await row.click();
    await page.locator('[data-testid="svg-tree"]').waitFor({ state: "visible" });
    await page.locator('[data-svg-node-id="e2eRoot"]').click();
    await page.waitForTimeout(200);
    check((await page.locator('[data-testid="svg-stagger"]').count()) === 1, "selected group exposes the Stagger panel");

    console.log("\n[3] group stagger, one undo");
    await page.locator('[data-testid="svg-apply-stagger"]').click();
    await page.waitForTimeout(350);
    spec = await readSpec();
    const staggerTracks = spec.scenes.flatMap((scene: any) => scene.elements).find((element: any) => element.id === imported.id)?.tracks.filter((track: any) => track.id.includes("-stagger-opacity-"));
    check(Boolean(staggerTracks && staggerTracks.length === 8), `stagger created ${staggerTracks?.length ?? 0} editable child tracks`);
    check(new Set(staggerTracks.map((track: any) => track.keyframes[0].frame)).size === 8, "each child starts on its own frame");
    await propsTab();
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    const staggerLeft = spec.scenes.flatMap((scene: any) => scene.elements).find((element: any) => element.id === imported.id)?.tracks.some((track: any) => track.id.includes("-stagger-opacity-"));
    check(!staggerLeft, "one undo removes the whole stagger");

    console.log("\n[4] node keyframe + curve through the Inspector/Timeline");
    await propsTab();
    await seekFrame(30);
    await page.locator('[data-svg-node-id="e2eDot"]').click();
    await page.locator(".svg-add-key select").selectOption("x");
    await page.locator('[data-testid="svg-add-keyframe"]').click();
    await page.waitForTimeout(300);
    spec = await readSpec();
    const xTrack = spec.scenes.flatMap((scene: any) => scene.elements).find((element: any) => element.id === imported.id)?.tracks.find((track: any) => track.targetId === "e2eDot" && track.property === "x");
    check(Boolean(xTrack), "Inspector added an x keyframe on the imported node");
    const diamond = page.locator(`[data-svg-track-id="${xTrack.id}"][data-key-frame="${xTrack.keyframes[0].frame}"]`).first();
    await diamond.scrollIntoViewIfNeeded();
    await diamond.click();
    await page.locator('[data-testid="tl-svg-curve"]').waitFor({ state: "visible" });
    await page.locator('[data-testid="tl-svg-curve-x2"]').fill("0.22");
    await page.locator('[data-testid="tl-svg-curve-x2"]').press("Enter");
    await page.waitForTimeout(300);
    spec = await readSpec();
    const curveKey = spec.scenes.flatMap((scene: any) => scene.elements).find((element: any) => element.id === imported.id)?.tracks.find((track: any) => track.id === xTrack.id).keyframes[0];
    check(Number(curveKey.easingBezier?.[2]) === 0.22, "curve lane persisted x2=0.22 on the keyframe");

    console.log("\n[5] editable motion preset, one undo");
    await propsTab();
    await page.locator('[data-svg-node-id="e2eDot"]').click();
    await page.locator('.left-panel [role="tab"]').filter({ hasText: /预设|Presets/ }).first().click();
    await page.locator('[data-testid="motion-preset-overshoot"]').click();
    await page.waitForTimeout(350);
    spec = await readSpec();
    const presetTracks = spec.scenes.flatMap((scene: any) => scene.elements).find((element: any) => element.id === imported.id)?.tracks.filter((track: any) => track.id.includes("-preset-overshoot-"));
    check(presetTracks?.length === 2, "preset added editable scaleX/scaleY tracks");
    check(presetTracks.every((track: any) => track.keyframes.length === 3 && Array.isArray(track.keyframes[0].easingBezier)), "preset keyframes keep explicit curves");
    await propsTab();
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(300);
    spec = await readSpec();
    const presetLeft = spec.scenes.flatMap((scene: any) => scene.elements).find((element: any) => element.id === imported.id)?.tracks.some((track: any) => track.id.includes("-preset-overshoot-"));
    check(!presetLeft, "one undo removes the whole preset");

    console.log("\n[6] edit node text");
    await propsTab();
    await page.locator('[data-svg-node-id="e2eText"]').click();
    await page.waitForTimeout(200);
    const textBox = page.locator("label.field", { hasText: /SVG 文本|SVG text/ }).locator("textarea");
    await textBox.fill("QA BLANK VECTOR");
    await textBox.press("Tab");
    await page.waitForTimeout(300);
    spec = await readSpec();
    const editedText = flatten(spec.scenes.flatMap((scene: any) => scene.elements).find((element: any) => element.id === imported.id).nodes).find((node: any) => node.id === "e2eText");
    check(editedText.geometry.text === "QA BLANK VECTOR", "SVG text edit reached project data");

    console.log("\n[7] save, reload, reopen");
    await page.locator(".topbar button").filter({ hasText: /保存|Save/ }).first().click();
    await page.waitForTimeout(700);
    await page.reload({ waitUntil: "networkidle" });
    await page.locator(".topbar").waitFor({ state: "visible" });
    await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
    await page.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first().click();
    const card = page.locator(`[data-testid="project-card"][data-project-path="${PROJECT_PATH}"]`);
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await page.waitForFunction(
      (expected: string) => document.querySelector(".topbar-project")?.getAttribute("title") === expected,
      PROJECT_PATH,
      { timeout: 25000 },
    );
    await page.waitForTimeout(500);
    spec = await readSpec();
    const reopened = spec.scenes.flatMap((scene: any) => scene.elements).find((element: any) => element.id === imported.id)?.tracks.find((track: any) => track.id === xTrack.id);
    check(Boolean(reopened), "reopened project kept the keyframe track");
    check(Number(reopened.keyframes[0].easingBezier?.[2]) === 0.22, "reopened project kept the curve");
    check(flatten(spec.scenes.flatMap((scene: any) => scene.elements).find((element: any) => element.id === imported.id).nodes).find((node: any) => node.id === "e2eText").geometry.text === "QA BLANK VECTOR", "reopened project kept the text edit");

    writeFileSync(resolve(DOCS, "blank-project-spec.json"), `${JSON.stringify(spec, null, 2)}\n`, "utf8");
    await page.screenshot({ path: resolve(DOCS, "blank-workspace.png") });

    console.log("\n[8] real 30-frame MP4 through the render queue");
    const submit = await api("/api/render/jobs", {
      method: "POST",
      body: JSON.stringify({ spec, request: { mode: "video", outputPath: "studio/exports/qa-blank-clip.mp4", from: 0, to: 30, crf: 20, concurrency: 2, scale: 1 } }),
    });
    check(submit.body?.job?.id && submit.body.job.status !== "failed", "queue accepted the blank-project render");
    let job = submit.body.job;
    for (let i = 0; i < 240 && job.status !== "done" && job.status !== "failed" && job.status !== "cancelled"; i += 1) {
      await new Promise((r) => setTimeout(r, 1500));
      job = (await api(`/api/render/jobs/${job.id}`)).body.job;
    }
    check(job.status === "done", `queue rendered the clip (${job.status})`);
    const probe = ffprobe("studio/exports/qa-blank-clip.mp4");
    const video = probe.streams.find((stream: any) => stream.codec_type === "video");
    check(video?.codec_name === "h264", "clip is H.264");
    check(Number(video?.width) === 1080 && Number(video?.height) === 1920, "clip keeps the project canvas 1080×1920");
    check(Number(video?.nb_read_frames) === 30, "clip has 30 frames");
    copyFileSync(resolve(ROOT, "studio/exports/qa-blank-clip.mp4"), resolve(DOCS, "blank-clip.mp4"));

    check(pageErrors.length === 0, "no page errors during the blank-project flow");

    const report = {
      ranAt: new Date().toISOString(),
      browser: browser.version(),
      project: PROJECT_PATH,
      id: PROJECT_ID,
      importedElementId: imported.id,
      importedNodes: flatten(imported.nodes).length,
      checks,
      clip: { codec: video.codec_name, width: Number(video.width), height: Number(video.height), frames: Number(video.nb_read_frames) },
      pageErrors,
    };
    writeFileSync(resolve(DOCS, "blank-flow.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(`\n[qa-blank] PASSED ${checks.length} checks`);
    console.log(`[qa-blank] artifact ${imported.id} · ${flatten(imported.nodes).length} nodes · ${video.width}×${video.height} ${video.nb_read_frames}f`);
  } finally {
    await browser?.close().catch(() => undefined);
    await handle?.close().catch(() => undefined);
    rmSync(resolve(ROOT, "public/assets/uploads/complex-icon.svg"), { force: true });
  }
}

main().catch((error) => {
  console.error(`[qa-blank] FAILED after ${checks.length} passed checks`);
  console.error(error);
  process.exit(1);
});
