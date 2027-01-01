/**
 * "两条直线，如何画出一个圆？" · 18.47 s / 554 f / 130 BPM / 40 beats.
 *
 * Trammel of Archimedes:
 *   A = O + (L cosθ, 0)   slider on the horizontal rail
 *   B = O + (0, L sinθ)   slider on the vertical rail
 *   |AB| = L              rigid rod (fixed length)
 *   P = (1−t)A + tB       pen clamped on the rod
 *     t=0.5  → circle  radius L/2
 *     t=0.75 → ellipse semi-axes L/4, 3L/4
 *
 * The rod is a real nested node at its midpoint M=(A+B)/2 with rotation
 * 180°−θ; the pen is its child at local x=(t−0.5)L, and a stylus child
 * counter-rotates so the needle stays vertical. The ellipse trail is the same
 * circle path under an affine scale (2(1−t), 2t) — never a morph.
 *
 * Run: npx tsx scripts/make-trammel-18s.ts
 */
import { writeFileSync } from "node:fs";
import { SvgElementSchema } from "../src/schema/elements";
import { VideoSpecSchema } from "../src/schema/spec";
import type { SvgKeyframe, SvgNode, SvgTrack } from "../src/schema/svg";
import { EASE, circle, group, keyframe, line, path, rect, text, track } from "./style-kit";

const W = 1080;
const H = 1920;
const FPS = 30;
const FRAMES = 554;
const BPM = 130;
const L = 500;
const O = { x: 540, y: 1000 };
const R = L / 2;
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
// The stroke starts 45° off the rail axes so the closure and the pen change do
// not land on the degenerate pose where the rod lies inside a rail.
const THETA0 = Math.PI / 4;

const C = {
  paper: "#F4F1EA",
  paperDeep: "#E6E0D1",
  ink: "#22262B",
  ink2: "#4E545C",
  muted: "#8B8C85",
  hair: "#CFC7B6",
  hairSoft: "#DDD6C7",
  graphite: "#2C3138",
  graphite2: "#3A4048",
  graphiteLight: "#4A505A",
  orange: "#F0561E",
  orangeBright: "#FF6B2B",
  paperInk: "#EDE7D9",
} as const;

const kfL = (frame: number, value: number | string) => keyframe(frame, value, EASE.linear);
const kfT = (frame: number, value: number | string) => keyframe(frame, value, EASE.travel);
const kfS = (frame: number, value: number | string) => keyframe(frame, value, EASE.settle);

// ------------------------------------------------------------------ schedule
const REVEAL = 69;
const CIRCLE_END = 207;
const SLIDE_START = 232;
const LOCK = 256;
const PAUSE_END = 276;
const ELLIPSE_END = 414;
const F_END = FRAMES;

function makeProfile(rampIn: number, rampOut: number): (t: number) => number {
  const N = 4096;
  const smooth = (x: number) => {
    const v = Math.min(1, Math.max(0, x));
    return v * v * (3 - 2 * v);
  };
  const velocity = (t: number): number => {
    if (t <= 0) return 0;
    if (t >= 1) return 0;
    if (t < rampIn) return smooth(t / rampIn);
    if (t > 1 - rampOut) return smooth((1 - t) / rampOut);
    return 1;
  };
  const cum: number[] = [0];
  let total = 0;
  for (let index = 1; index <= N; index += 1) {
    total += velocity((index - 0.5) / N);
    cum.push(total);
  }
  return (t: number): number => {
    const x = Math.min(1, Math.max(0, t)) * N;
    const i = Math.floor(x);
    const frac = x - i;
    const a = cum[Math.min(N, i)] ?? 0;
    const b = cum[Math.min(N, i + 1)] ?? a;
    return (a + (b - a) * frac) / (total || 1);
  };
}
const pass1 = makeProfile(0.03, 0.14);
const pass2 = makeProfile(0.14, 0.18);

function thetaAt(frame: number): number {
  if (frame <= CIRCLE_END) return THETA0 + TAU * pass1(frame / CIRCLE_END);
  if (frame <= PAUSE_END) return THETA0 + TAU;
  if (frame <= ELLIPSE_END) return THETA0 + TAU + TAU * pass2((frame - PAUSE_END) / (ELLIPSE_END - PAUSE_END));
  return THETA0 + 2 * TAU;
}
function tAt(frame: number): number {
  if (frame <= SLIDE_START) return 0.5;
  if (frame <= LOCK) {
    const u = (frame - SLIDE_START) / (LOCK - SLIDE_START);
    return 0.5 + 0.25 * u * u * (3 - 2 * u);
  }
  return 0.75;
}
const THETA: number[] = Array.from({ length: FRAMES }, (_, f) => thetaAt(f));

const posA = (deg: number) => ({ x: O.x + L * Math.cos(deg), y: O.y });
const posB = (deg: number) => ({ x: O.x, y: O.y + L * Math.sin(deg) });
const posP = (deg: number, t: number) => ({ x: O.x + (1 - t) * L * Math.cos(deg), y: O.y + t * L * Math.sin(deg) });
const midOf = (deg: number) => ({ x: O.x + (L / 2) * Math.cos(deg), y: O.y + (L / 2) * Math.sin(deg) });
const rodRot = (deg: number) => 180 - deg / DEG;

