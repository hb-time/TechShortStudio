import { z } from "zod";

export const SCHEMA_VERSION = "0.3" as const;
export const SUPPORTED_SCHEMA_VERSIONS = ["0.1", "0.2", "0.3"] as const;
export const SchemaVersionSchema = z.enum(SUPPORTED_SCHEMA_VERSIONS);
export type SchemaVersion = z.infer<typeof SchemaVersionSchema>;

/** Stable ids for scenes, elements, actions, sources, assets and narration. */
export const IdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
    "id 只能包含字母、数字、点、下划线和短横线，且必须以字母或数字开头",
  );

export const RectSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite().positive(),
  h: z.number().finite().positive(),
});
export type Rect = z.infer<typeof RectSchema>;

export const PointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});
export type Point = z.infer<typeof PointSchema>;

export const ToneSchema = z.enum([
  "neutral",
  "accent",
  "success",
  "error",
  "warning",
  "muted",
]);
export type Tone = z.infer<typeof ToneSchema>;

export const EasingSchema = z.enum(["linear", "easeInOut", "easeOut"]);
export type Easing = z.infer<typeof EasingSchema>;

/** CSS-style cubic-bezier control points (x1, y1, x2, y2). */
export const BezierPointsSchema = z.tuple([
  z.number().finite().min(0).max(1),
  z.number().finite().min(-2).max(3),
  z.number().finite().min(0).max(1),
  z.number().finite().min(-2).max(3),
]);
export type BezierPoints = z.infer<typeof BezierPointsSchema>;

export const TransitionSchema = z
  .object({
    type: z.enum(["cut", "fade", "slide", "wipe", "zoom"]),
    durationFrames: z.number().int().min(0).max(60),
  })
  .default({ type: "cut", durationFrames: 0 });
export type Transition = z.infer<typeof TransitionSchema>;

export const TemplateSchema = z.enum([
  "mechanism",
  "comparison",
  "code",
  "product",
  "data",
]);
export type Template = z.infer<typeof TemplateSchema>;

export const THEME_IDS = ["clean-light", "clean-dark", "warm-paper"] as const;
export const ThemeIdSchema = z.enum(THEME_IDS);
export type ThemeId = z.infer<typeof ThemeIdSchema>;
