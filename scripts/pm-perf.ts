/**
 * Programatter performance baseline (pure core operations; no browser).
 * Measures command validation, resource enumeration, diff and plan-draft
 * execution on the 60s / 129-element benchmark project.
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { applyEditorCommand, type EditorCommand } from "../studio/src/commands";
import { validateCommandShape } from "../src/programatter/commands";
import { listProjectResources, describeSpecResource, parsePmUri } from "../src/programatter/resources";
import { diffSpecs } from "../src/programatter/diff";
import type { VideoSpec } from "../src/schema/spec";

function measure(label: string, iterations: number, fn: () => void): { label: string; iterations: number; totalMs: number; avgMs: number; p95Ms: number } {
  const samples: number[] = [];
  const start = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  const totalMs = performance.now() - start;
  samples.sort((a, b) => a - b);
  return {
    label,
    iterations,
    totalMs: Number(totalMs.toFixed(2)),
    avgMs: Number((totalMs / iterations).toFixed(3)),
    p95Ms: Number((samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))] ?? 0).toFixed(3)),
  };
}

const spec = JSON.parse(readFileSync("examples/perf-60s-120.json", "utf8")) as VideoSpec;
const project = { uid: "proj_perf", path: "examples/perf-60s-120.json" };
const command = { type: "moveAction", sceneId: spec.scenes[0]!.id, actionId: spec.scenes[0]!.actions[0]?.id ?? "missing", atFrame: 10 } as EditorCommand;
const commandResult = applyEditorCommand(spec, { type: "updateScene", sceneId: spec.scenes[0]!.id, patch: { purpose: "Programatter perf" } });
const metrics = [
  measure("validateCommandShape x1000", 1000, () => {
    validateCommandShape(command);
  }),
  measure("listProjectResources depth=2 limit=200 x30", 30, () => {
    listProjectResources(project, spec, { depth: 2, limit: 200 });
  }),
  measure("describeSpecResource scene x500", 500, () => {
    describeSpecResource(spec, parsePmUri(`pm://techshort/projects/proj_perf/scenes/${spec.scenes[0]!.id}`), project, 1);
  }),
  measure("diffSpecs 60s/129-element x20", 20, () => {
    if (commandResult.ok) diffSpecs(spec, commandResult.spec, project);
  }),
];
const budgets = {
  validateCommandAvgMs: 5,
  listResourcesAvgMs: 50,
  describeResourceAvgMs: 5,
  diffAvgMs: 100,
};
const failures: string[] = [];
if ((metrics[0]?.avgMs ?? Infinity) > budgets.validateCommandAvgMs) failures.push("validateCommandAvgMs");
if ((metrics[1]?.avgMs ?? Infinity) > budgets.listResourcesAvgMs) failures.push("listResourcesAvgMs");
if ((metrics[2]?.avgMs ?? Infinity) > budgets.describeResourceAvgMs) failures.push("describeResourceAvgMs");
if ((metrics[3]?.avgMs ?? Infinity) > budgets.diffAvgMs) failures.push("diffAvgMs");
const report = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  platform: `${process.platform}-${process.arch}`,
  project: { id: spec.id, frames: spec.scenes.reduce((sum, scene) => sum + scene.durationFrames, 0), elements: spec.scenes.reduce((sum, scene) => sum + scene.elements.length, 0) },
  metrics,
  budgets,
  failures,
  ok: failures.length === 0,
};
mkdirSync("docs/programatter", { recursive: true });
writeFileSync("docs/programatter/perf.json", `${JSON.stringify(report, null, 2)}\n`, "utf8");
for (const item of metrics) console.log(`${item.label}: avg ${item.avgMs}ms · p95 ${item.p95Ms}ms`);
if (failures.length > 0) {
  console.error(`Performance budget exceeded: ${failures.join(", ")}`);
  process.exit(1);
}
console.log("[pm:perf] PASSED");
