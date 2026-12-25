import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SvgElementSchema } from "../src/schema/elements";
import { SvgBlock, trimWindow } from "../src/primitives/SvgBlock";
import { svgNodeBoxes } from "../src/svg/evaluate";
import type { ElementContext } from "../src/engine/types";

function element(overrides: Record<string, unknown>) {
  return SvgElementSchema.parse({
    id: "stage",
    type: "svg",
    layer: 1,
    rect: { x: 0, y: 0, w: 800, h: 300 },
    viewBox: { x: 0, y: 0, w: 800, h: 300 },
    defs: { gradients: [], masks: [] },
    tracks: [],
    nodes: [],
    ...overrides,
  });
}

const ctx = { localFrame: 0 } as unknown as ElementContext;

describe("SVG render semantics", () => {
  it("applies group opacity to the group wrapper", () => {
    const svg = element({
      nodes: [
        {
          id: "group",
          type: "g",
          style: { opacity: 0.4, fill: "none", stroke: "none", strokeWidth: 1, visible: true },
          children: [
            { id: "inside", type: "rect", geometry: { x: 0, y: 0, width: 10, height: 10 }, style: { opacity: 1, fill: "#ff0000", stroke: "none", strokeWidth: 1, visible: true } },
          ],
        },
      ],
    });
    const markup = renderToStaticMarkup(createElement(SvgBlock, { element: svg, ctx }));
    expect(markup).toMatch(/<g transform="matrix[^"]*" opacity="0.4">/);
  });

  it("hides nodes with style.visible=false and drops their editor boxes", () => {
    const svg = element({
      nodes: [
        { id: "visible", type: "rect", geometry: { x: 0, y: 0, width: 10, height: 10 }, style: { opacity: 1, fill: "#00ff00", stroke: "none", strokeWidth: 1, visible: true } },
        { id: "invisible", type: "rect", geometry: { x: 20, y: 20, width: 10, height: 10 }, style: { opacity: 1, fill: "#ffcc00", stroke: "none", strokeWidth: 1, visible: false } },
      ],
    });
    const markup = renderToStaticMarkup(createElement(SvgBlock, { element: svg, ctx }));
    expect(markup).toContain("#00ff00");
    expect(markup).not.toContain("#ffcc00");
    expect(svgNodeBoxes(svg, 0).map((box) => box.id)).toEqual(["visible"]);
  });

  it("renders a polyline as an open stroke without closing the fill", () => {
    const svg = element({
      nodes: [
        {
          id: "line",
          type: "polyline",
          geometry: { points: "0,0 100,100 200,0" },
          style: { opacity: 1, fill: "#ff0000", stroke: "#ffffff", strokeWidth: 4, visible: true },
        },
      ],
    });
    const markup = renderToStaticMarkup(createElement(SvgBlock, { element: svg, ctx }));
    expect(markup).toContain('points="0,0 100,100 200,0"');
    expect(markup).toContain('fill="none"');
    expect(markup).not.toContain('fill="#ff0000"');
  });

  it("wires clip and mask definitions and references", () => {
    const svg = element({
      defs: {
        gradients: [],
        masks: [
          { id: "clip-a", usage: "clip", shape: "rect", x: 260, y: 20, w: 90, h: 90 },
          { id: "mask-a", usage: "mask", shape: "circle", cx: 150, cy: 120, r: 40, opacity: 0.6 },
        ],
      },
      nodes: [
        { id: "clipped", type: "rect", geometry: { x: 200, y: 0, width: 200, height: 150 }, style: { opacity: 1, fill: "#0000ff", stroke: "none", strokeWidth: 1, visible: true, clipPathId: "clip-a" } },
        { id: "masked", type: "rect", geometry: { x: 0, y: 60, width: 300, height: 120 }, style: { opacity: 1, fill: "#00ff00", stroke: "none", strokeWidth: 1, visible: true, maskId: "mask-a" } },
      ],
    });
    const markup = renderToStaticMarkup(createElement(SvgBlock, { element: svg, ctx }));
    expect(markup).toContain('clip-path="url(#ts-stage-clip-a)"');
    expect(markup).toContain('mask="url(#ts-stage-mask-a)"');
    expect(markup).toContain('<clipPath id="ts-stage-clip-a"><rect x="260" y="20" width="90" height="90">');
    expect(markup).toContain('<mask id="ts-stage-mask-a"><g opacity="0.6" fill="#fff" stroke="#fff"><circle cx="150" cy="120" r="40">');
  });

  it("shifts the visible trim window with trimOffset", () => {
    const base = trimWindow({ trimStart: 0.2, trimEnd: 0.6, trimOffset: 0 });
    expect(base.start).toBeCloseTo(0.2, 6);
    expect(base.end).toBeCloseTo(0.6, 6);
    const forward = trimWindow({ trimStart: 0.2, trimEnd: 0.6, trimOffset: 0.1 });
    expect(forward.start).toBeCloseTo(0.3, 6);
    expect(forward.end).toBeCloseTo(0.7, 6);
    const backward = trimWindow({ trimStart: 0.2, trimEnd: 0.6, trimOffset: -0.1 });
    expect(backward.start).toBeCloseTo(0.1, 6);
    expect(backward.end).toBeCloseTo(0.5, 6);
    const clamped = trimWindow({ trimStart: 0.2, trimEnd: 0.6, trimOffset: -0.5 });
    expect(clamped.start).toBe(0);
    expect(clamped.end).toBeCloseTo(0.1, 6);
    const overrun = trimWindow({ trimStart: 0.8, trimEnd: 0.9, trimOffset: 0.5 });
    expect(overrun.start).toBe(1);
    expect(overrun.end).toBe(1);
  });
});
