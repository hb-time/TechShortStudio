# TechShort Studio 工作台（v0.3）

本地可视化 Studio，直接复用引擎的 `VideoSpec`、编译器、`Timeline` 与 Remotion `TechShort` composition；**不引入第二套视频数据模型**，不改已有 CLI/渲染/测试行为。Studio 只是新增的作者层 + 本地 Node 服务 + 渲染队列。

- 默认地址：`http://127.0.0.1:4310`（仅绑定 localhost）
- 启动：`npm run studio:web`（缺少 `studio/dist` 时自动构建）
- 构建：`npm run studio:build`
- 真实浏览器/渲染 E2E：`npm run studio:e2e`
- 证据与截图：`docs/studio/`、`out/studio-e2e-*.{png,mp4}`

```text
VideoSpec JSON (examples/、studio/projects/)   ← 唯一内容真相
        │  open / save / snapshot / recovery
        ▼
Studio Node server (127.0.0.1:4310)
  ├─ workspace.ts 项目、素材、快照、恢复草稿、ffprobe/waveform
  ├─ security.ts  resolveInside（禁止穿越 / 绝对路径 / 符号链接逃逸）
  ├─ renderQueue.ts  @remotion/bundler + renderer + cancel + loudness + ffprobe
  └─ server.ts  HTTP API + 静态 UI
        │  HTTP + x-techshort-studio
        ▼
Studio React UI (Vite)
  ├─ @remotion/player → TechShortVideo（与成片同一渲染组件，仅加 editorHiddenIds/editorSoloId 预览参数）
  ├─ StudioStore：spec (VideoSpec) + timeline (编译结果) + 选择/播放头/撤销栈/偏好
  ├─ CanvasArea：安全区/cover/网格/选框覆盖层、拖拽缩放、吸附
  ├─ TimelineView：标尺、场景、Focus、对象可见性、动作/关键帧、镜头、字幕、音频波形、节拍
  ├─ Inspector：属性表单、原始 JSON、诊断/对比度
  ├─ RenderCenter：提交/轮询/取消/重试/预览/ffprobe 元数据
  └─ StoryboardView / CommandPalette / Modals / Toasts
```

## 1. 数据与同步

- **Project = VideoSpec + UI 状态**：`spec` 永远是合法 `VideoSpec`（Zod 校验），`timeline` 是对它的纯函数 `compileSpec` 结果；UI 状态（选择、播放头、面板宽度、主题、锁定/隐藏等）不写入文件。
- 每次 `updateSpec` 做 `structuredClone` → 变更 → schema 校验 → 重新 replay `analyze`（compile + design lint）→ 压入 80 步撤销栈。
- JSON 编辑器允许应用 schema 合法但编译失败的 spec（此时 Canvas 显示诊断并可继续修复，渲染被阻止）；schema 非法直接拒绝并保留原 spec。
- Player 使用 `@remotion/player`，`inputProps` 与 CLI 渲染一致（`useSubsetFont: false` 避免预览等待字体子集）；`frameupdate/play/pause/ended` 与 Store 双向同步。`editorHiddenIds` / `editorSoloId` 只在预览时影响可见性，不进入成片。
- 保存：原子写入（临时文件 rename），覆盖 `examples/` 需显式 `confirmOverwriteExamples`；每次覆盖 studio 项目自动在 `studio/snapshots/<id>/` 建快照（最多 30 份）；手动「创建快照」只写快照不改项目。
- 崩溃恢复：脏编辑 900ms 防抖写 `studio/recovery/<id>.json`；再次打开时若与磁盘不同则提示恢复/忽略；保存、打开/撤销回到干净状态会清理过期草稿。
- 渲染队列提交时深拷贝 spec 到 `studio/renders/specs/<job>.json`；任务在后台完成期间可继续编辑，输出与 `specHash` 只取决于提交时快照。

## 2. 功能完成矩阵

