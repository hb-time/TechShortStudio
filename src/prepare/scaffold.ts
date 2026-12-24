import { VideoSpecSchema, type VideoSpec } from "../schema/spec";
import { SCHEMA_VERSION, type Template, type ThemeId } from "../schema/common";

export interface ScaffoldOptions {
  template: Template;
  id: string;
  topic?: string;
  themeId?: ThemeId;
}

type Element = Record<string, unknown>;

const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

function text(id: string, role: string, content: string, y: number, h = 100, w = 816): Element {
  return { id, type: "text", layer: 4, role, content, align: "left", rect: rect(132, y, w, h) };
}

function node(
  id: string,
  title: string,
  subtitle: string,
  y: number,
  tone = "neutral",
): Element {
  return {
    id,
    type: "node",
    layer: 3,
    tone,
    variant: "card",
    title,
    subtitle,
    rect: rect(132, y, 816, 140),
  };
}

function flowScene(
  sceneId: string,
  purpose: string,
  durationFrames: number,
  title: string,
  nodes: Element[],
  edges: { fromId: string; toId: string }[],
  actions: Record<string, unknown>[],
  focusIds: string[],
  contextIds: string[],
): Record<string, unknown> {
  return {
    id: sceneId,
    kind: "mechanism",
    purpose,
    durationFrames,
    transitionIn: { type: "cut", durationFrames: 0 },
    focusIds,
    contextIds,
    elements: [
      text("title", "headline", title, 170),
      { id: "flow-main", type: "flow", layer: 1, bleed: true, rect: rect(0, 0, 1080, 1920), edges },
      ...nodes,
    ],
    actions,
    props: { legend: false },
  };
}

/**
 * Minimal, validating spec scaffold for a template. Every returned spec is
 * compiled by the CLI before writing, so `npm run new` never emits a broken
 * starting point.
 */
