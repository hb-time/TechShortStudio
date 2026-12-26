/**
 * Independent V3 regression: proves the engine fixes on real artifacts, without
 * relying on the Studio E2E assertions.
 *
 *   node => compile the edited project, check one follow action, anchor <= 1px,
 *           deterministic seek/reverse, and the half-open follow range.
 *   closed path => simulate a start-anchor move on module-outer and assert the
 *           segment count is unchanged and the outline stays closed (no gap).
 *   pathMotion.followMorph => assert a marker tracks the currently evaluated
 *           morph path (position and tangent), not the base path.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- analysis script over parsed JSON */
import { readFileSync, writeFileSync } from "node:fs";
import { compileSpec } from "../src/compiler/compile";
import { cameraViewportAt } from "../src/compiler/cameraFollow";
import { cameraTransform, worldToScreen } from "../src/compiler/camera";
import { svgWorldCenter } from "../src/svg/evaluate";
import { movePathPoint, pathEndpoints } from "../src/svg/pathEdit";
import { VideoSpecSchema } from "../src/schema/spec";
import { SvgElementSchema } from "../src/schema/elements";
import { nodeMorphData, evaluateSingleNode } from "../src/svg/evaluate";
import { pointAtProgress, samplePathData } from "../src/svg/path";
import type { Vec } from "../src/svg/path";

