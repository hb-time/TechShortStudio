import { mkdirSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileSpec } from "../src/compiler/compile";
import { phoneFit } from "../src/prepare/deviceFit";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { flagString, parseArgs, readJson, requireCli } from "./lib";

/**
 * On-device cover/fullscreen check.
 *
 * Launches the rendered MP4 in the device's video player, taps the player's
 * fullscreen (fill-screen) control, and captures screenshots while the video
 * fills the screen — exercising the real cover-mode crop on hardware.
 *
 * The tap coordinates are derived from the screen size (fullscreen icon at
 * ~93.6% width / 7.75% height on ColorOS 16's LocalVideoPlayActivity) and can
 * be overridden with --fullscreen-x / --fullscreen-y for other ROMs.
 *
 * It also probes the top and bottom edge pixels with ffmpeg: in contain mode
 * they are black letterbox bars, in cover mode they show video content.
 *
 * Usage:
 *   npm run device:cover -- --file out/rest-api.mp4 --spec examples/rest-api.json --serial farmer-2:5555 --at "0.5,12.9"
 */

const args = parseArgs(process.argv.slice(2));
const file = flagString(args, "file") ?? args.positionals[0];
const specPath = flagString(args, "spec");
const serial = flagString(args, "serial") ?? "";
const at = flagString(args, "at") ?? "0.5,12.9";
const xOverride = args.flags["fullscreen-x"];
const yOverride = args.flags["fullscreen-y"];
requireCli(file, serial);

const absolute = resolve(file as string);
let videoW = 1080;
let videoH = 1920;
if (specPath) {
  const compiled = compileSpec(readJson(specPath as string));
  if (!compiled.ok) {
    console.error(formatDiagnostics(compiled.diagnostics));
    process.exit(1);
  }
  videoW = compiled.timeline.width;
  videoH = compiled.timeline.height;
}

const sleep = (ms: number) =>
  spawnSync("powershell", ["-NoProfile", "-Command", `Start-Sleep -Milliseconds ${ms}`]);

