/**
 * Shared design primitives for the 2026 style refresh.
 *
 * These helpers only build plain 0.3 schema nodes/tracks. They do not know
 * anything about the renderer, so the same design can be emitted as a Studio
 * VideoSpec and as an independent native SVG/JS reference.
 */
import { SvgNodeSchema, type SvgKeyframe, type SvgNode, type SvgTrack } from "../src/schema/svg";

export const FONT_SANS = '"TechShort Sans", "Segoe UI", sans-serif';
export const FONT_MONO = '"Cascadia Mono", "Consolas", monospace';

export const C = {
  paper: "#F5F1E8",
  paperDeep: "#EDE7DA",
  white: "#FFFDF8",
  ink: "#23262A",
  ink2: "#5E615D",
  muted: "#8E918C",
  hair: "#D8D1C2",
  hairStrong: "#B9B1A0",
  orange: "#E4572E",
  orangeSoft: "#F2A07C",
  blue: "#2D5BFF",
  green: "#0E8A6B",
  red: "#C63F2E",
} as const;

export const EASE = {
  /** Long subject travel: starts quickly, settles slowly. */
  travel: [0.22, 0.61, 0.36, 1] as [number, number, number, number],
  /** Interface state change: crisp, then soft. */
  settle: [0.16, 1, 0.3, 1] as [number, number, number, number],
  /** Small mechanical press with a tiny overshoot. */
  press: [0.34, 1.56, 0.64, 1] as [number, number, number, number],
  linear: [0, 0, 1, 1] as [number, number, number, number],
};

type StyleOptions = {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  visible?: boolean;
  clipPathId?: string;
  maskId?: string;
  linecap?: "butt" | "round" | "square";
  linejoin?: "miter" | "round" | "bevel";
  strokeDasharray?: string;
  fillRule?: "nonzero" | "evenodd";
};

type NodeOptions = {
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
  rotation?: number;
  anchorX?: number;
  anchorY?: number;
  style?: StyleOptions;
  children?: SvgNode[];
};

export function node(raw: Record<string, unknown>): SvgNode {
  return SvgNodeSchema.parse(raw);
}

function style(raw: StyleOptions = {}): Record<string, unknown> {
  return {
    fill: raw.fill ?? "none",
    stroke: raw.stroke ?? "none",
    strokeWidth: raw.strokeWidth ?? 1,
    opacity: raw.opacity ?? 1,
    visible: raw.visible ?? true,
    ...(raw.clipPathId ? { clipPathId: raw.clipPathId } : {}),
    ...(raw.maskId ? { maskId: raw.maskId } : {}),
    ...(raw.linecap ? { strokeLinecap: raw.linecap } : {}),
    ...(raw.linejoin ? { strokeLinejoin: raw.linejoin } : {}),
    ...(raw.strokeDasharray ? { strokeDasharray: raw.strokeDasharray } : {}),
    ...(raw.fillRule ? { fillRule: raw.fillRule } : {}),
  };
}

function transform(raw: NodeOptions = {}): Record<string, unknown> {
  return {
    x: raw.x ?? 0,
    y: raw.y ?? 0,
    scaleX: raw.scaleX ?? 1,
    scaleY: raw.scaleY ?? 1,
    rotation: raw.rotation ?? 0,
    anchorX: raw.anchorX ?? 0,
    anchorY: raw.anchorY ?? 0,
  };
}

export function group(id: string, children: SvgNode[], opts: NodeOptions = {}): SvgNode {
  return node({ id, type: "g", transform: transform(opts), style: style(opts.style), children });
}

export function rect(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  opts: NodeOptions & { rx?: number; ry?: number } = {},
): SvgNode {
  return node({
    id,
    type: "rect",
    transform: transform(opts),
    style: style(opts.style),
    geometry: { x, y, width, height, ...(opts.rx !== undefined ? { rx: opts.rx } : {}), ...(opts.ry !== undefined ? { ry: opts.ry } : {}) },
  });
}

