import { describe, expect, it } from "vitest";
import { compileSpec } from "../src/compiler/compile";
import { EXAMPLES } from "./helpers";

describe("template fixtures", () => {
  it("compiles all five fixtures with zero warnings", () => {
    for (const [name, raw] of Object.entries(EXAMPLES)) {
      const result = compileSpec(raw);
      expect(result.ok, name).toBe(true);
      if (result.ok) {
        const warnings = result.diagnostics.filter((item) => item.severity === "warning");
        expect(warnings, `${name}: ${JSON.stringify(warnings)}`).toEqual([]);
      }
    }
  });

  it("covers all five templates", () => {
    const templates = new Set<string>();
    for (const raw of Object.values(EXAMPLES)) {
      const result = compileSpec(raw);
      if (result.ok) templates.add(result.timeline.template);
    }
    expect([...templates].sort()).toEqual([
      "code",
      "comparison",
      "data",
      "mechanism",
      "product",
    ]);
  });

  it("verifies the code fixture's claimed output by executing it locally", () => {
    const spec = EXAMPLES["code-execution"];
    const scene = spec.scenes[0]!;
    const found = scene.elements.find((element) => element.type === "code");
    if (!found) throw new Error("code fixture missing code element");
    const code = found as unknown as {
      lines: { text: string }[];
      output: { text: string }[];
    };
    const snippet = code.lines.map((line) => line.text).join("\n");
    const logs: unknown[] = [];
    const run = new Function("console", `${snippet}\nreturn total;`) as (
      console: { log: (value: unknown) => void },
    ) => unknown;
    const value = run({ log: (entry) => logs.push(entry) });
    expect(value).toBe(87);
    expect(logs).toEqual([87]);
    expect(code.output.map((line) => line.text)).toEqual(["87"]);
  });

  it("keeps every product UI fixture explicitly synthetic", () => {
    const spec = EXAMPLES["product-demo"];
    for (const scene of spec.scenes) {
      for (const element of scene.elements) {
        if (element.type === "ui") expect(element.synthetic).toBe(true);
      }
    }
  });

  it("uses one compare block per comparison scene", () => {
    const spec = EXAMPLES["comparison"];
    for (const scene of spec.scenes) {
      expect(scene.elements.filter((element) => element.type === "compare")).toHaveLength(1);
    }
  });

  it("renders the data fixture in landscape, not a cropped portrait", () => {
    const result = compileSpec(EXAMPLES["data-story"]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.timeline.width).toBe(1920);
      expect(result.timeline.height).toBe(1080);
      expect(result.timeline.audio).toEqual([]);
    }
  });

  it("compiles the main example with captions and audio", () => {
    const result = compileSpec(EXAMPLES["rest-api"]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.timeline.captions).toHaveLength(7);
      expect(result.timeline.audio.length).toBeGreaterThan(0);
      expect(result.timeline.scenes).toHaveLength(7);
    }
  });
});
