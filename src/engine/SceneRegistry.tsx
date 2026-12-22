import type { Template } from "../schema";
import type { SceneContext } from "./types";
import { TEMPLATE_COMPONENTS } from "../templates";

export function getSceneRenderer(kind: Template) {
  return TEMPLATE_COMPONENTS[kind];
}

export function SceneRegistry({
  ctx,
}: {
  ctx: SceneContext;
}) {
  const Component = getSceneRenderer(ctx.scene.kind);
  return <Component ctx={ctx} />;
}
