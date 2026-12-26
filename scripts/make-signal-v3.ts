/**
 * The Shape of a Signal — 15s motion benchmark.
 *
 * A single continuous SVG world: key → route → processing module → router → one target → brand lockup. Camera actions follow the subject; the route,
 * module contour, target contour and pulse all morph by real geometry keys.
 *
 * The generated spec is imported into the Studio, then edited through the real
 * UI (path anchor, morph curve, camera zoom, Stagger) and exported there.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { SvgElementSchema } from "../src/schema/elements";
import { VideoSpecSchema } from "../src/schema/spec";
import type { SvgNode, SvgTrack } from "../src/schema/svg";
import { C, EASE, circle, group, keyframe, line, node, path, rect, text, track } from "./style-kit";

const W = 1920;
const H = 1080;
const DUR = 450;
const ORANGE = C.orange;
const INK = C.ink;

const k = keyframe;

/* ------------------------------------------------------------------ paths */

function sampleRoundedRect(x: number, y: number, w: number, h: number, r: number, step = 2): string {
  const pts: [number, number][] = [];
  const push = (px: number, py: number) => pts.push([px, py]);
  const arc = (cx: number, cy: number, start: number, dir: 1 | -1 = 1) => {
    for (let i = step; i <= 8; i += step) {
      const a = start + dir * (Math.PI / 2) * (i / 8);
      push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
  };
  push(x + r, y);
  for (let i = step; i <= 24; i += step) push(x + r + ((w - 2 * r) * i) / 24, y);
  arc(x + w - r, y + r, -Math.PI / 2, 1);
  for (let i = step; i <= 24; i += step) push(x + w, y + r + ((h - 2 * r) * i) / 24);
  arc(x + w - r, y + h - r, 0, 1);
  for (let i = step; i <= 24; i += step) push(x + w - r - ((w - 2 * r) * i) / 24, y + h);
  arc(x + r, y + h - r, Math.PI / 2, 1);
  for (let i = step; i <= 24; i += step) push(x, y + h - r - ((h - 2 * r) * i) / 24);
  arc(x + r, y + r, Math.PI, 1);
  const d = pts.map(([px, py], i) => `${i === 0 ? "M" : "L"} ${px.toFixed(2)} ${py.toFixed(2)}`).join(" ");
  return `${d} Z`;
}

function roundedPoly(points: [number, number][], radius: number): string {
  const parts: string[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[(i - 1 + points.length) % points.length]!;
    const cur = points[i]!;
    const next = points[(i + 1) % points.length]!;
    const v1 = [prev[0] - cur[0], prev[1] - cur[1]] as const;
    const v2 = [next[0] - cur[0], next[1] - cur[1]] as const;
    const l1 = Math.hypot(v1[0], v1[1]);
    const l2 = Math.hypot(v2[0], v2[1]);
    const rr = Math.min(radius, l1 / 2, l2 / 2);
    const a = [cur[0] + (v1[0] / l1) * rr, cur[1] + (v1[1] / l1) * rr] as const;
    const b = [cur[0] + (v2[0] / l2) * rr, cur[1] + (v2[1] / l2) * rr] as const;
    if (i === 0) parts.push(`M ${a[0].toFixed(2)} ${a[1].toFixed(2)}`);
    else parts.push(`L ${a[0].toFixed(2)} ${a[1].toFixed(2)}`);
    for (let s = 1; s <= 6; s += 1) {
      const t = s / 6;
      const q = [
        (1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * cur[0] + t * t * b[0],
        (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * cur[1] + t * t * b[1],
      ] as const;
      parts.push(`L ${q[0].toFixed(2)} ${q[1].toFixed(2)}`);
    }
    parts.push(`L ${b[0].toFixed(2)} ${b[1].toFixed(2)}`);
  }
  return `${parts.join(" ")} Z`;
}

function hexPoints(cx: number, cy: number, r: number): [number, number][] {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (-90 + i * 60) * (Math.PI / 180);
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as [number, number];
  });
}

function circleD(cx: number, cy: number, r: number, n = 48): string {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return `${i === 0 ? "M" : "L"} ${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)}`;
  }).join(" ") + " Z";
}

function diamondD(cx: number, cy: number, r: number): string {
  return `M ${cx} ${cy - r} L ${cx + r} ${cy} L ${cx} ${cy + r} L ${cx - r} ${cy} Z`;
}

