/**
 * Frame-accurate camera follow.
 *
 * A camera follow is a single action. Every rendered frame evaluates the
 * tracked SVG node (including parent transforms, pathMotion and morph), then
 * places the requested world point at a normalized screen anchor. This is
 * independent of camera key interpolation, so there is no drift between keys.
 */
import { cameraAt } from "./camera";
import { easeBezier } from "./bezier";
import { ease } from "../engine/easing";
import type { Easing, BezierPoints } from "../schema/common";
import type { CompiledScene, CompiledCameraFollow, CameraFollowZoomStage } from "./timeline";
import type { SvgElement } from "../schema/elements";
import { svgWorldCenter } from "../svg/evaluate";
import { resolveCameraKeyframes } from "../svg/cameraTracking";

function stageEase(stage: CameraFollowZoomStage, t: number): number {
  if (stage.easingBezier) return easeBezier(t, stage.easingBezier as BezierPoints);
  return ease((stage.easing ?? "easeInOut") as Easing, t);
}

/** Effective follow zoom at scene-relative flow frame (action-relative). */
export function followZoomAt(follow: CompiledCameraFollow, relativeFrame: number): number {
  const stages = follow.zoomStages;
  if (stages.length === 0) return follow.zoom;
  const sorted = [...stages].sort((a, b) => a.atFrame - b.atFrame);
  const first = sorted[0] as CameraFollowZoomStage;
  if (relativeFrame <= first.atFrame) return first.zoom;
  let previous = first;
  for (let index = 1; index < sorted.length; index += 1) {
    const next = sorted[index] as CameraFollowZoomStage;
    if (relativeFrame < next.atFrame) {
      const span = next.atFrame - previous.atFrame;
      const t = span <= 0 ? 1 : (relativeFrame - previous.atFrame) / span;
      return previous.zoom + (next.zoom - previous.zoom) * stageEase(next, t);
    }
    previous = next;
  }
  return previous.zoom;
}

function viewportForCenter(
  center: { x: number; y: number },
  follow: CompiledCameraFollow,
  width: number,
  height: number,
  zoom: number,
): { x: number; y: number; w: number; h: number } {
  const w = width / zoom;
  const h = height / zoom;
  return {
    x: center.x + follow.offsetX - follow.anchorX * width / zoom,
    y: center.y + follow.offsetY - follow.anchorY * height / zoom,
    w,
    h,
  };
}

function exactCenter(element: SvgElement, follow: CompiledCameraFollow, localFrame: number): { x: number; y: number } | null {
  return svgWorldCenter(element, follow.nodeId, localFrame);
}

/**
 * Exponential look-back average for smooth mode. It is a pure function of the
 * frame and the evaluated past boxes: random seeks and reverse playback agree.
 */
function smoothCenter(
  element: SvgElement,
  follow: CompiledCameraFollow,
  localFrame: number,
): { x: number; y: number } | null {
  const window = Math.max(1, follow.smoothingFrames);
  let weightSum = 0;
  let x = 0;
  let y = 0;
  for (let offset = 0; offset <= window; offset += 1) {
    const frame = localFrame - offset;
    if (frame < 0) break;
    const center = exactCenter(element, follow, frame);
    if (!center) continue;
    const weight = Math.pow(0.5, offset / Math.max(1, window / 2));
    weightSum += weight;
    x += center.x * weight;
    y += center.y * weight;
  }
  return weightSum > 0 ? { x: x / weightSum, y: y / weightSum } : null;
}

/** Viewport for one follow frame. Exact mode has no interpolation error. */
export function followViewportAt(
  element: SvgElement,
  follow: CompiledCameraFollow,
  localFrame: number,
  width: number,
  height: number,
  actionRelativeFrame: number,
): { x: number; y: number; w: number; h: number } | null {
  const center = follow.mode === "smooth" ? smoothCenter(element, follow, localFrame) : exactCenter(element, follow, localFrame);
  if (!center) return null;
  const zoom = followZoomAt(follow, actionRelativeFrame);
  return viewportForCenter(center, follow, width, height, zoom);
}

function findFollow(scene: CompiledScene, frame: number): CompiledCameraFollow | undefined {
  return (scene.cameraFollows ?? []).find((follow) => frame >= follow.start && frame < follow.end);
}

/**
 * The authoritative camera viewport for a frame.
 *
 * Follow actions override the legacy keyframe interpolation for their complete
 * inclusive range. Outside a follow action the old keyframe path is untouched.
 */
export function cameraViewportAt(
  scene: CompiledScene,
  frame: number,
  width: number,
  height: number,
  easing: (name: Easing, t: number) => number,
): { x: number; y: number; w: number; h: number } {
  const follow = findFollow(scene, frame);
  if (follow) {
    const element = scene.elements.find((item): item is SvgElement => item.id === follow.targetId && item.type === "svg");
    if (element) {
      const localFrame = frame - scene.range.start;
      const viewport = followViewportAt(element, follow, localFrame, width, height, frame - follow.start);
      if (viewport) return viewport;
    }
  }
  return cameraAt(resolveCameraKeyframes(scene, width, height), frame, width, height, easing);
}
