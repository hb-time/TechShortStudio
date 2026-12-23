import { describe, expect, it } from "vitest";
import { relayoutSpec } from "../src/compiler/relayout";
import { compileSpec } from "../src/compiler/compile";
import type { Rect } from "../src/schema/common";
import { VideoSpecSchema, type VideoSpec } from "../src/schema/spec";
import { rectsIntersect } from "../src/theme/layout";
import { EXAMPLES } from "./helpers";

function specOf(name: keyof typeof EXAMPLES): VideoSpec {
  return VideoSpecSchema.parse(EXAMPLES[name]);
}

function compile(raw: unknown) {
  const result = compileSpec(raw);
  if (!result.ok) throw new Error("compile failed");
  return result.timeline;
}

function intersect(a: Rect, b: Rect): boolean {
  return rectsIntersect(a, b);
}

describe("semantic relayout", () => {
  it("keeps the timeline while changing the canvas", () => {
    const original = compile(EXAMPLES["rest-api"]);
    const relaid = relayoutSpec(specOf("rest-api"), { width: 1920, height: 1080 });
    const compiled = compile(relaid);
    expect(compiled.width).toBe(1920);
    expect(compiled.height).toBe(1080);
    expect(compiled.durationInFrames).toBe(original.durationInFrames);
    expect(compiled.scenes.map((scene) => scene.range)).toEqual(
      original.scenes.map((scene) => scene.range),
    );
    expect(compiled.captions).toEqual(original.captions);
    expect(compiled.narration).toEqual(original.narration);
    expect(compiled.sources).toEqual(original.sources);
    expect(compiled.assets).toEqual(original.assets);
    expect(relaid.output.fps).toBe(original.fps);
    expect(relaid.schemaVersion).toBe("0.1");
    expect(relaid.id).toBe("rest-api");
  });

  it("is deterministic", () => {
    const a = relayoutSpec(specOf("rest-api"), { width: 1080, height: 1080 });
    const b = relayoutSpec(specOf("rest-api"), { width: 1080, height: 1080 });
    expect(a).toEqual(b);
  });

  it("does not overlap laid-out elements", () => {
    for (const [w, h] of [
      [1920, 1080],
      [1080, 1080],
      [1080, 1920],
    ] as const) {
      const relaid = relayoutSpec(specOf("rest-api"), { width: w, height: h });
      for (const scene of relaid.scenes) {
        const laid = scene.elements.filter(
          (element) => !element.bleed && element.type !== "flow",
        );
        for (let i = 0; i < laid.length; i += 1) {
          for (let j = i + 1; j < laid.length; j += 1) {
            const a = laid[i]!;
            const b = laid[j]!;
            expect(
              intersect(a.rect, b.rect),
              `${w}x${h} ${scene.id}: ${a.id} overlaps ${b.id}`,
            ).toBe(false);
          }
        }
      }
    }
  });

  it("keeps every non-bleed element inside the safe area", () => {
    const relaid = relayoutSpec(specOf("rest-api"), { width: 1920, height: 1080 });
    const compiled = compile(relaid);
    for (const scene of compiled.scenes) {
      for (const element of scene.elements) {
        if (element.bleed) continue;
        expect(element.rect.x).toBeGreaterThanOrEqual(100 - 0.5);
        expect(element.rect.y).toBeGreaterThanOrEqual(80 - 0.5);
        expect(element.rect.x + element.rect.w).toBeLessThanOrEqual(1920 - 100 + 0.5);
      }
    }
  });

  it("re-flows landscape content into portrait", () => {
    const relaid = relayoutSpec(specOf("data-story"), { width: 1080, height: 1920 });
    const compiled = compile(relaid);
    expect(compiled.width).toBe(1080);
    expect(compiled.height).toBe(1920);
    expect(compiled.durationInFrames).toBe(300);
  });

  it("survives a round trip between aspects", () => {
    const landscape = relayoutSpec(specOf("code-execution"), { width: 1920, height: 1080 });
    const back = relayoutSpec(landscape, { width: 1080, height: 1920 });
    const compiled = compile(back);
    expect(compiled.width).toBe(1080);
    expect(compiled.height).toBe(1920);
    expect(compiled.durationInFrames).toBe(240);
  });

  it("spreads leftover space when asked", () => {
    const packed = relayoutSpec(specOf("rest-api"), { width: 1920, height: 1080 });
    const spread = relayoutSpec(specOf("rest-api"), {
      width: 1920,
      height: 1080,
      spread: true,
    });
    const bottom = (spec: VideoSpec) =>
      Math.max(
        ...spec.scenes[3]!.elements
          .filter((element) => !element.bleed && element.type !== "flow")
          .map((element) => element.rect.y + element.rect.h),
      );
    expect(bottom(spread)).toBeGreaterThan(bottom(packed));
    expect(compileSpec(spread).ok).toBe(true);
  });

  it("translates move actions with the element", () => {
    const spec = structuredClone(EXAMPLES["rest-api"]) as any;
    const panel = (spec.scenes[0].elements.find((e: any) => e.id === "ui-panel") as any).rect;
    spec.scenes[0].actions.push({
      id: "hook-move",
      kind: "move",
      targetId: "ui-panel",
      atFrame: 10,
      durationFrames: 10,
      payload: { to: { x: panel.x + 24, y: panel.y + 20 } },
    });
    const relaid = relayoutSpec(spec, { width: 1920, height: 1080 });
    const scene = relaid.scenes[0]!;
    const action = scene.actions.find((entry) => entry.id === "hook-move");
    const element = scene.elements.find((entry) => entry.id === "ui-panel");
    expect(action && element && action.kind === "move").toBe(true);
    if (action && action.kind === "move" && element) {
      // The move offset (24, 20 from the original rect 96,400) is preserved.
      expect(action.payload.to.x - element.rect.x).toBeCloseTo(24, 5);
      expect(action.payload.to.y - element.rect.y).toBeCloseTo(20, 5);
    }
    expect(compileSpec(relaid).ok).toBe(true);
  });
});
