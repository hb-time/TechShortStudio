import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileSpec } from "../src/compiler/compile";
import { phoneFit } from "../src/prepare/deviceFit";
import { parseScreenshotTimes } from "../src/prepare/deviceTimes";import { formatDiagnostics } from "../src/schema/diagnostics";
import { flagString, parseArgs, readJson, requireCli } from "./lib";

/**
 * Real-device readability check over adb:
 * pushes the rendered MP4, plays it, captures screenshots at given times,
 * and records the device's physical resolution + density next to them.
 *
 * Usage:
 *   npm run device:check -- --file out/rest-api.mp4 --spec examples/rest-api.json
 *   npm run device:check -- --file out/rest-api.mp4 --at 0.5,6,12.9
 */

/**
 * Screenshot times come from src/prepare/deviceTimes.
 */

interface Screenshot {
  atSec: number;
  path: string;
  bytes: number;
  measuredSec?: number;
}

function adb(args: string[], encoding: "utf8" | "buffer" = "utf8") {
  const result = spawnSync("adb", args, {
    encoding: encoding === "utf8" ? "utf8" : undefined,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new Error(`无法运行 adb: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`adb ${args.join(" ")} 失败:\n${result.stderr?.toString() ?? ""}`);
  }
  return result.stdout;
}

const args = parseArgs(process.argv.slice(2));
const file = flagString(args, "file");
const specPath = flagString(args, "spec");
const at = flagString(args, "at");
requireCli(file);

const absolute = resolve(file as string);
if (!existsSync(absolute)) {
  console.error(`文件不存在: ${absolute}`);
  process.exit(2);
}

let durationSec = 36;
let videoWidth = 1080;
let videoHeight = 1920;
if (specPath) {
  const compiled = compileSpec(readJson(specPath as string));
  if (!compiled.ok) {
    console.error(formatDiagnostics(compiled.diagnostics));
    process.exit(1);
  }
  durationSec = compiled.timeline.stats.durationSec;
  videoWidth = compiled.timeline.width;
  videoHeight = compiled.timeline.height;
  console.log(
    `spec ${compiled.timeline.specId}: ${videoWidth}x${videoHeight}@${compiled.timeline.fps} · ${durationSec.toFixed(2)}s · ${compiled.timeline.scenes.length} 场景`,
  );
}

const times = parseScreenshotTimes(at, durationSec);
if (times.invalid.length > 0) {
  console.error(`--at 含非法秒数: ${times.invalid.join(", ")}`);
  process.exit(2);
}
if (times.times.length === 0) {
  console.error(`--at 没有可用秒数: ${at}`);
  process.exit(2);
}

// 1. Device must be attached and authorized.
let devices: string[] = [];
try {
  devices = (adb(["devices"]) as string)
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
} catch (error) {
  console.error((error as Error).message);
  console.error(
    "\n没有可用的 adb。请安装 platform-tools 并确保 adb 在 PATH 中。",
  );
  process.exit(2);
}
const ready = devices.filter((line) => /\tdevice$/.test(line));
if (ready.length === 0) {
  console.error("没有可用的 adb 设备（需状态为 device，已授权 USB 调试或无线调试）。当前列表:");
  console.error(devices.length > 0 ? devices.map((line) => `  ${line}`).join("\n") : "  （空）");
  console.error(
    [
      "",
      "接入方式（任选其一）：",
      "  A. USB：手机开启「开发者选项 → USB 调试」，插线后在手机上允许该电脑的调试授权，然后运行 adb devices 确认状态为 device。",
      "  B. 无线（Android 11+）：手机开启「无线调试」→ 使用配对码配对：",
      "       adb pair <手机IP>:<配对端口>      （输入手机上显示的 6 位配对码）",
      "       adb connect <手机IP>:<调试端口>",
      "  C. 旧设备无线：先 USB 连接一次，执行 adb tcpip 5555，再 adb connect <手机IP>:5555。",
      "",
      "连接成功后重新运行本命令即可自动推送、播放并截图。",
    ].join("\n"),
  );
  process.exit(2);
}
const serial = flagString(args, "serial") ?? (ready[0] as string).split("\t")[0] as string;
if (!ready.some((line) => line.startsWith(`${serial}\t`))) {
  console.error(`指定的设备 ${serial} 不在已连接列表中: ${ready.map((line) => line.split("\t")[0]).join(", ")}`);
  process.exit(2);
}
console.log(`设备: ${serial}`);

// 2. Device screen facts.
const screenSize = (adb(["-s", serial, "shell", "wm", "size"]) as string).trim();
const density = (adb(["-s", serial, "shell", "wm", "density"]) as string).trim();
const model = (adb(["-s", serial, "shell", "getprop", "ro.product.model"]) as string).trim();
const sdk = (adb(["-s", serial, "shell", "getprop", "ro.build.version.sdk"]) as string).trim();
console.log(`机型: ${model} · SDK ${sdk}`);
console.log(`${screenSize} · ${density}`);

// Aspect-fit math: how a 9:16 clip lands on a taller phone screen.
const physical = /(\d+)x(\d+)/.exec(screenSize);
const phoneW = physical ? Number(physical[1]) : 0;
const phoneH = physical ? Number(physical[2]) : 0;
const fit = phoneFit(phoneW, phoneH, videoWidth, videoHeight);
if (fit) {
  console.log(
    `适配: 手机 ${phoneW}x${phoneH} (${fit.phoneAspect.toFixed(3)}) · 视频 ${videoWidth}x${videoHeight} (${fit.videoAspect.toFixed(3)})`,
  );
  console.log(
    `  contain（完整显示）: 上下各留边约 ${Math.round(fit.contain.barPx / 2)}px`,
  );
  console.log(
    `  cover（铺满屏幕）: 左右共裁 ${fit.cover.croppedTotalPx}px，每侧约 ${fit.cover.croppedEachSidePx}px，可见宽度 ${(fit.cover.visibleFraction * 100).toFixed(1)}%`,
  );
  if (fit.cover.croppedEachSidePx >= 72) {
    console.log(
      `  cover 模式下每侧裁切 ${fit.cover.croppedEachSidePx}px；竖屏安全区为 132px，${fit.cover.croppedEachSidePx <= 132 ? "当前内容在 cover 下不会被切字" : "会切到文字"}。`,
    );
  }
}

// 3. Wake, unlock, push and play.
console.log("唤醒并解锁屏幕");
adb(["-s", serial, "shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
adb(["-s", serial, "shell", "wm", "dismiss-keyguard"]);
spawnSync("powershell", ["-NoProfile", "-Command", "Start-Sleep -Milliseconds 800"]);
const remote = `/sdcard/Download/${basename(absolute)}`;
console.log(`推送 → ${remote}`);
adb(["-s", serial, "push", absolute, remote]);
// Restart playback from 0: some players resume the previous position.
for (const pkg of [
  "com.coloros.video",
  "com.miui.video",
  "com.google.android.apps.photos",
  "com.android.gallery3d",
  "com.miui.gallery",
  "com.oplus.gallery",
]) {
  spawnSync("adb", ["-s", serial, "shell", "am", "force-stop", pkg]);
}
spawnSync("powershell", ["-NoProfile", "-Command", "Start-Sleep -Milliseconds 400"]);
// Pick a real player: resolve-activity often returns the ROM's resolver, so
// list candidates and prefer known system video players; file managers and
// third-party explorers are penalised (they tend to exit or show ads).
const SYSTEM_PLAYERS = [
  "com.coloros.video",
  "com.oplus.video",
  "com.miui.video",
  "com.huawei.himovie",
  "com.huawei.himovie.local",
  "com.google.android.apps.photos",
  "com.samsung.android.video",
  "com.sec.android.gallery3d",
  "com.android.gallery3d",
  "com.motorola.motovideo",
  "com.lenovo.videoplayer",
];
function pickPlayer(): string | null {
  try {
    const listing = adb([
      "-s", serial, "shell", "cmd", "package", "query-activities", "--brief",
      "-a", "android.intent.action.VIEW",
      "-d", `file://${remote}`,
      "-t", "video/mp4",
    ]) as string;
    const candidates = listing
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^[a-z0-9._]+\/[A-Za-z0-9._$]+$/.test(line))
      .filter((line) => !/resolver|chooser|intentresolver/i.test(line));
    const scored = candidates.map((line) => {
      const lower = line.toLowerCase();
      const pkg = lower.split("/")[0] ?? "";
      let score = 0;
      if (SYSTEM_PLAYERS.includes(pkg)) score += 10;
      if (/video|movie|player|mediacenter|gallery/.test(lower)) score += 3;
      if (/fullscreen|playback|playeractivity/.test(lower)) score += 2;
      if (/share|send|jump|redirect|cloud|filemanager|manager|office|music|explorer/.test(lower)) score -= 8;
      return { line, score };
    });
    scored.sort((a, b) => b.score - a.score);
    for (const line of scored) if (line.score >= 3) return line.line;
    const resolved = adb([
      "-s", serial, "shell", "cmd", "package", "resolve-activity", "--brief",
      "-a", "android.intent.action.VIEW",
      "-d", `file://${remote}`,
      "-t", "video/mp4",
    ]) as string;
    const resolvedLine = resolved
      .split(/\r?\n/)
      .map((entry) => entry.trim())
      .filter((entry) => /^[a-z0-9._]+\/[A-Za-z0-9._$]+$/.test(entry))
      .filter((entry) => !/resolver|chooser/i.test(entry))
      .pop();
    return resolvedLine ?? null;
  } catch {
    return null;
  }
}

