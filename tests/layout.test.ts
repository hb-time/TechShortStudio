import { describe, expect, it } from "vitest";
import {
  aspectClass,
  captionRect,
  contentScale,
  coverSafeRect,
  inflateRect,
  isRectInside,
  rectsIntersect,
  safeAreaRect,
} from "../src/theme/layout";
import { getTheme } from "../src/theme/themes";

const theme = getTheme("clean-light");

describe("layout adaptation", () => {
  it("classifies the three aspect families", () => {
    expect(aspectClass(1080, 1920)).toBe("portrait");
    expect(aspectClass(1920, 1080)).toBe("landscape");
    expect(aspectClass(1080, 1080)).toBe("square");
    expect(aspectClass(1080, 1200)).toBe("square");
  });

  it("uses the portrait safe area tokens at 1080x1920", () => {
    expect(safeAreaRect(theme, 1080, 1920)).toEqual({
      x: 132,
      y: 140,
      w: 816,
      h: 1480,
    });
  });

  it("keeps portrait margins cover-safe for 21:9 phones", () => {
    const cover = coverSafeRect(theme, 1080, 1920);
    expect(cover.x).toBeGreaterThanOrEqual(132);
    expect(cover.x + cover.w).toBeLessThanOrEqual(1080 - 132);
    // A 21:9 phone is 1080x2520; cover mode crops (1 - 0.4286/0.5625)/2 ≈ 11.9% per side.
    const phoneAspect = 1080 / 2520;
    const videoAspect = 1080 / 1920;
    const worstCaseCropEachSide = (1080 * (1 - phoneAspect / videoAspect)) / 2;
    expect(worstCaseCropEachSide).toBeGreaterThan(125);
    expect(cover.x).toBeGreaterThanOrEqual(worstCaseCropEachSide);
  });

  it("uses independent landscape safe area, not a crop of portrait", () => {
    expect(safeAreaRect(theme, 1920, 1080)).toEqual({
      x: 100,
      y: 80,
      w: 1720,
      h: 890,
    });
  });

  it("scales the square safe area from width", () => {
    expect(safeAreaRect(theme, 1080, 1080)).toEqual({
      x: 90,
      y: 90,
      w: 900,
      h: 840,
    });
  });

  it("keeps captions inside the safe area, above the platform UI", () => {
    for (const [w, h] of [
      [1080, 1920],
      [1920, 1080],
      [1080, 1080],
    ] as const) {
      const safe = coverSafeRect(theme, w, h);
      const caption = captionRect(theme, w, h);
      expect(isRectInside(caption, safe), `${w}x${h}`).toBe(true);
      expect(caption.y + caption.h).toBe(safe.y + safe.h);
    }
  });

  it("scales typography from the short edge", () => {
    expect(contentScale(1080, 1920)).toBe(1);
    expect(contentScale(1920, 1080)).toBe(1);
    expect(contentScale(720, 1280)).toBeCloseTo(2 / 3, 5);
  });

  it("handles rectangle containment and intersection at the edges", () => {
    const outer = { x: 0, y: 0, w: 100, h: 100 };
    expect(isRectInside({ x: 0, y: 0, w: 100, h: 100 }, outer)).toBe(true);
    expect(isRectInside({ x: 10, y: 10, w: 91, h: 91 }, outer)).toBe(false);
    expect(rectsIntersect({ x: 50, y: 50, w: 10, h: 10 }, { x: 55, y: 55, w: 5, h: 5 })).toBe(true);
    expect(rectsIntersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 })).toBe(false);
    expect(inflateRect({ x: 10, y: 10, w: 10, h: 10 }, 5)).toEqual({ x: 5, y: 5, w: 20, h: 20 });
  });
});