function tSilhouetteD(x: number, y: number): string {
  // 200 x 140 closed T: bar x..x+200, y..y+40; stem centred, y+40..y+140
  const bar = 40;
  const stem = 40;
  const left = x;
  const right = x + 200;
  const mid = x + 100;
  return `M ${left} ${y} L ${right} ${y} L ${right} ${y + bar} L ${mid + stem / 2} ${y + bar} L ${mid + stem / 2} ${y + 140} L ${mid - stem / 2} ${y + 140} L ${mid - stem / 2} ${y + bar} L ${left} ${y + bar} Z`;
}

const KEY_CX = 400;
const KEY_CY = 740;
const KEY_BASE = sampleRoundedRect(260, 600, 280, 280, 42);
const KEY_PRESS = sampleRoundedRect(270, 610, 260, 260, 32);

const ROUTE =
  "M 400 740 C 460 740 500 735 540 710 C 590 675 620 640 660 610 " +
  "C 690 585 700 570 720 560 C 760 560 800 560 840 560 C 880 560 920 560 960 560";
const BRANCH_A = "M 840 560 C 880 510 940 480 1060 480 L1180 480";
const BRANCH_C = "M 840 560 C 880 680 1000 760 1180 800";

const MODULE_X = 720;
const MODULE_Y = 560;
function gearD(cx: number, cy: number, rOut: number, rIn: number, teeth: number): string {
  const pts: string[] = [];
  for (let i = 0; i < teeth * 2; i += 1) {
    const a = (-90 + (i * 360) / (teeth * 2)) * (Math.PI / 180);
    const rr = i % 2 === 0 ? rOut : rIn;
    pts.push(`${i === 0 ? "M" : "L"} ${(cx + Math.cos(a) * rr).toFixed(2)} ${(cy + Math.sin(a) * rr).toFixed(2)}`);
  }
  return `${pts.join(" ")} Z`;
}

const MODULE_BASE = roundedPoly(hexPoints(0, 0, 150), 20);
const MODULE_MORPH = gearD(0, 0, 180, 120, 6);

const TARGET_B_X = 900;
const TARGET_B_Y = 500;
const T_CARD = sampleRoundedRect(0, 0, 120, 120, 14);
const T_TARGET = tSilhouetteD(-40, 40);

/* ------------------------------------------------------------------ stage */

