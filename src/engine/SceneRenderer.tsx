import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { CompiledScene, Timeline } from "../compiler/timeline";
import { cameraAt } from "../compiler/camera";
import { contentScale } from "../theme/layout";
import { getTheme } from "../theme/themes";
import { Camera } from "./Camera";
import { SceneRegistry } from "./SceneRegistry";
import { ease } from "./easing";

export function SceneRenderer({
  scene,
  timeline,
  debug,
}: {
  scene: CompiledScene;
  timeline: Timeline;
  debug: boolean;
}) {
  const localFrame = useCurrentFrame();
  const frame = scene.range.start + localFrame;
  const theme = getTheme(timeline.themeId);
  const scale = contentScale(timeline.width, timeline.height);
  const viewport = cameraAt(
    scene.camera,
    frame,
    timeline.width,
    timeline.height,
    ease,
  );

  const transition = scene.transitionIn;
  let opacity = 1;
  let translateX = 0;
  if (transition.range && localFrame < transition.durationFrames) {
    const raw = transition.durationFrames <= 0 ? 1 : localFrame / transition.durationFrames;
    const progress = ease("easeOut", Math.min(1, Math.max(0, raw)));
    if (transition.type === "fade" || transition.type === "slide") opacity = progress;
    if (transition.type === "slide") translateX = (1 - progress) * 80 * scale;
  }

  return (
    <AbsoluteFill
      style={{
        opacity,
        transform: `translateX(${translateX}px)`,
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
            scene,
            theme,
            frame,
            localFrame,
            scale,
            debug,
          }}
        />
      </Camera>
    </AbsoluteFill>
  );
}