// ------------------------------------------------------------------ camera
interface Shot {
  id: string;
  start: number;
  end: number;
  guide: string;
  zoom: number;
  stages: Array<{ atFrame: number; zoom: number }>;
  desired: (frame: number) => { x: number; y: number };
}
const zoomAt = (stages: Shot["stages"], relative: number): number => {
  if (stages.length === 0) return 1;
  const first = stages[0] as { atFrame: number; zoom: number };
  if (relative <= first.atFrame) return first.zoom;
  let previous = first;
  for (let index = 1; index < stages.length; index += 1) {
    const next = stages[index] as { atFrame: number; zoom: number };
    if (relative < next.atFrame) {
      const span = next.atFrame - previous.atFrame;
      const t = span <= 0 ? 1 : (relative - previous.atFrame) / span;
      return previous.zoom + (next.zoom - previous.zoom) * t;
    }
    previous = next;
  }
  return previous.zoom;
};
const clampCenter = (point: { x: number; y: number }, zoom: number) => {
  const w = W / zoom;
  const h = H / zoom;
  return { x: Math.min(W - w / 2, Math.max(w / 2, point.x)), y: Math.min(H - h / 2, Math.max(h / 2, point.y)) };
};
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const HOME = { x: O.x, y: O.y - 30 };
// Frames where the camera hands control between the moving pen and a fixed
// world point. Each ramp starts from the exact pose at the handoff frame, so
// the guide never jumps and every shot stays seek-safe.
const ANCHOR = {
  macroStart: posP(thetaAt(40), 0.5),
  circleEnd: posP(thetaAt(150), 0.5),
  pausePen: posP(thetaAt(262), tAt(262)),
  ellipseStartPen: posP(thetaAt(316), 0.75),
  ellipseFollowEnd: posP(thetaAt(340), 0.75),
};
const lerp = (a: { x: number; y: number }, b: { x: number; y: number }, k: number) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });

function shotDesired(shot: string, frame: number): { x: number; y: number } {
  const pen = posP(thetaAt(frame), tAt(frame));
  if (shot === "macro") {
    if (frame <= 40) return pen;
    const k = easeInOut((frame - 40) / (REVEAL - 40));
    return lerp(ANCHOR.macroStart, { x: O.x, y: O.y - 40 }, k);
  }
  if (shot === "circle") {
    if (frame <= 150) return pen;
    if (frame <= 180) return lerp(ANCHOR.circleEnd, HOME, easeInOut((frame - 150) / 30));
    return HOME;
  }
  if (shot === "pause") {
    if (frame <= 212) return HOME;
    if (frame <= 240) return lerp(HOME, pen, easeInOut((frame - 212) / 28));
    if (frame <= 262) return pen;
    return lerp(ANCHOR.pausePen, HOME, easeInOut((frame - 262) / (PAUSE_END - 262)));
  }
  if (shot === "ellipse") {
    if (frame <= 292) return HOME;
    if (frame <= 316) return lerp(HOME, ANCHOR.ellipseStartPen, easeInOut((frame - 292) / 24));
    if (frame <= 340) return pen;
    if (frame <= 400) return lerp(ANCHOR.ellipseFollowEnd, HOME, easeInOut((frame - 340) / 60));
    return HOME;
  }
  return HOME;
}

const CAMERA_SHOTS: Shot[] = [
  {
    id: "cam-macro",
    start: 0,
    end: REVEAL,
    guide: "guide-a",
    zoom: 2.95,
    stages: [
      { atFrame: 0, zoom: 2.95 },
      { atFrame: 22, zoom: 2.95 },
      { atFrame: 40, zoom: 2.0 },
      { atFrame: 52, zoom: 1.25 },
      { atFrame: 58, zoom: 1.0 },
      { atFrame: 69, zoom: 1.0 },
    ],
    desired: (frame) => shotDesired("macro", frame),
  },
  {
    id: "cam-circle",
    start: REVEAL,
    end: CIRCLE_END,
    guide: "guide-b",
    zoom: 1.0,
    stages: [
      { atFrame: 0, zoom: 1.0 },
      { atFrame: 29, zoom: 1.0 },
      { atFrame: 47, zoom: 1.3 },
      { atFrame: 63, zoom: 1.28 },
      { atFrame: 92, zoom: 1.0 },
      { atFrame: 138, zoom: 1.0 },
    ],
    desired: (frame) => shotDesired("circle", frame),
  },
  {
    id: "cam-pause",
    start: CIRCLE_END,
    end: PAUSE_END,
    guide: "guide-c",
    zoom: 1.0,
    stages: [
      { atFrame: 0, zoom: 1.0 },
      { atFrame: 18, zoom: 1.42 },
      { atFrame: 40, zoom: 1.6 },
      { atFrame: 54, zoom: 1.56 },
      { atFrame: 69, zoom: 1.0 },
    ],
    desired: (frame) => shotDesired("pause", frame),
  },
  {
    id: "cam-ellipse",
    start: PAUSE_END,
    end: ELLIPSE_END,
    guide: "guide-d",
    zoom: 1.0,
    stages: [
      { atFrame: 0, zoom: 1.0 },
      { atFrame: 16, zoom: 1.02 },
      { atFrame: 40, zoom: 1.22 },
      { atFrame: 70, zoom: 1.24 },
      { atFrame: 96, zoom: 1.22 },
      { atFrame: 124, zoom: 1.0 },
      { atFrame: 138, zoom: 1.0 },
    ],
    desired: (frame) => shotDesired("ellipse", frame),
  },
  {
    id: "cam-finale",
    start: ELLIPSE_END,
    end: F_END,
    guide: "guide-e",
    zoom: 1.0,
    stages: [
      { atFrame: 0, zoom: 1.0 },
      { atFrame: 30, zoom: 1.02 },
      { atFrame: 100, zoom: 1.035 },
      { atFrame: 139, zoom: 1.045 },
    ],
    desired: (frame) => shotDesired("finale", frame),
  },
];

