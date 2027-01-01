import { z } from "zod";
import { BezierPointsSchema, EasingSchema, IdSchema, RectSchema } from "./common";

/**
 * Native SVG scene graph + node-level property tracks (schema 0.3).
 *
 * The element owns an editable tree; every node keeps a stable id, local
 * transform, style and optional children. Tracks address nodes (or defs) by
 * stable id and evaluate from integer frames only — no browser clock, CSS or
 * SMIL state is involved.
 */
export const SVG_PROPERTIES = [
  "x",
  "y",
  "scaleX",
  "scaleY",
  "rotation",
  "anchorX",
  "anchorY",
  "letterSpacing",
  "opacity",
  "fill",
  "stroke",
  "strokeWidth",
  "trimStart",
  "trimEnd",
  "trimOffset",
  "pathProgress",
  "morphProgress",
  "dashOffset",
  "gradientAngle",
  "gradientStopOffset",
  "gradientStopColor",
  "gradientMorphProgress",
  "maskX",
  "maskY",
  "maskScale",
  "maskOpacity",
  "maskMorphProgress",
] as const;

export const SvgPropertySchema = z.enum(SVG_PROPERTIES);
export type SvgProperty = z.infer<typeof SvgPropertySchema>;

export const SvgNodeTypeSchema = z.enum([
  "g",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
]);
export type SvgNodeType = z.infer<typeof SvgNodeTypeSchema>;

export const SvgTransformSchema = z.object({
  x: z.number().finite().default(0),
  y: z.number().finite().default(0),
  scaleX: z.number().finite().min(0.001).max(1000).default(1),
  scaleY: z.number().finite().min(0.001).max(1000).default(1),
  /** Clockwise degrees around the anchor. */
  rotation: z.number().finite().min(-7200).max(7200).default(0),
  anchorX: z.number().finite().default(0),
  anchorY: z.number().finite().default(0),
});
export type SvgTransform = z.infer<typeof SvgTransformSchema>;

export const SvgStyleSchema = z.object({
  opacity: z.number().min(0).max(1).default(1),
  fill: z.string().max(120).default("none"),
  stroke: z.string().max(120).default("none"),
  strokeWidth: z.number().finite().min(0).max(1000).default(1),
  strokeDasharray: z.string().max(240).optional(),
  strokeLinecap: z.enum(["butt", "round", "square"]).optional(),
  strokeLinejoin: z.enum(["miter", "round", "bevel"]).optional(),
  fillRule: z.enum(["nonzero", "evenodd"]).optional(),
  visible: z.boolean().default(true),
  clipPathId: IdSchema.optional(),
  maskId: IdSchema.optional(),
});
export type SvgStyle = z.infer<typeof SvgStyleSchema>;

export const SvgGeometrySchema = z.object({
  d: z.string().max(200_000).optional(),
  points: z.string().max(50_000).optional(),
  text: z.string().max(5000).optional(),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  width: z.number().finite().optional(),
  height: z.number().finite().optional(),
  rx: z.number().finite().optional(),
  ry: z.number().finite().optional(),
  cx: z.number().finite().optional(),
  cy: z.number().finite().optional(),
  r: z.number().finite().optional(),
  x1: z.number().finite().optional(),
  y1: z.number().finite().optional(),
  x2: z.number().finite().optional(),
  y2: z.number().finite().optional(),
  fontFamily: z.string().max(200).optional(),
  fontSize: z.number().finite().min(1).max(2000).optional(),
  fontWeight: z.number().int().min(100).max(900).optional(),
  textAnchor: z.enum(["start", "middle", "end"]).optional(),
  letterSpacing: z.number().finite().optional(),
});
export type SvgGeometry = z.infer<typeof SvgGeometrySchema>;

export const SvgRepeatSchema = z.object({
  count: z.number().int().min(1).max(32).default(1),
  offsetX: z.number().finite().default(0),
  offsetY: z.number().finite().default(0),
  /** Frames each subsequent copy is delayed (stagger). */
  delayFrames: z.number().int().min(0).max(600).default(0),
});
export type SvgRepeat = z.infer<typeof SvgRepeatSchema>;

