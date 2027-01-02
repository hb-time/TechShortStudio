# TechShort Engine（v3.0）：Remotion 技术短视频引擎 + 本地 Studio

[![CI](https://github.com/hb-time/TechShortStudio/actions/workflows/ci.yml/badge.svg)](https://github.com/hb-time/TechShortStudio/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

仓库：<https://github.com/hb-time/TechShortStudio>

一个**数据驱动、本地可验证**的 Remotion 技术短视频引擎：同一套代码读取不同的 `VideoSpec` JSON 和本地素材，编译出整数帧时间轴，并渲染成中文技术短视频。v0.3 在同一引擎之上增加本地可视化 **Remotion Studio 工作台**（`npm run studio:web`）。

它不是一个视频模板，也不是 SaaS 卡片生成器。内容 → 编译 → 渲染三个边界是分开的：

```text
examples/*.json ──► schema 校验 ──► compiler ──► Timeline ──► Remotion 组件 ──► PNG / MP4
                                    (纯函数)       (整数帧)      (只读 Timeline)
```

- **Authoring**：版本化 JSON（`VideoSpec` + `SceneSpec` + 元素 / 动作 / 素材 / 来源）+ v0.3 本地 Studio 工作台（画布/时间轴/Inspector/渲染队列）
- **Compiler**：Zod 运行时校验、跨引用与时间轴校验、拍点 / 焦点 / 镜头 / 音频 / 字幕编译
- **Renderer**：Remotion composition、按 `kind` 注册的模板、主题 tokens、安全区布局、本地渲染

完整规则见根目录 [AGENTS.md](./AGENTS.md)。

## 环境要求

| 依赖 | 版本 / 说明 |
|---|---|
| Node.js | ≥ 20（本仓库在 Node 24.24.0 验证） |
| npm | 本仓库使用 npm，并用 `package-lock.json` 锁定（本机 npm 11.12.0） |
| Remotion | 4.0.551（React 19.3.1） |
| Chrome / Chromium | 首次渲染时 Remotion 自动下载 Headless Shell；本机验证时自动下载成功 |
| ffmpeg / ffprobe | 仅 `qa` 与 `make-assets` 需要；本仓库在 ffmpeg 7.0 验证 |
| 字体 | 系统字体；可选 `npm run fonts` 从本机 Noto Sans SC 生成 CJK 子集（不分发字体文件） |

## 快速开始

```bash
npm ci                  # 或 npm install；CI/复现使用 npm ci（锁文件已提交）
npm run typecheck
npm run lint
npm run format:check
npm test
npm run validate -- examples/rest-api.json
npm run lint:design -- examples/rest-api.json examples/v02-features.json
npm run lint:design:strict -- examples/rest-api.json   # 警告也视为失败
npm run storyboard -- --spec examples/rest-api.json --out out/storyboards/rest-api.md
npm run captions:export -- --spec examples/rest-api.json --out out/rest-api.srt
npm run new -- --template mechanism --id my-video --out examples/my-video.json
npm run migrate -- --spec examples/rest-api.json --out out/rest-api-v02.json
npm run studio
npm run studio:build
npm run studio:web
npm run studio:e2e
npm run studio:capabilities
npm run pm:acceptance    # Programatter Pack：pack/type/lint/contract/MCP/perf + 真实 PM Node + Studio E2E 242 checks
npm run android:acceptance # 8 mobile API tests + Android APK 构建 + 34 项 APK 静态检查
npm run android:device-e2e # 真机 Android 设备 E2E（80 checks，需已安装 APK 且设备解锁）
npm run av-report -- --file out/rest-api.mp4 --spec examples/rest-api.json --out out/rest-api-report.json
npm run still -- --spec examples/rest-api.json --frame 30 --out out/hook.png
npm run render -- --spec examples/rest-api.json --out out/rest-api.mp4
npm run qa -- --file out/rest-api.mp4 --spec examples/rest-api.json
npm run measure -- --spec examples/rest-api.json
npm run relayout -- --spec examples/rest-api.json --width 1920 --height 1080 --out examples/derived/rest-api-16x9.json
npm run captions -- --spec examples/rest-api.json --captions examples/captions/rest-api.srt --out out/imported.json
npm run data -- --csv examples/data/build-stages.csv --spec examples/data-story.json --scene question --element chart --label stage --value seconds --out out/data.json
npm run data -- --jsonl examples/data/build-stages.jsonl --spec examples/data-story.json --scene question --element chart --label stage --value seconds --out out/data.json
npm run fonts
npm run device:check -- --file out/rest-api.mp4 --spec examples/rest-api.json --at "0.5,6,12.9"
npm run device:cover -- --file out/rest-api.mp4 --spec examples/rest-api.json --serial farmer-2:5555 --at "1,7,14"
```

`still` / `render` 支持的参数：

| 参数 | 说明 |
|---|---|
| `--spec <path>` | VideoSpec JSON（必填；也可作为第一个位置参数） |
| `--out <path>` | 输出 PNG / MP4 |
| `--frame <n>` | `still` 的帧号，范围 `[0, durationInFrames)` |
| `--from <n>` / `--to <n>` | `render` 只渲染 `[from, to)`，用于 6 秒样片 |
| `--crf <n>` | H.264 CRF，默认 19 |
| `--concurrency <n>` | 渲染并发，默认 2 |
| `--no-loudnorm` | 关闭渲染后的响度归一化（默认归一化到 -15 LUFS / -1.5 dBTP） |
| `--debug` | 打开安全区 / 焦点 / 拍点调试覆盖层 |

含音频的输出默认经过确定性的响度归一化：ebur128 实测 → 增益 + 真峰值限制器 → 复测（最多 3 轮），视频流直接复制。
`qa` 可加 `--no-loudness` 跳过响度检查，或用 `--from/--to` 检查片段。

## Remotion Studio 工作台（v3.0）

`npm run studio` 仍是官方 Remotion Studio；新增的 **TechShort Studio 本地工作台**是完全自研的作者层（Vite + React 19 + `@remotion/player` + 本地 Node 服务），复用同一 `VideoSpec` / 编译器 / `Timeline` / `TechShort` composition，不改已有 CLI 与成片渲染行为。

```bash
npm run studio:build     # 构建 studio/src → studio/dist（Vite 6）
npm run studio:web       # 启动本地服务 http://127.0.0.1:4310（仅 localhost；dist 缺失时自动构建）
npm run studio:web -- --port 4311   # 自定义端口
npm run studio:e2e       # 构建 + 真实 Chromium/Edge + 真实 Remotion 渲染：208 + 130 = 338 项 E2E
                         # 切换引擎跑同套编辑闭环：STUDIO_E2E_BROWSER=firefox node node_modules/tsx/dist/cli.mjs studio/e2e/editing.e2e.ts（历史多引擎基线为 129 项，本轮 Chromium 130 项）
npm run studio:acceptance  # 450 帧 / 15s / 130 BPM 真实验收（76 项，当前复验见 FINAL_ACCEPTANCE.md §0）
npm run studio:smoke     # 四浏览器冒烟（默认本机 Edge；STUDIO_E2E_BROWSER=edge|chromium|firefox|webkit）
```

| 能力 | 说明 |
|---|---|
| 项目管理 | 示例/Studio 项目列表与搜索、新建/复制派生、保存/另存为、示例覆盖需确认、手动快照与回滚、自动快照、崩溃恢复草稿 |
| 编辑事务 | `studio/src/commands.ts` 纯函数 command/patch 层（新增/删除/更新/移动/裁剪/复制/锁定）；一次释放一个事务，schema + 编译 + 帧范围/重叠/锁定校验，失败不产生半更新；80 步撤销/重做 |
| 实时画布 | `@remotion/player` 预览同一 `TechShortVideo`；安全区/cover-safe/网格/选框覆盖层；Shift 多选、框选、批量移动/复制/删除、对齐、水平/垂直分布；元素拖拽/缩放/吸附；双击文本内联编辑（Enter/失焦提交、Esc 取消）；图片/音频素材拖放；隐藏/Solo/元素与轨道锁定 |
| 多轨时间轴 | 标尺（秒/帧/节拍）、播放头、场景块（双击定位、拖右缘改时长）、Focus 区间、对象可见性、动作块（拖 `atFrame`、拖时长、吸附、重叠拒绝、Shift 多选整组移动、**镜头/动作/字幕/音效轨空白处框选**）、**可添加/拖动/复制/删除的镜头关键帧**、**字幕拖动/左右裁剪/在播放头切分/文本编辑/复制**、**音效片段移动/左右裁剪（timelineStart 与 sourceIn/sourceOut 分离）/音量/帧驱动淡入淡出**、**选中动作整组时长 ×0.5/×0.75/×1.5/×2（锚定组内最早起点，越界/重叠整条拒绝）**、音乐/旁白波形轨、缩放/跟随/In-Out |
| 轨道与锁定 | 元素/动作/镜头/字幕/音频轨道可锁定并阻止编辑；预览隐藏（不写 spec、最终仍渲染）与输出隐藏（元素 `hideElements`、字幕 `captions.enabled`，最终不渲染）明确分开；元素级锁定阻止移动/复制/属性编辑/内联编辑 |
| 缓动曲线 | linear/easeIn/Out/easeInOut 预设 + 高级 cubic-bezier 编辑器（四个数值字段 + SVG 实时曲线 + 可拖拽控制柄，释放时一次提交）；元素动作与镜头关键帧共用同一确定性帧驱动实现，无 CSS 动画/定时器 |
| Inspector | 属性表单（按元素类型/动作 kind、镜头/音频 source/fade 字段）、项目设置与一键重排、原始 JSON 校验应用、诊断/缺失素材定位、服务端复核、WCAG 对比度表；80 步撤销/重做 |
| 分镜与素材 | 真实 `renderStill` 缩略图、Markdown 预览/复制/下载、SRT 导出；素材上传/替换/预览/波形（白名单、≤20MB、危险 SVG 拒绝） |
| 渲染中心 | 单帧 PNG / 视频 MP4（全片或区间、CRF、并发、倍率、响度归一化）；真实阶段/进度/日志/ffprobe 元数据；取消（清理半成品）、重试、历史持久化；提交时冻结 spec 快照，渲染期间可继续编辑 |
| 效率 | `Ctrl+K` 命令面板、保存/撤销/重做/复制粘贴/播放/方向键/Home/End 等快捷键、中/EN、深/浅 UI 主题、专注模式、可拖拽面板并记忆偏好 |

**安全与数据**：服务只监听 `127.0.0.1`；API 需要 `x-techshort-studio: techshort-studio` 请求头并校验 Origin；`/api/media/file` 额外允许 `?token=` 仅用于 `<img>/<video>/<audio>` 只读播放；文件读写用 `resolveInside` 限制在项目/媒体前缀并校验符号链接逃逸；覆盖 `examples/` 必须显式确认且先写快照。`Project = VideoSpec + UI 状态`，UI 状态不写入文件；所有渲染仍由确定性引擎完成（JSON 不执行代码）。v0.3 增量字段（`actions[].easingBezier`、音频 `sourceInFrame/sourceOutFrame/fadeInFrames/fadeOutFrames`、`scenes[].hideElements`）均为可选，旧 0.1/0.2 项目无需迁移即可加载。

**完整文档**：[docs/studio.md](./docs/studio.md)（架构、API、完成矩阵、安全边界、未实现/只读清单、E2E 记录）。**Studio 3.0 验收**：[STUDIO_3_0_ACCEPTANCE.md](./STUDIO_3_0_ACCEPTANCE.md)（76 项真实验收 + 450 帧导出；当前复验见 FINAL_ACCEPTANCE.md §0）。**发布就绪与 P0 证据**：[docs/studio/RELEASE_READINESS.md](./docs/studio/RELEASE_READINESS.md)。**覆盖矩阵**：[docs/studio/COVERAGE_MATRIX.md](./docs/studio/COVERAGE_MATRIX.md)。**24.8s 完整成片**：[docs/studio/svg-feature/](./docs/studio/svg-feature/)（PNG、MP4、最终 Studio VideoSpec）。 **Motion Design 专项**：[docs/studio/MOTION_DESIGN.md](./docs/studio/MOTION_DESIGN.md)（Attention/Camera/Choreography/Rhythm + 三支真实成片）。
**证据**：`docs/studio/e2e-summary.json`（208 检查）、`editing-summary-chromium.json`（130 检查，含对齐/分布/批量复制删除/播放时编辑暂停/字幕与音效轨框选/整组时长缩放）、`editing-summary.json` / `-firefox.json` / `-webkit.json`（历史引擎基线 129 项）、`01-workspace-1366.png`、`02-workspace-1920.png`、`03-storyboard-1366.png`、`04-render-center-1366.png`、`05-command-palette-1366.png`、`06-editing-1366.png`、`06-editing-chromium-1366.png` / `-firefox` / `-webkit`、`06-editing-player-frame45.png`、`07-browser-edge-1366.png`、`07-browser-chromium-1366.png`、`07-browser-firefox-1366.png`、`07-browser-webkit-1366.png`、`browser-smoke-edge.json`、`browser-smoke-chromium.json`、`browser-smoke-firefox.json`、`browser-smoke-webkit.json`、`evidence-still.png`、`evidence-clip.mp4`（1080×1920 / 30fps / 180 帧 / 6.00s / H.264+AAC / −15.1 LUFS / −1.5 dBTP）、`evidence-edit-still.png`（与 Player 同帧 45 的 1080×1920 真实渲染）、`evidence-edit-clip.mp4`（2 秒 / 60 帧 / H.264+AAC）。

**如实说明的边界**：画布支持 Shift 多选/框选与批量移动、复制、删除、对齐、分布；时间轴镜头/动作/字幕/音效轨支持空白处框选（Shift 追加），选中动作可整组按 ×0.5/×0.75/×1.5/×2 缩放（跨场景、越界或与未选中动作重叠会被整条拒绝，不产生半更新）；镜头路径中间 step 可拖动改步长；narration 字幕/旁白轨可移动、裁剪、改文本，音乐轨可移动/裁剪/音量/ducking；缓动曲线按 action 配置，无逐 step 独立曲线；无音频录制/波形编辑，只有本地素材裁剪窗口；Safari 真机/iOS 触摸与音频按维护者决定暂缓验证（WebKit 引擎无头全量通过）；无账号/云/协作。所有不可用入口均禁用或隐藏，不显示假进度/假数据。运行时目录（`studio/projects/` 内容、`studio/cache/`、`studio/renders/`、`studio/snapshots/`、`studio/recovery/`、`studio/exports/`、`studio/dist/`）已加入 `.gitignore`，首次启动自动创建。

### 工程修复与 Studio 能力补齐（2027-01）

- **P0 工程修复**：恢复 `studio/server/process.ts`（进程执行、二进制输出、超时、AbortSignal、最大缓冲与进程组清理）；typecheck / ESLint / format / 单元测试全部通过；全新 checkout 下 `studio:web` 可启动。
- **Stagger**：跨组任意节点多选、自定义拖拽/上下排序、应用前实时预览与取消恢复、冲突检测、单次 Undo/Redo。
- **Motion Presets**：可编辑时长、延迟、起止值、缓动/贝塞尔与回弹量，支持实时预览和单次事务应用。
- **参数绑定**：VideoSpec 可选 `bindings`（根参数 / 受限算术表达式），安全递归下降求值器（无 eval）、依赖图视图、循环/失效诊断、解除绑定与联动更新；trammel 工程内置 7 条绑定，一次根参数编辑联动 7 个关键帧并一次撤销。
- **Scene retime**：`keep`（保持原时长，仅必要时增长）/ `sync`（场景时长 ±delta）/ `trim`（裁剪至最后有效动作）三种策略；同步处理 SVG 关键帧、联动事件、相机缩放与路径步长、字幕、音效、旁白、音乐与后续场景；同步维护绑定目标帧。
- **音乐床策略**：`keep` / `follow` / `trim` / `fit` 与重音对齐报告（`analyzeMusicAccentAlignment`）。
- **相机引导重烘焙**：`rebakeFollowGuide` 命令 + SVG Inspector 面板，按源节点当前求值位置逐帧重生成引导节点 x/y 轨道（受缩放视口钳制），一次 Undo 可回退。
- **通用批量事务**：`batch` 命令原子执行跨元素/跨轨道/跨字段修改，失败整批回滚，成功一次 Undo/Redo。
- **一键预览导出**：Render Center 一键生成独立预览工程（`studio/exports/previews/`）并排队渲染（指定时长、分辨率、静音、去字幕），不修改原项目；纯函数 `derivePreviewSpec`。
- **内置音画验证报告**：`npm run av-report`、`POST /api/render/jobs/:id/verify` 与 Render Center 按钮；ffprobe 元数据、SHA-256、EBU R128 响度/真峰值、事件与解码 PCM 波形起点的偏差检测（异常定位）。
- **兼容性**：旧 0.1/0.2/0.3 工程无需迁移；整数帧时间轴、确定性渲染、保存重载一致；中英文 UI 覆盖新面板。
- **验证**：`npm run studio:capabilities`（真实 Chromium + 真实 Studio UI + 真实渲染队列 38 项，证据 `docs/studio/capabilities/`）；trammel-18s 参数联动/retime/引导重烘焙/预览导出/成片验证；完整回归记录见 `FINAL_ACCEPTANCE.md` 当前复验段。

## Programatter Pack（PM Node 受控 AI 协作，2027-01）

Studio 现在通过真实 **PM Node**（`pm-pack/pack.yaml`，41 个 Matter = 36 app + 5 shell）和 `pm://techshort/` 资源向 AI Agent 暴露受控接口：发现能力/命令/Schema/示例、读取与描述资源、生成 Plan/Diff、在 Studio UI 中审批（L0/L1/L2，L2 逐次审批不可记忆）、原子提交、Undo/Redo、真实渲染队列/成片验证、读取事件、AI 注意力标注与 `captureFrame`。所有写入仍走统一 `EditorCommand` → `StudioStore`/`VideoSpec`，不维护第二套时间轴；AI 标注只存在于 DOM `PmWebOverlay` 覆盖层，不进入 VideoSpec/Undo/渲染。

- **统一命令注册表**：40 个 `EditorCommand` 类型（含 `applyMotionPreset`/`applyStagger`）均有 Zod 严格 Schema、可执行示例、资源字段与动态风险计算；单元测试在真实 fixture 上逐一执行全部示例。
- **资源系统**：`pm://techshort/` 覆盖 workspace/project/scene/element/action/narration/music/binding/svg-node/svg-link/svg-track/svg-keyframe/project-asset/asset/job/file/ui/command/commands/snapshot/revision/transaction/plan/report/preview/session，支持稳定工程 UID、`@current`/`@active`/`@selected` 别名、分页与安全路径校验。
- **可信权限与事务**：L1 审批弹窗展示来源/Matter/资源/Revision/输出路径/可撤销性/风险/Diff；可选会话记忆绑定当前页面会话 + 工程 UID + 规范化参数；L2 永不记忆；审批期间真实用户编辑触发 `binding_changed` 并使审批失效；PM Node 断开时健康探测自动取消待审批、fail-closed；Plan 冻结 revision/资源/参数，冲突返回 `REVISION_CONFLICT`，外部磁盘修改返回 `DISK_VERSION_CONFLICT`，幂等键持久化/TTL。
- **渲染与验证**：`studio.render`/`preview`/`jobStatus`/`waitForJob`/`cancelJob`/`verifyJob` 与 `captureFrame` 全部走真实 RenderQueue/FFmpeg；shell `video.preflight`/`validate`/`designLint`/`avReport` + `studio.listCommands` 可脱离浏览器运行；真实 MCP stdio 入口（41 工具）验证通过。
- **验证**：`npm run pm:acceptance` = pack strict validate + typecheck/lint/format + 12 单测 + 真实 PM Node 18 contract checks（含 MCP）+ 性能基线 + 真实 PM Node/Studio/Chromium/RenderQueue E2E **242 checks**（生产流程 A REST、B Trammel、C Product/Technical/Brand、D AI/用户协作、E 审批失败/重连/磁盘冲突）。完整文档：[docs/programatter/README.md](./docs/programatter/README.md)；验收与证据：[docs/programatter/ACCEPTANCE.md](./docs/programatter/ACCEPTANCE.md)、`docs/programatter/render-evidence.json`、`docs/programatter/evidence-rest-90f.mp4`。
- **仍为 BLOCKED**：人工 1× 连续视听评审/听审、Safari/iOS 真机验证；`captureFrame` 仅支持真实 RenderQueue 静帧（`mode=render`），Player DOM 截图返回 `CAPABILITY_UNAVAILABLE`；事件历史保存在页面内存（TTL 15min），页面刷新重置。

## Android APK（TechShort Studio Mobile + PM Node AAR + 原生离线渲染，2027-01）

可离线运行的 Android APK（`com.techshort.studio`，`3.0.0-mobile.2`，debug 签名开发版）：将离线版 Studio SPA（同一套 VideoSpec 编译器 / EditorCommand / StudioStore / Player 预览 / 本地持久化）打包进 APK WebView，集成真实官方 **`hb-pm-node` Android AAR**，并补全离线渲染/混音/验证/上传下载能力。

- **完整离线 Studio**：22 个内置示例 + 素材离线打开/预览/编辑/快照/另存/恢复；素材上传 + SVG 可编辑导入 + 系统文件选择器；导出 Blob 下载经 MediaStore 保存到 `Download/TechShortStudio/`；修改/身份/记录存 localStorage，素材/输出/spec/音频 PCM 存应用私有 `mobile-fs`（loopback 服务器支持 `/mobile-files` Range）。提交任务会把引用素材内容寻址冻结到 `studio/renders/assets/<version>/`，重试校验 SHA-256/manifest 后沿用原快照，`reclaimCache` 清理未引用快照。
- **54/54 PM Node matters 可执行**：真实 `pm-node 0.1.0`（`PmNode.start`）加载 54 条全 app matters —— 41 个 Studio Web Bridge actions（36 核心 + 5 个桌面 shell Matter 的离线改写：`video.preflight`/`video.validate`/`video.designLint`/`video.avReport`/`studio.listCommands`）+ 13 个 Android AAR Java/JNI actions（`PmWebViewAction`、`PmUiAction`、`PmAnnotationController`、原生审批弹窗）。桌面 `pm-pack/pack.yaml` 仍保持 36 app + 5 shell 不变。
- **原生离线渲染引擎（无 Remotion/Chromium/FFmpeg/Node）**：独立 `render.html` WebView 用共享 `TechShortVideo` + Player Thumbnail 绘制精确帧 → `PixelCopy` 捕获 → 超出屏幕尺寸自动分块拼接（0.5×/1×/1.5×/2×，已验证 2160×3840 2× 与 1920×1080 横屏临时旋转）；`MediaCodec` H.264/yuv420p + `MediaMuxer` MP4；WebAudio `OfflineAudioContext` 离线混音 + BS.1770 响度归一化 → MediaCodec AAC-LC 48k；支持 still/video/preview/缩略图/`captureFrame`/取消/重试/缓存清理/`READY` preflight。
- **真实成片验证**：`studio.verifyJob` / `video.avReport` 对输出 MP4 执行 MediaExtractor probe + 帧计数/SHA-256 + MediaCodec AAC 解码 PCM + BS.1770 响度/真峰值 + 事件模板互相关 A/V 同步，并按提交 scale/metadata 校验输出分辨率（实测 9 项 checks 全 PASS，2× 2160×3840 输出验证 resolution PASS）。
- **AAR 修复**：基于 upstream `1da1eee` + `android/patches/hb-pm-node-web-bridge-android.patch` 重编 AAR，补齐 Android JNI 路径的 Web Bridge action/approval 回退。
- **安全与限制**：Studio/render WebView 只允许 `127.0.0.1:<webPort>` 同源导航，外部 http(s) 链接交给系统浏览器，禁止 mixed content/多窗口；Manifest 仅保留 `INTERNET`，Network Security Config 只允许 loopback 明文；调度 scale 后输出宽或高超过 3840 会被拒绝。
- **验证**：`npm run android:acceptance`（**8 mobile API tests + APK 构建 + 34 静态 APK 检查**）；真机 `npm run android:device-e2e` **80 checks PASS**（Xiaomi 23113RKC6C / Android 16 / arm64；含真实 PNG/MP4 渲染、缩略图、验证、预览、取消、2× 分块、2× 验证、素材快照/重试读取、16:9 横屏、文件选择器上传 SVG、MediaStore 下载、原生审批/标注、0 console/page error）。
- **边界**：APK 使用 Android WebView/PixelCopy/MediaCodec 渲染，不承诺与桌面 Remotion/Chromium/FFmpeg 像素级一致；CRF 映射为 VBR 码率近似，AAC 有约 64ms 尾部填充（verify duration 容差 0.08s），BS.1770 为 JS 实现（与 ffmpeg 差异约 0.6 LU 内）；1080p 约 4fps，长片批量导出仍建议桌面；loopback 文件服务仍无进程间鉴权，debug 签名/debuggable/WebView 调试为开发版配置；单 WebView/无多标签共享；其他 ROM/iOS 未验证；人工 1× 视听与 Safari/iOS 真机验收仍 BLOCKED。
- **文档与证据**：[`docs/mobile/ANDROID_APK.md`](./docs/mobile/ANDROID_APK.md)、`docs/mobile/evidence/`（`device-studio.png`、`device-native-approval.png`、`device-native-annotation.png`、`device-render-thumbnails.png`、`device-e2e.json`、`apk-check.json`）、`docs/mobile/fixtures/upload-fixture.svg`；AAR 在 `android/libs/`（MIT，`PM-NODE-LICENSE.txt`）。

## v0.2 新特性

规划与验收清单见 [docs/v0.2-plan.md](./docs/v0.2-plan.md)。

| 能力 | 用法 |
|---|---|
| Schema 0.2 + 迁移 | `schemaVersion: "0.2"`；0.1 自动规范化；`npm run migrate -- --spec x.json --out y.json` |
| `annotation` 元素 | `{ type: "annotation", targetId, label, tone?, side: "top｜right｜bottom｜left", rect }`，画标注框 + 虚线引线 + 箭头 + 目标描边 |
| `image` 元素 | `{ type: "image", assetId, fit: "cover｜contain", radius?, border?, alt? }`，素材类型必须是 `image` |
| 字幕样式 | `captions: { style: "boxed｜plain", maxLines: 1｜2 }` |
| 布局提示 | `scenes[].layout: { columns: 1｜2｜3, density: "compact｜normal｜roomy" }`；`relayout --columns --density` 可覆盖 |
| 设计审查 | `npm run lint:design -- <spec…>`；`npm run lint:design:strict -- <spec…>` 把警告也当失败。对比度、文本重叠、字幕超行、过短可见、从未可见、小字 |
| 分镜文档 | `npm run storyboard -- --spec x.json [--out x.md]` → Markdown 分镜（场景表、旁白、来源、素材、统计） |
| 字幕导出 | `npm run captions:export -- --spec x.json --out x.srt`（与 `npm run captions` 导入可往返） |
| 脚手架 | `npm run new -- --template mechanism --id my-video [--topic …] [--theme …] [--out …]`，5 个模板均生成 0 警告可编译 spec |
| 迁移 | `npm run migrate -- --spec old.json [--out new.json]` |

设计审查规则（`src/compiler/designLint.ts`）：`COLOR_CONTRAST`（error <3.0，warning <4.5）、`TEXT_OVERLAP`（error）、`CAPTION_TOO_LONG`、`SHORT_VISIBILITY`、`NEVER_VISIBLE`、`SMALL_TEXT`（warning）。

## 示例

### 基础 fixtures（v0.1 ×5 + v0.2 ×1）

| 文件 | schema | 模板 | 画布 | 主题 | 时长 | 音频 |
|---|---|---|---|---|---|---|
| `examples/rest-api.json` | 0.1 | mechanism | 1080×1920 9:16 | clean-light | 1080 帧 / 36s | 合成音乐 + 音效 |
| `examples/comparison.json` | 0.1 | comparison | 1080×1920 9:16 | clean-dark | 300 帧 / 10s | 静音 |
| `examples/code-execution.json` | 0.1 | code | 1080×1920 9:16 | clean-dark | 240 帧 / 8s | 静音 |
| `examples/product-demo.json` | 0.1 | product | 1080×1920 9:16 | clean-light | 300 帧 / 10s | 合成音乐 + 音效 |
| `examples/data-story.json` | 0.1 | data | 1920×1080 16:9 | clean-light | 300 帧 / 10s | 静音 |
| `examples/v02-features.json` | **0.2** | mechanism | 1920×1080 16:9 | clean-light | 294 帧 / 9.8s | 静音（plain 字幕） |

`v02-features` 展示 v0.2 新特性：`annotation` 标注框 + 引线指向「网关」节点、`image` 引用本地矢量标记、`captions: { style: "plain", maxLines: 2 }`、`layout: { density: "normal" }`。
schema 0.1 的文件不需要修改即可编译（编译器自动规范化到当前 schema）。

`examples/derived/` 是由工具生成的变体（同样的内容，不同画布或语音）：

| 文件 | 来源 | 生成命令 |
|---|---|---|
| `rest-api-16x9.json` | rest-api 重排为 1920×1080 | `npm run relayout -- …` |
| `rest-api-1x1.json` | rest-api 重排为 1080×1080 | `npm run relayout -- …` |
| `data-story-9x16.json` | data-story 重排为竖屏 | `npm run relayout -- …` |
| `code-execution-16x9.json` | code-execution 重排为横屏 | `npm run relayout -- …` |
| `rest-api-voice.json` | rest-api + 离线中文语音，场景按语音重算（1342 帧 / 44.7s） | `npm run voiceover -- …` |

`rest-api` 是主示例：36 秒、120 BPM、30fps，7 个场景中有一个 6 帧的显式转场重叠，所以场景时长之和是 1086，编译后正好 1080 帧。它是教学示意，服务端行为是本地 mock，不宣称所有 API 行为一致。

所有演示数据（对比数值、产品界面、图表）都显式标注「演示数据 / 演示界面」。

### 0.3 生产示例

| 文件 | 模板 | 画布 / 主题 | 时长 / 节拍 | 内容 | 验证与交付 |
|---|---|---|---|---|---|
| `examples/https-first-request-2026.json` | mechanism | 1080×1920 9:16 · clean-dark | 1050 帧 / 35s · 120 BPM · 2 场景 | 一次 HTTPS 请求的时序复盘 | `https-delivery/`（工程、provenance、事实核查） |
| `examples/trammel-18s-2026.json` | mechanism | 1080×1920 9:16 · clean-light | **554 帧 / 18.47s** · 130 BPM · 40 拍 · 1 场景 | 阿基米德椭圆规：同一机构先画圆、再画椭圆 | `trammel-18s/`（几何 23、像素/音效 30、重定时 12、Studio E2E 65） |
| `examples/trammel-preview.json` | mechanism | 1080×1920 9:16 · clean-light | 180 帧 / 6.000s · 静音 | 主片派生预览：微距 → 拉远 → 两滑块 / 连杆 → 圆轨迹 | 同一 Studio 队列导出；`trammel-18s/preview-6s.mp4` |

`trammel-18s-2026` 是 0.3 的完整 SVG 机构示例：`trammel-stage` 把导轨、滑块、连杆、笔尖、圆/椭圆轨迹拆成可编辑节点（17 个顶层节点 / 49 条属性轨道），五段真实 follow 相机、两条字幕与五个 SFX。几何上 A 始终在水平导轨、B 始终在垂直导轨、`|AB|=L=500`；笔尖 `t=0.5` 得圆、`t=0.75` 得 125×375 椭圆。椭圆轨迹是同一条圆路径的仿射缩放，不是 morph；起笔角取 45°，避免 0°/90° 时连杆与导轨重合。

可直接复核：

```bash
npm run validate -- examples/trammel-18s-2026.json examples/trammel-preview.json
npx tsx scripts/verify-trammel.ts
npx tsx scripts/verify-trammel-pixels.ts --mp4 trammel-18s/final.mp4 --retimed trammel-18s/retimed.mp4
npx tsx scripts/verify-trammel-retimed.ts
```

本轮已把可播放成片 `trammel-18s/final.mp4`、`retimed.mp4`、`studio-operation-record.mp4`、`keyframes-retimed/` 与验证报告一并提交；`preview-6s.mp4`、完整 `keyframes/` 与 `trammel-18s.zip` 仍为本地生成/归档，不在当前提交。生成脚本、VideoSpec、验证 JSON、probe 与文档同样在仓库内。

下面的最小例子直接使用当前 schema 0.3；0.1 文件无需修改仍可编译（编译器会规范化为 0.3）。

## VideoSpec 最小例子

```json
{
  "schemaVersion": "0.3",
  "id": "hello",
  "language": "zh-CN",
  "topic": "示例主题",
  "audience": "开发者",
  "keyQuestion": "它如何工作？",
  "takeaway": "一句可复述的结论。",
  "template": "mechanism",
  "output": { "width": 1080, "height": 1920, "fps": 30, "format": "mp4" },
  "themeId": "clean-light",
  "targetDurationSec": 10,
  "bpm": 120,
  "scenes": [
    {
      "id": "intro",
      "kind": "mechanism",
      "purpose": "先展示结果",
      "durationFrames": 300,
      "focusIds": ["client", "server"],
      "elements": [
        { "id": "client", "type": "node", "title": "客户端", "rect": { "x": 132, "y": 380, "w": 816, "h": 150 } },
        { "id": "server", "type": "node", "title": "服务器", "rect": { "x": 132, "y": 660, "w": 816, "h": 150 } },
        { "id": "flow-main", "type": "flow", "bleed": true, "rect": { "x": 0, "y": 0, "w": 1080, "h": 1920 }, "edges": [{ "fromId": "client", "toId": "server" }] }
      ],
      "actions": []
    }
  ]
}
```

完整字段说明见 [docs/video-spec.md](./docs/video-spec.md)。

## 工程结构

```text
techshort-engine/
  AGENTS.md                # 产品 / 导演 / 工程规范
  README.md
  ROADMAP.md
  CHANGELOG.md             # 已验证版本变更
  CONTRIBUTING.md          # 开发、测试、提交与浏览器 E2E 约定
  THIRD_PARTY_NOTICES.md   # 依赖 / 素材 / 字体许可指针
  LICENSE                  # MIT（版权主体待确认）
  .env.example             # 环境变量清单（不自动加载 .env）
  .gitattributes           # 文本 LF 与二进制标记
  .editorconfig
  .github/workflows/ci.yml # Node 20/24 检查 + Studio 构建 + Chromium 冒烟
  package.json             # npm scripts 与锁定依赖
  package-lock.json
  tsconfig.json            # TS strict + noUncheckedIndexedAccess
  remotion.config.ts
  eslint.config.js
  scripts/check-format.ts  # LF / 末尾换行 / 尾随空白 / Tab 检查
  src/
    schema/                # Zod 数据契约（VideoSpec / Scene / Element / Action）
    compiler/              # 纯函数：校验、拍点、焦点、镜头、音频、字幕、Timeline
    theme/                 # tokens、两套主题、安全区与纵横布局
    engine/                # Root、Stage、Camera、SceneRegistry、AudioMixer、调试层
    primitives/            # FocusMask、FlowPath、CodeDiff、Compare、UIAction、KineticText、DataViz …
    templates/             # mechanism / comparison / code / product / data
  examples/                # 基础 fixtures + 0.3 生产示例（HTTPS / trammel）+ derived/（重排与语音变体）+ captions/
  public/assets/audio/     # 由 scripts/make-assets.mjs 用 ffmpeg 合成
  public/assets/voice/     # 由 npm run voiceover 生成（不提交）
  scripts/                 # validate / still / render / qa / measure / relayout / captions / data / voiceover / assets
  studio/                  # v0.3 Studio：server/（Node API、安全、队列）、src/（React UI）、e2e/（真实浏览器 E2E）
  tests/                   # vitest 测试
  docs/                    # 规格、模板指南、素材说明、真实验证报告
  out/                     # 渲染结果（gitignore）
  studio/projects|cache|renders|recovery|snapshots|exports|dist/  # 运行时（gitignore）
```

## 核心职责

| 组件 | 行为 |
|---|---|
| `Stage` | 全画布背景、裁剪边界；安全区由 `theme/layout` 计算 |
| `Camera` | 有限边界缩放 / 平移，世界坐标 → 屏幕坐标只应用一次（`cameraTransform` 有单测） |
| `FocusMask` | `hidden` 完全不渲染、`context` 低干扰、`active` 强调、`resolved` 回归；支持双焦点 |
| `FlowPath` | SVG 路径进度、真实有向路径、节点中心连线、数据包随进度移动；不穿无关节点 |
| `CodeDiff` | 受控文本差异、当前行高亮、变量状态、输出逐行揭示；不执行输入代码 |
| `Compare` | 同任务 / 同单位 / 同尺度双轨 A/B、差值、条件说明 |
| `UIAction` | 可测试的 cursor / typing / click / scroll；点击后状态变化；合成界面明确标注 |
| `KineticText` | 中文 / 英文分段依次出现，布局稳定不跳动 |
| `AudioMixer` | 帧精确音频事件；音乐在旁白区间按预编译音量分段 ducking；无音频可静音渲染 |
| `DataViz` | 有单位轴、网格、标注、来源说明、逐项揭示与高亮 |
| 代码分词 | Code Hike（`codehike`）在渲染前由 CLI 确定性分词，渲染组件只消费纯数据；Studio 预览回退到内置分词器（`src/engine/syntax.ts`） |

## 字体与主题

- 三套主题：`clean-light`、`clean-dark`、`warm-paper`（可用 `still --theme <id>` 预览）。
- `npm run fonts` 从本机可再分发的 Noto Sans SC 生成 CJK 子集（默认 `C:\Windows\Fonts\NotoSansSC-VF.ttf`，可 `--font` 指定），输出到 `public/assets/fonts/`（gitignore）。16.9 MB → 约 146 KB / 486 字符。
- 字体文件存在时渲染使用子集并 `delayRender` 等待加载；不存在时自动回退系统字体。仓库不重新分发任何字体文件。

## 品牌与安全区

- 竖屏安全区为对称 cover-safe：`left 132 / right 132 / top 140 / bottom 300`（1080×1920）。21:9 手机在 cover（铺满）播放时单侧裁 ~129px，132 保证两种播放模式都不切字；横屏同样校验上下 132px。
- 带文字的元素越出 cover-safe 窗口会被编译器拒绝（`ELEMENT_OUT_OF_COVER_SAFE`），`tests/coverSafe.test.ts` 对全部示例断言。

## 模板加深（每个模板的数据驱动特征）

| 模板 | 特征 | 实现 |
|---|---|---|
| mechanism | 节点按 flow 顺序显示 `#1 #2 #3` 步骤编号 | `flowOrder()` → `NodeBlock` |
| code | 行号旁显示 diff 标记（success → `+`，error → `-`） | `diffMarker()` → `CodeDiff` |
| comparison | 双条下方显示同尺度刻度尺（0–max） | `scaleTicks()` → `CompareBlock` |
| product | 状态变化时面板标题栏显示 `state: <新状态>` 徽标 | `UIAction` |
| data | 柱状图以第一个分类值画虚线基线并标注「基线 N」 | `baselineValue()` → `DataViz` |

纯函数在 `src/engine/templateMath.ts`，由 `tests/templateMath.test.ts` 覆盖。

## 布局引擎（同内容重排）
`src/compiler/relayout.ts` 把任意 spec 重新排版到目标画布：

- 标题类文本占满顶部整行，按真实文本高度堆叠；
- 其余元素按阅读顺序排入网格：竖屏/方形单列，横屏双列；
- 元素保留原始宽高比，空间不足时整体等比收缩，从不重叠；
- 加 `--spread` 可把剩余垂直空间分配到行间距（有上限）；
- 安全区、字幕区、主题按目标画布重新计算；
- `move` 动作随元素位移同步平移；
- 场景时长、旁白、来源、素材、动作 id 全部保持不变。

所以同一份 `rest-api.json` 可以产出 9:16、16:9、1:1 三个版本，而不是裁切。

## 转场与镜头

- 转场：`cut`、`fade`、`slide`、`wipe`、`zoom`，`transitionIn.durationFrames` 声明与上一场景的重叠帧数；纯函数 `src/engine/transitions.ts` 有单测。
- 镜头：`camera` 动作支持命名预设（overview/detail/close）、显式 `zoom`，以及 `path` 多目标连续运镜；关键帧由编译器生成，边界会被钳制到画布内。

## 数据如何驱动画面

- **时间单位只有帧**。`durationFrames`、`atFrame` 都是整数帧；毫秒（旁白）和拍点统一换算，拍点用绝对时间 `round((offsetSec + i*60/BPM) * fps)`，不逐拍累加误差。
- **区间是 `[start, end)`**。场景默认首尾相接；只有 `transitionIn.durationFrames > 0` 时才允许与上一场景重叠，总帧数由编译结果导出。
- **焦点即可见性**。元素不在 `focusIds`、`contextIds`、任何 focus action 或历史焦点里，就完全不渲染，而不是调暗。
- **动作相对于场景**。编译时转成全局帧；`targetId` 必须指向同场景元素，`from/to` 状态链、flow 到达顺序、动作重叠都会被校验。
- **渲染只读 Timeline**。`compile()` 不访问网络、不依赖 React、不做 I/O、不含随机数；相同输入得到相同关键帧。

## 扩展场景 / 模板

1. 在 `src/schema/common.ts` 的 `TemplateSchema` 增加 kind。
2. 在 `src/compiler/templateRules.ts` 写结构规则与 `props` 的 strict schema。
3. 在 `src/templates/` 实现组件，并在 `src/templates/index.ts` 注册。
4. 在 `examples/` 增加 fixture，在 `tests/` 增加至少一个合法与一个非法用例。
5. 运行 `npm test`、`npm run validate -- examples/<new>.json`，再渲染关键帧人工检查。

详细步骤见 [docs/template-guide.md](./docs/template-guide.md)。

## 素材与许可

- 音频全部本地合成，许可 CC0-1.0，无第三方采样：背景音乐 `bgm-calm-120.mp3` 由 `scripts/make-bgm.mjs` 逐采样合成（120 BPM，Am–F–C–G 和弦 Pad + 琶音 + 贝斯 + 轻打击，`loudnorm` 到 -20 LUFS）；音效由 `scripts/make-assets.mjs` 用 ffmpeg 生成并峰值归一化到 -6 dBFS。
- 字体使用系统字体，不随仓库分发。
- 没有下载任何模型、图片、音乐或字体。
- 重新生成音频：`npm run assets`（= `node scripts/make-bgm.mjs && node scripts/make-assets.mjs`，需要 ffmpeg）。

## 确定性约束

渲染代码中禁止 `Math.random`、`Date.now`、`new Date`、`setTimeout`、`setInterval`、`requestAnimationFrame`、`fetch`、CSS animation / transition。`tests/determinism.test.ts` 会扫描源码强制检查；动画一律由 `useCurrentFrame` + 编译后的数据计算。

## 已知边界（v0.2）

- 自定义主题 JSON 文件未实现（三套内置主题）；已修正 clean-light / warm-paper 的 tone 对比度到 AA ≥ 4.5:1。
- 第 6 个模板（terminal / checklist）尚未加入。

- 语音是可选的离线 Windows SAPI 流程（`npm run voiceover`），只在 Windows 且有中文语音时可用；派生示例 `rest-api-voice.json` 因此长到 44.7s。生成的 WAV 不随仓库提交。
- Code Hike 在 CLI 侧预分词（`src/prepare/codeTokens.ts`），Remotion 包内不含高亮器；Studio 预览没有预分词时使用内置展示分词器。两者都不执行输入代码。
- CJK 子集需要本机已有可再分发的字体文件；子集在本地生成、不提交。
- 文字溢出检查有两层：编译期的字符宽度估算，以及 `npm run measure` 用本机真实浏览器字体度量。
- 重排是自动流式布局，不是人工精修；关键帧需要人工检查。
- 真机验证：`npm run device:check`（contain/默认播放）与 `npm run device:cover`（点击播放器全屏控件，cover 铺满）已在 PHK110（Android 16，19.5:9）实测；BKL-AL20（Android 10，18:9）做了 contain 验证。`device:cover` 的全屏控件坐标按 ColorOS 16 推算，其他 ROM 可用 `--fullscreen-x/--fullscreen-y` 覆盖。尚未在抖音/视频号等第三方 App 内实际预览。
- 只支持本地 CLI / Studio，不含数据库、账号、云渲染或发布。
- **人工 1× 连续视听评审**：本仓库的无头自动化环境只能提供抽帧、SSIM、像素/波形探针、自动解码与内置 A/V 同步报告；人工连续观看与主观听审标记为 **BLOCKED**，可播放成片与待验收清单见 `FINAL_ACCEPTANCE.md` §0.4。
- Chromium 161（Playwright 1260）对超大 textarea 的布局回归已通过 `formatJsonForEditor`（小对象/数组紧凑内联）与延迟渲染详情规避，CI 使用同一 Chromium 版本。

- 修改 `output.fps` 会改变同一份帧数对应的真实秒数；需要保持秒数时应按比例重写场景帧数。

验证与真实渲染记录见 [docs/verification.md](./docs/verification.md)。

## 配置与环境变量

服务默认只读本机环境变量，**不会自动加载 `.env`**。可用 `.env.example` 作为清单，在 shell 中设置，或用 `node --env-file=.env` 启动脚本：

| 变量 | 默认 | 用途 |
|---|---|---|
| `PORT` | `4310` | 本地 Studio 服务端口（仅绑定 `127.0.0.1`；`npm run studio:web -- --port 4311` 也可） |
| `STUDIO_E2E_BROWSER` | `edge` | E2E/冒烟浏览器：`edge` / `chromium` / `firefox` / `webkit` |
| `STUDIO_EDGE_PATH` / `STUDIO_CHROMIUM_PATH` | 本机默认路径 | 显式指定浏览器可执行文件（CI 或非默认安装） |
| `STUDIO_E2E_PORT` / `STUDIO_EDIT_E2E_PORT` / `STUDIO_SMOKE_PORT` | `4325` / `4326` / `4327` | 三套 E2E 各自端口，避免冲突 |
| `TECHSHORT_BROWSER` | 自动探测 | `npm run measure` 使用的本机浏览器路径 |

不提供任何云服务、账号或 API Key 配置；渲染不读取网络。

## 许可证与第三方

- 代码使用 [MIT](./LICENSE)，版权主体为 **Lipo（2026）**。
- 第三方依赖、音频/图片素材、字体与语音的许可说明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) 与 [docs/assets.md](./docs/assets.md)。本项目由个人维护，Remotion 采用其 Free License 的个人使用范围；公司/超过其规模阈值的使用需自行确认并购买许可。
- 仓库中**没有** “No Code / No Decode” 或类似附加限制；也没有自行添加任何与 MIT 冲突的条款。若权利人需要附加条款，应先给出准确文本并确认与 MIT 兼容。

## 参与贡献与变更记录

- CI 工作流：`.github/workflows/ci.yml`（PR / push master / 手动：check Node 20/24、studio-smoke、studio-render、studio-editing、studio-release、studio-feature、studio-perf、studio-motion 三片矩阵、studio-capabilities、**programatter-contract / programatter-e2e**、**android-apk**）；`nightly.yml`（每日完整回归 + Programatter 证据包）；`release.yml`（tag / 手动完整回归 + 含 Programatter 的证据打包与 SHA256SUMS）。
- 开发、测试、提交规范与浏览器 E2E 运行方式见 [CONTRIBUTING.md](./CONTRIBUTING.md)。
- 版本变更见 [CHANGELOG.md](./CHANGELOG.md)；后续计划见 [ROADMAP.md](./ROADMAP.md)。
- 内容/设计/工程硬性规则见 [AGENTS.md](./AGENTS.md)。