| 模块 | 已实现并验证 | 说明 / 边界 |
|---|---|---|
| 项目管理 | 示例/Studio 项目列表、搜索、刷新、最近项目、打开、复制派生、新建（id/template/theme/topic）、保存、另存为、示例覆盖确认、快照创建/恢复、崩溃恢复草稿 | 新建写入 `studio/projects/<id>.json`，不覆盖已有文件；覆盖示例在 UI 需勾选确认 |
| 分镜 Storyboard | 真实编译 `Timeline` 驱动场景卡片、场景范围/目的/焦点/动作/旁白/素材/来源；`renderStill` 生成 1080×1920 场景缩略图；Markdown 预览/复制/下载；SRT 导出 | 缩略图缓存于 `studio/cache/thumbs/`，通过 `/api/media/file?token=…` 提供给 `<img>` |
| 素材库 | 扫描 `public/assets`、引用关系、上传（白名单扩展名、≤20MB）、替换（确认覆盖）、图片/音频/视频预览、波形峰值 | SVG 含 `<script>` / `on*=` / `javascript:` / `<foreignObject>` / `<iframe>` 拒绝；不上传任意可执行文件 |
| 画布与 Player | Remotion Player 实时预览；安全区、cover-safe、标题字幕区、网格、选框；元素拖拽移动/缩放（8 向吸附候选、吸附参考线）；锁定禁止拖拽/删除；隐藏/Solo 仅编辑器生效 | 编译错误时切换为「无法预览」+ 诊断入口，不把非法 spec 交给 Player；空状态提供打开/新建 |
| 播放控制 | 播放/暂停、上一帧/下一帧、首帧/末帧、倍速 0.5–2×、静音、循环、In/Out 区间（标尺绘制与清除）、全屏、适配/缩放 | 播放头跟随滚动可开关；所有快捷键在输入框中自动让位 |
| 多轨时间轴 | 标尺（秒+帧刻度）、节拍线、播放头拖动；场景行（双击定位/拖动右缘改时长/右键菜单）；Focus 状态行；当前场景元素可见性行；动作行（拖动 `atFrame`、右缘改 `durationFrames`、零时长菱形、重叠/越界拒绝并提示、右键删除）；镜头关键帧菱形；字幕行；音乐/旁白/音效三轨（波形、ducking/音量提示）；节拍行 | 缩放 0.2–16 px/frame、适配全片；吸附到拍点/播放头/场景边界/对象边界（Alt 临时关闭）；镜头关键帧与音频/字幕片段在时间轴上是只读定位（编辑在 Inspector/JSON） |
| Inspector | 属性/JSON/诊断三个标签；元素类型专属字段（text/node/panel/ui/chart/code/compare/flow/shape/annotation/image）；场景目的/时长/转场/布局列数/密度/focusIds/contextIds/props；动作编辑（atFrame、duration、easing、payload JSON、按 kind 专属字段）；项目设置（模板/主题/语言/fps/目标时长/画布尺寸/一键重排）；JSON 格式化/应用校验/复制 CLI 命令/inputProps/Timeline 只读/SRT 导出；诊断过滤、点击定位、服务端复核、WCAG 对比度表、缺失素材定位 | 模板/主题/尺寸等变更会立即重编译并显示诊断；重排可撤销 |
| 渲染中心 | 单帧 PNG / 视频 MP4（H.264 + AAC）；全片或 `[from, to)` 区间、6s/10s 快捷片段、当前帧静帧；CRF、并发 1–4、分辨率倍率、响度归一化开关；输出路径限定 `out/` 或 `studio/exports/` 且校验扩展名；任务阶段/进度/日志/元数据；取消运行中/排队任务并清理输出；失败/取消任务重试（保留提交快照）；历史持久化 `studio/renders/jobs.json`，重启后未完成任务标为失败可重试；单帧与视频预览、打开输出 | 存在 schema/编译/诊断错误或缺失素材时 UI 阻止提交；仅警告时需勾选确认。队列默认并发 1，提交请求并发参数作用于 Remotion 内部渲染并发。同名输出覆盖，历史保留 |
| 命令面板/快捷键/界面 | Ctrl+K 命令（视图、保存/另存、新建/打开、撤销重做、播放/循环/In/Out、添加元素/动作、渲染快捷操作、诊断/JSON、缩略图、画布开关、语言/主题/布局/快捷键）；Ctrl+S、Ctrl+Z、Ctrl+Shift+Z/Ctrl+Y、Ctrl+C/V、Ctrl+D、Delete、Space、方向键/Shift×10、Home/End、Alt+方向键微调、Esc；中/EN 切换；深/浅 UI 主题；专注预览；可拖拽左右面板与时间轴高度并持久化；1366×768 与 1920×1080 适配 | 偏好写入 localStorage；未保存关闭页面会触发 beforeunload 警告 |
| 反馈 | 错误/警告/成功/信息 Toast、可关闭；恢复草稿横幅；空状态与禁用状态明确 | 不伪造进度/数据；所有进度来自真实任务状态与 Remotion `onProgress` |

