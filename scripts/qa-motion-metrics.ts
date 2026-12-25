/**
 * Audit helper: per-frame camera pan/zoom and scene-boundary jumps for the
 * three delivered works. Reads the compiled timeline only; no stills, no
 * rendering. The independent subject-tracking measurement is in
 * docs/studio/qa/anchor-independent.json.
 *
 *   npx tsx scripts/qa-motion-metrics.ts
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { compileSpec } from "../src/compiler/compile";
import { cameraAt } from "../src/compiler/camera";
import { resolveCameraKeyframes } from "../src/svg/cameraTracking";
import { ease } from "../src/engine/easing";
import { VideoSpecSchema } from "../src/schema/spec";
import type { Rect } from "../src/schema/common";

const works = ["product", "technical", "brand"] as const;
const out: { generatedAt: string; works: Record<string, unknown> } = { generatedAt: new Date().toISOString(), works: {} };
for (const work of works) {
  const raw = JSON.parse(readFileSync(resolve("docs/studio/motion-design", work, "final-video-spec.json"), "utf8"));
  const spec = VideoSpecSchema.parse(raw);
  const compiled = compileSpec(spec);
  if (!compiled.ok) throw new Error(`${work}: compile failed`);
  const timeline = compiled.timeline;
  const scenes: Record<string, unknown>[] = [];
  let previousEnd: Rect | null = null;
  for (const scene of timeline.scenes) {
    const camera = resolveCameraKeyframes(scene, timeline.width, timeline.height);
    let maxPan = 0;
    let maxPanFrame = scene.range.start;
    let maxZoomStep = 0;
    let maxZoomFrame = scene.range.start;
    let jump: { dx: number; dy: number; dzPct: number } | null = null;
    if (previousEnd) {
      const start = cameraAt(camera, 0, timeline.width, timeline.height, ease);
      jump = {
        dx: Math.round(Math.abs(start.x - previousEnd.x)),
        dy: Math.round(Math.abs(start.y - previousEnd.y)),
        dzPct: Number((Math.abs(start.w - previousEnd.w) / timeline.width * 100).toFixed(1)),
      };
    }
    for (let frame = scene.range.start + 1; frame < scene.range.end; frame += 1) {
      const local = frame - scene.range.start;
      const current = cameraAt(camera, local, timeline.width, timeline.height, ease);
      const prior = cameraAt(camera, local - 1, timeline.width, timeline.height, ease);
      const pan = Math.abs(current.x - prior.x) + Math.abs(current.y - prior.y);
      const zoomStep = Math.abs(current.w - prior.w) / timeline.width;
      if (pan > maxPan) { maxPan = pan; maxPanFrame = frame; }
      if (zoomStep > maxZoomStep) { maxZoomStep = zoomStep; maxZoomFrame = frame; }
    }
    previousEnd = cameraAt(camera, scene.range.end - scene.range.start - 1, timeline.width, timeline.height, ease);
    const cameraActions = scene.actions.filter((item) => item.action.kind === "camera");
    const pathCameras = cameraActions.filter((item) => item.action.kind === "camera" && "path" in item.action.payload && Array.isArray(item.action.payload.path)).length;
    scenes.push({
      scene: scene.id,
      frames: [scene.range.start, scene.range.end - 1],
      cameraActions: cameraActions.length,
      pathCameras,
      maxPanPerFramePx: Number(maxPan.toFixed(1)),
      maxPanFrame,
      maxZoomStepPct: Number((maxZoomStep * 100).toFixed(1)),
      maxZoomFrame,
      boundaryJump: jump,
    });
  }
  out.works[work] = { output: [timeline.width, timeline.height], frames: timeline.durationInFrames, scenes };
  console.log(`${work}: ${JSON.stringify(scenes)}`);
}
mkdirSync(resolve("docs/studio/qa"), { recursive: true });
writeFileSync(resolve("docs/studio/qa/camera-metrics.json"), `${JSON.stringify(out, null, 2)}\n`, "utf8");
