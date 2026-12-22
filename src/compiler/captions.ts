import type { Narration } from "../schema";
import { msToFrame } from "./audio";
import type { CaptionEvent } from "./timeline";

export interface CaptionActionInput {
  id: string;
  frame: number;
  durationFrames: number;
  text: string;
}

/** Narration entries and explicit caption actions, sorted and clipped to the timeline. */
export function compileCaptions(params: {
  fps: number;
  durationInFrames: number;
  narration: Narration[];
  captionActions: CaptionActionInput[];
  enabled: boolean;
}): CaptionEvent[] {
  if (!params.enabled) return [];
  const events: CaptionEvent[] = [];
  for (const item of params.narration) {
    const range = {
      start: msToFrame(item.startMs, params.fps),
      end: msToFrame(item.endMs, params.fps),
    };
    if (range.end <= 0 || range.start >= params.durationInFrames) continue;
    events.push({
      id: `cap-${item.id}`,
      text: item.text,
      narrationId: item.id,
      range: {
        start: Math.max(0, range.start),
        end: Math.min(params.durationInFrames, range.end),
      },
    });
  }
  for (const action of params.captionActions) {
    if (action.durationFrames <= 0) continue;
    if (action.frame >= params.durationInFrames) continue;
    events.push({
      id: `cap-${action.id}`,
      text: action.text,
      range: {
        start: action.frame,
        end: Math.min(params.durationInFrames, action.frame + action.durationFrames),
      },
    });
  }
  events.sort((a, b) =>
    a.range.start === b.range.start
      ? a.id.localeCompare(b.id)
      : a.range.start - b.range.start,
  );
  return events;
}
