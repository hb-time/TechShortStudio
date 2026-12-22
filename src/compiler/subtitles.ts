import type { Narration } from "../schema/scene";

export interface SubtitleCue {
  index: number;
  startMs: number;
  endMs: number;
  text: string;
}

const TIMESTAMP = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/;

/** Parses "HH:MM:SS,mmm" (SRT) or "HH:MM:SS.mmm" (VTT) / "MM:SS.mmm". */
export function parseTimestamp(raw: string): number | null {
  const trimmed = raw.trim();
  const match = trimmed.match(TIMESTAMP);
  if (!match) return null;
  const [, hours, minutes, seconds, fraction] = match;
  const ms = Number((fraction as string).padEnd(3, "0"));
  return (
    Number(hours ?? 0) * 3600000 +
    Number(minutes) * 60000 +
    Number(seconds) * 1000 +
    ms
  );
}

function parseCues(blocks: string[], vtt: boolean): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line, index, all) => !(line === "" && index === all.length - 1));
    if (lines.length === 0) continue;
    if (vtt && lines[0] === "WEBVTT") continue;
    const timeIndex = lines.findIndex((line) => line.includes("-->"));
    if (timeIndex < 0) continue;
    const [startRaw, endRaw] = (lines[timeIndex] as string).split("-->");
    const startMs = parseTimestamp((startRaw as string).split(" ")[0] as string);
    const endMs = parseTimestamp((endRaw as string).trim().split(" ")[0] as string);
    if (startMs === null || endMs === null || endMs <= startMs) continue;
    const text = lines
      .slice(timeIndex + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;
    cues.push({ index: cues.length + 1, startMs, endMs, text });
  }
  return cues;
}

export function parseSrt(content: string): SubtitleCue[] {
  return parseCues(content.replace(/^\uFEFF/, "").split(/\r?\n\r?\n/), false);
}

export function parseVtt(content: string): SubtitleCue[] {
  const body = content.replace(/^\uFEFF/, "");
  return parseCues(body.split(/\r?\n\r?\n/), true);
}

/** Detects the format from the content, not from the file extension. */
export function parseSubtitles(content: string): SubtitleCue[] {
  return /^\uFEFF?WEBVTT/.test(content) ? parseVtt(content) : parseSrt(content);
}

export function cuesToNarration(cues: SubtitleCue[], idPrefix = "sub"): Narration[] {
  return cues.map((cue, index) => ({
    id: `${idPrefix}-${index + 1}`,
    text: cue.text,
    startMs: cue.startMs,
    endMs: cue.endMs,
  }));
}

export interface CueProblem {
  kind: "overlap" | "order" | "gap";
  message: string;
}

export function checkCues(cues: SubtitleCue[]): CueProblem[] {
  const problems: CueProblem[] = [];
  for (let i = 1; i < cues.length; i += 1) {
    const previous = cues[i - 1] as SubtitleCue;
    const current = cues[i] as SubtitleCue;
    if (current.startMs < previous.endMs) {
      problems.push({
        kind: "overlap",
        message: `第 ${i} 条与第 ${i + 1} 条字幕时间重叠（${current.startMs}ms < ${previous.endMs}ms）`,
      });
    }
  }
  return problems;
}
