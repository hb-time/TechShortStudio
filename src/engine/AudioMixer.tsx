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
              volume={event.volume}
              startFrom={event.startFromSec}
            />
          </Sequence>
        );
      })}
    </>
  );
}
