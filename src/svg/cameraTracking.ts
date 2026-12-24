import type { CompiledScene, CameraKeyframe } from "../compiler/timeline";
import type { SvgElement } from "../schema/elements";
import { viewportForTarget } from "../compiler/camera";
import { svgWorldRect } from "./evaluate";

/**
 * Recompute keyframes that track an SVG child node at each keyframe's own
 * frame. The node is evaluated in viewBox space, mapped into canvas space once,
 * then handed to the normal camera interpolation — no double transforms.
 */
export function resolveCameraKeyframes(
  scene: CompiledScene,
  width: number,
  height: number,
): CameraKeyframe[] {
  if (!scene.camera.some((keyframe) => keyframe.trackElementId && keyframe.trackNodeId)) return scene.camera;
  return scene.camera.map((keyframe) => {
    if (!keyframe.trackElementId || !keyframe.trackNodeId) return keyframe;
    const element = scene.elements.find((item): item is SvgElement => item.id === keyframe.trackElementId && item.type === "svg");
    if (!element) return keyframe;
    const localFrame = keyframe.frame - scene.range.start;
    const box = svgWorldRect(element, keyframe.trackNodeId, localFrame);
    if (!box) return keyframe;
    const zoom = Math.max(1, Math.min(3, width / Math.max(1, keyframe.viewport.w)));
    const result = viewportForTarget(width, height, box, zoom);
    return { ...keyframe, viewport: result.viewport };
  });
}
