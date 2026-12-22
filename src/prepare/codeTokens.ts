import { highlight } from "codehike/code";
import type { VideoSpec } from "../schema/spec";
import type { CodeElement } from "../schema/elements";

export interface PreparedToken {
  text: string;
  color?: string;
}

export interface PreparedCode {
  /** One entry per source line, in order. */
  lines: PreparedToken[][];
  language: string;
}

/** sceneId/elementId → prepared tokens. */
export type PreparedCodeTokens = Record<string, PreparedCode>;

export function codeTokensKey(sceneId: string, elementId: string): string {
  return `${sceneId}/${elementId}`;
}

/** Code Hike theme per engine theme. */
export function codeHikeTheme(spec: VideoSpec): "github-light" | "github-dark" {
  return spec.themeId === "clean-light" ? "github-light" : "github-dark";
}

const LANG_ALIASES: Record<string, string> = {
  ts: "ts",
  tsx: "tsx",
  js: "js",
  jsx: "jsx",
  json: "json",
  shell: "bash",
  bash: "bash",
  sh: "bash",
  http: "http",
  text: "text",
  txt: "text",
};

type RawToken = string | [string, string];

function tokensToLines(tokens: RawToken[]): PreparedToken[][] {
  const lines: PreparedToken[][] = [[]];
  for (const token of tokens) {
    const text = typeof token === "string" ? token : token[0];
    const color = typeof token === "string" ? undefined : token[1];
    const parts = text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part.length > 0) {
        lines[lines.length - 1]?.push(color ? { text: part, color } : { text: part });
      }
    });
  }
  return lines;
}

/**
 * Deterministic Code Hike tokenization, run before rendering (CLI) so the
 * Remotion bundle never imports the highlighter. Same spec + same package
 * version → same tokens.
 */
export async function prepareCodeTokens(spec: VideoSpec): Promise<PreparedCodeTokens> {
  const theme = codeHikeTheme(spec);
  const result: PreparedCodeTokens = {};
  for (const scene of spec.scenes) {
    for (const element of scene.elements) {
      if (element.type !== "code") continue;
      const code = element as CodeElement;
      const lang = LANG_ALIASES[code.language] ?? code.language;
      const highlighted = await highlight(
        { value: code.lines.map((line) => line.text).join("\n"), lang, meta: "" },
        theme,
      );
      result[codeTokensKey(scene.id, code.id)] = {
        lines: tokensToLines(highlighted.tokens as RawToken[]),
        language: highlighted.lang,
      };
    }
  }
  return result;
}
