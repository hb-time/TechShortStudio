import { z } from "zod";
import { ActionSchema } from "./actions";
import { IdSchema, TemplateSchema, TransitionSchema } from "./common";
import { ElementSchema } from "./elements";

export const LayoutSchema = z.object({
  /** Grid columns used by relayout; default is 1 (portrait/square) or 2 (landscape). */
  columns: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  /** Spacing multiplier: compact 0.7, normal 1, roomy 1.4. */
  density: z.enum(["compact", "normal", "roomy"]).optional(),
});
export type SceneLayout = z.infer<typeof LayoutSchema>;

export const SceneSchema = z.object({
  id: IdSchema,
  kind: TemplateSchema,
  purpose: z.string().min(1),
  durationFrames: z.number().int().positive(),
  transitionIn: TransitionSchema,
  /** Elements that start in the active focus state. At most two (comparison). */
  focusIds: z.array(IdSchema).max(2).default([]),
  /** Elements that stay visible as low-distraction context. */
  contextIds: z.array(IdSchema).default([]),
  /** Optional layer whitelist. Elements on other layers are hidden. */
  visibleLayers: z.array(z.number().int().min(0)).optional(),
  /** Output-only track hide: skip all elements in final render. */
  hideElements: z.boolean().optional(),
  /** Layout hints consumed by relayout (v0.2). */
  layout: LayoutSchema.optional(),
  elements: z.array(ElementSchema).min(1),
  actions: z.array(ActionSchema).default([]),
  narrationIds: z.array(IdSchema).default([]),
  sourceIds: z.array(IdSchema).default([]),
  /** Template-specialized, validated by the compiler's template rules. */
  props: z.record(z.string(), z.unknown()).default({}),
});
export type SceneSpec = z.infer<typeof SceneSchema>;

export const SourceSchema = z.object({
  id: IdSchema,
  title: z.string().min(1),
  url: z.string().url(),
  checkedAt: z.string().min(1),
  claimNote: z.string().min(1),
});
export type Source = z.infer<typeof SourceSchema>;

export const AssetSchema = z.object({
  id: IdSchema,
  /** Path relative to public/, e.g. assets/audio/click.mp3 */
  localPath: z.string().min(1),
  type: z.enum(["image", "audio", "font", "video", "data"]),
  license: z.string().min(1),
  attribution: z.string().default(""),
  synthetic: z.boolean().default(false),
});
export type Asset = z.infer<typeof AssetSchema>;

export const NarrationSchema = z.object({
  id: IdSchema,
  text: z.string().min(1),
  startMs: z.number().min(0),
  endMs: z.number().positive(),
  audioAssetId: IdSchema.optional(),
  /** Source in-point for the voice-over asset; left trim advances this. */
  sourceInFrame: z.number().int().min(0).optional(),
});
export type Narration = z.infer<typeof NarrationSchema>;

export const MusicSchema = z.object({
  assetId: IdSchema,
  volume: z.number().min(0).max(1).default(0.2),
  /** Music volume while narration is speaking. */
  duckTo: z.number().min(0).max(1).default(0.06),
  /** Optional global start (frames); defaults to the whole timeline. */
  startFrame: z.number().int().min(0).optional(),
  /** Optional length in frames; defaults to end of timeline. */
  durationFrames: z.number().int().min(1).optional(),
  /** Source in-point in the asset; left trim advances this without editing the file. */
  sourceInFrame: z.number().int().min(0).optional(),
});
export type Music = z.infer<typeof MusicSchema>;