export function circle(
  id: string,
  cx: number,
  cy: number,
  r: number,
  opts: NodeOptions & { fill?: string; stroke?: string; strokeWidth?: number; opacity?: number } = {},
): SvgNode {
  const base = opts.style ?? {};
  return node({
    id,
    type: "circle",
    transform: transform(opts),
    style: style({
      ...base,
      fill: opts.fill ?? base.fill,
      stroke: opts.stroke ?? base.stroke,
      strokeWidth: opts.strokeWidth ?? base.strokeWidth,
      opacity: opts.opacity ?? base.opacity,
    }),
    geometry: { cx, cy, r },
  });
}

export function line(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  opts: NodeOptions & { stroke?: string; strokeWidth?: number; opacity?: number } = {},
): SvgNode {
  return node({
    id,
    type: "line",
    transform: transform(opts),
    style: style({ stroke: opts.stroke ?? C.hair, strokeWidth: opts.strokeWidth ?? 1, opacity: opts.opacity ?? 1 }),
    geometry: { x1, y1, x2, y2 },
  });
}

export function path(
  id: string,
  d: string,
  opts: NodeOptions & { stroke?: string; strokeWidth?: number; fill?: string; opacity?: number } = {},
): SvgNode {
  return node({
    id,
    type: "path",
    transform: transform(opts),
    style: style({
      fill: opts.fill ?? "none",
      stroke: opts.stroke ?? "none",
      strokeWidth: opts.strokeWidth ?? 1,
      opacity: opts.opacity ?? 1,
      linecap: opts.style?.linecap,
      linejoin: opts.style?.linejoin,
      strokeDasharray: opts.style?.strokeDasharray,
      fillRule: opts.style?.fillRule,
      ...(opts.style?.maskId ? { maskId: opts.style.maskId } : {}),
      ...(opts.style?.clipPathId ? { clipPathId: opts.style.clipPathId } : {}),
    }),
    geometry: { d },
  });
}

export function text(
  id: string,
  x: number,
  y: number,
  value: string,
  size: number,
  opts: NodeOptions & {
    fill?: string;
    weight?: number;
    mono?: boolean;
    anchor?: "start" | "middle" | "end";
    spacing?: number;
    fontFamily?: string;
    opacity?: number;
  } = {},
): SvgNode {
  return node({
    id,
    type: "text",
    transform: transform(opts),
    style: style({ fill: opts.fill ?? C.ink, opacity: opts.opacity ?? 1 }),
    geometry: {
      x,
      y,
      text: value,
      fontSize: size,
      fontWeight: opts.weight ?? 500,
      textAnchor: opts.anchor ?? "start",
      fontFamily: opts.fontFamily ?? (opts.mono ? FONT_MONO : FONT_SANS),
      ...(opts.spacing !== undefined ? { letterSpacing: opts.spacing } : {}),
    },
  });
}

export function keyframe(frame: number, value: number | string, ease: [number, number, number, number] = EASE.travel): SvgKeyframe {
  return { frame, value, easing: "easeInOut", easingBezier: ease };
}

export function track(id: string, targetId: string, property: SvgTrack["property"], keyframes: SvgKeyframe[], stopIndex?: number): SvgTrack {
  return { id, targetId, property, keyframes, ...(stopIndex !== undefined ? { stopIndex } : {}) };
}

/** A 1px technical rule. */
export function rule(id: string, x1: number, y1: number, x2: number, y2: number, color: string = C.hairStrong, weight = 1): SvgNode {
  return path(id, `M ${x1} ${y1} L ${x2} ${y2}`, { stroke: color, strokeWidth: weight });
}

/** A rectangular keycap with a small label, for a top-down keyboard plan. */
export function keycap(id: string, x: number, y: number, w: number, h: number, label: string, opts: { fill?: string; stroke?: string; text?: string; size?: number } = {}): SvgNode[] {
  return [
    rect(`${id}-cap`, x, y, w, h, { rx: 4, style: { fill: opts.fill ?? C.paperDeep, stroke: opts.stroke ?? C.hairStrong, strokeWidth: 1 } }),
    text(`${id}-label`, x + w / 2, y + h / 2 + 5, label, opts.size ?? 13, { mono: true, anchor: "middle", fill: opts.text ?? C.ink2, weight: 500 }),
  ];
}

export function defs(): Record<string, unknown> {
  return { gradients: [], masks: [] };
}
