/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Builds the 25.7s three-scene SVG feature used for the stable-release visual
 * deliverable. It reuses the three real demos, adds scene transitions, captions,
 * focus actions and cubic-bezier curves; the resulting project is then opened,
 * edited, saved and rendered through the Studio UI in studio/e2e/svgFeature.e2e.ts.
 *
 * Run: npx tsx scripts/make-svg-feature.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { VideoSpecSchema } from "../src/schema/spec";

type Any = Record<string, any>;

const read = (file: string): Any => JSON.parse(readFileSync(resolve("examples", file), "utf8"));
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const demoA = read("svg-demo-a-icon.json");
const demoB = read("svg-demo-b-network.json");
const demoC = read("svg-demo-c-composite.json");

const sceneA = clone(demoA.scenes[0]);
const sceneB = clone(demoB.scenes[0]);
const sceneC = clone(demoC.scenes[0]);

sceneA.durationFrames = 270;
sceneB.durationFrames = 260;
sceneC.durationFrames = 240;
sceneB.transitionIn = { type: "fade", durationFrames: 12 };
sceneC.transitionIn = { type: "slide", durationFrames: 14 };

const captions: { scene: Any; frames: [number, number, number] }[] = [
  { scene: sceneA, frames: [15, 92, 178] },
  { scene: sceneB, frames: [12, 88, 166] },
  { scene: sceneC, frames: [12, 82, 158] },
];
const captionText: Record<string, string[]> = {
  "logo-build": ["描边先画出轮廓", "路径代码变形为品牌标记", "颜色与曲线一起收束成 Logo"],
  network: ["键盘信号沿真实曲线出发", "芯片与路由器逐个响应", "信号抵达三台设备并回传状态"],
  composite: ["多层图形分组后独立运动", "遮罩按进度改变形状", "相机跟随主视觉收束全片"],
};

const focusTargets: Record<string, { early: string; mid: string; late: string }> = {
  "logo-build": { early: "icon-stage", mid: "label-right", late: "icon-stage" },
  network: { early: "network-stage", mid: "chip", late: "network-stage" },
  composite: { early: "composite-stage", mid: "label-left", late: "composite-stage" },
};

for (const scene of [sceneA, sceneB, sceneC]) {
  // Action ids are global; prefix original demo action ids per scene.
  scene.actions = scene.actions.map((action: Any) => ({ ...action, id: `${scene.id}-${action.id}` }));
  if (scene.id === "network") {
    // The network scene already has five real nodes and the `cables` flow; the
    // two demo pills would collide with devices and captions, so drop them.
    scene.elements = scene.elements.filter((element: Any) => !["label-left", "label-right", "label-link"].includes(element.id));
    const existing = new Set(scene.elements.map((element: Any) => element.id));
    scene.contextIds = (scene.contextIds ?? []).filter((id: string) => existing.has(id));
  } else {
    const labelY = scene.id === "logo-build" ? 950 : 860;
    for (const element of scene.elements) {
      if (element.id === "label-left" || element.id === "label-right") element.rect.y = labelY;
    }
  }
  for (const element of scene.elements) {
    if (element.type !== "svg") continue;
    element.tracks = element.tracks
      .map((track: Any) => ({ ...track, keyframes: track.keyframes.filter((key: Any) => key.frame < scene.durationFrames) }))
      .filter((track: Any) => track.keyframes.length > 0);
  }
  const texts = captionText[scene.id]!;
  captions.find((entry) => entry.scene === scene)!.frames.forEach((frame, index) => {
    scene.actions.push({
      id: `cap-${scene.id}-${index + 1}`,
      kind: "caption",
      atFrame: frame,
      durationFrames: index === 2 ? 58 : 64,
      easing: "linear",
      payload: { text: texts[index] },
    });
  });
  const focus = focusTargets[scene.id]!;
  scene.actions.push(
    { id: `focus-${scene.id}-early`, kind: "focus", atFrame: 28, durationFrames: 0, payload: { ids: [focus.early], mode: "active" } },
    { id: `focus-${scene.id}-mid`, kind: "focus", atFrame: 118, durationFrames: 0, payload: { ids: [focus.mid], mode: "context" } },
    { id: `focus-${scene.id}-late`, kind: "focus", atFrame: scene.durationFrames - 34, durationFrames: 0, payload: { ids: [focus.late], mode: "active" } },
    {
      id: `audio-${scene.id}`,
      kind: "audio",
      atFrame: 72,
      durationFrames: scene.id === "network" ? 18 : 12,
      payload: { assetId: scene.id === "network" ? "sfx-send" : scene.id === "composite" ? "sfx-arrive" : "sfx-click", volume: 0.5 },
    },
  );
  // A real cubic-bezier on the first rotation/scale keyframe of each scene.
  for (const element of scene.elements) {
    if (element.type !== "svg") continue;
    for (const track of element.tracks) {
      if (!["rotation", "scaleX", "scaleY", "x", "y"].includes(track.property)) continue;
      const keyframe = track.keyframes[1] ?? track.keyframes[0];
      if (keyframe && !keyframe.spring) {
        keyframe.easing = "easeInOut";
        keyframe.easingBezier = [0.16, 1, 0.3, 1];
        break;
      }
    }
    break;
  }
}

const totalFrames = sceneA.durationFrames + sceneB.durationFrames + sceneC.durationFrames;
const transitionOverlap = 12 + 14;
const compiledFrames = totalFrames - transitionOverlap;
const feature: Any = {
  schemaVersion: "0.3",
  id: "svg-feature-film",
  language: "zh-CN",
  topic: "节点级 SVG Motion：从描边到网络信号",
  audience: "开发者、设计工程师与视频创作者",
  keyQuestion: "能否用同一套帧驱动 SVG 工作台完成一支可发布的完整技术短片？",
  takeaway: "同一 VideoSpec 可重开编辑，并由 Player、队列与 CLI 渲染出可复现的成片。",
  template: "mechanism",
  output: { width: 1080, height: 1920, fps: 30, format: "mp4" },
  themeId: "clean-dark",
  targetDurationSec: compiledFrames / 30,
  bpm: 120,
  beatOffsetSec: 0,
  sources: [],
  assets: [
    ...demoA.assets,
    { id: "bgm-calm", localPath: "assets/audio/bgm-calm-120.mp3", type: "audio", license: "CC0-1.0", attribution: "TechShort Engine 自研合成音乐（无第三方采样）", synthetic: true },
    { id: "sfx-click", localPath: "assets/audio/click.mp3", type: "audio", license: "CC0-1.0", attribution: "TechShort Engine 合成音效", synthetic: true },
    { id: "sfx-send", localPath: "assets/audio/send.mp3", type: "audio", license: "CC0-1.0", attribution: "TechShort Engine 合成音效", synthetic: true },
    { id: "sfx-arrive", localPath: "assets/audio/arrive.mp3", type: "audio", license: "CC0-1.0", attribution: "TechShort Engine 合成音效", synthetic: true },
  ],
  narration: [],
  music: { assetId: "bgm-calm", volume: 0.35, duckTo: 0.1 },
  captions: { enabled: true, position: "top", maxLines: 2, style: "boxed" },
  scenes: [sceneA, sceneB, sceneC],
};

const parsed = VideoSpecSchema.parse(feature);
writeFileSync(resolve("examples/svg-feature-film.json"), `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
console.log(`wrote examples/svg-feature-film.json (${parsed.scenes.length} scenes, ${totalFrames} frames, ${(totalFrames / 30).toFixed(2)}s)`);
