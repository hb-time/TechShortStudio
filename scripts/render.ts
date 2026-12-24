import { existsSync, mkdirSync, renameSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import { compileSpec } from "../src/compiler/compile";
import { prepareCodeTokens } from "../src/prepare/codeTokens";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { VideoSpecSchema } from "../src/schema/spec";
import { resolveBrowserExecutable } from "../src/renderEnvironment";
import {
  flagBool,
  flagNumber,
  flagString,
  parseArgs,
  readJson,
  requireCli,
} from "./lib";

const args = parseArgs(process.argv.slice(2));
const specPath = flagString(args, "spec") ?? args.positionals[0];
const out = flagString(args, "out") ?? "out/video.mp4";
const from = flagNumber(args, "from");
const to = flagNumber(args, "to");
const crf = flagNumber(args, "crf") ?? 19;
const concurrency = flagNumber(args, "concurrency") ?? 2;
const debug = flagBool(args, "debug");
const loudnorm = !flagBool(args, "no-loudnorm");
requireCli(specPath, out);

const spec = readJson(specPath as string);
const compiled = compileSpec(spec);
if (!compiled.ok) {
  console.error(formatDiagnostics(compiled.diagnostics));
  process.exit(1);
}
const { timeline } = compiled;
const start = from ?? 0;
const end = to ?? timeline.durationInFrames;
if (start < 0 || end > timeline.durationInFrames || start >= end) {
  console.error(
    `--from/--to 越界：有效范围 0–${timeline.durationInFrames}，且 from < to（收到 ${start}–${end}）`,
  );
  process.exit(1);
}

const output = resolve(out as string);
mkdirSync(dirname(output), { recursive: true });
// Code Hike tokens are prepared here (Node), never inside the Remotion bundle.
let codeTokens;
try {
  codeTokens = await prepareCodeTokens(VideoSpecSchema.parse(spec));
} catch (error) {
  console.warn(`Code Hike 分词失败，回退到内置分词器: ${(error as Error).message}`);
}
const inputProps = {
  spec,
  debug,
  codeTokens,
  useSubsetFont:
    !flagBool(args, "no-subset-font") &&
    existsSync(resolve("public/assets/fonts/techshort-sans.woff2")),
};
const serveUrl = await bundle({
  entryPoint: resolve("src/index.ts"),
  publicDir: resolve("public"),
});
const browserExecutable = resolveBrowserExecutable();
const composition = await selectComposition({
  serveUrl,
  id: "TechShort",
  inputProps,
  ...(browserExecutable ? { browserExecutable } : {}),
});

let lastPercent = -1;
await renderMedia({
  composition,
  serveUrl,
  codec: "h264",
  audioCodec: "aac",
  outputLocation: output,
  inputProps,
  crf,
  concurrency,
  pixelFormat: "yuv420p",
  frameRange: start === 0 && end === timeline.durationInFrames ? undefined : [start, end - 1],
  overwrite: true,
  ...(browserExecutable ? { browserExecutable } : {}),
  ffmpegOverride: ({ type, args }) => {
    if (type !== "pre-stitcher") return args;
    const output = args[args.length - 1];
    if (!output) return args;
    return [
      ...args.slice(0, -1),
      "-color_range",
      "tv",
      "-colorspace",
      "bt709",
      "-color_primaries",
      "bt709",
      "-color_trc",
      "bt709",
      output,
    ];
  },
  onProgress: ({ progress }) => {
    const percent = Math.floor(progress * 10) * 10;
    if (percent > lastPercent) {
      lastPercent = percent;
      console.log(`渲染 ${percent}%`);
    }
  },
});
const frames = end - start;

interface Loudness {
  integrated: number;
  truePeak: number;
}

/** EBU R128 measurement with the same meter the QA script uses. */
function measureLoudness(file: string): Loudness {
  const result = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"],
    { encoding: "utf8" },
  );
  if (result.error) throw new Error(`无法运行 ffmpeg: ${result.error.message}`);
  const summary = result.stderr.slice(result.stderr.lastIndexOf("Summary:"));
  const integrated = summary.match(/I:\s+(-?[\d.]+) LUFS/);
  const truePeak = summary.match(/Peak:\s+(-?[\d.]+) dBFS/);
  if (!integrated || !truePeak) {
    throw new Error(`无法解析 ebur128 输出:\n${summary}`);
  }
  return { integrated: Number(integrated[1]), truePeak: Number(truePeak[1]) };
}

const TARGET_LUFS = -15;
const TARGET_TP = -1.5;

/**
 * Deterministic loudness normalization: measure with ebur128, apply the
 * calculated gain through a true-peak limiter, re-measure and correct up to
 * three times. Video is stream-copied; only audio is re-encoded.
 */
function normalizeLoudness(file: string, durationSec: number): void {
  let current = measureLoudness(file);
  const initial = current;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (
      Math.abs(current.integrated - TARGET_LUFS) <= 1 &&
      current.truePeak <= -1
    ) {
      break;
    }
    const gainDb = TARGET_LUFS - current.integrated;
    const temp = file.replace(/\.mp4$/, ".loudnorm.mp4");
    const apply = spawnSync(
      "ffmpeg",
      [
        "-y", "-hide_banner", "-loglevel", "error", "-i", file, "-map", "0",
        "-c:v", "copy",
        "-af", `volume=${gainDb.toFixed(2)}dB,alimiter=limit=0.841:attack=5:release=50:level=false`,
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-t", durationSec.toFixed(3),
        "-movflags", "+faststart",
        temp,
      ],
      { encoding: "utf8" },
    );
    if (apply.status !== 0) throw new Error(`响度归一化失败: ${apply.stderr}`);
    renameSync(temp, file);
    current = measureLoudness(file);
  }
  console.log(
    `响度归一化: 原 ${initial.integrated.toFixed(1)} LUFS / ${initial.truePeak.toFixed(1)} dBTP → 现 ${current.integrated.toFixed(1)} LUFS / ${current.truePeak.toFixed(1)} dBTP（目标 ${TARGET_LUFS} LUFS / ${TARGET_TP} dBTP）`,
  );
  if (
    Math.abs(current.integrated - TARGET_LUFS) > 2 ||
    current.truePeak > -1
  ) {
    throw new Error(
      `响度归一化未达标: ${current.integrated} LUFS / ${current.truePeak} dBTP`,
    );
  }
}

if (loudnorm && timeline.audio.length > 0) normalizeLoudness(output, frames / timeline.fps);
console.log(
  `✓ ${out} · ${frames} 帧 (${(frames / timeline.fps).toFixed(2)}s) · ${timeline.width}x${timeline.height}@${timeline.fps}`,
);
