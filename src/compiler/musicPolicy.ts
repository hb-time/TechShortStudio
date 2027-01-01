/**
 * Explicit background-music policies for scene retiming plus beat-alignment
 * diagnostics. All times are integer frames.
 */
import type { VideoSpec } from "../schema/spec";
import { beatFrames } from "./beats";

export type MusicPolicy = "keep" | "follow" | "trim" | "fit";

export interface MusicRetimeContext {
  /** Signed frame delta applied to content after the retimed segment. */
  deltaFrames: number;
  /** Global start frame of the retimed scene before the edit. */
  sceneStartFrame: number;
  /** Total timeline length before and after the edit. */
  oldTotalFrames: number;
  newTotalFrames: number;
}

export function applyMusicPolicy(spec: VideoSpec, policy: MusicPolicy, context: MusicRetimeContext): void {
  if (!spec.music) return;
  const music = spec.music;
  const { deltaFrames, sceneStartFrame, oldTotalFrames, newTotalFrames } = context;
  const oldStart = music.startFrame ?? 0;
  const oldDuration = music.durationFrames ?? Math.max(1, oldTotalFrames - oldStart);
  if (policy === "keep") return;
  if (policy === "follow") {
    const start = music.startFrame !== undefined && oldStart >= sceneStartFrame ? Math.max(0, oldStart + deltaFrames) : oldStart;
    const end = oldStart + oldDuration + deltaFrames;
    const duration = Math.max(1, end - start);
    music.startFrame = start;
    music.durationFrames = duration;
    return;
  }
  if (policy === "trim") {
    const start = Math.max(0, Math.min(oldStart, Math.max(0, newTotalFrames - 1)));
    const end = Math.min(oldStart + oldDuration, newTotalFrames);
    music.startFrame = start;
    music.durationFrames = Math.max(1, end - start);
    return;
  }
  // fit: span from the music's start to the end of the new timeline.
  const start = Math.max(0, Math.min(oldStart, Math.max(0, newTotalFrames - 1)));
  music.startFrame = start;
  music.durationFrames = Math.max(1, newTotalFrames - start);
}

export interface MusicAccentCue {
  id: string;
  kind: string;
  frame: number;
  nearestBeatFrame: number;
  distanceFrames: number;
  onBeat: boolean;
}

export interface MusicAccentReport {
  fps: number;
  bpm: number;
  beatCount: number;
  musicStart: number;
  musicEnd: number;
  cues: MusicAccentCue[];
  cuesOnBeat: number;
  cuesOffBeat: number;
  maxDistanceFrames: number;
  meanDistanceFrames: number;
}

/**
 * Compare key cue starts (audio actions, captions, camera cuts) against the
 * musical beat grid inside the music window. Used after retime to verify that
 * a chosen music policy does not silently drift accents away from cues.
 */
export function analyzeMusicAccentAlignment(spec: VideoSpec, toleranceFrames = 1): MusicAccentReport {
  const fps = spec.output.fps;
  const timelineEnd = spec.scenes.reduce((sum, scene, index) => sum + scene.durationFrames - (index === 0 ? 0 : scene.transitionIn.durationFrames), 0);
  const beats = beatFrames(timelineEnd, { bpm: spec.bpm, beatOffsetSec: spec.beatOffsetSec, fps });
  const musicStart = Math.max(0, Math.min(timelineEnd, spec.music?.startFrame ?? 0));
  const musicEnd = Math.max(musicStart, Math.min(timelineEnd, musicStart + (spec.music?.durationFrames ?? timelineEnd - musicStart)));
  const cues: { id: string; kind: string; frame: number }[] = [];
  let sceneStart = 0;
  spec.scenes.forEach((scene, index) => {
    const overlap = index === 0 ? 0 : scene.transitionIn.durationFrames;
    sceneStart = index === 0 ? 0 : sceneStart - overlap;
    for (const action of scene.actions) {
      if (action.kind === "audio" || action.kind === "caption" || action.kind === "camera") {
        const global = sceneStart + action.atFrame;
        if (global >= musicStart && global < musicEnd) cues.push({ id: action.id, kind: action.kind, frame: global });
      }
    }
    sceneStart += scene.durationFrames;
  });
  const inWindowBeats = beats.filter((frame) => frame >= musicStart && frame <= musicEnd);
  const rows: MusicAccentCue[] = cues.map((cue) => {
    let nearest = inWindowBeats[0] ?? 0;
    let best = Number.POSITIVE_INFINITY;
    for (const beat of inWindowBeats) {
      const distance = Math.abs(beat - cue.frame);
      if (distance < best) {
        best = distance;
        nearest = beat;
      }
    }
    return {
      ...cue,
      nearestBeatFrame: nearest,
      distanceFrames: Number.isFinite(best) ? best : Number.POSITIVE_INFINITY,
      onBeat: Number.isFinite(best) && best <= toleranceFrames,
    };
  });
  const distances = rows.map((row) => row.distanceFrames).filter((value) => Number.isFinite(value));
  return {
    fps,
    bpm: spec.bpm,
    beatCount: beats.length,
    musicStart,
    musicEnd,
    cues: rows,
    cuesOnBeat: rows.filter((row) => row.onBeat).length,
    cuesOffBeat: rows.filter((row) => !row.onBeat).length,
    maxDistanceFrames: distances.length > 0 ? Math.max(...distances) : 0,
    meanDistanceFrames: distances.length > 0 ? Number((distances.reduce((sum, value) => sum + value, 0) / distances.length).toFixed(3)) : 0,
  };
}