interface GuideKeys { id: string; x: SvgKeyframe[]; y: SvgKeyframe[] }
function bakeGuide(shot: Shot): GuideKeys {
  const points: Array<{ frame: number; x: number; y: number }> = [];
  for (let frame = shot.start; frame <= Math.min(shot.end, FRAMES - 1); frame += 1) {
    const zoom = zoomAt(shot.stages, frame - shot.start);
    const center = clampCenter(shot.desired(frame), zoom);
    points.push({ frame, x: Number(center.x.toFixed(2)), y: Number(center.y.toFixed(2)) });
  }
  const compress = (values: Array<{ frame: number; v: number }>): SvgKeyframe[] => {
    const out: Array<{ frame: number; v: number }> = [];
    for (let index = 0; index < values.length; index += 1) {
      const prev = values[index - 1]?.v;
      const next = values[index + 1]?.v;
      const cur = values[index] as { frame: number; v: number };
      if (index === 0 || index === values.length - 1 || prev !== cur.v || next !== cur.v) out.push(cur);
    }
    return out.map((item) => kfL(item.frame, item.v));
  };
  return { id: shot.guide, x: compress(points.map((point) => ({ frame: point.frame, v: point.x }))), y: compress(points.map((point) => ({ frame: point.frame, v: point.y }))) };
}
const GUIDES = CAMERA_SHOTS.map(bakeGuide);

// -------------------------------------------------------------------- nodes
const nodes: SvgNode[] = [];
const tracks: SvgTrack[] = [];
const addTrack = (id: string, targetId: string, property: SvgTrack["property"], list: SvgKeyframe[]) => {
  tracks.push(track(id, targetId, property, list));
};

nodes.push(rect("bg", 0, 0, W, H, { style: { fill: C.paper } }));
const gridLines: SvgNode[] = [];
for (let x = 0; x <= W; x += 120) gridLines.push(line(`grid-v-${x}`, x, 0, x, H, { stroke: C.hairSoft, strokeWidth: 1, opacity: 0.5 }));
for (let y = 120; y <= H - 120; y += 120) gridLines.push(line(`grid-h-${y}`, 0, y, W, y, { stroke: C.hairSoft, strokeWidth: 1, opacity: 0.42 }));
nodes.push(group("grid", gridLines, { style: { opacity: 0.5 } }));

const circlePath = (() => {
  const points = Array.from({ length: 361 }, (_, index) => {
    const a = THETA0 + index * DEG;
    return { x: R * Math.cos(a), y: R * Math.sin(a) };
  });
  return points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ");
})();

// Rails.
const railNodes: SvgNode[] = [
  rect("rail-h-shadow", 24, 1012, 1032, 14, { style: { fill: "#1B1E23", opacity: 0.04 } }),
  rect("rail-h", O.x - L - 10, O.y - 12, 2 * L + 20, 24, { rx: 3, style: { fill: "url(#g-rail)" } }),
  rect("rail-h-groove", O.x - L - 4, O.y - 2, 2 * L + 8, 4, { style: { fill: C.paperInk, opacity: 0.22 } }),
  rect("rail-h-cap-l", O.x - L - 14, O.y - 16, 8, 32, { rx: 2, style: { fill: C.ink2, opacity: 0.9 } }),
  rect("rail-h-cap-r", O.x + L + 6, O.y - 16, 8, 32, { rx: 2, style: { fill: C.ink2, opacity: 0.9 } }),
  rect("rail-v-shadow", O.x + 12, O.y - L - 4, 14, 2 * L + 8, { style: { fill: "#1B1E23", opacity: 0.04 } }),
  rect("rail-v", O.x - 12, O.y - L - 10, 24, 2 * L + 20, { rx: 3, style: { fill: "url(#g-rail)" } }),
  rect("rail-v-groove", O.x - 2, O.y - L - 4, 4, 2 * L + 8, { style: { fill: C.paperInk, opacity: 0.22 } }),
  rect("rail-v-cap-t", O.x - 16, O.y - L - 14, 32, 8, { rx: 2, style: { fill: C.ink2, opacity: 0.9 } }),
  rect("rail-v-cap-b", O.x - 16, O.y + L + 6, 32, 8, { rx: 2, style: { fill: C.ink2, opacity: 0.9 } }),
];
const hTicks: SvgNode[] = [];
for (let index = -5; index <= 5; index += 1) {
  const x = O.x + index * (L / 5);
  hTicks.push(line(`h-tick-${index}`, x, O.y - 26, x, O.y - 12, { stroke: C.ink2, strokeWidth: 1, opacity: 0.45 }));
}
const vTicks: SvgNode[] = [];
for (let index = -5; index <= 5; index += 1) {
  const y = O.y + index * (L / 5);
  vTicks.push(line(`v-tick-${index}`, O.x - 26, y, O.x - 12, y, { stroke: C.ink2, strokeWidth: 1, opacity: 0.45 }));
}

// Sliders.
const sliderA = group("slider-a", [
  rect("slider-a-shadow", -26, 16, 52, 9, { rx: 4, style: { fill: "#1B1E23", opacity: 0.06 } }),
  rect("slider-a-body", -30, -20, 60, 40, { rx: 4, style: { fill: "#3E444C" } }),
  rect("slider-a-edge", -30, -20, 60, 2, { style: { fill: "#6A727C", opacity: 0.9 } }),
  circle("slider-a-pivot", 0, 0, 7, { fill: C.paperInk, opacity: 0.95 }),
  circle("slider-a-pivot-ring", 0, 0, 11, { stroke: C.orange, strokeWidth: 1.4, opacity: 0.5 }),
], { x: posA(THETA0).x, y: O.y });
const sliderB = group("slider-b", [
  rect("slider-b-shadow", 16, -26, 9, 52, { rx: 4, style: { fill: "#1B1E23", opacity: 0.06 } }),
  rect("slider-b-body", -20, -30, 40, 60, { rx: 4, style: { fill: "#3E444C" } }),
  rect("slider-b-edge", -20, -30, 2, 60, { style: { fill: "#6A727C", opacity: 0.9 } }),
  circle("slider-b-pivot", 0, 0, 7, { fill: C.paperInk, opacity: 0.95 }),
  circle("slider-b-pivot-ring", 0, 0, 11, { stroke: C.orange, strokeWidth: 1.4, opacity: 0.5 }),
], { x: O.x, y: posB(THETA0).y });

