import { z } from "zod";
import { IdSchema, SchemaVersionSchema, TemplateSchema, ThemeIdSchema } from "./common";
import { AssetSchema, MusicSchema, NarrationSchema, SceneSchema, SourceSchema } from "./scene";
import { BindingSchema } from "./bindings";

export const OutputSchema = z.object({
  width: z.number().int().min(320).max(3840),
  height: z.number().int().min(320).max(3840),
  fps: z.union([z.literal(24), z.literal(30), z.literal(60)]),
  format: z.literal("mp4"),
});
export type Output = z.infer<typeof OutputSchema>;

export const CaptionsSchema = z
  .object({
    enabled: z.boolean().default(true),
    position: z.enum(["bottom", "top"]).default("bottom"),
    /** Maximum lines rendered; longer captions are clamped (design lint warns). */
    maxLines: z.union([z.literal(1), z.literal(2)]).default(2),
    /** boxed (default): rounded card; plain: no background, text with soft shadow. */
    style: z.enum(["boxed", "plain"]).default("boxed"),
  })
  .default({ enabled: true, position: "bottom", maxLines: 2, style: "boxed" });

export const VideoSpecSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  id: IdSchema,
  language: z.string().min(2).default("zh-CN"),
  topic: z.string().min(1),
  audience: z.string().min(1),
  keyQuestion: z.string().min(1),
  takeaway: z.string().min(1),
  template: TemplateSchema,
  output: OutputSchema,
  themeId: ThemeIdSchema,
  targetDurationSec: z.number().positive().max(600),
  bpm: z.number().min(40).max(240),
  beatOffsetSec: z.number().min(0).max(10).default(0),
  sources: z.array(SourceSchema).default([]),
  assets: z.array(AssetSchema).default([]),
  narration: z.array(NarrationSchema).default([]),
  music: MusicSchema.optional(),
  captions: CaptionsSchema,
  /** Optional numeric parameter bindings (Studio / compiler). */
  bindings: z.array(BindingSchema).optional(),
  scenes: z.array(SceneSchema).min(1),
});
export type VideoSpec = z.infer<typeof VideoSpecSchema>;
export type VideoSpecInput = z.input<typeof VideoSpecSchema>;
