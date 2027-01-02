import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SvgElementSchema } from "../src/schema/elements";
import { SvgBlock, trimWindow } from "../src/primitives/SvgBlock";
import { svgNodeBoxes, svgWorldRect } from "../src/svg/evaluate";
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

  it("uses evaluated morph/trim/group bounds for camera tracking and editor boxes", () => {
    const svg = element({
      viewBox: { x: 0, y: 0, w: 800, h: 300 },
      rect: { x: 0, y: 0, w: 800, h: 300 },
      nodes: [
        {
          id: "group",
          type: "g",
          transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 },
          style: { opacity: 1, fill: "none", stroke: "none", strokeWidth: 1, visible: true },
          children: [
            {
              id: "mover",
              type: "path",
              transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 },
              style: { opacity: 1, fill: "none", stroke: "#000", strokeWidth: 2, visible: true },
              geometry: { d: "M 0 0 L 100 0 L 100 100 L 0 100 Z" },
              morph: { d: "M 200 0 L 300 0 L 300 100 L 200 100 Z", mode: "resample" },
            },
          ],
        },
      ],
      tracks: [
        { id: "morph", targetId: "mover", property: "morphProgress", keyframes: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }] },
        { id: "move", targetId: "mover", property: "x", keyframes: [{ frame: 0, value: 0 }, { frame: 10, value: 100 }] },
        { id: "trim", targetId: "mover", property: "trimEnd", keyframes: [{ frame: 0, value: 0.4 }, { frame: 10, value: 0.4 }] },
        { id: "trimStart", targetId: "mover", property: "trimStart", keyframes: [{ frame: 0, value: 0.1 }, { frame: 10, value: 0.1 }] },
      ],
    });
    const at0 = svgWorldRect(svg, "mover", 0)!;
    const at10 = svgWorldRect(svg, "mover", 10)!;
    expect(at0.x).toBeLessThan(at10.x);
    expect(at0.w).toBeLessThan(100);
    const group0 = svgWorldRect(svg, "group", 0)!;
    const group10 = svgWorldRect(svg, "group", 10)!;
    expect(group10.x).toBeGreaterThan(group0.x);
    const box10 = svgNodeBoxes(svg, 10).find((box) => box.id === "mover")!;
    expect(box10.box.x).toBeCloseTo(at10.x, 3);
  });
});