// Rod + pen.
const rodNodes: SvgNode[] = [
  rect("rod-body", -L / 2, -6, L, 12, { rx: 6, style: { fill: "#3A4048" } }),
  rect("rod-top", -L / 2 + 6, -6, L - 12, 2, { style: { fill: "#78808A", opacity: 0.8 } }),
  rect("rod-scale", -L / 2 + 14, 5, L - 28, 1, { style: { fill: C.paperInk, opacity: 0.35 } }),
];
const scaleTicks: SvgNode[] = [];
for (let index = 0; index <= 8; index += 1) {
  const x = -L / 2 + (index * L) / 8;
  const major = index === 4 || index === 6;
  scaleTicks.push(line(`rod-tick-${index}`, x, 6, x, major ? 17 : 12, { stroke: major ? C.orangeBright : C.paperInk, strokeWidth: major ? 1.6 : 1, opacity: major ? 0.85 : 0.45 }));
}
const stylus = group("pen-stylus", [
  rect("pen-clamp", -13, -30, 26, 19, { rx: 3, style: { fill: C.orange, opacity: 0.95 } }),
  rect("pen-clamp-top", -13, -30, 26, 2, { style: { fill: "#FF8A4C", opacity: 0.9 } }),
  line("pen-clamp-slot", -8, -20, 8, -20, { stroke: "#7A2A12", strokeWidth: 1.4, opacity: 0.55 }),
  circle("pen-cap", 0, -33, 4.4, { fill: C.orangeBright }),
  line("pen-needle", 0, -12, 0, -1, { stroke: C.orangeBright, strokeWidth: 1.9 }),
  circle("pen-tip", 0, 0, 5, { fill: C.orangeBright }),
  circle("pen-tip-ring", 0, 0, 10, { stroke: C.orangeBright, strokeWidth: 1.2, opacity: 0.28 }),
]);
const penNode = group("pen", [stylus], { x: 0, y: 0 });
rodNodes.push(group("rod-scale-ticks", scaleTicks), penNode);
const rod = group("rod", rodNodes, { x: midOf(THETA0).x, y: midOf(THETA0).y, rotation: rodRot(THETA0) });
nodes.push(group("rails", railNodes));
nodes.push(group("rail-ticks", [...hTicks, ...vTicks], { style: { opacity: 0.9 } }));
// The pen writes across the slot boards, so the trail sits above the rails and
// below the sliders / rod / pen. The slot is a hole in the board, not a surface.
nodes.push(group("trail-circle-frame", [
  path("trail-circle-glow", circlePath, { stroke: C.orange, strokeWidth: 12, opacity: 0.055, style: { linecap: "round" } }),
  path("trail-circle", circlePath, { stroke: C.orange, strokeWidth: 4.2, opacity: 0.92, style: { linecap: "round" } }),
], { x: O.x, y: O.y }));
nodes.push(group("trail-ellipse-frame", [
  path("trail-ellipse-glow", circlePath, { stroke: C.orange, strokeWidth: 12, opacity: 0, style: { linecap: "round" } }),
  path("trail-ellipse", circlePath, { stroke: C.orange, strokeWidth: 4.2, opacity: 0, style: { linecap: "round" } }),
], { x: O.x, y: O.y }));
nodes.push(sliderA, sliderB, rod);

// Overlay: the two clamp positions on the frozen rod at the end pose
// (45° + 360°). The amplitude comparison lives in the type block, not in
// floating rules that would cross the curves.
const MID_PEN = posP(THETA0 + TAU, 0.5);
const END_PEN = posP(THETA0 + TAU, 0.75);
nodes.push(group("finale-overlay", [
  circle("ghost-pen", MID_PEN.x, MID_PEN.y, 9, { fill: "none", stroke: C.orange, strokeWidth: 2.4, opacity: 1 }),
  circle("ghost-pen-dot", MID_PEN.x, MID_PEN.y, 2.6, { fill: C.orange, opacity: 1 }),
  text("ghost-label", MID_PEN.x + 32, MID_PEN.y - 30, "½", 34, { mono: true, fill: C.ink2 }),
  line("ghost-leader", MID_PEN.x + 26, MID_PEN.y - 26, MID_PEN.x + 8, MID_PEN.y - 6, { stroke: C.ink2, strokeWidth: 1, opacity: 0.42 }),
  text("real-label", END_PEN.x + 22, END_PEN.y + 46, "¾", 34, { mono: true, fill: C.orange }),
  line("real-leader", END_PEN.x + 18, END_PEN.y + 34, END_PEN.x + 6, END_PEN.y + 10, { stroke: C.orange, strokeWidth: 1, opacity: 0.5 }),
], { style: { opacity: 0 } }));

