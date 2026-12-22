import { describe, expect, it } from "vitest";
import { THEME_IDS } from "../src/schema/common";
import { getTheme, listThemes } from "../src/theme/themes";
import { safeAreaRect } from "../src/theme/layout";
import { compileSpec } from "../src/compiler/compile";
import { EXAMPLES } from "./helpers";

describe("themes", () => {
  it("registers every declared theme id exactly once", () => {
    const themes = listThemes();
    expect(themes.map((theme) => theme.id).sort()).toEqual([...THEME_IDS].sort());
    for (const id of THEME_IDS) expect(getTheme(id).id).toBe(id);
  });

  it("gives every theme complete tokens and safe areas", () => {
    for (const theme of listThemes()) {
      for (const tone of ["neutral", "accent", "success", "error", "warning", "muted"] as const) {
        expect(theme.tones[tone].fg, `${theme.id}/${tone}`).toMatch(/^#|rgba/);
      }
      for (const role of ["title", "headline", "body", "label", "caption", "mono", "code"] as const) {
        expect(theme.typography.roles[role].size).toBeGreaterThan(0);
      }
      for (const [w, h] of [
        [1080, 1920],
        [1920, 1080],
        [1080, 1080],
      ] as const) {
        const safe = safeAreaRect(theme, w, h);
        expect(safe.w).toBeGreaterThan(0);
        expect(safe.h).toBeGreaterThan(0);
      }
    }
  });

  it("compiles an example with every theme", () => {
    for (const id of THEME_IDS) {
      const spec = { ...EXAMPLES["comparison"], themeId: id };
      const result = compileSpec(spec);
      expect(result.ok, id).toBe(true);
      if (result.ok) expect(result.timeline.themeId).toBe(id);
    }
  });
});
