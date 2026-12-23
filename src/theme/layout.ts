import type { Rect } from "../schema/common";
import type { EdgeInsets, Theme } from "./tokens";

export type AspectClass = "portrait" | "landscape" | "square";

export function aspectClass(width: number, height: number): AspectClass {
  const ratio = width / height;
  if (ratio < 0.85) return "portrait";
  if (ratio > 1.2) return "landscape";
  return "square";
}

/** Typography and spacing scale, based on the short edge at 1080 reference px. */
export function contentScale(width: number, height: number): number {
  return Math.min(width, height) / 1080;
}

/** Scale applied to the safe-area tokens of the matching aspect. */
export function safeAreaScale(width: number, height: number): number {
  const cls = aspectClass(width, height);
  if (cls === "landscape") return width / 1920;
  return width / 1080;
}

export function safeAreaInsets(
  theme: Theme,
  width: number,
  height: number,
): EdgeInsets {
  const cls = aspectClass(width, height);
  const base = theme.safeArea[cls];
  const scale = safeAreaScale(width, height);
  return {
    left: Math.round(base.left * scale),
    right: Math.round(base.right * scale),
    top: Math.round(base.top * scale),
    bottom: Math.round(base.bottom * scale),
  };
}

/**
 * Insets that survive cover-mode playback (fill screen, crop the outside).
 * - portrait on a taller phone: cover crops left/right;
 * - landscape on a wider phone: cover crops top/bottom;
 * - square: no realistic margin survives a 20:9 cover crop, so unchanged.
 */
export function coverSafeInsets(
  theme: Theme,
  width: number,
  height: number,
): EdgeInsets {
  const base = safeAreaInsets(theme, width, height);
  const cls = aspectClass(width, height);
  const margin = Math.round(theme.coverMargins[cls] * safeAreaScale(width, height));
  if (cls === "portrait") {
    return {
      ...base,
      left: Math.max(base.left, margin),
      right: Math.max(base.right, margin),
    };
  }
  if (cls === "landscape") {
    return {
      ...base,
      top: Math.max(base.top, margin),
      bottom: Math.max(base.bottom, margin),
    };
  }
  return base;
}

export function coverSafeRect(theme: Theme, width: number, height: number): Rect {
  const insets = coverSafeInsets(theme, width, height);
  return {
    x: insets.left,
    y: insets.top,
    w: width - insets.left - insets.right,
    h: height - insets.top - insets.bottom,
  };
}

export function safeAreaRect(theme: Theme, width: number, height: number): Rect {
  const insets = safeAreaInsets(theme, width, height);
  return {
    x: insets.left,
    y: insets.top,
    w: width - insets.left - insets.right,
    h: height - insets.top - insets.bottom,
  };
}

/** Region reserved for subtitles, just above the platform UI area. */
export function captionRect(theme: Theme, width: number, height: number): Rect {
  // Subtitles must also survive cover cropping, so use the cover-safe margins.
  const insets = coverSafeInsets(theme, width, height);
  const scale = contentScale(width, height);
  const h = Math.round(150 * scale);
  const w = width - insets.left - insets.right;
  return {
    x: insets.left,
    y: height - insets.bottom - h,
    w,
    h,
  };
}

export function isRectInside(inner: Rect, outer: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

export function inflateRect(rect: Rect, by: number): Rect {
  return {
    x: rect.x - by,
    y: rect.y - by,
    w: rect.w + by * 2,
    h: rect.h + by * 2,
  };
}