export function scaffoldSpec(options: ScaffoldOptions): VideoSpec {
  const { template, id } = options;
  const topic = options.topic ?? "示例主题";
  const themeId = options.themeId ?? "clean-light";
  const fps = 30;

  let scenes: Record<string, unknown>[];
  let targetDurationSec = 10;

  if (template === "mechanism") {
    scenes = [
      flowScene(
        "overview",
        "先给出整体链路",
        150,
        "从请求到响应",
        [
          node("client", "客户端", "发起请求", 360),
          node("server", "服务器", "处理请求", 600),
        ],
        [{ fromId: "client", toId: "server" }],
        [
          {
            id: "flow-1",
            kind: "flow",
            targetId: "flow-main",
            atFrame: 20,
            durationFrames: 30,
            payload: { fromNodeId: "client", toNodeId: "server" },
          },
          {
            id: "server-state",
            kind: "state",
            targetId: "server",
            atFrame: 50,
            durationFrames: 0,
            payload: { from: "idle", to: "已响应" },
          },
        ],
        ["client"],
        ["title", "flow-main", "server"],
      ),
      flowScene(
        "conclusion",
        "回扣结论",
        150,
        "记住这条链路",
        [
          node("req", "请求先到服务器", "GET /items", 360, "accent"),
          node("res", "响应再更新界面", "200 OK", 600, "success"),
          text("takeaway", "title", "在这里写一句结论", 860, 160),
        ],
        [{ fromId: "req", toId: "res" }],
        [
          {
            id: "flow-2",
            kind: "flow",
            targetId: "flow-main",
            atFrame: 10,
            durationFrames: 30,
            payload: { fromNodeId: "req", toNodeId: "res" },
          },
        ],
        ["takeaway"],
        ["title", "flow-main", "req", "res"],
      ),
    ];
    targetDurationSec = 10;
  } else if (template === "comparison") {
    scenes = [
      {
        id: "compare",
        kind: "comparison",
        purpose: "同条件比较两种方案",
        durationFrames: 300,
        transitionIn: { type: "cut", durationFrames: 0 },
        focusIds: ["cmp"],
        contextIds: ["title"],
        elements: [
          text("title", "headline", "方案 A 还是方案 B？", 170),
          {
            id: "cmp",
            type: "compare",
            layer: 2,
            rect: rect(132, 360, 816, 620),
            unit: "ms",
            scaleMax: 100,
            synthetic: true,
            optionA: { label: "方案 A", value: 42, detail: "同一任务下的耗时" },
            optionB: { label: "方案 B", value: 68, detail: "同一任务、同一单位" },
            verdict: "把演示数据换成你的测量值。",
          },
        ],
        actions: [],
        props: { emphasizeScale: true },
      },
    ];
  } else if (template === "code") {
    scenes = [
      {
        id: "code",
        kind: "code",
        purpose: "展示一段代码并解释它做了什么",
        durationFrames: 300,
        transitionIn: { type: "cut", durationFrames: 0 },
        focusIds: ["code-main"],
        contextIds: ["title"],
        elements: [
          text("title", "headline", "先看这段代码", 170),
          {
            id: "code-main",
            type: "code",
            layer: 2,
            rect: rect(132, 360, 816, 560),
            filename: "demo.ts",
            language: "ts",
            executionMode: "none",
            lines: [
              { text: "const items = [1, 2, 3];", tone: "neutral" },
              { text: "const total = items.length;", tone: "accent" },
            ],
          },
        ],
        actions: [],
        props: { showVariables: true },
      },
    ];
  } else if (template === "product") {
    scenes = [
      {
        id: "demo",
        kind: "product",
        purpose: "展示一个操作及其界面反馈",
        durationFrames: 300,
        transitionIn: { type: "cut", durationFrames: 0 },
        focusIds: ["app"],
        contextIds: ["title"],
        elements: [
          text("title", "headline", "一个操作，一步反馈", 170),
          {
            id: "app",
            type: "ui",
            layer: 3,
            rect: rect(132, 360, 816, 620),
            variant: "app",
            title: "示例面板",
            synthetic: true,
            initialState: "idle",
            states: ["idle", "done"],
            rows: [
              { kind: "nav", label: "示例面板", value: "演示" },
              { kind: "input", label: "输入内容", value: "输入…" },
              { kind: "button", label: "提交" },
              { kind: "item", label: "条目一", value: "待处理" },
              { kind: "result", label: "完成", value: "已完成", appearAtState: "done" },
            ],
          },
        ],
        actions: [],
        props: { showCursor: true },
      },
    ];
  } else {
    scenes = [
      {
        id: "chart",
        kind: "data",
        purpose: "给出数据问题与基线",
        durationFrames: 300,
        transitionIn: { type: "cut", durationFrames: 0 },
        focusIds: ["chart-main"],
        contextIds: ["title"],
        elements: [
          text("title", "headline", "数据说明了什么", 170),
          {
            id: "chart-main",
            type: "chart",
            layer: 2,
            rect: rect(132, 360, 816, 560),
            chartType: "bar",
            unit: "秒",
            axisMax: 100,
            synthetic: true,
            sourceNote: "演示数据（合成）：替换为你的测量值",
            categories: [
              { label: "A", value: 40 },
              { label: "B", value: 65 },
              { label: "C", value: 25 },
            ],
          },
        ],
        actions: [],
        props: { showSource: true },
      },
    ];
  }

  return VideoSpecSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    id,
    language: "zh-CN",
    topic,
    audience: "开发者",
    keyQuestion: "这个示例想说明什么？",
    takeaway: "把这句话替换成一句可复述的结论。",
    template,
    output: { width: 1080, height: 1920, fps, format: "mp4" },
    themeId,
    targetDurationSec,
    bpm: 120,
    beatOffsetSec: 0,
    sources: [],
    assets: [],
    narration: [],
    captions: { enabled: true, position: "bottom", maxLines: 2, style: "boxed" },
    scenes,
  });
}
