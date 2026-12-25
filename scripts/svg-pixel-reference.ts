/**
 * Independent SVG pixel reference check.
 *
 * The reference image is a hand-written SVG document rendered by Chromium's
 * native SVG engine (no project evaluator involved). The engine image is the
 * same drawing expressed as a VideoSpec and rendered by the project renderer.
 * Both are decoded and compared per case region; reference.png, engine.png,
 * diff.png and metrics.json are archived.
 *
 * Usage: npx tsx scripts/svg-pixel-reference.ts
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { compileSpec } from "../src/compiler/compile";
import { VideoSpecSchema } from "../src/schema/spec";

const ROOT = resolve(".");
const OUT = resolve(ROOT, "docs/studio/svg-reference");
const WIDTH = 960;
const HEIGHT = 540;

interface CaseSpec {
  id: string;
  title: string;
  region: { x: number; y: number; w: number; h: number };
}

const CASES: CaseSpec[] = [
  { id: "group-opacity", title: "group opacity 0.5", region: { x: 40, y: 40, w: 180, h: 160 } },
  { id: "visibility", title: "visible=false hidden", region: { x: 250, y: 40, w: 180, h: 160 } },
  { id: "polyline", title: "polyline open, no fill", region: { x: 460, y: 40, w: 200, h: 160 } },
  { id: "trim", title: "trimOffset shifted window", region: { x: 40, y: 240, w: 300, h: 120 } },
  { id: "mask", title: "rect mask position/scale", region: { x: 370, y: 240, w: 220, h: 160 } },
  { id: "clip", title: "rect clipPath bounds", region: { x: 620, y: 240, w: 220, h: 160 } },
  { id: "transform", title: "nested transform + non-scaling stroke", region: { x: 40, y: 420, w: 300, h: 100 } },
  { id: "gradient", title: "linear gradient fill", region: { x: 380, y: 420, w: 240, h: 100 } },
  { id: "text-anchor", title: "middle-anchored text", region: { x: 660, y: 420, w: 260, h: 100 } },
];

const bg = "#0b1418";

/** Reference SVG written by hand; no project code participates. */
const reference = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <rect x="0" y="0" width="${WIDTH}" height="${HEIGHT}" fill="${bg}"/>
  <g opacity="0.5"><rect x="60" y="60" width="140" height="120" fill="#e5484d"/></g>
  <rect x="270" y="60" width="140" height="120" fill="#ffcc00" visibility="hidden"/>
  <rect x="270" y="60" width="140" height="120" fill="#2b6cb0" opacity="0.35"/>
  <polygon points="480,70 600,190 720,70" fill="none" stroke="#f3f5f7" stroke-width="6"/>
  <path d="M 60 300 L 320 300" stroke="#8ee6c6" stroke-width="18" stroke-dasharray="0.4 1" stroke-dashoffset="-0.3" pathLength="1"/>
  <defs>
    <mask id="m1" maskUnits="userSpaceOnUse"><rect x="400" y="260" width="150" height="110" fill="#fff" opacity="0.6"/></mask>
    <clipPath id="c1"><rect x="660" y="260" width="120" height="90"/></clipPath>
    <linearGradient id="g1" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#8ee6c6"/><stop offset="1" stop-color="#ffd166"/>
    </linearGradient>
  </defs>
  <rect x="380" y="240" width="200" height="150" fill="#00c853" mask="url(#m1)"/>
  <rect x="640" y="240" width="190" height="140" fill="#7c5cff" clip-path="url(#c1)"/>
  <g transform="translate(80 440) scale(2 2)"><rect x="0" y="0" width="110" height="40" fill="none" stroke="#ffd166" stroke-width="4" vector-effect="non-scaling-stroke"/></g>
  <rect x="400" y="440" width="200" height="60" fill="url(#g1)"/>
  <text x="790" y="480" font-family="TechShort Sans, Noto Sans CJK SC, sans-serif" font-size="32" font-weight="600" text-anchor="middle" fill="#f3f5f7">ANCHOR</text>
