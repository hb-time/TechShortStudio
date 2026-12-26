import { z } from "zod";
import { BezierPointsSchema, EasingSchema, IdSchema } from "./common";

const actionBase = {
  id: IdSchema,
  /** Scene-relative frame. The compiler converts it to a global frame. */
  atFrame: z.number().int().min(0),
  durationFrames: z.number().int().min(0).default(0),
  easing: EasingSchema.default("easeInOut"),
  /** Optional custom cubic-bezier curve; wins over the easing preset when set. */
  easingBezier: BezierPointsSchema.optional(),
};

const target = { targetId: IdSchema };

export const EnterActionSchema = z.object({
  ...actionBase,
  ...target,
  kind: z.literal("enter"),
});

export const ExitActionSchema = z.object({
  ...actionBase,
  ...target,
  kind: z.literal("exit"),
});

export const MoveActionSchema = z.object({
  ...actionBase,
  ...target,
  kind: z.literal("move"),
  payload: z.object({
    to: z.object({ x: z.number().finite(), y: z.number().finite() }),
  }),
});

export const StateActionSchema = z.object({
  ...actionBase,
  ...target,
  kind: z.literal("state"),
  payload: z.object({
    from: z.string().min(1),
    to: z.string().min(1),
  }),
});

export const FocusActionSchema = z.object({
  ...actionBase,
  kind: z.literal("focus"),
  payload: z.object({
    ids: z.array(IdSchema).min(1).max(2),
    mode: z.enum(["active", "context", "resolved", "hidden"]),
  }),
});

export const FlowActionSchema = z.object({
  ...actionBase,
  ...target,
  kind: z.literal("flow"),
  payload: z.object({
    fromNodeId: IdSchema,
    toNodeId: IdSchema,
  }),
});

export const HighlightActionSchema = z.object({
  ...actionBase,
  ...target,
  kind: z.literal("highlight"),
  payload: z.object({ line: z.number().int().min(0) }),
});

export const OutputActionSchema = z.object({
  ...actionBase,
  ...target,
  kind: z.literal("output"),
  payload: z.object({ count: z.number().int().min(0) }),
});

export const TypeActionSchema = z.object({
  ...actionBase,
  ...target,
  kind: z.literal("type"),
  payload: z.object({
    rowIndex: z.number().int().min(0),
    text: z.string().min(1),
  }),
});

export const ClickActionSchema = z.object({
  ...actionBase,
  ...target,
  kind: z.literal("click"),
  payload: z.object({ rowIndex: z.number().int().min(0) }),
});

export const ScrollActionSchema = z.object({
  ...actionBase,
  ...target,
  kind: z.literal("scroll"),
  payload: z.object({ offset: z.number().finite() }),
});

export const CaptionActionSchema = z.object({
  ...actionBase,
  kind: z.literal("caption"),
  payload: z.object({ text: z.string().min(1) }),
});

export const AudioActionSchema = z.object({
  ...actionBase,
  kind: z.literal("audio"),
  payload: z.object({
    assetId: IdSchema,
    volume: z.number().min(0).max(1).default(0.6),
    /** Source trim in integer frames; does not modify the original asset. */
    sourceInFrame: z.number().int().min(0).optional(),
    /** Exclusive source trim end in integer frames. */
    sourceOutFrame: z.number().int().min(1).optional(),
    /** Timeline fade-in frames (volume 0 → payload volume). */
    fadeInFrames: z.number().int().min(0).max(600).optional(),
    /** Timeline fade-out frames (payload volume → 0). */
    fadeOutFrames: z.number().int().min(0).max(600).optional(),
  }),
});

export const CameraFollowZoomStageSchema = z.object({
  /** Scene-relative to the follow action start. */
  atFrame: z.number().int().min(0).max(100_000),
  zoom: z.number().min(1).max(3),
  easing: EasingSchema.optional(),
  easingBezier: BezierPointsSchema.optional(),
});

