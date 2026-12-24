import type { Music, Narration } from "../schema";
import type { AudioEvent, FrameRange } from "./timeline";

export function msToFrame(ms: number, fps: number): number {
  return Math.round((ms / 1000) * fps);
}

export function frameToMs(frame: number, fps: number): number {
  return (frame / fps) * 1000;
}

export interface AudioActionInput {
  id: string;
  frame: number;
  durationFrames: number;
  assetId: string;
  volume: number;
  sourceInFrame?: number;
  sourceOutFrame?: number;
  fadeInFrames?: number;
  fadeOutFrames?: number;
}

export interface AudioCompileResult {
  events: AudioEvent[];
  voiceRanges: FrameRange[];
}

/**
 * Builds the audio bed:
 * - narration with an audio asset becomes a voice event;
 * - the music track is split at every narration boundary so ducking is a
 *   precomputed, testable volume segment instead of a runtime guess;
 * - sound-effect actions become short events at their exact frame.
 */
export function compileAudioEvents(params: {
  fps: number;
  durationInFrames: number;
  narration: Narration[];
  music?: Music;
  audioActions: AudioActionInput[];
}): AudioCompileResult {
  const events: AudioEvent[] = [];
  const voiceRanges: FrameRange[] = [];

  for (const item of params.narration) {
    if (!item.audioAssetId) continue;
    const range = {
      start: msToFrame(item.startMs, params.fps),
      end: msToFrame(item.endMs, params.fps),
    };
    voiceRanges.push(range);
    events.push({
      id: `voice-${item.id}`,
      assetId: item.audioAssetId,
      range,
      volume: 1,
      kind: "voice",
      sourceInFrame: Math.max(0, Math.round(item.sourceInFrame ?? 0)),
      sourceOutFrame:
        Math.max(1, Math.round(item.sourceInFrame ?? 0)) + Math.max(1, range.end - range.start),
      fadeInFrames: 0,
      fadeOutFrames: 0,
    });
  }

  if (params.music) {
    const musicStart = Math.max(0, Math.min(params.durationInFrames, Math.round(params.music.startFrame ?? 0)));
    const musicEnd = Math.max(
      musicStart,
      Math.min(
        params.durationInFrames,
        musicStart + Math.round(params.music.durationFrames ?? params.durationInFrames - musicStart),
      ),
    );
    const boundaries = new Set<number>([musicStart, musicEnd]);
    for (const voice of voiceRanges) {
      if (voice.start > musicStart && voice.start < musicEnd) boundaries.add(voice.start);
      if (voice.end > musicStart && voice.end < musicEnd) boundaries.add(voice.end);
    }
    const sorted = [...boundaries].sort((a, b) => a - b);
    const segments: { range: FrameRange; volume: number; ducked: boolean }[] = [];
    for (let i = 0; i < sorted.length - 1; i += 1) {
      const start = sorted[i] as number;
      const end = sorted[i + 1] as number;
      if (end <= start) continue;
      const mid = (start + end) / 2;
      const ducked = voiceRanges.some((v) => mid >= v.start && mid < v.end);
      const volume = ducked
        ? (params.music.duckTo as number)
        : (params.music.volume as number);
      const last = segments[segments.length - 1];
      if (last && last.volume === volume && last.range.end === start) {
        last.range = { start: last.range.start, end };
      } else {
        segments.push({ range: { start, end }, volume, ducked });
      }
    }
    segments.forEach((segment, index) => {
      events.push({
        id: `music-${index}`,
        assetId: (params.music as Music).assetId,
        range: segment.range,
        volume: segment.volume,
        kind: "music",
        sourceInFrame: ((params.music as Music).sourceInFrame ?? 0) + segment.range.start - musicStart,
        sourceOutFrame: ((params.music as Music).sourceInFrame ?? 0) + segment.range.end - musicStart,
        fadeInFrames: 0,
        fadeOutFrames: 0,
        ducked: segment.ducked,
      });
    });
  }

  for (const action of params.audioActions) {
    const sourceInFrame = Math.max(0, Math.round(action.sourceInFrame ?? 0));
    const duration = Math.max(1, action.durationFrames);
    events.push({
      id: `sfx-${action.id}`,
      assetId: action.assetId,
      range: {
        start: action.frame,
        end: action.frame + duration,
      },
      volume: action.volume,
      kind: "sfx",
      sourceInFrame,
      sourceOutFrame: Math.max(sourceInFrame + 1, Math.round(action.sourceOutFrame ?? sourceInFrame + duration)),
      fadeInFrames: Math.max(0, Math.round(action.fadeInFrames ?? 0)),
      fadeOutFrames: Math.max(0, Math.round(action.fadeOutFrames ?? 0)),
    });
  }

  events.sort((a, b) =>
    a.range.start === b.range.start
      ? a.id.localeCompare(b.id)
      : a.range.start - b.range.start,
  );
  return { events, voiceRanges };
}