const component = pickPlayer();
if (component) console.log(`播放器: ${component}`);
else console.warn("无法确定播放器，使用通用 VIEW intent（部分 ROM 会弹选择框）");

adb([
  "-s",
  serial,
  "shell",
  "am",
  "start",
  ...(component ? ["-n", component] : []),
  "-a",
  "android.intent.action.VIEW",
  "-d",
  `file://${remote}`,
  "-t",
  "video/mp4",
]);

// 4. Capture screenshots at the requested times, measured from launch.
const safeName = `${model || "device"}-${serial}`.replace(/[^A-Za-z0-9._-]/g, "_");
const outDir = resolve("out/device", safeName);
mkdirSync(outDir, { recursive: true });
const shots: Screenshot[] = [];
const launchAt = Date.now();
for (const atSec of times.times) {
  const waitMs = Math.max(0, Math.round(atSec * 1000 - (Date.now() - launchAt)));
  if (waitMs > 0) {
    spawnSync("powershell", ["-NoProfile", "-Command", `Start-Sleep -Milliseconds ${waitMs}`]);
  }
  const measuredSec = (Date.now() - launchAt) / 1000;
  const png = adb(["-s", serial, "exec-out", "screencap", "-p"], "buffer") as unknown as Buffer;
  const name = `${basename(absolute, ".mp4")}-t${atSec.toFixed(1)}s.png`;
  const path = resolve(outDir, name);
  writeFileSync(path, png);
  shots.push({ atSec, path, bytes: png.length, measuredSec: Math.round(measuredSec * 10) / 10 });
  console.log(
    `截图 目标 ${atSec}s（实测启动后 ${measuredSec.toFixed(1)}s）→ out/device/${safeName}/${name} (${(png.length / 1024).toFixed(0)} KB)`,
  );
}

// 5. Record facts next to the captures for review.
const report = {
  device: { serial, model, sdk, screenSize, density },
  video: basename(absolute),
  spec: specPath ?? null,
  fit,
  shots,
  capturedAt: new Date().toISOString(),
};
writeFileSync(resolve(outDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");

const blanks = shots.filter((shot) => shot.bytes < 50 * 1024);
console.log(
  `\n${blanks.length === 0 ? "✓" : "✗"} 真机截图 ${shots.length} 张，${blanks.length} 张疑似空白（<50KB）`,
);
console.log(`请人工查看 out/device/${safeName}/ 下的截图，确认字幕、字号与安全区在真机尺寸下可读。`);
process.exit(blanks.length > 0 ? 1 : 0);
