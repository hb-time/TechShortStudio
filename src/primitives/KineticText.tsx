import type { CSSProperties } from "react";

/**
 * Progressive text reveal with a stable layout: every segment occupies its
 * final space from frame zero, only opacity and a small offset animate.
 * Explicit newlines become block lines so Chinese text never collapses them.
 */
export function KineticText({
  text,
  frame,
  visibleSince,
  staggerFrames,
  style,
}: {
  text: string;
  frame: number;
  visibleSince: number;
  staggerFrames: number;
  style: CSSProperties;
}) {
  const lines = text.split("\n");
  let segmentIndex = 0;
  return (
    <div style={style}>
      {lines.map((line, lineIndex) => (
        <div key={lineIndex} style={{ minHeight: line ? undefined : "1em" }}>
          {splitSegments(line).map((segment, index) => {
            const current = segmentIndex;
            segmentIndex += 1;
            const start = visibleSince + current * staggerFrames;
            const t = Math.min(1, Math.max(0, (frame - start) / 8));
            const eased = 1 - Math.pow(1 - t, 3);
            return (
              <span
                key={`${index}-${segment}`}
                style={{
                  display: "inline-block",
                  whiteSpace: "pre-wrap",
                  opacity: eased,
                  transform: `translateY(${(1 - eased) * 14}px)`,
                }}
              >
                {segment}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Splits Chinese/Latin text into readable reveal chunks without breaking words. */
export function splitSegments(text: string): string[] {
  const segments: string[] = [];
  let latin = "";
  let cjk = "";
  const flushLatin = () => {
    if (latin) {
      segments.push(latin);
      latin = "";
    }
  };
  const flushCjk = () => {
    if (cjk) {
      segments.push(cjk);
      cjk = "";
    }
  };
  for (const char of text) {
    if (/[A-Za-z0-9_./:#@-]/.test(char)) {
      flushCjk();
      latin += char;
    } else if (/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(char)) {
      flushLatin();
      cjk += char;
      if (cjk.length >= 3) flushCjk();
    } else {
      flushLatin();
      flushCjk();
      segments.push(char);
    }
  }
  flushLatin();
  flushCjk();
  return segments;
}