### 明确未实现 / 故意只读（不伪造入口）

- **多选与框选**：仅单选元素；复制/粘贴（Ctrl+C/V）、复制元素（Ctrl+D）针对单个选中元素，无多选批量编辑。
- **时间轴镜头关键帧、字幕、音频轨**：显示与点击定位，不支持在时间轴上拖拽编辑；镜头关键帧由 `camera` 动作/Inspector 输入决定，字幕/音频通过 Inspector 或 JSON 编辑。
- **曲线编辑器 / 缓动曲线图**：缓动只提供 `easeInOut / easeOut / linear` 下拉。
- **素材拖放 / 画布内联文本编辑**：通过素材库按钮与 Inspector/JSON 编辑；无 canvas 内双击改字。
- **音频录制/裁剪/淡入淡出手柄**：素材库可上传、预览、读波形；音量/ducking 来自 spec 编译结果。
- **撤销范围**：spec 编辑可撤销/重做；播放头、面板尺寸、选择、语言/主题等 UI 状态不进入撤销栈。
- **锁定粒度**：只支持元素级锁定，无场景/轨道级锁定。
- **协作/账号/云端**：无；仅本机单用户，无遥测、无外部请求。
- **浏览器**：E2E 使用本机 Edge（Chromium）；未在 Firefox/Safari 验证。
- **第三方 App 内预览**：不在 Studio 范围（沿用 CLI 真机脚本）。

## 3. 本地 HTTP 协议

除 `/api/media/file` 外所有 API 需要请求头 `x-techshort-studio: techshort-studio`；带 `Origin` 时仅接受 `http://127.0.0.1:<port>` / `http://localhost:<port>`。错误 JSON 为 `{ error: { code, message } }`。

| 方法与路径 | 作用 |
|---|---|
| `GET /api/health` | 服务/静态构建状态 |
| `GET /api/projects` | 列举 `examples/` 与 `studio/projects/` 中可解析项目摘要 |
| `POST /api/projects/open` | `{path}` → spec、timeline、诊断、lint、缺失素材、恢复草稿 |
| `POST /api/projects/save` | `{path, spec, confirmOverwriteExamples?}` → 规范化 spec、自动快照、清恢复草稿 |
| `POST /api/projects/create` | `{id, template, topic?, themeId?}` → 脚手架写入 `studio/projects/<id>.json` |
| `POST /api/projects/duplicate` | `{from, newId}` → 复制为新 id 项目 |
| `GET /api/projects/snapshots?id=` | 快照列表 |
| `POST /api/projects/snapshot` | `{id, spec}` → 手动快照（不修改项目文件） |
| `POST /api/projects/restore` | `{id, file}` → 用快照覆盖 studio 项目并重新打开（先备份当前文件） |
| `GET/POST/DELETE /api/recovery` | 读取/写入/清除崩溃恢复草稿 |
| `POST /api/validate` | 服务端复核 schema/compile/lint/缺失素材 |
| `GET /api/assets` | 扫描 `public/assets` 与 spec 引用 |
| `POST /api/assets/upload?name=&overwrite=` | 原始字节上传（白名单 + 20MB + SVG 过滤） |
| `GET /api/audio/waveform?path=&bins=` | 本地音频峰值（ffmpeg 解码） |
| `GET /api/media/file?path=` | 读取 `out/`、`studio/exports/`、`studio/cache/`、`studio/renders/`、`public/assets/` 文件，支持 `Range`；`<img>/<video>/<audio>` 可用 `?token=` 查询令牌（仅此只读路由） |
| `GET/POST /api/render/jobs` | 历史列表 / 提交渲染（校验 spec、区间、路径、缺失素材） |
| `GET /api/render/jobs/:id` | 任务状态、日志、ffprobe 元数据 |
| `POST /api/render/jobs/:id/cancel` | 取消排队或运行中任务，运行中任务清理半成品输出 |
| `POST /api/render/jobs/:id/retry` | 用持久化的提交快照和原 request 新建任务 |
| `POST /api/thumbnails` | 为 1–12 个帧号 `renderStill` 生成场景缩略图到 `studio/cache/thumbs/` |
| 静态资源 | `studio/dist` UI、`public/` 资产（含 `/assets/audio/*` 预览），SPA fallback 到 `index.html` |

