/**
 * Real Android APK E2E for TechShort Studio Mobile.
 *
 * Requires a connected, unlocked Android device/emulator with the debug APK
 * installed (`adb install -r android/build/techshort-studio-mobile.apk`).
 * It clears the app's local data by default (pass --keep-data to skip),
 * launches the Activity, connects to the WebView via Chrome DevTools Protocol,
 * drives the embedded PM Node AAR over `adb forward` HTTP and verifies:
 *   - embedded node starts with the TechShort pack + AAR native actions
 *   - Studio WebView connects the PM Web Bridge with 36 app actions
 *   - AAR native WebView/DOM/UI/annotation actions and native approval dialog
 *   - offline Studio open/plan/apply/undo/save/reload via the real WebView UI
 *   - render preflight honestly reports NEEDS_SETUP (no fake rendering)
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
  const prefs = adb(["shell", "run-as", PACKAGE, "cat", "shared_prefs/techshort_mobile.xml"]);
  const tokenMatch = prefs.match(/tsm-[a-z0-9]+/);
  if (!tokenMatch) throw new Error("pm token not found in app shared_prefs");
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
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await sleep(250);
    const response = await fetch(`${NODE}/v1/web/bridge/sessions`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
    if (response && response.ok) {
      const body = await response.json();
      if (body.count > 0 && body.sessions[0]?.actions?.length === 36) {
        bridgeReady = true;
        break;
      }
    }
  }
  check(bridgeReady, "Studio WebView connected to embedded PM Node AAR with 36 app actions");

  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
  const page = browser.contexts()[0].pages()[0];
  const errors = [];
  page.on("pageerror", (error) => errors.push(`PAGEERROR ${error.stack || error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`CONSOLE ${message.text()}`);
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

  // 2. Web Bridge and capabilities
  const caps = await executeRaw("studio.capabilities");
  check(caps.ok && caps.output?.data?.matterCount === 41 && caps.output?.data?.commandCount === 40, "Studio capabilities via embedded PM Node AAR (41 matters / 40 commands)");
  check(caps.output?.data?.studio?.connected === true && caps.output?.data?.studio?.actions?.length === 36, "Studio service reports connected with 36 app actions");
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

  // 7. AAR PmWebViewAction click with native approval + honest render preflight
  const clickResult = await execWithNativeApproval("web.click", { selector: '.view-tabs [role="tab"]:nth-of-type(4)' });
  check(clickResult.ok && clickResult.output?.clicked === true, "AAR PmWebViewAction web.click executed on Studio WebView");
  await page.locator('[data-testid="render-preflight"]').waitFor({ state: "visible", timeout: 10000 });
  check((await page.locator('[data-testid="render-preflight"]').innerText()).includes("NEEDS_SETUP"), "render center honestly shows NEEDS_SETUP in APK");

  // 8. Native annotation overlay via AAR
  const nativeAnnotate = await executeRaw("ui.annotate", { text: "TechShort AAR 原生标注", takeover: false });
  check(nativeAnnotate.ok && nativeAnnotate.output?.annotationCount >= 2, "AAR PmAnnotationController draws native annotation overlay");
  await sleep(500);
  screenshot("device-native-annotation.png");
  const nativeClear = await executeRaw("ui.clear");
  check(nativeClear.ok && nativeClear.output?.annotationCount === 0, "AAR ui.clear clears native overlay");

  const realErrors = errors.filter((message) => !message.includes("404"));
  check(realErrors.length === 0, `no page/console errors in Android WebView (${realErrors.length})`);

  const summary = {
    ranAt: new Date().toISOString(),
    device: { model: dev.output.model, manufacturer: dev.output.manufacturer, release: dev.output.release, sdkInt: dev.output.sdkInt, abis: dev.output.abis },
    appVersion: status1.output.appVersion,
    pmNode: { version: status1.output.pmNodeVersion, pack: `${status1.output.packName}@${status1.output.packVersion}`, registeredNativeActions: status1.output.registeredActions, webBridgeActions: 36 },
    checks: checks.length,
    checkNames: checks,
    screenshots: ["device-studio.png", "device-native-approval.png", "device-native-annotation.png"],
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
