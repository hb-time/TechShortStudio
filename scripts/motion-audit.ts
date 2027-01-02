/**
 * Independent motion audit for a delivered work.
 *
 * Reads the compiled timeline (not the rendered pixels) and reports, per frame:
 * camera pan/zoom velocity, scene-boundary camera jumps, whether the tracked
 * subject stays inside the viewport, and whether the caption band overlaps the
 * tracked subject. It also exports the flagged frames as PNG stills so each
 * numeric flag can be looked at.
 *
 * Usage:
 *   npx tsx scripts/motion-audit.ts docs/studio/motion-design/product/final-video-spec.json
 *   npx tsx scripts/motion-audit.ts <spec> --out out/audit-product
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { compileSpec } from "../src/compiler/compile";
import { cameraViewportAt } from "../src/compiler/cameraFollow";
import { resolveCameraKeyframes } from "../src/svg/cameraTracking";
import { svgWorldRect } from "../src/svg/evaluate";
import { ease } from "../src/engine/easing";
import { VideoSpecSchema } from "../src/schema/spec";
import { getTheme } from "../src/theme/themes";
import { captionRect } from "../src/theme/layout";
import type { Rect } from "../src/schema/common";
import { flagString, parseArgs } from "./lib";

const args = parseArgs(process.argv.slice(2));
const specPath = flagString(args, "spec") ?? args.positionals[0];
if (!specPath) {
  console.error("用法：npx tsx scripts/motion-audit.ts <spec.json> [--out out/audit] [--subject id]");
  process.exit(2);
}
const outDir = flagString(args, "out") ?? "out/audit";

const spec = VideoSpecSchema.parse(JSON.parse(readFileSync(resolve(specPath), "utf8")));
const compiled = compileSpec(spec);
if (!compiled.ok) {
  console.error(compiled.diagnostics.map((item) => `${item.code}: ${item.message}`).join("\n"));
  process.exit(1);
}
const timeline = compiled.timeline;
const theme = getTheme(timeline.themeId);
const captionBox = captionRect(theme, timeline.width, timeline.height);

interface Flag {
  frame: number;
  kind: string;
  detail: string;
  subject?: string;
}

const flags: Flag[] = [];
let previous: { viewport: Rect; frame: number; scene: string } | null = null;
const scenes = timeline.scenes.map((scene) => {
  const camera = resolveCameraKeyframes(scene, timeline.width, timeline.height);
  const start = scene.range.start;
  const end = scene.range.end;
  let maxPan = 0;
  let maxPanFrame = start;
  let maxZoomStep = 0;
  let maxZoomFrame = start;
  let minZoom = Infinity;
  let maxZoom = 0;
  const subjectFrames = new Map<string, number>();
  const overlapFrames = new Map<string, number>();
  const anchorErrors: { frame: number; errorPx: number }[] = [];

  const trackedNode = scene.actions
    .filter((item) => item.action.kind === "camera" && "payload" in item.action && item.action.payload)
    .flatMap((item) => {
      const payload = (item.action as {
        payload: { targetId?: string; nodeId?: string; follow?: { targetId?: string; nodeId?: string } };
      }).payload;
      const targetId = payload.follow?.targetId ?? payload.targetId;
      const nodeId = payload.follow?.nodeId ?? payload.nodeId;
      return targetId && nodeId ? [{ elementId: targetId, nodeId }] : [];
    });

  const sceneStartViewport = cameraViewportAt(scene, start, timeline.width, timeline.height, ease);
  const sceneEndViewport = cameraViewportAt(scene, end - 1, timeline.width, timeline.height, ease);
  if (previous) {
    const dx = Math.abs(sceneStartViewport.x - previous.viewport.x);
    const dy = Math.abs(sceneStartViewport.y - previous.viewport.y);
    const dz = Math.abs(sceneStartViewport.w - previous.viewport.w) / timeline.width;
    if (dx > 24 || dy > 24 || dz > 0.02) {
      flags.push({
        frame: start,
        kind: "scene-jump",
        detail: `scene ${scene.id} enters at pan Δ${Math.round(dx)}/${Math.round(dy)} px, zoom Δ${(dz * 100).toFixed(1)}% vs ${previous.scene} end`,
      });
    }
  }
  previous = { viewport: sceneEndViewport, frame: end - 1, scene: scene.id };

  for (let frame = start; frame < end; frame += 1) {
    const local = frame - start;
    const viewport = cameraViewportAt(scene, frame, timeline.width, timeline.height, ease);
    const zoom = timeline.width / Math.max(1, viewport.w);
    minZoom = Math.min(minZoom, zoom);
    maxZoom = Math.max(maxZoom, zoom);
    if (frame > start) {
      const prior = cameraViewportAt(scene, frame - 1, timeline.width, timeline.height, ease);
      const pan = Math.abs(viewport.x - prior.x) + Math.abs(viewport.y - prior.y);
      if (pan > maxPan) {
        maxPan = pan;
        maxPanFrame = frame;
      }
      if (pan > 26) {
        flags.push({ frame, kind: "pan-spike", detail: `camera moves ${pan.toFixed(0)} px in one frame (zoom ${zoom.toFixed(2)})` });
      }
      const zoomStep = Math.abs(viewport.w - prior.w) / timeline.width;
      if (zoomStep > maxZoomStep) {
        maxZoomStep = zoomStep;
        maxZoomFrame = frame;
      }
      if (zoomStep > 0.02) {
        flags.push({ frame, kind: "zoom-spike", detail: `zoom changes ${(zoomStep * 100).toFixed(1)}% in one frame` });
      }
    }

    // Primary subject = the element currently in the active focus state. Camera
    // tracking is preferred when it exists, otherwise the element's own rect.
    const activeIds = new Set(
      scene.focusRanges
        .filter((range) => range.state === "active" && frame >= range.range.start && frame < range.range.end)
        .map((range) => range.elementId),
    );
    const targets: { elementId: string; nodeId?: string }[] = [];
    for (const elementId of activeIds) {
      const nodeId = trackedNode.find((item) => item.elementId === elementId)?.nodeId;
      targets.push({ elementId, nodeId });
    }
    if (targets.length === 0) {
      for (const [index, item] of trackedNode.entries()) {
        if (index === 0) targets.push(item);
      }
    }
    for (const target of targets) {
      const element = scene.elements.find((item) => item.id === target.elementId);
      if (!element) continue;
      let box: Rect | null = null;
      if (element.type === "svg" && target.nodeId) {
        const world = svgWorldRect(element, target.nodeId, local);
        box = world;
      } else if (element.type !== "svg") {
        box = element.rect;
      }
      if (!box) continue;
      const key = `${element.id}${target.nodeId ? `:${target.nodeId}` : ""}`;
      const screen = {
        x: (box.x - viewport.x) * (timeline.width / viewport.w),
        y: (box.y - viewport.y) * (timeline.height / viewport.h),
        w: box.w * (timeline.width / viewport.w),
        h: box.h * (timeline.height / viewport.h),
      };
      const inside =
        screen.x >= -2 &&
        screen.y >= -2 &&
        screen.x + screen.w <= timeline.width + 2 &&
        screen.y + screen.h <= timeline.height + 2;
      if (!inside) {
        subjectFrames.set(key, (subjectFrames.get(key) ?? 0) + 1);
        if ((subjectFrames.get(key) ?? 0) === 1) {
          flags.push({ frame, kind: "subject-out", subject: key, detail: `subject box leaves the frame: x${Math.round(screen.x)} y${Math.round(screen.y)} ${Math.round(screen.w)}×${Math.round(screen.h)}` });
        }
      }
      const overlapW = Math.min(screen.x + screen.w, captionBox.x + captionBox.w) - Math.max(screen.x, captionBox.x);
      const overlapH = Math.min(screen.y + screen.h, captionBox.y + captionBox.h) - Math.max(screen.y, captionBox.y);
      if (overlapW > 0 && overlapH > 0) {
        overlapFrames.set(key, (overlapFrames.get(key) ?? 0) + 1);
        if ((overlapFrames.get(key) ?? 0) === 1) {
          flags.push({ frame, kind: "caption-overlap", subject: key, detail: `subject intersects the caption band by ${Math.round(overlapW)}×${Math.round(overlapH)} px` });
        }
      }
    }

    // Anchor tracking error only while the camera is actively tracking this node.
    const tracked = trackedNode[0];
    if (tracked) {
      for (let ki = 0; ki < camera.length - 1; ki += 1) {
        const key = camera[ki]!;
        const next = camera[ki + 1]!;
        if (key.trackElementId !== tracked.elementId || key.trackNodeId !== tracked.nodeId) continue;
        if (Math.abs(key.viewport.w - next.viewport.w) > 0.5) continue;
        if (frame < key.frame || frame >= next.frame) continue;
        const element = scene.elements.find((item) => item.id === tracked.elementId);
        if (element && element.type === "svg") {
          const world = svgWorldRect(element, tracked.nodeId, local);
          if (world) {
            const scale = timeline.width / Math.max(1, viewport.w);
            const dx = world.x + world.w / 2 - (viewport.x + viewport.w / 2);
            const dy = world.y + world.h / 2 - (viewport.y + viewport.h / 2);
            anchorErrors.push({ frame, errorPx: Math.hypot(dx, dy) * scale });
          }
        }
        break;
      }
    }
  }

  const sortedErrors = [...anchorErrors].sort((a, b) => a.errorPx - b.errorPx);
  const p95 = sortedErrors.length > 0 ? sortedErrors[Math.min(sortedErrors.length - 1, Math.floor(sortedErrors.length * 0.95))]!.errorPx : 0;
  return {
    scene: scene.id,
    range: [start, end - 1],
    zoom: [Number(minZoom.toFixed(2)), Number(maxZoom.toFixed(2))],
    maxPanPerFrame: Number(maxPan.toFixed(1)),
    maxPanFrame,
    maxZoomStepPct: Number((maxZoomStep * 100).toFixed(1)),
    maxZoomFrame,
    subjectOutFrames: [...subjectFrames.entries()],
    captionOverlapFrames: [...overlapFrames.entries()],
    anchor: anchorErrors.length > 0
      ? {
          frames: anchorErrors.length,
          maxPx: Number(Math.max(...anchorErrors.map((item) => item.errorPx)).toFixed(2)),
          p95Px: Number(p95.toFixed(2)),
          meanPx: Number((anchorErrors.reduce((sum, item) => sum + item.errorPx, 0) / anchorErrors.length).toFixed(2)),
          curve: anchorErrors.map((item) => ({ frame: item.frame, errorPx: Number(item.errorPx.toFixed(2)) })),
        }
      : null,
  };
});

mkdirSync(resolve(outDir), { recursive: true });
const flaggedFrames = [...new Set(flags.map((flag) => flag.frame))].slice(0, 24);
for (const frame of flaggedFrames) {
  const target = resolve(outDir, `flag-${String(frame).padStart(4, "0")}.png`);
  const result = spawnSync(
    "npx",
    ["tsx", "scripts/still.ts", "--spec", specPath, "--frame", String(frame), "--out", target],
    { encoding: "utf8", shell: true },
  );
  if (result.status !== 0) {
    console.error(`still failed at ${frame}: ${result.stderr.slice(-300)}`);
  }
}

// Flag runs where the same issue repeats for many consecutive frames (long holds).
const grouped: Flag[] = [];
for (const flag of flags) {
  const last = grouped[grouped.length - 1];
  if (last && last.kind === flag.kind && last.subject === flag.subject && flag.frame - last.frame <= 1) continue;
  grouped.push(flag);
}

const report = {
  spec: specPath,
  id: spec.id,
  output: { width: timeline.width, height: timeline.height, fps: timeline.fps, frames: timeline.durationInFrames },
  captionBox,
  scenes,
  flags: grouped,
  stills: flaggedFrames.map((frame) => `flag-${String(frame).padStart(4, "0")}.png`),
};
writeFileSync(resolve(outDir, "motion-audit.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");

console.log(`[audit] ${spec.id} ${timeline.width}×${timeline.height} ${timeline.durationInFrames}f`);
for (const scene of scenes) {
  console.log(
    `  ${scene.scene} f${scene.range[0]}-${scene.range[1]} · zoom ${scene.zoom[0]}–${scene.zoom[1]} · max pan ${scene.maxPanPerFrame}px @f${scene.maxPanFrame} · max zoom step ${scene.maxZoomStepPct}% @f${scene.maxZoomFrame}`,
  );
  if (scene.subjectOutFrames.length) console.log(`    out-of-frame: ${scene.subjectOutFrames.map(([k, v]) => `${k} ${v}f`).join(", ")}`);
  if (scene.captionOverlapFrames.length) console.log(`    caption overlap: ${scene.captionOverlapFrames.map(([k, v]) => `${k} ${v}f`).join(", ")}`);
  if (scene.anchor) console.log(`    anchor error: max ${scene.anchor.maxPx}px · p95 ${scene.anchor.p95Px}px · mean ${scene.anchor.meanPx}px`);
}
console.log(`  flags: ${grouped.length}`);
for (const flag of grouped.slice(0, 40)) console.log(`    f${flag.frame} ${flag.kind}${flag.subject ? ` ${flag.subject}` : ""} — ${flag.detail}`);
console.log(`  stills: ${flaggedFrames.length} in ${outDir}`);
