/**
 * Real Android APK E2E for TechShort Studio Mobile.
 *
 * Requires a connected, unlocked Android device/emulator with the debug APK
 * installed (`adb install -r android/build/techshort-studio-mobile.apk`).
 * It clears the app's local data by default (pass --keep-data to skip),
 * launches the Activity, connects to the WebView via Chrome DevTools Protocol,
 * drives the embedded PM Node AAR over `adb forward` HTTP and verifies:
 *   - embedded node starts with all 54 Android Pack matters (41 bridge app +
 *     13 AAR native) and the 41 Studio Web Bridge actions
 *   - AAR native WebView/DOM/UI/annotation actions and native approval dialog
 *   - offline Studio open/plan/apply/undo/save/reload via the real WebView UI
 *   - real offline still/video/preview/thumbnail/verify rendering through the
 *     native WebView + PixelCopy + MediaCodec/MediaMuxer + MediaExtractor path,
 *     including shell-equivalent matters, cancel, and 16:9 landscape capture
 *
 * Usage:
 *   ANDROID_SERIAL=... npm run android:device-e2e
 *   npm run android:device-e2e -- --keep-data
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const PACKAGE = "com.techshort.studio";
const ACTIVITY = `${PACKAGE}/.MobileStudioActivity`;
const ROOT = resolve(".");
const EVIDENCE_DIR = resolve(ROOT, "docs/mobile/evidence");
const KEEP_DATA = process.argv.includes("--keep-data");

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function resolveSerial() {
  if (process.env.ANDROID_SERIAL) return process.env.ANDROID_SERIAL;
  const listed = execFileSync("adb", ["devices"], { encoding: "utf8" })
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts[1] === "device");
  if (listed.length === 0) throw new Error("no adb device online; set ANDROID_SERIAL");
  return listed[0][0];
}

const SERIAL = resolveSerial();
function adb(args, options = {}) {
  const result = spawnSync("adb", ["-s", SERIAL, ...args], { encoding: "utf8", ...options });
  if (result.status !== 0 && !options.allowFail) {
    throw new Error(`adb ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
  }
  return (result.stdout || "").trim();
}
function adbBuffer(args) {
  return execFileSync("adb", ["-s", SERIAL, ...args], { maxBuffer: 24 * 1024 * 1024 });
}
function screenshot(name) {
  const png = adbBuffer(["exec-out", "screencap", "-p"]);
  if (png[0] !== 0x89 || png[1] !== 0x50 || png[2] !== 0x4e || png[3] !== 0x47) throw new Error(`invalid PNG for ${name}`);
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  writeFileSync(resolve(EVIDENCE_DIR, name), png);
}

const checks = [];
function check(value, message) {
  if (!value) throw new Error(`CHECK FAILED: ${message}`);
  checks.push(message);
  console.log(`  ✓ ${message}`);
}

async function main() {
  adb(["shell", "input", "keyevent", "KEYCODE_WAKEUP"], { allowFail: true });
  if (!KEEP_DATA) adb(["shell", "pm", "clear", PACKAGE]);
  adb(["shell", "am", "force-stop", PACKAGE], { allowFail: true });
  adb(["logcat", "-c"], { allowFail: true });
  adb(["shell", "am", "start", "-n", ACTIVITY]);

  let nodePort = 0;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    await sleep(300);
    const logs = adb(["logcat", "-d", "-s", "PmTechShort:I"], { allowFail: true });
    const match = logs.match(/pm-node 0\.1\.0 started endpoint=http:\/\/127\.0\.0\.1:(\d+)/);
    if (match) {
      nodePort = Number(match[1]);
      break;
    }
  }
  if (!nodePort) throw new Error("embedded pm-node endpoint not found in logcat");
  const pid = adb(["shell", "pidof", PACKAGE]);
  let tokenMatch = null;
  let prefs = "";
  for (let attempt = 0; attempt < 40 && !tokenMatch; attempt += 1) {
    prefs = adb(["shell", "run-as", PACKAGE, "cat", "shared_prefs/techshort_mobile.xml"], { allowFail: true });
    tokenMatch = prefs.match(/tsm-[a-z0-9]+/);
    if (!tokenMatch) await sleep(250);
  }
  if (!tokenMatch) throw new Error(`pm token not found in app shared_prefs: ${prefs}`);
  const token = tokenMatch[0];
  console.log(`[android-e2e] pid=${pid} nodePort=${nodePort} token=${token.slice(0, 8)}…`);

  const HOST_PORT = Number(process.env.ANDROID_E2E_PORT ?? 18797);
  const CDP_PORT = Number(process.env.ANDROID_E2E_CDP_PORT ?? 9222);
  adb(["forward", `tcp:${HOST_PORT}`, `tcp:${nodePort}`]);
  adb(["forward", `tcp:${CDP_PORT}`, `localabstract:webview_devtools_remote_${pid}`]);
  const NODE = `http://127.0.0.1:${HOST_PORT}`;

  async function executeRaw(matter, args = {}) {
    const response = await fetch(`${NODE}/v1/execute`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ apiVersion: "pm.exec/v1", matter, args }),
    });
    return await response.json();
  }

  let bridgeReady = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await sleep(250);
    const response = await fetch(`${NODE}/v1/web/bridge/sessions`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
    if (response && response.ok) {
      const body = await response.json();
      if (body.count > 0 && body.sessions[0]?.actions?.length === 41) {
        bridgeReady = true;
        break;
      }
    }
  }
  check(bridgeReady, "Studio WebView connected to embedded PM Node AAR with 41 app actions");

  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
  const page = browser.contexts()[0].pages()[0];
  const errors = [];
  page.on("pageerror", (error) => errors.push(`PAGEERROR ${error.stack || error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`CONSOLE ${message.text()}`);
  });
  page.on("dialog", async (dialog) => {
    await dialog.accept().catch(() => undefined);
  });
  await page.locator('[data-testid="project-card"]').first().waitFor({ timeout: 20000 });

  // 1. Native AAR evidence
  const dev = await executeRaw("android.deviceInfo");
  check(dev.ok && typeof dev.output?.model === "string" && dev.output.model.length > 0 && dev.output?.sdkInt >= 28, "AAR native android.deviceInfo returns device model/API");
  const status1 = await executeRaw("android.status");
  check(status1.ok && status1.output?.running === true && status1.output?.packName === "techshort-engine", "AAR native android.status reports embedded node + pack");
  check(
    status1.output?.registeredActions?.includes("webRead") && status1.output?.registeredActions?.includes("setTitle") && status1.output?.registeredActions?.includes("annotationDraw"),
    "AAR native action registry includes WebView/UI/annotation handlers",
  );
  check(status1.output?.overlay?.zOrder?.annotation === 10 && status1.output?.overlay?.zOrder?.takeover === 20, "AAR PmAnnotationController attached with z-order 10/20/30");

  // 2. Web Bridge and capabilities (all 54 Android Pack matters are executable app actions)
  const caps = await executeRaw("studio.capabilities");
  check(caps.ok && caps.output?.data?.matterCount === 54 && caps.output?.data?.commandCount === 40, "Studio capabilities via embedded PM Node AAR (54 matters / 40 commands)");
  check(caps.output?.data?.studio?.connected === true && caps.output?.data?.studio?.actions?.length === 41, "Studio service reports connected with 41 app actions");
  const capMatters = caps.output?.data?.matters ?? [];
  check(
    capMatters.length === 54 && capMatters.every((item) => item.kind === "app" && item.available === true),
    "all 54 Android Pack matters are available app actions (no Node shell matters)",
  );
  check(
    ["video.preflight", "video.validate", "video.designLint", "video.avReport", "studio.listCommands"].every((id) => capMatters.some((item) => item.id === id && item.kind === "app")),
    "5 desktop shell matters are rewritten to Android Web Bridge app actions",
  );
  const state0 = await executeRaw("studio.state");
  check(state0.ok && state0.output?.data?.booted === true, "studio.state executes AAR -> WebView bridge");
  const webRead = await executeRaw("web.read");
  check(webRead.ok && webRead.output?.title === "TechShort Studio Mobile", "AAR PmWebViewAction web.read reads Studio WebView document");
  check(String(webRead.output?.text || "").includes("code-execution"), "web.read sees bundled offline project list");

  // 3. Offline Studio UI flow
  await page.locator('[data-testid="project-card"][data-project-path="examples/rest-api.json"]').click();
  await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible", timeout: 30000 });
  check((await page.locator(".topbar-project .project-name").innerText()) === "rest-api", "mobile Studio opens rest-api project in WebView");
  const state1 = await executeRaw("studio.state");
  check(state1.output?.data?.specId === "rest-api" && state1.output?.data?.revision === 0, "studio.state reflects opened project at revision 0");
  const project = state1.output.data.project;
  check(String(project).startsWith("pm://techshort/projects/proj_"), "stable project UID issued by mobile persistence layer");
  screenshot("device-studio.png");

  const sceneUri = `${project}/scenes/hook`;
  const actionUri = `${sceneUri}/actions/hook-click`;
  await executeRaw("ai.tracking", { enabled: true });
  await executeRaw("studio.seek", { frame: 12, view: "workspace" });
  await executeRaw("studio.select", { resource: sceneUri });
  const focus = await executeRaw("ai.focus", { resource: actionUri, label: "hook-click", reveal: true });
  check(focus.ok && focus.output?.data?.bounds?.w > 0, "ai.focus locates action DOM and returns non-zero bounds");
  check((await page.locator("#pm-web-overlay-1, [data-pm-overlay=root]").count()) > 0, "PM Web Overlay mounted inside Android WebView");
  const annotate = await executeRaw("ai.annotate", { status: "Android AAR", resource: actionUri, label: "hook-click" });
  check(annotate.ok && annotate.output?.data?.annotationCount >= 1, "ai.annotate executed through Android WebView bridge");
  check((await page.locator("[data-pm-overlay=annotation]").innerHTML()).includes("data-pm-annotation-id"), "AI annotation rendered in Android WebView DOM");
  await executeRaw("ai.clear");
  const stateAfterClear = await executeRaw("studio.state");
  check(stateAfterClear.output?.data?.revision === 0, "AI annotations do not bump project revision");

  // 4. Plan -> Studio approval modal -> apply -> undo
  const plan = await executeRaw("studio.planCommands", {
    commands: [{ type: "moveAction", sceneId: sceneUri, actionId: actionUri, atFrame: 20 }],
  });
  check(plan.ok && plan.output?.data?.validationPassed === true && plan.output?.data?.riskTier === "L1", "studio.planCommands works offline in APK");
  const applyPromise = executeRaw("studio.applyCommands", { planId: plan.output.data.planId, expectedRevision: 0 });
  await page.locator('[data-testid="pm-approval-modal"][data-approval-tier="L1"]').waitFor({ state: "visible", timeout: 15000 });
  check((await page.locator('[data-testid="pm-approval-source"]').innerText()).includes("PM Node"), "L1 approval modal rendered inside Android WebView");
  await page.locator('[data-testid="pm-approval-allow"]').click();
  const applied = await applyPromise;
  check(applied.ok && applied.output?.ok && applied.output?.revision === 1, "applyCommands commits through WebView approval");
  const actionDesc = await executeRaw("studio.describeResource", { resource: actionUri });
  check(actionDesc.output?.data?.resource?.data?.atFrame === 20, "real action updated to atFrame 20 in mobile StudioStore");
  const undoPromise = executeRaw("studio.undo", { expectedRevision: 1 });
  await page.locator('[data-testid="pm-approval-modal"]').waitFor({ state: "visible", timeout: 15000 });
  await page.locator('[data-testid="pm-approval-allow"]').click();
  const undone = await undoPromise;
  check(undone.ok && undone.output?.revision === 2, "studio.undo commits through WebView approval");
  const actionAfterUndo = await executeRaw("studio.describeResource", { resource: actionUri });
  check(actionAfterUndo.output?.data?.resource?.data?.atFrame !== 20, "undo restores action frame");

  // 5. Save as local project, reload WebView, reopen persisted project
  const savePath = "studio/projects/mobile-e2e.json";
  const savePromise = executeRaw("studio.saveProject", { path: savePath, expectedRevision: 2 });
  await page.locator('[data-testid="pm-approval-modal"]').waitFor({ state: "visible", timeout: 15000 });
  await page.locator('[data-testid="pm-approval-allow"]').click();
  const saved = await savePromise;
  check(saved.ok && saved.output?.ok, "studio.saveProject persists project in localStorage");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator('[data-testid="pm-bridge-badge"][data-bridge-state="connected"]').waitFor({ timeout: 20000 });
  check((await page.locator('[data-testid="project-card"]').count()) >= 22, "bundled + saved projects persist after WebView reload");
  await page.locator(`[data-testid="project-card"][data-project-path="${savePath}"]`).click();
  await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible", timeout: 30000 });
  check((await page.locator(".topbar-project .project-name").innerText()) === "rest-api", "saved offline project reopens after reload");
  const restRevision = (await executeRaw("studio.state")).output?.data?.revision;
  check(typeof restRevision === "number", `reopened project reports revision (${restRevision})`);

  // 6. Native approval dialog + AAR PmUiAction
  async function execWithNativeApproval(matter, args, decision = "允许") {
    const promise = executeRaw(matter, args);
    let tapped = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await sleep(350);
      adb(["shell", "uiautomator", "dump", "/sdcard/window.xml"], { allowFail: true });
      const xml = adb(["shell", "cat", "/sdcard/window.xml"], { allowFail: true });
      if (xml.includes("PM Node 审批请求") && xml.includes(decision)) {
        if (matter === "app.setTitle" && decision === "允许") screenshot("device-native-approval.png");
        const match = xml.match(new RegExp(`text="${decision}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`));
        if (match) {
          const x = (Number(match[1]) + Number(match[3])) >> 1;
          const y = (Number(match[2]) + Number(match[4])) >> 1;
          adb(["shell", "input", "tap", String(x), String(y)]);
          tapped = true;
          break;
        }
      }
    }
    check(tapped, `native approval dialog shown for ${matter}`);
    return await promise;
  }
  const titleResult = await execWithNativeApproval("app.setTitle", { text: "TechShort Studio Mobile" });
  check(
    titleResult.ok && titleResult.output?.title === "TechShort Studio Mobile" && titleResult.output?.appliedOnUiThread === true,
    "AAR PmUiAction setTitle ran on Android UI thread after native approval",
  );
  const status2 = await executeRaw("android.status");
  check(status2.output?.nativeTitle === "TechShort Studio Mobile", "native header title updated in running Activity");
  const deniedTitle = await execWithNativeApproval("app.setTitle", { text: "DENIED" }, "拒绝");
  check(deniedTitle.ok === false && deniedTitle.error?.code === "approval_denied", "native approval denial returns approval_denied");
  const status3 = await executeRaw("android.status");
  check(status3.output?.nativeTitle === "TechShort Studio Mobile", "denied native action leaves header title unchanged");

  // 7. AAR PmWebViewAction click with native approval + READY render preflight
  const clickResult = await execWithNativeApproval("web.click", { selector: '.view-tabs [role="tab"]:nth-of-type(4)' });
  check(clickResult.ok && clickResult.output?.clicked === true, "AAR PmWebViewAction web.click executed on Studio WebView");
  await page.locator('[data-testid="render-preflight"]').waitFor({ state: "visible", timeout: 10000 });
  const preflightText = await page.locator('[data-testid="render-preflight"]').innerText();
  check(preflightText.includes("READY") && preflightText.includes("WebView + PixelCopy + MediaCodec"), "render center shows READY Android native renderer preflight");

  // 8. Mobile shell matters + real offline rendering/verification
  async function execWithWebApproval(matter, args) {
    const promise = executeRaw(matter, args);
    await page.locator('[data-testid="pm-approval-modal"]').waitFor({ state: "visible", timeout: 15000 });
    await page.locator('[data-testid="pm-approval-allow"]').click();
    return await promise;
  }
  async function waitTerminal(jobId, timeoutMs = 180000) {
    const started = performance.now();
    while (performance.now() - started < timeoutMs) {
      const waited = await executeRaw("studio.waitForJob", { jobId, timeoutMs: 5000 });
      const status = waited.output?.data?.status;
      if (status && ["done", "failed", "cancelled"].includes(status)) return waited.output.data;
      await sleep(600);
    }
    throw new Error(`job ${jobId} did not finish within ${timeoutMs}ms`);
  }
  async function fetchMobileFile(relPath) {
    return await page.evaluate(async (path) => {
      const res = await fetch(`/mobile-files/${path.split("/").map(encodeURIComponent).join("/")}`, { cache: "no-store" });
      const bytes = new Uint8Array(await res.arrayBuffer());
      return { status: res.status, bytes: bytes.length, head: Array.from(bytes.slice(0, 32)), type: res.headers.get("content-type") };
    }, relPath);
  }
  const mobilePreflight = await executeRaw("video.preflight", { resource: "pm://techshort/projects/examples/rest-api.json" });
  check(mobilePreflight.ok && mobilePreflight.output.data.status === "READY", "video.preflight executes offline and reports READY");
  const mobileValidate = await executeRaw("video.validate", { resource: "pm://techshort/projects/examples/rest-api.json" });
  check(mobileValidate.ok && mobileValidate.output.data.validationPassed === true && mobileValidate.output.data.durationInFrames === 1080, "video.validate executes offline (1080 frames rest-api)");
  const aliasRejected = await executeRaw("video.validate", { resource: "pm://techshort/projects/@current" });
  check(aliasRejected.ok === false && aliasRejected.error.code === "RESOURCE_ALIAS_UNRESOLVED", "video.validate rejects unresolved @current alias");
  const mobileLint = await executeRaw("video.designLint", { resource: "pm://techshort/projects/examples/rest-api.json", maxWarnings: 99 });
  check(mobileLint.ok && typeof mobileLint.output.data.errors === "number" && mobileLint.output.data.errors === 0, "video.designLint executes offline");
  const mobileCommands = await executeRaw("studio.listCommands", { limit: 5, includeSchema: true, includeExamples: false });
  check(mobileCommands.ok && mobileCommands.output.data.total === 40 && mobileCommands.output.data.count === 5 && mobileCommands.output.data.commands.every((cmd) => cmd.inputSchema), "studio.listCommands executes offline with schemas/pagination");

  const capture = await executeRaw("studio.captureFrame", { frame: 12 });
  check(capture.ok && capture.output?.data?.width === 1080 && capture.output?.data?.height === 1920, "studio.captureFrame renders a real 1080×1920 still");
  const captureFile = await fetchMobileFile(capture.output.data.outputPath);
  check(captureFile.status === 200 && captureFile.bytes > 20000 && captureFile.head[0] === 137 && captureFile.head[1] === 80 && captureFile.head[2] === 78 && captureFile.head[3] === 71, "captured still is a real PNG served from native storage");

  // Storyboard thumbnails via real UI
  await page.locator('.view-tabs [role="tab"]').filter({ hasText: /分镜|Storyboard/ }).first().click();
  await page.locator(".scene-cards").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("button", { hasText: /生成场景缩略图|Generate thumbnails/ }).click();
  await page.waitForFunction(() => document.querySelectorAll(".scene-thumb img").length === 7, undefined, { timeout: 120000 });
  const thumbInfo = await page.locator(".scene-thumb img").evaluateAll((imgs) => imgs.map((img) => ({ w: img.naturalWidth, h: img.naturalHeight, src: img.src })));
  check(thumbInfo.length === 7 && thumbInfo.every((item) => item.w === 1080 && item.h === 1920 && item.src.includes("/mobile-files/studio/cache/thumbs/")), "7 storyboard thumbnails rendered natively to PNG and served in WebView");
  screenshot("device-render-thumbnails.png");

  // Video render 15 frames (0.5s) with audio + verify
  const renderResp = await execWithWebApproval("studio.render", {
    expectedRevision: restRevision,
    request: { mode: "video", outputPath: "out/android-e2e-clip.mp4", from: 0, to: 15, crf: 24, scale: 1, loudnorm: true },
  });
  check(renderResp.ok && renderResp.output?.data?.jobId, "studio.render queues a native H.264/AAC job");
  const renderJob = await waitTerminal(renderResp.output.data.jobId);
  check(
    renderJob.status === "done" &&
      renderJob.metadata?.width === 1080 &&
      renderJob.metadata?.height === 1920 &&
      renderJob.metadata?.fps === 30 &&
      renderJob.metadata?.nbFrames === 15 &&
      renderJob.metadata?.videoCodec === "h264" &&
      renderJob.metadata?.audioCodec === "aac" &&
      renderJob.metadata?.sampleRate === 48000,
    "native MediaCodec render produces 1080×1920 30fps 15-frame H.264 + AAC MP4",
  );
  const clipFile = await fetchMobileFile("out/android-e2e-clip.mp4");
  check(clipFile.status === 200 && clipFile.bytes > 20000 && String.fromCharCode(...clipFile.head.slice(4, 8)) === "ftyp", "rendered MP4 is served from native storage with valid ftyp header");
  const verifyResp = await executeRaw("studio.verifyJob", { jobId: renderResp.output.data.jobId });
  check(
    verifyResp.ok && verifyResp.output?.data?.ok === true && verifyResp.output.data.report.checks.every((item) => item.ok) && verifyResp.output.data.report.sync?.ok === true,
    `studio.verifyJob decodes MP4 audio and passes ${verifyResp.output?.data?.report?.checks?.length ?? 0} probe/loudness/sync checks`,
  );
  const avResp = await executeRaw("video.avReport", {
    videoResource: `pm://techshort/jobs/${renderResp.output.data.jobId}`,
    specResource: "pm://techshort/projects/examples/rest-api.json",
  });
  check(avResp.ok && avResp.output?.ok === true && avResp.output.data.report.ok === true, "video.avReport executes offline against job resource and stored spec");

  // Muted preview export (360×640, 6 frames) + verify
  const previewResp = await execWithWebApproval("studio.preview", {
    expectedRevision: restRevision,
    options: { durationFrames: 6, width: 360, height: 640, mute: true, hideCaptions: true },
  });
  check(previewResp.ok && previewResp.output?.data?.jobId, "studio.preview creates standalone preview project and queues job");
  const previewJob = await waitTerminal(previewResp.output.data.jobId);
  check(
    previewJob.status === "done" &&
      previewJob.metadata?.width === 360 &&
      previewJob.metadata?.height === 640 &&
      previewJob.metadata?.nbFrames === 6 &&
      previewJob.metadata?.audioCodec === null,
    "muted preview renders 360×640 6-frame H.264 without audio track",
  );
  const previewVerify = await executeRaw("studio.verifyJob", { jobId: previewResp.output.data.jobId });
  check(previewVerify.ok && previewVerify.output?.data?.ok === true, "muted preview verification passes (resolution/frames/duration/silent audio)");
  const previewAv = await executeRaw("video.avReport", {
    videoResource: previewJob.output,
    specResource: previewResp.output.data.previewProject,
  });
  check(previewAv.ok && previewAv.output?.ok === true, "video.avReport verifies preview file with preview project spec");

  // Cancel a longer native render job
  const longResp = await execWithWebApproval("studio.render", {
    expectedRevision: restRevision,
    request: { mode: "video", outputPath: "out/android-e2e-cancel.mp4", from: 0, to: 180, crf: 26, scale: 1, loudnorm: false },
  });
  check(longResp.ok && longResp.output?.data?.jobId, "long native render job queued for cancellation test");
  const cancelResp = await execWithWebApproval("studio.cancelJob", { jobId: longResp.output.data.jobId });
  check(cancelResp.ok, "studio.cancelJob accepted through WebView approval");
  const cancelledJob = await waitTerminal(longResp.output.data.jobId);
  check(cancelledJob.status === "cancelled", `native render canceled cleanly (status=${cancelledJob.status})`);
  const cancelledFile = await fetchMobileFile("out/android-e2e-cancel.mp4");
  check(cancelledFile.status === 404, "cancelled native render leaves no output file");

  // 2× scale tiled capture (2160×3840 still + 2-frame video) exceeds screen and stitches tiles
  const capture2x = await executeRaw("studio.captureFrame", { frame: 12, scale: 2 });
  check(capture2x.ok && capture2x.output?.data?.width === 2160 && capture2x.output?.data?.height === 3840 && capture2x.output?.data?.scale === 2, "studio.captureFrame scale=2 renders tiled 2160×3840 still");
  const still2x = await fetchMobileFile(capture2x.output.data.outputPath);
  const pngW2x = ((still2x.head[16] << 24) | (still2x.head[17] << 16) | (still2x.head[18] << 8) | still2x.head[19]) >>> 0;
  const pngH2x = ((still2x.head[20] << 24) | (still2x.head[21] << 16) | (still2x.head[22] << 8) | still2x.head[23]) >>> 0;
  check(still2x.status === 200 && pngW2x === 2160 && pngH2x === 3840 && still2x.bytes > 100000, "2× PNG file has real 2160×3840 IHDR dimensions");
  const render2x = await execWithWebApproval("studio.render", {
    expectedRevision: restRevision,
    request: { mode: "video", outputPath: "out/android-e2e-2x.mp4", from: 0, to: 2, crf: 28, scale: 2, loudnorm: false },
  });
  check(render2x.ok && render2x.output?.data?.jobId, "2× scale native video job queued");
  const job2x = await waitTerminal(render2x.output.data.jobId);
  check(
    job2x.status === "done" && job2x.metadata?.width === 2160 && job2x.metadata?.height === 3840 && job2x.metadata?.nbFrames === 2,
    "2× scale tiled H.264 video renders 2160×3840 2 frames",
  );
  const verify2x = await executeRaw("studio.verifyJob", { jobId: render2x.output.data.jobId });
  const resolution2x = verify2x.output?.data?.report?.checks?.find((item) => item.id === "resolution");
  check(
    verify2x.ok && resolution2x?.ok === true && String(resolution2x?.detail ?? "").includes("2160×3840"),
    "studio.verifyJob validates scaled output dimensions (2160×3840) instead of base timeline size",
  );
  const snapshotMarkers = adb(
    ["shell", "run-as", PACKAGE, "find", "files/mobile-fs/studio/renders/assets", "-name", ".snapshot-ok"],
    { allowFail: true },
  );
  check(
    snapshotMarkers.split("\n").filter((line) => line.trim().endsWith(".snapshot-ok")).length >= 1,
    "native render jobs freeze content-addressed asset snapshots under mobile-fs",
  );
  const snapshotManifest = adb(
    ["shell", "run-as", PACKAGE, "find", "files/mobile-fs/studio/renders/assets", "-name", "manifest.json"],
    { allowFail: true },
  )
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.endsWith("manifest.json"));
  let snapshotReadOk = false;
  if (snapshotManifest) {
    const rel = snapshotManifest.replace(/^files\/mobile-fs\//, "");
    const encoded = await page.evaluate(
      (path) =>
        window.TechShortNative && typeof window.TechShortNative.readFileBase64 === "function"
          ? window.TechShortNative.readFileBase64(path)
          : null,
      rel,
    );
    if (typeof encoded === "string" && encoded.length > 20) {
      try {
        const parsed = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
        snapshotReadOk = Boolean(parsed && Array.isArray(parsed.files) && parsed.files.length >= 1);
      } catch {
        snapshotReadOk = false;
      }
    }
  }
  check(snapshotReadOk, "TechShortNative.readFileBase64 returns a valid snapshot manifest for retry verification");

  // 16:9 landscape still + video capture (device rotates temporarily and restores)
  await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
  await page.locator('.left-panel [role="tab"]').filter({ hasText: /项目|Projects/ }).first().click();
  const storyCard = page.locator('[data-testid="project-card"][data-project-path="examples/data-story.json"]');
  await storyCard.scrollIntoViewIfNeeded();
  await storyCard.click();
  await page.locator('[data-testid="player-frame"]').waitFor({ state: "visible", timeout: 30000 });
  const storyRevision = (await executeRaw("studio.state")).output?.data?.revision ?? 0;
  const landscapeStill = await executeRaw("studio.captureFrame", { frame: 12 });
  check(landscapeStill.ok && landscapeStill.output?.data?.width === 1920 && landscapeStill.output?.data?.height === 1080, "studio.captureFrame handles 1920×1080 landscape composition");
  const landscapeBytes = await fetchMobileFile(landscapeStill.output.data.outputPath);
  check(landscapeBytes.status === 200 && landscapeBytes.bytes > 20000, "landscape still PNG served from native storage");
  const landscapeRender = await execWithWebApproval("studio.render", {
    expectedRevision: storyRevision,
    request: { mode: "video", outputPath: "out/android-e2e-landscape.mp4", from: 0, to: 8, crf: 28, scale: 1, loudnorm: false },
  });
  check(landscapeRender.ok && landscapeRender.output?.data?.jobId, "landscape 16:9 native video job queued");
  const landscapeJob = await waitTerminal(landscapeRender.output.data.jobId);
  check(
    landscapeJob.status === "done" && landscapeJob.metadata?.width === 1920 && landscapeJob.metadata?.height === 1080 && landscapeJob.metadata?.nbFrames === 8,
    "landscape H.264 video renders 1920×1080 8 frames via temporary orientation capture",
  );
  await sleep(600);
  await page.locator('.view-tabs [role="tab"]').filter({ hasText: /工作区|Workspace/ }).first().click();
  await page.locator('[data-testid="project-card"]').first().waitFor({ state: "visible", timeout: 15000 });

  // 9. Native annotation overlay via AAR
  const nativeAnnotate = await executeRaw("ui.annotate", { text: "TechShort AAR 原生标注", takeover: false });
  check(nativeAnnotate.ok && nativeAnnotate.output?.annotationCount >= 2, "AAR PmAnnotationController draws native annotation overlay");
  await sleep(500);
  screenshot("device-native-annotation.png");
  const nativeClear = await executeRaw("ui.clear");
  check(nativeClear.ok && nativeClear.output?.annotationCount === 0, "AAR ui.clear clears native overlay");

  // 10. File chooser upload (SVG import + native persistence) and download bridge
  adb(["push", resolve(ROOT, "docs/mobile/fixtures/upload-fixture.svg"), "/sdcard/Download/techshort-upload.svg"]);
  adb(["shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", "file:///sdcard/Download/techshort-upload.svg"], { allowFail: true });
  await page.locator('.left-panel [role="tab"]').filter({ hasText: /素材|Assets/ }).first().click();
  await page.locator('.left-panel button[title*="导入本地素材"]').click();
  let picked = false;
  for (let attempt = 0; attempt < 30 && !picked; attempt += 1) {
    await sleep(350);
    adb(["shell", "uiautomator", "dump", "/sdcard/window.xml"], { allowFail: true });
    const xml = adb(["shell", "cat", "/sdcard/window.xml"], { allowFail: true });
    if (!xml.includes("techshort-upload.svg")) continue;
    const fileMatch = xml.match(/text="techshort-upload\.svg"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    if (!fileMatch) continue;
    adb(["shell", "input", "tap", String((Number(fileMatch[1]) + Number(fileMatch[3])) >> 1), String((Number(fileMatch[2]) + Number(fileMatch[4])) >> 1)]);
    await sleep(500);
    adb(["shell", "uiautomator", "dump", "/sdcard/window.xml"], { allowFail: true });
    const confirmXml = adb(["shell", "cat", "/sdcard/window.xml"], { allowFail: true });
    const confirmMatch = confirmXml.match(/text="确定"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    if (confirmMatch) {
      adb(["shell", "input", "tap", String((Number(confirmMatch[1]) + Number(confirmMatch[3])) >> 1), String((Number(confirmMatch[2]) + Number(confirmMatch[4])) >> 1)]);
    }
    picked = true;
  }
  check(picked, "Android document picker returned the SVG file to WebView file input");
  await page.waitForFunction(() => document.querySelector(".left-panel")?.innerText.includes("techshort-upload.svg"), undefined, { timeout: 15000 });
  const uploadedXml = adb(["shell", "run-as", PACKAGE, "ls", "-l", "files/mobile-fs/public/assets/uploads/techshort-upload.svg"], { allowFail: true });
  check(uploadedXml.includes("techshort-upload.svg") && uploadedXml.length > 10, "uploaded SVG persisted in native mobile-fs storage");
  const stateAfterUpload = await executeRaw("studio.state");
  check(stateAfterUpload.output?.data?.dirty === true, "SVG upload imported an editable SVG element into the current project");
  adb(["shell", "rm", "-f", "/sdcard/Download/TechShortStudio/techshort-e2e-download.txt"], { allowFail: true });
  const blobClick = await page.evaluate(async () => {
    const blob = new Blob(["hello techshort download\n"], { type: "text/plain" });
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = "techshort-e2e-download.txt";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 900));
    return "clicked";
  });
  check(blobClick === "clicked", "blob download anchor clicked in Android WebView");
  await sleep(800);
  const downloaded = adb(["shell", "cat", "/sdcard/Download/TechShortStudio/techshort-e2e-download.txt"], { allowFail: true });
  check(downloaded.includes("hello techshort download"), "download bridge saved blob to public Download/TechShortStudio via MediaStore");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator('[data-testid="pm-bridge-badge"][data-bridge-state="connected"]').waitFor({ timeout: 20000 });
  await page.locator('.left-panel [role="tab"]').filter({ hasText: /素材|Assets/ }).first().click();
  await page.waitForFunction(() => document.querySelector(".left-panel")?.innerText.includes("techshort-upload.svg"), undefined, { timeout: 15000 });
  check(true, "uploaded asset persists across WebView reload (localStorage metadata + native file)");

  const realErrors = errors.filter((message) => !message.includes("404"));
  check(realErrors.length === 0, `no page/console errors in Android WebView (${realErrors.length})`);

  const summary = {
    ranAt: new Date().toISOString(),
    device: { model: dev.output.model, manufacturer: dev.output.manufacturer, release: dev.output.release, sdkInt: dev.output.sdkInt, abis: dev.output.abis },
    appVersion: status1.output.appVersion,
    pmNode: { version: status1.output.pmNodeVersion, pack: `${status1.output.packName}@${status1.output.packVersion}`, registeredNativeActions: status1.output.registeredActions, webBridgeActions: 41, packMatters: 54 },
    checks: checks.length,
    checkNames: checks,
    screenshots: ["device-studio.png", "device-native-approval.png", "device-native-annotation.png", "device-render-thumbnails.png"],
  };
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  writeFileSync(resolve(EVIDENCE_DIR, "device-e2e.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  await browser.close();
  adb(["forward", "--remove", `tcp:${HOST_PORT}`], { allowFail: true });
  adb(["forward", "--remove", `tcp:${CDP_PORT}`], { allowFail: true });
  console.log(`\n[android-e2e] PASSED ${checks.length} checks`);
}

main().catch((error) => {
  console.error("[android-e2e] FAILED:", error instanceof Error ? error.stack || error.message : error);
  process.exitCode = 1;
});
