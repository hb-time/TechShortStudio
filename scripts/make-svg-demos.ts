/**
 * Generates the three real SVG Motion demo projects plus a 60s/100-node stress
 * fixture. Run: npx tsx scripts/make-svg-demos.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { VideoSpecSchema, type VideoSpec } from "../src/schema/spec";
import { SvgElementSchema } from "../src/schema/elements";
import type { SvgNode, SvgTrack } from "../src/schema/svg";
import { importSvg } from "../src/svg/import";

const outDir = resolve("examples");

const node = (raw: Record<string, unknown>): SvgNode => SvgElementSchema.parse({ id: "tmp", type: "svg", rect: { x: 0, y: 0, w: 1, h: 1 }, nodes: [raw] }).nodes[0] as SvgNode;

function baseSpec(id: string, topic: string, takeaway: string, durationFrames: number): Record<string, unknown> {
  return {
    schemaVersion: "0.3",
    id,
    language: "zh-CN",
    topic,
    audience: "开发者与设计工程师",
    keyQuestion: "如何用节点级 SVG 动画把概念讲清楚？",
    takeaway,
    template: "mechanism",
    output: { width: 1080, height: 1920, fps: 30, format: "mp4" },
    themeId: "clean-dark",
    targetDurationSec: durationFrames / 30,
    bpm: 120,
    beatOffsetSec: 0,
    sources: [],
    assets: [],
    narration: [],
    music: undefined,
    captions: { enabled: false, position: "bottom", maxLines: 2, style: "boxed" },
    scenes: [],
  };
}

function labels(x: number, y: number, titles: [string, string]): Record<string, unknown>[] {
  return titles.map((title, index) => ({
    id: index === 0 ? "label-left" : "label-right",
    type: "node",
    layer: 4,
    rect: { x: x + (index === 0 ? 0 : 420), y, w: 396, h: 110 },
    bleed: false,
    title,
    subtitle: index === 0 ? "nodes" : "tracks",
    tone: index === 0 ? "neutral" : "accent",
    variant: "pill",
  }));
}

function mechanismLinks(layer = 1): Record<string, unknown> {
  return {
    id: "label-link",
    type: "flow",
    layer,
    rect: { x: 0, y: 0, w: 1080, h: 1920 },
    bleed: true,
    tone: "muted",
    edges: [{ fromId: "label-left", toId: "label-right" }],
  };
}

function track(id: string, targetId: string, property: string, keyframes: Record<string, unknown>[]): SvgTrack {
  return { id, targetId, property, keyframes } as SvgTrack;
}

function demoA(): Record<string, unknown> {
  const imported = importSvg(`<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">
    <path id="mark" d="M 60 8 L 104 32 L 104 88 L 60 112 L 16 88 L 16 32 Z" fill="none" stroke="#8ee6c6" stroke-width="7" stroke-linejoin="round"/>
  </svg>`);
  const mark = imported.nodes[0]!;
  const markB = "M 24 28 L 96 28 L 96 92 L 60 112 L 24 92 Z";
  const text = node({
    id: "wordmark",
    type: "text",
    transform: { y: 0 },
    geometry: { x: 540, y: 1240, text: "TECHSHORT", fontSize: 58, fontWeight: 700, textAnchor: "middle", fontFamily: "Noto Sans SC" },
    style: { fill: "#f3f5f7", stroke: "none", strokeWidth: 1, opacity: 0.95 },
  });
  const subtitle = node({
    id: "subtitle",
    type: "text",
    geometry: { x: 540, y: 1310, text: "VECTOR MOTION", fontSize: 26, fontWeight: 400, textAnchor: "middle", letterSpacing: 8 },
    style: { fill: "#8ee6c6", stroke: "none", strokeWidth: 1, opacity: 0.8 },
  });
  const svg = SvgElementSchema.parse({
    id: "icon-stage",
    type: "svg",
    layer: 2,
    rect: { x: 0, y: 0, w: 1080, h: 1920 },
    bleed: true,
    assetId: "demo-icon",
    viewBox: { x: 0, y: 0, w: 1080, h: 1920 },
    nodes: [
      node({ id: "bg", type: "rect", geometry: { x: 0, y: 0, width: 1080, height: 1920 }, style: { fill: "url(#bg-grad)", stroke: "none", strokeWidth: 1, opacity: 1 } }),
      node({ id: "glow", type: "circle", geometry: { cx: 540, cy: 820, r: 330 }, style: { fill: "url(#glow-grad)", stroke: "none", strokeWidth: 1, opacity: 0.35 } }),
      node({ id: "icon", type: "g", transform: { x: 300, y: 520, scaleX: 4, scaleY: 4, rotation: -18, anchorX: 60, anchorY: 60 }, children: [{ ...mark, morph: { d: markB, mode: "resample" }, style: { ...mark.style, fill: "none", strokeWidth: 7 } }] }),
      text,
      subtitle,
    ],
    defs: {
      gradients: [
        { id: "bg-grad", type: "linear", x1: 0, y1: 0, x2: 0.8, y2: 1, stops: [{ offset: 0, color: "#0b1418" }, { offset: 1, color: "#14343a" }] },
        { id: "glow-grad", type: "radial", cx: 0.5, cy: 0.4, r: 0.5, stops: [{ offset: 0, color: "#8ee6c6" }, { offset: 1, color: "#0b1418" }] },
      ],
      masks: [],
    },
    tracks: [
      track("icon-in", "icon", "scaleX", [{ frame: 0, value: 0.6, spring: { stiffness: 150, damping: 18, mass: 1 } }, { frame: 40, value: 4 }, { frame: 172, value: 4, spring: { stiffness: 190, damping: 20, mass: 1 } }, { frame: 205, value: 4.8 }]),
      track("icon-in-y", "icon", "scaleY", [{ frame: 0, value: 0.6, spring: { stiffness: 150, damping: 18, mass: 1 } }, { frame: 40, value: 4 }, { frame: 172, value: 4, spring: { stiffness: 190, damping: 20, mass: 1 } }, { frame: 205, value: 4.8 }]),
      track("icon-rotate", "icon", "rotation", [{ frame: 0, value: -30, easing: "easeOut" }, { frame: 50, value: 0 }]),
      track("draw", "mark", "trimEnd", [{ frame: 5, value: 0, easing: "linear" }, { frame: 58, value: 1, easing: "linear" }]),
      track("head-trim", "mark", "trimStart", [{ frame: 58, value: 0, easing: "easeInOut" }, { frame: 86, value: 0.38 }]),
      track("morph", "mark", "morphProgress", [{ frame: 74, value: 0, easing: "easeInOut" }, { frame: 138, value: 1 }]),
      track("morph-stroke", "mark", "strokeWidth", [{ frame: 138, value: 7 }, { frame: 166, value: 0 }]),
      track("morph-fill", "mark", "fill", [{ frame: 138, value: "none" }, { frame: 172, value: "#8ee6c6" }]),
      track("word-in", "wordmark", "opacity", [{ frame: 180, value: 0 }, { frame: 214, value: 1 }]),
      track("word-rise", "wordmark", "y", [{ frame: 180, value: 20 }, { frame: 222, value: 0 }]),
      track("sub-in", "subtitle", "opacity", [{ frame: 196, value: 0 }, { frame: 232, value: 0.8 }]),
      track("sub-space", "subtitle", "letterSpacing", [{ frame: 196, value: 18 }, { frame: 240, value: 8 }]),
      track("bg-angle", "bg-grad", "gradientAngle", [{ frame: 0, value: 20 }, { frame: 299, value: 340 }]),
    ],
  });
  const scene = {
    id: "logo-build",
    kind: "mechanism",
    purpose: "描边 → 形变 → 品牌收束",
    durationFrames: 300,
    transitionIn: { type: "cut", durationFrames: 0 },
    focusIds: ["icon-stage"],
    contextIds: ["label-left", "label-right", "label-link"],
    elements: [...labels(132, 1460, ["PATH", "KEYS"]), mechanismLinks(0), svg],
    actions: [
      { id: "stage-in", kind: "enter", atFrame: 0, durationFrames: 22, easing: "easeOut", easingBezier: [0.16, 1, 0.3, 1], targetId: "icon-stage" },
      { id: "camera-close", kind: "camera", atFrame: 80, durationFrames: 100, easing: "easeInOut", payload: { targetId: "icon-stage", nodeId: "mark", zoom: 2.2 } },
      { id: "camera-back", kind: "camera", atFrame: 200, durationFrames: 60, easing: "easeInOut", payload: { targetId: "icon-stage", nodeId: "icon", zoom: 1.2 } },
    ],
    narrationIds: [],
    sourceIds: [],
    props: { legend: false },
  };
  const spec = baseSpec("svg-demo-a-icon", "图标描边到 Logo 收束", "一条路径可以先被绘制、再变成另一个可编辑路径，最后收束为品牌符号。", 300);
  spec.assets = [{ id: "demo-icon", localPath: "assets/svg/demo-icon.svg", type: "image", license: "CC0-1.0", attribution: "SVG Motion demo (generated)", synthetic: true }];
  (spec.scenes as unknown[]).push(scene);
  return spec;
}

function demoB(): Record<string, unknown> {
  const chip = { x: 420, y: 360, w: 240, h: 120 };
  const router = { x: 410, y: 720, w: 260, h: 120 };
  const devices = [
    { x: 132, y: 1260, w: 240, h: 120, label: "Device A", x1: 252 },
    { x: 420, y: 1260, w: 240, h: 120, label: "Device B", x1: 540 },
    { x: 708, y: 1260, w: 240, h: 120, label: "Device C", x1: 828 },
  ];
  const edges = [
    { fromId: "chip", toId: "router", d: "M 540 480 C 540 560 540 640 540 720" },
    ...devices.map((device) => ({
      fromId: "router",
      toId: `device-${device.label.slice(-1).toLowerCase()}`,
      d: `M 540 840 C 540 990 ${device.x1} 1100 ${device.x1} 1260`,
    })),
  ];
  const bgPaths = edges.map((edge, index) => node({
    id: `cable-${index}`,
    type: "path",
    geometry: { d: edge.d },
    style: { fill: "none", stroke: "#2f5960", strokeWidth: 3, opacity: 0.75, strokeDasharray: "8 12" },
  }));
  const chipArt = node({
    id: "chip-art",
    type: "g",
    transform: { x: 540, y: 420 },
    children: [
      node({ id: "chip-body", type: "rect", geometry: { x: -95, y: -55, width: 190, height: 110, rx: 18 }, style: { fill: "url(#chip-grad)", stroke: "#8ee6c6", strokeWidth: 2, opacity: 1 } }),
      node({ id: "chip-core", type: "rect", geometry: { x: -38, y: -28, width: 76, height: 56, rx: 6 }, style: { fill: "#0b1418", stroke: "#8ee6c6", strokeWidth: 1, opacity: 1 } }),
      node({ id: "chip-line", type: "line", geometry: { x1: -38, y1: 0, x2: 38, y2: 0 }, style: { fill: "none", stroke: "#8ee6c6", strokeWidth: 1, opacity: 0.8 } }),
    ],
  });
  const routerArt = node({
    id: "router-art",
    type: "g",
    transform: { x: 540, y: 780 },
    children: [
      node({ id: "router-ring", type: "circle", geometry: { cx: 0, cy: 0, r: 70 }, style: { fill: "none", stroke: "#3aa7a0", strokeWidth: 2, opacity: 0.9 } }),
      node({ id: "router-ring-2", type: "circle", geometry: { cx: 0, cy: 0, r: 46 }, style: { fill: "none", stroke: "#8ee6c6", strokeWidth: 2, opacity: 0.7 } }),
      node({ id: "router-core", type: "circle", geometry: { cx: 0, cy: 0, r: 14 }, style: { fill: "#8ee6c6", stroke: "none", strokeWidth: 1, opacity: 1 } }),
    ],
  });
  const hero = node({
    id: "hero",
    type: "g",
    transform: { x: 0, y: 0 },
    children: [node({ id: "hero-dot", type: "circle", geometry: { cx: 0, cy: 0, r: 20 }, style: { fill: "url(#hero-grad)", stroke: "#ffffff", strokeWidth: 2, opacity: 1 } })],
    pathMotion: { nodeId: "hero-path", orient: false, offset: 0 },
  });
  const svg = SvgElementSchema.parse({
    id: "network-stage",
    type: "svg",
    layer: 2,
    rect: { x: 0, y: 0, w: 1080, h: 1920 },
    bleed: true,
    viewBox: { x: 0, y: 0, w: 1080, h: 1920 },
    nodes: [
      node({ id: "net-bg", type: "rect", geometry: { x: 0, y: 0, width: 1080, height: 1920 }, style: { fill: "url(#net-grad)", stroke: "none", strokeWidth: 1, opacity: 1 } }),
      ...bgPaths,
      node({ id: "hero-path", type: "path", hidden: true, geometry: { d: "M 540 480 C 540 990 182 1100 182 1260" }, style: { fill: "none", stroke: "none", strokeWidth: 1, opacity: 0 } }),
      chipArt,
      routerArt,
      hero,
      node({ id: "net-title", type: "text", geometry: { x: 540, y: 230, text: "SIGNAL ROUTING", fontSize: 42, fontWeight: 700, textAnchor: "middle", letterSpacing: 6 }, style: { fill: "#f3f5f7", stroke: "none", strokeWidth: 1, opacity: 1 } }),
      node({ id: "net-sub", type: "text", geometry: { x: 540, y: 280, text: "curve → chip → router → devices", fontSize: 22, textAnchor: "middle" }, style: { fill: "#8ee6c6", stroke: "none", strokeWidth: 1, opacity: 0.8 } }),
    ],
    defs: {
      gradients: [
        { id: "net-grad", type: "linear", x1: 0, y1: 0, x2: 1, y2: 1, stops: [{ offset: 0, color: "#071215" }, { offset: 1, color: "#123437" }] },
        { id: "chip-grad", type: "linear", x1: 0, y1: 0, x2: 1, y2: 1, stops: [{ offset: 0, color: "#143c40" }, { offset: 1, color: "#0a2024" }] },
        { id: "hero-grad", type: "radial", cx: 0.5, cy: 0.5, r: 0.5, stops: [{ offset: 0, color: "#ffffff" }, { offset: 1, color: "#8ee6c6" }] },
      ],
      masks: [],
    },
    tracks: [
      track("hero-path-progress", "hero", "pathProgress", [{ frame: 30, value: 0, easing: "linear" }, { frame: 150, value: 1, easing: "linear" }]),
      track("chip-scan", "chip-line", "y", [{ frame: 0, value: -32, easing: "linear" }, { frame: 40, value: 32, easing: "linear" }, { frame: 80, value: -32, easing: "linear" }]),
      track("chip-core-op", "chip-core", "opacity", [{ frame: 0, value: 0.5 }, { frame: 30, value: 1 }, { frame: 60, value: 0.5 }]),
      track("ring-rot", "router-ring-2", "rotation", [{ frame: 0, value: 0, easing: "linear" }, { frame: 299, value: 360, easing: "linear" }]),
      track("ring-scale", "router-ring-2", "scaleX", [{ frame: 0, value: 1 }, { frame: 120, value: 1.35 }, { frame: 240, value: 1 }]),
      track("ring-scale-y", "router-ring-2", "scaleY", [{ frame: 0, value: 1 }, { frame: 120, value: 1.35 }, { frame: 240, value: 1 }]),
      track("title-space", "net-title", "letterSpacing", [{ frame: 0, value: 18 }, { frame: 90, value: 6 }]),
      track("bg-angle", "net-grad", "gradientAngle", [{ frame: 0, value: 30 }, { frame: 299, value: 330 }]),
    ],
  });
  const nodeElements = [
    { id: "chip", type: "node", layer: 3, rect: chip, bleed: false, title: "芯片", subtitle: "解析信号", tone: "neutral", variant: "card" },
    { id: "router", type: "node", layer: 3, rect: router, bleed: false, title: "路由器", subtitle: "分发路径", tone: "neutral", variant: "pill" },
    ...devices.map((device) => ({
      id: `device-${device.label.slice(-1).toLowerCase()}`,
      type: "node",
      layer: 3,
      rect: { x: device.x, y: device.y, w: device.w, h: device.h },
      bleed: false,
      title: device.label,
      subtitle: "接收",
      tone: "neutral",
      variant: "card",
    })),
  ];
  const flow = { id: "cables", type: "flow", layer: 1, rect: { x: 0, y: 0, w: 1080, h: 1920 }, bleed: true, tone: "accent", edges };
  const scene = {
    id: "network",
    kind: "mechanism",
    purpose: "曲线路径上的真实信号传递",
    durationFrames: 300,
    transitionIn: { type: "cut", durationFrames: 0 },
    focusIds: ["network-stage"],
    contextIds: ["label-left", "label-right", "label-link", "chip", "router", "device-a", "device-b", "device-c", "cables"],
    elements: [...labels(132, 1460, ["CURVE", "FLOW"]), mechanismLinks(0), svg, flow, ...nodeElements],
    actions: [
      { id: "flow-router", kind: "flow", atFrame: 40, durationFrames: 34, easing: "easeInOut", targetId: "cables", payload: { fromNodeId: "chip", toNodeId: "router" } },
      { id: "flow-a", kind: "flow", atFrame: 80, durationFrames: 36, easing: "easeOut", targetId: "cables", payload: { fromNodeId: "router", toNodeId: "device-a" } },
      { id: "flow-b", kind: "flow", atFrame: 80, durationFrames: 42, easing: "easeOut", targetId: "cables", payload: { fromNodeId: "router", toNodeId: "device-b" } },
      { id: "flow-c", kind: "flow", atFrame: 80, durationFrames: 50, easing: "easeOut", targetId: "cables", payload: { fromNodeId: "router", toNodeId: "device-c" } },
      { id: "router-state", kind: "state", atFrame: 74, durationFrames: 0, easing: "linear", targetId: "router", payload: { from: "idle", to: "转发中" } },
      { id: "device-a-state", kind: "state", atFrame: 116, durationFrames: 0, easing: "linear", targetId: "device-a", payload: { from: "idle", to: "已接收" } },
      { id: "device-b-state", kind: "state", atFrame: 122, durationFrames: 0, easing: "linear", targetId: "device-b", payload: { from: "idle", to: "已接收" } },
      { id: "device-c-state", kind: "state", atFrame: 130, durationFrames: 0, easing: "linear", targetId: "device-c", payload: { from: "idle", to: "已接收" } },
      { id: "camera-router", kind: "camera", atFrame: 60, durationFrames: 80, easing: "easeInOut", payload: { targetId: "router", zoom: 1.8 } },
      { id: "camera-net", kind: "camera", atFrame: 150, durationFrames: 60, easing: "easeInOut", payload: { targetId: "network-stage", nodeId: "hero", zoom: 1.7 } },
    ],
    narrationIds: [],
    sourceIds: [],
    props: { legend: false },
  };
  const spec = baseSpec("svg-demo-b-network", "曲线网络上的信号", "信号沿真实曲线路径移动，节点在到达后改变状态。", 300);
  (spec.scenes as unknown[]).push(scene);
  return spec;
}

function demoC(): Record<string, unknown> {
  const orbs = Array.from({ length: 5 }, (_, index) =>
    node({
      id: `orb-${index}`,
      type: "circle",
      geometry: { cx: 180 + index * 150, cy: 780, r: 54 },
      style: { fill: `url(#orb-grad-${index % 2})`, stroke: "#8ee6c6", strokeWidth: 2, opacity: 0.9 },
    }),
  );
  const group = node({
    id: "orb-group",
    type: "g",
    transform: { x: 0, y: 0 },
    children: orbs,
  });
  const band = node({
    id: "band",
    type: "g",
    style: { fill: "none", stroke: "none", strokeWidth: 1, opacity: 1, clipPathId: "spot" },
    children: [
      node({ id: "band-rect-1", type: "rect", geometry: { x: 60, y: 560, width: 960, height: 120, rx: 24 }, style: { fill: "url(#band-grad)", stroke: "none", strokeWidth: 1, opacity: 0.95 } }),
      node({ id: "band-rect-2", type: "rect", geometry: { x: 60, y: 940, width: 960, height: 72, rx: 20 }, style: { fill: "url(#band-grad)", stroke: "none", strokeWidth: 1, opacity: 0.8 } }),
    ],
  });
  const hero = node({
    id: "hero",
    type: "g",
    pathMotion: { nodeId: "hero-trail", orient: true, offset: 0 },
    children: [node({ id: "hero-core", type: "rect", geometry: { x: -28, y: -28, width: 56, height: 56, rx: 10 }, style: { fill: "#ffd166", stroke: "#ffffff", strokeWidth: 2, opacity: 1 } })],
  });
  const svg = SvgElementSchema.parse({
    id: "composite-stage",
    type: "svg",
    layer: 2,
    rect: { x: 0, y: 0, w: 1080, h: 1920 },
    bleed: true,
    viewBox: { x: 0, y: 0, w: 1080, h: 1920 },
    nodes: [
      node({ id: "comp-bg", type: "rect", geometry: { x: 0, y: 0, width: 1080, height: 1920 }, style: { fill: "url(#comp-grad)", stroke: "none", strokeWidth: 1, opacity: 1 } }),
      node({ id: "hero-trail", type: "path", hidden: true, geometry: { d: "M 170 700 C 380 430 720 1040 930 620" }, style: { fill: "none", stroke: "none", strokeWidth: 1, opacity: 0 } }),
      group,
      band,
      node({ id: "veil-layer", type: "rect", geometry: { x: 40, y: 1030, width: 1000, height: 360, rx: 28 }, style: { fill: "url(#band-grad)", stroke: "#8ee6c6", strokeWidth: 2, opacity: 0.35, maskId: "veil" } }),
      node({ id: "layers", type: "g", transform: { x: 540, y: 1150, rotation: 12, anchorX: 0, anchorY: 0 }, children: [
        node({ id: "layer-1", type: "rect", geometry: { x: -240, y: -40, width: 480, height: 80, rx: 12 }, style: { fill: "#ef476f", stroke: "none", strokeWidth: 1, opacity: 0.85 } }),
        node({ id: "layer-2", type: "rect", geometry: { x: -200, y: 20, width: 400, height: 64, rx: 12 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0.8 } }),
        node({ id: "layer-3", type: "rect", geometry: { x: -160, y: 80, width: 320, height: 48, rx: 12 }, style: { fill: "#8ee6c6", stroke: "none", strokeWidth: 1, opacity: 0.75 } }),
      ] }),
      hero,
      node({ id: "comp-title", type: "text", geometry: { x: 540, y: 300, text: "GROUPS · MASKS · STAGGER", fontSize: 38, fontWeight: 700, textAnchor: "middle", letterSpacing: 5 }, style: { fill: "#f3f5f7", stroke: "none", strokeWidth: 1, opacity: 1 } }),
    ],
    defs: {
      gradients: [
        { id: "comp-grad", type: "linear", x1: 0, y1: 0, x2: 1, y2: 1, stops: [{ offset: 0, color: "#081417" }, { offset: 1, color: "#1a2f3a" }] },
        { id: "band-grad", type: "linear", x1: 0, y1: 0, x2: 1, y2: 0, stops: [{ offset: 0, color: "#8ee6c6" }, { offset: 0.5, color: "#ffd166" }, { offset: 1, color: "#ef476f" }] },
        { id: "orb-grad-0", type: "radial", cx: 0.4, cy: 0.35, r: 0.6, stops: [{ offset: 0, color: "#ffffff" }, { offset: 1, color: "#3aa7a0" }] },
        { id: "orb-grad-1", type: "radial", cx: 0.4, cy: 0.35, r: 0.6, stops: [{ offset: 0, color: "#ffd166" }, { offset: 1, color: "#ef476f" }] },
      ],
      masks: [
        { id: "spot", usage: "clip", shape: "circle", x: 0, y: 0, w: 0, h: 0, cx: 220, cy: 760, r: 260, opacity: 1 },
        {
          id: "veil",
          usage: "mask",
          shape: "path",
          x: 0,
          y: 0,
          w: 0,
          h: 0,
          cx: 0,
          cy: 0,
          r: 0,
          d: "M 80 1040 L 1000 1040 L 1000 1160 L 80 1160 Z",
          morph: { d: "M 260 1040 L 900 1040 L 1000 1250 L 700 1380 L 80 1200 Z", mode: "resample" },
          opacity: 0.9,
        },
      ],
    },
    tracks: [
      track("group-in", "orb-group", "opacity", [{ frame: 0, value: 0, easing: "easeOut" }, { frame: 40, value: 1 }]),
      track("orb-stagger", "orb-0", "scaleX", [{ frame: 20, value: 0.2, spring: { stiffness: 170, damping: 16, mass: 1 } }, { frame: 50, value: 1 }]),
      track("orb-stagger-y", "orb-0", "scaleY", [{ frame: 20, value: 0.2, spring: { stiffness: 170, damping: 16, mass: 1 } }, { frame: 50, value: 1 }]),
      track("orb-2-x", "orb-2", "x", [{ frame: 40, value: 0, easing: "easeInOut" }, { frame: 100, value: 80 }, { frame: 150, value: 0 }]),
      track("orb-4-rot", "orb-4", "rotation", [{ frame: 40, value: 0, easing: "linear" }, { frame: 180, value: 300, easing: "linear" }]),
      track("spot-x", "spot", "maskX", [{ frame: 40, value: 0, easing: "easeInOut" }, { frame: 160, value: 620, easing: "easeInOut" }, { frame: 220, value: 0 }]),
      track("spot-y", "spot", "maskY", [{ frame: 40, value: 0, easing: "easeInOut" }, { frame: 160, value: 260, easing: "easeInOut" }, { frame: 220, value: 0 }]),
      track("spot-scale", "spot", "maskScale", [{ frame: 40, value: 1 }, { frame: 90, value: 1.4 }, { frame: 160, value: 0.8 }, { frame: 220, value: 1 }]),
      track("veil-morph", "veil", "maskMorphProgress", [{ frame: 30, value: 0, easing: "easeInOut" }, { frame: 200, value: 1, easing: "easeInOut" }]),
      track("layers-rot", "layers", "rotation", [{ frame: 0, value: 12, easing: "easeInOut" }, { frame: 240, value: -8 }]),
      track("layer-1-y", "layer-1", "y", [{ frame: 30, value: 0 }, { frame: 120, value: -60 }, { frame: 220, value: 0 }]),
      track("layer-2-y", "layer-2", "y", [{ frame: 30, value: 0 }, { frame: 140, value: 40 }, { frame: 220, value: 0 }]),
      track("layer-3-y", "layer-3", "y", [{ frame: 30, value: 0 }, { frame: 160, value: 100 }, { frame: 220, value: 0 }]),
      track("layer-1-fill", "layer-1", "fill", [{ frame: 90, value: "#ef476f" }, { frame: 180, value: "#8ee6c6" }]),
      track("trail", "hero", "pathProgress", [{ frame: 30, value: 0, easing: "easeInOut" }, { frame: 170, value: 1, easing: "easeInOut" }]),
      track("title-space", "comp-title", "letterSpacing", [{ frame: 0, value: 20 }, { frame: 100, value: 4 }]),
      track("bg-angle", "comp-grad", "gradientAngle", [{ frame: 0, value: 15 }, { frame: 299, value: 345 }]),
    ],
  });
  const scene = {
    id: "composite",
    kind: "mechanism",
    purpose: "编组、遮罩、错峰、独立关键帧与相机跟随",
    durationFrames: 300,
    transitionIn: { type: "cut", durationFrames: 0 },
    focusIds: ["composite-stage"],
    contextIds: ["label-left", "label-right", "label-link"],
    elements: [...labels(132, 1460, ["GROUP", "MASK"]), mechanismLinks(0), svg],
    actions: [
      { id: "stage-in", kind: "enter", atFrame: 0, durationFrames: 18, easing: "easeOut", easingBezier: [0.16, 1, 0.3, 1], targetId: "composite-stage" },
      { id: "camera-hero", kind: "camera", atFrame: 40, durationFrames: 200, easing: "easeInOut", payload: { targetId: "composite-stage", nodeId: "hero", zoom: 2 } },
    ],
    narrationIds: [],
    sourceIds: [],
    props: { legend: false },
  };
  const spec = baseSpec("svg-demo-c-composite", "编组遮罩与相机跟随", "编组、动态遮罩、错峰与相机跟踪都来自同一帧驱动的节点状态。", 300);
  (spec.scenes as unknown[]).push(scene);
  return spec;
}

function stress(): Record<string, unknown> {
  const circles: SvgNode[] = [];
  const tracks: SvgTrack[] = [];
  for (let row = 0; row < 10; row += 1) {
    for (let col = 0; col < 10; col += 1) {
      const index = row * 10 + col;
      const id = `stress-${index}`;
      circles.push(node({
        id,
        type: "circle",
        geometry: { cx: 96 + col * 96, cy: 280 + row * 110, r: 30 },
        style: { fill: index % 2 === 0 ? "#8ee6c6" : "#ffd166", stroke: "#0b1418", strokeWidth: 2, opacity: 0.9 },
      }));
      tracks.push(track(`stress-x-${index}`, id, "x", [{ frame: 0, value: 0, easing: "easeInOut" }, { frame: 900, value: 40, easing: "easeInOut" }, { frame: 1799, value: 0 }]));
      tracks.push(track(`stress-rot-${index}`, id, "rotation", [{ frame: 0, value: 0, easing: "linear" }, { frame: 1799, value: 180, easing: "linear" }]));
      tracks.push(track(`stress-op-${index}`, id, "opacity", [{ frame: 0, value: 0.5, easing: "easeInOut" }, { frame: 900, value: 1 }, { frame: 1799, value: 0.5 }]));
    }
  }
  const svg = SvgElementSchema.parse({
    id: "stress-stage", type: "svg", layer: 1, rect: { x: 0, y: 0, w: 1080, h: 1920 }, bleed: true,
    viewBox: { x: 0, y: 0, w: 1080, h: 1920 },
    nodes: [node({ id: "stress-bg", type: "rect", geometry: { x: 0, y: 0, width: 1080, height: 1920 }, style: { fill: "#0b1418", stroke: "none", strokeWidth: 1, opacity: 1 } }), ...circles],
    defs: { gradients: [], masks: [] },
    tracks,
  });
  const scene = {
    id: "stress", kind: "mechanism", purpose: "60 秒 / 100 SVG 节点 / 300 关键帧压力场景", durationFrames: 1800,
    transitionIn: { type: "cut", durationFrames: 0 }, focusIds: ["stress-stage"], contextIds: ["label-left", "label-right", "label-link"],
    elements: [...labels(132, 1460, ["100N", "300K"]), mechanismLinks(0), svg],
    actions: [{ id: "camera-stress", kind: "camera", atFrame: 0, durationFrames: 1800, easing: "linear", payload: { targetId: "stress-stage", nodeId: "stress-55", zoom: 1.25 } }],
    narrationIds: [], sourceIds: [], props: { legend: false },
  };
  const spec = baseSpec("svg-stress-100", "100 个 SVG 节点压力测试", "节点级动画在 60 秒内保持确定性。", 1800);
  (spec.scenes as unknown[]).push(scene);
  return spec;
}

function write(name: string, raw: Record<string, unknown>, svgSource?: string): void {
  const parsed = VideoSpecSchema.parse(raw) as VideoSpec;
  writeFileSync(resolve(outDir, name), `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
  if (svgSource) {
    mkdirSync(resolve("public/assets/svg"), { recursive: true });
    writeFileSync(resolve("public/assets/svg/demo-icon.svg"), svgSource, "utf8");
  }
  console.log(`wrote examples/${name} (${parsed.scenes.reduce((sum, scene) => sum + scene.durationFrames, 0)} frames)`);
}

const iconSource = `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg"><path id="mark" d="M 60 8 L 104 32 L 104 88 L 60 112 L 16 88 L 16 32 Z" fill="none" stroke="#8ee6c6" stroke-width="7" stroke-linejoin="round"/></svg>`;
write("svg-demo-a-icon.json", demoA(), iconSource);
write("svg-demo-b-network.json", demoB());
write("svg-demo-c-composite.json", demoC());
write("svg-stress-100.json", stress());