export const SvgPathMotionSchema = z
  .object({
    /** Inline path data, or a stable id of another path node in this element. */
    path: z.string().max(200_000).optional(),
    nodeId: IdSchema.optional(),
    /** Follow the referenced path's current morph geometry instead of its raw d. */
    followMorph: z.boolean().default(false),
    orient: z.boolean().default(true),
    /** Progress offset (0 = path start). */
    offset: z.number().min(0).max(1).default(0),
  })
  .refine((value) => Boolean(value.path) !== Boolean(value.nodeId), {
    message: "pathMotion 必须且只能提供 path 或 nodeId 之一",
  });
export type SvgPathMotion = z.infer<typeof SvgPathMotionSchema>;

export const SvgMorphSchema = z
  .object({
    d: z.string().max(200_000).optional(),
    nodeId: IdSchema.optional(),
    /** resample (default) keeps incompatible paths valid; reject fails compile. */
    mode: z.enum(["resample", "reject"]).default("resample"),
  })
  .refine((value) => Boolean(value.d) !== Boolean(value.nodeId), {
    message: "morph 必须且只能提供 d 或 nodeId 之一",
  });
export type SvgMorph = z.infer<typeof SvgMorphSchema>;

export interface SvgNode {
  id: string;
  type: SvgNodeType;
  name?: string;
  hidden: boolean;
  transform: SvgTransform;
  style: SvgStyle;
  geometry: SvgGeometry;
  repeat: SvgRepeat;
  pathMotion?: SvgPathMotion;
  morph?: SvgMorph;
  children: SvgNode[];
}

const DEFAULT_TRANSFORM: SvgTransform = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 };
const DEFAULT_STYLE: SvgStyle = { opacity: 1, fill: "none", stroke: "none", strokeWidth: 1, visible: true };
const DEFAULT_REPEAT: SvgRepeat = { count: 1, offsetX: 0, offsetY: 0, delayFrames: 0 };

export const SvgNodeSchema: z.ZodType<SvgNode> = z.lazy(() =>
  z.object({
    id: IdSchema,
    type: SvgNodeTypeSchema,
    name: z.string().max(200).optional(),
    hidden: z.boolean().default(false),
    transform: SvgTransformSchema.default(DEFAULT_TRANSFORM),
    style: SvgStyleSchema.default(DEFAULT_STYLE),
    geometry: SvgGeometrySchema.default({}),
    repeat: SvgRepeatSchema.default(DEFAULT_REPEAT),
    pathMotion: SvgPathMotionSchema.optional(),
    morph: SvgMorphSchema.optional(),
    children: z.array(SvgNodeSchema).max(5000).default([]),
  }),
);

export const SvgKeyframeSchema = z.object({
  frame: z.number().int().min(0),
  /** Number for geometry/transform, color string for fill/stroke. */
  value: z.union([z.number().finite(), z.string().max(120)]),
  easing: EasingSchema.default("easeInOut"),
  easingBezier: BezierPointsSchema.optional(),
  /** Optional deterministic spring from the previous keyframe to this one. */
  spring: z
    .object({
      stiffness: z.number().min(1).max(1000).default(170),
      damping: z.number().min(1).max(200).default(26),
      mass: z.number().min(0.1).max(20).default(1),
    })
    .optional(),
});
export type SvgKeyframe = z.infer<typeof SvgKeyframeSchema>;

export const SvgTrackSchema = z.object({
  id: IdSchema,
  /** Node id, or gradient/mask id for def-level tracks. */
  targetId: IdSchema,
  property: SvgPropertySchema,
  /** For gradientStopColor/gradientStopOffset: the stop index. Omit for a global stop shift. */
  stopIndex: z.number().int().min(0).max(31).optional(),
  keyframes: z.array(SvgKeyframeSchema).min(1).max(600),
});
export type SvgTrack = z.infer<typeof SvgTrackSchema>;