// Typography.
nodes.push(group("block-title", [
  text("kicker", 90, 200, "TRAMMEL OF ARCHIMEDES · 130 BPM", 17, { mono: true, fill: C.muted, spacing: 2.4 }),
  rect("title-rule", 90, 218, 44, 3, { style: { fill: C.orange, opacity: 0.9 } }),
  text("q-line1", 86, 306, "两条直线，", 74, { weight: 700, fill: C.ink, spacing: -1 }),
  text("q-line2", 86, 392, "怎么画出一个圆？", 74, { weight: 700, fill: C.ink, spacing: -1 }),
], { style: { opacity: 0 } }));
nodes.push(group("block-final", [
  text("final-kicker", 90, 200, "SAME MOTION · TWO CURVES", 17, { mono: true, fill: C.muted, spacing: 2.4 }),
  rect("final-rule", 90, 218, 44, 3, { style: { fill: C.orange, opacity: 0.9 } }),
  text("final-line1", 86, 300, "同一套运动，", 72, { weight: 700, fill: C.ink, spacing: -1 }),
  text("final-line2", 86, 382, "不同的轨迹。", 72, { weight: 700, fill: C.ink, spacing: -1 }),
  text("final-a", 90, 452, "圆 · x L/2 · y L/2", 32, { fill: C.ink2 }),
  text("final-b", 90, 494, "椭圆 · x L/4 · y 3L/4", 32, { fill: C.ink2 }),
  rect("final-rule-2", 90, 392, 44, 3, { style: { fill: C.orange, opacity: 0.7 } }),
], { style: { opacity: 0 } }));

for (const guide of GUIDES) nodes.push(circle(guide.id, 0, 0, 0.6, { fill: "none", stroke: "none", opacity: 0 }));

// ------------------------------------------------------------------- tracks
const motionFrames: number[] = [];
for (let frame = 0; frame < FRAMES; frame += 1) {
  if (frame <= CIRCLE_END || (frame >= PAUSE_END && frame <= ELLIPSE_END)) motionFrames.push(frame);
}
addTrack("slider-a-x", "slider-a", "x", motionFrames.map((frame) => kfL(frame, Number(posA(THETA[frame]!).x.toFixed(2)))));
addTrack("slider-b-y", "slider-b", "y", motionFrames.map((frame) => kfL(frame, Number(posB(THETA[frame]!).y.toFixed(2)))));
addTrack("rod-x", "rod", "x", motionFrames.map((frame) => kfL(frame, Number(midOf(THETA[frame]!).x.toFixed(3)))));
addTrack("rod-y", "rod", "y", motionFrames.map((frame) => kfL(frame, Number(midOf(THETA[frame]!).y.toFixed(3)))));
addTrack("rod-rotation", "rod", "rotation", motionFrames.map((frame) => kfL(frame, Number(rodRot(THETA[frame]!).toFixed(4)))));
// Minimal, editable clamp keys: two detents (t=0.5, t=0.75) and the slide
// between them. The ellipse scale below carries the same two detents.
const penKeys: SvgKeyframe[] = [
  kfL(0, 0),
  kfL(SLIDE_START, 0),
  kfS(LOCK, (0.75 - 0.5) * L),
  kfL(PAUSE_END, (0.75 - 0.5) * L),
  kfL(FRAMES - 1, (0.75 - 0.5) * L),
];
addTrack("pen-x", "pen", "x", penKeys);
addTrack("pen-stylus-rotation", "pen-stylus", "rotation", motionFrames.map((frame) => kfL(frame, Number((-rodRot(THETA[frame]!)).toFixed(4)))));
// Lift the needle off the paper between the two passes: the clamp travels but
// writes nothing until it seats again on the t=0.75 detent.
addTrack("pen-lift", "pen-stylus", "y", [kfL(0, 0), kfL(228, 0), kfS(236, -6), kfL(252, -6), kfS(256, 0), kfL(FRAMES - 1, 0)]);


// Trails.
const circleTrim: SvgKeyframe[] = [kfL(0, 0)];
for (let frame = 1; frame <= CIRCLE_END; frame += 1) circleTrim.push(kfL(frame, Number(((THETA[frame]! - THETA0) / TAU).toFixed(6))));
circleTrim.push(kfL(FRAMES - 1, 1));
addTrack("trail-circle-trim", "trail-circle", "trimEnd", circleTrim);
addTrack("trail-circle-glow-trim", "trail-circle-glow", "trimEnd", circleTrim.map((key) => kfL(key.frame, key.value)));
const ellipseTrim: SvgKeyframe[] = [kfL(0, 0), kfL(PAUSE_END, 0)];
for (let frame = PAUSE_END + 1; frame <= ELLIPSE_END; frame += 1) ellipseTrim.push(kfL(frame, Number(((THETA[frame]! - THETA0 - TAU) / TAU).toFixed(6))));
ellipseTrim.push(kfL(FRAMES - 1, 1));
addTrack("trail-ellipse-trim", "trail-ellipse", "trimEnd", ellipseTrim);
addTrack("trail-ellipse-glow-trim", "trail-ellipse-glow", "trimEnd", ellipseTrim.map((key) => kfL(key.frame, key.value)));

