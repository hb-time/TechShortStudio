import type { SceneElement } from "../schema";
import type { SceneContext } from "./types";
import { ElementRenderer } from "./ElementRenderer";

export function sortedElements(elements: SceneElement[]): SceneElement[] {
  return elements
    .map((element, index) => ({ element, index }))
    .sort((a, b) => a.element.layer - b.element.layer || a.index - b.index)
    .map(({ element }) => element);
}

export function renderElements(ctx: SceneContext) {
  return sortedElements(ctx.scene.elements).map((element) => (
    <ElementRenderer key={element.id} element={element} ctx={ctx} />
  ));
}
