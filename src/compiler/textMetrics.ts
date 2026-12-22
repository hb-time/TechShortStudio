const CJK =
  /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]/u;

/** Rough per-character width in px for layout checks (not a font renderer). */
export function estimateCharWidth(char: string, fontSize: number, mono = false): number {
  if (char === "\t") return fontSize * 2;
  if (CJK.test(char)) return fontSize;
  if (char === " ") return fontSize * 0.3;
  if (mono) return fontSize * 0.6;
  if (/[A-Z0-9]/.test(char)) return fontSize * 0.62;
  if (/[a-z]/.test(char)) return fontSize * 0.52;
  if (/[.,:;!?'"|`()[\]{}]/.test(char)) return fontSize * 0.32;
  return fontSize * 0.52;
}

export function estimateTextWidth(text: string, fontSize: number, mono = false): number {
  let width = 0;
  for (const char of text) width += estimateCharWidth(char, fontSize, mono);
  return width;
}

function tokenize(text: string): string[] {
  const tokens: string[] = [];
  let latin = "";
  const flush = () => {
    if (latin) {
      tokens.push(latin);
      latin = "";
    }
  };
  for (const char of text) {
    if (CJK.test(char) || /\s/.test(char)) {
      flush();
      tokens.push(char);
    } else {
      latin += char;
    }
  }
  flush();
  return tokens;
}

/** Greedy wrap used only for diagnostics. Real wrapping is done by the browser. */
export function wrapText(text: string, fontSize: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    let width = 0;
    for (const token of tokenize(paragraph)) {
      const tokenWidth = estimateTextWidth(token, fontSize);
      if (width + tokenWidth > maxWidth && line.trim().length > 0) {
        lines.push(line.trimEnd());
        line = "";
        width = 0;
        if (/^\s+$/.test(token)) continue;
      }
      line += token;
      width += tokenWidth;
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

export function estimateTextHeight(
  text: string,
  fontSize: number,
  lineHeight: number,
  maxWidth: number,
): { lines: string[]; height: number } {
  const lines = wrapText(text, fontSize, maxWidth);
  return { lines, height: lines.length * fontSize * lineHeight };
}
