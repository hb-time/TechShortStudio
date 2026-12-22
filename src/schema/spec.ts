import { z } from "zod";
import { IdSchema, TemplateSchema, ThemeIdSchema } from "./common";
import { AssetSchema, MusicSchema, NarrationSchema, SceneSchema, SourceSchema } from "./scene";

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
  })
  .default({ enabled: true, position: "bottom" });

export const VideoSpecSchema = z.object({
  schemaVersion: z.literal("0.1"),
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
  scenes: z.array(SceneSchema).min(1),
});
export type VideoSpec = z.infer<typeof VideoSpecSchema>;
export type VideoSpecInput = z.input<typeof VideoSpecSchema>;
