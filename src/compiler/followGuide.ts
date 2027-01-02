/**
 * Re-bake a follow-camera guide node's x/y tracks from the evaluated motion of
 * a source node. Used after editing linked parameters (e.g. moving a pen
 * clamp) so the designed camera sweep can be regenerated deterministically.
 */
import type { CameraFollowZoomStage } from "./timeline";
import type { Action } from "../schema/actions";
import type { SvgElement } from "../schema/elements";
import type { SvgKeyframe } from "../schema/svg";
import { followZoomAt } from "./cameraFollow";
import { svgWorldCenter } from "../svg/evaluate";

export interface FollowGuideOptions {
  action: Extract<Action, { kind: "camera" }>;
  element: SvgElement;
  sourceNodeId: string;
  guideNodeId: string;
  sceneDurationFrames: number;
  width: number;
  height: number;
  /** Optional extra world-space offset added to the sampled source centre. */
  offsetX?: number;
  offsetY?: number;
  /** Skip clamping to canvas bounds (default false: clamp like a designed shot). */
  noClamp?: boolean;
}

export type FollowGuideResult =
  | { ok: true; xKeys: SvgKeyframe[]; yKeys: SvgKeyframe[]; frames: number }
  | { ok: false; code: string; error: string };

function compressKeys(values: Array<{ frame: number; value: number }>): SvgKeyframe[] {
  const out: Array<{ frame: number; value: number }> = [];
  for (let index = 0; index < values.length; index += 1) {
    const current = values[index] as { frame: number; value: number };
    const previous = values[index - 1]?.value;
    const next = values[index + 1]?.value;
    if (index === 0 || index === values.length - 1 || previous !== current.value || next !== current.value) {
      out.push(current);
    }
  }
  return out.map((item) => ({ frame: item.frame, value: item.value, easing: "linear" as const }));
}

export function sampleFollowGuide(options: FollowGuideOptions): FollowGuideResult {
  const { action, element, sourceNodeId, guideNodeId, sceneDurationFrames, width, height } = options;
  const followPayload = action.payload.follow;
  if (!followPayload) return { ok: false, code: "NOT_FOLLOW", error: "相机动作不是 follow 模式" };
  const hasNode = (nodes: SvgElement["nodes"], id: string): boolean => {
    for (const node of nodes) {
      if (node.id === id) return true;
      if (hasNode(node.children, id)) return true;
    }
    return false;
  };
  if (!hasNode(element.nodes, sourceNodeId)) return { ok: false, code: "SOURCE_NOT_FOUND", error: `源节点 ${sourceNodeId} 不存在` };
  if (!hasNode(element.nodes, guideNodeId)) return { ok: false, code: "GUIDE_NOT_FOUND", error: `引导节点 ${guideNodeId} 不存在` };
  if (sourceNodeId === guideNodeId) return { ok: false, code: "SAME_NODE", error: "源节点与引导节点不能相同" };
  if (action.durationFrames <= 0) return { ok: false, code: "BAD_DURATION", error: "相机动作没有时长" };

  const start = Math.max(0, action.atFrame);
  const end = Math.min(sceneDurationFrames - 1, action.atFrame + action.durationFrames);
  if (end < start) return { ok: false, code: "OUT_OF_RANGE", error: "相机动作超出场景范围" };

  const compiledFollow = {
    actionId: action.id,
    sceneId: "scene",
    start: action.atFrame,
    end: action.atFrame + action.durationFrames,
    targetId: element.id,
    nodeId: followPayload.nodeId,
    mode: followPayload.mode,
    anchorX: followPayload.anchorX,
    anchorY: followPayload.anchorY,
    offsetX: followPayload.offsetX,
    offsetY: followPayload.offsetY,
    zoom: followPayload.zoom,
    smoothingFrames: followPayload.smoothingFrames,
    zoomStages: followPayload.zoomStages as CameraFollowZoomStage[],
  };

  const xValues: Array<{ frame: number; value: number }> = [];
  const yValues: Array<{ frame: number; value: number }> = [];
  let sampled = 0;
  for (let frame = start; frame <= end; frame += 1) {
    const center = svgWorldCenter(element, sourceNodeId, frame);
    if (!center) continue;
    const zoom = followZoomAt(compiledFollow, frame - action.atFrame);
    const viewportW = width / zoom;
    const viewportH = height / zoom;
    let x = center.x + (options.offsetX ?? 0);
    let y = center.y + (options.offsetY ?? 0);
    if (!options.noClamp) {
      x = Math.min(width - viewportW / 2, Math.max(viewportW / 2, x));
      y = Math.min(height - viewportH / 2, Math.max(viewportH / 2, y));
    }
    xValues.push({ frame, value: Number(x.toFixed(2)) });
    yValues.push({ frame, value: Number(y.toFixed(2)) });
    sampled += 1;
  }
  if (sampled === 0) return { ok: false, code: "NO_SAMPLES", error: "无法采样源节点位置" };
  return { ok: true, xKeys: compressKeys(xValues), yKeys: compressKeys(yValues), frames: sampled };
}