// Ellipse = circle scaled by (2(1−t), 2t); the scales move with the pen lock.
addTrack("ellipse-scale-x", "trail-ellipse", "scaleX", [kfL(0, 1), kfL(SLIDE_START, 1), kfS(LOCK, 0.5), kfL(FRAMES - 1, 0.5)]);
addTrack("ellipse-scale-y", "trail-ellipse", "scaleY", [kfL(0, 1), kfL(SLIDE_START, 1), kfS(LOCK, 1.5), kfL(FRAMES - 1, 1.5)]);
addTrack("ellipse-glow-scale-x", "trail-ellipse-glow", "scaleX", [kfL(0, 1), kfL(SLIDE_START, 1), kfS(LOCK, 0.5), kfL(FRAMES - 1, 0.5)]);
addTrack("ellipse-glow-scale-y", "trail-ellipse-glow", "scaleY", [kfL(0, 1), kfL(SLIDE_START, 1), kfS(LOCK, 1.5), kfL(FRAMES - 1, 1.5)]);
addTrack("trail-ellipse-opacity", "trail-ellipse", "opacity", [kfL(0, 0), kfL(PAUSE_END, 0), kfL(PAUSE_END + 2, 0.92), kfL(FRAMES - 1, 0.92)]);
addTrack("trail-ellipse-glow-opacity", "trail-ellipse-glow", "opacity", [kfL(0, 0), kfL(PAUSE_END, 0), kfS(PAUSE_END + 8, 0.06), kfS(417, 0.12), kfT(438, 0.06), kfL(FRAMES - 1, 0.06)]);
addTrack("trail-circle-glow-opacity", "trail-circle-glow", "opacity", [kfL(0, 0.055), kfL(200, 0.055), kfS(209, 0.12), kfT(228, 0.055), kfL(FRAMES - 1, 0.055)]);
addTrack("trail-circle-opacity", "trail-circle", "opacity", [kfL(0, 0.92), kfL(PAUSE_END, 0.92), kfT(290, 0.34), kfL(ELLIPSE_END, 0.34), kfT(430, 0.78), kfL(FRAMES - 1, 0.78)]);
addTrack("trail-circle-width", "trail-circle", "strokeWidth", [kfL(0, 4.2), kfL(PAUSE_END, 4.2), kfS(290, 2.4), kfL(FRAMES - 1, 2.4)]);

// Mechanism dims for the climax.
addTrack("mechanism-dim", "rails", "opacity", [kfL(0, 1), kfL(ELLIPSE_END, 1), kfT(432, 0.24), kfL(FRAMES - 1, 0.24)]);
addTrack("grid-dim", "grid", "opacity", [kfL(0, 0.5), kfL(ELLIPSE_END, 0.5), kfT(432, 0.2), kfL(FRAMES - 1, 0.2)]);
addTrack("ticks-dim", "rail-ticks", "opacity", [kfL(0, 0.9), kfL(ELLIPSE_END, 0.9), kfT(432, 0.2), kfL(FRAMES - 1, 0.2)]);
addTrack("slider-a-dim", "slider-a", "opacity", [kfL(0, 1), kfL(ELLIPSE_END, 1), kfT(432, 0.3), kfL(FRAMES - 1, 0.3)]);
addTrack("slider-b-dim", "slider-b", "opacity", [kfL(0, 1), kfL(ELLIPSE_END, 1), kfT(432, 0.3), kfL(FRAMES - 1, 0.3)]);
addTrack("rod-dim", "rod", "opacity", [kfL(0, 1), kfL(ELLIPSE_END, 1), kfT(432, 0.32), kfL(FRAMES - 1, 0.32)]);

// Typography timing.
addTrack("block-title-opacity", "block-title", "opacity", [kfL(0, 0), kfL(64, 0), kfT(72, 1), kfL(90, 1), kfT(98, 0), kfL(FRAMES - 1, 0)]);
addTrack("q-line1-y", "q-line1", "y", [kfL(0, 16), kfT(64, 16), kfS(72, 0), kfL(FRAMES - 1, 0)]);
addTrack("q-line2-y", "q-line2", "y", [kfL(0, 16), kfT(68, 16), kfS(76, 0), kfL(FRAMES - 1, 0)]);
addTrack("block-final-opacity", "block-final", "opacity", [kfL(0, 0), kfL(446, 0), kfT(458, 1), kfL(FRAMES - 1, 1)]);
addTrack("final-line1-y", "final-line1", "y", [kfL(0, 14), kfL(446, 14), kfS(460, 0), kfL(FRAMES - 1, 0)]);
addTrack("final-line2-y", "final-line2", "y", [kfL(0, 14), kfL(452, 14), kfS(466, 0), kfL(FRAMES - 1, 0)]);
addTrack("final-a-opacity", "final-a", "opacity", [kfL(0, 0), kfL(486, 0), kfT(498, 1), kfL(FRAMES - 1, 1)]);
addTrack("final-b-opacity", "final-b", "opacity", [kfL(0, 0), kfL(506, 0), kfT(518, 1), kfL(FRAMES - 1, 1)]);
addTrack("final-a-y", "final-a", "y", [kfL(0, 0), kfL(486, 0), kfS(498, -8), kfL(FRAMES - 1, -8)]);
addTrack("final-b-y", "final-b", "y", [kfL(0, 0), kfL(506, 0), kfS(518, -8), kfL(FRAMES - 1, -8)]);
addTrack("final-rule-scale", "final-rule-2", "scaleX", [kfL(0, 0), kfL(524, 0), kfS(544, 1), kfL(FRAMES - 1, 1)]);
addTrack("finale-overlay-opacity", "finale-overlay", "opacity", [kfL(0, 0), kfL(436, 0), kfT(448, 1), kfL(FRAMES - 1, 1)]);

// Camera guides.
for (const guide of GUIDES) {
  addTrack(`${guide.id}-x`, guide.id, "x", guide.x);
  addTrack(`${guide.id}-y`, guide.id, "y", guide.y);
}

