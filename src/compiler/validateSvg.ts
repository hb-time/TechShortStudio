import type { SvgElement } from "../schema/elements";
import type { SvgNode, SvgProperty } from "../schema/svg";
import { parsePoints, parsePathData, morphCompatibility, shapeToPathData } from "../svg/path";
import { trackConflicts } from "../svg/evaluate";

export interface SvgDiagnosticSink {
  error: (code: string, message: string, extra?: Record<string, unknown>) => void;
  warn: (code: string, message: string, extra?: Record<string, unknown>) => void;
}

const NUMERIC: SvgProperty[] = [
  "x",
  "y",
  "scaleX",
  "scaleY",
  "rotation",
  "anchorX",
  "anchorY",
  "letterSpacing",
  "opacity",
  "strokeWidth",
  "trimStart",
  "trimEnd",
  "trimOffset",
  "pathProgress",
  "morphProgress",
  "dashOffset",
  "gradientAngle",
  "gradientStopOffset",
  "gradientMorphProgress",
  "maskX",
  "maskY",
  "maskScale",
  "maskOpacity",
  "maskMorphProgress",
];

function paintOk(value: string): boolean {
  if (value === "none" || value === "transparent") return true;
  if (/^#[0-9a-f]{3,8}$/i.test(value)) return true;
  if (/^rgba?\(/i.test(value)) return true;
  if (/^[a-z]+$/i.test(value)) return true;
  if (/^url\(#[A-Za-z0-9._-]+\)$/.test(value)) return true;
  return false;
}

function referenceId(value: string): string | null {
  const match = value.match(/^url\(#([A-Za-z0-9._-]+)\)$/);
  return match?.[1] ?? null;
}

export function validateSvgElement(element: SvgElement, sceneDuration: number, sink: SvgDiagnosticSink): void {
  const nodeIds = new Set<string>();
  const nodeById = new Map<string, SvgNode>();
  const stack: SvgNode[] = [...element.nodes];
  while (stack.length > 0) {
    const node = stack.pop() as SvgNode;
    if (!node.id) {
      sink.error("SVG_NODE_ID", "SVG 节点缺少稳定 id");
      continue;
    }
    if (nodeIds.has(node.id)) sink.error("SVG_DUPLICATE_ID", `SVG 节点 id 重复: ${node.id}`);
    nodeIds.add(node.id);
    nodeById.set(node.id, node);
    stack.push(...node.children);
    const g = node.geometry;
    if (node.type === "path") {
      if (!g.d) sink.error("SVG_GEOMETRY", `path 节点 ${node.id} 缺少 d`);
      else {
        try {
          parsePathData(g.d);
        } catch (error) {
          sink.error("SVG_PATH", `path 节点 ${node.id} 的 d 无效: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    if (node.type === "rect" && ((g.width ?? 0) <= 0 || (g.height ?? 0) <= 0)) {
      sink.error("SVG_GEOMETRY", `rect 节点 ${node.id} 的 width/height 必须大于 0`);
    }
    if (node.type === "circle" && (g.r ?? 0) <= 0) sink.error("SVG_GEOMETRY", `circle 节点 ${node.id} 的 r 必须大于 0`);
    if (node.type === "ellipse" && ((g.rx ?? 0) <= 0 || (g.ry ?? 0) <= 0)) {
      sink.error("SVG_GEOMETRY", `ellipse 节点 ${node.id} 的 rx/ry 必须大于 0`);
    }
    if (node.type === "polyline" || node.type === "polygon") {
      const points = parsePoints(g.points ?? "");
      if (points.length < 2) sink.error("SVG_GEOMETRY", `${node.type} 节点 ${node.id} 至少需要 2 个点`);
    }
    if (node.type === "text" && !g.text) sink.warn("SVG_TEXT_EMPTY", `text 节点 ${node.id} 没有文本内容`);
    if (node.pathMotion?.path) {
      try {
        parsePathData(node.pathMotion.path);
      } catch (error) {
        sink.error("SVG_PATH", `节点 ${node.id} 的 pathMotion 无效: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (node.pathMotion?.nodeId && !nodeById.has(node.pathMotion.nodeId)) {
      // Node may appear later in the stack; verified after the walk.
    }
    if (node.morph?.d) {
      try {
        parsePathData(node.morph.d);
      } catch (error) {
        sink.error("SVG_MORPH", `节点 ${node.id} 的 morph 目标路径无效: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (node.geometry.d) {
        try {
          const compat = morphCompatibility(node.geometry.d, node.morph.d);
          if (!compat.compatible && node.morph.mode === "reject") {
            sink.error("SVG_MORPH_INCOMPATIBLE", `节点 ${node.id} 的 morph 路径不兼容且要求 reject: ${compat.reason}`);
          } else if (!compat.compatible) {
            sink.warn("SVG_MORPH_RESAMPLE", `节点 ${node.id} 的 morph 将按弧长重采样: ${compat.reason}`);
          }
        } catch {
          // Individual path diagnostics are reported above.
        }
      }
    }
    for (const paint of [node.style.fill, node.style.stroke]) {
      if (!paintOk(paint)) sink.error("SVG_PAINT", `节点 ${node.id} 使用了不允许的 paint ${paint}`);
    }
    for (const [label, ref] of [
      ["clipPathId", node.style.clipPathId],
      ["maskId", node.style.maskId],
    ] as const) {
      if (ref && !element.defs.masks.some((mask) => mask.id === ref && (label === "clipPathId" ? mask.usage === "clip" : mask.usage === "mask"))) {
        sink.error("SVG_REF", `节点 ${node.id} 的 ${label} 引用了不存在的 ${label === "clipPathId" ? "clipPath" : "mask"} ${ref}`);
      }
    }
  }
  for (const node of nodeById.values()) {
    if (node.pathMotion?.nodeId && !nodeById.has(node.pathMotion.nodeId)) {
      sink.error("SVG_REF", `节点 ${node.id} 的 pathMotion nodeId ${node.pathMotion.nodeId} 不存在`);
    }
    if (node.pathMotion?.followMorph) {
      const target = node.pathMotion.nodeId ? nodeById.get(node.pathMotion.nodeId) : undefined;
      if (!target?.morph) {
        sink.warn(
          "SVG_PATH_MOTION_MORPH",
          `节点 ${node.id} 的 pathMotion 要求跟随 morph，但目标路径没有 morph，将回退到原始路径`,
        );
      }
    }
    if (node.morph?.nodeId && !nodeById.has(node.morph.nodeId)) {
      sink.error("SVG_REF", `节点 ${node.id} 的 morph nodeId ${node.morph.nodeId} 不存在`);
    }
    if (node.morph?.nodeId && node.type === "path") {
      const target = nodeById.get(node.morph.nodeId);
      if (target?.type !== "path" || !target.geometry.d) {
        sink.error("SVG_MORPH", `节点 ${node.id} 的 morph 目标 ${node.morph.nodeId} 必须是带 d 的 path`);
      }
    }
  }

  const gradientIds = new Set<string>();
  for (const gradient of element.defs.gradients) {
    if (gradientIds.has(gradient.id)) sink.error("SVG_DUPLICATE_ID", `渐变 id 重复: ${gradient.id}`);
    gradientIds.add(gradient.id);
    if (gradient.stops.length < 2) sink.error("SVG_GRADIENT", `渐变 ${gradient.id} 至少需要 2 个 stop`);
    const stops = [...gradient.stops].sort((a, b) => a.offset - b.offset);
    stops.forEach((stop, index) => {
      if (stops[index - 1] && stop.offset === stops[index - 1]!.offset) {
        sink.warn("SVG_GRADIENT_STOP", `渐变 ${gradient.id} 有重复 offset ${stop.offset}`);
      }
    });
    if (gradient.morphStops) {
      if (gradient.morphStops.length < 2) sink.error("SVG_GRADIENT_MORPH", `渐变 ${gradient.id} 的 morphStops 至少需要 2 个 stop`);
      if (gradient.morphMode === "reject" && gradient.morphStops.length !== gradient.stops.length) {
        sink.error("SVG_GRADIENT_MORPH", `渐变 ${gradient.id} 的 morph 要求 stop 数量一致（${gradient.stops.length} → ${gradient.morphStops.length}）`);
      }
    }
  }
  const maskIds = new Set<string>();
  for (const mask of element.defs.masks) {
    if (maskIds.has(mask.id)) sink.error("SVG_DUPLICATE_ID", `遮罩/裁剪 id 重复: ${mask.id}`);
    maskIds.add(mask.id);
    if (mask.shape === "path") {
      if (!mask.d) sink.error("SVG_MASK", `clipPath/mask ${mask.id} 缺少 d`);
      else {
        try {
          parsePathData(mask.d);
        } catch (error) {
          sink.error("SVG_MASK", `clipPath/mask ${mask.id} 的 d 无效: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    } else if (mask.shape === "rect" && (mask.w <= 0 || mask.h <= 0)) {
      sink.error("SVG_MASK", `clipPath/mask ${mask.id} 的 rect 尺寸必须大于 0`);
    } else if (mask.shape === "circle" && mask.r <= 0) {
      sink.error("SVG_MASK", `clipPath/mask ${mask.id} 的 circle r 必须大于 0`);
    }
    if (mask.morph) {
      try {
        parsePathData(mask.morph.d);
        const basePath = mask.shape === "path"
          ? mask.d
          : shapeToPathData(mask.shape, { x: mask.x, y: mask.y, w: mask.w, h: mask.h, cx: mask.cx, cy: mask.cy, r: mask.r });
        if (basePath) {
          const compat = morphCompatibility(basePath, mask.morph.d);
          if (!compat.compatible && mask.morph.mode === "reject") {
            sink.error("SVG_MASK_MORPH", `clipPath/mask ${mask.id} 的 morph 不兼容且要求 reject: ${compat.reason}`);
          }
        }
      } catch (error) {
        sink.error("SVG_MASK_MORPH", `clipPath/mask ${mask.id} 的 morph 目标无效: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  for (const conflict of trackConflicts(element)) sink.error("SVG_TRACK_CONFLICT", conflict);

  const trackIds = new Set<string>();
  for (const track of element.tracks) {
    if (trackIds.has(track.id)) sink.error("SVG_TRACK_ID", `属性轨道 id 重复: ${track.id}`);
    trackIds.add(track.id);
    const isGradient = track.property === "gradientAngle" || track.property === "gradientStopOffset" || track.property === "gradientStopColor" || track.property === "gradientMorphProgress";
    const isMask = track.property === "maskX" || track.property === "maskY" || track.property === "maskScale" || track.property === "maskOpacity" || track.property === "maskMorphProgress";
    if (isGradient && !gradientIds.has(track.targetId)) {
      sink.error("SVG_TRACK_TARGET", `轨道 ${track.id} 的目标 ${track.targetId} 不是本元素中的渐变`);
    } else if (isMask && !maskIds.has(track.targetId)) {
      sink.error("SVG_TRACK_TARGET", `轨道 ${track.id} 的目标 ${track.targetId} 不是本元素中的裁剪/遮罩`);
    } else if (!isGradient && !isMask && !nodeIds.has(track.targetId)) {
      sink.error("SVG_TRACK_TARGET", `轨道 ${track.id} 的目标节点 ${track.targetId} 不存在`);
    }
    if (track.property === "gradientStopColor" || track.property === "gradientStopOffset") {
      const gradient = element.defs.gradients.find((item) => item.id === track.targetId);
      if (track.property === "gradientStopColor" && track.stopIndex === undefined) {
        sink.error("SVG_TRACK_STOP", `轨道 ${track.id} 的 gradientStopColor 必须指定 stopIndex`);
      }
      if (track.stopIndex !== undefined && gradient && track.stopIndex >= gradient.stops.length) {
        sink.error("SVG_TRACK_STOP", `轨道 ${track.id} 的 stopIndex ${track.stopIndex} 超出 ${gradient.stops.length} 个 stop`);
      }
    }
    const seenFrames = new Set<number>();
    for (const keyframe of track.keyframes) {
      if (seenFrames.has(keyframe.frame)) sink.error("SVG_KEYFRAME_FRAME", `轨道 ${track.id} 在帧 ${keyframe.frame} 有重复关键帧`);
      seenFrames.add(keyframe.frame);
      if (keyframe.frame >= sceneDuration) {
        sink.error("SVG_KEYFRAME_FRAME", `轨道 ${track.id} 的关键帧 ${keyframe.frame} 超出场景时长 ${sceneDuration}`);
      }
      const numericProperty = NUMERIC.includes(track.property);
      if (numericProperty && typeof keyframe.value !== "number") {
        sink.error("SVG_KEYFRAME_VALUE", `轨道 ${track.id}（${track.property}）的关键帧必须是数字`);
      }
      if (!numericProperty && typeof keyframe.value !== "string") {
        sink.error("SVG_KEYFRAME_VALUE", `轨道 ${track.id}（${track.property}）的关键帧必须是颜色/字符串`);
      }
      if (!numericProperty && typeof keyframe.value === "string" && !paintOk(keyframe.value)) {
        sink.error("SVG_KEYFRAME_VALUE", `轨道 ${track.id} 的关键帧颜色不允许: ${keyframe.value}`);
      }
      if (track.property === "opacity" && typeof keyframe.value === "number" && (keyframe.value < 0 || keyframe.value > 1)) {
        sink.error("SVG_KEYFRAME_VALUE", `轨道 ${track.id} 的 opacity 必须在 0..1`);
      }
      if ((track.property === "trimStart" || track.property === "trimEnd" || track.property === "pathProgress" || track.property === "morphProgress") && typeof keyframe.value === "number" && (keyframe.value < 0 || keyframe.value > 1)) {
        sink.error("SVG_KEYFRAME_VALUE", `轨道 ${track.id} 的 ${track.property} 必须在 0..1`);
      }
    }
  }
  for (const node of nodeById.values()) {
    for (const paint of [node.style.fill, node.style.stroke]) {
      const ref = referenceId(paint);
      if (ref && !gradientIds.has(ref)) sink.error("SVG_REF", `节点 ${node.id} 引用了不存在的渐变 ${ref}`);
    }
  }
}
