import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileSpec } from "../src/compiler/compile";
import { formatDiagnostics } from "../src/schema/diagnostics";
import {
  flagBool,
  flagNumber,
  flagString,
  parseArgs,
  readJson,
  requireCli,
} from "./lib";

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  pix_fmt?: string;
  nb_frames?: string;
  sample_rate?: string;
  channels?: number;
  duration?: string;
}

interface ProbeResult {
  streams?: ProbeStream[];
  format?: { duration?: string; format_name?: string };
}

function parseRate(value: string | undefined): number | null {
  if (!value) return null;
  const [num, den] = value.split("/").map(Number);
  if (num === undefined || den === undefined || !Number.isFinite(num) || !Number.isFinite(den) || den === 0) {
    return null;
  }
  return num / den;
}

const args = parseArgs(process.argv.slice(2));
const file = flagString(args, "file");
const specPath = flagString(args, "spec");
const from = flagNumber(args, "from");
const to = flagNumber(args, "to");
const checkLoudness = !flagBool(args, "no-loudness");
requireCli(file, specPath);

const compiled = compileSpec(readJson(specPath as string));
if (!compiled.ok) {
  console.error(formatDiagnostics(compiled.diagnostics));
  process.exit(1);
}
const timeline = compiled.timeline;
const start = from ?? 0;
const end = to ?? timeline.durationInFrames;
const expectedFrames = end - start;
const expectedDuration = expectedFrames / timeline.fps;

const absolute = resolve(file as string);
if (!existsSync(absolute)) {
  console.error(`文件不存在: ${absolute}`);
  process.exit(2);
}

const probe = spawnSync(
  "ffprobe",
  [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    absolute,
  ],
  { encoding: "utf8" },
);
if (probe.error) {
  console.error(
    `无法运行 ffprobe（${probe.error.message}）。请安装 ffmpeg 或把 ffprobe 加入 PATH。`,
  );
  process.exit(2);
}
if (probe.status !== 0) {
  console.error(probe.stderr || "ffprobe 失败");
  process.exit(2);
}
const data = JSON.parse(probe.stdout) as ProbeResult;
const video = data.streams?.find((stream) => stream.codec_type === "video");
const audio = data.streams?.find((stream) => stream.codec_type === "audio");

interface Check {
  name: string;
  ok: boolean;
  expected: string;
  actual: string;
}

const checks: Check[] = [];
function check(name: string, ok: boolean, expected: unknown, actual: unknown): void {
  checks.push({ name, ok, expected: String(expected), actual: String(actual) });
}

check("视频流", Boolean(video), "存在", video ? "存在" : "缺失");
if (video) {
  check("视频编码", video.codec_name === "h264", "h264", video.codec_name ?? "?");
  check("宽度", video.width === timeline.width, timeline.width, video.width ?? "?");
  check("高度", video.height === timeline.height, timeline.height, video.height ?? "?");
  const fps = parseRate(video.r_frame_rate) ?? parseRate(video.avg_frame_rate);
  check(
    "帧率",
    fps !== null && Math.abs(fps - timeline.fps) < 0.01,
    timeline.fps,
    fps === null ? "?" : fps.toFixed(3),
  );
  check("像素格式", video.pix_fmt === "yuv420p", "yuv420p", video.pix_fmt ?? "?");
  const nbFrames = video.nb_frames ? Number(video.nb_frames) : null;
  if (nbFrames !== null) {
    check("帧数", nbFrames === expectedFrames, expectedFrames, nbFrames);
  } else {
    console.log("· 容器没有 nb_frames，跳过精确帧数检查（以时长检查代替）");
  }
} else {
  check("视频编码", false, "h264", "缺失");
  check("宽度", false, timeline.width, "缺失");
  check("高度", false, timeline.height, "缺失");
  check("帧率", false, timeline.fps, "缺失");
  check("像素格式", false, "yuv420p", "缺失");
}

const duration = data.format?.duration ? Number(data.format.duration) : null;
const toleranceSec = 1.5 / timeline.fps;
check(
  "时长",
  duration !== null && Math.abs(duration - expectedDuration) <= toleranceSec,
  `${expectedDuration.toFixed(3)}s ± ${toleranceSec.toFixed(3)}s`,
  duration === null ? "?" : `${duration.toFixed(3)}s`,
);

