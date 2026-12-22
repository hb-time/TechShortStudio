import type { Template } from "../schema";
import type { SceneContext } from "../engine/types";
import { MechanismTemplate } from "./mechanism";
import { ComparisonTemplate } from "./comparison";
import { CodeTemplate } from "./code";
import { ProductTemplate } from "./product";
import { DataTemplate } from "./data";

export const TEMPLATE_COMPONENTS: Record<
  Template,
  (props: { ctx: SceneContext }) => React.ReactNode
> = {
  mechanism: MechanismTemplate,
  comparison: ComparisonTemplate,
  code: CodeTemplate,
  product: ProductTemplate,
  data: DataTemplate,
};
