import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { CompiledScene, Timeline } from "../compiler/timeline";
import { cameraAt } from "../compiler/camera";
import { contentScale } from "../theme/layout";
import { getTheme } from "../theme/themes";
import { Camera } from "./Camera";
import { SceneRegistry } from "./SceneRegistry";
import { ease } from "./easing";
import { transitionStyle } from "./transitions";
import { resolveCameraKeyframes } from "../svg/cameraTracking";

export function SceneRenderer({
  scene,
  timeline,
  debug,
  editorHidden,
  editorSoloId,
}: {
  scene: CompiledScene;
  timeline: Timeline;
  debug: boolean;
  editorHidden?: Set<string>;
  editorSoloId?: string | null;
}) {
  const localFrame = useCurrentFrame();
  const frame = scene.range.start + localFrame;
  const theme = getTheme(timeline.themeId);
  const scale = contentScale(timeline.width, timeline.height);
  const viewport = cameraAt(
    resolveCameraKeyframes(scene, timeline.width, timeline.height),
    frame,
    timeline.width,
    timeline.height,
    ease,
  );

  const transition = scene.transitionIn;
  let style = transitionStyle("cut", 1, scale);
  if (transition.range && localFrame < transition.durationFrames) {
    const progress =
      transition.durationFrames <= 0 ? 1 : localFrame / transition.durationFrames;
    style = transitionStyle(transition.type, progress, scale);
  }

  const renderScene = scene.hideElements
    ? { ...scene, elements: [] }
    : scene;

  return (
    <AbsoluteFill
      style={{
        opacity: style.opacity,
        transform: `translateX(${style.translateX}px) scale(${style.scale})`,
        clipPath: style.clipPath,
      }}
    >
      <Camera
        viewport={viewport}
        canvasWidth={timeline.width}
        canvasHeight={timeline.height}
      >
        <SceneRegistry
          ctx={{
            timeline,
            scene: renderScene,
            theme,
            frame,
            localFrame,
            scale,
            debug,
            editorHidden,
            editorSoloId,
          }}
        />
      </Camera>
    </AbsoluteFill>
  );
}
