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
    if (keyframe.trackMode === "follow") {
      const baseFrame = (keyframe.trackBaseFrame ?? scene.range.start) - scene.range.start;
      const base = svgWorldRect(element, keyframe.trackNodeId, baseFrame);
      if (!base) return keyframe;
      const dx = box.x + box.w / 2 - (base.x + base.w / 2);
      const dy = box.y + box.h / 2 - (base.y + base.h / 2);
      return {
        ...keyframe,
        viewport: { ...keyframe.viewport, x: keyframe.viewport.x + dx, y: keyframe.viewport.y + dy },
      };
    }
    const zoom = Math.max(1, Math.min(3, width / Math.max(1, keyframe.viewport.w)));
    const result = viewportForTarget(width, height, box, zoom);
    return { ...keyframe, viewport: result.viewport };
  });
}
