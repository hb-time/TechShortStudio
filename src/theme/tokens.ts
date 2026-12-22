import type { ThemeId, Tone } from "../schema/common";

export type TextRole =
  | "title"
  | "headline"
  | "body"
  | "label"
  | "caption"
  | "mono"
  | "code"
  | "metric"
  | "nodeTitle"
  | "nodeSub";

export interface TypeToken {
  size: number;
  weight: number;
  lineHeight: number;
  letterSpacing: number;
}

export interface EdgeInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface ToneToken {
  fg: string;
  bg: string;
  border: string;
}

export interface Theme {
  id: ThemeId;
  name: string;
  mode: "light" | "dark";
  colors: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    text: string;
    textMuted: string;
    accent: string;
    accentSoft: string;
    accentAlt: string;
    accentAltSoft: string;
    success: string;
    error: string;
    warning: string;
    border: string;
    grid: string;
    syntax: {
      keyword: string;
      string: string;
      number: string;
      comment: string;
      function: string;
      property: string;
      punctuation: string;
    };
    captionBg: string;
    captionText: string;
    shadow: string;
    debug: string;
  };
  typography: {
    families: { sans: string; mono: string };
    roles: Record<TextRole, TypeToken>;
  };
  spacing: { xs: number; s: number; m: number; l: number; xl: number; xxl: number };
  radii: { s: number; m: number; l: number; pill: number };
  stroke: { thin: number; normal: number; thick: number };
  motion: { enterFrames: number; switchFrames: number; staggerFrames: number };
  tones: Record<Tone, ToneToken>;
  /** Reference px at 1080-wide portrait / 1920-wide landscape / 1080 square. */
  safeArea: { portrait: EdgeInsets; landscape: EdgeInsets; square: EdgeInsets };
}

export const FONT_SANS =
  '"TechShort Sans", "Noto Sans CJK SC", "Source Han Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif';
export const FONT_MONO =
  '"JetBrains Mono", "Cascadia Mono", "Consolas", "Noto Sans Mono CJK SC", monospace';
