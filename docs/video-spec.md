# VideoSpec 数据契约（v0.2）

一份 `VideoSpec` JSON 描述一条视频。引擎只读取它和本地素材，不读取任何模型或网络内容。运行时校验在 `src/schema/`，语义校验在 `src/compiler/validate.ts`，设计审查在 `src/compiler/designLint.ts`。

## 0. 单位与不变量

- **帧是唯一运行时间轴**：所有 `durationFrames`、`atFrame` 都是整数帧。
- 区间一律是半开区间 `[start, end)`。
- 场景默认首尾相接。只有 `transitionIn.durationFrames > 0` 时，本场景与上一场景重叠；总帧数 = Σ场景时长 − Σ转场重叠，由编译器导出。
- 拍点按绝对时间计算：`frame_i = round((beatOffsetSec + i × 60 / bpm) × fps)`，不逐拍累加。
- `compile()` 不访问网络、不依赖 React、不做 I/O、不使用随机数；同一输入得到同一 Timeline。
- 元素 id 在**场景内**唯一，可跨场景复用（用于保持位置稳定）。Action / Source / Asset / Narration / Scene id 全局唯一。

## 1. 顶层字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `schemaVersion` | `"0.1" \| "0.2"` | 版本；0.1 编译时自动规范化为 0.2（`src/schema/migrate.ts`） |
| `id` | id | 视频标识 |
| `language` | string，默认 `zh-CN` | 语言 |
| `topic` / `audience` / `keyQuestion` / `takeaway` | string | 主题、受众、核心问题、一句结论 |
| `template` | `mechanism \| comparison \| code \| product \| data` | 主模板 |
| `output` | `{width, height, fps: 24｜30｜60, format: "mp4"}` | 画布与输出 |
| `themeId` | `clean-light \| clean-dark \| warm-paper` | 主题 |
| `targetDurationSec` | number | 目标秒数；与编译时长差超过 1s 会产生警告（不改变时间轴） |
| `bpm` | 40–240 | 节拍 |
| `beatOffsetSec` | number，默认 0 | 第一拍偏移 |
| `sources` | Source[] | 证据来源 |
| `assets` | Asset[] | 本地素材（音频 / 图片 / 字体 / 视频 / 数据） |
| `narration` | Narration[] | 旁白/字幕文本与毫秒区间 |
| `music` | `{assetId, volume, duckTo}`，可选 | 背景音乐与 ducking 音量 |
| `captions` | `{enabled, position, maxLines: 1｜2, style: "boxed"｜"plain"}` | 字幕开关、位置、最大行数与样式（v0.2 新增后两项） |
| `scenes` | Scene[]，至少 1 个 | 场景 |

### Source

```json
{ "id": "mdn-get", "title": "MDN: HTTP GET", "url": "https://…", "checkedAt": "2026-12-22", "claimNote": "GET 用于请求目标资源的表示。" }
```

每个 source 必须被至少一个场景引用，否则报错。

### Asset

```json
{ "id": "bgm-calm", "localPath": "assets/audio/bgm-calm-120.mp3", "type": "audio", "license": "CC0-1.0", "attribution": "…", "synthetic": true }
```

- `localPath` 必须是 `public/` 下的相对 POSIX 路径：拒绝 `http(s)://`、绝对路径、盘符、`..` 与反斜杠。
- 必须被 narration 音频、music 或 audio action 引用，否则报错。
- 文件是否存在由 CLI（`scripts/validate.ts`）检查，编译器本身不做 I/O。

### Narration

```json
{ "id": "n1", "text": "先看结果。", "startMs": 0, "endMs": 2000, "audioAssetId": "voice-1" }
```

- `endMs > startMs`，不能再超出编译后的视频时长，不能互相重叠。
- `audioAssetId` 可选；有则必须是 audio 类型资产。没有音频时字幕仍会显示。