</svg>`;

/** Same drawing expressed in the VideoSpec schema. */
const nodes = [
  { id: "bg", type: "rect", geometry: { x: 0, y: 0, width: WIDTH, height: HEIGHT }, style: { opacity: 1, fill: bg, stroke: "none", strokeWidth: 1, visible: true } },
  {
    id: "group",
    type: "g",
    style: { opacity: 0.5, fill: "none", stroke: "none", strokeWidth: 1, visible: true },
    children: [{ id: "group-rect", type: "rect", geometry: { x: 60, y: 60, width: 140, height: 120 }, style: { opacity: 1, fill: "#e5484d", stroke: "none", strokeWidth: 1, visible: true } }],
  },
  { id: "hidden", type: "rect", geometry: { x: 270, y: 60, width: 140, height: 120 }, style: { opacity: 1, fill: "#ffcc00", stroke: "none", strokeWidth: 1, visible: false } },
  { id: "fallback", type: "rect", geometry: { x: 270, y: 60, width: 140, height: 120 }, style: { opacity: 0.35, fill: "#2b6cb0", stroke: "none", strokeWidth: 1, visible: true } },
  { id: "polyline", type: "polyline", geometry: { points: "480,70 600,190 720,70" }, style: { opacity: 1, fill: "#e5484d", stroke: "#f3f5f7", strokeWidth: 6, visible: true } },
  {
    id: "trim-path",
    type: "path",
    geometry: { d: "M 60 300 L 320 300" },
    style: { opacity: 1, fill: "none", stroke: "#8ee6c6", strokeWidth: 18, visible: true },
  },
  { id: "masked", type: "rect", geometry: { x: 380, y: 240, width: 200, height: 150 }, style: { opacity: 1, fill: "#00c853", stroke: "none", strokeWidth: 1, visible: true, maskId: "m1" } },
  { id: "clipped", type: "rect", geometry: { x: 640, y: 240, width: 190, height: 140 }, style: { opacity: 1, fill: "#7c5cff", stroke: "none", strokeWidth: 1, visible: true, clipPathId: "c1" } },
  {
    id: "scaled",
    type: "g",
    transform: { x: 80, y: 440, scaleX: 2, scaleY: 2 },
    style: { opacity: 1, fill: "none", stroke: "none", strokeWidth: 1, visible: true },
    children: [{ id: "scaled-rect", type: "rect", geometry: { x: 0, y: 0, width: 110, height: 40 }, style: { opacity: 1, fill: "none", stroke: "#ffd166", strokeWidth: 4, visible: true } }],
  },
  { id: "gradient-rect", type: "rect", geometry: { x: 400, y: 440, width: 200, height: 60 }, style: { opacity: 1, fill: "url(#g1)", stroke: "none", strokeWidth: 1, visible: true } },
  { id: "label", type: "text", geometry: { x: 790, y: 480, text: "ANCHOR", fontSize: 32, fontWeight: 600, textAnchor: "middle" }, style: { opacity: 1, fill: "#f3f5f7", stroke: "none", strokeWidth: 1, visible: true } },
];

const spec = VideoSpecSchema.parse({
  schemaVersion: "0.3",
  id: "svg-pixel-reference",
  language: "zh-CN",
  topic: "SVG 像素参考校验",
  audience: "引擎维护者",
  keyQuestion: "渲染语义是否与原生 SVG 一致？",
  takeaway: "逐像素验证。",
  template: "mechanism",
  output: { width: WIDTH, height: HEIGHT, fps: 30, format: "mp4" },
  themeId: "clean-dark",
  targetDurationSec: 2,
  bpm: 120,
  beatOffsetSec: 0,
  sources: [],
  assets: [],
  narration: [],
  captions: { enabled: false, position: "bottom", maxLines: 1, style: "plain" },
  scenes: [
    {
      id: "reference",
      kind: "mechanism",
      purpose: "reference",
      durationFrames: 60,
      transitionIn: { type: "cut", durationFrames: 0 },
      focusIds: ["stage"],
      contextIds: [],
      elements: [
        {
          id: "stage",
          type: "svg",
          layer: 1,
          bleed: true,
          rect: { x: 0, y: 0, w: WIDTH, h: HEIGHT },
          viewBox: { x: 0, y: 0, w: WIDTH, h: HEIGHT },
          nodes,
          defs: {
            gradients: [
              { id: "g1", type: "linear", x1: 0, y1: 0, x2: 1, y2: 0, stops: [{ offset: 0, color: "#8ee6c6" }, { offset: 1, color: "#ffd166" }] },
            ],
            masks: [
              { id: "m1", usage: "mask", shape: "rect", x: 400, y: 260, w: 150, h: 110, opacity: 0.6 },
              { id: "c1", usage: "clip", shape: "rect", x: 660, y: 260, w: 120, h: 90 },
            ],
          },
          tracks: [
            { id: "trim", targetId: "trim-path", property: "trimStart", keyframes: [{ frame: 0, value: 0.2, easing: "linear" }] },
            { id: "trim-end", targetId: "trim-path", property: "trimEnd", keyframes: [{ frame: 0, value: 0.6, easing: "linear" }] },
            { id: "trim-offset", targetId: "trim-path", property: "trimOffset", keyframes: [{ frame: 0, value: 0.1, easing: "linear" }] },
          ],
        },
        { id: "probe-a", type: "node", layer: 9, rect: { x: 820, y: 205, w: 36, h: 24 }, title: "A" },
        { id: "probe-b", type: "node", layer: 9, rect: { x: 862, y: 205, w: 36, h: 24 }, title: "B" },
        { id: "probe-flow", type: "flow", layer: 9, bleed: true, rect: { x: 0, y: 0, w: WIDTH, h: HEIGHT }, edges: [{ fromId: "probe-a", toId: "probe-b" }] },
      ],
      actions: [{ id: "in", kind: "enter", atFrame: 0, durationFrames: 1, easing: "linear", targetId: "stage" }],
      narrationIds: [],
      sourceIds: [],
      props: {},
    },
  ],
  music: undefined,
});

function ffmpeg(args: string[]): void {
  const result = spawnSync("ffmpeg", ["-v", "error", "-y", ...args], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
}

function decode(file: string): Buffer {
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return result.stdout as Buffer;
}

async function renderReference(file: string, svgText: string = reference): Promise<void> {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.STUDIO_CHROMIUM_PATH ?? process.env.STUDIO_BROWSER_EXECUTABLE ?? undefined });
  try {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    const font = readFileSync(resolve(ROOT, "public/assets/fonts/techshort-sans.woff2")).toString("base64");
    const fontFace = `<style>@font-face{font-family:"TechShort Sans";src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900;font-display:block;}</style>`;
    await page.setContent(`<html><head>${fontFace}</head><body style="margin:0;background:${bg}">${svgText}</body></html>`);
    await page.evaluate(() => (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready);
    await page.waitForTimeout(250);
    await page.screenshot({ path: file });
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const compiled = compileSpec(spec);
  if (!compiled.ok) throw new Error(compiled.diagnostics.map((item) => item.message).join("\n"));

  const specPath = resolve(OUT, "reference-spec.json");
  writeFileSync(specPath, `${JSON.stringify(spec, null, 2)}\n`, "utf8");

  const referencePath = resolve(OUT, "reference.png");
  const enginePath = resolve(OUT, "engine.png");
  await renderReference(referencePath);

  const still = spawnSync("npx", ["tsx", "scripts/still.ts", "--spec", specPath, "--frame", "5", "--out", enginePath], { encoding: "utf8", shell: true });
  if (still.status !== 0) throw new Error(still.stderr.slice(-800));

  const a = decode(referencePath);
  const b = decode(enginePath);
  if (a.length !== b.length) throw new Error(`size mismatch ${a.length} vs ${b.length}`);

  const diffPath = resolve(OUT, "diff.png");
  ffmpeg(["-i", referencePath, "-i", enginePath, "-filter_complex", "blend=all_mode=difference,negate", diffPath]);
  writeFileSync(resolve(OUT, "reference.svg"), reference, "utf8");

  const results = CASES.map((item) => {
    let sum = 0;
    let max = 0;
    let over8 = 0;
    let pixels = 0;
    for (let y = item.region.y; y < item.region.y + item.region.h; y += 1) {
      for (let x = item.region.x; x < item.region.x + item.region.w; x += 1) {
        const i = (y * WIDTH + x) * 3;
        const d = Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!);
        sum += d;
        pixels += 1;
        if (d > 8) over8 += 1;
        if (d > max) max = d;
      }
    }
    return { id: item.id, title: item.title, mean: sum / pixels, over8Pct: (over8 / pixels) * 100, max };
  });

  // Geometry failures are high max deltas on a meaningful pixel share; antialiasing
  // failures are low mean with a small over-8 share near edges.
  const failures = results.filter((item) => item.max > 60 && item.over8Pct > 2);
  const report = {
    checkedAt: new Date().toISOString(),
    size: { width: WIDTH, height: HEIGHT },
    tolerance: { maxChannelSumForGeometry: 60, over8PctForGeometry: 2 },
    note: "Reference is a hand-written SVG rendered by native Chromium SVG; engine output uses the project renderer. Differences are split into antialiasing noise and real geometry/compositing errors.",
    cases: results,
    failures,
    artifacts: ["reference.svg", "reference.png", "engine.png", "diff.png"],
  };
  writeFileSync(resolve(OUT, "metrics.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");

  for (const item of results) {
    console.log(`${item.id}: mean ${item.mean.toFixed(2)} · >8 ${item.over8Pct.toFixed(1)}% · max ${item.max} ${failures.includes(item) ? "FAIL" : "ok"}`);
  }
  if (failures.length > 0) throw new Error(`${failures.length} case(s) fail geometry tolerance`);
  // Intermediate frame: animated values at f10 must match the independently
  // computed expectation (opacity 0.4, trim 0.3..0.7), not just the endpoints.
  const midSpec = JSON.parse(readFileSync(specPath, "utf8"));
  const midSvg = midSpec.scenes[0].elements[0];
  midSvg.tracks = midSvg.tracks.filter((track: { id: string }) => !["trim", "trim-end", "trim-offset"].includes(track.id));
  midSvg.tracks.push(
    { id: "group-mid", targetId: "group", property: "opacity", keyframes: [{ frame: 0, value: 0.2, easing: "linear" }, { frame: 30, value: 0.8, easing: "linear" }] },
    { id: "trim-mid-start", targetId: "trim-path", property: "trimStart", keyframes: [{ frame: 0, value: 0.1, easing: "linear" }, { frame: 30, value: 0.5, easing: "linear" }] },
    { id: "trim-mid-end", targetId: "trim-path", property: "trimEnd", keyframes: [{ frame: 0, value: 0.5, easing: "linear" }, { frame: 30, value: 0.9, easing: "linear" }] },
  );
  const midSpecPath = resolve(OUT, "reference-spec-mid.json");
  writeFileSync(midSpecPath, `${JSON.stringify(midSpec, null, 2)}\n`, "utf8");
  const midReferencePath = resolve(OUT, "reference-mid.png");
  const midEnginePath = resolve(OUT, "engine-mid.png");
  await renderReference(
    midReferencePath,
    reference
      .replace('<g opacity="0.5">', '<g opacity="0.4">')
      .replace('stroke-dashoffset="-0.3"', 'stroke-dashoffset="-0.2333"'),
  );
  const midStill = spawnSync("npx", ["tsx", "scripts/still.ts", "--spec", midSpecPath, "--frame", "10", "--out", midEnginePath], { encoding: "utf8", shell: true });
  if (midStill.status !== 0) throw new Error(midStill.stderr.slice(-600));
  const midA = decode(midReferencePath);
  const midB = decode(midEnginePath);
  let midSum = 0;
  let midOver8 = 0;
  let midMax = 0;
  for (let i = 0; i < midA.length; i += 3) {
    const d = Math.abs(midA[i]! - midB[i]!) + Math.abs(midA[i + 1]! - midB[i + 1]!) + Math.abs(midA[i + 2]! - midB[i + 2]!);
    midSum += d;
    if (d > 8) midOver8 += 1;
    if (d > midMax) midMax = d;
  }
  const pixels = midA.length / 3;
  const interpolation = { frame: 10, expected: { opacity: 0.4, trim: [0.2333, 0.6333] }, mean: midSum / pixels, over8Pct: (midOver8 / pixels) * 100, max: midMax };
  const reportData = JSON.parse(readFileSync(resolve(OUT, "metrics.json"), "utf8"));
  reportData.interpolation = interpolation;
  writeFileSync(resolve(OUT, "metrics.json"), `${JSON.stringify(reportData, null, 2)}\n`, "utf8");
  console.log(`interpolation f10: mean ${interpolation.mean.toFixed(2)} · >8 ${interpolation.over8Pct.toFixed(1)}% · max ${interpolation.max}`);
  if (interpolation.max > 60 && interpolation.over8Pct > 2) throw new Error("intermediate frame differs from the computed expectation");
  console.log("svg pixel reference passed");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
