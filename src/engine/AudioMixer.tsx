import { Audio, Sequence, staticFile } from "remotion";
import type { Timeline } from "../compiler/timeline";

/**
 * Frame-accurate audio bed. Ducking is precomputed by the compiler into
 * volume segments, so the mixer only places events.
 */
export function AudioMixer({ timeline }: { timeline: Timeline }) {
  return (
    <>
      {timeline.audio.map((event) => {
        const asset = timeline.assets.find((item) => item.id === event.assetId);
        if (!asset) return null;
        const duration = event.range.end - event.range.start;
        if (duration <= 0) return null;
        const hasFade = event.fadeInFrames > 0 || event.fadeOutFrames > 0;
        const volume = hasFade
          ? (frame: number): number => {
              const fadeIn = event.fadeInFrames > 0 ? Math.min(1, frame / event.fadeInFrames) : 1;
              const fadeOut =
                event.fadeOutFrames > 0
                  ? Math.min(1, Math.max(0, (duration - 1 - frame) / event.fadeOutFrames))
                  : 1;
              return Math.max(0, Math.min(1, event.volume * fadeIn * fadeOut));
            }
          : event.volume;
        return (
          <Sequence
            key={event.id}
            from={event.range.start}
            durationInFrames={duration}
            name={event.id}
            layout="none"
          >
            <Audio
              src={staticFile(asset.localPath)}
              volume={volume}
              startFrom={event.sourceInFrame}
            />
          </Sequence>
        );
      })}
    </>
  );
}
