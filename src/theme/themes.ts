import type { ThemeId } from "../schema/common";
import { FONT_MONO, FONT_SANS, type Theme } from "./tokens";

const typography = {
  families: { sans: FONT_SANS, mono: FONT_MONO },
  roles: {
    title: { size: 88, weight: 700, lineHeight: 1.12, letterSpacing: -1 },
    headline: { size: 64, weight: 700, lineHeight: 1.18, letterSpacing: -0.5 },
    body: { size: 48, weight: 400, lineHeight: 1.42, letterSpacing: 0 },
    label: { size: 36, weight: 500, lineHeight: 1.3, letterSpacing: 0.5 },
    caption: { size: 40, weight: 500, lineHeight: 1.4, letterSpacing: 0 },
    mono: { size: 38, weight: 400, lineHeight: 1.35, letterSpacing: 0 },
    code: { size: 36, weight: 400, lineHeight: 1.5, letterSpacing: 0 },
    metric: { size: 96, weight: 700, lineHeight: 1.05, letterSpacing: -2 },
    nodeTitle: { size: 40, weight: 600, lineHeight: 1.2, letterSpacing: 0 },
    nodeSub: { size: 30, weight: 400, lineHeight: 1.25, letterSpacing: 0 },
  },
} as const;

const spacing = { xs: 8, s: 16, m: 24, l: 40, xl: 64, xxl: 96 };
const radii = { s: 10, m: 18, l: 28, pill: 999 };
const stroke = { thin: 1.5, normal: 2.5, thick: 4 };
const motion = { enterFrames: 10, switchFrames: 8, staggerFrames: 4 };

const lightSafeArea = {
  // Portrait margins are symmetric and cover-safe: a 21:9 phone in cover mode
  // crops ~129px per side, so 132 keeps all text visible in both play modes.
  portrait: { left: 132, right: 132, top: 140, bottom: 300 },
  landscape: { left: 100, right: 100, top: 80, bottom: 110 },
  square: { left: 90, right: 90, top: 90, bottom: 150 },
};

/** 21:9 phones crop ~129px (portrait sides / landscape top-bottom) at 1080 scale. */
const coverMargins = { portrait: 132, square: 132, landscape: 132 };

export const cleanLight: Theme = {
  id: "clean-light",
  name: "Clean Light",
  mode: "light",
  colors: {
    bg: "#F4F1EA",
    surface: "#FFFDF8",
    surfaceAlt: "#EAE5DA",
    text: "#1F2328",
    textMuted: "#5F6673",
    accent: "#2B5BD7",
    accentSoft: "#DCE5FB",
    accentAlt: "#7A4FD6",
    accentAltSoft: "#EBE3FB",
    success: "#15703F",
    error: "#B02A1F",
    warning: "#8A5A10",
    border: "#D8D2C4",
    grid: "#E2DCCE",
    syntax: {
      keyword: "#8250DF",
      string: "#15703F",
      number: "#8A5A10",
      comment: "#7D7768",
      function: "#2B5BD7",
      property: "#0F6E8C",
      punctuation: "#5F6673",
    },
    captionBg: "rgba(255, 253, 248, 0.94)",
    captionText: "#1F2328",
    shadow: "0 8px 24px rgba(31, 35, 40, 0.10)",
    debug: "#D946EF",
  },
  typography,
  spacing,
  radii,
  stroke,
  motion,
  tones: {
    neutral: { fg: "#1F2328", bg: "#FFFDF8", border: "#D8D2C4" },
    accent: { fg: "#2B5BD7", bg: "#DCE5FB", border: "#2B5BD7" },
    success: { fg: "#15703F", bg: "#DDF2E6", border: "#15703F" },
    error: { fg: "#B02A1F", bg: "#F8E1DE", border: "#B02A1F" },
    warning: { fg: "#8A5A10", bg: "#F6ECD8", border: "#8A5A10" },
    muted: { fg: "#5F6673", bg: "#F0EDE5", border: "#CFC8B8" },
  },
  safeArea: lightSafeArea,
  coverMargins,
};

