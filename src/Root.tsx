import type { CalculateMetadataFunction } from "remotion";
import { Composition } from "remotion";
import codeExecution from "../examples/code-execution.json";
import comparison from "../examples/comparison.json";
import dataStory from "../examples/data-story.json";
import productDemo from "../examples/product-demo.json";
import restApi from "../examples/rest-api.json";
import v02Features from "../examples/v02-features.json";
import { compileSpec } from "./compiler/compile";
import { TechShortVideo, type TechShortVideoProps } from "./engine/TechShortVideo";
import { formatDiagnostics } from "./schema/diagnostics";
import { VideoSpecSchema, type VideoSpec } from "./schema/spec";

function parseExample(raw: unknown, name: string): VideoSpec {
  const parsed = VideoSpecSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`示例 ${name} 不合法:\n${issues}`);
  }
  return parsed.data;
}

const calculateMetadata: CalculateMetadataFunction<TechShortVideoProps> = ({ props }) => {
  const result = compileSpec(props.spec);
  if (!result.ok) {
    throw new Error(
      `VideoSpec 编译失败:\n${formatDiagnostics(result.diagnostics)}`,
    );
  }
  return {
    durationInFrames: result.timeline.durationInFrames,
    fps: result.timeline.fps,
    width: result.timeline.width,
    height: result.timeline.height,
  };
};

const EXAMPLES: { id: string; raw: unknown }[] = [
  { id: "rest-api", raw: restApi },
  { id: "v02-features", raw: v02Features },
  { id: "comparison", raw: comparison },
  { id: "code-execution", raw: codeExecution },
  { id: "product-demo", raw: productDemo },
  { id: "data-story", raw: dataStory },
];

export function RemotionRoot() {
  const specs = EXAMPLES.map((example) => ({
    id: example.id,
    spec: parseExample(example.raw, example.id),
  }));

  return (
    <>
      <Composition
        id="TechShort"
        component={TechShortVideo}
        defaultProps={{ spec: specs[0]?.spec as VideoSpec, debug: false }}
        calculateMetadata={calculateMetadata}
      />
      {specs.map(({ id, spec }) => (
        <Composition
          key={id}
          id={`Example-${id}`}
          component={TechShortVideo}
          defaultProps={{ spec, debug: false }}
          calculateMetadata={calculateMetadata}
        />
      ))}
    </>
  );
}
