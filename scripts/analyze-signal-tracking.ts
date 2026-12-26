/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Measure the pulse's screen-space drift for the V2 camera.
 *
 * Usage:
 *   npx tsx scripts/analyze-signal-tracking.ts examples/shape-of-a-signal-v2.json [--csv out.csv]
 *
 * It resolves camera node tracking exactly as the renderer does, evaluates the
 * pulse world box per frame, and compares its screen centre with 960×540.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { compileSpec } from "../src/compiler/compile";
import { cameraViewportAt } from "../src/compiler/cameraFollow";
import { cameraTransform, worldToScreen } from "../src/compiler/camera";
import { svgWorldRect } from "../src/svg/evaluate";

const specPath = process.argv[2] ?? "examples/shape-of-a-signal-v2.json";
const csvPath = process.argv.includes("--csv") ? process.argv[process.argv.indexOf("--csv") + 1] : null;
const spec = JSON.parse(readFileSync(specPath, "utf8")) as any;
const compiled = compileSpec(spec);
if (!compiled.ok) {
  console.error(compiled.diagnostics.filter((item: any) => item.severity === "error"));
  process.exit(1);
}
const scene = (compiled.timeline as any).scenes[0];
const element = scene.elements.find((item: any) => item.id === "signal-stage");
const anchorX = process.argv.includes("--anchor-x") ? Number(process.argv[process.argv.indexOf("--anchor-x") + 1]) : 960;
const anchorY = process.argv.includes("--anchor-y") ? Number(process.argv[process.argv.indexOf("--anchor-y") + 1]) : 540;
let max = 0;
let sum = 0;
let count = 0;
const rows: string[] = ["frame,pulse_x,pulse_y,dx,dy,distance"];
for (let frame = 75; frame < 150; frame += 1) {
  const viewport = cameraViewportAt(scene, frame, 1920, 1080, (_name: any, t: number) => t);
  const transform = cameraTransform(viewport, 1920);
  const box = svgWorldRect(element, "pulse", frame);
  if (!box) continue;
  const point = worldToScreen({ x: box.x + box.w / 2, y: box.y + box.h / 2 }, transform);
  const dx = point.x - anchorX;
  const dy = point.y - anchorY;
  const distance = Math.hypot(dx, dy);
  max = Math.max(max, distance);
  sum += distance;
  count += 1;
  rows.push(`${frame},${point.x.toFixed(2)},${point.y.toFixed(2)},${dx.toFixed(2)},${dy.toFixed(2)},${distance.toFixed(2)}`);
}
if (csvPath) writeFileSync(csvPath, `${rows.join("\n")}\n`, "utf8");
console.log(JSON.stringify({ spec: specPath, frames: count, anchor: { x: anchorX, y: anchorY }, maxDriftPx: Number(max.toFixed(2)), avgDriftPx: Number((sum / Math.max(1, count)).toFixed(2) ) }, null, 2));
