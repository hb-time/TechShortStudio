/**
 * Pixel + audio causality for the trammel cut.
 * Decodes the real MP4 and measures the orange trail at the analytic pen pose,
 * the drawn/undrawn boundary, the two closures, and the five SFX onsets.
 *
 * Run: npx tsx scripts/verify-trammel-pixels.ts --mp4 trammel-18s/final.mp4
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileSpec } from "../src/compiler/compile";
import { cameraViewportAt } from "../src/compiler/cameraFollow";
import { ease } from "../src/engine/easing";
import type { SvgElement } from "../src/schema/elements";
import { VideoSpecSchema } from "../src/schema/spec";
import type { CompiledScene } from "../src/compiler/timeline";
import { applyMatrix, evaluateSingleNode } from "../src/svg/evaluate";
import { pointAtProgress, samplePathData } from "../src/svg/path";
import { flagString, parseArgs, readJson } from "./lib";

const args = parseArgs(process.argv.slice(2));
const specPath = flagString(args, "spec") ?? "examples/trammel-18s-2026.json";
const mp4 = flagString(args, "mp4") ?? "trammel-18s/final.mp4";
const retimed = flagString(args, "retimed") ?? "";
const retimedSpecPath = flagString(args, "retimed-spec") ?? "trammel-18s/retimed-project.json";
const outPath = flagString(args, "out") ?? "trammel-18s/verify-pixels.json";
const spec = VideoSpecSchema.parse(readJson(specPath));
const compiled = compileSpec(spec);
if (!compiled.ok) throw new Error("spec does not compile");
const scene = compiled.timeline.scenes[0] as CompiledScene;
const svg = scene.elements.find((item): item is SvgElement => item.type === "svg" && item.id === "trammel-stage")!;
const W = 1080;
const H = 1920;
const O = { x: 540, y: 1000 };
const CIRCLE_END = 207;
const ELLIPSE_END = 414;

const vpAt = (frame: number) => cameraViewportAt(scene, frame, W, H, ease);
const screenAt = (frame: number, point: { x: number; y: number }) => {
  const vp = vpAt(frame);
  return { x: (point.x - vp.x) * (W / vp.w), y: (point.y - vp.y) * (H / vp.h) };
};
const nodeTip = (nodeId: string, frame: number) => applyMatrix(evaluateSingleNode(svg, nodeId, frame)!.matrix, { x: 0, y: 0 });
const pathPoint = (nodeId: string, frame: number, progress: number) => {
  const found = evaluateSingleNode(svg, nodeId, frame)!;
  const sample = samplePathData(found.node.geometry.d ?? "");
  return applyMatrix(found.matrix, pointAtProgress(sample, Math.min(1, Math.max(0, progress))));
};

interface Row { label: string; ok: boolean; detail: string }
const rows: Row[] = [];
const fail: string[] = [];
const expect = (ok: boolean, label: string, detail: string) => {
  rows.push({ label, ok, detail });
  if (!ok) fail.push(`${label}: ${detail}`);
};

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  sample_rate?: string;
  width?: number;
  height?: number;
  nb_frames?: string;
}

interface ProbeResult {
  streams: ProbeStream[];
}

function ffprobe(file: string): ProbeResult {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-count_frames", resolve(file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(String(result.stderr));
  return JSON.parse(result.stdout) as ProbeResult;
}
const cache = new Map<string, Buffer>();
function rawFrame(file: string, frame: number, width = W): Buffer {
  const key = `${file}@${frame}@${width}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const filter = width === W ? `select=eq(n\\,${frame})` : `select=eq(n\\,${frame}),scale=${width}:${Math.round(H * width / W)}`;
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(file), "-vf", filter, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], { maxBuffer: 1 << 28 });
  if (result.status !== 0) throw new Error(String(result.stderr));
  if (result.stdout.length < 1000) throw new Error(`could not decode ${file} f${frame}`);
  cache.set(key, result.stdout);
  return result.stdout;
}
const pixelAt = (buf: Buffer, width: number, x: number, y: number) => {
  const index = (Math.round(y) * width + Math.round(x)) * 3;
  return { r: buf[index] ?? 0, g: buf[index + 1] ?? 0, b: buf[index + 2] ?? 0 };
};
const orange = (p: { r: number; g: number; b: number }) => p.r >= 175 && p.g >= 35 && p.g <= 190 && p.b <= 160 && p.r - p.g >= 45 && p.g - p.b >= 18;
const orangeLoose = (p: { r: number; g: number; b: number }) => p.r >= 165 && p.r - p.g >= 22 && p.g - p.b >= 10 && p.b <= 220;
function orangeNear(buf: Buffer, width: number, point: { x: number; y: number }, radius: number, test = orange) {
  const scale = width / W;
  let count = 0;
  let sx = 0;
  let sy = 0;
  for (let y = Math.max(0, Math.round((point.y - radius) * scale)); y < Math.min(H * scale, Math.round((point.y + radius) * scale)); y += 1) {
    for (let x = Math.max(0, Math.round((point.x - radius) * scale)); x < Math.min(width, Math.round((point.x + radius) * scale)); x += 1) {
      const dx = x / scale - point.x;
      const dy = y / scale - point.y;
      if (dx * dx + dy * dy > radius * radius) continue;
      if (test(pixelAt(buf, width, x, y))) { count += 1; sx += x / scale; sy += y / scale; }
    }
  }
  return { count, x: count ? sx / count : NaN, y: count ? sy / count : NaN };
}

const probe = ffprobe(mp4);
const video = probe.streams.find((s) => s.codec_type === "video");
const audio = probe.streams.find((s) => s.codec_type === "audio");
expect(Number(video?.nb_frames) === 554 && Number(video?.width) === 1080 && Number(video?.height) === 1920, "output is 554f / 1080×1920", `${video?.nb_frames} f · ${video?.width}×${video?.height}`);
expect(audio?.codec_name === "aac" && Number(audio?.sample_rate) === 48000, "48 kHz AAC audio track", `${audio?.codec_name} ${audio?.sample_rate} Hz`);

// 1. The rendered orange really sits on the analytic pen pose while drawing.
const penFrames = [12, 40, 80, 110, 140, 170, 200, 300, 340, 380, 405];
for (const frame of penFrames) {
  const buf = rawFrame(mp4, frame);
  const tip = screenAt(frame, nodeTip("pen", frame));
  const found = orangeNear(buf, W, tip, 12);
  expect(found.count >= 5 && Math.hypot(found.x - tip.x, found.y - tip.y) <= 4, `orange at pen f${frame}`, `${found.count} px · centroid Δ${Math.hypot(found.x - tip.x, found.y - tip.y).toFixed(2)} px`);
}

// 2. No ink beyond the drawn trim (the trace is not pre-rendered).
for (const [frame, nodeId] of [[80, "trail-circle"], [150, "trail-circle"], [340, "trail-ellipse"], [380, "trail-ellipse"]] as const) {
  const foundNode = evaluateSingleNode(svg, nodeId, frame)!;
  const trim = Math.min(1, Math.max(0, foundNode.pose.trimEnd));
  if (trim >= 0.995) continue;
  const buf = rawFrame(mp4, frame);
  const inside = screenAt(frame, pathPoint(nodeId, frame, trim - 0.06));
  const beyond = screenAt(frame, pathPoint(nodeId, frame, trim + 0.07));
  const inCount = orangeNear(buf, W, inside, 5).count;
  const outCount = orangeNear(buf, W, beyond, 5).count;
  expect(inCount >= 2 && outCount <= 3, `trim boundary f${frame} (${nodeId})`, `trim ${trim.toFixed(3)} · inside ${inCount} · beyond ${outCount}`);
}

// 3. Both curves are fully present at their closures, including the rail
//    crossings (the trace is drawn above the slot boards).
for (const [frame, nodeId, radiusX, radiusY] of [[CIRCLE_END, "trail-circle", 250, 250], [ELLIPSE_END, "trail-ellipse", 125, 375]] as const) {
  const buf = rawFrame(mp4, frame);
  let hits = 0;
  for (let index = 0; index < 8; index += 1) {
    const angle = (index * 45) * Math.PI / 180;
    const point = { x: O.x + radiusX * Math.cos(angle), y: O.y + radiusY * Math.sin(angle) };
    const found = orangeNear(buf, W, screenAt(frame, point), 6);
    if (found.count >= 2) hits += 1;
  }
  expect(hits >= 7, `${nodeId} closed all round f${frame}`, `${hits}/8 rim samples orange`);
}

// 4. 375 px phone legibility: the pen and a local stretch of trail are visible.
{
  const frame = 340;
  const small = rawFrame(mp4, frame, 375);
  const tip = screenAt(frame, nodeTip("pen", frame));
  const dot = orangeNear(small, 375, tip, 22, orangeLoose);
  expect(dot.count >= 3, "375px pen/trail visible at f340", `${dot.count} loose orange px in a 22px/1080 radius around the tip`);
}

// 5. The final composition is real type + ink, not only curves.
{
  const buf = rawFrame(mp4, 553);
  const inkCount = (box: { x: number; y: number; w: number; h: number }) => {
    let count = 0;
    for (let y = box.y; y < box.y + box.h; y += 1) for (let x = box.x; x < box.x + box.w; x += 1) {
      const p = pixelAt(buf, W, x, y);
      if (p.r < 120 && p.g < 125 && p.b < 130) count += 1;
    }
    return count;
  };
  expect(inkCount({ x: 80, y: 210, w: 600, h: 200 }) > 6000, "final tagline present", "ink in the 同一套运动 box");
  expect(inkCount({ x: 80, y: 410, w: 700, h: 110 }) > 1500, "final parameter rows present", "ink in the row box");
}

// 6. Audio onsets: envelope cross-correlation of the real MP4 against each SFX.
function decodeMono(path: string): Float32Array {
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(path), "-ac", "1", "-ar", "48000", "-f", "f32le", "pipe:1"], { maxBuffer: 1 << 27 });
  if (result.status !== 0) throw new Error(String(result.stderr));
  const buffer = result.stdout;
  return new Float32Array(buffer.buffer, buffer.byteOffset, buffer.length / 4);
}
// High-passed envelope: isolates the mechanical transient from the music bed.
function blockEnvelope(samples: Float32Array, from: number, blocks: number, block = 64) {
  const out = new Float32Array(blocks);
  let prev = samples[from] ?? 0;
  for (let index = 0; index < blocks; index += 1) {
    let sum = 0;
    for (let k = 0; k < block; k += 1) { const v = samples[from + index * block + k] ?? 0; const d = v - prev; prev = v; sum += d * d; }
    out[index] = Math.sqrt(sum / block);
  }
  return out;
}
function syncOf(film: Float32Array, frame: number, template: Float32Array) {
  const block = 64;
  const window = 1600;
  let best = { offset: 0, corr: 0 };
  for (let offset = -5 * window; offset <= 5 * window; offset += block) {
    const start = frame * window + offset;
    if (start < 0 || start + template.length * block >= film.length) continue;
    const env = blockEnvelope(film, start, template.length, block);
    let dot = 0; let na = 0; let nb = 0;
    for (let index = 0; index < template.length; index += 1) {
      const a = env[index] ?? 0; const b = template[index] ?? 0;
      dot += a * b; na += a * a; nb += b * b;
    }
    const corr = dot / (Math.sqrt(na * nb) || 1);
    if (corr > best.corr) best = { offset, corr };
  }
  return { offsetFrames: best.offset / window, corr: best.corr };
}
const filmAudio = decodeMono(mp4);
const sfx = [
  ["trammel-slide", 232, "rail slide start"],
  ["trammel-lock", 256, "clamp lock"],
  ["trammel-close-a", CIRCLE_END, "circle close"],
  ["trammel-close-b", ELLIPSE_END, "ellipse close"],
  ["trammel-final", 458, "finale lock"],
] as const;
for (const [id, frame, label] of sfx) {
  const template = blockEnvelope(decodeMono(`public/assets/audio/${id}.mp3`), 0, 120);
  const sync = syncOf(filmAudio, frame, template);
  expect(Math.abs(sync.offsetFrames) <= 1 && sync.corr >= 0.3, `SFX ${label} at f${frame}`, `offset ${sync.offsetFrames.toFixed(2)} frames · corr ${sync.corr.toFixed(3)}`);
}

// 7. Retimed cut: the ellipse close is at f394.
if (retimed) {
  try {
    const retSpec = VideoSpecSchema.parse(readJson(retimedSpecPath));
    const retCompiled = compileSpec(retSpec);
    if (!retCompiled.ok) throw new Error("retimed spec invalid");
    const retScene = retCompiled.timeline.scenes[0] as CompiledScene;
    const retScreenAt = (frame: number, point: { x: number; y: number }) => {
      const vp = cameraViewportAt(retScene, frame, W, H, ease);
      return { x: (point.x - vp.x) * (W / vp.w), y: (point.y - vp.y) * (H / vp.h) };
    };
    const p = ffprobe(retimed);
    const v = p.streams.find((s) => s.codec_type === "video");
    expect(Number(v?.nb_frames) >= 534, "retimed film decodes", `${v?.nb_frames} f`);
    const buf = rawFrame(retimed, 394);
    let hits = 0;
    for (let index = 0; index < 8; index += 1) {
      const angle = (index * 45) * Math.PI / 180;
      const point = { x: O.x + 125 * Math.cos(angle), y: O.y + 375 * Math.sin(angle) };
      if (orangeNear(buf, W, retScreenAt(394, point), 6).count >= 2) hits += 1;
    }
    expect(hits >= 7, "retimed ellipse closes at f394", `${hits}/8 rim samples orange`);
    const retimedAudio = decodeMono(retimed);
    const template = blockEnvelope(decodeMono("public/assets/audio/trammel-close-b.mp3"), 0, 120);
    const sync = syncOf(retimedAudio, 394, template);
    expect(Math.abs(sync.offsetFrames) <= 1 && sync.corr >= 0.3, "retimed ellipse SFX at f394", `offset ${sync.offsetFrames.toFixed(2)} frames · corr ${sync.corr.toFixed(3)}`);
  } catch (error) {
    expect(false, "retimed verification", (error as Error).message);
  }
}

mkdirSync(resolve(outPath, ".."), { recursive: true });
writeFileSync(outPath, `${JSON.stringify({ mp4, retimed, rows, failures: fail }, null, 2)}\n`, "utf8");
for (const row of rows) console.log(`  ${row.ok ? "ok" : "FAIL"} ${row.label}: ${row.detail}`);
console.log(`[trammel-pixels] ${rows.length} checks · ${fail.length} failures → ${outPath}`);
if (fail.length) process.exit(1);
