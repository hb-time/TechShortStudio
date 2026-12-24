import { z } from "zod";
import { IdSchema, RectSchema, ToneSchema } from "./common";
import { SvgElementDataSchema } from "./svg";

const baseShape = {
  id: IdSchema,
  /** Higher layers render on top. Background/flow = 0-1, content = 2, overlays = 9. */
  layer: z.number().int().min(0).max(99).default(0),
  rect: RectSchema,
  /** Optional clockwise rotation in degrees around the rect center (editor + renderer). */
  rotation: z.number().min(-180).max(180).optional(),
  /** Human readable name used by diagnostics and the debug overlay. */
  label: z.string().optional(),
  /** Allow the element to leave the safe area (backgrounds only). */
  bleed: z.boolean().default(false),
};

export const TextElementSchema = z.object({
  ...baseShape,
  type: z.literal("text"),
  role: z
    .enum(["title", "headline", "body", "label", "caption", "mono", "metric"])
    .default("body"),
  content: z.string().min(1),
  align: z.enum(["left", "center", "right"]).default("left"),
  tone: ToneSchema.default("neutral"),
  animation: z.enum(["fade", "kinetic", "none"]).default("fade"),
  maxLines: z.number().int().min(1).max(8).optional(),
});

export const NodeElementSchema = z.object({
  ...baseShape,
  type: z.literal("node"),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  badge: z.string().optional(),
  tone: ToneSchema.default("neutral"),
  variant: z.enum(["card", "pill", "plain"]).default("card"),
});

export const PanelElementSchema = z.object({
  ...baseShape,
  type: z.literal("panel"),
  title: z.string().optional(),
  subtitle: z.string().optional(),
  variant: z.enum(["plain", "outline", "solid"]).default("outline"),
});

const CodeLineSchema = z.object({
  text: z.string(),
  tone: ToneSchema.default("neutral"),
});

const CodeVariableSchema = z.object({
  name: z.string().min(1),
  value: z.string(),
});

export const CodeElementSchema = z.object({
  ...baseShape,
  type: z.literal("code"),
  filename: z.string().optional(),
  language: z.string().default("ts"),
  lines: z.array(CodeLineSchema).min(1),
  output: z.array(CodeLineSchema).default([]),
  executionMode: z.enum(["none", "simulated", "verified"]).default("none"),
  variables: z.array(CodeVariableSchema).default([]),
});

const CompareOptionSchema = z.object({
  label: z.string().min(1),
  value: z.number().finite(),
  detail: z.string().optional(),
});

export const CompareElementSchema = z.object({
  ...baseShape,
  type: z.literal("compare"),
  unit: z.string().min(1),
  scaleMax: z.number().positive().optional(),
  optionA: CompareOptionSchema,
  optionB: CompareOptionSchema,
  verdict: z.string().optional(),
  /** Demo/synthetic values must be visibly labelled. */
  synthetic: z.boolean().default(true),
});

const UiRowSchema = z.object({
  kind: z.enum(["nav", "item", "input", "button", "result", "divider", "metric"]),
  label: z.string(),
  value: z.string().optional(),
  tone: ToneSchema.default("neutral"),
  appearAtState: z.string().optional(),
  disappearAtState: z.string().optional(),
});

export const UiElementSchema = z.object({
  ...baseShape,
  type: z.literal("ui"),
  variant: z.enum(["browser", "terminal", "app"]),
  title: z.string().min(1),
  url: z.string().optional(),
  rows: z.array(UiRowSchema).min(1),
  initialState: z.string().default("idle"),
  states: z.array(z.string().min(1)).default(["idle"]),
  synthetic: z.boolean().default(true),
  cursorLabel: z.string().optional(),
});

const ChartCategorySchema = z.object({
  label: z.string().min(1),
  value: z.number().finite(),
});

export const ChartElementSchema = z.object({
  ...baseShape,
  type: z.literal("chart"),
  chartType: z.enum(["bar", "line"]),
  unit: z.string().min(1),
  categories: z.array(ChartCategorySchema).min(1),
  axisMax: z.number().positive().optional(),
  sourceNote: z.string().min(1),
  synthetic: z.boolean().default(true),
});

export const ShapeElementSchema = z.object({
  ...baseShape,
  type: z.literal("shape"),
  shape: z.enum(["rect", "circle", "line", "arrow"]),
  tone: ToneSchema.default("neutral"),
  fill: z.boolean().default(false),
  direction: z.enum(["right", "down", "left", "up"]).default("right"),
});

const FlowEdgeSchema = z.object({
  fromId: IdSchema,
  toId: IdSchema,
  label: z.string().optional(),
  /** Optional local SVG path data; when present the signal follows this curve. */
  d: z.string().max(200_000).optional(),
});

export const FlowElementSchema = z.object({
  ...baseShape,
  type: z.literal("flow"),
  edges: z.array(FlowEdgeSchema).min(1),
  tone: ToneSchema.default("accent"),
});

export const AnnotationElementSchema = z.object({
  ...baseShape,
  type: z.literal("annotation"),
  /** Element this callout points at (must exist in the same scene). */
  targetId: IdSchema,
  label: z.string().min(1),
  tone: ToneSchema.default("accent"),
  side: z.enum(["top", "right", "bottom", "left"]).default("right"),
});

export const ImageElementSchema = z.object({
  ...baseShape,
  type: z.literal("image"),
  /** Must reference an asset of type "image" that exists under public/. */
  assetId: IdSchema,
  fit: z.enum(["cover", "contain"]).default("cover"),
  /** Corner radius in reference px (scaled by content scale). */
  radius: z.number().min(0).max(200).default(0),
  border: z.boolean().default(false),
  alt: z.string().optional(),
});

export const SvgElementSchema = z.object({
  ...baseShape,
  ...SvgElementDataSchema,
});

export const ElementSchema = z.discriminatedUnion("type", [
  TextElementSchema,
  NodeElementSchema,
  PanelElementSchema,
  CodeElementSchema,
  CompareElementSchema,
  UiElementSchema,
  ChartElementSchema,
  ShapeElementSchema,
  FlowElementSchema,
  AnnotationElementSchema,
  ImageElementSchema,
  SvgElementSchema,
]);
export type SceneElement = z.infer<typeof ElementSchema>;
export type ElementType = SceneElement["type"];
export type TextElement = z.infer<typeof TextElementSchema>;
export type NodeElement = z.infer<typeof NodeElementSchema>;
export type PanelElement = z.infer<typeof PanelElementSchema>;
export type CodeElement = z.infer<typeof CodeElementSchema>;
export type CompareElement = z.infer<typeof CompareElementSchema>;
export type UiElement = z.infer<typeof UiElementSchema>;
export type ChartElement = z.infer<typeof ChartElementSchema>;
export type ShapeElement = z.infer<typeof ShapeElementSchema>;
export type FlowElement = z.infer<typeof FlowElementSchema>;
export type AnnotationElement = z.infer<typeof AnnotationElementSchema>;
export type ImageElement = z.infer<typeof ImageElementSchema>;
export type SvgElement = z.infer<typeof SvgElementSchema>;