function stage(): Record<string, unknown> {
  const nodes: SvgNode[] = [];

  nodes.push(rect("paper", 0, 0, W, H, { style: { fill: C.paper, stroke: "none", strokeWidth: 1 } }));

  // world grid — the measurement field behind everything
  const grid: SvgNode[] = [];
  for (let i = 0; i <= 12; i += 1) {
    grid.push(line(`grid-v-${i}`, i * 160, 0, i * 160, H, { stroke: C.hair, strokeWidth: 1, opacity: 0.32 }));
  }
  for (let i = 0; i <= 6; i += 1) {
    grid.push(line(`grid-h-${i}`, 0, i * 180, W, i * 180, { stroke: C.hair, strokeWidth: 1, opacity: 0.32 }));
  }
  grid.push(line("baseline", 0, 560, W, 560, { stroke: C.hairStrong, strokeWidth: 1, opacity: 0.45 }));
  nodes.push(group("field", grid));

  // measurement dial around the processor
  const ticks: SvgNode[] = [];
  for (let i = 0; i < 36; i += 1) {
    const a = (i / 36) * Math.PI * 2;
    const long = i % 3 === 0 ? 12 : 6;
    const r0 = 392;
    const r1 = 392 + long;
    ticks.push(
      line(
        `dial-tick-${i}`,
        Math.cos(a) * r0,
        Math.sin(a) * r0,
        Math.cos(a) * r1,
        Math.sin(a) * r1,
        { stroke: C.hairStrong, strokeWidth: 1, opacity: 0.5 },
      ),
    );
  }
  nodes.push(
    group(
      "field-rings",
      [
        circle("ring-1", 0, 0, 220, { style: { fill: "none", stroke: C.hair, strokeWidth: 1, opacity: 0.35 } }),
        circle("ring-2", 0, 0, 300, { style: { fill: "none", stroke: C.hair, strokeWidth: 1, opacity: 0.28 } }),
        circle("ring-3", 0, 0, 392, { style: { fill: "none", stroke: C.hair, strokeWidth: 1, opacity: 0.22 } }),
        ...ticks,
      ],
      { x: 720, y: 560, anchorX: 0, anchorY: 0 },
    ),
  );

  // the source key
  const keyCapNode = path("key-cap", KEY_BASE, {
    fill: INK,
    stroke: "none",
    strokeWidth: 1,
    style: { linejoin: "round" },
  });
  keyCapNode.morph = { d: KEY_PRESS, mode: "resample" };
  nodes.push(
    group(
      "key",
      [
        keyCapNode,
        rect("key-plate", 330, 670, 140, 140, { rx: 22, style: { fill: C.paper, stroke: C.ink2, strokeWidth: 1.5 } }),
        text("key-index", 400, 626, "01", 12, { mono: true, anchor: "middle", fill: C.muted, spacing: 1.2 }),
      ],
      { anchorX: KEY_CX, anchorY: KEY_CY },
    ),
  );

  // the whole journey, faint, then the live stroke
  nodes.push(path("route-guide", ROUTE, { stroke: C.hairStrong, strokeWidth: 1, opacity: 0.55 }));
  nodes.push(path("route", ROUTE, { stroke: ORANGE, strokeWidth: 3, style: { linejoin: "round", linecap: "round" } }));

  // camera anchors at the bends (visible ticks, small)
  nodes.push(
    circle("bend-1", 540, 710, 4, { style: { fill: C.paper, stroke: C.hairStrong, strokeWidth: 1.5 } }),
    circle("bend-2", 660, 610, 4, { style: { fill: C.paper, stroke: C.hairStrong, strokeWidth: 1.5 } }),
  );

  // processor module
  const arms: SvgNode[] = [];
  for (let i = 0; i < 6; i += 1) {
    arms.push(
      group(
        `arm-${i}`,
        [path(`arm-line-${i}`, "M 0 -42 L 0 -142", { stroke: C.hairStrong, strokeWidth: 2, style: { linecap: "round" } })],
        { rotation: i * 60 },
      ),
    );
  }
  const cells: SvgNode[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    cells.push(
      group(
        `cell-${i}`,
        [rect(`cell-square-${i}`, -7, -7, 14, 14, { rx: 3, style: { fill: C.ink2, stroke: "none", strokeWidth: 1 } })],
        { x: Math.round(600 + Math.cos(a) * 112 - 600), y: Math.round(560 + Math.sin(a) * 112 - 560) },
      ),
    );
  }
  nodes.push(
    node({
      id: "module",
      type: "g",
      style: { clipPathId: "module-iris" },
      children: [
        group(
          "module-rot",
          [
            node({
              id: "module-outer",
              type: "path",
              style: { stroke: INK, strokeWidth: 2, linejoin: "round" },
              geometry: { d: MODULE_BASE },
              morph: { d: MODULE_MORPH, mode: "resample" },
            }),
            group("module-layers", [
              path("layer-1", roundedPoly(hexPoints(0, 0, 112), 18), { stroke: C.hairStrong, strokeWidth: 1.5 }),
              path("layer-2", roundedPoly([[-80, -80], [80, -80], [80, 80], [-80, 80]], 18), { stroke: C.ink2, strokeWidth: 1.5 }),
              path("layer-3", circleD(0, 0, 52), { stroke: C.hairStrong, strokeWidth: 1.5 }),
            ]),
            group("module-arms", arms),
            group("module-cells", cells),
            circle("module-core", 0, 0, 20, { style: { fill: INK, stroke: "none", strokeWidth: 1 } }),
          ],
          { x: MODULE_X, y: MODULE_Y, anchorX: 0, anchorY: 0 },
        ),
      ],
    }),
  );

  // hidden morph-target alternative: editable in the Inspector, not painted
  nodes.push(path("module-alt", gearD(0, 0, 190, 118, 8), { stroke: "none", fill: "none", opacity: 0 }));

  // router
  nodes.push(
    group(
      "router",
      [
        path("router-diamond", diamondD(0, 0, 46), { stroke: INK, strokeWidth: 2 }),
        circle("router-dot", 0, 0, 8, { style: { fill: ORANGE, stroke: "none", strokeWidth: 1 } }),
      ],
      { x: 840, y: 560, anchorX: 0, anchorY: 0 },
    ),
  );

  nodes.push(
    path("branch-a", BRANCH_A, { stroke: C.hairStrong, strokeWidth: 1.5, opacity: 0.8 }),
    path("branch-c", BRANCH_C, { stroke: C.hairStrong, strokeWidth: 1.5, opacity: 0.8 }),
  );

  // targets A / C are context; B is the selected destination
  const targetCard = (id: string, x: number, y: number, label: string, stroke: string, fill: string): SvgNode[] => [
    group(
      id,
      [
        path(`${id}-card`, sampleRoundedRect(0, 0, 120, 120, 14), { fill, stroke, strokeWidth: 1.5, style: { linejoin: "round" } }),
        text(`${id}-label`, 60, 48, label, 30, { weight: 700, anchor: "middle", fill: C.ink, spacing: 0.5 }),
        text(`${id}-status`, 60, 94, "IDLE", 12, { mono: true, anchor: "middle", fill: C.muted, spacing: 1.2 }),
      ],
      { x, y, anchorX: 60, anchorY: 60 },
    ),
  ];
  nodes.push(...targetCard("target-a", 1120, 420, "A", C.hairStrong, C.white));
  nodes.push(...targetCard("target-c", 1120, 740, "C", C.hairStrong, C.white));
  nodes.push(
    group(
      "target-b",
      [
        node({
          id: "target-b-card",
          type: "path",
          style: { fill: C.white, stroke: INK, strokeWidth: 1.5, linejoin: "round" },
          geometry: { d: T_CARD },
          morph: { d: T_TARGET, mode: "resample" },
        }),
        group("target-b-text", [
          text("target-b-label", 60, 34, "B", 30, { weight: 700, anchor: "middle", fill: C.ink, spacing: 0.5 }),
          text("target-b-status", 60, 94, "TARGET", 12, { mono: true, anchor: "middle", fill: C.muted, spacing: 1.2 }),
        ], { anchorX: 60, anchorY: 60 }),
        path(
          "target-b-bracket",
          "M -8 22 L -8 -8 L 22 -8 M 98 -8 L 128 -8 L 128 22 M 128 98 L 128 128 L 98 128 M 22 128 L -8 128 L -8 98",
          { stroke: ORANGE, strokeWidth: 2.5 },
        ),
      ],
      { x: TARGET_B_X, y: TARGET_B_Y, anchorX: 60, anchorY: 60 },
    ),
  );

  // brand lockup: the B target morphs into the T, the pulse becomes the plane
  nodes.push(
    node({
      id: "brand-text",
      type: "g",
      style: { maskId: "wordmark-mask" },
      children: [
        text("brand-wordmark", 1080, 680, "TECHSHORT", 80, { weight: 700, fill: C.ink, spacing: 1.4 }),
        text("brand-descriptor", 1080, 724, "THE SHAPE OF A SIGNAL", 20, { mono: true, fill: C.ink2, spacing: 2 }),
      ],
    }),
    path("brand-rule", "M 1080 758 L 1568 758", { stroke: ORANGE, strokeWidth: 2 }),
    rect("brand-frame", 840, 540, 720, 220, { style: { fill: "none", stroke: "none", strokeWidth: 1 } }),
  );

  // the signal: a circle that becomes the brand plane, plus an oriented chevron.
  // It is last in paint order so it stays above the module and the target card.
  nodes.push(
    node({
      id: "pulse",
      type: "path",
      style: { fill: ORANGE, stroke: C.white, strokeWidth: 2, visible: true },
      geometry: { d: circleD(0, 0, 12, 48) },
      morph: { d: sampleRoundedRect(-12, -12, 24, 24, 5, 2), mode: "resample" },
      pathMotion: { nodeId: "route", orient: true, offset: 0 },
    }),
    node({
      id: "pulse-tip",
      type: "path",
      style: { stroke: ORANGE, strokeWidth: 3, fill: "none", visible: true, linecap: "round" },
      geometry: { d: "M -12 -6 L 2 0 L -12 6" },
      pathMotion: { nodeId: "route", orient: true, offset: 0.006 },
    }),
  );

  const tracks: SvgTrack[] = [];
  const add = (nodeId: string, property: SvgTrack["property"], keys: SvgTrack["keyframes"], id = `${nodeId}-${property}`) => {
    tracks.push(track(id, nodeId, property, keys));
  };

  // key press + pulse birth: anticipation, press, spring release
  add("key", "scaleY", [k(0, 1, EASE.linear), k(12, 1, EASE.linear), k(20, 1.045, EASE.press), k(30, 0.88, EASE.linear), k(40, 0.88, EASE.linear), k(50, 1.06, EASE.press), k(62, 1, EASE.settle), k(230, 1, EASE.linear), k(300, 0.001, EASE.settle)]);
  add("key", "scaleX", [k(0, 1, EASE.linear), k(230, 1, EASE.linear), k(300, 0.001, EASE.settle)]);
  add("key", "y", [k(0, 0, EASE.linear), k(12, 0, EASE.linear), k(20, 2, EASE.press), k(30, 8, EASE.linear), k(40, 8, EASE.linear), k(50, -2, EASE.press), k(62, 0, EASE.settle)]);
  add("key-cap", "morphProgress", [k(0, 0, EASE.linear), k(12, 0, EASE.linear), k(20, 0.7, EASE.press), k(36, 0.7, EASE.linear), k(52, 0, EASE.settle)]);
  add("key-plate", "scaleX", [k(0, 1, EASE.linear), k(26, 1, EASE.linear), k(32, 0.94, EASE.press), k(50, 1, EASE.settle)]);
  add("key-plate", "scaleY", [k(0, 1, EASE.linear), k(26, 1, EASE.linear), k(32, 0.94, EASE.press), k(50, 1, EASE.settle)]);

  // the pulse is carried by the press, then sprung out of the key
  add("pulse", "scaleX", [k(0, 1, EASE.linear), k(14, 1, EASE.linear), k(20, 1.06, EASE.press), k(30, 0.38, EASE.linear), k(38, 0.38, EASE.linear), k(46, 1.42, EASE.press), k(58, 1, EASE.settle), k(150, 1.35, EASE.settle), k(170, 1, EASE.settle), k(238, 1, EASE.linear), k(248, 0.9, EASE.press), k(300, 1.04, EASE.travel), k(330, 1, EASE.settle), k(340, 0.68, EASE.press), k(348, 1.28, EASE.press), k(358, 1, EASE.settle), k(365, 1, EASE.linear), k(390, 1, EASE.settle)]);
  add("pulse", "scaleY", [k(0, 1, EASE.linear), k(14, 1, EASE.linear), k(20, 1.06, EASE.press), k(30, 0.38, EASE.linear), k(38, 0.38, EASE.linear), k(46, 1.42, EASE.press), k(58, 1, EASE.settle), k(150, 1.35, EASE.settle), k(170, 1, EASE.settle), k(238, 1, EASE.linear), k(248, 0.9, EASE.press), k(300, 1.04, EASE.travel), k(330, 1, EASE.settle), k(340, 0.68, EASE.press), k(348, 1.28, EASE.press), k(358, 1, EASE.settle), k(365, 1, EASE.linear), k(390, 1, EASE.settle)]);
  const journey = [
    k(0, 0, EASE.linear),
    k(30, 0, EASE.linear),
    k(55, 0, EASE.linear),
    k(75, 0, EASE.linear),
    k(85, 0.06, EASE.travel),
    k(100, 0.2, EASE.travel),
    k(125, 0.44, EASE.travel),
    k(150, 0.62, EASE.settle),
    k(170, 0.62, EASE.linear),
    k(238, 0.62, EASE.linear),
    k(250, 0.64, EASE.travel),
    k(270, 0.7, EASE.travel),
    k(290, 0.8, EASE.travel),
    k(310, 0.9, EASE.travel),
    k(330, 0.965, EASE.travel),
    k(342, 0.995, EASE.settle),
    k(348, 1, EASE.settle),
  ];
  add("pulse", "pathProgress", journey);
  add("pulse", "morphProgress", [k(0, 0, EASE.linear), k(365, 0, EASE.linear), k(390, 1, EASE.settle)]);
  add("pulse", "stroke", [k(0, C.white, EASE.linear), k(365, C.white, EASE.linear), k(390, "none", EASE.settle)]);
  add("pulse-tip", "pathProgress", journey);
  add("pulse-tip", "scaleX", [k(0, 0, EASE.linear), k(70, 0, EASE.linear), k(84, 1, EASE.settle), k(348, 1, EASE.linear), k(358, 0, EASE.settle)]);
  add("pulse-tip", "scaleY", [k(0, 0, EASE.linear), k(70, 0, EASE.linear), k(84, 1, EASE.settle), k(348, 1, EASE.linear), k(358, 0, EASE.settle)]);

  // route growth: release, sprint, module hold, exit, arrival
  add("route", "trimEnd", [
    k(0, 0, EASE.linear), k(55, 0, EASE.linear), k(75, 0, EASE.linear), k(85, 0.07, EASE.travel),
    k(100, 0.21, EASE.travel), k(125, 0.45, EASE.travel), k(150, 0.62, EASE.settle),
    k(238, 0.62, EASE.linear), k(270, 0.7, EASE.travel), k(290, 0.8, EASE.travel), k(310, 0.9, EASE.travel),
    k(330, 0.965, EASE.travel), k(348, 1, EASE.settle),
  ]);
  add("route", "trimStart", [
    k(0, 0, EASE.linear), k(60, 0, EASE.linear), k(90, 0.02, EASE.travel), k(120, 0.18, EASE.travel),
    k(150, 0.38, EASE.travel), k(210, 0.48, EASE.linear), k(238, 0.53, EASE.travel), k(270, 0.6, EASE.travel),
    k(310, 0.72, EASE.travel), k(340, 0.9, EASE.travel), k(360, 1, EASE.settle),
  ]);
  add("route-guide", "trimEnd", [k(0, 1, EASE.linear), k(345, 1, EASE.linear), k(365, 0, EASE.settle)]);

  // field counter-motion: slow, non-decorative measure shift
  add("field", "x", [k(0, 0, EASE.linear), k(75, 0, EASE.linear), k(150, -12, EASE.travel), k(240, -12, EASE.linear), k(330, 0, EASE.travel)]);
  add("field", "y", [k(0, 0, EASE.linear), k(75, 0, EASE.linear), k(150, 6, EASE.travel), k(240, 6, EASE.linear), k(400, 0, EASE.travel)]);

  // processor: arrive → unpack → process → aggregate → gear
  add("module-iris", "maskScale", [k(0, 0.02, EASE.linear), k(100, 0.02, EASE.linear), k(135, 1, EASE.travel)]);
  add("module-outer", "morphProgress", [k(150, 0, EASE.linear), k(168, 0.18, EASE.travel), k(205, 1, EASE.settle), k(240, 1, EASE.linear)]);
  add("module-layers", "rotation", [k(150, 0, EASE.linear), k(185, 8, EASE.travel), k(225, 0, EASE.settle)]);
  add("module-layers", "scaleX", [k(150, 0.82, EASE.linear), k(180, 1.12, EASE.travel), k(220, 0.96, EASE.settle)]);
  add("module-layers", "scaleY", [k(150, 0.82, EASE.linear), k(180, 1.12, EASE.travel), k(220, 0.96, EASE.settle)]);
  add("module-rot", "rotation", [k(150, 0, EASE.linear), k(205, 6, EASE.travel), k(240, 0, EASE.settle)]);
  add("module-rot", "scaleX", [k(150, 1, EASE.linear), k(225, 1, EASE.linear), k(240, 0.62, EASE.settle), k(300, 0.001, EASE.settle)]);
  add("module-rot", "scaleY", [k(150, 1, EASE.linear), k(225, 1, EASE.linear), k(240, 0.62, EASE.settle), k(300, 0.001, EASE.settle)]);
  // six cells unpack outward, then retract for aggregation; the Stagger UI adds child scaleX
  add("module-cells", "scaleX", [k(150, 1, EASE.linear), k(156, 0.94, EASE.press), k(168, 1.5, EASE.travel), k(192, 1.5, EASE.linear), k(212, 0.84, EASE.settle), k(224, 1.04, EASE.press), k(236, 1, EASE.settle)]);
  add("module-cells", "scaleY", [k(150, 1, EASE.linear), k(156, 0.94, EASE.press), k(168, 1.5, EASE.travel), k(192, 1.5, EASE.linear), k(212, 0.84, EASE.settle), k(224, 1.04, EASE.press), k(236, 1, EASE.settle)]);
  for (let i = 0; i < 6; i += 1) {
    add(`arm-line-${i}`, "trimEnd", [k(0, 0, EASE.linear), k(150 + i * 3, 0, EASE.linear), k(184 + i * 3, 1, EASE.travel)]);
    add(`cell-square-${i}`, "fill", [k(0, C.ink2, EASE.linear), k(154, C.ink2, EASE.linear), k(160 + i * 2, C.orange, EASE.travel), k(194 + i * 2, C.orange, EASE.linear), k(210 + i * 2, C.ink2, EASE.settle)]);
  }

  // router commit
  add("router", "scaleX", [k(0, 1, EASE.linear), k(280, 1, EASE.linear), k(300, 1.14, EASE.press), k(318, 0.98, EASE.settle), k(330, 1.04, EASE.press), k(345, 1, EASE.settle), k(355, 0.001, EASE.settle)]);
  add("router", "scaleY", [k(0, 1, EASE.linear), k(280, 1, EASE.linear), k(300, 1.14, EASE.press), k(318, 0.98, EASE.settle), k(330, 1.04, EASE.press), k(345, 1, EASE.settle), k(355, 0.001, EASE.settle)]);
  add("router-dot", "fill", [k(0, C.ink2, EASE.linear), k(280, C.ink2, EASE.linear), k(300, C.orange, EASE.settle), k(345, C.orange, EASE.linear), k(355, C.ink2, EASE.settle)]);

  // selected target: bracket commits, then the T reconstruction
  add("target-b-bracket", "trimEnd", [k(0, 0, EASE.linear), k(330, 0, EASE.linear), k(345, 1, EASE.travel)]);
  add("target-b-status", "fill", [k(0, C.muted, EASE.linear), k(330, C.muted, EASE.linear), k(345, ORANGE, EASE.settle)]);
  add("target-b-card", "morphProgress", [k(0, 0, EASE.linear), k(355, 0, EASE.linear), k(385, 1, EASE.travel)]);
  add("target-b-card", "fill", [k(0, C.white, EASE.linear), k(355, C.white, EASE.linear), k(378, INK, EASE.settle)]);
  add("target-b-card", "stroke", [k(0, INK, EASE.linear), k(355, INK, EASE.linear), k(378, "none", EASE.settle)]);
  add("target-b-text", "scaleX", [k(0, 1, EASE.linear), k(355, 1, EASE.linear), k(372, 0.01, EASE.settle)]);
  add("target-b-text", "scaleY", [k(0, 1, EASE.linear), k(355, 1, EASE.linear), k(372, 0.01, EASE.settle)]);
  add("target-b-bracket", "trimStart", [k(0, 0, EASE.linear), k(350, 0, EASE.linear), k(362, 1, EASE.settle)]);
  add("target-a", "scaleX", [k(0, 1, EASE.linear), k(150, 1, EASE.linear), k(168, 0.001, EASE.settle)]);
  add("target-a", "scaleY", [k(0, 1, EASE.linear), k(150, 1, EASE.linear), k(168, 0.001, EASE.settle)]);
  add("target-c", "scaleX", [k(0, 1, EASE.linear), k(150, 1, EASE.linear), k(168, 0.001, EASE.settle)]);
  add("target-c", "scaleY", [k(0, 1, EASE.linear), k(150, 1, EASE.linear), k(168, 0.001, EASE.settle)]);
  add("branch-a", "trimEnd", [k(0, 1, EASE.linear), k(150, 1, EASE.linear), k(168, 0, EASE.settle)]);
  add("branch-c", "trimEnd", [k(0, 1, EASE.linear), k(150, 1, EASE.linear), k(168, 0, EASE.settle)]);
  add("brand-rule", "trimEnd", [k(0, 0, EASE.linear), k(400, 0, EASE.linear), k(420, 1, EASE.travel)]);
  add("wordmark-mask", "maskMorphProgress", [k(0, 0, EASE.linear), k(370, 0, EASE.linear), k(405, 1, EASE.travel)]);

  return SvgElementSchema.parse({
    id: "signal-stage",
    type: "svg",
    layer: 2,
    rect: { x: 0, y: 0, w: W, h: H },
    bleed: true,
    viewBox: { x: 0, y: 0, w: W, h: H },
    preserveAspectRatio: "xMidYMid meet",
    nodes,
    tracks,
    defs: {
      gradients: [],
      masks: [
        { id: "module-iris", usage: "clip", shape: "circle", cx: 720, cy: 560, r: 190, opacity: 1 },
        {
          id: "wordmark-mask",
          usage: "mask",
          shape: "path",
          d: "M 1050 588 L 1078 588 L 1078 766 L 1050 766 Z",
          morph: { d: "M 1050 588 L 1700 588 L 1700 766 L 1050 766 Z", mode: "resample" },
          opacity: 1,
        },
      ],
    },
  });
}

