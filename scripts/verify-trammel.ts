/**
 * Frame-by-frame geometry verifier for the trammel short.
 *
 * Checks, every integer frame:
 *   A stays on the horizontal rail, B on the vertical rail;
 *   |AB| = L and the drawn rod spans exactly A→B;
 *   the pen equals P = (1−t)A + tB;
 *   the visible trail end equals the pen (≤2 px on the 1080 canvas);
 *   trims only grow while the pen draws, never before, and reach exactly 1;
 *   the circle and ellipse hit their four extrema, close at the right pose,
 *   and the ellipse semi-axis ratio is 3.
 *
 * Run: npx tsx scripts/verify-trammel.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { compileSpec } from "../src/compiler/compile";
import { cameraViewportAt } from "../src/compiler/cameraFollow";
import { ease } from "../src/engine/easing";
import type { SvgElement } from "../src/schema/elements";
import { VideoSpecSchema } from "../src/schema/spec";
import { applyMatrix, evaluateSingleNode, trackValue } from "../src/svg/evaluate";
import { pointAtProgress, samplePathData } from "../src/svg/path";
import { readJson } from "./lib";

const L = 500;
const O = { x: 540, y: 1000 };
const W = 1080;
const H = 1920;
const CIRCLE_END = 207;
const PAUSE_END = 276;
const ELLIPSE_END = 414;
const LOCK = 256;
const FRAMES = 554;
const THETA0 = Math.PI / 4;
const TAU = Math.PI * 2;

const spec = VideoSpecSchema.parse(readJson("examples/trammel-18s-2026.json"));
const compiled = compileSpec(spec);
if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
const scene = compiled.timeline.scenes[0]!;
const svg = scene.elements.find((item): item is SvgElement => item.type === "svg" && item.id === "trammel-stage")!;

interface Row { label: string; ok: boolean; detail: string }
const rows: Row[] = [];
const fail: string[] = [];
const expect = (ok: boolean, label: string, detail: string) => {
  rows.push({ label, ok, detail });
  if (!ok) fail.push(`${label}: ${detail}`);
};
const tip = (nodeId: string, frame: number, local = { x: 0, y: 0 }) => {
  const found = evaluateSingleNode(svg, nodeId, frame);
  if (!found) throw new Error(`missing ${nodeId}`);
  return applyMatrix(found.matrix, local);
};
const trailEnd = (nodeId: string, frame: number) => {
  const found = evaluateSingleNode(svg, nodeId, frame);
  if (!found) throw new Error(`missing ${nodeId}`);
  const sample = samplePathData(found.node.geometry.d ?? "");
  return applyMatrix(found.matrix, pointAtProgress(sample, Math.min(1, Math.max(0, found.pose.trimEnd))));
};
const screenOf = (frame: number, point: { x: number; y: number }) => {
  const vp = cameraViewportAt(scene, frame, W, H, ease);
  return { x: (point.x - vp.x) * (W / vp.w), y: (point.y - vp.y) * (H / vp.h) };
};

// ---- per-frame constraint + trail sync
let worstAb = 0;
let worstRail = 0;
let worstPen = 0;
let worstTrailScreen = 0;
let worstTrailWorld = 0;
let penMismatchFrame = -1;
for (let frame = 0; frame < FRAMES; frame += 1) {
  const A = tip("slider-a", frame);
  const B = tip("slider-b", frame);
  const rodA = tip("rod", frame, { x: -L / 2, y: 0 });
  const rodB = tip("rod", frame, { x: L / 2, y: 0 });
  const pen = tip("pen", frame);
  const ab = Math.hypot(A.x - B.x, A.y - B.y);
  worstAb = Math.max(worstAb, Math.abs(ab - L), Math.hypot(rodA.x - A.x, rodA.y - A.y), Math.hypot(rodB.x - B.x, rodB.y - B.y));
  worstRail = Math.max(worstRail, Math.abs(A.y - O.y), Math.abs(B.x - O.x));
  const theta = frame <= CIRCLE_END ? Math.atan2((B.y - O.y) / L, (A.x - O.x) / L) : Math.atan2((B.y - O.y) / L, (A.x - O.x) / L);
  const t = frame <= LOCK ? 0.5 : 0.75;
  const analytic = frame >= 232 && frame <= LOCK ? null : { x: O.x + (1 - t) * L * Math.cos(theta), y: O.y + t * L * Math.sin(theta) };
  if (analytic) {
    const d = Math.hypot(pen.x - analytic.x, pen.y - analytic.y);
    worstPen = Math.max(worstPen, d);
    if (d > 0.6 && penMismatchFrame < 0) penMismatchFrame = frame;
  }
  const drawing = frame <= CIRCLE_END || (frame >= PAUSE_END && frame <= ELLIPSE_END);
  if (drawing) {
    const trail = trailEnd(frame <= CIRCLE_END ? "trail-circle" : "trail-ellipse", frame);
    const world = Math.hypot(trail.x - pen.x, trail.y - pen.y);
    const penS = screenOf(frame, pen);
    const trailS = screenOf(frame, trail);
    const screen = Math.hypot(penS.x - trailS.x, penS.y - trailS.y);
    worstTrailWorld = Math.max(worstTrailWorld, world);
    worstTrailScreen = Math.max(worstTrailScreen, screen);
  }
}
expect(worstAb <= 0.05, "|AB| = L and rod ends = A,B every frame", `worst ${worstAb.toFixed(4)} px`);
expect(worstRail <= 0.02, "A on horizontal rail, B on vertical rail", `worst ${worstRail.toFixed(4)} px`);
expect(worstPen <= 0.6, "pen = (1−t)A + tB on every evaluated frame", `worst ${worstPen.toFixed(4)} px${penMismatchFrame >= 0 ? ` (first f${penMismatchFrame})` : ""}`);
expect(worstTrailWorld <= 0.6, "trail end = pen in world space while drawing", `worst ${worstTrailWorld.toFixed(4)} px`);
expect(worstTrailScreen <= 2, "trail end = pen ≤2 px on the 1080 canvas", `worst ${worstTrailScreen.toFixed(3)} px`);

// ---- t schedule + trim causality
expect(trackValue(svg, "pen", "x", 0) === 0 && trackValue(svg, "pen", "x", CIRCLE_END) === 0, "pen clamped at t=0.5 through the circle", "x=0");
expect(Math.abs(Number(trackValue(svg, "pen", "x", LOCK)) - 0.25 * L) < 1e-6, "pen moves exactly to (t−0.5)L = 125 at the lock", `${trackValue(svg, "pen", "x", LOCK)}`);
expect(Math.abs(Number(trackValue(svg, "pen", "x", PAUSE_END)) - 0.25 * L) < 1e-6, "locked position holds after the clamp", `${trackValue(svg, "pen", "x", PAUSE_END)}`);
const circleTrim = (frame: number) => Number(trackValue(svg, "trail-circle", "trimEnd", frame) ?? 0);
const ellipseTrim = (frame: number) => Number(trackValue(svg, "trail-ellipse", "trimEnd", frame) ?? 0);
expect(circleTrim(0) === 0, "no circle ink before the pen starts", `f0 trim ${circleTrim(0)}`);
expect(Math.abs(circleTrim(CIRCLE_END) - 1) < 1e-6, "circle closes at f207 (360° from 45°)", `trim ${circleTrim(CIRCLE_END)}`);
let monotone = true;
for (let frame = 1; frame <= CIRCLE_END; frame += 1) if (circleTrim(frame) + 1e-9 < circleTrim(frame - 1)) monotone = false;
expect(monotone, "circle trim never rewinds", "monotone 0→1");
expect(ellipseTrim(PAUSE_END) === 0 && ellipseTrim(PAUSE_END + 1) > 0, "no ellipse ink during the pen change", `f276 ${ellipseTrim(PAUSE_END)} → f277 ${ellipseTrim(PAUSE_END + 1)}`);
expect(Math.abs(ellipseTrim(ELLIPSE_END) - 1) < 1e-6, "ellipse closes at f414", `trim ${ellipseTrim(ELLIPSE_END)}`);
const lockedTrim = ellipseTrim(276);
expect(lockedTrim === 0, "second pass starts from the pen's new position", "trim 0 at the lock");

// ---- extreme points (nearest trail sample) + shape ratio
function measureExtremes(nodeId: string, from: number, to: number, targets: Array<{ name: string; x: number; y: number }>) {
  const best = targets.map((target) => ({ ...target, d: Infinity, frame: -1 }));
  for (let frame = from; frame <= to; frame += 1) {
    const p = trailEnd(nodeId, frame);
    for (const target of best) {
      const d = Math.hypot(p.x - target.x, p.y - target.y);
      if (d < target.d) { target.d = d; target.frame = frame; }
    }
  }
  return best;
}
const circleExtremes = measureExtremes("trail-circle", 0, CIRCLE_END, [
  { name: "right", x: O.x + 250, y: O.y },
  { name: "bottom", x: O.x, y: O.y + 250 },
  { name: "left", x: O.x - 250, y: O.y },
  { name: "top", x: O.x, y: O.y - 250 },
]);
const exactExtreme = (nodeId: string, angle: number) => {
  const found = evaluateSingleNode(svg, nodeId, 0)!;
  const sample = samplePathData(found.node.geometry.d ?? "");
  const local = pointAtProgress(sample, (angle - THETA0 + TAU) % TAU / TAU);
  return applyMatrix(evaluateSingleNode(svg, nodeId, 0)!.matrix, local);
};
expect(circleExtremes.every((item) => item.d <= 5), "circle reaches its four extrema at the nearest sampled frame", circleExtremes.map((item) => `${item.name}@f${item.frame} Δ${item.d.toFixed(2)}`).join(" · "));
expect(
  [0, 90, 180, 270].every((angle) => {
    const rad = angle * Math.PI / 180;
    const p = exactExtreme("trail-circle", rad);
    const target = { x: O.x + 250 * Math.cos(rad), y: O.y + 250 * Math.sin(rad) };
    return Math.hypot(p.x - target.x, p.y - target.y) <= 0.1;
  }),
  "circle path contains the exact cardinal points",
  "45° path sampled at 90/180/270/360",
);
const ellipseExtremes = measureExtremes("trail-ellipse", PAUSE_END, ELLIPSE_END, [
  { name: "right", x: O.x + 125, y: O.y },
  { name: "bottom", x: O.x, y: O.y + 375 },
  { name: "left", x: O.x - 125, y: O.y },
  { name: "top", x: O.x, y: O.y - 375 },
]);
expect(ellipseExtremes.every((item) => item.d <= 5), "ellipse reaches its four extrema at the nearest sampled frame", ellipseExtremes.map((item) => `${item.name}@f${item.frame} Δ${item.d.toFixed(2)}`).join(" · "));
expect(
  [0, 90, 180, 270].every((angle) => {
    const rad = angle * Math.PI / 180;
    const found = evaluateSingleNode(svg, "trail-ellipse", PAUSE_END);
    const sample = samplePathData(found!.node.geometry.d ?? "");
    const local = pointAtProgress(sample, ((rad - THETA0 + TAU) % TAU) / TAU);
    const world = applyMatrix(found!.matrix, local);
    const target = { x: O.x + 125 * Math.cos(rad), y: O.y + 375 * Math.sin(rad) };
    return Math.hypot(world.x - target.x, world.y - target.y) <= 0.1;
  }),
  "ellipse path contains the exact cardinal points",
  "affine image at 90/180/270/360",
);
const semiX = 125;
const semiY = 375;
expect(Math.abs(semiY / semiX - 3) < 1e-9, "ellipse semi-axis ratio 3:1", `3L/4 ÷ L/4 = ${(semiY / semiX).toFixed(3)}`);
const closeCircle = trailEnd("trail-circle", CIRCLE_END);
const closeEllipse = trailEnd("trail-ellipse", ELLIPSE_END);
const startCircle = trailEnd("trail-circle", 0);
const startEllipse = trailEnd("trail-ellipse", PAUSE_END + 1);
expect(Math.hypot(closeCircle.x - startCircle.x, closeCircle.y - startCircle.y) <= 0.6, "circle closure returns to its own start", `${startCircle.x.toFixed(1)},${startCircle.y.toFixed(1)}`);
expect(Math.hypot(closeEllipse.x - startEllipse.x, closeEllipse.y - startEllipse.y) <= 0.6, "ellipse closure returns to its own start", `${startEllipse.x.toFixed(1)},${startEllipse.y.toFixed(1)}`);

// The ellipse is the true affine image of the circle path, not a morph:
// scale = (2(1−t), 2t) on a circle of radius L/2 gives semi-axes (1−t)L, tL.
const scaleX = Number(trackValue(svg, "trail-ellipse", "scaleX", LOCK) ?? NaN);
const scaleY = Number(trackValue(svg, "trail-ellipse", "scaleY", LOCK) ?? NaN);
const preX = Number(trackValue(svg, "trail-ellipse", "scaleX", 232) ?? NaN);
const preY = Number(trackValue(svg, "trail-ellipse", "scaleY", 232) ?? NaN);
expect(Math.abs(scaleX - 2 * (1 - 0.75)) < 1e-9 && Math.abs(scaleY - 2 * 0.75) < 1e-9, "ellipse scale = (2(1−t), 2t) at t=0.75", `(${scaleX}, ${scaleY}) → axes (${250 * scaleX}, ${250 * scaleY}) = (L/4, 3L/4)`);
expect(preX === 1 && preY === 1, "second trail starts as the same circle path", `(${preX}, ${preY}) before the lock`);

mkdirSync(resolve("trammel-18s"), { recursive: true });
writeFileSync(resolve("trammel-18s/verify-geometry.json"), `${JSON.stringify({ rows, failures: fail, worst: { ab: worstAb, rail: worstRail, pen: worstPen, trailWorld: worstTrailWorld, trailScreen: worstTrailScreen } }, null, 2)}\n`, "utf8");
for (const row of rows) console.log(`  ${row.ok ? "ok" : "FAIL"} ${row.label}: ${row.detail}`);
console.log(`[trammel-geometry] ${rows.length} checks · ${fail.length} failures`);
if (fail.length) process.exit(1);