const audioExpected = timeline.audio.some(
  (event) => event.range.start < end && event.range.end > start,
);
if (audioExpected) {
  check("音轨", Boolean(audio), "存在", audio ? "存在" : "缺失");
  if (audio) {
    check("音频编码", audio.codec_name === "aac", "aac", audio.codec_name ?? "?");
    check("采样率", audio.sample_rate === "48000", "48000", audio.sample_rate ?? "?");
  } else {
    check("音频编码", false, "aac", "缺失");
    check("采样率", false, "48000", "缺失");
  }

  if (audio && checkLoudness) {
    const loudness = spawnSync(
      "ffmpeg",
      ["-hide_banner", "-nostats", "-i", absolute, "-af", "ebur128=peak=true", "-f", "null", "-"],
      { encoding: "utf8" },
    );
    const summary = loudness.stderr.slice(loudness.stderr.lastIndexOf("Summary:"));
    const integrated = summary.match(/I:\s+(-?[\d.]+) LUFS/);
    const truePeak = summary.match(/Peak:\s+(-?[\d.]+) dBFS/);
    const lufs = integrated ? Number(integrated[1]) : NaN;
    const peak = truePeak ? Number(truePeak[1]) : NaN;
    check("整体响度", lufs >= -17 && lufs <= -13, "-15 ±2 LUFS-I", Number.isNaN(lufs) ? "?" : lufs.toFixed(1));
    check("真峰值", peak <= -1, "≤ -1 dBTP", Number.isNaN(peak) ? "?" : peak.toFixed(1));
  }

  // Audio onset alignment: when the clip has only isolated SFX, measure the
  // first audible onset with ffmpeg silencedetect and compare to the timeline.
  if (audio) {
    const nonSfx = timeline.audio.some((event) => event.kind !== "sfx");
    const sfxEvents = timeline.audio
      .filter((event) => event.kind === "sfx" && event.range.start >= start && event.range.start < end)
      .sort((a, b) => a.range.start - b.range.start);
    if (!nonSfx && sfxEvents.length > 0 && sfxEvents[0]) {
      const first = sfxEvents[0];
      const expectedSec = (first.range.start - start) / timeline.fps;
      const detect = spawnSync(
        "ffmpeg",
        ["-hide_banner", "-nostats", "-i", absolute, "-af", "silencedetect=noise=-40dB:d=0.02", "-f", "null", "-"],
        { encoding: "utf8" },
      );
      const onset = detect.stderr.match(/silence_end:\s*([\d.]+)/);
      const measuredSec = onset ? Number(onset[1]) : NaN;
      const toleranceSec = 1 / timeline.fps;
      check(
        "音效起点对齐",
        Number.isFinite(measuredSec) && Math.abs(measuredSec - expectedSec) <= toleranceSec,
        `${expectedSec.toFixed(3)}s ± 1 帧 (${toleranceSec.toFixed(3)}s)`,
        Number.isFinite(measuredSec) ? `${measuredSec.toFixed(3)}s` : "未检测到起点",
      );
      if (Number.isFinite(measuredSec)) {
        console.log(
          `· 音效 ${first.id} 期望 ${expectedSec.toFixed(3)}s，实测 ${measuredSec.toFixed(3)}s，误差 ${(Math.abs(measuredSec - expectedSec) * timeline.fps).toFixed(3)} 帧`,
        );
      }
    }
  }
} else {
  console.log("· 该区间没有音频事件，允许无音轨");
}

console.log(`\nQA ${file} · ${timeline.specId} · ${start}–${end} 帧`);
for (const item of checks) {
  console.log(
    `${item.ok ? "✓" : "✗"} ${item.name}: 期望 ${item.expected}，实际 ${item.actual}`,
  );
}
const failed = checks.filter((item) => !item.ok).length;
console.log(`\n结果: ${checks.length - failed} 通过, ${failed} 失败`);
process.exit(failed > 0 ? 1 : 0);
