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

const baseSpec = (
  id: string,
  topic: string,
  takeaway: string,
  durationFrames: number,
  template: string,
  output: { width: number; height: number } = { width: 1080, height: 1920 },
) => ({
  schemaVersion: "0.3",
  id,
  language: "zh-CN",
  topic,
  audience: "开发者与设计工程师",
  keyQuestion: "如何用节点级 SVG Motion 完成可发布的动效作品？",
  takeaway,
  template,
  output: { width: output.width, height: output.height, fps: 30, format: "mp4" },
  themeId: "clean-dark",
  targetDurationSec: durationFrames / 30,
  bpm: 120,
  beatOffsetSec: 0,
  sources: [],
  assets: [] as Record<string, unknown>[],
  narration: [],
  music: undefined as Record<string, unknown> | undefined,
  captions: { enabled: true, position: output.width > output.height ? "bottom" : "top", maxLines: 2, style: "boxed" },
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
      const x = 116 + col * 84;
      const y = 540 + row * 66;
      keyboardKeys.push(node({
        id: `key-${row}-${col}`,
        type: "rect",
        geometry: { x, y, width: 72, height: 50, rx: 10 },
        style: { fill: "#1d3742", stroke: "#31525d", strokeWidth: 1.5, opacity: 1 },
      }));
      keyboardKeys.push(node({
        id: `key-label-${row}-${col}`,
        type: "text",
        geometry: { x: x + 36, y: y + 33, text: letters[row * 6 + col], fontSize: 22, fontWeight: 600, textAnchor: "middle" },
        style: { fill: "#9fb7c1", stroke: "none", strokeWidth: 1, opacity: 0.95 },
      }));
    }
  }
  const signalPath = "M 360 520 C 540 486 700 466 900 420 C 1050 390 1140 360 1200 340 C 1290 300 1340 400 1380 526";
  const svg = SvgElementSchema.parse({
    id: "product-stage",
    type: "svg",
    layer: 2,
    rect: { x: 0, y: 0, w: 1920, h: 1080 },
    bleed: true,
    viewBox: { x: 0, y: 0, w: 1920, h: 1080 },
    nodes: [
      node({ id: "bg", type: "rect", geometry: { x: 0, y: 0, width: 1920, height: 1080 }, style: { fill: "url(#product-bg)", stroke: "none", strokeWidth: 1, opacity: 1 } }),
      node({ id: "halo", type: "circle", geometry: { cx: 900, cy: 470, r: 460 }, style: { fill: "url(#product-halo)", stroke: "none", strokeWidth: 1, opacity: 0.3 } }),
      node({
        id: "keyboard",
        type: "g",
        children: [
          node({ id: "keyboard-body", type: "rect", geometry: { x: 90, y: 520, width: 540, height: 222, rx: 26 }, style: { fill: "#0f2029", stroke: "#8ee6c6", strokeWidth: 2, opacity: 1 } }),
          ...keyboardKeys,
        ],
      }),
      node({
        id: "chip",
        type: "g",
        children: [
          node({ id: "chip-glow", type: "circle", geometry: { cx: 900, cy: 360, r: 104 }, style: { fill: "url(#product-glow)", stroke: "none", strokeWidth: 1, opacity: 0.2 } }),
          node({ id: "chip-body", type: "rect", geometry: { x: 780, y: 300, width: 240, height: 120, rx: 14 }, style: { fill: "#10242d", stroke: "#ffd166", strokeWidth: 2, opacity: 1 } }),
          node({ id: "chip-pin-a", type: "rect", geometry: { x: 760, y: 320, width: 18, height: 7, rx: 3 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
          node({ id: "chip-pin-b", type: "rect", geometry: { x: 760, y: 348, width: 18, height: 7, rx: 3 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
          node({ id: "chip-pin-c", type: "rect", geometry: { x: 760, y: 376, width: 18, height: 7, rx: 3 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
          node({ id: "chip-pin-d", type: "rect", geometry: { x: 1022, y: 320, width: 18, height: 7, rx: 3 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
          node({ id: "chip-pin-e", type: "rect", geometry: { x: 1022, y: 348, width: 18, height: 7, rx: 3 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
          node({ id: "chip-pin-f", type: "rect", geometry: { x: 1022, y: 376, width: 18, height: 7, rx: 3 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
          node({ id: "chip-name", type: "text", geometry: { x: 900, y: 358, text: "ESP32", fontSize: 30, fontWeight: 700, textAnchor: "middle", letterSpacing: 2 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 1 } }),
          node({ id: "chip-note", type: "text", geometry: { x: 900, y: 394, text: "HID 编码", fontSize: 20, fontWeight: 400, textAnchor: "middle" }, style: { fill: "#9fb7c1", stroke: "none", strokeWidth: 1, opacity: 0.92 } }),
        ],
      }),
      node({
        id: "router",
        type: "g",
        children: [
          node({ id: "router-ring-a", type: "g", transform: { x: 1320, y: 280 }, children: [node({ id: "ring-a-circle", type: "circle", geometry: { cx: 0, cy: 0, r: 92 }, style: { fill: "none", stroke: "#8ee6c6", strokeWidth: 2, opacity: 0.4 } })] }),
          node({ id: "router-ring-b", type: "g", transform: { x: 1320, y: 280 }, children: [node({ id: "ring-b-circle", type: "circle", geometry: { cx: 0, cy: 0, r: 62 }, style: { fill: "none", stroke: "#8ee6c6", strokeWidth: 1.5, opacity: 0.6 } })] }),
          node({ id: "router-body", type: "rect", geometry: { x: 1200, y: 220, width: 240, height: 120, rx: 36 }, style: { fill: "#10242d", stroke: "#8ee6c6", strokeWidth: 2, opacity: 1 } }),
          node({ id: "router-name", type: "text", geometry: { x: 1320, y: 278, text: "Wi-Fi", fontSize: 28, fontWeight: 700, textAnchor: "middle", letterSpacing: 4 }, style: { fill: "#8ee6c6", stroke: "none", strokeWidth: 1, opacity: 1 } }),
          node({ id: "router-note", type: "text", geometry: { x: 1320, y: 312, text: "局域网转发", fontSize: 18, fontWeight: 400, textAnchor: "middle" }, style: { fill: "#9fb7c1", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
        ],
      }),
      node({ id: "focus-area", type: "rect", geometry: { x: 760, y: 320, width: 440, height: 420 }, style: { fill: "none", stroke: "none", strokeWidth: 0, opacity: 0 } }),
      node({ id: "selection-ring", type: "rect", geometry: { x: 1258, y: 516, width: 252, height: 148, rx: 24 }, style: { fill: "none", stroke: "#ffd166", strokeWidth: 2.5, strokeDasharray: "10 6", opacity: 0 } }),
      node({ id: "signal-rail", type: "path", geometry: { d: signalPath }, style: { fill: "none", stroke: "#8ee6c6", strokeWidth: 3, opacity: 0 } }),
      node({ id: "signal-dot", type: "circle", geometry: { cx: 0, cy: 0, r: 14 }, pathMotion: { path: signalPath, orient: false, offset: 0 }, style: { fill: "#ffd166", stroke: "#061417", strokeWidth: 2, opacity: 1 } }),
      node({ id: "brand-strip", type: "rect", geometry: { x: 0, y: 1070, width: 1920, height: 8 }, style: { fill: "url(#product-strip)", stroke: "none", strokeWidth: 1, opacity: 0.9 } }),
    ],
    defs: {
      gradients: [
        { id: "product-bg", type: "linear", x1: 0, y1: 0, x2: 1, y2: 0.8, stops: [{ offset: 0, color: "#071216" }, { offset: 0.6, color: "#0b1f26" }, { offset: 1, color: "#12333a" }] },
        { id: "product-halo", type: "radial", cx: 0.5, cy: 0.5, r: 0.5, stops: [{ offset: 0, color: "#1b5c62" }, { offset: 1, color: "#071216" }] },
        { id: "product-glow", type: "radial", cx: 0.5, cy: 0.5, r: 0.5, stops: [{ offset: 0, color: "#ffd166" }, { offset: 1, color: "#10242d" }] },
        { id: "product-strip", type: "linear", x1: 0, y1: 0, x2: 1, y2: 0, stops: [{ offset: 0, color: "#8ee6c6" }, { offset: 0.5, color: "#ffd166" }, { offset: 1, color: "#ef476f" }] },
      ],
      masks: [],
    },
    tracks: [
      track({ id: "bg-angle", targetId: "product-bg", property: "gradientAngle", keyframes: [{ frame: 0, value: 18, easingBezier: MOTION_EASE.glide }, { frame: 449, value: 96 }] }),
      track({ id: "key-a", targetId: "key-1-2", property: "fill", keyframes: [{ frame: 24, value: "#1d3742" }, { frame: 40, value: "#8ee6c6", easingBezier: MOTION_EASE.emphasis }, { frame: 80, value: "#1d3742" }] }),
      track({ id: "key-b", targetId: "key-2-3", property: "fill", keyframes: [{ frame: 36, value: "#1d3742" }, { frame: 52, value: "#ffd166", easingBezier: MOTION_EASE.emphasis }, { frame: 92, value: "#1d3742" }] }),
      track({ id: "signal-progress", targetId: "signal-dot", property: "pathProgress", keyframes: [{ frame: 96, value: 0, easingBezier: MOTION_EASE.glide }, { frame: 324, value: 1, easing: "easeInOut" }] }),
      track({ id: "signal-opacity", targetId: "signal-dot", property: "opacity", keyframes: [{ frame: 90, value: 0 }, { frame: 106, value: 1 }] }),
      track({ id: "rail-opacity", targetId: "signal-rail", property: "opacity", keyframes: [{ frame: 88, value: 0 }, { frame: 120, value: 0.22 }, { frame: 360, value: 0.14 }] }),
      track({ id: "router-reveal", targetId: "router", property: "opacity", keyframes: [{ frame: 0, value: 0 }, { frame: 104, value: 0 }, { frame: 128, value: 1, easingBezier: MOTION_EASE.glide }] }),
      track({ id: "chip-glow", targetId: "chip-glow", property: "opacity", keyframes: [{ frame: 96, value: 0.12 }, { frame: 128, value: 0.62, easingBezier: MOTION_EASE.emphasis }, { frame: 176, value: 0.2 }] }),
      track({ id: "chip-core", targetId: "chip-body", property: "stroke", keyframes: [{ frame: 96, value: "#ffd166" }, { frame: 128, value: "#ffffff" }, { frame: 176, value: "#ffd166" }] }),
      track(overshootPreset({ id: "ring-a-x", targetId: "router-ring-a", property: "scaleX", start: 224, from: 0.74, to: 1.3, durationFrames: 32, overshoot: 0.08 })),
      track(overshootPreset({ id: "ring-a-y", targetId: "router-ring-a", property: "scaleY", start: 224, from: 0.74, to: 1.3, durationFrames: 32, overshoot: 0.08 })),
      track({ id: "ring-a-fade", targetId: "router-ring-a", property: "opacity", keyframes: [{ frame: 218, value: 0 }, { frame: 238, value: 1 }, { frame: 286, value: 0.3 }] }),
      track(overshootPreset({ id: "ring-b-x", targetId: "router-ring-b", property: "scaleX", start: 236, from: 0.84, to: 1.16, durationFrames: 28, overshoot: 0.1 })),
      track(overshootPreset({ id: "ring-b-y", targetId: "router-ring-b", property: "scaleY", start: 236, from: 0.84, to: 1.16, durationFrames: 28, overshoot: 0.1 })),
      track({ id: "selection-in", targetId: "selection-ring", property: "opacity", keyframes: [{ frame: 236, value: 0 }, { frame: 258, value: 0.92, easingBezier: MOTION_EASE.snap }] }),
      track(overshootPreset({ id: "selection-scale-x", targetId: "selection-ring", property: "scaleX", start: 236, from: 0.88, to: 1, durationFrames: 26, overshoot: 0.06 })),
      track(overshootPreset({ id: "selection-scale-y", targetId: "selection-ring", property: "scaleY", start: 236, from: 0.88, to: 1, durationFrames: 26, overshoot: 0.06 })),
      track({ id: "strip", targetId: "brand-strip", property: "opacity", keyframes: [{ frame: 396, value: 0 }, { frame: 428, value: 0.9 }] }),
    ],
  });
  const device = (id: string, x: number, title: string): Record<string, unknown> => ({
    id,
    type: "node",
    layer: 4,
    rect: { x, y: 530, w: 220, h: 110 },
    title,
    tone: "neutral",
    variant: "card",
  });
  const scene = {
    id: "breeze-flow",
    kind: "product",
    purpose: "按键 → HID 编码 → 局域网 → 选中设备接收",
    durationFrames: 450,
    transitionIn: { type: "cut", durationFrames: 0 },
    focusIds: ["product-stage"],
    contextIds: [],
    elements: [
      svg,
      device("device-a", 1040, "A"),
      device("device-b", 1270, "B"),
      device("device-c", 1500, "C"),
      {
        id: "hid-panel",
        type: "ui",
        layer: 5,
        rect: { x: 660, y: 430, w: 380, h: 200 },
        variant: "app",
        title: "HID 输入",
        synthetic: true,
        initialState: "received",
        states: ["received"],
        cursorLabel: "演示界面",
        rows: [
          { kind: "nav", label: "目标", value: "Device B" },
          { kind: "input", label: "packet", value: "BREEZE 01" },
          { kind: "result", label: "状态", value: "已送达" },
        ],
      },
    ],
    actions: [
      { id: "product-in", kind: "enter", atFrame: 0, durationFrames: 20, easing: "easeOut", easingBezier: MOTION_EASE.glide, targetId: "product-stage" },
      { id: "device-a-in", kind: "enter", atFrame: 190, durationFrames: 14, easing: "easeOut", easingBezier: MOTION_EASE.snap, targetId: "device-a" },
      { id: "device-b-in", kind: "enter", atFrame: 196, durationFrames: 14, easing: "easeOut", easingBezier: MOTION_EASE.snap, targetId: "device-b" },
      { id: "device-c-in", kind: "enter", atFrame: 202, durationFrames: 14, easing: "easeOut", easingBezier: MOTION_EASE.snap, targetId: "device-c" },
      { id: "state-a", kind: "state", atFrame: 210, durationFrames: 0, targetId: "device-a", payload: { from: "idle", to: "待机" } },
      { id: "state-b", kind: "state", atFrame: 210, durationFrames: 0, targetId: "device-b", payload: { from: "idle", to: "待机" } },
      { id: "state-c", kind: "state", atFrame: 210, durationFrames: 0, targetId: "device-c", payload: { from: "idle", to: "待机" } },
      { id: "state-b-received", kind: "state", atFrame: 336, durationFrames: 0, targetId: "device-b", payload: { from: "待机", to: "已接收" } },
      { id: "hid-panel-in", kind: "enter", atFrame: 322, durationFrames: 16, easing: "easeOut", easingBezier: MOTION_EASE.snap, targetId: "hid-panel" },
      { id: "focus-product", kind: "focus", atFrame: 18, durationFrames: 0, payload: { ids: ["product-stage"], mode: "active" } },
      { id: "focus-device-b-wait", kind: "focus", atFrame: 196, durationFrames: 0, payload: { ids: ["device-b"], mode: "context" } },
      { id: "focus-devices-ac", kind: "focus", atFrame: 210, durationFrames: 0, payload: { ids: ["device-a", "device-c"], mode: "context" } },
      { id: "focus-selection", kind: "focus", atFrame: 236, durationFrames: 0, payload: { ids: ["device-b"], mode: "active" } },
      { id: "focus-panel-in", kind: "focus", atFrame: 322, durationFrames: 0, payload: { ids: ["hid-panel"], mode: "context" } },
      { id: "focus-received", kind: "focus", atFrame: 330, durationFrames: 0, payload: { ids: ["device-b", "hid-panel"], mode: "active" } },
      { id: "focus-final", kind: "focus", atFrame: 396, durationFrames: 0, payload: { ids: ["product-stage", "hid-panel"], mode: "active" } },
      {
        id: "product-camera",
        kind: "camera",
        atFrame: 24,
        durationFrames: 320,
        easing: "easeInOut",
        payload: {
          path: [
            { targetId: "product-stage", nodeId: "keyboard", zoom: 1.2 },
            { targetId: "product-stage", nodeId: "chip", zoom: 1.25 },
            { targetId: "product-stage", nodeId: "router", zoom: 1.2 },
            { targetId: "product-stage", nodeId: "focus-area", zoom: 1.12 },
          ],
          pathStepFrames: [78, 78, 80, 84],
          pathEasing: [
            { bezier: MOTION_EASE.glide },
            { bezier: MOTION_EASE.glide },
            { bezier: MOTION_EASE.glide },
            { bezier: MOTION_EASE.glide },
          ],
        },
      },
      { id: "audio-key", kind: "audio", atFrame: 32, durationFrames: 10, payload: { assetId: "sfx-click", volume: 0.55 } },
      { id: "audio-encode", kind: "audio", atFrame: 104, durationFrames: 14, payload: { assetId: "sfx-send", volume: 0.5 } },
      { id: "audio-forward", kind: "audio", atFrame: 236, durationFrames: 14, payload: { assetId: "sfx-send", volume: 0.5 } },
      { id: "audio-arrive", kind: "audio", atFrame: 336, durationFrames: 14, payload: { assetId: "sfx-arrive", volume: 0.6 } },
      { id: "audio-success", kind: "audio", atFrame: 380, durationFrames: 16, payload: { assetId: "sfx-success", volume: 0.5 } },
      { id: "cap-product-1", kind: "caption", atFrame: 8, durationFrames: 74, payload: { text: "BREEZE KEYS · 一次输入，只发送给选中的设备" } },
      { id: "cap-product-2", kind: "caption", atFrame: 96, durationFrames: 78, payload: { text: "ESP32 把按键编码成 HID 报文" } },
      { id: "cap-product-3", kind: "caption", atFrame: 182, durationFrames: 64, payload: { text: "目标列表出现：A / B / C 均为待机" } },
      { id: "cap-product-4", kind: "caption", atFrame: 248, durationFrames: 74, payload: { text: "选中 Device B，只向它发送 HID 输入" } },
      { id: "cap-product-5", kind: "caption", atFrame: 330, durationFrames: 64, payload: { text: "Device B 已接收；A / C 没有收到输入" } },
      { id: "cap-product-6", kind: "caption", atFrame: 398, durationFrames: 52, payload: { text: "BREEZE KEYS · 一次输入，一个目标" } },
    ],
    narrationIds: [],
    sourceIds: [],
    props: {},
  };

  const spec = baseSpec("motion-breeze-keys", "BreezeKeys 单目标 HID 链路（概念演示）", "从按键到选中设备，只有一次 HID 输入与一个接收目标。", 450, "product", { width: 1920, height: 1080 });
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
    // 1.12 keeps the cards legible on 9:16 without sliding the device row under
    // the caption band; the signal path still carries the focus.
    if (action.id === "network-camera-router") action.payload = { targetId: "router", zoom: 1.12 };
    if (action.id === "network-camera-net") action.payload = { targetId: "network-stage", zoom: 1.12 };
  }
  // Match the previous scene's exit zoom (1.2) on entry so the fade/slide seam
  // does not pop by 16.7%; the logo scene also pulls back to 1.0 before the cut.
  for (const action of spec.scenes[0].actions) {
    if (action.id === "logo-build-camera-back") {
      // End the logo scene at 1:1 so the fade/slide seam into the network scene
      // has no 16.7% zoom pop; the mark still gets its close-up earlier.
      action.payload = { targetId: "icon-stage", zoom: 1.0 };
      action.atFrame = 200;
      action.durationFrames = 60;
    }
    if (action.id === "logo-build-camera-close") {
      // 2.2× on a morphing mark outran the keyframed follow and cropped the
      // outline at some frames; 1.9× keeps the subject inside the frame.
      action.payload = { targetId: "icon-stage", nodeId: "mark", zoom: 1.9 };
    }
  }
  // Extra tracking samples keep the close-up anchored to the morphing mark.
  for (const at of [180]) {
    spec.scenes[0].actions.push({ id: `logo-track-${at}`, kind: "camera", atFrame: at, durationFrames: 20, easing: "easeInOut", payload: { targetId: "icon-stage", nodeId: "mark", zoom: 1.9 } });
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
      if (["device-a", "device-b", "device-c"].includes(element.id)) element.rect.y = 1215;
    }
  }
  // Node secondary labels are 10.4px at 375px, below the readable floor; the
  // meaning already lives in the caption, so drop the sub-lines instead of
  // shipping important text that small.
  for (const scene of spec.scenes) {
    for (const element of scene.elements) {
      if (element.type === "node") delete element.subtitle;
    }
  }
  // Lower band strip: move it below the label cards so it no longer touches
  // their bottom edge.
  const compositeStage = spec.scenes[2].elements.find((element: any) => element.type === "svg");
  const shiftBand = (list: any[]): void => {
    for (const item of list) {
      if (item.id === "band-rect-2" && item.geometry) item.geometry.y = Number(item.geometry.y ?? 0) + 60;
      if (item.children) shiftBand(item.children);
    }
  };
  shiftBand(compositeStage.nodes);
  // The morph shape ends at 188; delay the existing wordmark/subtitle reveals
  // slightly so type never sits under the shape.
  const logoStage = spec.scenes[0].elements.find((element: any) => element.type === "svg");
  for (const track of logoStage.tracks) {
    if (track.id === "word-in") {
      track.keyframes = [{ frame: 190, value: 0, easing: "easeInOut" }, { frame: 226, value: 1, easing: "easeInOut" }];
    }
    if (track.id === "sub-in") {
      track.keyframes = [{ frame: 206, value: 0, easing: "easeInOut" }, { frame: 244, value: 0.8, easing: "easeInOut" }];
    }
  }
  spec.scenes[2].actions.push(
    { id: "cap-technical-outro", kind: "caption", atFrame: 252, durationFrames: 64, payload: { text: "从路径到系统：同一份 VideoSpec 可重开继续编辑" } },
    { id: "focus-technical-outro", kind: "focus", atFrame: 276, durationFrames: 0, payload: { ids: ["composite-stage", "label-left"], mode: "active" } },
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
    rect: { x: 0, y: 0, w: 1920, h: 1080 },
    bleed: true,
    viewBox: { x: 0, y: 0, w: 1920, h: 1080 },
    nodes: [
      node({ id: "brand-bg", type: "rect", geometry: { x: 0, y: 0, width: 1920, height: 1080 }, style: { fill: "url(#brand-bg)", stroke: "none", strokeWidth: 1, opacity: 1 } }),
      node({ id: "brand-halo", type: "circle", geometry: { cx: 520, cy: 540, r: 400 }, style: { fill: "url(#brand-halo)", stroke: "none", strokeWidth: 1, opacity: 0.35 } }),
      node({
        id: "orbit",
        type: "g",
        transform: { x: 520, y: 540, rotation: -18 },
        children: [
          node({ id: "orbit-a", type: "ellipse", geometry: { cx: 0, cy: 0, rx: 300, ry: 165 }, style: { fill: "none", stroke: "#8ee6c6", strokeWidth: 2, opacity: 0.35 } }),
          node({ id: "orbit-b", type: "ellipse", geometry: { cx: 0, cy: 0, rx: 240, ry: 240 }, style: { fill: "none", stroke: "#ffd166", strokeWidth: 1.5, opacity: 0.26 } }),
        ],
      }),
      node({
        id: "mark",
        type: "g",
        transform: { x: 376, y: 396, scaleX: 1.2, scaleY: 1.2, rotation: 0 },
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
      node({ id: "brand-title", type: "text", geometry: { x: 1040, y: 560, text: "TECHSHORT", fontSize: 76, fontWeight: 700, textAnchor: "start", letterSpacing: 8 }, style: { fill: "#f3f5f7", stroke: "none", strokeWidth: 1, opacity: 1 } }),
      node({
        id: "letters",
        type: "g",
        children: (["T", "E", "C", "H", "S", "H", "O", "R", "T"] as const).map((letter, index) => node({
          id: `brand-letter-${index}`,
          type: "text",
          geometry: { x: 1040 + index * 56, y: 560, text: letter, fontSize: 74, fontWeight: 700, textAnchor: "middle" },
          style: { fill: "#f3f5f7", stroke: "none", strokeWidth: 1, opacity: 0 },
        })),
      }),
      node({ id: "brand-tagline", type: "text", geometry: { x: 1044, y: 622, text: "BUILD · EXPLAIN · SHIP", fontSize: 24, fontWeight: 500, textAnchor: "start", letterSpacing: 6 }, style: { fill: "#8ee6c6", stroke: "none", strokeWidth: 1, opacity: 0 } }),
      node({ id: "brand-rule", type: "rect", geometry: { x: 1044, y: 662, width: 440, height: 3, rx: 1.5 }, style: { fill: "#ffd166", stroke: "none", strokeWidth: 1, opacity: 0 } }),
    ],
    defs: {
      gradients: [
        { id: "brand-bg", type: "linear", x1: 0, y1: 0, x2: 0.85, y2: 1, stops: [{ offset: 0, color: "#071216" }, { offset: 0.55, color: "#0a2028" }, { offset: 1, color: "#163e44" }] },
        { id: "brand-halo", type: "radial", cx: 0.5, cy: 0.5, r: 0.5, stops: [{ offset: 0, color: "#8ee6c6" }, { offset: 1, color: "#071216" }] },
        { id: "brand-core", type: "linear", x1: 0, y1: 0, x2: 1, y2: 1, stops: [{ offset: 0, color: "#8ee6c6" }, { offset: 1, color: "#ffd166" }] },
      ],
      masks: [],
    },
    tracks: [
      track(risePreset({ id: "brand-bg-angle", targetId: "brand-bg", property: "gradientAngle", start: 0, from: 10, to: 54, durationFrames: 299 })),
      track({ id: "brand-halo", targetId: "brand-halo", property: "opacity", keyframes: [{ frame: 0, value: 0 }, { frame: 40, value: 0.45 }] }),
      track(risePreset({ id: "mark-rot", targetId: "mark", property: "rotation", start: 0, from: -10, to: 0, durationFrames: 60, bezier: MOTION_EASE.glide })),
      track(risePreset({ id: "mark-scale-x", targetId: "mark", property: "scaleX", start: 0, from: 0.86, to: 1.2, durationFrames: 34, bezier: MOTION_EASE.emphasis })),
      track(risePreset({ id: "mark-scale-y", targetId: "mark", property: "scaleY", start: 0, from: 0.86, to: 1.2, durationFrames: 34, bezier: MOTION_EASE.emphasis })),
      track({ id: "mark-draw", targetId: "mark-path", property: "trimEnd", keyframes: [{ frame: 12, value: 0, easing: "linear" }, { frame: 80, value: 1, easingBezier: MOTION_EASE.glide }] }),
      track({ id: "mark-morph", targetId: "mark-path", property: "morphProgress", keyframes: [{ frame: 110, value: 0, easingBezier: MOTION_EASE.glide }, { frame: 188, value: 1, easingBezier: MOTION_EASE.emphasis }] }),
      track({ id: "mark-fill", targetId: "mark-path", property: "fill", keyframes: [{ frame: 174, value: "none" }, { frame: 212, value: "#8ee6c6" }] }),
      track({ id: "mark-core", targetId: "mark-core", property: "opacity", keyframes: [{ frame: 184, value: 0 }, { frame: 218, value: 1, easingBezier: MOTION_EASE.emphasis }] }),
      track({ id: "orbit-rot", targetId: "orbit", property: "rotation", keyframes: [{ frame: 0, value: -22 }, { frame: 299, value: 4, easingBezier: MOTION_EASE.glide }] }),
      track({ id: "orbit-a-scale", targetId: "orbit-a", property: "scaleX", keyframes: [{ frame: 0, value: 0.7 }, { frame: 60, value: 1, easingBezier: MOTION_EASE.glide }] }),
      track({ id: "orbit-b-scale", targetId: "orbit-b", property: "scaleY", keyframes: [{ frame: 20, value: 0.7 }, { frame: 80, value: 1, easingBezier: MOTION_EASE.glide }] }),
      ...staggerPreset({ targets: Array.from({ length: 9 }, (_, index) => `brand-letter-${index}`), idPrefix: "letter-in", property: "opacity", start: 150, from: 0, to: 1, durationFrames: 22, staggerFrames: 6, bezier: MOTION_EASE.glide }),
      ...staggerPreset({ targets: Array.from({ length: 9 }, (_, index) => `brand-letter-${index}`), idPrefix: "letter-rise", property: "y", start: 150, from: 22, to: 0, durationFrames: 26, staggerFrames: 6, bezier: MOTION_EASE.glide }),
      track({ id: "brand-title-out", targetId: "brand-title", property: "opacity", keyframes: [{ frame: 0, value: 0 }, { frame: 145, value: 0 }] }),
      track({ id: "tagline", targetId: "brand-tagline", property: "opacity", keyframes: [{ frame: 210, value: 0 }, { frame: 238, value: 1 }] }),
      track({ id: "tagline-space", targetId: "brand-tagline", property: "letterSpacing", keyframes: [{ frame: 210, value: 14 }, { frame: 248, value: 6 }] }),
      track({ id: "rule", targetId: "brand-rule", property: "opacity", keyframes: [{ frame: 222, value: 0 }, { frame: 244, value: 1 }] }),
      track({ id: "rule-scale", targetId: "brand-rule", property: "scaleX", keyframes: [{ frame: 222, value: 0.2 }, { frame: 252, value: 1, easingBezier: MOTION_EASE.glide }] }),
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
        rect: { x: 1040, y: 716, w: 380, h: 110 },
        title: "VECTOR",
        tone: "neutral",
        variant: "pill",
      },
      {
        id: "brand-node-b",
        type: "node",
        layer: 4,
        rect: { x: 1440, y: 716, w: 380, h: 110 },
        title: "MOTION",
        tone: "accent",
        variant: "pill",
      },
      {
        id: "brand-link",
        type: "flow",
        layer: 3,
        rect: { x: 0, y: 0, w: 1920, h: 1080 },
        bleed: true,
        edges: [{ fromId: "brand-node-a", toId: "brand-node-b" }],
      },
    ],
    actions: [
      { id: "brand-in", kind: "enter", atFrame: 0, durationFrames: 18, easing: "easeOut", easingBezier: MOTION_EASE.glide, targetId: "brand-stage" },
      { id: "brand-audio-1", kind: "audio", atFrame: 8, durationFrames: 12, payload: { assetId: "sfx-click", volume: 0.5 } },
      { id: "brand-audio-2", kind: "audio", atFrame: 110, durationFrames: 14, payload: { assetId: "sfx-send", volume: 0.55 } },
      { id: "brand-audio-3", kind: "audio", atFrame: 190, durationFrames: 16, payload: { assetId: "sfx-success", volume: 0.6 } },
      { id: "cap-brand-out", kind: "caption", atFrame: 220, durationFrames: 60, payload: { text: "TechShort · 把技术讲清楚" } },
    ],
    narrationIds: [],
    sourceIds: [],
    props: { legend: false },
  };
  const spec = baseSpec("motion-brand-10", "TechShort 品牌 Motion", "一个可编辑的品牌标记，通过绘制、形变、字标错峰和连续收束完成。", 300, "mechanism", { width: 1920, height: 1080 });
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