export const CameraFollowSchema = z.object({
  targetId: IdSchema.optional(),
  nodeId: IdSchema,
  /** exact keeps the evaluated node on the anchor every frame; smooth filters it deterministically. */
  mode: z.enum(["exact", "smooth"]).default("exact"),
  /** Normalized screen-space anchor (0..1 of canvas width/height). */
  anchorX: z.number().min(0).max(1).default(0.5),
  anchorY: z.number().min(0).max(1).default(0.5),
  /** World-space offset applied to the evaluated node centre. */
  offsetX: z.number().finite().default(0),
  offsetY: z.number().finite().default(0),
  zoom: z.number().min(1).max(3).default(1.5),
  /** Look-back window for smooth mode; 0 makes it exact. */
  smoothingFrames: z.number().int().min(0).max(120).default(6),
  zoomStages: z.array(CameraFollowZoomStageSchema).max(8).default([]),
});

export const CameraActionSchema = z.object({
  ...actionBase,
  kind: z.literal("camera"),
  payload: z.object({
    targetId: IdSchema.optional(),
    /** Named shot: overview = whole canvas, detail = 1.5x, close = 2.2x. */
    preset: z.enum(["overview", "detail", "close"]).optional(),
    /** Explicit zoom wins over the preset. */
    zoom: z.number().min(1).max(3).optional(),
    /** One continuous screen-space follow shot; mutually exclusive with path. */
    follow: CameraFollowSchema.optional(),
    /** Sequential shots over durationFrames (path animation). */
    path: z
      .array(
        z.object({
          targetId: IdSchema,
          nodeId: IdSchema.optional(),
          /** center = keep the node centered; follow = translate camera with node movement without re-centering; unlock = stop tracking. */
          lock: z.enum(["center", "follow", "unlock"]).optional(),
          preset: z.enum(["overview", "detail", "close"]).optional(),
          zoom: z.number().min(1).max(3).optional(),
        }),
      )
      .min(1)
      .max(4)
      .optional(),
    /** Optional SVG child node inside targetId for node tracking. */
    nodeId: IdSchema.optional(),
    /** center = node centered; follow = camera follows node movement without re-centering; unlock = static camera while the node moves. */
    lock: z.enum(["center", "follow", "unlock"]).optional(),
    /** Optional per-step durations (must sum to durationFrames). */
    pathStepFrames: z.array(z.number().int().min(1)).max(4).optional(),
    /** Optional per-step easing/curve overrides (one entry per path step). */
    pathEasing: z
      .array(
        z.object({
          easing: EasingSchema.optional(),
          bezier: BezierPointsSchema.optional(),
        }),
      )
      .max(4)
      .optional(),
  }),
});

export const ChartActionSchema = z.object({
  ...actionBase,
  ...target,
  kind: z.literal("chart"),
  payload: z.object({
    reveal: z.number().int().min(0).optional(),
    highlightIndex: z.number().int().min(0).optional(),
  }),
});

export const VariableActionSchema = z.object({
  ...actionBase,
  ...target,
  kind: z.literal("variable"),
  payload: z.object({
    name: z.string().min(1),
    value: z.string(),
  }),
});

export const ActionSchema = z.discriminatedUnion("kind", [
  EnterActionSchema,
  ExitActionSchema,
  MoveActionSchema,
  StateActionSchema,
  FocusActionSchema,
  FlowActionSchema,
  HighlightActionSchema,
  OutputActionSchema,
  TypeActionSchema,
  ClickActionSchema,
  ScrollActionSchema,
  CaptionActionSchema,
  AudioActionSchema,
  CameraActionSchema,
  ChartActionSchema,
  VariableActionSchema,
]);

export type Action = z.infer<typeof ActionSchema>;
export type ActionKind = Action["kind"];

/** Action kinds that need a targetId pointing at a scene element. */
export const TARGETED_ACTION_KINDS = [
  "enter",
  "exit",
  "move",
  "state",
  "flow",
  "highlight",
  "output",
  "type",
  "click",
  "scroll",
  "chart",
  "variable",
] as const;
