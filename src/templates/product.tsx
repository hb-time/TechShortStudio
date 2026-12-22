import type { SceneContext } from "../engine/types";
import { renderElements } from "../engine/elements";

export function ProductTemplate({ ctx }: { ctx: SceneContext }) {
  return <>{renderElements(ctx)}</>;
}