/* ------------------------------------------------------------------ camera */

function cameraActions(): Record<string, unknown>[] {
  const stageId = "signal-stage";
  const c = (nodeId: string, zoom: number) => ({ targetId: stageId, nodeId, zoom });
  return [
    {
      id: "cam-birth", atFrame: 0, durationFrames: 75, easing: "linear", kind: "camera",
      payload: { path: [c("key", 3.0), c("key", 2.4), c("pulse", 1.6)], pathStepFrames: [30, 25, 20], pathEasing: [EASE.travel, EASE.travel, EASE.settle].map((b) => ({ bezier: b })) },
    },
    {
      id: "cam-track", atFrame: 75, durationFrames: 75, easing: "linear", kind: "camera",
      payload: {
        targetId: stageId,
        follow: {
          targetId: stageId,
          nodeId: "pulse",
          mode: "exact",
          anchorX: 0.34,
          anchorY: 0.5,
          offsetX: 0,
          offsetY: 0,
          zoom: 1.6,
          smoothingFrames: 6,
          zoomStages: [],
        },
      },
    },
    {
      id: "cam-push", atFrame: 150, durationFrames: 90, easing: "linear", kind: "camera",
      payload: { path: [c("pulse", 1.6), c("module-core", 2.4), c("module-core", 2.6)], pathStepFrames: [20, 25, 45], pathEasing: [EASE.travel, EASE.travel, EASE.settle].map((b) => ({ bezier: b })) },
    },
    {
      id: "cam-route", atFrame: 240, durationFrames: 90, easing: "linear", kind: "camera",
      payload: { path: [c("module-core", 2.6), c("router", 1.7), c("target-b", 1.7)], pathStepFrames: [20, 25, 45], pathEasing: [EASE.travel, EASE.travel, EASE.settle].map((b) => ({ bezier: b })) },
    },
    {
      id: "cam-settle", atFrame: 330, durationFrames: 20, easing: "linear", kind: "camera",
      payload: { path: [c("target-b", 1.7), c("target-b", 1.66), c("target-b", 1.7)], pathStepFrames: [8, 6, 6], pathEasing: [EASE.press, EASE.settle, EASE.settle].map((b) => ({ bezier: b })) },
    },
    {
      id: "cam-brand", atFrame: 350, durationFrames: 50, easing: "linear", kind: "camera",
      payload: { path: [c("target-b", 1.7), c("brand-frame", 1.25), c("brand-frame", 1.3)], pathStepFrames: [15, 20, 15], pathEasing: [EASE.travel, EASE.travel, EASE.settle].map((b) => ({ bezier: b })) },
    },
  ];
}