## 2. SceneSpec

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | id | 场景 id |
| `kind` | 模板 | 与 registry 对应 |
| `purpose` | string | 这一幕的信息任务（也用于诊断） |
| `durationFrames` | int > 0 | 场景帧数 |
| `transitionIn` | `{type: cut｜fade｜slide｜wipe｜zoom, durationFrames}` | 首场景必须为 cut/0 |
| `focusIds` | id[]，最多 2 | 初始 active 元素 |
| `contextIds` | id[] | 低干扰上下文 |
| `visibleLayers` | int[]，可选 | 图层白名单 |
| `layout` | `{columns?: 1｜2｜3, density?: "compact"｜"normal"｜"roomy"}`，可选（v0.2） | 重排时的列数与间距提示 |
| `elements` | Element[] | 元素 |
| `actions` | Action[] | 动作（场景相对帧） |
| `narrationIds` | id[] | 引用 narration |
| `sourceIds` | id[] | 引用 source |
| `props` | object | 模板专属参数，按模板 strict 校验 |

模板结构规则（`templateRules.ts`）：mechanism 至少 1 个 flow 与 2 个 node；comparison 恰好 1 个 compare；code 至少 1 个 code；product 至少 1 个合成 ui；data 至少 1 个 chart。

## 3. 元素

公共字段：`id`、`layer`（默认 0，越大越上层）、`rect: {x, y, w, h}`、`label?`、`bleed`（默认 false，仅背景/连线允许越过安全区）。

| type | 专属字段 |
|---|---|
| `text` | `role`（title/headline/body/label/caption/mono/metric）、`content`、`align`、`tone`、`animation`（fade/kinetic/none）、`maxLines?` |
| `node` | `title`、`subtitle?`、`badge?`、`tone`、`variant`（card/pill/plain） |
| `panel` | `title?`、`subtitle?`、`variant`（plain/outline/solid） |
| `code` | `filename?`、`language`、`lines[{text,tone}]`、`output[{text,tone}]`、`executionMode`（none/simulated/verified）、`variables[{name,value}]` |
| `compare` | `unit`、`scaleMax?`、`optionA/B {label,value,detail?}`、`verdict?`、`synthetic` |
| `ui` | `variant`（browser/terminal/app）、`title`、`url?`、`rows[{kind,label,value?,tone,appearAtState?,disappearAtState?}]`、`initialState`、`states`、`synthetic`、`cursorLabel?` |
| `chart` | `chartType`（bar/line）、`unit`、`categories[{label,value}]`、`axisMax?`、`sourceNote`、`synthetic` |
| `shape` | `shape`（rect/circle/line/arrow）、`tone`、`fill`、`direction` |
| `flow` | `edges[{fromId,toId,label?}]`、`tone` |
| `annotation`（v0.2） | `targetId`（同场景存在的非 annotation、非 bleed 元素）、`label`、`tone`、`side`（top/right/bottom/left）；`rect` 为标注框，渲染虚线引线 + 箭头 + 目标描边 |
| `image`（v0.2） | `assetId`（`type: "image"` 的本地素材，存在于 `public/`）、`fit`（cover/contain）、`radius`（0–200）、`border`、`alt?` |

`tone`：`neutral`、`accent`、`success`、`error`、`warning`、`muted`。

## 4. Action

公共字段：`id`、`kind`、`atFrame`（场景相对，必须 `< durationFrames`）、`durationFrames`（默认 0）、`easing`（linear/easeInOut/easeOut）。带目标的动作有 `targetId`。

| kind | 目标 | payload |
|---|---|---|
| `enter` / `exit` | 任意元素 | —（淡入/淡出） |
| `move` | 任意元素 | `{to: {x, y}}` |
| `state` | 任意元素 | `{from, to}`；按时间顺序形成状态链 |
| `focus` | — | `{ids: id[], mode: active｜context｜resolved｜hidden}` |
| `flow` | flow | `{fromNodeId, toNodeId}` |
| `highlight` | code | `{line}` |
| `output` | code | `{count}` |
| `type` | ui | `{rowIndex, text}`（目标必须是 input 行） |
| `click` | ui | `{rowIndex}` |
| `scroll` | ui | `{offset}` |
| `caption` | — | `{text}` |
| `audio` | — | `{assetId, volume}` |
| `camera` | — | `{targetId?, zoom?: 1–3, preset?: "overview"｜"detail"｜"close", path?: [{targetId, zoom?, preset?}]}`；显式 `zoom` 优先于 `preset`（overview=1, detail=1.5, close=2.2）；`path` 在 durationFrames 内依次运镜，不能与 targetId 同时使用 |
| `chart` | chart | `{reveal?, highlightIndex?}` |
| `variable` | code | `{name, value}` |

