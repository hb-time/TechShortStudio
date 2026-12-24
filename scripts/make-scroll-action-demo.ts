/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Dedicated scroll-Action visual fixture: a UI list whose content scrolls by a
 * real `scroll` action. Run: npx tsx scripts/make-scroll-action-demo.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { VideoSpecSchema } from "../src/schema/spec";

const product = JSON.parse(readFileSync(resolve("examples/product-demo.json"), "utf8"));
const scene = JSON.parse(JSON.stringify(product.scenes.find((item: any) => item.id === "pain")));
scene.id = "scroll-scene";
scene.durationFrames = 90;
scene.narrationIds = [];
scene.sourceIds = [];
scene.actions = [
  {
    id: "scroll-list",
    kind: "scroll",
    targetId: "app",
    atFrame: 20,
    durationFrames: 20,
    easing: "easeInOut",
    payload: { offset: 240 },
  },
];

const spec = VideoSpecSchema.parse({
  schemaVersion: "0.3",
  id: "scroll-action-demo",
  language: "zh-CN",
  topic: "UI scroll Action 回归",
  audience: "Studio 回归测试",
  keyQuestion: "scroll Action 是否真实驱动 UI 内容位移？",
  takeaway: "scroll offset 按帧进度插值并可见。",
  template: "product",
  output: { width: 1080, height: 1920, fps: 30, format: "mp4" },
  themeId: "clean-light",
  targetDurationSec: 3,
  bpm: 120,
  beatOffsetSec: 0,
  sources: [],
  assets: [],
  narration: [],
  captions: { enabled: false, position: "bottom", maxLines: 2, style: "boxed" },
  scenes: [scene],
});
writeFileSync(resolve("examples/scroll-action-demo.json"), `${JSON.stringify(spec, null, 2)}\n`, "utf8");
console.log("wrote examples/scroll-action-demo.json (90 frames, scroll offset 240)");