function adb(argv: string[], encoding: "utf8" | "buffer" = "utf8") {
  const result = spawnSync("adb", ["-s", serial, ...argv], {
    encoding: encoding === "utf8" ? "utf8" : undefined,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new Error(`无法运行 adb: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`adb ${argv.join(" ")} 失败:\n${result.stderr?.toString() ?? ""}`);
  }
  return result.stdout;
}

if ((adb(["get-state"]) as string).trim() !== "device") {
  console.error(`设备 ${serial} 不可用。请先 adb connect。`);
  process.exit(2);
}

const screenSize = (adb(["shell", "wm", "size"]) as string).trim();
const model = (adb(["shell", "getprop", "ro.product.model"]) as string).trim();
const physical = /(\d+)x(\d+)/.exec(screenSize);
const W = physical ? Number(physical[1]) : 1240;
const H = physical ? Number(physical[2]) : 2772;
const fit = phoneFit(W, H, videoW, videoH);
console.log(`设备: ${model} (${serial}) · ${screenSize}`);
if (fit) {
  console.log(
    `cover 预期（视频坐标）: 每侧裁 ${fit.cover.croppedEachSidePx}px，可见 x=${fit.cover.croppedEachSidePx}–${videoW - fit.cover.croppedEachSidePx}，可见宽度 ${(fit.cover.visibleFraction * 100).toFixed(1)}%`,
  );
}

const times = at
  .split(",")
  .map((value) => Number(value.trim()))
  .filter((value) => Number.isFinite(value) && value >= 0);
if (times.length === 0) {
  console.error(`--at 没有可用秒数: ${at}`);
  process.exit(2);
}

// Pick the ROM's system video player.
function pickPlayer(): string | null {
  const known = [
    "com.coloros.video",
    "com.oplus.video",
    "com.miui.video",
    "com.huawei.himovie",
    "com.samsung.android.video",
    "com.google.android.apps.photos",
    "com.android.gallery3d",
  ];
  const listing = adb([
    "shell", "cmd", "package", "query-activities", "--brief",
    "-a", "android.intent.action.VIEW",
    "-d", "file:///sdcard/Download/x.mp4",
    "-t", "video/mp4",
  ]) as string;
  const candidates = listing
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[a-z0-9._]+\/[A-Za-z0-9._$]+$/.test(line))
    .filter((line) => !/resolver|chooser/i.test(line));
  for (const pkg of known) {
    const hit = candidates.find((line) => line.startsWith(`${pkg}/`));
    if (hit) return hit;
  }
  const scored = candidates
    .map((line) => ({ line, score: /video|movie|player|gallery/.test(line.toLowerCase()) ? 1 : 0 }))
    .sort((a, b) => b.score - a.score);
  return scored[0]?.line ?? null;
}

const remote = `/sdcard/Download/${basename(absolute)}`;
adb(["push", absolute, remote]);
for (const pkg of ["com.coloros.video", "com.miui.video", "com.huawei.himovie", "com.google.android.apps.photos", "com.android.gallery3d"]) {
  spawnSync("adb", ["-s", serial, "shell", "am", "force-stop", pkg]);
}
adb(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
adb(["shell", "wm", "dismiss-keyguard"]);
sleep(400);
const player = pickPlayer();
if (!player) {
  console.error("无法确定播放器");
  process.exit(2);
}
console.log(`播放器: ${player}`);

adb(["shell", "am", "start", "-n", player, "-a", "android.intent.action.VIEW", "-d", `file://${remote}`, "-t", "video/mp4"]);

// Tap the fullscreen control: reveal controls, tap the icon, then probe a
// pixel inside the letterbox bar (black in contain, video in cover).
const fullscreenX = typeof xOverride === "string" && xOverride !== "" ? Number(xOverride) : Math.round(W * 0.936);
const fullscreenY = typeof yOverride === "string" && yOverride !== "" ? Number(yOverride) : Math.round(H * 0.0775);

/** Average brightness (0..255) of a 1x1 ffmpeg crop at (x, y). */
function pixelLuma(png: string, x: number, y: number): number | null {
  const probe = spawnSync(
    "ffmpeg",
    ["-v", "error", "-i", png, "-vf", `crop=1:1:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
    { maxBuffer: 1024 * 1024 },
  );
  if (probe.status !== 0) return null;
  const out = probe.stdout;
  if (out.length < 3) return null;
  return (out[0]! + out[1]! + out[2]!) / 3;
}

const safeName = `${model || "device"}-${serial.replace(/[^A-Za-z0-9._-]/g, "_")}-cover`;
const outDir = resolve("out/device", safeName);
mkdirSync(outDir, { recursive: true });

// The letterbox bar sits at ~10% from the top in contain mode.
const probeY = Math.round(H * 0.087);
let filled = false;
let coverStartedAt = Date.now();
for (let attempt = 1; attempt <= 4 && !filled; attempt += 1) {
  adb(["shell", "input", "tap", String(Math.round(W / 2)), String(Math.round(H * 0.5))]);
  sleep(450);
  adb(["shell", "input", "tap", String(fullscreenX), String(fullscreenY)]);
  sleep(800);
  const shot = adb(["exec-out", "screencap", "-p"], "buffer") as unknown as Buffer;
  const tmp = resolve(outDir, ".attempt.png");
  writeFileSync(tmp, shot);
  const luma = pixelLuma(tmp, Math.round(W / 2), probeY);
  console.log(
    `尝试 ${attempt}: 点击全屏 (${fullscreenX}, ${fullscreenY}) → 黑边区域像素亮度 ${luma?.toFixed(0) ?? "?"} ${(luma ?? 0) > 12 ? "（已进入 cover）" : "（仍是黑边）"}`,
  );
  if ((luma ?? 0) > 12) {
    filled = true;
    coverStartedAt = Date.now();
  }
}
if (!filled) {
  console.error("4 次尝试后仍未进入全屏（cover）模式；可用 --fullscreen-x/--fullscreen-y 指定控件坐标。");
  process.exit(1);
}

const offsets = times;
for (const offset of offsets) {
  const waitMs = Math.max(0, Math.round(offset * 1000 - (Date.now() - coverStartedAt)));
  if (waitMs > 0) sleep(waitMs);
  const png = adb(["exec-out", "screencap", "-p"], "buffer") as unknown as Buffer;
  const name = `${basename(absolute, ".mp4")}-cover+${offset}s.png`;
  const path = resolve(outDir, name);
  writeFileSync(path, png);
  const top = pixelLuma(path, Math.round(W / 2), probeY);
  const bottom = pixelLuma(path, Math.round(W / 2), H - probeY);
  console.log(
    `截图 cover 后 +${offset}s → out/device/${safeName}/${name} (${(png.length / 1024).toFixed(0)} KB) · 黑边位置像素 顶 ${top?.toFixed(0) ?? "?"} / 底 ${bottom?.toFixed(0) ?? "?"}`,
  );
}

writeFileSync(
  resolve(outDir, "cover-report.json"),
  `${JSON.stringify(
    {
      device: { serial, model, screenSize },
      video: basename(absolute),
      fit,
      fullscreenTap: { x: fullscreenX, y: fullscreenY, probeY },
      coverMode: filled,
    },
    null,
    2,
  )}\n`,
  "utf8",
);
console.log(`\n✓ 已在真机进入 cover/全屏模式（黑边区域显示视频内容）`);
console.log(`请人工查看 out/device/${safeName}/ 下的截图：cover 模式下文字应完整可见。`);
process.exit(0);