状态链示例：`ui` 的初始状态是 `initialState`，`node` 是 `badge ?? "idle"`，其他元素是 `"idle"`。每个 `state` 动作的 `from` 必须等于当前状态。

## 5. 焦点语义

| 状态 | 渲染 |
|---|---|
| `hidden` | **完全不渲染**（不是调暗） |
| `context` | 低干扰：降低不透明度，虚线轮廓；必要位置关系保留 |
| `active` | 当前焦点：完整显示，强调色轮廓；同一时刻最多 2 个 |
| `resolved` | 已解释：恢复正常显示，不再强调 |

初始：`focusIds → active`，`contextIds → context`，其余 `hidden`。`focus` 动作 `active` 会把此前 active 且不在新集合中的元素转为 `resolved`。编译结果 `FocusRange[]` 记录每个元素每个状态的全局帧区间。

## 6. 编译结果 Timeline

`compile(spec)` 输出（`src/compiler/timeline.ts`）：

- `meta`：spec id、语言、主题、画布、fps、bpm、总帧数、拍点数组。
- `scenes[]`：全局 `range`、编译后的 `transitionIn.range`、元素、`actions`（`globalStart/globalEnd`）、`focusRanges`、`camera` 关键帧、模板 props。
- `actions[]`：所有场景动作的全局视图。
- `captions[]`：字幕事件 `[start, end)`。
- `audio[]`：voice / music / sfx 事件；music 按旁白区间切段并写入 `volume` 与 `startFromSec`，因此 ducking 是可测试的预处理，而不是运行时猜测。
- `stats`：场景、元素、动作、字幕、音频、拍点、总帧数、秒数。

## 7. 布局与主题

- 主题 tokens 在 `src/theme/themes.ts`：颜色、字体角色、间距、圆角、线宽、动效帧数、tone 映射。
- 安全区 tokens：9:16 `left 132 / right 132 / top 140 / bottom 300`（1080×1920），16:9 `100/100/80/110`（1920×1080），1:1 `90/90/90/150`（1080）。按画布宽度缩放。
- **cover-safe**：竖屏左右、横屏上下额外要求 `coverMargins = 132px`（基准 1080），对应 21:9 手机在 cover（铺满屏幕）播放时的单侧裁切（~129px）。带文字的元素越出该窗口会报 `ELEMENT_OUT_OF_COVER_SAFE`（正方形不适用：1:1 在 20:9 上任何边距都救不了）。字幕同样使用 cover-safe 边距。
- 字体大小以 1080 短边为基准缩放：`contentScale = min(width, height) / 1080`。
- 非 `bleed` 元素必须位于安全区内；带文字的元素与字幕区重叠会产生警告。
- 字幕渲染在相机变换之外，位于安全区内、平台 UI 之上。

## 8. 常见诊断码

