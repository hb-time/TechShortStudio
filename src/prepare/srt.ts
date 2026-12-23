import type { CaptionEvent } from "../compiler/timeline";

/** Frames → SRT timestamp "HH:MM:SS,mmm". */
export function formatSrtTime(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3600000);
  const minutes = Math.floor((clamped % 3600000) / 60000);
  const seconds = Math.floor((clamped % 60000) / 1000);
  const millis = clamped % 1000;
  const pad = (value: number, size: number) => String(value).padStart(size, "0");
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)},${pad(millis, 3)}`;
}

/** Compiles caption events to an SRT document (stable 1-based index order). */
export function toSrt(events: CaptionEvent[], fps: number): string {
  const blocks = events.map((event, index) => {
    const startMs = (event.range.start / fps) * 1000;
    const endMs = (event.range.end / fps) * 1000;
    return `${index + 1}\n${formatSrtTime(startMs)} --> ${formatSrtTime(endMs)}\n${event.text}`;
  });
  return `${blocks.join("\n\n")}\n`;
}