export const cleanDark: Theme = {
  ...cleanLight,
  id: "clean-dark",
  name: "Clean Dark",
  mode: "dark",
  colors: {
    bg: "#14171C",
    surface: "#1D222A",
    surfaceAlt: "#262C36",
    text: "#F2F0EA",
    textMuted: "#9AA3B2",
    accent: "#6EA8FF",
    accentSoft: "#24344F",
    accentAlt: "#B69BFF",
    accentAltSoft: "#2E2545",
    success: "#3DD68C",
    error: "#FF6B6B",
    warning: "#F5B942",
    border: "#333B47",
    grid: "#232A34",
    syntax: {
      keyword: "#C792EA",
      string: "#8CE99A",
      number: "#FFCB6B",
      comment: "#7A8494",
      function: "#82AAFF",
      property: "#89DDFF",
      punctuation: "#9AA3B2",
    },
    captionBg: "rgba(20, 23, 28, 0.94)",
    captionText: "#F2F0EA",
    shadow: "0 10px 28px rgba(0, 0, 0, 0.45)",
    debug: "#F472B6",
  },
  tones: {
    neutral: { fg: "#F2F0EA", bg: "#1D222A", border: "#333B47" },
    accent: { fg: "#6EA8FF", bg: "#24344F", border: "#6EA8FF" },
    success: { fg: "#3DD68C", bg: "#173A2A", border: "#3DD68C" },
    error: { fg: "#FF6B6B", bg: "#3D1F22", border: "#FF6B6B" },
    warning: { fg: "#F5B942", bg: "#3A2F18", border: "#F5B942" },
    muted: { fg: "#9AA3B2", bg: "#1A1F26", border: "#2A313B" },
  },
  safeArea: lightSafeArea,
  coverMargins,
};

export const warmPaper: Theme = {
  ...cleanLight,
  id: "warm-paper",
  name: "Warm Paper",
  mode: "light",
  colors: {
    ...cleanLight.colors,
    bg: "#FBF3E4",
    surface: "#FFF9EE",
    surfaceAlt: "#F1E6D2",
    text: "#3B2F2A",
    textMuted: "#746355",
    accent: "#B03A0B",
    accentSoft: "#F8E0D0",
    accentAlt: "#7C3AED",
    accentAltSoft: "#EDE4FB",
    success: "#287044",
    error: "#B3261E",
    warning: "#8A5306",
    border: "#E0D2BC",
    grid: "#EBDFCB",
    captionBg: "rgba(255, 249, 238, 0.94)",
    captionText: "#3B2F2A",
    shadow: "0 8px 24px rgba(59, 47, 42, 0.12)",
    debug: "#D946EF",
    syntax: {
      keyword: "#9A3412",
      string: "#287044",
      number: "#8A5306",
      comment: "#8D7A68",
      function: "#B03A0B",
      property: "#0E7490",
      punctuation: "#746355",
    },
  },
  tones: {
    neutral: { fg: "#3B2F2A", bg: "#FFF9EE", border: "#E0D2BC" },
    accent: { fg: "#B03A0B", bg: "#F8E0D0", border: "#B03A0B" },
    success: { fg: "#287044", bg: "#E1F0E6", border: "#287044" },
    error: { fg: "#B3261E", bg: "#F8E1DE", border: "#B3261E" },
    warning: { fg: "#8A5306", bg: "#F7ECD4", border: "#8A5306" },
    muted: { fg: "#746355", bg: "#F1E6D2", border: "#D9C9AF" },
  },
};

const THEMES: Record<ThemeId, Theme> = {
  "clean-light": cleanLight,
  "clean-dark": cleanDark,
  "warm-paper": warmPaper,
};

export function getTheme(id: ThemeId): Theme {
  return THEMES[id];
}

export function listThemes(): Theme[] {
  return Object.values(THEMES);
}
