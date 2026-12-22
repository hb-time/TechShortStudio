export type TokenKind =
  | "plain"
  | "keyword"
  | "string"
  | "number"
  | "comment"
  | "function"
  | "property"
  | "punctuation";

export interface Token {
  text: string;
  kind: TokenKind;
}

const KEYWORDS = new Set([
  "const", "let", "var", "function", "return", "if", "else", "for", "while",
  "import", "from", "export", "default", "async", "await", "new", "class",
  "extends", "interface", "type", "of", "in", "throw", "try", "catch",
  "finally", "switch", "case", "break", "continue", "typeof", "instanceof",
  "void", "null", "undefined", "true", "false", "SELECT", "FROM", "WHERE",
  "GET", "POST", "PUT", "DELETE", "HTTP/1.1",
]);

const IDENT = /[A-Za-z_$][A-Za-z0-9_$]*/;
const NUMBER = /[0-9][0-9._]*/;

function isSpace(char: string): boolean {
  return char === " " || char === "\t";
}

/**
 * Tiny deterministic tokenizer for display only (TS/JS/JSON/shell/HTTP).
 * It never executes input; unknown languages degrade to plain text.
 */
export function tokenizeCodeLine(text: string, language = "ts"): Token[] {
  const tokens: Token[] = [];
  const push = (value: string, kind: TokenKind) => {
    const last = tokens[tokens.length - 1];
    if (last && last.kind === kind) last.text += value;
    else tokens.push({ text: value, kind });
  };
  const lineComment = language === "json" ? null : language === "shell" || language === "bash" ? "#" : "//";

  let index = 0;
  while (index < text.length) {
    const rest = text.slice(index);
    const char = text[index] as string;

    if (isSpace(char)) {
      push(char, "plain");
      index += 1;
      continue;
    }
    if (lineComment && rest.startsWith(lineComment)) {
      push(rest, "comment");
      break;
    }
    if (rest.startsWith("/*")) {
      const end = text.indexOf("*/", index + 2);
      const stop = end < 0 ? text.length : end + 2;
      push(text.slice(index, stop), "comment");
      index = stop;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      let cursor = index + 1;
      while (cursor < text.length) {
        const current = text[cursor];
        if (current === "\\") cursor += 2;
        else if (current === char) {
          cursor += 1;
          break;
        } else cursor += 1;
      }
      push(text.slice(index, cursor), "string");
      index = cursor;
      continue;
    }
    const numberMatch = rest.match(NUMBER);
    if (numberMatch && /[0-9]/.test(char)) {
      push(numberMatch[0], "number");
      index += numberMatch[0].length;
      continue;
    }
    const identMatch = /[A-Za-z_$]/.test(char) ? rest.match(IDENT) : null;
    if (identMatch) {
      const word = identMatch[0];
      const before = text[index - 1];
      const after = text.slice(index + word.length).trimStart()[0];
      const kind: TokenKind =
        KEYWORDS.has(word)
          ? "keyword"
          : before === "."
            ? "property"
            : after === "("
              ? "function"
              : "plain";
      push(word, kind);
      index += word.length;
      continue;
    }
    push(char, /[{}()[\].,;:=<>+\-*/!&|?]/.test(char) ? "punctuation" : "plain");
    index += 1;
  }
  return tokens;
}

export function tokenizeCode(
  lines: string[],
  language = "ts",
): Token[][] {
  return lines.map((line) => tokenizeCodeLine(line, language));
}
