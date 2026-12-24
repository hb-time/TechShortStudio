/**
 * Builds the three Motion Design deliverables:
 * - motion-breeze-keys: 15s product promo
 * - svg-technical-30: 30s pure-SVG technical film (derived from the verified feature)
 * - motion-brand-10: 10s brand motion
 *
 * Run: npx tsx scripts/make-motion-works.ts
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { VideoSpecSchema } from "../src/schema/spec";
import { SvgElementSchema } from "../src/schema/elements";
import type { SvgNode, SvgTrack } from "../src/schema/svg";
import { MOTION_EASE, overshootPreset, risePreset, staggerPreset } from "../src/motion/presets";

const node = (raw: Record<string, unknown>): SvgNode => SvgElementSchema.parse({ id: "tmp", type: "svg", rect: { x: 0, y: 0, w: 1, h: 1 }, nodes: [raw] }).nodes[0] as SvgNode;
const track = (value: Record<string, any>): SvgTrack => value as SvgTrack;

const baseSpec = (id: string, topic: string, takeaway: string, durationFrames: number, template: string) => ({
  schemaVersion: "0.3",
  id,
  language: "zh-CN",
  topic,
  audience: "开发者与设计工程师",
  keyQuestion: "如何用节点级 SVG Motion 完成可发布的动效作品？",
  takeaway,
  template,
  output: { width: 1080, height: 1920, fps: 30, format: "mp4" },
  themeId: "clean-dark",
  targetDurationSec: durationFrames / 30,
  bpm: 120,
  beatOffsetSec: 0,
  sources: [],
  assets: [] as Record<string, unknown>[],
  narration: [],
  music: undefined as Record<string, unknown> | undefined,
  captions: { enabled: true, position: "top", maxLines: 2, style: "boxed" },
  scenes: [] as Record<string, unknown>[],
});

const audioAssets = [
  { id: "bgm-calm", localPath: "assets/audio/bgm-calm-120.mp3", type: "audio", license: "CC0-1.0", attribution: "TechShort Engine 自研合成音乐（无第三方采样）", synthetic: true },
  { id: "sfx-click", localPath: "assets/audio/click.mp3", type: "audio", license: "CC0-1.0", attribution: "TechShort Engine 合成音效", synthetic: true },
  { id: "sfx-send", localPath: "assets/audio/send.mp3", type: "audio", license: "CC0-1.0", attribution: "TechShort Engine 合成音效", synthetic: true },
  { id: "sfx-arrive", localPath: "assets/audio/arrive.mp3", type: "audio", license: "CC0-1.0", attribution: "TechShort Engine 合成音效", synthetic: true },
  { id: "sfx-success", localPath: "assets/audio/success.mp3", type: "audio", license: "CC0-1.0", attribution: "TechShort Engine 合成音效", synthetic: true },
];

function productSpec(): Record<string, unknown> {
  const keyboardKeys: SvgNode[] = [];
  const letters = ["Q", "W", "E", "R", "T", "Y", "A", "S", "D", "F", "G", "H", "Z", "X", "C", "V", "B", "N"];
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 6; col += 1) {
      const x = 286 + col * 88 + row * 18;
      const y = 1233 + row * 62;
      keyboardKeys.push(node({
        id: `key-${row}-${col}`,
        type: "rect",
        geometry: { x, y, width: 70, height: 46, rx: 10 },
        style: { fill: "#1d3742", stroke: "#31525d", strokeWidth: 1.5, opacity: 1 },
      }));
      keyboardKeys.push(node({
        id: `key-label-${row}-${col}`,
        type: "text",
        geometry: { x: x + 35, y: y + 31, text: letters[row * 6 + col], fontSize: 22, fontWeight: 600, textAnchor: "middle" },
        style: { fill: "#9fb7c1", stroke: "none", strokeWidth: 1, opacity: 0.95 },
      }));
    }
  }
  const signalPath = "M 540 1200 C 360 1210 360 1120 540 1055 C 720 990 720 880 540 790 C 400 700 400 580 540 500";
  const svg = SvgElementSchema.parse({
    id: "product-stage",
    type: "svg",
    layer: 2,
    rect: { x: 0, y: 0, w: 1080, h: 1920 },
    bleed: true,
    viewBox: { x: 0, y: 0, w: 1080, h: 1920 },
    nodes: [
      node({ id: "bg", type: "rect", geometry: { x: 0, y: 0, width: 1080, height: 1920 }, style: { fill: "url(#product-bg)", stroke: "none", strokeWidth: 1, opacity: 1 } }),
      node({ id: "halo", type: "circle", geometry: { cx: 540, cy: 900, r: 470 }, style: { fill: "url(#product-halo)", stroke: "none", strokeWidth: 1, opacity: 0.45 } }),
      node({ id: "title", type: "text", geometry: { x: 540, y: 212, text: "BREEZE KEYS", fontSize: 62, fontWeight: 700, textAnchor: "middle", letterSpacing: 5 }, style: { fill: "#f3f5f7", stroke: "none", strokeWidth: 1, opacity: 1 } }),
      node({ id: "subtitle", type: "text", geometry: { x: 540, y: 270, text: "无线输入链路 · 概念演示", fontSize: 26, fontWeight: 400, textAnchor: "middle", letterSpacing: 3 }, style: { fill: "#8ee6c6", stroke: "none", strokeWidth: 1, opacity: 0.88 } }),
      node({
        id: "keyboard",
        type: "g",
        children: [
          node({ id: "keyboard-body", type: "rect", geometry: { x: 250, y: 1200, width: 580, height: 245, rx: 28 }, style: { fill: "#0f2029", stroke: "#8ee6c6", strokeWidth: 2, opacity: 1 } }),
          ...keyboardKeys,
        ],
      }),
      node({
        id: "chip",
        type: "g",
        children: [
          node({ id: "chip-glow", type: "circle", geometry: { cx: 540, cy: 1055, r: 118 }, style: { fill: "url(#product-glow)", stroke: "none", strokeWidth: 1, opacity: 0.22 } }),
          node({ id: "chip-body", type: "rect", geometry: { x: 422, y: 994, width: 236, height: 122, rx: 14 }, style: { fill: "#10242d", stroke: "#ffd166", strokeWidth: 2, opacity: 1 } }),
          node({ id: "chip-pin-a", type: "rect", geometry: { x: 402, y: 1014, width: 18, height: 7, rx: 3 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
          node({ id: "chip-pin-b", type: "rect", geometry: { x: 402, y: 1036, width: 18, height: 7, rx: 3 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
          node({ id: "chip-pin-c", type: "rect", geometry: { x: 402, y: 1058, width: 18, height: 7, rx: 3 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
          node({ id: "chip-pin-d", type: "rect", geometry: { x: 660, y: 1014, width: 18, height: 7, rx: 3 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
          node({ id: "chip-pin-e", type: "rect", geometry: { x: 660, y: 1036, width: 18, height: 7, rx: 3 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
          node({ id: "chip-name", type: "text", geometry: { x: 540, y: 1048, text: "ESP32", fontSize: 30, fontWeight: 700, textAnchor: "middle", letterSpacing: 2 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 1 } }),
          node({ id: "chip-note", type: "text", geometry: { x: 540, y: 1082, text: "键盘主控", fontSize: 20, fontWeight: 400, textAnchor: "middle" }, style: { fill: "#9fb7c1", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
        ],
      }),
      node({
        id: "router",
        type: "g",
        children: [
          node({ id: "router-ring-a", type: "g", transform: { x: 540, y: 790 }, children: [node({ id: "ring-a-circle", type: "circle", geometry: { cx: 0, cy: 0, r: 118 }, style: { fill: "none", stroke: "#8ee6c6", strokeWidth: 2, opacity: 0.42 } })] }),
          node({ id: "router-ring-b", type: "g", transform: { x: 540, y: 790 }, children: [node({ id: "ring-b-circle", type: "circle", geometry: { cx: 0, cy: 0, r: 78 }, style: { fill: "none", stroke: "#8ee6c6", strokeWidth: 1.5, opacity: 0.65 } })] }),
          node({ id: "router-body", type: "rect", geometry: { x: 416, y: 730, width: 248, height: 122, rx: 40 }, style: { fill: "#10242d", stroke: "#8ee6c6", strokeWidth: 2, opacity: 1 } }),
          node({ id: "router-name", type: "text", geometry: { x: 540, y: 792, text: "Wi-Fi", fontSize: 30, fontWeight: 700, textAnchor: "middle", letterSpacing: 4 }, style: { fill: "#8ee6c6", stroke: "none", strokeWidth: 1, opacity: 1 } }),
          node({ id: "router-note", type: "text", geometry: { x: 540, y: 826, text: "本地路由 · 低延迟", fontSize: 18, fontWeight: 400, textAnchor: "middle" }, style: { fill: "#9fb7c1", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
        ],
      }),
      node({
        id: "target",
        type: "g",
        children: [
          node({ id: "target-glow", type: "circle", geometry: { cx: 540, cy: 500, r: 150 }, style: { fill: "url(#product-glow)", stroke: "none", strokeWidth: 1, opacity: 0.18 } }),
        ],
      }),
      node({ id: "signal-rail", type: "path", geometry: { d: signalPath }, style: { fill: "none", stroke: "#8ee6c6", strokeWidth: 3, opacity: 0.24 } }),
      node({ id: "signal-dot", type: "circle", geometry: { cx: 0, cy: 0, r: 15 }, pathMotion: { path: signalPath, orient: false, offset: 0 }, style: { fill: "#ffd166", stroke: "#061417", strokeWidth: 2, opacity: 1 } }),
      node({ id: "brand-strip", type: "rect", geometry: { x: 0, y: 1750, width: 1080, height: 8 }, style: { fill: "url(#product-strip)", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
    ],
    defs: {
      gradients: [
        { id: "product-bg", type: "linear", x1: 0, y1: 0, x2: 0.8, y2: 1, stops: [{ offset: 0, color: "#071216" }, { offset: 0.6, color: "#0b1f26" }, { offset: 1, color: "#12333a" }] },
        { id: "product-halo", type: "radial", cx: 0.5, cy: 0.5, r: 0.5, stops: [{ offset: 0, color: "#1b5c62" }, { offset: 1, color: "#071216" }] },
        { id: "product-glow", type: "radial", cx: 0.5, cy: 0.5, r: 0.5, stops: [{ offset: 0, color: "#ffd166" }, { offset: 1, color: "#10242d" }] },
        { id: "product-strip", type: "linear", x1: 0, y1: 0, x2: 1, y2: 0, stops: [{ offset: 0, color: "#8ee6c6" }, { offset: 0.5, color: "#ffd166" }, { offset: 1, color: "#ef476f" }] },
      ],
      masks: [],
    },
    tracks: [
      track(risePreset({ id: "title-rise", targetId: "title", property: "y", start: 0, from: 28, to: 0, durationFrames: 34, bezier: MOTION_EASE.snap })),
      track({ id: "title-fade", targetId: "title", property: "opacity", keyframes: [{ frame: 0, value: 0 }, { frame: 30, value: 1 }, { frame: 300, value: 1 }, { frame: 324, value: 0 }] }),
      track({ id: "sub-fade", targetId: "subtitle", property: "opacity", keyframes: [{ frame: 18, value: 0 }, { frame: 48, value: 0.88 }, { frame: 288, value: 0.88 }, { frame: 312, value: 0 }] }),
      track({ id: "bg-angle", targetId: "product-bg", property: "gradientAngle", keyframes: [{ frame: 0, value: 25, easingBezier: MOTION_EASE.glide }, { frame: 449, value: 205 }] }),
      track({ id: "key-a", targetId: "key-1-2", property: "fill", keyframes: [{ frame: 28, value: "#1d3742" }, { frame: 42, value: "#8ee6c6", easingBezier: MOTION_EASE.emphasis }, { frame: 78, value: "#1d3742" }] }),
      track({ id: "key-b", targetId: "key-2-3", property: "fill", keyframes: [{ frame: 38, value: "#1d3742" }, { frame: 52, value: "#ffd166", easingBezier: MOTION_EASE.emphasis }, { frame: 88, value: "#1d3742" }] }),
      track({ id: "signal-progress", targetId: "signal-dot", property: "pathProgress", keyframes: [{ frame: 66, value: 0, easingBezier: MOTION_EASE.glide }, { frame: 312, value: 1, easing: "easeInOut" }] }),
      track({ id: "signal-opacity", targetId: "signal-dot", property: "opacity", keyframes: [{ frame: 60, value: 0 }, { frame: 78, value: 1 }] }),
      track({ id: "rail-opacity", targetId: "signal-rail", property: "opacity", keyframes: [{ frame: 58, value: 0 }, { frame: 100, value: 0.24 }] }),
      track({ id: "router-reveal", targetId: "router", property: "opacity", keyframes: [{ frame: 0, value: 0 }, { frame: 132, value: 0 }, { frame: 156, value: 1, easingBezier: MOTION_EASE.snap }] }),
      track({ id: "chip-glow", targetId: "chip-glow", property: "opacity", keyframes: [{ frame: 118, value: 0.12 }, { frame: 148, value: 0.72, easingBezier: MOTION_EASE.emphasis }, { frame: 186, value: 0.2 }] }),
      track({ id: "chip-core", targetId: "chip-body", property: "stroke", keyframes: [{ frame: 118, value: "#ffd166" }, { frame: 148, value: "#ffffff" }, { frame: 196, value: "#ffd166" }] }),
      track(overshootPreset({ id: "ring-a-x", targetId: "router-ring-a", property: "scaleX", start: 186, from: 0.72, to: 1.32, durationFrames: 34, overshoot: 0.08 })),
      track(overshootPreset({ id: "ring-a-y", targetId: "router-ring-a", property: "scaleY", start: 186, from: 0.72, to: 1.32, durationFrames: 34, overshoot: 0.08 })),
      track({ id: "ring-a-fade", targetId: "router-ring-a", property: "opacity", keyframes: [{ frame: 178, value: 0 }, { frame: 198, value: 1 }, { frame: 240, value: 0.32 }] }),
      track(overshootPreset({ id: "ring-b-x", targetId: "router-ring-b", property: "scaleX", start: 198, from: 0.84, to: 1.18, durationFrames: 28, overshoot: 0.1 })),
      track(overshootPreset({ id: "ring-b-y", targetId: "router-ring-b", property: "scaleY", start: 198, from: 0.84, to: 1.18, durationFrames: 28, overshoot: 0.1 })),
      track({ id: "target-glow", targetId: "target-glow", property: "opacity", keyframes: [{ frame: 286, value: 0.12 }, { frame: 316, value: 0.8, easingBezier: MOTION_EASE.emphasis }, { frame: 364, value: 0.34 }] }),
      track({ id: "strip", targetId: "brand-strip", property: "opacity", keyframes: [{ frame: 360, value: 0 }, { frame: 400, value: 0.9 }] }),
    ],
  });

  const scene = {
    id: "breeze-flow",
    kind: "product",
    purpose: "按键 → ESP32 → Wi-Fi → 目标设备",
    durationFrames: 450,
    transitionIn: { type: "cut", durationFrames: 0 },
    focusIds: ["product-stage"],
    contextIds: [],
    elements: [
      svg,
      {
        id: "target-ui",
        type: "ui",
        layer: 3,
        rect: { x: 260, y: 400, w: 560, h: 300 },
        variant: "app",
        title: "目标设备",
        synthetic: true,
        initialState: "received",
        states: ["received"],
        cursorLabel: "演示界面",
        rows: [
          { kind: "nav", label: "输入事件", value: "incoming" },
          { kind: "input", label: "payload", value: "BREEZE 01" },
          { kind: "result", label: "状态", value: "已确认" },
        ],
      },
    ],
    actions: [
      { id: "product-in", kind: "enter", atFrame: 0, durationFrames: 22, easing: "easeOut", easingBezier: MOTION_EASE.snap, targetId: "product-stage" },
      { id: "target-ui-in", kind: "enter", atFrame: 282, durationFrames: 18, easing: "easeOut", easingBezier: MOTION_EASE.snap, targetId: "target-ui" },
      { id: "focus-keyboard", kind: "focus", atFrame: 48, durationFrames: 0, payload: { ids: ["product-stage"], mode: "active" } },
      { id: "focus-chip", kind: "focus", atFrame: 126, durationFrames: 0, payload: { ids: ["product-stage"], mode: "active" } },
      { id: "focus-router", kind: "focus", atFrame: 196, durationFrames: 0, payload: { ids: ["product-stage"], mode: "active" } },
      { id: "focus-target-ui", kind: "focus", atFrame: 282, durationFrames: 0, payload: { ids: ["target-ui"], mode: "active" } },
      { id: "focus-target-context", kind: "focus", atFrame: 296, durationFrames: 0, payload: { ids: ["target-ui"], mode: "context" } },
      { id: "focus-target", kind: "focus", atFrame: 300, durationFrames: 0, payload: { ids: ["product-stage"], mode: "active" } },
      {
        id: "product-camera",
        kind: "camera",
        atFrame: 28,
        durationFrames: 330,
        easing: "easeInOut",
        payload: {
          path: [
            { targetId: "product-stage", nodeId: "keyboard", zoom: 1.8 },
            { targetId: "product-stage", nodeId: "chip", zoom: 1.8 },
            { targetId: "product-stage", nodeId: "router", zoom: 1.7, lock: "follow" },
            { targetId: "target-ui", zoom: 1.85 },
          ],
          pathStepFrames: [82, 84, 80, 84],
          pathEasing: [
            { bezier: MOTION_EASE.snap },
            { bezier: MOTION_EASE.glide },
            { bezier: MOTION_EASE.glide },
            { bezier: MOTION_EASE.snap },
          ],
        },
      },
      { id: "audio-key", kind: "audio", atFrame: 36, durationFrames: 10, payload: { assetId: "sfx-click", volume: 0.55 } },
      { id: "audio-chip", kind: "audio", atFrame: 128, durationFrames: 14, payload: { assetId: "sfx-send", volume: 0.5 } },
      { id: "audio-router", kind: "audio", atFrame: 196, durationFrames: 14, payload: { assetId: "sfx-send", volume: 0.5 } },
      { id: "audio-arrive", kind: "audio", atFrame: 306, durationFrames: 14, payload: { assetId: "sfx-arrive", volume: 0.6 } },
      { id: "audio-success", kind: "audio", atFrame: 350, durationFrames: 16, payload: { assetId: "sfx-success", volume: 0.5 } },
      { id: "cap-product-1", kind: "caption", atFrame: 20, durationFrames: 62, payload: { text: "一次按键，先进入键盘主控" } },
      { id: "cap-product-2", kind: "caption", atFrame: 104, durationFrames: 66, payload: { text: "ESP32 把按键编码成无线数据" } },
      { id: "cap-product-3", kind: "caption", atFrame: 186, durationFrames: 70, payload: { text: "Wi-Fi 路由器负责转发与低延迟路由" } },
      { id: "cap-product-4", kind: "caption", atFrame: 274, durationFrames: 70, payload: { text: "目标设备收到输入并确认" } },
      { id: "cap-product-5", kind: "caption", atFrame: 360, durationFrames: 70, payload: { text: "BREEZE KEYS · 让输入路径可见" } },
    ],
    narrationIds: [],
    sourceIds: [],
    props: {},
  };

  const spec = baseSpec("motion-breeze-keys", "BreezeKeys 无线输入链路（概念演示）", "从按键到目标设备，每一段传递都有明确的物理落点与注意力焦点。", 450, "product");
  spec.assets = [...audioAssets];
  spec.music = { assetId: "bgm-calm", volume: 0.3, duckTo: 0.08 };
  spec.scenes.push(scene);
  return spec;
}

function technicalSpec(): Record<string, unknown> {
  const feature = JSON.parse(readFileSync(resolve("examples/svg-feature-film.json"), "utf8"));
  const spec = JSON.parse(JSON.stringify(feature));
  spec.id = "svg-technical-30";
  spec.topic = "节点级 SVG Motion 技术讲解（30 秒）";
  spec.targetDurationSec = 30;
  spec.captions.position = "bottom";
  spec.scenes[0].durationFrames = 300;
  spec.scenes[1].durationFrames = 300;
  spec.scenes[2].durationFrames = 326;
  for (const action of spec.scenes[1].actions) {
    if (action.kind !== "camera") continue;
    // Zooming the network scene pushed the device row under the caption band, so
    // the scene stays at 1:1 and the signal path carries the focus instead.
    if (action.id === "network-camera-router") action.payload = { targetId: "router", zoom: 1.0 };
    if (action.id === "network-camera-net") action.payload = { targetId: "network-stage", zoom: 1.0 };
  }
  const technicalCamera = spec.scenes[2].actions.find((action: any) => action.kind === "camera");
  if (technicalCamera) technicalCamera.payload = { targetId: "composite-stage", zoom: 1.12 };
  // Node cards need >=120px height for title + subtitle; 110px clipped the
  // second line in the label cards, so give the subtitles room to render.
  // The network cards also lose their titles under the status pill at 260px,
  // so shorten the labels and widen the router card instead of ellipsizing.
  for (const scene of spec.scenes) {
    for (const element of scene.elements) {
      if (element.type !== "node" || !element.subtitle) continue;
      if (element.rect.h >= 120) continue;
      element.rect.h = 124;
    }
    if (scene.id !== "network") continue;
    for (const element of scene.elements) {
      if (element.type !== "node") continue;
      if (element.id === "router") {
        element.title = "路由";
        element.rect.w = 280;
        element.rect.x = 400;
      }
      if (element.id === "device-a") element.title = "A";
      if (element.id === "device-b") element.title = "B";
      if (element.id === "device-c") element.title = "C";
    }
  }
  spec.scenes[2].actions.push(
    { id: "cap-technical-outro", kind: "caption", atFrame: 252, durationFrames: 64, payload: { text: "从路径到系统：同一份 VideoSpec 可重开继续编辑" } },
    { id: "focus-technical-outro", kind: "focus", atFrame: 276, durationFrames: 0, payload: { ids: ["composite-stage"], mode: "active" } },
    { id: "camera-technical-outro", kind: "camera", atFrame: 248, durationFrames: 66, easing: "easeInOut", payload: { targetId: "composite-stage", zoom: 1.0 } },
    { id: "audio-technical-outro", kind: "audio", atFrame: 262, durationFrames: 16, payload: { assetId: "sfx-arrive", volume: 0.5 } },
  );
  return spec;
}

function brandSpec(): Record<string, unknown> {
  const s = SvgElementSchema.parse({
    id: "brand-stage",
    type: "svg",
    layer: 2,
    rect: { x: 0, y: 0, w: 1080, h: 1920 },
    bleed: true,
    viewBox: { x: 0, y: 0, w: 1080, h: 1920 },
    nodes: [
      node({ id: "brand-bg", type: "rect", geometry: { x: 0, y: 0, width: 1080, height: 1920 }, style: { fill: "url(#brand-bg)", stroke: "none", strokeWidth: 1, opacity: 1 } }),
      node({ id: "brand-halo", type: "circle", geometry: { cx: 540, cy: 760, r: 420 }, style: { fill: "url(#brand-halo)", stroke: "none", strokeWidth: 1, opacity: 0.35 } }),
      node({
        id: "orbit",
        type: "g",
        transform: { x: 540, y: 760, rotation: -18 },
        children: [
          node({ id: "orbit-a", type: "ellipse", geometry: { cx: 0, cy: 0, rx: 310, ry: 170 }, style: { fill: "none", stroke: "#8ee6c6", strokeWidth: 2, opacity: 0.35 } }),
          node({ id: "orbit-b", type: "ellipse", geometry: { cx: 0, cy: 0, rx: 250, ry: 250 }, style: { fill: "none", stroke: "#ffd166", strokeWidth: 1.5, opacity: 0.28 } }),
        ],
      }),
      node({
        id: "mark",
        type: "g",
        transform: { x: 400, y: 620, scaleX: 1.2, scaleY: 1.2, rotation: 0 },
        children: [
          node({
            id: "mark-path",
            type: "path",
            geometry: { d: "M 120 14 L 226 68 L 226 184 L 120 238 L 14 184 L 14 68 Z" },
            morph: { d: "M 120 22 L 218 120 L 120 218 L 22 120 Z", mode: "resample" },
            style: { fill: "none", stroke: "#8ee6c6", strokeWidth: 8, opacity: 1 },
          }),
          node({ id: "mark-core", type: "path", geometry: { d: "M 120 76 L 162 120 L 120 164 L 78 120 Z" }, style: { fill: "url(#brand-core)", stroke: "none", strokeWidth: 1, opacity: 0 } }),
        ],
      }),
      node({ id: "brand-title", type: "text", geometry: { x: 540, y: 1120, text: "TECHSHORT", fontSize: 76, fontWeight: 700, textAnchor: "middle", letterSpacing: 8 }, style: { fill: "#f3f5f7", stroke: "none", strokeWidth: 1, opacity: 1 } }),
      ...(["T", "E", "C", "H", "S", "H", "O", "R", "T"] as const).map((letter, index) => node({
        id: `brand-letter-${index}`,
        type: "text",
        geometry: { x: 326 + index * 54, y: 1120, text: letter, fontSize: 74, fontWeight: 700, textAnchor: "middle" },
        style: { fill: "#f3f5f7", stroke: "none", strokeWidth: 1, opacity: 0 },
      })),
      node({ id: "brand-tagline", type: "text", geometry: { x: 540, y: 1190, text: "BUILD · EXPLAIN · SHIP", fontSize: 24, fontWeight: 500, textAnchor: "middle", letterSpacing: 6 }, style: { fill: "#8ee6c6", stroke: "none", strokeWidth: 1, opacity: 0 } }),
      node({ id: "brand-rule", type: "rect", geometry: { x: 300, y: 1240, width: 480, height: 3, rx: 1.5 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0 } }),
    ],
    defs: {
      gradients: [
        { id: "brand-bg", type: "linear", x1: 0, y1: 0, x2: 0.7, y2: 1, stops: [{ offset: 0, color: "#071216" }, { offset: 0.55, color: "#0a2028" }, { offset: 1, color: "#163e44" }] },
        { id: "brand-halo", type: "radial", cx: 0.5, cy: 0.45, r: 0.5, stops: [{ offset: 0, color: "#8ee6c6" }, { offset: 1, color: "#071216" }] },
        { id: "brand-core", type: "linear", x1: 0, y1: 0, x2: 1, y2: 1, stops: [{ offset: 0, color: "#8ee6c6" }, { offset: 1, color: "#ffd166" }] },
      ],
      masks: [],
    },
    tracks: [
      track(risePreset({ id: "brand-bg-angle", targetId: "brand-bg", property: "gradientAngle", start: 0, from: 10, to: 54, durationFrames: 299 })),
      track({ id: "brand-halo", targetId: "brand-halo", property: "opacity", keyframes: [{ frame: 0, value: 0 }, { frame: 40, value: 0.45 }] }),
      track(risePreset({ id: "mark-rot", targetId: "mark", property: "rotation", start: 0, from: -12, to: 0, durationFrames: 60, bezier: MOTION_EASE.snap })),
      track(risePreset({ id: "mark-scale-x", targetId: "mark", property: "scaleX", start: 0, from: 0.86, to: 1.2, durationFrames: 34, bezier: MOTION_EASE.emphasis })),
      track(risePreset({ id: "mark-scale-y", targetId: "mark", property: "scaleY", start: 0, from: 0.86, to: 1.2, durationFrames: 34, bezier: MOTION_EASE.emphasis })),
      track({ id: "mark-draw", targetId: "mark-path", property: "trimEnd", keyframes: [{ frame: 12, value: 0, easing: "linear" }, { frame: 80, value: 1, easingBezier: MOTION_EASE.glide }] }),
      track({ id: "mark-morph", targetId: "mark-path", property: "morphProgress", keyframes: [{ frame: 110, value: 0, easingBezier: MOTION_EASE.glide }, { frame: 188, value: 1, easingBezier: MOTION_EASE.emphasis }] }),
      track({ id: "mark-fill", targetId: "mark-path", property: "fill", keyframes: [{ frame: 174, value: "none" }, { frame: 212, value: "#8ee6c6" }] }),
      track({ id: "mark-core", targetId: "mark-core", property: "opacity", keyframes: [{ frame: 184, value: 0 }, { frame: 218, value: 1, easingBezier: MOTION_EASE.emphasis }] }),
      track({ id: "orbit-rot", targetId: "orbit", property: "rotation", keyframes: [{ frame: 0, value: -22 }, { frame: 299, value: 10, easingBezier: MOTION_EASE.glide }] }),
      track({ id: "orbit-a-scale", targetId: "orbit-a", property: "scaleX", keyframes: [{ frame: 0, value: 0.7 }, { frame: 60, value: 1, easingBezier: MOTION_EASE.snap }] }),
      track({ id: "orbit-b-scale", targetId: "orbit-b", property: "scaleY", keyframes: [{ frame: 20, value: 0.7 }, { frame: 80, value: 1, easingBezier: MOTION_EASE.snap }] }),
      ...staggerPreset({ targets: Array.from({ length: 9 }, (_, index) => `brand-letter-${index}`), idPrefix: "letter-in", property: "opacity", start: 150, from: 0, to: 1, durationFrames: 22, staggerFrames: 6, bezier: MOTION_EASE.snap }),
      ...staggerPreset({ targets: Array.from({ length: 9 }, (_, index) => `brand-letter-${index}`), idPrefix: "letter-rise", property: "y", start: 150, from: 28, to: 0, durationFrames: 26, staggerFrames: 6, bezier: MOTION_EASE.snap }),
      track({ id: "brand-title-out", targetId: "brand-title", property: "opacity", keyframes: [{ frame: 0, value: 0.0 }, { frame: 145, value: 0 }] }),
      track({ id: "tagline", targetId: "brand-tagline", property: "opacity", keyframes: [{ frame: 210, value: 0 }, { frame: 238, value: 1 }] }),
      track({ id: "tagline-space", targetId: "brand-tagline", property: "letterSpacing", keyframes: [{ frame: 210, value: 14 }, { frame: 248, value: 6 }] }),
      track({ id: "rule", targetId: "brand-rule", property: "opacity", keyframes: [{ frame: 222, value: 0 }, { frame: 244, value: 1 }] }),
      track({ id: "rule-scale", targetId: "brand-rule", property: "scaleX", keyframes: [{ frame: 222, value: 0.2 }, { frame: 252, value: 1, easingBezier: MOTION_EASE.snap }] }),
    ],
  });
  const scene = {
    id: "brand-motion",
    kind: "mechanism",
    purpose: "标记绘制 → 形变 → 字标错峰 → 品牌收束",
    durationFrames: 300,
    transitionIn: { type: "cut", durationFrames: 0 },
    focusIds: ["brand-stage"],
    contextIds: ["brand-node-a", "brand-node-b", "brand-link"],
    elements: [
      s,
      {
        id: "brand-node-a",
        type: "node",
        layer: 4,
        rect: { x: 132, y: 1320, w: 396, h: 124 },
        title: "VECTOR",
        subtitle: "paths · masks",
        tone: "neutral",
        variant: "pill",
      },
      {
        id: "brand-node-b",
        type: "node",
        layer: 4,
        rect: { x: 552, y: 1320, w: 396, h: 124 },
        title: "MOTION",
        subtitle: "frame-driven",
        tone: "accent",
        variant: "pill",
      },
      {
        id: "brand-link",
        type: "flow",
        layer: 1,
        rect: { x: 0, y: 0, w: 1080, h: 1920 },
        bleed: true,
        edges: [{ fromId: "brand-node-a", toId: "brand-node-b" }],
      },
    ],
    actions: [
      { id: "brand-in", kind: "enter", atFrame: 0, durationFrames: 18, easing: "easeOut", easingBezier: MOTION_EASE.snap, targetId: "brand-stage" },
      { id: "brand-camera", kind: "camera", atFrame: 0, durationFrames: 299, easing: "easeInOut", payload: { targetId: "brand-stage", zoom: 1.08, nodeId: "mark", lock: "follow" } },
      { id: "brand-audio-1", kind: "audio", atFrame: 8, durationFrames: 12, payload: { assetId: "sfx-click", volume: 0.5 } },
      { id: "brand-audio-2", kind: "audio", atFrame: 110, durationFrames: 14, payload: { assetId: "sfx-send", volume: 0.55 } },
      { id: "brand-audio-3", kind: "audio", atFrame: 190, durationFrames: 16, payload: { assetId: "sfx-success", volume: 0.6 } },
      { id: "cap-brand-out", kind: "caption", atFrame: 220, durationFrames: 60, payload: { text: "TechShort · 把技术讲清楚" } },
    ],
    narrationIds: [],
    sourceIds: [],
    props: { legend: false },
  };
  const spec = baseSpec("motion-brand-10", "TechShort 品牌 Motion", "一个可编辑的品牌标记，通过绘制、形变、字标错峰和连续收束完成。", 300, "mechanism");
  spec.assets = audioAssets.filter((asset) => ["bgm-calm", "sfx-click", "sfx-send", "sfx-success"].includes(asset.id));
  spec.music = { assetId: "bgm-calm", volume: 0.35, duckTo: 0.1 };
  spec.scenes.push(scene);
  return spec;
}

const output = [
  ["motion-breeze-keys.json", productSpec(), 450],
  ["svg-technical-30.json", technicalSpec(), 900],
  ["motion-brand-10.json", brandSpec(), 300],
] as const;

for (const [file, raw, expected] of output) {
  const parsed = VideoSpecSchema.parse(raw);
  const compiled = (await import("../src/compiler/compile")).compileSpec(parsed);
  if (!compiled.ok) throw new Error(`${file} compile failed: ${compiled.diagnostics.map((item) => item.message).join("\n")}`);
  if (compiled.timeline.durationInFrames !== expected) throw new Error(`${file} expected ${expected} frames, got ${compiled.timeline.durationInFrames}`);
  writeFileSync(resolve("examples", file), `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
  console.log(`wrote examples/${file} (${compiled.timeline.durationInFrames} frames / ${(compiled.timeline.durationInFrames / 30).toFixed(2)}s)`);
}
