# TechShort Engine Roadmap

原则：已交付的能力都经过本地验证；未完成项不写成已完成。

## v3.0（当前版本）：TechShort Studio 3.0（已交付）

**主题：同一引擎之上的本地可视化作者层**。完整文档、完成矩阵与限制见 [docs/studio.md](./docs/studio.md)。

- **本地 Studio**：`npm run studio:web` → `http://127.0.0.1:4310`（仅 localhost）；`npm run studio:build`、`npm run studio:e2e`；保留原有 `npm run studio`（官方 Remotion Studio）。
- **不另起数据模型**：Project = `VideoSpec` + UI 状态；继续使用同一编译器 / `Timeline` / 主题 / 模板 / `TechShort` 渲染组件；`@remotion/player` 预览与成片同源。
- **统一编辑事务**：`studio/src/commands.ts` 纯 command/patch（新增/删除/更新/移动/裁剪/复制/锁定/对齐/分布/轨道输出）；每个手势一次撤销事务；schema + 编译 + 帧范围/重叠/锁定校验，失败零半更新。
- **画布与时间轴**：安全区/cover/网格/选框覆盖层；Shift 多选、框选、批量移动/复制/删除/对齐/分布；元素拖拽缩放与吸附、文本双击内联编辑、图片/音频素材拖放；标尺/节拍/播放头、场景/焦点/对象/动作/镜头/字幕/音频波形多轨；镜头/动作/字幕/音效轨框选与整组时长 ×0.5/×0.75/×1.5/×2；可编辑镜头关键帧、字幕裁剪/切分/文本、音频 sourceIn/out 裁剪/音量/淡入淡出；轨道锁定、预览隐藏、输出隐藏。
- **Inspector / JSON / 诊断 / 曲线**：按元素与动作 kind 的属性表单、原始 JSON 校验应用、编译与设计诊断定位、缺失素材、服务端复核、WCAG 对比度、SRT 导出；ease 预设 + cubic-bezier 曲线手柄（元素与镜头共用确定性帧实现）。
- **项目管理与分镜**：示例/Studio 项目列表、新建/复制、另存为（示例覆盖确认）、快照与回滚、崩溃恢复草稿；真实 `renderStill` 场景缩略图、Markdown/SRT 导出；素材上传/替换/波形（白名单 + 危险 SVG 拒绝）。
- **渲染中心**：本地队列（`@remotion/bundler` 缓存 + `renderStill` / `renderMedia`）、阶段/进度/日志/ffprobe 元数据、响度归一化、取消清理、重试、历史持久化、提交时 spec 快照冻结；默认并发 1。
- **安全**：API 请求头 + Origin 校验；媒体只读查询令牌仅限 `/api/media/file`；`resolveInside` + realpath 约束路径；JSON/上传大小限制；覆盖示例需显式确认并先建快照。
- **验证**：`npm run studio:e2e` **337 项**（Edge 208 + 129）真实浏览器 + 真实渲染检查通过；同一套 129 项编辑闭环在 **Chromium 121 / Firefox 162 / WebKit 27.2** 全量通过，四引擎各 13 项冒烟；**Studio 3.0 另加 `npm run studio:acceptance` 64 项 + 450 帧真实 PNG/MP4 导出**（[STUDIO_3_0_ACCEPTANCE.md](./STUDIO_3_0_ACCEPTANCE.md)）；含 `tests/studioCommands`/`easing`/`studio30` 单元。证据见 `docs/studio/`（截图、summary、各浏览器 summary 与冒烟 JSON、Player/still 同帧对照、1080×1920 静帧与 6 秒/2 秒 H.264/AAC 样片）。

## v0.2 生产特性（已交付）

**主题：从「能渲染」到「可生产」**。完整规划见 [docs/v0.2-plan.md](./docs/v0.2-plan.md)。

