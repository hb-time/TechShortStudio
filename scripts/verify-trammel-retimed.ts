/**
 * Per-frame geometry after the Studio −20 f scene retime.
 * Proves the compressed ellipse keeps the same constraint solve and that the
 * trail end still lands on the pen, while camera/audio/caption events moved.
 *
 * Run: npx tsx scripts/verify-trammel-retimed.ts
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
const FRAMES = 554;
const spec = VideoSpecSchema.parse(readJson("trammel-18s/retimed-project.json"));
const compiled = compileSpec(spec);
if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
const scene = compiled.timeline.scenes[0]!;
const svg = scene.elements.find((item): item is SvgElement => item.type === "svg" && item.id === "trammel-stage")!;
const rows: Array<{ label: string; ok: boolean; detail: string }> = [];
const fail: string[] = [];
const expect = (ok: boolean, label: string, detail: string) => {
  rows.push({ label, ok, detail });
  if (!ok) fail.push(`${label}: ${detail}`);
};
const tip = (nodeId: string, frame: number, local = { x: 0, y: 0 }) => applyMatrix(evaluateSingleNode(svg, nodeId, frame)!.matrix, local);
const trailEnd = (nodeId: string, frame: number) => {
  const found = evaluateSingleNode(svg, nodeId, frame)!;
  const sample = samplePathData(found.node.geometry.d ?? "");
  return applyMatrix(found.matrix, pointAtProgress(sample, Math.min(1, Math.max(0, found.pose.trimEnd))));
};

let worstAb = 0;
let worstRail = 0;
let worstPen = 0;
let worstScreen = 0;
for (let frame = 0; frame < FRAMES; frame += 1) {
  const A = tip("slider-a", frame);
  const B = tip("slider-b", frame);
  const rodA = tip("rod", frame, { x: -L / 2, y: 0 });
  const rodB = tip("rod", frame, { x: L / 2, y: 0 });
  const pen = tip("pen", frame);
  worstAb = Math.max(worstAb, Math.abs(Math.hypot(A.x - B.x, A.y - B.y) - L), Math.hypot(rodA.x - A.x, rodA.y - A.y), Math.hypot(rodB.x - B.x, rodB.y - B.y));
  worstRail = Math.max(worstRail, Math.abs(A.y - O.y), Math.abs(B.x - O.x));
  const theta = Math.atan2((B.y - O.y) / L, (A.x - O.x) / L);
  const t = frame <= 256 ? 0.5 : 0.75;
  if (!(frame >= 232 && frame <= 256)) {
    const analytic = { x: O.x + (1 - t) * L * Math.cos(theta), y: O.y + t * L * Math.sin(theta) };
    worstPen = Math.max(worstPen, Math.hypot(pen.x - analytic.x, pen.y - analytic.y));
  }
  if (frame <= 207 || (frame >= 277 && frame <= 394)) {
    const trail = trailEnd(frame <= 207 ? "trail-circle" : "trail-ellipse", frame);
    const vp = cameraViewportAt(scene, frame, W, H, ease);
    const screen = { x: (trail.x - vp.x) * (W / vp.w), y: (trail.y - vp.y) * (H / vp.h) };
    const penS = { x: (pen.x - vp.x) * (W / vp.w), y: (pen.y - vp.y) * (H / vp.h) };
    worstScreen = Math.max(worstScreen, Math.hypot(screen.x - penS.x, screen.y - penS.y));
  }
}
expect(worstAb <= 0.05, "retimed |AB| = L and rod ends = A,B", `worst ${worstAb.toFixed(4)} px`);
expect(worstRail <= 0.02, "retimed A/B stay on the two rails", `worst ${worstRail.toFixed(4)} px`);
expect(worstPen <= 0.6, "retimed pen = (1−t)A + tB", `worst ${worstPen.toFixed(4)} px`);
expect(worstScreen <= 2, "retimed trail end = pen ≤2 px", `worst ${worstScreen.toFixed(3)} px`);
expect(Math.abs(Number(trackValue(svg, "trail-ellipse", "trimEnd", 394)) - 1) < 1e-9, "retimed ellipse closes at f394", `trim ${trackValue(svg, "trail-ellipse", "trimEnd", 394)}`);
expect(Number(trackValue(svg, "trail-ellipse", "trimEnd", 374)) < 0.98, "retimed ellipse still open at f374", `trim ${trackValue(svg, "trail-ellipse", "trimEnd", 374)}`);
const sceneSpec = spec.scenes[0]!;
expect(sceneSpec.durationFrames === 554, "scene length 554 with the engine tail", `${sceneSpec.durationFrames}`);
const camEllipse = sceneSpec.actions.find((action) => action.id === "cam-ellipse")!;
const camFinale = sceneSpec.actions.find((action) => action.id === "cam-finale")!;
const sfxClose = sceneSpec.actions.find((action) => action.id === "sfx-ellipse-close")!;
const sfxFinal = sceneSpec.actions.find((action) => action.id === "sfx-final")!;
const cap = sceneSpec.actions.find((action) => action.id === "cap-same" && action.kind === "caption")!;
expect(camEllipse.durationFrames === 118, "ellipse camera 138 → 118 f", `${camEllipse.durationFrames}`);
expect(camFinale.atFrame === 394 && camFinale.durationFrames === 140, "finale chapter starts at the new closure", `f${camFinale.atFrame} · ${camFinale.durationFrames} f`);
expect(sfxClose.atFrame === 394, "ellipse close SFX at f394", `f${sfxClose.atFrame}`);
expect(sfxFinal.atFrame === 438, "finale SFX at f438", `f${sfxFinal.atFrame}`);
expect(cap.atFrame === 312, "ellipse caption compresses to f312", `f${cap.atFrame}`);
mkdirSync(resolve("trammel-18s"), { recursive: true });
writeFileSync(resolve("trammel-18s/verify-retimed.json"), `${JSON.stringify({ rows, failures: fail, worst: { ab: worstAb, rail: worstRail, pen: worstPen, screen: worstScreen } }, null, 2)}\n`, "utf8");
for (const row of rows) console.log(`  ${row.ok ? "ok" : "FAIL"} ${row.label}: ${row.detail}`);
console.log(`[trammel-retimed] ${rows.length} checks · ${fail.length} failures`);
if (fail.length) process.exit(1);
