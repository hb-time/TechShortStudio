/**
 * Builds the TechShort Studio Android mobile assets:
 *   1. Vite production build of the offline mobile Studio SPA into
 *      android/assets/studio (using studio/vite.mobile.config.ts)
 *   2. Combined pm-pack/pack.yaml + android/mobile-pack-extension.yaml into
 *      android/assets/pm-pack/pack.yaml (validated with real pm-node --strict)
 *
 * Use `npm run android:apk` to also package/sign the APK via android/build.sh.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolvePmNodeBinary } from "./pm-node-bin";

const ROOT = resolve(".");
function run(command: string, args: string[], label: string): void {
  console.log(`\n[android:web] ${label}`);
  const result = spawnSync(command, args, { cwd: ROOT, stdio: "inherit", env: process.env });
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit ${result.status ?? "unknown"}`);
  }
}

run(process.platform === "win32" ? "npx.cmd" : "npx", ["vite", "build", "--config", "studio/vite.mobile.config.ts"], "building offline mobile Studio bundle");

const base = readFileSync(resolve(ROOT, "pm-pack/pack.yaml"), "utf8").trimEnd();
const extension = readFileSync(resolve(ROOT, "android/mobile-pack-extension.yaml"), "utf8").trim();
const combined = `${base}\n\n# --- TechShort Android APK extension (native AAR + WebView actions) ---\n${extension}\n`;
const packDir = resolve(ROOT, "android/assets/pm-pack");
mkdirSync(packDir, { recursive: true });
const packPath = resolve(packDir, "pack.yaml");
writeFileSync(packPath, combined, "utf8");
console.log(`\n[android:web] wrote combined mobile pack (${combined.split("\n").filter((line) => line.startsWith("- id:")).length} matters) -> android/assets/pm-pack/pack.yaml`);

const pmNode = resolvePmNodeBinary();
const validation = spawnSync(pmNode, ["validate", "--pack", "android/assets/pm-pack", "--strict"], { cwd: ROOT, stdio: "inherit" });
if (validation.status !== 0) throw new Error("combined Android mobile pack failed pm-node --strict validation");
console.log("[android:web] combined mobile pack validated with real pm-node --strict");
