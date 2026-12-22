export interface BeatConfig {
  bpm: number;
  beatOffsetSec: number;
  fps: number;
}

/**
 * Absolute frame of beat `index`. Computed from absolute time on every call so
 * rounding never accumulates across beats.
 */
export function beatFrame(index: number, config: BeatConfig): number {
  const seconds = config.beatOffsetSec + (index * 60) / config.bpm;
  return Math.round(seconds * config.fps);
}

/** All beat frames inside [0, durationInFrames). */
export function beatFrames(durationInFrames: number, config: BeatConfig): number[] {
  const frames: number[] = [];
  for (let i = 0; ; i += 1) {
    const frame = beatFrame(i, config);
    if (frame >= durationInFrames) break;
    if (frame >= 0) frames.push(frame);
    if (i > 100000) break;
  }
  return frames;
}

/** Exact (unrounded) beat time in frames, used for drift tests. */
export function idealBeatFrame(index: number, config: BeatConfig): number {
  return (config.beatOffsetSec + (index * 60) / config.bpm) * config.fps;
}

