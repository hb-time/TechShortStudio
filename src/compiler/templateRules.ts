import { z } from "zod";
import type { SceneElement, Template } from "../schema";
import type { Diagnostic } from "../schema/diagnostics";
import type { SceneSpec } from "../schema/scene";

const TemplatePropsSchemas = {
  mechanism: z
    .object({ legend: z.boolean().default(true) })
    .strict(),
  comparison: z
    .object({ emphasizeScale: z.boolean().default(true) })
    .strict(),
  code: z
    .object({ showVariables: z.boolean().default(true) })
    .strict(),
  product: z
    .object({ showCursor: z.boolean().default(true) })
    .strict(),
  data: z
    .object({ showSource: z.boolean().default(true) })
    .strict(),
} satisfies Record<Template, z.ZodType<Record<string, unknown>>>;

export type TemplateProps = {
  [K in Template]: z.infer<(typeof TemplatePropsSchemas)[K]>;
};

export interface TemplatePropsResult {
  props: Record<string, unknown>;
  diagnostics: Diagnostic[];
}

export function parseTemplateProps(
  scene: SceneSpec,
  scenePath: string,
): TemplatePropsResult {
  const schema = TemplatePropsSchemas[scene.kind] as z.ZodType<Record<string, unknown>>;
  const parsed = schema.safeParse(scene.props);
  if (parsed.success) return { props: parsed.data, diagnostics: [] };
  return {
    props: {},
    diagnostics: parsed.error.issues.map((issue) => ({
      severity: "error" as const,
      code: "TEMPLATE_PROPS",
      message: `模板 ${scene.kind} 不接受该 props: ${issue.message}`,
      path: [scenePath, "props", ...issue.path.map(String)].join("."),
      sceneId: scene.id,
    })),
  };
}

/**
 * Structural rules per template. These are content-shape rules, not styling:
 * e.g. a mechanism scene without a flow cannot show a mechanism.
 */
export function validateTemplateScene(params: {
  scene: SceneSpec;
  elementsById: Map<string, SceneElement>;
  push: (diagnostic: Diagnostic) => void;
}): void {
  const { scene, elementsById, push } = params;
  const elements = [...elementsById.values()];
  const count = (type: SceneElement["type"]) =>
    elements.filter((element) => element.type === type).length;

  const error = (message: string) =>
    push({
      severity: "error",
      code: "TEMPLATE_RULE",
      message,
      path: `scenes.${scene.id}`,
      sceneId: scene.id,
    });

  switch (scene.kind) {
    case "mechanism": {
      if (count("flow") < 1) error("mechanism 场景至少需要一个 flow 元素来展示真实流向");
      if (count("node") < 2) error("mechanism 场景至少需要两个 node 元素");
      break;
    }
    case "comparison": {
      if (count("compare") !== 1) error("comparison 场景必须且只能有一个 compare 元素");
      break;
    }
    case "code": {
      if (count("code") < 1) error("code 场景至少需要一个 code 元素");
      break;
    }
    case "product": {
      const ui = elements.filter((element) => element.type === "ui");
      if (ui.length < 1) error("product 场景至少需要一个 ui 元素");
      for (const element of ui) {
        if (element.type === "ui" && !element.synthetic) {
          error(`ui 元素 ${element.id} 在 v0.1 中必须是合成界面（synthetic: true）并明确标注演示`);
        }
      }
      break;
    }
    case "data": {
      if (count("chart") < 1) error("data 场景至少需要一个 chart 元素");
      break;
    }
    default: {
      const exhaustive: never = scene.kind;
      error(`未知模板 ${String(exhaustive)}`);
    }
  }
}
