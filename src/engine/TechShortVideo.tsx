import { useMemo } from "react";
import { Sequence } from "remotion";
import { compileSpec } from "../compiler/compile";
import { formatDiagnostics } from "../schema/diagnostics";
import type { Timeline } from "../compiler/timeline";
import { getTheme } from "../theme/themes";
import { Stage } from "./Stage";
import { SceneRenderer } from "./SceneRenderer";
import { Captions } from "./Captions";
import { AudioMixer } from "./AudioMixer";
import { DebugOverlay } from "./DebugOverlay";

export type TechShortVideoProps = {
  spec: unknown;
  debug?: boolean;
};

export function compileOrThrow(spec: unknown): Timeline {
  const result = compileSpec(spec);
  if (!result.ok) {
    throw new Error(
      `VideoSpec 编译失败:\n${formatDiagnostics(result.diagnostics)}`,
    );
  }
  return result.timeline;
}

/** The single Remotion composition: spec in, deterministic frames out. */
export function TechShortVideo({ spec, debug = false }: TechShortVideoProps) {
  const timeline = useMemo(() => compileOrThrow(spec), [spec]);
  const theme = getTheme(timeline.themeId);

  return (
    <Stage theme={theme}>
      {timeline.scenes.map((scene) => (
        <Sequence
          key={scene.id}
          from={scene.range.start}
          durationInFrames={scene.range.end - scene.range.start}
          name={scene.id}
        >
          <SceneRenderer scene={scene} timeline={timeline} debug={debug} />
        </Sequence>
      ))}
      <Captions timeline={timeline} />
      <AudioMixer timeline={timeline} />
      {debug ? <DebugOverlay timeline={timeline} /> : null}
    </Stage>
  );
}