/* ------------------------------------------------------------------ spec */

function scaffold(): Record<string, unknown>[] {
  return [
    { id: "tpl-flow", type: "flow", layer: 0, rect: { x: 0, y: 0, w: 1, h: 1 }, bleed: true, tone: "neutral", edges: [{ fromId: "tpl-a", toId: "tpl-b" }] },
    { id: "tpl-a", type: "node", layer: 0, rect: { x: 0, y: 0, w: 1, h: 1 }, bleed: true, title: "A", variant: "plain", tone: "neutral" },
    { id: "tpl-b", type: "node", layer: 0, rect: { x: 0, y: 0, w: 1, h: 1 }, bleed: true, title: "B", variant: "plain", tone: "neutral" },
  ];
}

const spec = VideoSpecSchema.parse({
  schemaVersion: "0.3",
  id: "shape-of-a-signal-v3",
  language: "zh-CN",
  topic: "The Shape of a Signal · V3",
  audience: "运动设计与技术影像创作者",
  keyQuestion: "一个信号如何在一次按压后连续地释放、传输、拆解、聚合、落点并重构品牌？",
  takeaway: "按压 → 释放 → 屏锚跟拍 → 拆解/处理/聚合 → 冲刺 → 落点回弹 → 品牌重构；一个主体、一条连续几何线索、每个动作的终点就是下一个动作的起点。",
  template: "mechanism",
  output: { width: W, height: H, fps: 30, format: "mp4" },
  themeId: "clean-light",
  targetDurationSec: DUR / 30,
  bpm: 120,
  beatOffsetSec: 0,
  sources: [],
  assets: [],
  narration: [],
  captions: { enabled: false, position: "bottom", maxLines: 2, style: "boxed" },
  scenes: [
    {
      id: "signal-flow",
      kind: "mechanism",
      purpose: "以屏锚跟拍、连续交接和真实拆解/聚合完成一次信号旅程；镜头始终跟随主体，13 秒品牌镜头不再有旧元素入画。",
      durationFrames: DUR,
      transitionIn: { type: "cut", durationFrames: 0 },
      focusIds: ["signal-stage"],
      contextIds: ["tpl-flow", "tpl-a", "tpl-b"],
      elements: [...scaffold(), stage()],
      actions: cameraActions(),
      narrationIds: [],
      sourceIds: [],
      props: { legend: false },
    },
  ],
}) as Record<string, unknown>;

writeFileSync(resolve("examples/shape-of-a-signal-v3.json"), `${JSON.stringify(spec, null, 2)}\n`, "utf8");
const scene = (spec as { scenes: { elements: { type: string; tracks: SvgTrack[]; nodes: SvgNode[] }[] }[] }).scenes[0]!;
const svg = scene.elements.find((element) => element.type === "svg")!;
console.log(`[signal-v3] ${svg.nodes.length} nodes · ${svg.tracks.length} tracks · ${DUR} frames`);
