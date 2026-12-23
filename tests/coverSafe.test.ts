import { describe, expect, it } from "vitest";
import { compileSpec } from "../src/compiler/compile";
import { VideoSpecSchema, type VideoSpec } from "../src/schema/spec";
import { coverSafeRect, safeAreaRect, captionRect, isRectInside } from "../src/theme/layout";
import { getTheme } from "../src/theme/themes";
import { EXAMPLES } from "./helpers";

const TEXT_TYPES = new Set(["text", "code", "chart", "ui", "compare", "node"]);

function specs(): { name: string; spec: VideoSpec }[] {
  return Object.entries(EXAMPLES).map(([name, raw]) => ({
    name,
    spec: VideoSpecSchema.parse(raw),
  }));
}

describe("cover-safe layout", () => {
  it("keeps every text-bearing element inside the cover-visible window", () => {
    for (const { name, spec } of specs()) {
      const theme = getTheme(spec.themeId);
      const width = spec.output.width;
      const height = spec.output.height;
      const cover = coverSafeRect(theme, width, height);
      const offline: string[] = [];
      for (const scene of spec.scenes) {
        for (const element of scene.elements) {
          if (element.bleed || !TEXT_TYPES.has(element.type)) continue;
          if (!isRectInside(element.rect, cover)) {
            offline.push(
              `${name}/${scene.id}/${element.id} x=${element.rect.x}..${element.rect.x + element.rect.w}`,
            );
          }
        }
      }
      expect(offline, `${name}: ${offline.join(", ")}`).toEqual([]);
    }
  });

  it("compiles without ELEMENT_OUT_OF_COVER_SAFE for all portrait examples", () => {
    for (const { name, spec } of specs()) {
      if (spec.output.width / spec.output.height >= 0.85) continue;
      const result = compileSpec(spec);
      expect(result.ok, name).toBe(true);
      if (!result.ok) continue;
      expect(
        result.diagnostics.filter((item) => item.code === "ELEMENT_OUT_OF_COVER_SAFE"),
        name,
      ).toEqual([]);
    }
  });

  it("keeps subtitles inside the cover-visible window too", () => {
    for (const { name, spec } of specs()) {
      const theme = getTheme(spec.themeId);
      const cover = coverSafeRect(theme, spec.output.width, spec.output.height);
      const caption = captionRect(theme, spec.output.width, spec.output.height);
      expect(isRectInside(caption, cover), `${name} caption`).toBe(true);
    }
  });

  it("reports a spec that puts text outside the cover window", () => {
    const base = VideoSpecSchema.parse(EXAMPLES["rest-api"]);
    const broken = {
      ...base,
      scenes: base.scenes.map((scene, index) =>
        index === 0
          ? {
              ...scene,
              elements: scene.elements.map((element, elementIndex) =>
                elementIndex === 0
                  ? { ...element, rect: { ...element.rect, x: 20, w: 600 } }
                  : element,
              ),
            }
          : scene,
      ),
    };
    const result = compileSpec(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.diagnostics.map((item) => item.code)).toContain("ELEMENT_OUT_OF_COVER_SAFE");
    }
    expect(safeAreaRect(getTheme(base.themeId), 1080, 1920).x).toBe(132);
  });
});
