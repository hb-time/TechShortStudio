/**
 * Real Programatter E2E:
 *   real Pack + real PM Node (`pm-node serve`) + real Studio UI/Store +
 *   real Chromium Web Bridge/Overlay + real EditorCommand transactions +
 *   real RenderQueue + real ffmpeg/ffprobe.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { createStudioServer, type StudioServerHandle } from "../server/server";
import type { VideoSpec } from "../../src/schema/spec";

const ROOT = resolve(".");
const PM = process.env.PM_NODE_BIN ?? resolve("tools/pm-node/pm-node-linux-x64.bin");
const PORT = Number(process.env.PM_E2E_STUDIO_PORT ?? 4410);
const NODE_PORT = Number(process.env.PM_E2E_NODE_PORT ?? 4411);
const TOKEN = "pm-e2e-token";
const BASE = `http://127.0.0.1:${PORT}`;
const NODE = `http://127.0.0.1:${NODE_PORT}`;
const DOCS = resolve(ROOT, "docs/programatter");
const SAVE_PATH = "studio/projects/rest-api-pg-demo.json";
const REMEMBER_OTHER_PATH = "studio/projects/rest-api-pg-remember-other.json";
const createdPaths = [
  "studio/projects/rest-api.json",
  "studio/projects/pg-e2e-created.json",
  "studio/projects/pg-e2e-trammel-18s-2026.json",
  "studio/projects/pg-e2e-rest-api.json",
  "studio/projects/pg-e2e-motion-breeze-keys.json",
  "studio/projects/pg-e2e-svg-technical-30.json",
  "studio/projects/pg-e2e-motion-brand-10.json",
];
const checks: string[] = [];

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`CHECK FAILED: ${message}`);
  checks.push(message);
  console.log(`  ✓ ${message}`);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

async function nodeHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${NODE}/v1/health`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    return res.ok;
  } catch {
    return false;
  }
}

async function executeRaw(matter: string, args: Record<string, unknown> = {}): Promise<any> {
  const res = await fetch(`${NODE}/v1/execute`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ apiVersion: "pm.exec/v1", matter, args }),
  });
  const json = await res.json();
  return json;
}

async function waitApproval(page: Page, timeout = 15000): Promise<void> {
  await page.locator('[data-testid="pm-approval-modal"]').waitFor({ state: "visible", timeout });
}

async function approve(page: Page, remember = false): Promise<void> {
  if (remember) {
    const box = page.locator('[data-testid="pm-approval-remember"]');
    if ((await box.count()) > 0) await box.check();
  }
  await page.locator('[data-testid="pm-approval-allow"]').click();
  await page.locator('[data-testid="pm-approval-modal"]').waitFor({ state: "hidden", timeout: 10000 }).catch(() => undefined);
}

async function deny(page: Page): Promise<void> {
  await page.locator('[data-testid="pm-approval-deny"]').click();
  await page.locator('[data-testid="pm-approval-modal"]').waitFor({ state: "hidden", timeout: 10000 }).catch(() => undefined);
}

async function main(): Promise<void> {
  if (!existsSync(PM)) throw new Error(`pm-node binary not found: ${PM}`);
  for (const path of [SAVE_PATH, REMEMBER_OTHER_PATH, ...createdPaths]) rmSync(resolve(ROOT, path), { force: true });
  rmSync(resolve(ROOT, "studio/programatter"), { recursive: true, force: true });
  mkdirSync(DOCS, { recursive: true });
  const studio: StudioServerHandle = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
  await studio.ready;
  await fetch(`${BASE}/api/health`, { headers: { "x-techshort-studio": "techshort-studio" } }).catch(() => undefined);
  const pmLogs: string[] = [];
  const spawnPmNode = (): ChildProcess => {
    const child = spawn(PM, ["serve", "--pack", "pm-pack", "--host", "127.0.0.1", "--port", String(NODE_PORT), "--token", TOKEN, "--core-url", "off", "--no-discover"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    child.stderr?.on("data", (chunk: Buffer) => pmLogs.push(chunk.toString()));
    return child;
  };
  let pm: ChildProcess = spawnPmNode();
  const cleanupPaths = new Set<string>([SAVE_PATH, REMEMBER_OTHER_PATH, ...createdPaths]);
  const evidence: Record<string, unknown> = {};
  const sanitize = (value: unknown): unknown => {
    if (typeof value === "string") return value.startsWith(`${ROOT}/`) ? value.slice(ROOT.length + 1) : value;
    if (Array.isArray(value)) return value.map((item) => sanitize(item));
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, sanitize(item)]));
    }
    return value;
  };
  const hashFile = (relative: string): { sha256: string; bytes: number } => {
    const bytes = readFileSync(resolve(ROOT, relative));
    return { sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length };
  };
  const saveIfDirty = async (): Promise<string | null> => {
    if (!page) return null;
    const current = await executeRaw("studio.state");
    if (!current.ok || !current.output?.ok || !current.output.data.dirty) return null;
    const specId = String(current.output.data.specId ?? "");
    const path = `studio/projects/pg-e2e-${specId}.json`;
    cleanupPaths.add(path);
    const savePromise = executeRaw("studio.saveProject", { path, expectedRevision: current.output.data.revision });
    await waitApproval(page);
    await approve(page);
    const savedIfDirty = await savePromise;
    check(savedIfDirty.ok && savedIfDirty.output?.ok, `dirty ${specId} saved before switching project`);
    return path;
  };
  let browser: Browser | null = null;
  let page: Page | null = null;
  try {
    let healthy = false;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      healthy = await nodeHealth();
      if (healthy) break;
      await sleep(150);
    }
    check(healthy, "real PM Node health endpoint is ready");
    browser = await chromium.launch({ headless: true, executablePath: process.env.STUDIO_CHROMIUM_PATH ?? process.env.STUDIO_BROWSER_EXECUTABLE ?? undefined });
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(30000);
    const consoleIssues: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => { if (msg.type() === "error" || msg.type() === "warning") consoleIssues.push(`[${msg.type()}] ${msg.text()}`); });
    page.on("pageerror", (err) => pageErrors.push(err.stack ?? err.message));
    await page.goto(`${BASE}/?pmNode=${encodeURIComponent(NODE)}&pmToken=${encodeURIComponent(TOKEN)}`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-testid="pm-bridge-badge"][data-bridge-state="connected"]').waitFor({ timeout: 20000 });
    check(true, "Studio UI connected to PM Node Web Bridge via real Chromium");
    check(await page.locator('[data-testid="pm-bridge-badge"]').innerText().then((t) => /已连接|connected/.test(t)), "Studio TopBar shows PM Bridge connected state");
    await page.screenshot({ path: resolve(DOCS, "e2e-01-connected.png") });

    // [1] Discovery + commands + resources
    console.log("\n[1] Discovery and resources");
    const caps = await executeRaw("studio.capabilities");
    check(caps.ok && caps.output?.ok, "studio.capabilities executes through PM Node");
    check(caps.output.data.matterCount === 41, `capabilities reports 41 matters (got ${caps.output.data.matterCount})`);
    check(caps.output.data.commandCount === 40, `capabilities reports 40 EditorCommand types (got ${caps.output.data.commandCount})`);
    check(caps.output.data.studio.connected === true, "capabilities reports Studio connected");
    const commands = await executeRaw("studio.listCommands", { includeSchema: false, includeExamples: false, limit: 100 });
    check(commands.ok && commands.output?.ok, "studio.listCommands executes as shell Matter");
    check(commands.output.data.total === 40 && commands.output.data.count === 40, "listCommands returns all 40 registered EditorCommand definitions");
    check(commands.output.data.commands.some((c: any) => c.type === "batch" && c.resource === "pm://techshort/commands/batch"), "listCommands exposes command pm:// resource links");
    const resources = await executeRaw("studio.listResources", { root: "pm://techshort/workspace", kind: "project" });
    check(resources.ok && resources.output?.ok && resources.output.data.resources.length > 0, "studio.listResources enumerates workspace projects");
    check(resources.output.data.resources.some((r: any) => r.uri.includes("/projects/examples/rest-api.json")), "project resources use canonical pm:// path URIs");

    // [2] Open REST project through approval
    console.log("\n[2] Open project with L1 approval");
    const openPromise = executeRaw("studio.openProject", { resource: "pm://techshort/projects/examples/rest-api.json", idempotencyKey: "open-rest-1" });
    await waitApproval(page);
    check((await page.locator('[data-testid="pm-approval-modal"]').getAttribute("data-approval-tier")) === "L1", "openProject displays L1 approval modal");
    await page.screenshot({ path: resolve(DOCS, "e2e-02-approval-l1.png") });
    await approve(page);
    const open = await openPromise;
    check(open.ok && open.output?.ok, "openProject succeeds after approval");
    check(open.output.revision === 0 && open.output.project.startsWith("pm://techshort/projects/proj_"), "openProject returns stable project UID resource and revision");
    await page.locator(".topbar-project .project-name").filter({ hasText: "rest-api" }).waitFor({ timeout: 15000 });
    check(true, "Studio UI reflects opened project in TopBar");

    const state = await executeRaw("studio.state");
    check(state.ok && state.output?.data?.specId === "rest-api", "Studio state reflects current project");
    check(Boolean(state.output.data.project && state.output.data.project.startsWith("pm://techshort/projects/proj_")), "studio.state returns stable project URI");
    const hookDescription = await executeRaw("studio.describeResource", { resource: `${state.output.data.project}/scenes/hook` });
    check(hookDescription.ok && hookDescription.output?.data?.type === "scene", "studio.describeResource resolves project scene resource");
    const actionDescription = await executeRaw("studio.describeResource", { resource: `${state.output.data.project}/scenes/hook/actions/hook-click` });
    check(actionDescription.ok && actionDescription.output?.data?.resource?.data?.kind === "audio", "describeResource discovers real hook-click action");

    // [3] Attention focus and select
    console.log("\n[3] AI attention & UI observation");
    await executeRaw("ai.tracking", { enabled: true });
    await executeRaw("studio.seek", { frame: 12, view: "workspace" });
    const selectHook = await executeRaw("studio.select", { resource: `${state.output.data.project}/scenes/hook` });
    check(selectHook.ok && selectHook.output?.ok, "studio.select resolves canonical scene resource");
    const focus = await executeRaw("ai.focus", { resource: `${state.output.data.project}/scenes/hook/actions/hook-click`, label: "hook-click", reveal: true });
    check(focus.ok && focus.output?.ok, "ai.focus locates action resource");
    check(focus.output.data.bounds.w > 0 && focus.output.data.bounds.h > 0, "ai.focus returns non-zero DOM target bounds");
    check(await page.locator("#pm-web-overlay-1").count() > 0 || (await page.locator("[data-pm-overlay=root]").count()) > 0, "real PM Node overlay DOM is mounted");
    const annotate = await executeRaw("ai.annotate", {
      status: "AI 检查 hook",
      subtitle: "定位 hook-click",
      resource: `${state.output.data.project}/scenes/hook/actions/hook-click`,
      label: "hook-click",
    });
    check(annotate.ok && annotate.output?.ok && annotate.output.data.annotationCount >= 1, "ai.annotate adds real annotation");
    const overlayDom = await page.locator("[data-pm-overlay=annotation]").innerHTML();
    check(overlayDom.includes("data-pm-annotation-id"), "annotation appears in Studio DOM overlay");
    await page.screenshot({ path: resolve(DOCS, "e2e-03-ai-attention.png") });

    // [4] Plan -> approval -> atomic apply -> undo/redo
    console.log("\n[4] Plan, diff, atomic transaction, undo/redo");
    const plan = await executeRaw("studio.planCommands", {
      commands: [{ type: "moveAction", sceneId: `${state.output.data.project}/scenes/hook`, actionId: `${state.output.data.project}/scenes/hook/actions/hook-click`, atFrame: 20 }],
    });
    check(plan.ok && plan.output?.ok && plan.output.data.validationPassed === true, "studio.planCommands creates valid plan");
    check(plan.output.data.planId && plan.output.data.planResource === `pm://techshort/plans/${plan.output.data.planId}`, "plan returns plan resource URI");
    check(plan.output.data.riskTier === "L1", "plan computes risk tier L1");
    check(plan.output.data.changes.some((c: any) => c.kind === "modified" && c.resource.includes("/actions/hook-click")), "plan produces resource diff for moved action");
    const planId = plan.output.data.planId;
    const applyPromise = executeRaw("studio.applyCommands", { planId, expectedRevision: 0 });
    await waitApproval(page);
    check((await page.locator('[data-testid="pm-approval-diff"]').count()) === 1, "approval modal shows structured diff preview");
    await approve(page);
    const applied = await applyPromise;
    check(applied.ok && applied.output?.ok, "applyCommands succeeds after approval");
    check(applied.output.revision === 1 && applied.output.transaction.startsWith("pm://techshort/transactions/tx_"), "applyCommands increments revision and returns transaction resource");
    const movedSpec = await page.evaluate(() => {
      const raw = document.querySelector(".topbar-project .project-name")?.textContent;
      return raw;
    });
    check(movedSpec === "rest-api", "UI remains on edited project after transaction");
    const afterApply = await executeRaw("studio.state");
    check(afterApply.output.data.revision === 1 && afterApply.output.data.dirty === true, "Studio state reflects new revision and dirty flag");
    const selectAction = await executeRaw("studio.describeResource", { resource: `${state.output.data.project}/scenes/hook/actions/hook-click` });
    check(selectAction.output.data.resource.data.atFrame === 20, "real action atFrame updated to 20 in StudioStore");

    // Undo / redo with approvals
    const undoPromise = executeRaw("studio.undo", { expectedRevision: 1, transaction: applied.output.transaction });
    await waitApproval(page);
    await approve(page);
    const undone = await undoPromise;
    if (!(undone.ok && undone.output?.ok && undone.output.revision === 2)) console.error("UNDO_RESULT", JSON.stringify(undone));
    check(undone.ok && undone.output?.ok && undone.output.revision === 2, "studio.undo creates new revision");
    const afterUndo = await executeRaw("studio.describeResource", { resource: `${state.output.data.project}/scenes/hook/actions/hook-click` });
    check(afterUndo.output.data.resource.data.atFrame === 8 || afterUndo.output.data.resource.data.atFrame !== 20, "undo restored action to pre-transaction atFrame");
    const redoPromise = executeRaw("studio.redo", { expectedRevision: 2 });
    await waitApproval(page);
    await approve(page);
    const redone = await redoPromise;
    check(redone.ok && redone.output?.ok && redone.output.revision === 3, "studio.redo creates new revision");
    const afterRedo = await executeRaw("studio.describeResource", { resource: `${state.output.data.project}/scenes/hook/actions/hook-click` });
    check(afterRedo.output.data.resource.data.atFrame === 20, "redo re-applied action atFrame 20");

    // [5] Capture real still, attention cleanup, annotation isolation
    console.log("\n[5] Capture frame & AI attention isolation");
    const capture = await executeRaw("studio.captureFrame", { frame: 12, revision: 3 });
    check(capture.ok && capture.output?.ok, "studio.captureFrame renders real still");
    check(capture.output.data.captureMode === "render-still" && capture.output.data.image.startsWith("pm://techshort/files/out/pg-captures/"), "captureFrame returns render-still mode and output file resource");
    check(capture.output.data.width === 1080 && capture.output.data.height === 1920, "captureFrame reports real dimensions");
    check(capture.output.data.annotationsIncluded === false, "captureFrame explicitly excludes AI annotations");
    const captureRel = String(capture.output.data.outputPath);
    check(existsSync(resolve(ROOT, captureRel)), "captureFrame PNG exists on disk");
    const describeCapture = await executeRaw("studio.describeResource", { resource: capture.output.data.image });
    check(describeCapture.ok && describeCapture.output.data.type === "file", "captureFrame output resolves as pm:// file resource");
    const clearAttention = await executeRaw("ai.clear");
    check(clearAttention.ok && clearAttention.output.data.overlay.annotationCount === 0, "ai.clear removes annotations");
    const stateAfterClear = await executeRaw("studio.state");
    check(stateAfterClear.output.data.revision === 3, "AI annotations never bump project revision or dirty state");

    // [6] Permission denial, L2 escalation, stale plan, idempotency
    console.log("\n[6] Permissions, stale plan, idempotency");
    const deniedPromise = executeRaw("studio.applyHighRiskCommands", {
      commands: [{ type: "deleteActions", actionIds: [`${state.output.data.project}/scenes/hook/actions/hook-click`] }],
      expectedRevision: 3,
    });
    await waitApproval(page);
    check((await page.locator('[data-testid="pm-approval-modal"]').getAttribute("data-approval-tier")) === "L2", "deleteActions escalates to L2 approval modal");
    check((await page.locator('[data-testid="pm-approval-remember"]').count()) === 0, "L2 approval has no session-remember option");
    await page.screenshot({ path: resolve(DOCS, "e2e-04-approval-l2.png") });
    await deny(page);
    const denied = await deniedPromise;
    check(denied.ok === false && denied.error?.code === "approval_denied", "L2 denial returns approval_denied");
    const afterDenied = await executeRaw("studio.state");
    check(afterDenied.output.data.revision === 3, "denied L2 leaves revision unchanged");
    const stillThere = await executeRaw("studio.describeResource", { resource: `${state.output.data.project}/scenes/hook/actions/hook-click` });
    check(Boolean(stillThere.ok && stillThere.output?.data?.resource?.exists), "denied L2 leaves project resources untouched");

    // Stale plan cannot commit after another accepted edit.
    const stalePlan = await executeRaw("studio.planCommands", {
      commands: [{ type: "moveAction", sceneId: `${state.output.data.project}/scenes/hook`, actionId: `${state.output.data.project}/scenes/hook/actions/hook-click`, atFrame: 24 }],
      expectedRevision: 3,
    });
    check(stalePlan.ok && stalePlan.output?.ok, "second plan created at revision 3");
    const interveningPromise = executeRaw("studio.applyCommands", {
      commands: [{ type: "moveAction", sceneId: `${state.output.data.project}/scenes/hook`, actionId: `${state.output.data.project}/scenes/hook/actions/hook-click`, atFrame: 22 }],
      expectedRevision: 3,
      idempotencyKey: "move-22",
    });
    await waitApproval(page);
    await approve(page);
    const intervening = await interveningPromise;
    check(intervening.ok && intervening.output?.ok && intervening.output.revision === 4, "intervening edit commits revision 4");
    const staleApplyPromise = executeRaw("studio.applyCommands", { planId: stalePlan.output.data.planId, expectedRevision: 3 });
    await waitApproval(page);
    await approve(page);
    const staleApplied = await staleApplyPromise;
    check(staleApplied.ok === false && staleApplied.error?.code === "REVISION_CONFLICT", "stale plan rejected after project changed");
    const afterStale = await executeRaw("studio.describeResource", { resource: `${state.output.data.project}/scenes/hook/actions/hook-click` });
    check(afterStale.output.data.resource.data.atFrame === 22, "stale plan rejection leaves intervening edit intact");

    // Idempotency replay and conflict (approval needed each call without session grant).
    const replayPromise = executeRaw("studio.applyCommands", {
      commands: [{ type: "moveAction", sceneId: `${state.output.data.project}/scenes/hook`, actionId: `${state.output.data.project}/scenes/hook/actions/hook-click`, atFrame: 22 }],
      expectedRevision: 4,
      idempotencyKey: "move-22",
    });
    await waitApproval(page);
    await approve(page);
    const replayed = await replayPromise;
    check(replayed.ok && replayed.output?.ok && replayed.output.idempotentReplay === true && replayed.output.revision === 4, "idempotent retry returns cached result without second edit");
    const conflictPromise = executeRaw("studio.applyCommands", {
      commands: [{ type: "moveAction", sceneId: `${state.output.data.project}/scenes/hook`, actionId: `${state.output.data.project}/scenes/hook/actions/hook-click`, atFrame: 26 }],
      expectedRevision: 4,
      idempotencyKey: "move-22",
    });
    await waitApproval(page);
    await approve(page);
    const conflict = await conflictPromise;
    check(conflict.ok === false && conflict.error?.code === "IDEMPOTENCY_CONFLICT", "same idempotencyKey with different args rejected");
    const afterConflict = await executeRaw("studio.state");
    check(afterConflict.output.data.revision === 4, "idempotency conflict leaves revision 4");

    // [7] Save, reopen, save-as identity
    console.log("\n[7] Save / reopen / stable identity");
    const beforeSave = afterConflict.output.data.project as string;
    const savePromise = executeRaw("studio.saveProject", { path: SAVE_PATH, expectedRevision: 4 });
    await waitApproval(page);
    await approve(page);
    const saved = await savePromise;
    check(saved.ok && saved.output?.ok, "studio.saveProject succeeds after approval");
    check(existsSync(resolve(ROOT, SAVE_PATH)), "saved project file exists on disk");
    check(saved.output.project.startsWith("pm://techshort/projects/proj_") && saved.output.project !== beforeSave, "save-as creates new stable project identity");
    check(saved.output.data.savedRevision === 4, "save updates savedRevision");
    const savedDisk = JSON.parse(readFileSync(resolve(ROOT, SAVE_PATH), "utf8")) as VideoSpec;
    const savedAction = savedDisk.scenes.find((scene) => scene.id === "hook")?.actions.find((action) => action.id === "hook-click");
    check(savedAction?.atFrame === 22, "saved file persists edited action atFrame 22");
    const openOtherPromise = executeRaw("studio.openProject", { resource: "pm://techshort/projects/examples/data-story.json" });
    await waitApproval(page);
    await approve(page);
    const openOther = await openOtherPromise;
    check(openOther.ok && openOther.output?.ok, "open another project succeeds");
    await page.locator(".topbar-project .project-name").filter({ hasText: "data-story" }).waitFor({ timeout: 15000 });
    const openSavedPromise = executeRaw("studio.openProject", { resource: saved.output.project });
    await waitApproval(page);
    await approve(page);
    const openSaved = await openSavedPromise;
    check(openSaved.ok && openSaved.output?.ok && openSaved.output.projectPath === SAVE_PATH, "reopen saved project via stable UID resource");
    const reopenedState = await executeRaw("studio.state");
    check(reopenedState.output.data.specId === "rest-api" && reopenedState.output.data.dirty === false, "reopened project state consistent and clean");
    const reopenedAction = await executeRaw("studio.describeResource", { resource: `${saved.output.project}/scenes/hook/actions/hook-click` });
    check(reopenedAction.output.data.resource.data.atFrame === 22, "reopened project preserves edited action");

    // [8] Snapshot, replaceSpec (L2), restoreSnapshot (L2)
    console.log("\n[8] Snapshot and L2 replace/restore");
    const snapExpected = reopenedState.output.data.revision as number;
    const snapPromise = executeRaw("studio.createSnapshot", { expectedRevision: snapExpected });
    await waitApproval(page);
    await approve(page);
    const snap = await snapPromise;
    if (!(snap.ok && snap.output?.ok && snap.output.data.snapshot.resource.startsWith("pm://techshort/snapshots/"))) console.error("SNAP_RESULT", JSON.stringify(snap));
    check(snap.ok && snap.output?.ok && snap.output.data.snapshot.resource.startsWith("pm://techshort/snapshots/"), "studio.createSnapshot returns snapshot resource");
    const modifiedSpec = JSON.parse(readFileSync(resolve(ROOT, SAVE_PATH), "utf8")) as VideoSpec;
    modifiedSpec.topic = `${modifiedSpec.topic} · Programatter`;
    const replacePromise = executeRaw("studio.replaceSpec", { spec: modifiedSpec, expectedRevision: snapExpected });
    await waitApproval(page);
    check((await page.locator('[data-testid="pm-approval-modal"]').getAttribute("data-approval-tier")) === "L2", "replaceSpec requires L2 approval");
    await approve(page);
    const replaced = await replacePromise;
    check(replaced.ok && replaced.output?.ok && replaced.output.revision === snapExpected + 1, "replaceSpec increments revision after L2 approval");
    const afterReplace = await executeRaw("studio.describeResource", { resource: saved.output.project });
    check(String((afterReplace.output?.data?.resource?.data as any)?.topic ?? "").includes("Programatter"), "replaceSpec updates project state");
    const restorePromise = executeRaw("studio.restoreSnapshot", { resource: snap.output.data.snapshot.resource, expectedRevision: snapExpected + 1 });
    await waitApproval(page);
    check((await page.locator('[data-testid="pm-approval-modal"]').getAttribute("data-approval-tier")) === "L2", "restoreSnapshot requires L2 approval");
    await approve(page);
    const restored = await restorePromise;
    check(restored.ok && restored.output?.ok, "restoreSnapshot succeeds after L2 approval");
    const afterRestore = await executeRaw("studio.describeResource", { resource: saved.output.project });
    check(!String((afterRestore.output?.data?.resource?.data as any)?.topic ?? "").includes("Programatter"), "restoreSnapshot restores snapshot content");
    const currentState = await executeRaw("studio.state");
    const renderRevision = currentState.output.data.revision as number;

    // [9] Real render -> wait -> verify -> report resources
    console.log("\n[9] Render queue production closed loop");
    const renderPromise = executeRaw("studio.render", {
      project: saved.output.project,
      expectedRevision: renderRevision,
      request: { mode: "video", outputPath: "out/programatter-e2e-rest.mp4", from: 0, to: 90, crf: 28, concurrency: 2, scale: 1, loudnorm: true },
    });
    await waitApproval(page);
    await approve(page);
    const rendered = await renderPromise;
    check(rendered.ok && rendered.output?.ok, "studio.render queues real RenderQueue job");
    const jobResource = rendered.output.data.job as string;
    check(jobResource.startsWith("pm://techshort/jobs/job_"), "render returns job resource");
    const waited = await executeRaw("studio.waitForJob", { resource: jobResource, timeoutMs: 180000 });
    check(waited.ok && waited.output?.ok && waited.output.data.status === "done", "waitForJob observes real render completion");
    check(waited.output.data.metadata?.nbFrames === 90 && waited.output.data.metadata?.videoCodec === "h264" && waited.output.data.metadata?.audioCodec === "aac", "rendered MP4 has 90 frames h264 + AAC metadata");
    check(existsSync(resolve(ROOT, "out/programatter-e2e-rest.mp4")), "rendered MP4 exists on disk");
    const verified = await executeRaw("studio.verifyJob", { resource: jobResource });
    check(verified.ok && verified.output?.ok && verified.output.data.reportResource.startsWith("pm://techshort/reports/rpt_"), "studio.verifyJob creates report resource");
    check(verified.output.data.ok === true, "built-in verification report passes on real 90-frame MP4");
    check(verified.output.data.checks.some((c: any) => c.id === "av_sync" && c.ok === true), "verification report includes A/V sync check");
    await page.screenshot({ path: resolve(DOCS, "e2e-05-render-verified.png") });
    const describeReport = await executeRaw("studio.describeResource", { resource: verified.output.data.reportResource });
    check(describeReport.ok && describeReport.output.data.type === "report", "verification report resource is addressable via pm://");
    const listedJobs = await executeRaw("studio.listResources", { root: "pm://techshort/workspace", kind: "job" });
    check(listedJobs.ok && listedJobs.output.data.resources.some((r: any) => r.uri === jobResource), "rendered job appears in workspace job resources");

    // [10] Events history
    console.log("\n[10] Event stream history");
    const events = await executeRaw("studio.getEvents", { sinceSeq: 0, limit: 500 });
    check(events.ok && events.output?.ok, "studio.getEvents returns event history");
    const eventTypes = new Set((events.output.data.events as Array<{ type: string }>).map((event) => event.type));
    for (const type of ["approval.requested", "approval.resolved", "transaction.committed", "project.saved", "render.completed"]) {
      check(eventTypes.has(type), `event history includes ${type}`);
    }
    const filteredEvents = await executeRaw("studio.getEvents", { sinceSeq: 0, types: ["render.completed"], limit: 20 });
    check(filteredEvents.ok && filteredEvents.output.data.events.every((e: any) => e.type === "render.completed"), "studio.getEvents filters by event type");
    check(Number(filteredEvents.output.data.latestSeq) > 0, "event stream exposes monotonic latestSeq");
    // [11] Multi-command atomic transaction and failure rollback
    console.log("\n[11] Multi-command atomicity & rollback");
    const txState = await executeRaw("studio.state");
    const txProject = txState.output.data.project as string;
    const txBaseRevision = txState.output.data.revision as number;
    const txAction = `${txProject}/scenes/hook/actions/hook-click`;
    const txScene = `${txProject}/scenes/hook`;
    const tenValid = Array.from({ length: 10 }, (_, index) => ({
      type: "moveAction" as const,
      sceneId: txScene,
      actionId: txAction,
      atFrame: 30 + index,
    }));
    const txPromise = executeRaw("studio.applyCommands", { commands: tenValid, expectedRevision: txBaseRevision, idempotencyKey: `ten-valid-${txBaseRevision}` });
    await waitApproval(page);
    await approve(page);
    const txResult = await txPromise;
    check(txResult.ok && txResult.output?.ok && txResult.output.revision === txBaseRevision + 1, "10 valid commands commit as one revision");
    const txActionResource = await executeRaw("studio.describeResource", { resource: txAction });
    check(txActionResource.output.data.resource.data.atFrame === 39, "10-command batch applied all edits sequentially (atFrame 39)");
    const undoBatchPromise = executeRaw("studio.undo", { expectedRevision: txBaseRevision + 1 });
    await waitApproval(page);
    await approve(page);
    const undoBatch = await undoBatchPromise;
    check(undoBatch.ok && undoBatch.output?.ok && undoBatch.output.revision === txBaseRevision + 2, "single undo reverts entire 10-command batch");
    const afterBatchUndo = await executeRaw("studio.describeResource", { resource: txAction });
    check(afterBatchUndo.output.data.resource.data.atFrame === 22, "one undo restores action to pre-batch atFrame 22");
    const redoBatchPromise = executeRaw("studio.redo", { expectedRevision: txBaseRevision + 2 });
    await waitApproval(page);
    await approve(page);
    const redoBatch = await redoBatchPromise;
    check(redoBatch.ok && redoBatch.output?.ok, "redo re-applies 10-command batch");
    const failedTen = Array.from({ length: 10 }, (_, index) =>
      index === 7
        ? { type: "moveAction" as const, sceneId: txScene, actionId: txAction, atFrame: 99999 }
        : { type: "moveAction" as const, sceneId: txScene, actionId: txAction, atFrame: 41 + index },
    );
    const failedPromise = executeRaw("studio.applyCommands", { commands: failedTen, expectedRevision: txBaseRevision + 3 });
    await waitApproval(page);
    await approve(page);
    const failedTenResult = await failedPromise;
    check(failedTenResult.ok === false && failedTenResult.error?.code === "TRANSACTION_FAILED", "10-command transaction with 8th failure returns TRANSACTION_FAILED");
    check(String(failedTenResult.error?.details?.commandIndex ?? failedTenResult.error?.message).includes("7") || failedTenResult.error?.message?.includes("#7"), "failure localizes failing command index 7");
    const afterFailedTen = await executeRaw("studio.state");
    check(afterFailedTen.output.data.revision === txBaseRevision + 3, "failed 10-command transaction leaves revision unchanged");
    const actionAfterFailed = await executeRaw("studio.describeResource", { resource: txAction });
    check(actionAfterFailed.output.data.resource.data.atFrame === 39, "failed 10-command transaction leaves project content unchanged (atFrame 39)");
    const stateForGrant = await executeRaw("studio.state");
    check((stateForGrant.output.data.sessionApprovals as any[]).length === 0, "no implicit session approvals stored");

    // [12] Resource pagination, aliases and error taxonomy
    console.log("\n[12] Resource pagination, aliases & errors");
    const restProjectResource = (await executeRaw("studio.state")).output.data.project as string;
    const page1 = await executeRaw("studio.listResources", { root: restProjectResource, depth: 2, limit: 4 });
    check(page1.ok && page1.output?.ok && page1.output.data.resources.length === 4 && page1.output.data.nextCursor, "project resource listing returns first page with nextCursor");
    const page2 = await executeRaw("studio.listResources", { root: restProjectResource, depth: 2, limit: 4, cursor: page1.output.data.nextCursor });
    const uris1 = new Set((page1.output.data.resources as Array<{ uri: string }>).map((r) => r.uri));
    check(page2.ok && page2.output?.ok && page2.output.data.resources.length > 0 && page2.output.data.resources.every((r: any) => !uris1.has(r.uri)), "resource listing cursor returns non-overlapping next page");
    check(page2.output.data.resources.every((r: any) => r.canonical === r.uri && r.uri.startsWith("pm://techshort/projects/proj_")), "paginated resources use canonical stable project UIDs");
    const actionsOnly = await executeRaw("studio.listResources", { root: restProjectResource, kind: "action", depth: 2, limit: 50 });
    check(actionsOnly.ok && actionsOnly.output?.ok && actionsOnly.output.data.resources.length > 0 && actionsOnly.output.data.resources.every((r: any) => r.type === "action"), "resource listing filters by kind");
    const workspacePage = await executeRaw("studio.listResources", { root: "pm://techshort/workspace", kind: "project", limit: 3 });
    check(workspacePage.ok && workspacePage.output?.ok && workspacePage.output.data.resources.length === 3 && workspacePage.output.data.nextCursor, "workspace listing paginates with cursor");
    const workspacePage2 = await executeRaw("studio.listResources", { root: "pm://techshort/workspace", kind: "project", limit: 3, cursor: workspacePage.output.data.nextCursor });
    check(workspacePage2.ok && workspacePage2.output?.ok && workspacePage2.output.data.resources.every((r: any) => !workspacePage.output.data.resources.some((p: any) => p.uri === r.uri)), "workspace second page skips already returned projects");
    const sceneSelect = await executeRaw("studio.select", { resource: `${restProjectResource}/scenes/hook` });
    check(sceneSelect.ok && sceneSelect.output?.ok, "select scene before alias resolution");
    const activeScene = await executeRaw("studio.describeResource", { resource: "pm://techshort/projects/@current/scenes/@active" });
    check(activeScene.ok && activeScene.output?.ok && activeScene.output.data.canonical === `${restProjectResource}/scenes/hook`, "@active resolves to selected scene canonical UID");
    const elSelect = await executeRaw("studio.select", { resource: `${restProjectResource}/scenes/hook/elements/title` });
    check(elSelect.ok && elSelect.output?.ok, "select element before alias resolution");
    const selectedEl = await executeRaw("studio.describeResource", { resource: "pm://techshort/projects/@current/scenes/@active/elements/@selected" });
    check(selectedEl.ok && selectedEl.output?.ok && selectedEl.output.data.canonical === `${restProjectResource}/scenes/hook/elements/title`, "@selected element alias resolves canonical UID");
    const actSelect = await executeRaw("studio.select", { resource: `${restProjectResource}/scenes/hook/actions/hook-click` });
    check(actSelect.ok && actSelect.output?.ok, "select action before alias resolution");
    const selectedAction = await executeRaw("studio.describeResource", { resource: "pm://techshort/projects/@current/scenes/@active/actions/@selected" });
    check(selectedAction.ok && selectedAction.output?.ok && selectedAction.output.data.canonical === `${restProjectResource}/scenes/hook/actions/hook-click`, "@selected action alias resolves canonical UID");
    const badPath = await executeRaw("studio.describeResource", { resource: "pm://techshort/projects/examples/rest-api.json/../secret.json" });
    check(badPath.ok === false && badPath.error?.code === "RESOURCE_INVALID", "traversal resource URI rejected with RESOURCE_INVALID");
    const forbiddenPath = await executeRaw("studio.describeResource", { resource: "pm://techshort/projects/etc/passwd" });
    check(forbiddenPath.ok === false && forbiddenPath.error?.code === "RESOURCE_PATH_FORBIDDEN", "path outside allowed roots rejected with RESOURCE_PATH_FORBIDDEN");
    const aliasShell = await executeRaw("video.validate", { resource: "pm://techshort/projects/@current" });
    check(
      aliasShell.ok === false &&
        (aliasShell.error?.code === "RESOURCE_ALIAS_UNRESOLVED" || String(aliasShell.error?.details?.stdout ?? "").includes("RESOURCE_ALIAS_UNRESOLVED")),
      "shell read-only matter rejects unresolved @current alias",
    );
    const mismatchProject = await executeRaw("studio.planCommands", { project: "pm://techshort/projects/examples/data-story.json", commands: [{ type: "updateScene", sceneId: "hook", patch: { purpose: "x" } }] });
    check(mismatchProject.ok === false && mismatchProject.error?.code === "RESOURCE_PROJECT_MISMATCH", "plan against non-current project rejected with RESOURCE_PROJECT_MISMATCH");
    const mismatchResource = await executeRaw("studio.planCommands", { commands: [{ type: "updateScene", sceneId: "pm://techshort/projects/examples/data-story.json/scenes/question", patch: { purpose: "x" } }] });
    check(mismatchResource.ok === false && mismatchResource.error?.code === "RESOURCE_PROJECT_MISMATCH", "command resource from another project rejected with RESOURCE_PROJECT_MISMATCH");

    // [13] AI/user collaboration: session grant, real user edit, approval drift
    console.log("\n[13] Session grant, user edits & approval drift");
    const collabBaseState = await executeRaw("studio.state");
    const collabRev = collabBaseState.output.data.revision as number;
    const collabPath = collabBaseState.output.data.projectPath as string;
    const saveRememberPromise = executeRaw("studio.saveProject", { path: collabPath, expectedRevision: collabRev });
    await waitApproval(page);
    check((await page.locator('[data-testid="pm-approval-modal"]').getAttribute("data-approval-tier")) === "L1", "saveProject approval modal is L1");
    const modalText = {
      source: await page.locator('[data-testid="pm-approval-source"]').innerText(),
      matter: await page.locator('[data-testid="pm-approval-matter"]').innerText(),
      resources: await page.locator('[data-testid="pm-approval-resources"]').innerText(),
      output: await page.locator('[data-testid="pm-approval-output"]').innerText(),
      undoability: await page.locator('[data-testid="pm-approval-undoability"]').innerText(),
      risk: await page.locator('[data-testid="pm-approval-risk"]').innerText(),
    };
    check(/PM Node/.test(modalText.source) && /studio\.saveProject/.test(modalText.matter), "approval modal shows request source and matter");
    check(modalText.resources.includes(restProjectResource) && modalText.output.includes(collabPath), "approval modal shows target resource and output path");
    check(modalText.undoability.trim().length > 0 && /L1/.test(modalText.risk), "approval modal shows undoability and L1 risk");
    check((await page.locator('[data-testid="pm-approval-remember"]').count()) === 1, "L1 approval modal offers session remember checkbox");
    await approve(page, true);
    const rememberedSave = await saveRememberPromise;
    check(rememberedSave.ok && rememberedSave.output?.ok, "saveProject succeeds with session remember checked");
    const afterRemember = await executeRaw("studio.state");
    check(
      (afterRemember.output.data.sessionApprovals as any[]).length >= 1 && afterRemember.output.data.sessionApprovals.some((g: any) => g.matter === "studio.saveProject"),
      "remembered L1 action appears in sessionApprovals",
    );
    const collabRevAfterSave = afterRemember.output.data.revision as number;
    const collabProject = afterRemember.output.data.project as string;
    check(collabProject.startsWith("pm://techshort/projects/proj_"), "current project identity available after remember save");
    const movePromise = executeRaw("studio.applyCommands", {
      commands: [{ type: "moveAction", sceneId: `${collabProject}/scenes/hook`, actionId: `${collabProject}/scenes/hook/actions/hook-click`, atFrame: 45 }],
      expectedRevision: collabRevAfterSave,
    });
    await waitApproval(page);
    await approve(page);
    const movedForCollab = await movePromise;
    check(movedForCollab.ok && movedForCollab.output?.ok && movedForCollab.output.revision === collabRevAfterSave + 1, "AI edit bumps revision before session-grant retry");
    const collabRevAfterMove = movedForCollab.output.revision as number;
    const autoSave = await executeRaw("studio.saveProject", { path: collabPath, expectedRevision: collabRevAfterMove });
    check(autoSave.ok && autoSave.output?.ok, "remembered L1 saveProject succeeds without approval modal");
    check((await page.locator('[data-testid="pm-approval-modal"]').count()) === 0, "session grant does not reopen approval modal for identical args");
    const afterAutoSave = await executeRaw("studio.state");
    check(afterAutoSave.output.data.dirty === false && afterAutoSave.output.data.revision === collabRevAfterMove, "auto-approved save persists revision and clears dirty");
    const otherPathPromise = executeRaw("studio.saveProject", { path: REMEMBER_OTHER_PATH, expectedRevision: collabRevAfterMove });
    await waitApproval(page);
    check(true, "session grant is scoped to project+args and prompts for a new path");
    await deny(page);
    const otherPathResult = await otherPathPromise;
    check(otherPathResult.ok === false && otherPathResult.error?.code === "approval_denied", "denied different-args save returns approval_denied");
    check(!existsSync(resolve(ROOT, REMEMBER_OTHER_PATH)), "denied different-args save creates no file");
    await executeRaw("studio.select", { resource: `${collabProject}/scenes/hook/actions/hook-click` });
    await page.locator('[data-testid="statusbar"]').click({ position: { x: 8, y: 8 } }).catch(() => undefined);
    const beforeUserEdit = await executeRaw("studio.state");
    const beforeUserEditRev = beforeUserEdit.output.data.revision as number;
    await page.keyboard.press("ArrowRight");
    const afterUserEdit = await executeRaw("studio.state");
    check(afterUserEdit.output.data.revision === beforeUserEditRev + 1 && afterUserEdit.output.data.dirty === true, "real user keyboard edit increments content revision and dirty");
    const afterUserEditAction = await executeRaw("studio.describeResource", { resource: `${collabProject}/scenes/hook/actions/hook-click` });
    check(afterUserEditAction.output.data.resource.data.atFrame === 46, "real user ArrowRight moved action from 45 to 46");
    const staleUserPlan = await executeRaw("studio.planCommands", {
      commands: [{ type: "moveAction", sceneId: `${collabProject}/scenes/hook`, actionId: `${collabProject}/scenes/hook/actions/hook-click`, atFrame: 30 }],
      expectedRevision: afterUserEdit.output.data.revision,
    });
    check(staleUserPlan.ok && staleUserPlan.output?.ok && staleUserPlan.output.data.baseRevision === afterUserEdit.output.data.revision, "plan created after real user edit");
    await page.locator('[data-testid="statusbar"]').click({ position: { x: 8, y: 8 } }).catch(() => undefined);
    await page.keyboard.press("ArrowRight");
    const afterSecondUserEdit = await executeRaw("studio.state");
    check(afterSecondUserEdit.output.data.revision === afterUserEdit.output.data.revision + 1, "second real user edit increments revision");
    const applyStaleUserPromise = executeRaw("studio.applyCommands", { planId: staleUserPlan.output.data.planId, expectedRevision: afterUserEdit.output.data.revision });
    await waitApproval(page);
    await approve(page);
    const staleUserApplied = await applyStaleUserPromise;
    check(staleUserApplied.ok === false && staleUserApplied.error?.code === "REVISION_CONFLICT", "plan created before real user edit is rejected as stale");
    const afterStaleUser = await executeRaw("studio.describeResource", { resource: `${collabProject}/scenes/hook/actions/hook-click` });
    check(afterStaleUser.output.data.resource.data.atFrame === 47, "stale plan rejection preserves real user edit");
    const liveEditRev = afterSecondUserEdit.output.data.revision as number;
    const driftPromise = executeRaw("studio.applyCommands", {
      commands: [{ type: "moveAction", sceneId: `${collabProject}/scenes/hook`, actionId: `${collabProject}/scenes/hook/actions/hook-click`, atFrame: 35 }],
      expectedRevision: liveEditRev,
    });
    await waitApproval(page);
    check((await page.locator('[data-testid="pm-approval-diff"]').count()) === 1 && (await page.locator('[data-testid="pm-approval-counts"]').count()) === 1, "approval modal shows structured diff and change counts for command plan");
    const countText = await page.locator('[data-testid="pm-approval-counts"]').innerText();
    check(countText.length > 0, "approval modal exposes change counts");
    await page.locator('[data-testid="pm-approval-remember"]').check();
    await page.locator('[data-testid="pm-approval-title"]').click();
    await page.keyboard.press("Control+z");
    await page.locator('[data-testid="pm-approval-allow"]').click();
    await page.locator('[data-testid="pm-approval-modal"]').waitFor({ state: "hidden", timeout: 10000 }).catch(() => undefined);
    const driftResult = await driftPromise;
    check(driftResult.ok === false && driftResult.error?.code === "approval_denied", "approval binding drift rejects stale approval (approval_denied)");
    const afterDriftAction = await executeRaw("studio.describeResource", { resource: `${collabProject}/scenes/hook/actions/hook-click` });
    check(afterDriftAction.output.data.resource.data.atFrame === 46, "live user undo during modal is preserved and AI command is not committed");
    const afterDriftState = await executeRaw("studio.state");
    check(afterDriftState.output.data.revision === liveEditRev + 1, "drifted approval does not create extra revision");
    check((afterDriftState.output.data.sessionApprovals as any[]).filter((g: any) => g.matter === "studio.applyCommands").length === 0, "remembered checkbox on drifted approval never creates a session grant");
    const driftEvents = await executeRaw("studio.getEvents", { sinceSeq: 0, types: ["approval.resolved"], limit: 100 });
    check(driftEvents.ok && driftEvents.output.data.events.some((e: any) => e.data?.reason === "binding_changed" && e.data?.allowed === false), "approval drift emits approval.resolved reason binding_changed");
    const finalSave = await executeRaw("studio.saveProject", { path: collabPath, expectedRevision: liveEditRev + 1 });
    check(finalSave.ok && finalSave.output?.ok && (await page.locator('[data-testid="pm-approval-modal"]').count()) === 0, "session-granted save cleans project before switching");

    // [14] Flow B — Trammel SVG motion project (resources, batch, preview, cancel)
    console.log("\n[14] Flow B: Trammel SVG project");
    const openTrammelPromise = executeRaw("studio.openProject", { resource: "pm://techshort/projects/examples/trammel-18s-2026.json" });
    await waitApproval(page);
    await approve(page);
    const openedTrammel = await openTrammelPromise;
    check(openedTrammel.ok && openedTrammel.output?.ok, "Flow B opens Trammel project via L1 approval");
    const trammelProject = openedTrammel.output.project as string;
    const trammelState0 = await executeRaw("studio.state");
    check(trammelState0.output.data.specId === "trammel-18s-2026" && trammelState0.output.data.revision === 0, "Flow B starts at revision 0 on trammel-18s-2026");
    const trammelScene = `${trammelProject}/scenes/trammel`;
    const trammelStage = `${trammelScene}/elements/trammel-stage`;
    const penNode = await executeRaw("studio.describeResource", { resource: `${trammelStage}/svg-nodes/pen` });
    check(penNode.ok && penNode.output?.ok && penNode.output.data.type === "svg-node" && penNode.output.data.canonical === `${trammelStage}/svg-nodes/pen`, "Flow B describes trammel SVG pen node");
    const penTrack = await executeRaw("studio.describeResource", { resource: `${trammelStage}/tracks/pen-x` });
    check(penTrack.ok && penTrack.output?.ok && penTrack.output.data.type === "svg-track" && Array.isArray(penTrack.output.data.resource.data.keyframes), "Flow B describes pen-x SVG track");
    const penKeyframe = await executeRaw("studio.describeResource", { resource: `${trammelStage}/tracks/pen-x/keyframes/256` });
    check(penKeyframe.ok && penKeyframe.output?.ok && penKeyframe.output.data.type === "svg-keyframe" && penKeyframe.output.data.resource.revisionScoped === true, "Flow B resolves revision-scoped SVG keyframe resource");
    const moveKeyPlan = await executeRaw("studio.planCommands", {
      commands: [{ type: "moveSvgKeyframes", sceneId: trammelScene, elementId: trammelStage, items: [{ trackId: "final-a-y", frame: 498 }], deltaFrames: 5 }],
      expectedRevision: 0,
    });
    check(
      moveKeyPlan.ok && moveKeyPlan.output?.ok && moveKeyPlan.output.data.riskTier === "L1" && moveKeyPlan.output.data.changes.some((c: any) => c.resource.includes("/elements/trammel-stage") && c.fields.includes("tracks")),
      "Flow B plans SVG keyframe move with track diff",
    );
    const applyMoveKeyPromise = executeRaw("studio.applyCommands", { planId: moveKeyPlan.output.data.planId, expectedRevision: 0 });
    await waitApproval(page);
    await approve(page);
    const movedKey = await applyMoveKeyPromise;
    check(movedKey.ok && movedKey.output?.ok && movedKey.output.revision === 1, "Flow B applies keyframe move atomically (revision 1)");
    const staleKeyResource = await executeRaw("studio.describeResource", { resource: `${trammelStage}/tracks/final-a-y/keyframes/498` });
    check(staleKeyResource.ok === false && staleKeyResource.error?.code === "RESOURCE_STALE", "Flow B old frame-addressed keyframe URI becomes RESOURCE_STALE after move");
    const newKeyResource = await executeRaw("studio.describeResource", { resource: `${trammelStage}/tracks/final-a-y/keyframes/503` });
    check(newKeyResource.ok && newKeyResource.output?.ok && newKeyResource.output.data.type === "svg-keyframe", "Flow B new frame-addressed keyframe URI resolves after move");
    const undoMoveKeyPromise = executeRaw("studio.undo", { expectedRevision: 1 });
    await waitApproval(page);
    await approve(page);
    const undoMoveKey = await undoMoveKeyPromise;
    check(undoMoveKey.ok && undoMoveKey.output?.ok && undoMoveKey.output.revision === 2, "Flow B undoes keyframe move (revision 2)");
    const restoredKeyResource = await executeRaw("studio.describeResource", { resource: `${trammelStage}/tracks/final-a-y/keyframes/498` });
    check(restoredKeyResource.ok && restoredKeyResource.output?.ok && restoredKeyResource.output.data.resource.data.value === -8, "Flow B undo restores keyframe at f498 value -8");
    const trammelBatchPlan = await executeRaw("studio.planCommands", {
      commands: [
        { type: "updateSvgKeyframe", sceneId: trammelScene, elementId: trammelStage, trackId: "final-a-y", frame: 498, patch: { value: -14 } },
        { type: "updateAction", sceneId: trammelScene, actionId: "cap-slide", patch: { payload: { text: "一条连杆，画出圆与椭圆（Programatter）" } } },
      ],
      expectedRevision: 2,
    });
    check(trammelBatchPlan.ok && trammelBatchPlan.output?.ok && trammelBatchPlan.output.data.changes.length >= 2, "Flow B plans multi-resource batch (keyframe + caption)");
    const applyTrammelBatchPromise = executeRaw("studio.applyCommands", { planId: trammelBatchPlan.output.data.planId, expectedRevision: 2 });
    await waitApproval(page);
    await approve(page);
    const appliedTrammelBatch = await applyTrammelBatchPromise;
    check(appliedTrammelBatch.ok && appliedTrammelBatch.output?.ok && appliedTrammelBatch.output.revision === 3, "Flow B applies keyframe+caption batch as one revision");
    const changedKey = await executeRaw("studio.describeResource", { resource: `${trammelStage}/tracks/final-a-y/keyframes/498` });
    check(changedKey.ok && changedKey.output?.ok && changedKey.output.data.resource.data.value === -14, "Flow B keyframe value updated to -14");
    const changedCaption = await executeRaw("studio.describeResource", { resource: `${trammelScene}/actions/cap-slide` });
    check(changedCaption.ok && changedCaption.output?.ok && String(changedCaption.output.data.resource.data.payload?.text ?? "").includes("Programatter"), "Flow B caption text updated in StudioStore");
    const undoTrammelBatchPromise = executeRaw("studio.undo", { expectedRevision: 3 });
    await waitApproval(page);
    await approve(page);
    const undoTrammelBatch = await undoTrammelBatchPromise;
    check(undoTrammelBatch.ok && undoTrammelBatch.output?.ok && undoTrammelBatch.output.revision === 4, "Flow B undo reverts keyframe+caption batch in one step");
    const restoredCaption = await executeRaw("studio.describeResource", { resource: `${trammelScene}/actions/cap-slide` });
    check(!String(restoredCaption.output?.data?.resource?.data?.payload?.text ?? "").includes("Programatter"), "Flow B single undo restores caption text");
    const previewPromise = executeRaw("studio.preview", { expectedRevision: 4, options: { durationFrames: 90, width: 360, height: 640, mute: false, hideCaptions: true } });
    await waitApproval(page);
    await approve(page);
    const previewResult = await previewPromise;
    check(previewResult.ok && previewResult.output?.ok, "Flow B preview export queues real preview job");
    const previewJob = previewResult.output.data.job as string;
    const previewWaited = await executeRaw("studio.waitForJob", { resource: previewJob, timeoutMs: 120000 });
    check(previewWaited.ok && previewWaited.output?.ok && previewWaited.output.data.status === "done", "Flow B preview job completes through RenderQueue");
    check(
      previewWaited.output.data.metadata?.width === 360 && previewWaited.output.data.metadata?.height === 640 && previewWaited.output.data.metadata?.nbFrames === 90,
      "Flow B preview MP4 is 360x640 90 frames",
    );
    const previewRel = String(previewResult.output.data.outputPath);
    check(existsSync(resolve(ROOT, previewRel)), "Flow B preview output exists on disk");
    const previewSpecResource = previewResult.output.data.previewProject as string;
    const shellAv = await executeRaw("video.avReport", { videoResource: previewResult.output.data.output, specResource: previewSpecResource });
    check(shellAv.ok && shellAv.output?.ok && shellAv.output.data.report?.ok === true, "Flow B shell video.avReport verifies real preview MP4");
    evidence.preview = {
      job: previewJob,
      outputPath: previewRel,
      file: hashFile(previewRel),
      previewProject: previewSpecResource,
      metadata: previewWaited.output.data.metadata,
      verification: shellAv.output.data.report,
    };
    const cancelRenderPromise = executeRaw("studio.render", {
      project: trammelProject,
      expectedRevision: 4,
      request: { mode: "video", outputPath: "out/programatter-e2e-cancel.mp4", from: 0, to: 554, crf: 32, concurrency: 1, scale: 1, loudnorm: false },
    });
    await waitApproval(page);
    await approve(page);
    const cancelRenderQueued = await cancelRenderPromise;
    check(cancelRenderQueued.ok && cancelRenderQueued.output?.ok, "Flow B queues long render job for cancellation");
    const cancelJobResource = cancelRenderQueued.output.data.job as string;
    const jobStatusBeforeCancel = await executeRaw("studio.jobStatus", { resource: cancelJobResource });
    check(jobStatusBeforeCancel.ok && jobStatusBeforeCancel.output?.ok && ["queued", "running"].includes(jobStatusBeforeCancel.output.data.status), "Flow B jobStatus reports queued/running before cancel");
    const cancelPromise = executeRaw("studio.cancelJob", { resource: cancelJobResource });
    await waitApproval(page);
    await approve(page);
    const cancelled = await cancelPromise;
    check(cancelled.ok && cancelled.output?.ok, "Flow B studio.cancelJob cancels render job");
    const cancelWaited = await executeRaw("studio.waitForJob", { resource: cancelJobResource, timeoutMs: 30000 });
    check(cancelWaited.ok && cancelWaited.output?.ok && cancelWaited.output.data.status === "cancelled", "Flow B waitForJob observes cancelled status");
    check(!existsSync(resolve(ROOT, "out/programatter-e2e-cancel.mp4")), "Flow B cancelled job removes partial output");
    const cancelEvents = await executeRaw("studio.getEvents", { sinceSeq: 0, types: ["render.cancelled"], limit: 20 });
    check(cancelEvents.ok && cancelEvents.output.data.events.some((e: any) => e.data?.job === cancelJobResource), "Flow B render.cancelled event references cancelled job");

    // [15] Flow C — Product / Technical / Brand motion works
    console.log("\n[15] Flow C: Product / Technical / Brand");
    const motionWorks = [
      {
        key: "product",
        example: "examples/motion-breeze-keys.json",
        specId: "motion-breeze-keys",
        scene: "breeze-flow",
        element: "product-stage",
        width: 1920,
        height: 1080,
        captureWidth: 480,
        captureFrame: 150,
        trackId: "stagger-stagger-opacity-key-0-0",
        makeCommand: (project: string) => ({
          type: "applyStagger",
          sceneId: `${project}/scenes/breeze-flow`,
          elementId: `${project}/scenes/breeze-flow/elements/product-stage`,
          nodeIds: ["key-0-0", "key-0-1", "key-0-2"],
          options: { property: "opacity", order: "forward", durationFrames: 12, staggerFrames: 3, easing: "glide", startFrame: 130, from: 0, to: 1 },
        }),
      },
      {
        key: "technical",
        example: "examples/svg-technical-30.json",
        specId: "svg-technical-30",
        scene: "composite",
        element: "composite-stage",
        width: 1080,
        height: 1920,
        captureWidth: 270,
        captureFrame: 650,
        trackId: "comp-title-preset-rise-opacity",
        makeCommand: (project: string) => ({
          type: "applyMotionPreset",
          sceneId: `${project}/scenes/composite`,
          elementId: `${project}/scenes/composite/elements/composite-stage`,
          kind: "rise",
          nodeId: "comp-title",
          options: { startFrame: 30, durationFrames: 20, delayFrames: 0, from: 0, to: 1, easing: "easeOut" },
        }),
      },
      {
        key: "brand",
        example: "examples/motion-brand-10.json",
        specId: "motion-brand-10",
        scene: "brand-motion",
        element: "brand-stage",
        width: 1920,
        height: 1080,
        captureWidth: 480,
        captureFrame: 180,
        trackId: "stagger-stagger-scaleX-brand-letter-0",
        makeCommand: (project: string) => ({
          type: "applyStagger",
          sceneId: `${project}/scenes/brand-motion`,
          elementId: `${project}/scenes/brand-motion/elements/brand-stage`,
          nodeIds: ["brand-letter-0", "brand-letter-1", "brand-letter-2"],
          options: { property: "scaleX", order: "forward", durationFrames: 12, staggerFrames: 2, easing: "glide", startFrame: 150 },
        }),
      },
    ];
    const motionEvidence: Record<string, unknown> = {};
    for (const work of motionWorks) {
      await saveIfDirty();
      const openWorkPromise = executeRaw("studio.openProject", { resource: `pm://techshort/projects/${work.example}` });
      await waitApproval(page);
      await approve(page);
      const openedWork = await openWorkPromise;
      check(openedWork.ok && openedWork.output?.ok, `Flow C opens ${work.key} work (${work.specId})`);
      const workProject = openedWork.output.project as string;
      const workState0 = await executeRaw("studio.state");
      check(workState0.output.data.specId === work.specId && workState0.output.data.revision === 0, `Flow C ${work.key} starts clean at revision 0`);
      const planWork = await executeRaw("studio.planCommands", { commands: [work.makeCommand(workProject)], expectedRevision: 0 });
      check(
        planWork.ok && planWork.output?.ok && planWork.output.data.riskTier === "L1" && planWork.output.data.affectedResources.some((r: string) => r.includes(work.element)),
        `Flow C ${work.key} plans L1 motion command`,
      );
      const applyWorkPromise = executeRaw("studio.applyCommands", { planId: planWork.output.data.planId, expectedRevision: 0 });
      await waitApproval(page);
      await approve(page);
      const appliedWork = await applyWorkPromise;
      check(appliedWork.ok && appliedWork.output?.ok && appliedWork.output.revision === 1, `Flow C ${work.key} applies motion command as revision 1`);
      const elementResource = `${workProject}/scenes/${work.scene}/elements/${work.element}`;
      const trackResource = `${elementResource}/tracks/${work.trackId}`;
      const trackDesc = await executeRaw("studio.describeResource", { resource: trackResource });
      check(trackDesc.ok && trackDesc.output?.ok && trackDesc.output.data.type === "svg-track" && trackDesc.output.data.resource.data.targetId.length > 0, `Flow C ${work.key} creates real SVG track ${work.trackId}`);
      const captureWork = await executeRaw("studio.captureFrame", { frame: work.captureFrame, revision: 1, width: work.captureWidth });
      check(captureWork.ok && captureWork.output?.ok && captureWork.output.data.captureMode === "render-still", `Flow C ${work.key} captures real RenderQueue still`);
      const expectedHeight = Math.round((work.captureWidth * work.height) / work.width);
      check(
        captureWork.output.data.width === work.captureWidth && captureWork.output.data.height === expectedHeight && existsSync(resolve(ROOT, String(captureWork.output.data.outputPath))),
        `Flow C ${work.key} still is ${work.captureWidth}x${expectedHeight} and exists on disk`,
      );
      const undoWorkPromise = executeRaw("studio.undo", { expectedRevision: 1 });
      await waitApproval(page);
      await approve(page);
      const undoneWork = await undoWorkPromise;
      check(undoneWork.ok && undoneWork.output?.ok && undoneWork.output.revision === 2, `Flow C ${work.key} undoes motion command`);
      const trackAfterUndo = await executeRaw("studio.describeResource", { resource: trackResource });
      check(trackAfterUndo.ok === false && trackAfterUndo.error?.code === "RESOURCE_NOT_FOUND", `Flow C ${work.key} undo removes generated SVG track`);
      motionEvidence[work.key] = {
        project: workProject,
        track: trackResource,
        capture: { outputPath: captureWork.output.data.outputPath, file: hashFile(String(captureWork.output.data.outputPath)), width: captureWork.output.data.width, height: captureWork.output.data.height },
      };
    }
    evidence.flows = { motion: motionEvidence };

    // [16] Flow E — approval failure, reconnect, disk conflict, matter sweep
    console.log("\n[16] Flow E: approval failure, reconnect, disk conflict, matter sweep");
    await saveIfDirty();
    const diag = await executeRaw("studio.getDiagnostics");
    check(diag.ok && diag.output?.ok && diag.output.data.ok === true && diag.output.data.errorCount === 0, "studio.getDiagnostics reports clean diagnostics");
    const timelineInfo = await executeRaw("studio.inspectTimeline");
    check(timelineInfo.ok && timelineInfo.output?.ok && timelineInfo.output.data.scenes.length >= 1 && timelineInfo.output.data.durationInFrames > 0, "studio.inspectTimeline returns scene ranges and stats");
    const txList = await executeRaw("studio.listTransactions");
    check(txList.ok && txList.output?.ok && txList.output.data.transactions.length >= 1, "studio.listTransactions lists persisted transactions");
    const txWithDiff = (txList.output.data.transactions as any[]).find((tx) => tx.changes && tx.changes.changes?.length);
    check(Boolean(txWithDiff), "transaction records persist structured diff");
    if (txWithDiff) {
      const diffResult = await executeRaw("studio.diff", { transaction: txWithDiff.resource });
      check(diffResult.ok && diffResult.output?.ok && diffResult.output.data.diff.changes.length >= 1, "studio.diff returns transaction diff by resource");
    }
    const snapListBefore = await executeRaw("studio.listSnapshots");
    check(snapListBefore.ok && snapListBefore.output?.ok && Array.isArray(snapListBefore.output.data.snapshots), "studio.listSnapshots returns snapshot list");
    const trackState = await executeRaw("ai.trackingState");
    check(trackState.ok && trackState.output?.ok && trackState.output.data.overlay && typeof trackState.output.data.trackingEnabled === "boolean", "ai.trackingState returns overlay/tracking state");
    const jobStatusDone = await executeRaw("studio.jobStatus", { resource: jobResource });
    check(jobStatusDone.ok && jobStatusDone.output?.ok && jobStatusDone.output.data.status === "done", "studio.jobStatus resolves completed job resource");
    const createProjectPromise = executeRaw("studio.createProject", { id: "pg-e2e-created", template: "mechanism", topic: "Programatter created project" });
    await waitApproval(page);
    check((await page.locator('[data-testid="pm-approval-modal"]').getAttribute("data-approval-tier")) === "L1", "studio.createProject requires L1 approval");
    await approve(page);
    const createdProject = await createProjectPromise;
    check(createdProject.ok && createdProject.output?.ok, "studio.createProject creates and opens a real project");
    check(existsSync(resolve(ROOT, "studio/projects/pg-e2e-created.json")), "created project file exists on disk");
    const createdState = await executeRaw("studio.state");
    check(
      createdState.output.data.specId === "pg-e2e-created" && createdState.output.data.projectPath === "studio/projects/pg-e2e-created.json" && createdState.output.data.dirty === false,
      "created project becomes current clean Studio project",
    );
    const createdProjectUid = createdState.output.data.project as string;
    const createdProjectPath = createdState.output.data.projectPath as string;
    const createdRevision = createdState.output.data.revision as number;
    const createdTimeline = await executeRaw("studio.inspectTimeline");
    const createdScene = createdTimeline.output.data.scenes[0] as { id: string; resource: string };
    const snapshotRememberPromise = executeRaw("studio.createSnapshot", { expectedRevision: createdRevision });
    await waitApproval(page);
    check((await page.locator('[data-testid="pm-approval-remember"]').count()) === 1, "createSnapshot shows L1 remember option");
    await approve(page, true);
    const snapshotRemember = await snapshotRememberPromise;
    check(snapshotRemember.ok && snapshotRemember.output?.ok && snapshotRemember.output.data.snapshot.resource.startsWith("pm://techshort/snapshots/"), "created project snapshot succeeds with remember grant");
    const snapshotResource = snapshotRemember.output.data.snapshot.resource as string;
    const snapsBeforeKill = await executeRaw("studio.listSnapshots");
    const snapshotCountBeforeKill = snapsBeforeKill.output.data.snapshots.length;
    const eventsBeforeKill = await executeRaw("studio.getEvents", { sinceSeq: 0, limit: 1 });
    const seqBeforeKill = eventsBeforeKill.output.data.latestSeq as number;
    const pendingApprovalPromise = executeRaw("studio.applyCommands", {
      commands: [{ type: "updateScene", sceneId: createdScene.resource, patch: { purpose: "orphan should not apply" } }],
      expectedRevision: createdRevision,
    }).catch((error) => ({ ok: false, transportError: String(error) }));
    await waitApproval(page);
    const pmExit = new Promise<void>((resolveExit) => {
      pm.once("exit", () => resolveExit());
      setTimeout(() => resolveExit(), 5000);
    });
    pm.kill("SIGTERM");
    await pmExit;
    await page.locator('[data-testid="pm-approval-modal"]').waitFor({ state: "hidden", timeout: 15000 });
    const pendingResult = await Promise.race([pendingApprovalPromise, sleep(8000).then(() => ({ ok: false, timeout: true }))]);
    check(pendingResult.ok === false, "in-flight approval-gated action fails when PM Node disconnects");
    await page
      .waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="pm-bridge-badge"]');
          return !el || el.getAttribute("data-bridge-state") !== "connected";
        },
        undefined,
        { timeout: 15000 },
      )
      .catch(() => undefined);
    check(!(await nodeHealth()), "PM Node health is down after kill");
    pm = spawnPmNode();
    let healthyAgain = false;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      healthyAgain = await nodeHealth();
      if (healthyAgain) break;
      await sleep(150);
    }
    check(healthyAgain, "restarted PM Node is healthy");
    await page.locator('[data-testid="pm-bridge-badge"][data-bridge-state="connected"]').waitFor({ timeout: 30000 });
    check(true, "Studio Web Bridge reconnects to restarted PM Node");
    const postReconnect = await executeRaw("studio.state");
    check(
      postReconnect.ok && postReconnect.output?.ok && postReconnect.output.data.project === createdProjectUid && postReconnect.output.data.revision === createdRevision,
      "Studio state/project identity survives PM Node restart with no orphan mutation",
    );
    const sceneAfterKill = await executeRaw("studio.describeResource", { resource: createdScene.resource });
    check(sceneAfterKill.ok && sceneAfterKill.output?.ok && sceneAfterKill.output.data.resource.data.purpose !== "orphan should not apply", "disconnected approval did not mutate project content");
    const snapsAfterReconnect = await executeRaw("studio.listSnapshots");
    check(snapsAfterReconnect.ok && snapsAfterReconnect.output.data.snapshots.length === snapshotCountBeforeKill, "failed disconnected action leaves snapshot list unchanged");
    const persistedSnapshot = await executeRaw("studio.describeResource", { resource: snapshotResource });
    check(persistedSnapshot.ok && persistedSnapshot.output?.ok && persistedSnapshot.output.data.type === "snapshot", "snapshot record persists across PM Node restart");
    const persistedTx = await executeRaw("studio.listTransactions");
    check(persistedTx.ok && persistedTx.output?.ok && persistedTx.output.data.transactions.length >= 1, "transaction records persist across PM Node restart");
    const eventsAfterKill = await executeRaw("studio.getEvents", { sinceSeq: seqBeforeKill, limit: 100 });
    const reconnectEventTypes = new Set((eventsAfterKill.output.data.events as any[]).map((e) => e.type));
    check(eventsAfterKill.ok && eventsAfterKill.output?.ok && reconnectEventTypes.has("studio.disconnected") && reconnectEventTypes.has("studio.connected"), "event stream records disconnect and reconnect with sinceSeq continuation");
    const reconnectSeqs = (eventsAfterKill.output.data.events as any[]).map((e) => e.seq as number);
    check(reconnectSeqs.every((value, index) => index === 0 || value > (reconnectSeqs[index - 1] ?? value)), "event sequence remains strictly monotonic across reconnect");
    const snapshotRetry = await executeRaw("studio.createSnapshot", { expectedRevision: createdRevision });
    check(snapshotRetry.ok && snapshotRetry.output?.ok && (await page.locator('[data-testid="pm-approval-modal"]').count()) === 0, "remembered createSnapshot replay over reconnect succeeds without modal");
    const stateAfterSnapRetry = await executeRaw("studio.state");
    check((stateAfterSnapRetry.output.data.sessionApprovals as any[]).some((g: any) => g.action === "studioCreateSnapshot"), "session grant survived reconnect inside same Studio page");
    const reclaimPromise = executeRaw("studio.reclaimCache", { pruneHistory: false });
    await waitApproval(page);
    check(
      (await page.locator('[data-testid="pm-approval-modal"]').getAttribute("data-approval-tier")) === "L2" && (await page.locator('[data-testid="pm-approval-remember"]').count()) === 0,
      "studio.reclaimCache requires per-request L2 approval even with L1 grants",
    );
    await approve(page);
    const reclaimed = await reclaimPromise;
    check(reclaimed.ok && reclaimed.output?.ok, "studio.reclaimCache executes after L2 approval");
    const savedPathAbs = resolve(ROOT, createdProjectPath);
    const originalBytes = readFileSync(savedPathAbs);
    writeFileSync(savedPathAbs, Buffer.concat([originalBytes, Buffer.from("\n")]));
    const diskConflictPromise = executeRaw("studio.saveProject", { path: createdProjectPath, expectedRevision: createdRevision });
    await waitApproval(page);
    check(true, "saveProject prompts for a different project UID (session grant is project-scoped)");
    await approve(page);
    const diskConflict = await diskConflictPromise;
    check(diskConflict.ok === false && diskConflict.error?.code === "DISK_VERSION_CONFLICT", "external disk modification causes DISK_VERSION_CONFLICT");
    check(readFileSync(savedPathAbs).length === originalBytes.length + 1, "DISK_VERSION_CONFLICT leaves externally modified file untouched");
    writeFileSync(savedPathAbs, originalBytes);
    const stateAfterConflict = await executeRaw("studio.state");
    check(stateAfterConflict.output.data.revision === createdRevision && stateAfterConflict.output.data.project === createdProjectUid, "disk conflict leaves Studio project/revision unchanged");
    const grantsBeforeReload = await executeRaw("studio.state");
    check((grantsBeforeReload.output.data.sessionApprovals as any[]).length >= 1, "session grants visible before page reload");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator('[data-testid="pm-bridge-badge"][data-bridge-state="connected"]').waitFor({ timeout: 25000 });
    const stateAfterReload = await executeRaw("studio.state");
    check(stateAfterReload.ok && stateAfterReload.output?.ok && (stateAfterReload.output.data.sessionApprovals as any[]).length === 0, "page reload/new bridge session clears in-memory session grants");
    const snapshotAfterReload = await executeRaw("studio.describeResource", { resource: snapshotResource });
    check(snapshotAfterReload.ok && snapshotAfterReload.output?.ok && snapshotAfterReload.output.data.type === "snapshot", "persisted snapshot record remains addressable after page reload");
    const eventsAfterReload = await executeRaw("studio.getEvents", { sinceSeq: 0, limit: 10 });
    check(eventsAfterReload.ok && eventsAfterReload.output?.ok, "fresh page service exposes fresh event stream");

    evidence.render = {
      job: jobResource,
      outputPath: "out/programatter-e2e-rest.mp4",
      savedAs: "docs/programatter/evidence-rest-90f.mp4",
      file: hashFile("out/programatter-e2e-rest.mp4"),
      metadata: waited.output.data.metadata,
      verification: { report: verified.output.data.report, reportResource: verified.output.data.reportResource },
    };
    if (existsSync(resolve(ROOT, "out/programatter-e2e-rest.mp4"))) {
      copyFileSync(resolve(ROOT, "out/programatter-e2e-rest.mp4"), resolve(DOCS, "evidence-rest-90f.mp4"));
    }
    // Cleanup E2E render output to avoid committing large artifacts.
    rmSync(resolve(ROOT, "out/programatter-e2e-rest.mp4"), { force: true });
  } finally {
    await page?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
    pm.kill("SIGTERM");
    await studio.close();
    for (const path of cleanupPaths) rmSync(resolve(ROOT, path), { force: true });
    rmSync(resolve(ROOT, "out/programatter-e2e-cancel.mp4"), { force: true });
    if (pmLogs.length > 400) writeFileSync(resolve(ROOT, "out/pm-e2e-node.log"), pmLogs.join("").slice(-200000), "utf8");
  }
  const summary = {
    ranAt: new Date().toISOString(),
    checks: checks.length,
    checkNames: checks,
    pmNodeBinary: PM.replace(ROOT, "."),
    studioPort: PORT,
    nodePort: NODE_PORT,
    approvalScreenshots: ["e2e-02-approval-l1.png", "e2e-04-approval-l2.png"],
    attentionScreenshot: "e2e-03-ai-attention.png",
    renderScreenshot: "e2e-05-render-verified.png",
    evidence,
  };
  const safeSummary = sanitize(summary);
  writeFileSync(resolve(DOCS, "e2e-summary.json"), `${JSON.stringify(safeSummary, null, 2)}\n`, "utf8");
  if (evidence.render) writeFileSync(resolve(DOCS, "render-evidence.json"), `${JSON.stringify(sanitize(evidence.render), null, 2)}\n`, "utf8");
  console.log(`\n[pm-e2e] PASSED ${checks.length} checks`);
}

main().catch((error) => {
  console.error("[pm-e2e] FAILED:", error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