## 4. 渲染队列

- 复用 `@remotion/bundler` 首次打包并缓存 serve URL；`selectComposition` 每任务用提交快照的 `inputProps`；`renderStill` / `renderMedia`（H.264 + AAC、`yuv420p`、BT.709 标记、Range 渲染）。
- 含音频且 `loudnorm` 时在渲染后调用 `normalizeLoudness`（ebur128 → 增益 + 真峰值限幅 → 复测，最多 3 轮，目标 −15 LUFS / −1.5 dBTP），随后 `ffprobe` 校验尺寸、帧率、帧数、编码与字节数；元数据写回任务并持久化。
- 取消运行中任务通过 `makeCancelSignal()` 传递到 Remotion，失败/取消时删除输出文件；队列重启把未完成的 queued/running 标为 `failed`（可重试），`specs/<id>.json` 与 `jobs.json` 持久化。
- 队列默认 `maxConcurrent = 1`；提交参数 `concurrency` 是 Remotion 内部渲染并发（1–4）。

## 5. 安全边界

- 仅监听 `127.0.0.1`；默认端口 4310，无远程访问开关。
- 所有文件路径经 `resolveInside`：拒绝绝对路径、盘符、`..`、NUL、非法前缀；已存在路径与写入目标检查符号链接逃逸（realpath）；静态文件解析同样限制在 `studio/dist` / `public/` 内并校验 realpath。
- 媒体端点前缀白名单受限（`out`、`studio/exports`、`studio/cache`、`studio/renders`、`public/assets`）；查询令牌只对 `/api/media/file` 生效，其他 API 仍必须请求头。
- JSON 请求体限制 5MB，JSON 结构快照大小检查；上传仅允许 `png/jpg/jpeg/svg/webp/gif/mp3/wav/m4a/ogg/ttf/otf/woff2/json/srt/vtt/mp4/webm`，单个 ≤20MB，仅写入 `public/assets/uploads/`；危险 SVG 内容拒绝。
- 示例文件覆盖必须显式 `confirmOverwriteExamples: true`（UI 需勾选确认，API 无该字段返回 409），并在覆盖前写快照。
- 渲染组件不允许 `Date.now`/`Math.random`/CSS 动画/网络；Studio 预览与成片使用同一确定性组件。JSON 只作为数据解析，不执行 JS。

## 6. 验证记录（本机实测）

| 命令 | 结果 |
|---|---|
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过（`eslint .`，含 studio；`studio/dist` 忽略） |
| `npm test` | 26 个测试文件 / 206 个测试通过；`tests/studioServer.test.ts` 21 个（路径安全、项目/快照/素材/波形、`studio/exports` 项目包、HTTP token、Range、拒绝穿越、示例覆盖保护、缺失素材拒绝、恶意 SVG、手动快照 id 校验等） |
| `npm run validate -- examples/*.json` | 6 个示例全部通过、0 警告（code-execution、comparison、data-story、product-demo、rest-api、v02-features） |
| `npx tsx scripts/qa.ts --file out/rest-api.mp4 --spec examples/rest-api.json` | 13 通过 / 0 失败（h264、1080×1920、30fps、yuv420p、1080 帧、36.000s、AAC 48kHz、−15.0 LUFS / −1.5 dBTP） |
| `npm run studio:build` | 通过（Vite 6，输出 `studio/dist`） |
| `npm run studio:e2e` | **208 项检查全部通过**（真实 Edge headless + 本机 Studio server + 真实 Remotion 渲染，详见 `docs/studio/e2e-summary.json`） |

