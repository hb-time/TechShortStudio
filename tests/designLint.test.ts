import { describe, expect, it } from "vitest";
import { contrastRatio, parseColor } from "../src/compiler/contrast";
import { contrastAudit, lintDesign } from "../src/compiler/designLint";
import { getTheme } from "../src/theme/themes";
import { clone, EXAMPLES } from "./helpers";

describe("contrast math", () => {
  it("parses hex and rgba colors", () => {
    expect(parseColor("#fff")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor("#112233")).toEqual({ r: 17, g: 34, b: 51, a: 1 });
    expect(parseColor("rgba(0, 0, 0, 0.5)")).toEqual({ r: 0, g: 0, b: 0, a: 0.5 });
    expect(parseColor("not-a-color")).toBeNull();
  });

  it("computes WCAG ratios", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    expect(contrastRatio("nope", "#fff")).toBeNull();
    expect(contrastRatio("#B03A0B", "#F8E0D0")).toBeGreaterThan(4.5);
  });
});

describe("design lint", () => {
  it("passes every fixture with zero diagnostics", () => {
    for (const [name, raw] of Object.entries(EXAMPLES)) {
      const result = lintDesign(raw);
      expect(result.ok, name).toBe(true);
      expect(result.diagnostics, name).toEqual([]);
      expect(result.checked.scenes).toBeGreaterThan(0);
    }
  });

  it("has AA contrast across all three themes", () => {
    for (const id of ["clean-light", "clean-dark", "warm-paper"] as const) {
      const entries = contrastAudit(getTheme(id));
      const failing = entries.filter((entry) => entry.level !== "pass");
      expect(failing, `${id}: ${JSON.stringify(failing)}`).toEqual([]);
    }
  });

  it("flags a low-contrast theme", () => {
    const theme = getTheme("clean-light");
    const broken = {
      ...theme,
      colors: { ...theme.colors, bg: "#F0F0F0", text: "#D0D0D0" },
      tones: {
        ...theme.tones,
        neutral: { fg: "#D0D0D0", bg: "#F5F5F5", border: "#D0D0D0" },
      },
    };
    const failing = contrastAudit(broken).filter((entry) => entry.level === "fail");
    expect(failing.length).toBeGreaterThan(0);
  });

  it("flags overlapping text-bearing elements", () => {
    const spec = clone(EXAMPLES["v02-features"]) as any;
    const scene = spec.scenes[1];
    scene.elements.push({
      id: "shadow",
      type: "text",
      layer: 5,
      role: "body",
      content: "重叠的文本",
      rect: { x: 700, y: 400, w: 400, h: 80 },
    });
    scene.contextIds.push("shadow");
    const result = lintDesign(spec);
    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((d) => d.code)).toContain("TEXT_OVERLAP");
  });

  it("flags a caption longer than maxLines", () => {
    const spec = clone(EXAMPLES["rest-api"]) as any;
    spec.narration[0].text =
      "这是一段故意写得非常长的字幕，用来触发设计审查里的字幕长度警告。".repeat(4);
    const result = lintDesign(spec);
    expect(result.ok).toBe(true);
    expect(result.diagnostics.map((d) => d.code)).toContain("CAPTION_TOO_LONG");
  });

  it("flags elements that are never visible or visible too briefly", () => {
    const never = clone(EXAMPLES["v02-features"]) as any;
    never.scenes[1].elements.push({
      id: "orphan",
      type: "text",
      layer: 5,
      role: "body",
      content: "从未可见",
      rect: { x: 100, y: 860, w: 300, h: 60 },
    });
    const neverResult = lintDesign(never);
    expect(neverResult.diagnostics.some((d) => d.code === "NEVER_VISIBLE")).toBe(true);

    const brief = clone(EXAMPLES["v02-features"]) as any;
    const scene = brief.scenes[1];
    scene.elements.push({
      id: "blink",
      type: "text",
      layer: 5,
      role: "body",
      content: "一闪而过",
      rect: { x: 100, y: 860, w: 300, h: 60 },
    });
    scene.actions.push({
      id: "blink-focus",
      kind: "focus",
      atFrame: 145,
      durationFrames: 0,
      payload: { ids: ["blink"], mode: "active" },
    });
    const briefResult = lintDesign(brief);
    expect(briefResult.diagnostics.some((d) => d.code === "SHORT_VISIBILITY")).toBe(true);
  });
});