// ------------------------------------------------------------------- audio
const audioActions = [
  { id: "sfx-lock", atFrame: LOCK, durationFrames: 14, easing: "linear", kind: "audio", payload: { assetId: "trammel-lock", volume: 0.5 } },
  { id: "sfx-slide", atFrame: SLIDE_START, durationFrames: LOCK - SLIDE_START + 2, easing: "linear", kind: "audio", payload: { assetId: "trammel-slide", volume: 0.3, fadeInFrames: 0, fadeOutFrames: 6 } },
  { id: "sfx-circle-close", atFrame: CIRCLE_END, durationFrames: 22, easing: "linear", kind: "audio", payload: { assetId: "trammel-close-a", volume: 0.46 } },
  { id: "sfx-ellipse-close", atFrame: ELLIPSE_END, durationFrames: 24, easing: "linear", kind: "audio", payload: { assetId: "trammel-close-b", volume: 0.52 } },
  { id: "sfx-final", atFrame: 458, durationFrames: 30, easing: "linear", kind: "audio", payload: { assetId: "trammel-final", volume: 0.34 } },
];

// Two instructional lines travel with the edit, not with the camera: they are
// screen-space captions so they stay readable while the lens pushes in.
const captionActions = [
  { id: "cap-slide", atFrame: 228, durationFrames: 46, easing: "linear", kind: "caption", payload: { text: "停笔，只移动笔尖到 3/4 处" } },
  { id: "cap-same", atFrame: 318, durationFrames: 64, easing: "linear", kind: "caption", payload: { text: "轨道没变，杆长没变，结果变了" } },
];

const cameraActions = CAMERA_SHOTS.map((shot) => ({
  id: shot.id,
  atFrame: shot.start,
  durationFrames: shot.end - shot.start,
  easing: "linear",
  kind: "camera" as const,
  payload: {
    targetId: "trammel-stage",
    follow: {
      targetId: "trammel-stage",
      nodeId: shot.guide,
      mode: "exact" as const,
      anchorX: 0.5,
      anchorY: 0.5,
      offsetX: 0,
      offsetY: 0,
      zoom: shot.zoom,
      smoothingFrames: 0,
      zoomStages: shot.stages.map((stage) => ({ atFrame: stage.atFrame, zoom: stage.zoom, easing: "linear" as const })),
    },
  },
}));

// ---------------------------------------------------------------------- defs
const defs = {
  gradients: [
    { id: "g-rail", type: "linear" as const, x1: 0, y1: 0, x2: 0, y2: 1, stops: [{ offset: 0, color: "#454B54" }, { offset: 0.48, color: "#2C3138" }, { offset: 1, color: "#22262B" }] },
  ],
  masks: [],
};

const svg = SvgElementSchema.parse({
  id: "trammel-stage",
  type: "svg",
  layer: 2,
  rect: { x: 0, y: 0, w: W, h: H },
  bleed: true,
  viewBox: { x: 0, y: 0, w: W, h: H },
  preserveAspectRatio: "xMidYMid meet",
  nodes,
  tracks: tracks.sort((a, b) => a.id.localeCompare(b.id)),
  links: [],
  defs,
});

const backdropElements = [
  { id: "tpl-flow", type: "flow", layer: 0, rect: { x: 0, y: 0, w: 200, h: 100 }, bleed: true, tone: "neutral", edges: [{ fromId: "tpl-a", toId: "tpl-b" }] },
  { id: "tpl-a", type: "node", layer: 0, rect: { x: 0, y: 0, w: 200, h: 100 }, bleed: true, title: "A", tone: "neutral", variant: "plain" },
  { id: "tpl-b", type: "node", layer: 0, rect: { x: 0, y: 0, w: 200, h: 100 }, bleed: true, title: "B", tone: "neutral", variant: "plain" },
];

const ASSETS = [
  { id: "bgm-trammel", localPath: "assets/audio/trammel-130.mp3", type: "audio" as const, license: "CC0-1.0", attribution: "Trammel · original 130 BPM mechanical chamber cue (40 beats)", synthetic: true },
  { id: "trammel-slide", localPath: "assets/audio/trammel-slide.mp3", type: "audio" as const, license: "CC0-1.0", attribution: "Trammel · original rail slide", synthetic: true },
  { id: "trammel-lock", localPath: "assets/audio/trammel-lock.mp3", type: "audio" as const, license: "CC0-1.0", attribution: "Trammel · original pen clamp lock", synthetic: true },
  { id: "trammel-close-a", localPath: "assets/audio/trammel-close-a.mp3", type: "audio" as const, license: "CC0-1.0", attribution: "Trammel · original circle closure", synthetic: true },
  { id: "trammel-close-b", localPath: "assets/audio/trammel-close-b.mp3", type: "audio" as const, license: "CC0-1.0", attribution: "Trammel · original ellipse closure", synthetic: true },
  { id: "trammel-final", localPath: "assets/audio/trammel-final.mp3", type: "audio" as const, license: "CC0-1.0", attribution: "Trammel · original final lock", synthetic: true },
];

const SOURCES = [
  {
    id: "trammel",
    title: "Trammel of Archimedes — Wikipedia",
    url: "https://en.wikipedia.org/wiki/Trammel_of_Archimedes",
    checkedAt: "2027-01-01",
    claimNote: "A trammel with perpendicular slots and a fixed-length rod draws an ellipse; with equal semi-axes (the pen at the midpoint) it draws a circle.",
  },
  {
    id: "ellipse-compass",
    title: "Ellipse — Wikipedia",
    url: "https://en.wikipedia.org/wiki/Ellipse",
    checkedAt: "2027-01-01",
    claimNote: "For a rod of length L whose ends slide on perpendicular axes, a point at fraction t from A traces the ellipse with semi-axes (1−t)L and tL.",
  },
];

