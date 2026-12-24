/**
 * Real render evidence for the three SVG Motion demos: PNG + short MP4 through
 * the CLI, ffprobe assertions and a repeated-frame determinism check.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(".");
const DOCS = resolve(ROOT, "docs/studio/svg-motion");
const demos = [
  { id: "demo-a-icon", spec: "examples/svg-demo-a-icon.json", frame: 260 },
  { id: "demo-b-network", spec: "examples/svg-demo-b-network.json", frame: 100 },
  { id: "demo-c-composite", spec: "examples/svg-demo-c-composite.json", frame: 160 },
];

function probe(file: string): any {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}

function decodeHash(file: string): string {
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(ROOT, file), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return createHash("sha256").update(result.stdout as Buffer).digest("hex");
}

function run(args: string[]): void {
  const result = spawnSync("npx", ["tsx", ...args], { cwd: ROOT, encoding: "utf8", shell: process.platform === "win32" });
  if (result.status !== 0) throw new Error(`${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
}

const results: any[] = [];
mkdirSync(DOCS, { recursive: true });
for (const demo of demos) {
  if (!existsSync(resolve(ROOT, demo.spec))) throw new Error(`missing ${demo.spec}`);
  const still = `out/${demo.id}-f${demo.frame}.png`;
  const repeat = `out/${demo.id}-f${demo.frame}-repeat.png`;
  const clip = `out/${demo.id}-short.mp4`;
  for (const file of [still, repeat, clip]) rmSync(resolve(ROOT, file), { force: true });
  run(["scripts/still.ts", "--spec", demo.spec, "--frame", String(demo.frame), "--out", still]);
  run(["scripts/still.ts", "--spec", demo.spec, "--frame", String(demo.frame), "--out", repeat]);
  const hashA = decodeHash(still);
  const hashB = decodeHash(repeat);
  if (hashA !== hashB) throw new Error(`${demo.id} repeated still differs`);
  run(["scripts/render.ts", "--spec", demo.spec, "--from", "0", "--to", "45", "--concurrency", "1", "--out", clip]);
  const stillProbe = probe(still);
  const videoProbe = probe(clip);
  const stillStream = stillProbe.streams.find((stream: any) => stream.codec_type === "video");
  const videoStream = videoProbe.streams.find((stream: any) => stream.codec_type === "video");
  const audioStream = videoProbe.streams.find((stream: any) => stream.codec_type === "audio");
  if (stillStream?.codec_name !== "png" || stillStream.width !== 1080 || stillStream.height !== 1920) throw new Error(`${demo.id} PNG invalid`);
  if (videoStream?.codec_name !== "h264" || videoStream.width !== 1080 || videoStream.height !== 1920) throw new Error(`${demo.id} MP4 codec/resolution invalid`);
  if (Number(videoStream.nb_frames) !== 45) throw new Error(`${demo.id} MP4 frames ${videoStream.nb_frames}`);
  const stillCopy = resolve(DOCS, `${demo.id}-frame${demo.frame}.png`);
  const clipCopy = resolve(DOCS, `${demo.id}-short.mp4`);
  copyFileSync(resolve(ROOT, still), stillCopy);
  copyFileSync(resolve(ROOT, clip), clipCopy);
  results.push({
    id: demo.id,
    spec: demo.spec,
    frame: demo.frame,
    still: { file: `${demo.id}-frame${demo.frame}.png`, width: stillStream.width, height: stillStream.height, codec: stillStream.codec_name, sha256: hashA, deterministic: hashA === hashB },
    video: { file: `${demo.id}-short.mp4`, codec: videoStream.codec_name, width: videoStream.width, height: videoStream.height, frames: Number(videoStream.nb_frames), audioCodec: audioStream?.codec_name ?? null },
  });
  console.log(`  ✓ ${demo.id}: PNG f${demo.frame} + 45f MP4 deterministic`);
  for (const file of [still, repeat, clip]) rmSync(resolve(ROOT, file), { force: true });
}
writeFileSync(
  resolve(DOCS, "demos.json"),
  `${JSON.stringify({ ranAt: new Date().toISOString(), demos: results }, null, 2)}\n`,
  "utf8",
);
console.log(`[svg-demos] PASSED ${results.length} real demo renders`);
