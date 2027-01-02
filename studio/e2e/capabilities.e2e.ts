/**
 * Real-browser E2E for the Studio capability completion:
 * cross-group custom-order stagger preview/cancel/apply/undo,
 * editable motion preset parameters, bindings panel, retime duration/music
 * policies, follow-guide rebake, standalone preview export through the real
 * render queue, and the built-in verification report.
 *
 * Run: npm run studio:capabilities
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Page } from "playwright-core";
import { createStudioServer, type StudioServerHandle } from "../server/server";

const ROOT = resolve(".");
const PORT = Number(process.env.STUDIO_CAP_E2E_PORT ?? 4330);
const BASE = `http://127.0.0.1:${PORT}`;
const EXAMPLE_PATH = "examples/trammel-18s-2026.json";
const EXAMPLE_ID = "trammel-18s-2026";
const DOCS_DIR = resolve(ROOT, "docs/studio/capabilities");
const checks: string[] = [];

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`capabilities E2E check failed: ${message}`);
  checks.push(message);
  console.log(`  ✓ ${message}`);
}

async function main(): Promise<void> {
  mkdirSync(DOCS_DIR, { recursive: true });
  const executablePath = process.env.STUDIO_CHROMIUM_PATH ?? process.env.STUDIO_BROWSER_EXECUTABLE ?? null;
  let handle: StudioServerHandle | null = null;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  let succeeded = false;
  try {
    handle = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
    await handle.ready;
    browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(25000);
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    const ensureProjectsTab = async () => {
      await domClick(page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first());
      await domClick(page.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first());
      await page.waitForTimeout(150);
    };
    const jsonTab = async () => {
      for (let attempt = 0; attempt < 30; attempt += 1) {
        await page.evaluate(() => {
          const tabs = [...document.querySelectorAll('.right-panel [role="tab"]')];
          const tab = tabs.find((item) => item.textContent?.trim() === "JSON") as HTMLElement | undefined;
          tab?.click();
        });
        if ((await page.locator('[data-testid="json-editor"]').count()) > 0) {
          await page.waitForTimeout(100);
          return;
        }
        await page.waitForTimeout(200);
      }
      throw new Error(`JSON editor did not appear; tabs=${await page.locator('.right-panel [role="tab"]').allTextContents()} panel=${(await page.locator('.right-panel').innerText()).slice(0, 120)}`);
    };
    const propsTab = async () => {
      await domClick(page.locator('.right-panel [role="tab"]').filter({ hasText: /^属性$|^Props$/ }).first());
    };
    const bindingsTab = async () => {
      await domClick(page.locator('.right-panel [role="tab"]').filter({ hasText: /绑定|Bindings/ }).first());
    };
    const readSpec = async (): Promise<any> => {
      await jsonTab();
      return JSON.parse(await page.locator('[data-testid="json-editor"]').inputValue());
    };
    const domClick = async (locator: ReturnType<Page["locator"]>) => {
      await locator.evaluate((el) => (el as HTMLElement).click());
      await page.waitForTimeout(250);
    };
    const selectStage = async () => {
      await propsTab();
      const row = page.locator(".tl-obj-label").filter({ hasText: "trammel-stage" }).first();
      await domClick(row);
    };
    const undo = async () => {
      await domClick(page.locator('button[aria-label="撤销"], button[aria-label="Undo"]').first());
    };
    const redo = async () => {
      await domClick(page.locator('button[aria-label="重做"], button[aria-label="Redo"]').first());
    };
    const setField = async (selector: string, value: string) => {
      const field = page.locator(selector);
      await field.scrollIntoViewIfNeeded();
      await field.fill(value);
      await field.press("Enter");
      await page.waitForTimeout(150);
    };

    console.log("\n[1] Open trammel project and select SVG stage");
    await page.goto(BASE, { waitUntil: "networkidle" });
    await ensureProjectsTab();
    const card = page.locator(`[data-testid="project-card"][data-project-path="${EXAMPLE_PATH}"]`);
    await card.waitFor({ state: "visible" });
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible" });
    await page.waitForTimeout(700);
    await selectStage();
    check((await page.locator('[data-testid="svg-tree"]').count()) === 1, "SVG node tree is visible for trammel-stage");

    console.log("\n[2] Cross-group multi-select stagger: custom order, preview, cancel, apply, undo/redo");
    await domClick(page.locator('[data-svg-node-id="pen"]'));
    await page.locator('[data-svg-node-id="slider-b"]').evaluate((el) => (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })));
    await page.waitForTimeout(200);
    await page.locator('[data-testid="svg-stagger"]').waitFor({ state: "visible" });
    await page.locator('[data-testid="svg-stagger"] select').nth(0).selectOption("rotation");
    await page.locator('[data-testid="svg-stagger-order"]').selectOption("custom");
    await page.locator('[data-testid="svg-stagger-custom-order"]').waitFor({ state: "visible" });
    await domClick(page.locator('[data-testid="svg-preview-stagger"]'));
    await page.locator('[data-testid="preview-banner"]').waitFor({ state: "visible" });
    check((await page.locator('[data-testid="preview-banner"]').innerText()).includes("stagger"), "stagger live preview banner is shown");
    await domClick(page.locator('[data-testid="preview-cancel"]'));
    await page.locator('[data-testid="preview-banner"]').waitFor({ state: "hidden" });
    await domClick(page.locator('[data-testid="svg-apply-stagger"]'));
    await page.waitForTimeout(500);
    let spec = await readSpec();
    const stage = spec.scenes[0].elements.find((element: any) => element.id === "trammel-stage");
    const staggerTracks = stage.tracks.filter((track: any) => track.id.includes("-stagger-rotation-"));
    check(staggerTracks.length === 2, `cross-group stagger created ${staggerTracks.length} tracks`);
    check(staggerTracks.some((track: any) => track.targetId === "pen") && staggerTracks.some((track: any) => track.targetId === "slider-b"), "stagger targets span two different node groups");
    await undo();
    spec = await readSpec();
    check(!JSON.stringify(spec).includes("-stagger-rotation-"), "one undo removes the whole stagger");
    await redo();
    spec = await readSpec();
    check(JSON.stringify(spec).includes("-stagger-rotation-"), "redo restores the whole stagger");
    await undo();
    check(!JSON.stringify(await readSpec()).includes("-stagger-rotation-"), "second undo restores clean stagger state");

    console.log("\n[3] Editable motion preset parameters: live preview, cancel, apply, undo");
    await selectStage();
    await domClick(page.locator('[data-svg-node-id="slider-a"]'));
    await domClick(page.locator('.left-panel [role="tab"]').filter({ hasText: /预设|Presets/ }).first());
    await page.locator('[data-testid="motion-preset-params"]').waitFor({ state: "visible" });
    await page.locator('[data-testid="motion-preset-kind"]').selectOption("overshoot");
    await setField('[data-testid="motion-preset-duration"]', "10");
    await setField('[data-testid="motion-preset-delay"]', "2");
    await setField('[data-testid="motion-preset-from"]', "0.5");
    await setField('[data-testid="motion-preset-to"]', "1.5");
    await domClick(page.locator('[data-testid="motion-preset-preview"]'));
    await page.locator('[data-testid="preview-banner"]').waitFor({ state: "visible" });
    check((await page.locator('[data-testid="preview-banner"]').innerText()).includes("preset:overshoot"), "preset live preview banner is shown");
    check(!JSON.stringify(await readSpec()).includes("-preset-overshoot-scaleX"), "preset preview does not mutate the committed spec");
    await domClick(page.locator('[data-testid="preview-cancel"]'));
    await page.locator('[data-testid="preview-banner"]').waitFor({ state: "hidden" });
    await domClick(page.locator('.left-panel [role="tab"]').filter({ hasText: /预设|Presets/ }).first());
    await domClick(page.locator('[data-testid="motion-preset-apply-params"]'));
    await page.waitForTimeout(500);
    spec = await readSpec();
    const presetStage = spec.scenes[0].elements.find((element: any) => element.id === "trammel-stage");
    const presetTrack = presetStage.tracks.find((track: any) => track.id.includes("-preset-overshoot-scaleX"));
    check(Boolean(presetTrack), "parameterized preset created editable scaleX/scaleY tracks");
    check(presetTrack.keyframes[0].frame === 2 && presetTrack.keyframes[0].value === 0.5 && presetTrack.keyframes[2].frame === 12 && presetTrack.keyframes[2].value === 1.5, "preset honors delay/duration/from/to parameters");
    await undo();
    check(!JSON.stringify(await readSpec()).includes("-preset-overshoot-scaleX"), "one undo removes the parameterized preset");

    console.log("\n[4] Bindings panel: view dependency graph, unbind, undo, add binding");
    await bindingsTab();
    await page.locator('[data-testid="bindings-panel"]').waitFor({ state: "visible" });
    check((await page.locator('[data-testid="binding-row-penX"]').count()) === 1, "root penX binding is listed");
    check((await page.locator('[data-testid="binding-graph"]').innerText()).includes("penX → scaleX256"), "dependency edge penX → scaleX256 is displayed");
    await domClick(page.locator('[data-testid="binding-remove-scaleX256"]'));
    await page.waitForTimeout(350);
    check((await page.locator('[data-testid="binding-row-scaleX256"]').count()) === 0, "unbind removes the binding row");
    await undo();
    check((await page.locator('[data-testid="binding-row-scaleX256"]').count()) === 1, "undo restores the removed binding");
    await page.locator('[data-testid="binding-new-id"]').fill("penZero");
    await page.locator('[data-testid="binding-new-kind"]').selectOption("svgKeyframe");
    await page.locator('[data-testid="binding-new-track"]').fill("pen-x");
    await page.locator('[data-testid="binding-new-expression"]').fill("");
    // scene/element inputs are prefilled from the current selection; frame defaults to 0
    const inputs = page.locator('[data-testid="bindings-panel"] .field-grid input.input');
    const count = await inputs.count();
    check(count >= 4, "binding target form is available");
    await domClick(page.locator('[data-testid="binding-add"]'));
    await page.waitForTimeout(500);
    const hasAdded = (await page.locator('[data-testid="binding-row-penZero"]').count()) === 1;
    check(hasAdded, "new root binding penZero was added through the UI");
    await undo();
    check((await page.locator('[data-testid="binding-row-penZero"]').count()) === 0, "undo removes the added binding");

    console.log("\n[5] Retime UI: keep/sync/trim and music policy, undo/redo");
    await selectStage();
    const retime = async (mode: "keep" | "sync" | "trim", music: "keep" | "follow" | "trim" | "fit") => {
      await propsTab();
      await page.locator('[data-testid="svg-retime-scope"]').selectOption("scene");
      await setField('[data-testid="svg-retime-start"]', "276");
      await setField('[data-testid="svg-retime-end"]', "414");
      await setField('[data-testid="svg-retime-new-end"]', "394");
      await page.locator('[data-testid="svg-retime-duration-mode"]').selectOption(mode);
      await page.locator('[data-testid="svg-retime-music-policy"]').selectOption(music);
      await domClick(page.locator('[data-testid="svg-retime-apply"]'));
      await page.waitForTimeout(700);
    };
    await retime("sync", "follow");
    spec = await readSpec();
    check(spec.scenes[0].durationFrames === 534, "sync retime shrinks trammel scene to 534 frames");
    check(spec.music.durationFrames === 534, "follow music policy adjusts music duration to 534");
    const sfx = spec.scenes[0].actions.find((action: any) => action.id === "sfx-ellipse-close");
    check(sfx.atFrame === 394, "retime moved ellipse-close SFX to f394");
    await undo();
    spec = await readSpec();
    check(spec.scenes[0].durationFrames === 554, "undo restores 554-frame scene");
    await redo();
    spec = await readSpec();
    check(spec.scenes[0].durationFrames === 534, "redo re-applies the sync retime");
    await undo();
    await retime("keep", "keep");
    spec = await readSpec();
    check(spec.scenes[0].durationFrames === 554, "keep retime preserves 554-frame scene");
    await undo();

    console.log("\n[6] Follow-camera guide rebake UI");
    await selectStage();
    const beforeRebake = await readSpec();
    const beforeGuideKeys = beforeRebake.scenes[0].elements.find((e: any) => e.id === "trammel-stage").tracks.find((t: any) => t.targetId === "guide-d" && t.property === "x").keyframes.length;
    await propsTab();
    await page.locator('[data-testid="svg-rebake-action"]').selectOption("cam-ellipse");
    await domClick(page.locator('[data-testid="svg-rebake-apply"]'));
    await page.waitForTimeout(600);
    spec = await readSpec();
    const afterGuide = spec.scenes[0].elements.find((e: any) => e.id === "trammel-stage").tracks.find((t: any) => t.targetId === "guide-d" && t.property === "x");
    check(afterGuide.keyframes.length !== beforeGuideKeys && afterGuide.keyframes[0].frame === 276 && afterGuide.keyframes[afterGuide.keyframes.length - 1].frame === 414, "rebake regenerated guide-d keys across cam-ellipse range");
    await undo();

    console.log("\n[7] One-click standalone preview export + built-in verification report");
    const originalSpecBefore = JSON.stringify(await readSpec());
    await domClick(page.locator('.view-tabs [role="tab"]').filter({ hasText: /渲染|Render/ }).first());
    await page.locator('[data-testid="preview-export"]').waitFor({ state: "visible" });
    await setField('[data-testid="preview-seconds"]', "9");
    await setField('[data-testid="preview-width"]', "540");
    await setField('[data-testid="preview-height"]', "960");
    await page.locator('[data-testid="preview-mute"]').uncheck();
    await page.locator('[data-testid="preview-hide-captions"]').check();
    await domClick(page.locator('[data-testid="preview-export-submit"]'));
    // Poll the real server queue for the preview job.
    let previewJob: any = null;
    for (let attempt = 0; attempt < 240; attempt += 1) {
      const res = await fetch(`${BASE}/api/render/jobs`, { headers: { "x-techshort-studio": "techshort-studio" } });
      const body = await res.json();
      previewJob = (body.jobs as any[]).find((job) => String(job.request.outputPath).startsWith("out/previews/"));
      if (previewJob && (previewJob.status === "done" || previewJob.status === "failed" || previewJob.status === "cancelled")) break;
      await page.waitForTimeout(500);
    }
    check(Boolean(previewJob), "preview export queued a real render job");
    check(previewJob.status === "done", `preview job completed (${previewJob.status}${previewJob.error ? `: ${previewJob.error}` : ""})`);
    check(previewJob.metadata?.width === 540 && previewJob.metadata?.height === 960, "preview output is 540×960");
    check(previewJob.metadata?.nbFrames === 270, "preview output has 270 frames (9s)");
    check(previewJob.metadata?.audioCodec === "aac", "preview keeps AAC audio for sync verification");
    const previewFiles = readdirSync(resolve(ROOT, "studio/exports/previews")).filter((name) => name.startsWith(EXAMPLE_ID) && name.endsWith(".json"));
    check(previewFiles.length > 0, "standalone preview project was written under studio/exports/previews");
    await domClick(page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first());
    check(JSON.stringify(await readSpec()) === originalSpecBefore, "preview export did not mutate the original project");
    await domClick(page.locator('.view-tabs [role="tab"]').filter({ hasText: /渲染|Render/ }).first());

    // Trigger the built-in verification report through the job card UI.
    const jobCard = page.locator(`[data-job-id="${previewJob.id}"]`);
    await jobCard.scrollIntoViewIfNeeded();
    await domClick(jobCard.locator('[data-testid="job-verify"]'));
    await jobCard.locator('[data-testid="job-verify-report"]').waitFor({ state: "visible" });
    const reportText = await jobCard.locator('[data-testid="job-verify-report"]').innerText();
    check(reportText.includes("PASS") && !reportText.includes("FAIL"), "verification report shows all checks PASS");
    check(reportText.includes("av_sync") && reportText.includes("events"), "verification report includes real A/V sync events");
    // Persist evidence.
    const evidenceSpec = JSON.parse(originalSpecBefore);
    const reportRes = await fetch(`${BASE}/api/render/jobs/${previewJob.id}/verify`, {
      method: "POST",
      headers: { "x-techshort-studio": "techshort-studio", "content-type": "application/json" },
      body: "{}",
    });
    const reportBody = await reportRes.json();
    check(reportBody.report.ok === true, "API verification report is ok");
    check(Boolean(reportBody.report.sync && reportBody.report.sync.ok && reportBody.report.sync.events.length >= 2), `A/V sync verified ${reportBody.report.sync?.events?.length ?? 0} events (max |offset| ${reportBody.report.sync?.maxAbsOffsetFrames ?? "?"}f)`);
    writeFileSync(resolve(DOCS_DIR, "preview-verify-report.json"), `${JSON.stringify(reportBody.report, null, 2)}\n`, "utf8");
    const previewRel = previewJob.request.outputPath as string;
    if (existsSync(resolve(ROOT, previewRel))) copyFileSync(resolve(ROOT, previewRel), resolve(DOCS_DIR, "preview-export.mp4"));
    const previewProject = resolve(ROOT, "studio/exports/previews", previewFiles[0] as string);
    if (existsSync(previewProject)) copyFileSync(previewProject, resolve(DOCS_DIR, "preview-project.json"));
    await page.screenshot({ path: resolve(DOCS_DIR, "capabilities-render-center.png") });

    check(pageErrors.length === 0, `no page errors (${pageErrors.join("; ")})`);
    const summary = {
      ranAt: new Date().toISOString(),
      checks,
      previewJob: { id: previewJob.id, outputPath: previewJob.request.outputPath, metadata: previewJob.metadata },
      report: { ok: reportBody.report.ok, checks: reportBody.report.checks, sha256: reportBody.report.sha256, loudness: reportBody.report.loudness },
      projectBindingCount: evidenceSpec.bindings?.length ?? 0,
    };
    writeFileSync(resolve(DOCS_DIR, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    succeeded = true;
    console.log(`\n[capabilities] PASSED ${checks.length} checks`);
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (handle) await handle.close().catch(() => undefined);
    if (!succeeded) process.exitCode = 1;
  }
}

await main();
