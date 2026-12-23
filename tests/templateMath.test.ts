import { describe, expect, it } from "vitest";
import {
  baselineValue,
  diffMarker,
  flowOrder,
  scaleTicks,
} from "../src/engine/templateMath";
import type { SceneElement } from "../src/schema";

const node = (id: string): SceneElement => ({
  id,
  type: "node",
  layer: 0,
  rect: { x: 0, y: 0, w: 100, h: 50 },
  bleed: false,
  title: id,
  tone: "neutral",
  variant: "card",
});

const flow = (pairs: [string, string][]): SceneElement => ({
  id: "flow-main",
  type: "flow",
  layer: 0,
  rect: { x: 0, y: 0, w: 1080, h: 1920 },
  bleed: true,
  edges: pairs.map(([fromId, toId]) => ({ fromId, toId })),
  tone: "accent",
});

describe("template math", () => {
  it("numbers nodes by first flow-edge appearance", () => {
    const order = flowOrder([
      node("a"),
      node("b"),
      node("c"),
      node("lonely"),
      flow([["a", "b"], ["b", "c"]]),
    ]);
    expect([...order.entries()]).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
    expect(order.has("lonely")).toBe(false);
  });

  it("returns an empty order when there is no flow", () => {
    expect(flowOrder([node("a")]).size).toBe(0);
  });

  it("maps tones to diff gutter markers", () => {
    expect(diffMarker("success")).toBe("+");
    expect(diffMarker("error")).toBe("-");
    expect(diffMarker("neutral")).toBe("");
    expect(diffMarker("accent")).toBe("");
    expect(diffMarker("muted")).toBe("");
  });

  it("builds inclusive scale ticks", () => {
    expect(scaleTicks(1000)).toEqual([0, 250, 500, 750, 1000]);
    expect(scaleTicks(80, 2)).toEqual([0, 40, 80]);
    expect(scaleTicks(0)).toEqual([0]);
    expect(scaleTicks(-5)).toEqual([0]);
  });

  it("uses the first category as baseline", () => {
    expect(baselineValue([{ value: 42 }, { value: 65 }])).toBe(42);
    expect(baselineValue([])).toBeNull();
  });
});
