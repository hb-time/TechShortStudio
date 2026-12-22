# 模板扩展指南

引擎把「内容 → 编译 → 渲染」分开：模板只负责一幕的构图与结构，数据来自 JSON，时间来自编译后的 Timeline。

## 1. 模板在哪几处出现

新增一个 `kind` 要同步四处：

1. `src/schema/common.ts` 的 `TemplateSchema`（数据契约）。
2. `src/compiler/templateRules.ts` 的 `TemplatePropsSchemas`（strict props）与 `validateTemplateScene`（结构规则）。
3. `src/templates/<name>.tsx` + `src/templates/index.ts` 注册。
4. `examples/<name>.json` fixture 与 `tests/` 用例。

缺任何一处，`npm run validate` 或 `npm test` 都会失败。

## 2. 最小模板

```tsx
// src/templates/terminal.tsx
import type { SceneContext } from "../engine/types";
import { renderElements } from "../engine/elements";

export function TerminalTemplate({ ctx }: { ctx: SceneContext }) {
  return <>{renderElements(ctx)}</>;
}
```

注册：

```ts
// src/templates/index.ts
export const TEMPLATE_COMPONENTS: Record<Template, (props: { ctx: SceneContext }) => React.ReactNode> = {
  // …
  terminal: TerminalTemplate,
};
```

`renderElements` 会按 `layer` 排序并交给 `ElementRenderer`；焦点状态、位置动画、显隐都由引擎处理，模板不要自己重复实现。

## 3. 结构规则与 props

```ts
// templateRules.ts
terminal: z.object({ prompt: z.string().default("$") }).strict(),

// validateTemplateScene 的 switch
case "terminal": {
  if (count("code") < 1) error("terminal 场景至少需要一个 code 元素");
  break;
}
```

- props 使用 `.strict()`：写错字段会报 `TEMPLATE_PROPS`，而不是被静默忽略。
- 规则检查「这一幕是否能表达该模板」：缺关键元素就报错，提示信息要可执行。
- 模板专属装饰必须来自数据（例如 compare 的 unit、chart 的 sourceNote），不能是装饰性 HUD。

## 4. 写一个场景

```json
{
  "id": "route-detail",
  "kind": "mechanism",
  "purpose": "请求命中路由",
  "durationFrames": 120,
  "transitionIn": { "type": "fade", "durationFrames": 6 },
  "focusIds": ["server"],
  "contextIds": ["title", "flow-main", "route"],
  "elements": [
    { "id": "title", "type": "text", "role": "headline", "content": "按路由分发", "rect": { "x": 72, "y": 170, "w": 828, "h": 110 } },
    { "id": "flow-main", "type": "flow", "bleed": true, "rect": { "x": 0, "y": 0, "w": 1080, "h": 1920 }, "edges": [{ "fromId": "server", "toId": "route" }] },
    { "id": "server", "type": "node", "title": "服务器", "rect": { "x": 72, "y": 380, "w": 828, "h": 150 } },
    { "id": "route", "type": "node", "title": "/users", "rect": { "x": 72, "y": 660, "w": 828, "h": 150 } }
  ],
  "actions": [
    { "id": "flow-1", "kind": "flow", "targetId": "flow-main", "atFrame": 20, "durationFrames": 30, "payload": { "fromNodeId": "server", "toNodeId": "route" } },
    { "id": "state-1", "kind": "state", "targetId": "route", "atFrame": 50, "durationFrames": 0, "payload": { "from": "idle", "to": "命中" } }
  ]
}
```

要点：

- 先列元素，再列动作；`targetId` 必须在同一场景内存在。
- 动作帧是场景相对帧，且必须落在 `[0, durationFrames)`。
- `state` 的 `from` 必须等于当前状态（初始 `badge` / `initialState` / `"idle"`）。
- 节点状态不能早于 flow 到达帧。
- 同一目标同一类动作不能时间重叠（除非语义允许，如多次 `state` 顺序链）。

## 5. 新增原语

1. 在 `src/schema/elements.ts` 添加 Zod 分支与类型。
2. 在 `src/engine/ElementRenderer.tsx` 的 switch 中渲染。
3. 在 `src/primitives/` 实现组件；读取 `ctx.frame`、`ctx.scene.actions`、`ctx.theme`，不要读取墙钟或随机数。
4. 需要动画数学时放到纯函数模块（如 `actionMath.ts` / `flow.ts`）并写单测。
5. 增加一个 fixture 元素与一个非法用例（越界、类型不符等）。

## 6. 主题与布局

- 颜色、字号、间距、圆角、线宽、动效帧数都放在 `src/theme/themes.ts`，不要在组件里写死新颜色。
- 使用 `ctx.scale`（1080 短边基准）缩放字号与间距。
- 使用 `safeAreaRect` / `captionRect` 做布局；非 `bleed` 元素必须落在安全区。
- 9:16 与 16:9 是独立排版：不要用横屏裁切成竖屏。

## 7. 测试清单

新增模板/原语至少覆盖：

- 合法 fixture 编译成功且 0 警告；
- 非法 JSON 被拒绝（缺元素、未知 kind、重复 id、越界帧）；
- 关键纯函数（区间、进度、路径）单测；
- 至少一张关键帧人工检查（hook / core / conclusion）；
- `npm run typecheck && npm run lint && npm test` 全绿。

## 8. 不要做

- 在渲染组件里使用 `setTimeout`、`Date.now`、`Math.random`、CSS animation/transition 或 `fetch`。
- 让模板直接读 JSON 文件或网络。
- 用「自动 QA 通过」代替肉眼检查文字遮挡。
- 为了让示例通过而放宽校验规则。
