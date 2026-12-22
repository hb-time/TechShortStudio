import type { SceneContext } from "../engine/types";
import { renderElements } from "../engine/elements";

export function CodeTemplate({ ctx }: { ctx: SceneContext }) {
  return <>{renderElements(ctx)}</>;
}