export const SvgGradientStopSchema = z.object({
  offset: z.number().min(0).max(1),
  color: z.string().min(1).max(120),
});
export const SvgGradientSchema = z.object({
  id: IdSchema,
  type: z.enum(["linear", "radial"]).default("linear"),
  x1: z.number().finite().default(0),
  y1: z.number().finite().default(0),
  x2: z.number().finite().default(1),
  y2: z.number().finite().default(0),
  cx: z.number().finite().default(0.5),
  cy: z.number().finite().default(0.5),
  r: z.number().finite().min(0).default(0.5),
  stops: z.array(SvgGradientStopSchema).min(2).max(32),
  /** Optional stop-count morph target; resampled by offset unless mode=reject refuses count changes. */
  morphStops: z.array(SvgGradientStopSchema).min(2).max(32).optional(),
  morphMode: z.enum(["resample", "reject"]).default("resample"),
});
export type SvgGradient = z.infer<typeof SvgGradientSchema>;

export const SvgMaskSchema = z.object({
  id: IdSchema,
  usage: z.enum(["clip", "mask"]).default("clip"),
  shape: z.enum(["rect", "circle", "path"]).default("rect"),
  x: z.number().finite().default(0),
  y: z.number().finite().default(0),
  w: z.number().finite().min(0).default(0),
  h: z.number().finite().min(0).default(0),
  cx: z.number().finite().default(0),
  cy: z.number().finite().default(0),
  r: z.number().finite().min(0).default(0),
  d: z.string().max(200_000).optional(),
  opacity: z.number().min(0).max(1).default(1),
  /** Mask shape morph. Path uses its own d; rect/circle are converted to a deterministic base path first. */
  morph: z
    .object({
      d: z.string().max(200_000),
      mode: z.enum(["resample", "reject"]).default("resample"),
    })
    .optional(),
});
export type SvgMask = z.infer<typeof SvgMaskSchema>;

export const SvgDefsSchema = z.object({
  gradients: z.array(SvgGradientSchema).max(200).default([]),
  masks: z.array(SvgMaskSchema).max(200).default([]),
});
export type SvgDefs = z.infer<typeof SvgDefsSchema>;
const DEFAULT_DEFS: SvgDefs = { gradients: [], masks: [] };

export const SvgViewBoxSchema = RectSchema.default({ x: 0, y: 0, w: 1080, h: 1920 });

/**
 * 一条「笔画」的可选联动：线端（path 的 trimEnd）与笔尖（pen 的 pathProgress）
 * 共享进度，并登记由这条笔画派生的命中/破框事件关键帧。
 * enabled=false 时两条轨道各自独立，允许有意分离；联动只是编辑器的一种模式。
 */
export const SvgStrokeLinkSchema = z.object({
  id: IdSchema,
  pathNodeId: IdSchema,
  penNodeId: IdSchema,
  enabled: z.boolean().default(false),
  /** Optional scene audio action whose start/duration follows head-arrival → tail-end. */
  audioActionId: IdSchema.optional(),
  /** Optional completion-only audio action (e.g. lock click) whose start follows the tail end. */
  completionAudioActionId: IdSchema.optional(),
  events: z
    .array(
      z.object({
        group: z.string().min(1).max(80),
        trackId: IdSchema,
        frame: z.number().int().min(0),
        trigger: z.boolean().default(false),
        /** 触发点在笔画上的设计进度（路径弧长比例）。时序变化时用它重算帧，避免二次编辑累积漂移。 */
        progress: z.number().min(0).max(1).default(0),
      }),
    )
    .max(300)
    .default([]),
});
export type SvgStrokeLink = z.infer<typeof SvgStrokeLinkSchema>;

export const SvgElementDataSchema = {
  type: z.literal("svg"),
  /** Original local SVG asset (for provenance/replacement); nodes are editable copies. */
  assetId: IdSchema.optional(),
  viewBox: SvgViewBoxSchema,
  preserveAspectRatio: z.string().max(80).default("xMidYMid meet"),
  nodes: z.array(SvgNodeSchema).min(1).max(2000),
  tracks: z.array(SvgTrackSchema).max(1500).default([]),
  links: z.array(SvgStrokeLinkSchema).max(20).optional(),
  defs: SvgDefsSchema.default(DEFAULT_DEFS),
};
export type SvgElementData = {
  assetId?: string;
  viewBox: { x: number; y: number; w: number; h: number };
  preserveAspectRatio: string;
  nodes: SvgNode[];
  tracks: SvgTrack[];
  links?: SvgStrokeLink[];
  defs: SvgDefs;
};
