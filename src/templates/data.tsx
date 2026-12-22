import type { SceneContext } from "../engine/types";
import { renderElements } from "../engine/elements";

export function DataTemplate({ ctx }: { ctx: SceneContext }) {
  return <>{renderElements(ctx)}</>;
}
