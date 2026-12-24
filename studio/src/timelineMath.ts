/**
 * Pure timeline trim math shared by narration/music drag handles.
 *
 * A left trim must move the timeline start and the audio source in-point by the
 * same amount. The amount is bounded by the source in-point (cannot read before
 * source frame 0), the timeline start (cannot start before timeline frame 0) and
 * the segment length (at least one frame must remain).
 */
export function clampLeftTrimDelta(
  delta: number,
  base: { start: number; sourceIn: number; duration: number },
): number {
  const lower = Math.max(-base.sourceIn, -base.start);
  const upper = Math.max(0, base.duration - 1);
  const clamped = Math.min(upper, Math.max(lower, Math.round(delta)));
  return clamped === 0 ? 0 : clamped;
}

/** SVG keyframe drag: integer frames, optionally snapped to the nearest beat. */
export function snapSvgKeyDelta(
  rawDeltaFrames: number,
  primaryGlobalFrame: number,
  beatFrames: number[],
  snapEnabled: boolean,
  thresholdFrames = 3,
): number {
  const raw = Math.round(rawDeltaFrames);
  if (!snapEnabled) return raw;
  const target = primaryGlobalFrame + raw;
  let best: number | null = null;
  for (const beat of beatFrames) {
    const distance = Math.abs(beat - target);
    if (distance <= thresholdFrames && (best === null || distance < Math.abs(best - target))) best = beat;
  }
  return best === null ? raw : best - primaryGlobalFrame;
}