| 类别 | 代码 |
|---|---|
| Schema / id | `SCHEMA`、`DUPLICATE_ID` |
| 时间轴 | `FIRST_TRANSITION`、`CUT_WITH_DURATION`、`TRANSITION_TOO_LONG`、`ACTION_FRAME`、`ACTION_OVERLAP`、`TARGET_DURATION`、`EMPTY_TIMELINE` |
| 目标 / 状态 | `ACTION_TARGET`、`ACTION_TARGET_TYPE`、`STATE_CHAIN`、`FLOW_NODE`、`FLOW_PATH`、`FLOW_ORDER`、`HIGHLIGHT_LINE`、`OUTPUT_COUNT`、`VARIABLE_NAME`、`UI_ROW`、`CHART_INDEX` |
| 焦点 / 图层 | `FOCUS_TARGET`、`FOCUS_COUNT`、`VISIBLE_LAYERS` |
| 布局 | `ELEMENT_OUT_OF_CANVAS`、`ELEMENT_OUT_OF_SAFE_AREA`、`ELEMENT_OUT_OF_COVER_SAFE`、`CAPTION_ZONE`、`TEXT_OVERFLOW`、`CODE_OVERFLOW`、`MOVE_OUT_OF_CANVAS`、`MOVE_OUT_OF_SAFE_AREA`、`ODD_DIMENSIONS` |
| 媒体 | `ASSET_REF`、`ASSET_TYPE`、`ASSET_PATH`、`ASSET_UNUSED`、`SOURCE_REF`、`SOURCE_UNUSED`、`NARRATION_RANGE`、`NARRATION_OVERLAP`、`NARRATION_OUTSIDE_SCENE`、`NARRATION_UNUSED`、`NARRATION_INVISIBLE`、`MUSIC_DUCK`、`AUDIO_DURATION`、`CAPTION_DURATION` |
| 模板 / 镜头 | `TEMPLATE_PROPS`、`TEMPLATE_RULE`、`MAIN_TEMPLATE_UNUSED`、`CAMERA_TARGET`、`CAMERA_CLAMPED` |
| v0.2 新元素 | `ANNOTATION_TARGET`（目标不存在 / 是 annotation / 是 bleed） |
| 设计审查（`lint:design`） | `COLOR_CONTRAST`、`TEXT_OVERLAP`、`CAPTION_TOO_LONG`、`SHORT_VISIBILITY`、`NEVER_VISIBLE`、`SMALL_TEXT` |

错误带 `severity`、`code`、`path`，尽可能带 `sceneId`、`actionId`、`elementId`。CLI 以非零退出码表示失败。

## 9. 版本演进

- **0.1 → 0.2**（v0.2）：仅新增可选能力，旧 spec 无需修改。新增 `annotation` / `image` 元素、`captions.maxLines` / `captions.style`、`scenes[].layout`；`captions` 缺省为 `{ enabled: true, position: "bottom", maxLines: 2, style: "boxed" }`。
- 编译器接受 `"0.1"` 与 `"0.2"`，读到 0.1 时通过 `migrateSpec()` 规范化为 0.2（Timeline 的 `schemaVersion` 恒为 `"0.2"`）；`npm run migrate` 可把文件显式升级。
- 未来改变语义或必填项时升级版本，并在 `src/schema/`、docs 与测试中同步。

## 10. v0.3 Studio 可选编辑扩展（旧 spec 不变）

以下字段均为可选，不改变 `schemaVersion: "0.1"|"0.2"` 的加载与编译；缺失时使用默认值。

- `action.easingBezier?: [x1,y1,x2,y2]`：CSS cubic-bezier。`x` ∈ [0,1] 保证 x(t) 单调，`y` ∈ [-2,3] 允许回弹；存在时覆盖 `easing` 预设。元素动作与 camera action 共用 `src/compiler/bezier.ts`，渲染由整数帧驱动，不使用 CSS 动画或定时器。
- `audio.payload.sourceInFrame?: int` / `sourceOutFrame?: int`：素材源窗口（帧）；`atFrame` 仍是时间轴位置，`durationFrames` 是时间轴长度。若提供 `sourceOutFrame`，编译器要求 `sourceOutFrame - sourceInFrame === durationFrames`（`AUDIO_TRIM`）。裁剪只改参数，不修改文件。
- `audio.payload.fadeInFrames?` / `fadeOutFrames?`：片段淡入/淡出帧数；AudioMixer 用当前帧计算音量，确定性。
- `scenes[].hideElements?: boolean`：输出隐藏对象轨。SceneRenderer 在最终渲染跳过该场景 elements；Studio 的“预览隐藏”只改 UI 状态，不写该字段。
- 编译后的 `CameraKeyframe` 增加稳定 `id`、`sceneId`、`actionId`、`role`（`scene-start` / `shot-start` / `shot-step` / `shot-end`）供 Studio 映射编辑；这些是 Timeline 派生元数据，不写入 JSON。
