import { useMemo } from "react";
import { Sequence } from "remotion";
import { compileSpec } from "../compiler/compile";
import { formatDiagnostics } from "../schema/diagnostics";
import type { Timeline } from "../compiler/timeline";
import type { PreparedCodeTokens } from "../prepare/codeTokens";
import { getTheme } from "../theme/themes";
import { Stage } from "./Stage";
import { SceneRenderer } from "./SceneRenderer";
import { Captions } from "./Captions";
import { AudioMixer } from "./AudioMixer";
import { DebugOverlay } from "./DebugOverlay";
import { FontLoader } from "./FontLoader";
import { CodeTokensContext } from "./CodeTokensContext";
import { AssetBaseUrlContext } from "./AssetBaseUrl";

export type TechShortVideoProps = {
  spec: unknown;
  debug?: boolean;
  /** Code Hike tokens prepared before rendering (optional; falls back to the built-in tokenizer). */
  codeTokens?: PreparedCodeTokens;
  /** Load the locally generated CJK subset when it exists. */
  useSubsetFont?: boolean;
  /**
   * Editor-preview only (Studio): hide these element ids from the preview
   * without changing the spec. Never set by render scripts or CLI output.
   */
  editorHiddenIds?: string[];
  /** Editor-preview only: show only this element locally (solo mode). */
  editorSoloId?: string | null;
  /** Disable audio tags when rendering silent frames in a plain DOM (mobile still/frame capture). */
  disableAudio?: boolean;
  /** Optional asset root URL (for example an immutable Android render asset snapshot). */
  assetBaseUrl?: string | null;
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
export function TechShortVideo({
  spec,
  debug = false,
  codeTokens,
  useSubsetFont = false,
  editorHiddenIds,
  editorSoloId = null,
  disableAudio = false,
  assetBaseUrl = null,
}: TechShortVideoProps) {
  const timeline = useMemo(() => compileOrThrow(spec), [spec]);
  const theme = getTheme(timeline.themeId);
  const editorHidden = useMemo(() => new Set(editorHiddenIds ?? []), [editorHiddenIds]);

  return (
    <CodeTokensContext.Provider value={codeTokens}>
      <AssetBaseUrlContext.Provider value={assetBaseUrl ?? null}>
        <Stage theme={theme}>
          <FontLoader enabled={useSubsetFont} />
          {timeline.scenes.map((scene) => (
            <Sequence
              key={scene.id}
              from={scene.range.start}
              durationInFrames={scene.range.end - scene.range.start}
              name={scene.id}
            >
              <SceneRenderer
                scene={scene}
                timeline={timeline}
                debug={debug}
                editorHidden={editorHidden}
                editorSoloId={editorSoloId}
              />
            </Sequence>
          ))}
          <Captions timeline={timeline} />
          {disableAudio ? null : <AudioMixer timeline={timeline} />}
          {debug ? <DebugOverlay timeline={timeline} /> : null}
        </Stage>
      </AssetBaseUrlContext.Provider>
    </CodeTokensContext.Provider>
  );
}
