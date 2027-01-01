import { z } from "zod";
import { IdSchema } from "./common";

/** Numeric fields that a parameter binding may drive. */
export const BindingTargetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("svgKeyframe"),
    sceneId: IdSchema,
    elementId: IdSchema,
    trackId: IdSchema,
    frame: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal("svgNodeProperty"),
    sceneId: IdSchema,
    elementId: IdSchema,
    nodeId: IdSchema,
    property: z.enum(["x", "y", "scaleX", "scaleY", "rotation", "anchorX", "anchorY"]),
  }),
  z.object({
    kind: z.literal("elementRect"),
    sceneId: IdSchema,
    elementId: IdSchema,
    property: z.enum(["x", "y", "w", "h"]),
  }),
]);
export type BindingTarget = z.infer<typeof BindingTargetSchema>;

/**
 * A parameter binding writes a number to a target field.
 *
 * - A root binding (no expression / empty expression) exposes the target's
 *   current value as a parameter that other bindings can reference.
 * - A derived binding evaluates its restricted arithmetic expression and
 *   overwrites the target. Expressions may reference other binding ids.
 */
export const BindingSchema = z.object({
  id: IdSchema,
  label: z.string().max(80).optional(),
  target: BindingTargetSchema,
  expression: z.string().max(240).optional(),
  enabled: z.boolean().default(true),
});
export type ParameterBinding = z.infer<typeof BindingSchema>;
