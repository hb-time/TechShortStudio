/**
 * Static verification of the built TechShort Studio Mobile APK.
 * Checks packaging, manifest, bundled Studio assets, combined mobile pack,
 * PM Node AAR classes/JNI libraries, fonts and signature.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(".");
const APK = resolve(process.env.OUT_APK ?? resolve(ROOT, "android/build/techshort-studio-mobile.apk"));
if (!existsSync(APK)) {
  console.error(`APK not found: ${APK}. Run npm run android:apk first.`);
  process.exit(1);
}

const SDK_ROOT = process.env.ANDROID_SDK_ROOT ?? process.env.ANDROID_HOME ?? resolve(process.env.HOME ?? "", "Android/Sdk");
const BUILD_TOOLS_DIR = resolve(SDK_ROOT, "build-tools");
const buildToolsVersion = existsSync(BUILD_TOOLS_DIR)
  ? readdirSync(BUILD_TOOLS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .reverse()[0]
  : undefined;
function tool(name: string): string {
  const candidates = [
    ...(buildToolsVersion ? [resolve(BUILD_TOOLS_DIR, buildToolsVersion, name)] : []),
    resolve(BUILD_TOOLS_DIR, "36.0.0", name),
    resolve(BUILD_TOOLS_DIR, "35.0.1", name),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error(`Android build-tool not found: ${name}`);
  return found;
}

const failures: string[] = [];
let total = 0;
function check(ok: boolean, message: string): void {
  total += 1;
  if (!ok) failures.push(message);
  console.log(`${ok ? "✓" : "✗"} ${message}`);
}
const jdkBin = resolve(process.env.HOME ?? "", ".local/opt/jdk-17/bin");
const runEnv = { ...process.env, PATH: `${jdkBin}:${process.env.PATH ?? ""}` };
function run(command: string, args: string[]): string {
  try {
    return execFileSync(command, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: runEnv });
  } catch (error) {
    const output = error as { stdout?: string; stderr?: string };
    return `${output.stdout ?? ""}\n${output.stderr ?? ""}`;
  }
}

const bytes = readFileSync(APK);
const sha256 = createHash("sha256").update(bytes).digest("hex");
check(bytes.length > 5 * 1024 * 1024, `APK exists (${(bytes.length / 1024 / 1024).toFixed(1)} MB, sha256 ${sha256.slice(0, 16)}…)`);

const badging = run(tool("aapt2"), ["dump", "badging", APK]);
check(/package: name='com\.techshort\.studio'/.test(badging), "manifest package is com.techshort.studio");
check(/application: label='TechShort Studio'/.test(badging), "application label is TechShort Studio");
check(/launchable-activity: name='com\.techshort\.studio\.MobileStudioActivity'/.test(badging), "launchable MobileStudioActivity declared");
check(/targetSdkVersion:'35'/.test(badging) && /minSdkVersion:'28'/.test(badging), "targetSdk 35 / minSdk 28");

const permissions = run(tool("aapt2"), ["dump", "permissions", APK]);
check(/android\.permission\.INTERNET/.test(permissions), "INTERNET permission present for loopback node/http bridge");

const listing = run("unzip", ["-l", APK]);
for (const entry of [
  "classes.dex",
  "resources.arsc",
  "assets/pm-pack/pack.yaml",
  "assets/studio/mobile.html",
  "assets/pmnode/fonts/DejaVuSans.ttf",
  "lib/arm64-v8a/libpm_node.so",
  "lib/armeabi-v7a/libpm_node.so",
  "lib/x86_64/libpm_node.so",
]) {
  check(listing.includes(entry), `APK contains ${entry}`);
}

const studioJs = run("unzip", ["-Z1", APK]).split("\n").filter((line) => /^assets\/studio\/assets\/mobile-.*\.js$/.test(line.trim()));
check(studioJs.length >= 1, `bundled Studio JS present (${studioJs[0]?.trim() ?? "missing"})`);
const studioAssets = run("unzip", ["-Z1", APK]).split("\n").filter((line) => line.startsWith("assets/studio/assets/audio/"));
check(studioAssets.length >= 10, `bundled audio assets present (${studioAssets.length} files)`);

const pack = run("unzip", ["-p", APK, "assets/pm-pack/pack.yaml"]);
const matterCount = pack.split("\n").filter((line) => line.startsWith("- id:")).length;
check(/apiVersion: matter\/v1/.test(pack), "bundled pack declares apiVersion matter/v1");
check(matterCount === 54, `bundled mobile pack has 54 matters (41 core + 13 Android extension), got ${matterCount}`);
check(pack.includes("- id: studio.applyCommands") && pack.includes("- id: android.deviceInfo") && pack.includes("- id: web.read"), "bundled pack includes Studio app matters + Android AAR extension");

const classNames = run(tool("dexdump"), ["-f", "-l", "plain", APK]);
check(classNames.includes("Lcom/techshort/studio/MobileStudioActivity;"), "APK dex contains MobileStudioActivity");
check(classNames.includes("Lcom/techshort/studio/LocalAssetServer;"), "APK dex contains LocalAssetServer");
check(classNames.includes("Lcom/programmatter/pmnode/PmNode;"), "APK dex contains PM Node AAR PmNode facade");
check(classNames.includes("Lcom/programmatter/pmnode/PmWebViewAction;"), "APK dex contains PM Node AAR PmWebViewAction");
check(classNames.includes("Lcom/programmatter/pmnode/PmAnnotationController;"), "APK dex contains PM Node AAR PmAnnotationController");

const verify = run(tool("apksigner"), ["verify", "--verbose", APK]);
check(verify.includes("Verifies") || verify.includes("Verified"), "APK signature verifies with apksigner");

const report = {
  generatedAt: new Date().toISOString(),
  apk: {
    path: APK.replace(`${ROOT}/`, ""),
    bytes: bytes.length,
    sha256,
    package: "com.techshort.studio",
    versionName: "3.0.0-mobile.1",
    minSdk: 28,
    targetSdk: 35,
    abis: ["arm64-v8a", "armeabi-v7a", "x86_64"],
    matters: matterCount,
    studioJs: studioJs.map((line) => line.trim()),
    audioAssets: studioAssets.length,
  },
  checks: { total, passed: total - failures.length, failures },
  ok: failures.length === 0,
};
mkdirSync(resolve(ROOT, "docs/mobile/evidence"), { recursive: true });
writeFileSync(resolve(ROOT, "docs/mobile/evidence/apk-check.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
if (failures.length > 0) {
  console.error(`\n[android:check] FAILED: ${failures.join("; ")}`);
  process.exit(1);
}
console.log(`\n[android:check] PASSED ${total} checks`);