const spec = VideoSpecSchema.parse({
  schemaVersion: "0.3",
  id: "trammel-18s-2026",
  language: "zh-CN",
  topic: "两条直线，如何画出一个圆？",
  audience: "喜欢机械、几何与工业设计的观众",
  keyQuestion: "两根互相垂直的导轨和一根固定长度的连杆，怎样画出圆和椭圆？",
  takeaway: "连杆两端被两条垂直导轨约束，笔尖在杆上的位置决定振幅；中点画出圆，偏心画出椭圆——同一套运动，不同的轨迹。",
  template: "mechanism",
  output: { width: W, height: H, fps: FPS, format: "mp4" },
  themeId: "clean-light",
  targetDurationSec: FRAMES / FPS,
  bpm: BPM,
  beatOffsetSec: 0,
  sources: SOURCES,
  assets: ASSETS,
  narration: [],
  music: { assetId: "bgm-trammel", volume: 0.72, duckTo: 0.72 },
  captions: { enabled: true, position: "bottom", maxLines: 1, style: "plain" },
  bindings: [
    { id: "penX", label: "笔尖位置 penX", target: { kind: "svgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "pen-x", frame: 256 }, enabled: true },
    { id: "penX276", label: "penX @f276", target: { kind: "svgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "pen-x", frame: 276 }, expression: "penX", enabled: true },
    { id: "penX553", label: "penX @f553", target: { kind: "svgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "pen-x", frame: 553 }, expression: "penX", enabled: true },
    { id: "scaleX256", label: "椭圆 scaleX @f256", target: { kind: "svgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "ellipse-scale-x", frame: 256 }, expression: "1 - penX / 250", enabled: true },
    { id: "scaleX553", label: "椭圆 scaleX @f553", target: { kind: "svgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "ellipse-scale-x", frame: 553 }, expression: "1 - penX / 250", enabled: true },
    { id: "scaleY256", label: "椭圆 scaleY @f256", target: { kind: "svgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "ellipse-scale-y", frame: 256 }, expression: "1 + penX / 250", enabled: true },
    { id: "scaleY553", label: "椭圆 scaleY @f553", target: { kind: "svgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "ellipse-scale-y", frame: 553 }, expression: "1 + penX / 250", enabled: true },
  ],
  scenes: [
    {
      id: "trammel",
      kind: "mechanism",
      purpose: "用真实导轨约束、固定连杆和可移动笔尖，先画圆再画椭圆；暂停改变笔尖位置，最后以同构对比收口。",
      durationFrames: FRAMES,
      transitionIn: { type: "cut", durationFrames: 0 },
      focusIds: ["trammel-stage"],
      contextIds: [],
      elements: [...backdropElements, svg],
      actions: [...cameraActions, ...audioActions, ...captionActions] as Record<string, unknown>[],
      narrationIds: [],
      sourceIds: ["trammel", "ellipse-compass"],
      props: { legend: false },
    },
  ],
} as Record<string, unknown>);

writeFileSync("examples/trammel-18s-2026.json", `${JSON.stringify(spec, null, 2)}\n`, "utf8");

// --------------------------------------------------------------- preview cut
// A silent 6 s slice: macro → reveal → sliders/rod → circle trail.
const previewDuration = 180;
const previewSvg = JSON.parse(JSON.stringify(svg)) as Record<string, unknown>;
const previewTracks = (previewSvg.tracks as SvgTrack[])
  .map((track) => ({ ...track, keyframes: track.keyframes.filter((key) => key.frame < previewDuration) }))
  .filter((track) => track.keyframes.length > 0);
previewSvg.tracks = previewTracks;
const previewActions = (spec.scenes[0]!.actions as Array<Record<string, unknown>>)
  .filter((action) => Number(action.atFrame) < previewDuration && action.kind !== "audio" && action.kind !== "caption")
  .map((action) => {
    const at = Number(action.atFrame);
    const duration = Math.min(Number(action.durationFrames ?? 0), previewDuration - at);
    const payload = action.kind === "camera" ? JSON.parse(JSON.stringify(action.payload)) : action.payload;
    if (action.kind === "camera" && payload?.follow?.zoomStages) {
      payload.follow.zoomStages = payload.follow.zoomStages.filter((stage: { atFrame: number }) => stage.atFrame <= duration);
    }
    return { ...action, durationFrames: duration, payload };
  });
const preview = VideoSpecSchema.parse({
  ...spec,
  id: "trammel-preview-2026",
  topic: "两条直线，如何画出一个圆？ · 6 s motion preview",
  targetDurationSec: previewDuration / FPS,
  assets: [],
  music: undefined,
  bindings: [],
  captions: { enabled: false, position: "bottom", maxLines: 1, style: "plain" },
  scenes: [
    {
      ...spec.scenes[0]!,
      id: "trammel-preview",
      durationFrames: previewDuration,
      elements: [...backdropElements, previewSvg],
      actions: previewActions,
    },
  ],
} as Record<string, unknown>);
writeFileSync("examples/trammel-preview.json", `${JSON.stringify(preview, null, 2)}\n`, "utf8");

const quarters = [0.25, 0.5, 0.75, 1].map((fraction) => {
  const frame = THETA.findIndex((value) => value >= THETA0 + TAU * fraction - 1e-9);
  return `${fraction * 360}°@f${frame}`;
});
console.log(`[trammel] ${FRAMES}f / ${(FRAMES / FPS).toFixed(3)}s · ${BPM} BPM · ${nodes.length} nodes / ${tracks.length} tracks`);
console.log(`[trammel] circle ${quarters.join(" · ")} · close f${CIRCLE_END} · lock f${LOCK} · ellipse close f${ELLIPSE_END}`);
console.log(`[trammel] preview ${previewDuration}f / ${(previewDuration / FPS).toFixed(2)}s · ${previewActions.length} actions`);
