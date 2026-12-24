/**
 * CI release gate: real PNG + short MP4 through the CLI renderers.
 *
 * Runs `scripts/still.ts` and `scripts/render.ts` with the real Remotion
 * renderer, then asserts with ffprobe/ffmpeg that the outputs decode, carry the
 * expected codec, resolution and frame count, and have an AAC audio track.
 * Run: npm run studio:ci-render
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = resolve(".");
const SPEC = "examples/studio-3-0-acceptance.json";
const STILL = "out/ci-render-still.png";
const SHORT = "out/ci-render-short.mp4";
const checks: string[] = [];

function check(value: unknown, message: string): void {
  if (!value) throw new Error(`CI render check failed: ${message}`);
  checks.push(message);
  console.log(`  ✓ ${message}`);
}

function run(command: string, args: string[]): void {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed\n${result.stdout}\n${result.stderr}`);
  }
}

function ffprobe(file: string): any {
  const result = spawnSync(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "-count_frames", resolve(ROOT, file)],
    { encoding: "utf8" },
  );
  if (result.status !== 0) throw new Error(`ffprobe ${file} failed: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

function decode(file: string, extra: string[] = []): void {
  const result = spawnSync(
    "ffmpeg",
    ["-v", "error", ...extra, "-i", resolve(ROOT, file), "-f", "null", "-"],
    { encoding: "utf8" },
  );
  if (result.status !== 0) throw new Error(`ffmpeg decode ${file} failed: ${result.stderr}`);
}

for (const file of [STILL, SHORT]) rmSync(resolve(ROOT, file), { force: true });

console.log("[1] real PNG still export");
run("npx", ["tsx", "scripts/still.ts", "--spec", SPEC, "--frame", "120", "--out", STILL]);
check(existsSync(resolve(ROOT, STILL)), "still PNG was written");
const pngBytes = readFileSync(resolve(ROOT, STILL));
check(pngBytes[0] === 0x89 && pngBytes[1] === 0x50 && pngBytes[2] === 0x4e && pngBytes[3] === 0x47, "still has a real PNG signature");
check(pngBytes.length > 1024, `still is non-trivial (${pngBytes.length} bytes)`);
decode(STILL);
const stillProbe = ffprobe(STILL);
const stillStream = stillProbe.streams?.find((stream: any) => stream.codec_type === "video");
check(stillStream?.codec_name === "png", "still codec is png");
check(stillStream?.width === 1080 && stillStream?.height === 1920, "still resolution is 1080×1920");

console.log("[2] real short MP4 export (45 frames with audio)");
run("npx", [
  "tsx",
  "scripts/render.ts",
  "--spec",
  SPEC,
  "--from",
  "0",
  "--to",
  "45",
  "--concurrency",
  "1",
  "--out",
  SHORT,
]);
check(existsSync(resolve(ROOT, SHORT)), "short MP4 was written");
decode(SHORT);
const videoProbe = ffprobe(SHORT);
const video = videoProbe.streams?.find((stream: any) => stream.codec_type === "video");
const audio = videoProbe.streams?.find((stream: any) => stream.codec_type === "audio");
check(Boolean(video), "MP4 has a video stream");
check(video?.codec_name === "h264", "video codec is h264");
check(video?.pix_fmt === "yuv420p", `video pixel format is yuv420p (${video?.pix_fmt})`);
check(video?.width === 1080 && video?.height === 1920, "video resolution is 1080×1920");
check(Number(video?.nb_read_frames ?? video?.nb_frames) === 45, `video has exactly 45 frames (${video?.nb_read_frames ?? video?.nb_frames})`);
check(Number(video?.r_frame_rate?.split("/")[0]) / Number(video?.r_frame_rate?.split("/")[1]) === 30, `video frame rate is 30 (${video?.r_frame_rate})`);
check(audio?.codec_name === "aac", "audio codec is aac");
const duration = Number(videoProbe.format?.duration);
check(Number.isFinite(duration) && duration > 1 && duration < 3, `duration is a real ~1.5s (${duration})`);

writeFileSync(
  resolve(ROOT, "docs/studio/ci-render.json"),
  `${JSON.stringify(
    {
      ranAt: new Date().toISOString(),
      checks,
      still: { file: STILL, bytes: pngBytes.length, width: stillStream?.width, height: stillStream?.height, codec: stillStream?.codec_name },
      short: {
        file: SHORT,
        width: video?.width,
        height: video?.height,
        codec: video?.codec_name,
        pixFmt: video?.pix_fmt,
        frames: Number(video?.nb_read_frames ?? video?.nb_frames),
        fps: video?.r_frame_rate,
        audioCodec: audio?.codec_name,
        duration,
      },
    },
    null,
    2,
  )}\n`,
  "utf8",
);
console.log(`studio:ci-render PASSED ${checks.length} checks`);