- **Schema 0.2 与向后兼容**：`schemaVersion` 接受 `0.1` / `0.2`；0.1 编译时自动规范化为 0.2，v0.1 示例保持原样可编译。
- **`annotation` 元素**：标注框 + 引线 + 箭头 + 目标描边，随目标移动；校验目标存在、非 annotation、非 bleed。
- **`image` 元素**：本地图片素材（`cover` / `contain`、圆角、边框、alt），校验素材类型与存在性；随附自制 CC0 矢量标记。
- **字幕样式**：`captions.style`（boxed / plain）与 `captions.maxLines`（1 / 2）。
- **设计审查 `npm run lint:design`**：WCAG 对比度（error <3.0 / warn <4.5）、文本重叠、字幕超行、元素过短可见、从未可见、小字。
- **主题对比度修正**：clean-light 与 warm-paper 的 success / error / warning / muted 色调加深到 AA ≥ 4.5:1；浅色主题示例全部 0 警告。
- **工作流 CLI**：`storyboard`（Markdown 分镜）、`captions:export`（SRT 导出）、`new`（5 模板脚手架）、`migrate`（0.1→0.2）。
- **布局提示**：`scenes[].layout.columns`（1–3）与 `density`（compact / normal / roomy）；标注不进入网格，按目标位置自动贴靠并可翻转/换侧。
- **示例**：`examples/v02-features.json`（16:9 mechanism：annotation、image、plain 字幕、layout 提示）。
- 修复：code-execution 标题从未进入可见状态；rest-api 404 场景两卡片重叠；data-story 标题/说明重叠。

## v0.1 基础能力（已交付）

- 版本化 JSON 数据契约（Zod）：`VideoSpec`、`SceneSpec`、9 种元素、16 种动作、素材、来源、旁白。
- 纯函数编译器：场景区间与显式转场重叠、绝对拍点、焦点状态区间、镜头关键帧、音频 ducking 分段、字幕事件。
- 跨引用校验：重复 id、未知目标、状态链、flow 到达顺序、动作重叠、越界帧、安全区、素材路径、未引用来源/素材、模板结构规则。
- Remotion 渲染器：单一 `TechShort` composition + 示例 composition，`calculateMetadata` 从 spec 推导尺寸 / fps / 帧数。
- 核心原语：FocusMask、FlowPath、CodeDiff、Compare、UIAction、KineticText、AudioMixer、DataViz；确定性代码分词器。
- 5 个模板与 fixture；9:16、16:9 独立安全区；三套主题（clean-light、clean-dark、warm-paper）。
- **Code Hike 适配器**：`codehike` 在渲染前确定性分词，CodeDiff 消费纯 token 数据（Studio 无预分词时回退内置分词器）。
- **CJK 字体子集**：`npm run fonts` 从本机可再分发字体生成子集（本地生成，不提交）。
- **语义重排引擎**：同一 spec 输出 9:16 / 16:9 / 1:1，不裁切、不重叠；输出使用 cover-safe 安全区。
- **cover-safe 安全区**：竖屏左右、横屏上下 132px 基准边距，覆盖 21:9 手机 cover 播放的单侧裁切；编译器拒绝越界文本（`ELEMENT_OUT_OF_COVER_SAFE`）。
- **模板加深**：mechanism 步骤编号、code diff 标记、comparison 刻度尺、product 状态徽标、data 基线虚线。
- **真实文本测量**：`npm run measure` 用本机 Chrome/Edge 字体度量检查溢出；`npm run device:check` / `device:cover` 真机 contain / cover 采集。
- **字幕导入**：SRT / WebVTT → narration，并按时间重新关联场景；CSV / JSON Lines 图表数据导入。
- **离线中文语音**：Windows SAPI（Huihui zh-CN），语音优先重算场景时长与旁白区间。
- **响度归一化**：渲染后 ebur128 实测 → 增益 + 真峰值限制 → 复测，QA 自动校验 -15±2 LUFS / ≤ -1 dBTP；音效起点对齐自动化。
- **背景音乐**：`make-bgm.mjs` 逐采样合成 120 BPM 和弦/琶音/贝斯/轻打击（CC0），替代旧的正弦持续音。
- CI 工作流（typecheck / lint / test / validate / lint:design，Node 20 与 24）。

## 后续候选（未排期）

- 自定义主题 JSON 文件（`themeId` 扩展为文件路径并贯穿编译器校验）。
- 第 6 个模板（terminal / checklist）与模板插件机制。
- 数据库导出等更多数据源；多语言旁白与字幕。
- 第三方 App（抖音 / 视频号）内实拍预览与真机自动化。
- Studio 镜头多步 path 曲线、多关键帧曲线图与自由缩放数值（v0.3.2 已支持各轨框选和 ×0.5/0.75/1.5/2 整组缩放，见 docs/studio.md）。
- 音频录制/波形编辑与更多本地素材管理。
- Safari 真机 / iOS 触摸与音频、第三方 App 内预览自动化（四引擎本地无头已验证，真机仍待验证）。

## 探索

- 素材与许可管理器。
- 多用户协作（仍是本地优先）。

## 明确不做

SaaS、云渲染 / 云 GPU、付费模型或 API、账号体系、数据库、多人实时协作/云端项目库、社交自动发布、多租户、模型调度器。（本地单用户 Studio 工作台已在 v0.3 交付，不属于此列。）