E2E 覆盖（真实 Playwright 操作）：
- 启动/项目列表、打开 3 个示例（rest-api / data-story / code-execution）验证 Player DOM 与不同模板；
- 时间轴标尺点击 seek、逐帧/Home/End、真实播放推进/暂停、In/Out 绘制与清除；
- 动作块拖动 `atFrame 40→60`、动作时长拖拽（吸附到帧 120 → 20 帧）、场景时长拖拽 `60→70`、撤销/重做精确还原；
- 画布拖拽元素 `(100,132)→(140,163)`、拖拽缩放手柄、撤销还原；Inspector 文本编辑实时进入 Player 并可撤销/重做；
- JSON 编辑器：非法 JSON 报错不改变项目、schema 非法拒绝、合法应用/撤销/重做、id 修改；
- 新建项目对话框写入文件并出现在列表；素材上传写入本地并出现在素材库；
- 另存为到 `studio/projects/studio-e2e-rest.json`、手动快照、覆盖保存生成快照、**恢复最新快照回滚 topic v2**、刷新页面后重新打开项目验证持久化；
- 损坏 schema 项目保持当前项目并提示错误；缺失素材项目在诊断中给出 `ASSET_MISSING`+路径，渲染被禁用并显示缺失列表；
- 安全：无头 403、查询令牌仅媒体路由、穿越/越界路径 400、恶意 SVG 与 `.exe` 扩展拒绝、未确认覆盖示例 409 且示例字节未变；
- 分镜：7 张真实 `renderStill` 缩略图 1080×1920 通过媒体端点加载、Markdown 预览、`.md` 与 SRT 下载内容验证；
- 渲染中心 UI：静帧 1080×1920 PNG 与 6 秒 MP4（提交区间 `[0,180)`），UI 轮询到完成、视频预览加载；独立 ffprobe 校验 `h264 + aac 48000Hz`、`yuv420p`、180 帧、约 6.00s、响度 −15.1 LUFS / −1.5 dBTP；媒体端点 Range 206；
- 确定性：两次独立静帧渲染 PNG SHA-256 完全一致；渲染期间在 UI 修改文本，任务仍以提交时 `specHash` 完成且当前编辑器保留新编辑，撤销回到保存态；
- 取消/重试：取消运行中任务、取消排队任务、重试已取消任务并再次取消——均无残留输出文件；
- 命令面板过滤/切换视图/Esc、快捷键弹窗、UI 深浅主题、中英文切换、专注模式退出；
- 重启第二个 `RenderQueue` 读取持久化历史，完成任务的 ffprobe 元数据仍存在。

### 证据文件

| 文件 | 说明 |
|---|---|
| `docs/studio/01-workspace-1366.png` | 1366×768 工作区（rest-api，帧 30） |
| `docs/studio/02-workspace-1920.png` | 1920×1080 工作区 |
| `docs/studio/03-storyboard-1366.png` | 分镜卡片 + 7 张真实缩略图 |
| `docs/studio/04-render-center-1366.png` / `04b-render-jobs-1366.png` | 渲染中心与已完成任务（含 ffprobe 元数据与预览） |
| `docs/studio/05-command-palette-1366.png` | 命令面板 |
| `docs/studio/evidence-still.png` | E2E 静帧渲染（1080×1920，118035 字节） |
| `docs/studio/evidence-clip.mp4` | E2E 6 秒样片（1080×1920，30fps，180 帧，366097 字节，−15.1 LUFS / −1.5 dBTP） |
| `docs/studio/e2e-summary.json` | 208 项检查名、ffprobe 元数据、SHA-256、任务 ID、取消/重试与快照记录 |
| `out/studio-e2e-frame.png` / `out/studio-e2e-clip.mp4` | E2E 输出（`out/` 被 gitignore） |

## 7. 运行时目录

| 目录 | 内容 |
|---|---|
| `studio/projects/` | 用户 Studio 项目 JSON（`.gitignore` 忽略内容，保留 `.gitkeep`） |
| `studio/snapshots/<id>/` | 覆盖保存/手动/恢复前快照（最多 30 份） |
| `studio/recovery/` | 崩溃恢复草稿（干净保存/撤销后清除） |
| `studio/cache/thumbs/` | 真实场景缩略图缓存 |
| `studio/renders/` | `jobs.json` 任务历史与 `specs/<job>.json` 提交快照 |
| `studio/exports/` | 允许的 JSON 项目包输出位置（保存端点允许 `studio/exports/*.json`，另存为弹窗提供快捷路径） |
| `out/` | 默认渲染输出（PNG/MP4），`web` 端输出路径限制在 `out/` 或 `studio/exports/` |