interface Check { name: string; pass: boolean; detail: unknown }
const checks: Check[] = [];
function check(name: string, pass: boolean, detail: unknown) {
  checks.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${name} ${JSON.stringify(detail)}`);
}

function findNode(nodes: any[], id: string): any {
  for (const node of nodes) {
    if (node.id === id) return node;
    const c = findNode(node.children ?? [], id);
    if (c) return c;
  }
  return null;
}

const source = JSON.parse(readFileSync("examples/shape-of-a-signal-v3.json", "utf8"));
const projectPath = "motion-v3-verification/V3/project.json";
const edited = JSON.parse(readFileSync(projectPath, "utf8"));
const sourceStage = source.scenes[0].elements.find((e: any) => e.id === "signal-stage");
const editedStage = edited.scenes[0].elements.find((e: any) => e.id === "signal-stage");

// 1. closed path start relocation keeps segment count and closure
const sourceD = findNode(sourceStage.nodes, "module-outer").geometry.d as string;
const before = pathEndpoints(sourceD);
const movedD = movePathPoint(sourceD, { subpath: 0, segment: 0, field: "start" }, { x: before.start.x + 42, y: before.start.y - 18 });
const after = pathEndpoints(movedD);
const gap = Math.hypot(after.start.x - after.end.x, after.start.y - after.end.y);
const editedD = findNode(editedStage.nodes, "module-outer").geometry.d as string;
const editedEndpoints = pathEndpoints(editedD);
check("closed-path start relocation keeps 48 segments", before.segments === 48 && after.segments === 48, { before: before.segments, after: after.segments });
check("closed-path start relocation keeps closure (no gap)", after.closed === true && gap <= 0.5, { closed: after.closed, gap: Number(gap.toFixed(3)) });
const beforeLength = samplePathData(sourceD).totalLength;
const movedLength = samplePathData(movedD).totalLength;
const stableD = movePathPoint(movedD, { subpath: 0, segment: 0, field: "start" }, { ...after.start });
const stableLength = samplePathData(stableD).totalLength;
check("closed-path start move updates the measured path length", movedLength > 0 && Math.abs(movedLength - beforeLength) > 1, { beforeLength: Number(beforeLength.toFixed(2)), movedLength: Number(movedLength.toFixed(2)) });
check("closed-path length is stable across re-serialization (no gap segment)", Math.abs(stableLength - movedLength) <= 0.5, { movedLength: Number(movedLength.toFixed(2)), stableLength: Number(stableLength.toFixed(2)) });
check("edited project closed path stays closed after UI drag", editedEndpoints.closed === true && editedEndpoints.segments === 48 && Math.hypot(editedEndpoints.start.x - editedEndpoints.end.x, editedEndpoints.start.y - editedEndpoints.end.y) <= 0.5, editedEndpoints);

// 2. camera follow: one action, <=1px anchor, half-open range, deterministic seek
const cam = edited.scenes[0].actions.filter((a: any) => a.kind === "camera");
const followActions = cam.filter((a: any) => a.payload?.follow);
check("V3 has six maintainable camera actions", cam.length === 6, { cameraActions: cam.length, minDuration: Math.min(...cam.map((a: any) => a.durationFrames)) });
check("V3 has exactly one continuous follow action", followActions.length === 1, { follow: followActions.length });
check("no camera action is a one-frame dense key", cam.every((a: any) => a.durationFrames >= 20), cam.map((a: any) => a.durationFrames));
const compiled = compileSpec(VideoSpecSchema.parse(edited));
if (!compiled.ok) throw new Error("edited project does not compile");
const scene: any = compiled.timeline.scenes[0];
const element = scene.elements.find((item: any) => item.id === "signal-stage");
check("compiled scene exposes the follow", (scene.cameraFollows ?? []).length === 1, scene.cameraFollows);
const anchorX = followActions[0].payload.follow.anchorX;
let maxErr = 0;
for (let frame = 75; frame < 150; frame += 1) {
  const viewport = cameraViewportAt(scene, frame, 1920, 1080, (_n: any, t: number) => t);
  const center = svgWorldCenter(element, "pulse", frame);
  if (!center) continue;
  const point = worldToScreen(center, cameraTransform(viewport, 1920));
  maxErr = Math.max(maxErr, Math.hypot(point.x - anchorX * 1920, point.y - 540));
}
check("exact follow anchor error <= 1px over 75 frames", maxErr <= 1, { anchorX, maxErrorPx: Number(maxErr.toFixed(3)) });
const frames = [149, 75, 120, 90, 112, 140, 149, 75];
const fwd = frames.map((f) => cameraViewportAt(scene, f, 1920, 1080, (_n: any, t: number) => t));
const rev = [...frames].reverse().map((f) => cameraViewportAt(scene, f, 1920, 1080, (_n: any, t: number) => t)).reverse();
check("follow viewport is identical for forward and reverse seeks", JSON.stringify(fwd) === JSON.stringify(rev), { frames });
const handoff = {
  followEndFrame: cameraViewportAt(scene, 149, 1920, 1080, (_n: any, t: number) => t),
  pushStartFrame: cameraViewportAt(scene, 150, 1920, 1080, (_n: any, t: number) => t),
};
check("follow hands off to cam-push without a viewport jump at f150", Math.hypot(handoff.followEndFrame.x - handoff.pushStartFrame.x, handoff.followEndFrame.y - handoff.pushStartFrame.y) < 1, handoff);

// 3. pathMotion.followMorph tracks the evaluated morph path
const dynamic = SvgElementSchema.parse({
  id: "stage", type: "svg", layer: 2, rect: { x: 0, y: 0, w: 1920, h: 1080 }, bleed: true,
  viewBox: { x: 0, y: 0, w: 1920, h: 1080 }, preserveAspectRatio: "xMidYMid meet",
  nodes: [
    { id: "route", type: "path", transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 }, style: { opacity: 1, fill: "none", stroke: "none", strokeWidth: 1, visible: true }, geometry: { d: "M 0 0 L 100 0" }, morph: { d: "M 100 0 L 100 100", mode: "resample" } },
    { id: "marker", type: "path", transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 }, style: { opacity: 1, fill: "none", stroke: "none", strokeWidth: 1, visible: true }, geometry: { d: "M -4 -4 L 4 0 L -4 4 Z" }, pathMotion: { nodeId: "route", followMorph: true, orient: true, offset: 0 } },
  ],
  tracks: [
    { id: "morph", targetId: "route", property: "morphProgress", keyframes: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }] },
    { id: "progress", targetId: "marker", property: "pathProgress", keyframes: [{ frame: 0, value: 0.5 }, { frame: 10, value: 0.5 }] },
  ],
  defs: { gradients: [], masks: [] },
});
const routeNode = dynamic.nodes[0]!;
const morph10 = nodeMorphData(dynamic, routeNode, 10)!;
const expected10: Vec = pointAtProgress(samplePathData(morph10.d), 0.5);
const marker10 = evaluateSingleNode(dynamic, "marker", 10)!;
const marker0 = evaluateSingleNode(dynamic, "marker", 0)!;
check("followMorph marker moves onto the evaluated morph path", Math.hypot(marker10.pose.x - expected10.x, marker10.pose.y - expected10.y) <= 0.5, { expected10, pose10: { x: marker10.pose.x, y: marker10.pose.y } });
check("followMorph uses evaluated length (marker x/y changes as curve morphs)", Math.hypot(marker10.pose.x - marker0.pose.x, marker10.pose.y - marker0.pose.y) > 20, { pose0: { x: marker0.pose.x, y: marker0.pose.y }, pose10: { x: marker10.pose.x, y: marker10.pose.y } });
check("followMorph orients to the evaluated tangent", Math.abs(marker10.pose.rotation - 90) < 2, { rotation: marker10.pose.rotation });

const passed = checks.every((c) => c.pass);
writeFileSync("motion-v3-verification/regression/checks.json", `${JSON.stringify({ generatedAt: new Date().toISOString(), passed, checks }, null, 2)}\n`, "utf8");
console.log(`\n${passed ? "ALL REGRESSION CHECKS PASSED" : "REGRESSION FAILURES"} (${checks.filter((c) => c.pass).length}/${checks.length})`);
if (!passed) process.exit(1);
