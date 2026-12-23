# TechShort Engine Roadmap

原则：v0.1 只交付已验证的本地能力。下面的「未来」不代表已完成，也不会被写进 v0.1 的验收。

## 已实现（本轮交付）

- 版本化 JSON 数据契约（Zod）：`VideoSpec`、`SceneSpec`、9 种元素、16 种动作、素材、来源、旁白。
- 纯函数编译器：场景区间与显式转场重叠、绝对拍点、焦点状态区间、镜头关键帧、音频 ducking 分段、字幕事件。
- 跨引用校验：重复 id、未知目标、状态链、flow 到达顺序、动作重叠、越界帧、安全区、素材路径、未引用来源/素材、模板结构规则。
- Remotion 渲染器：单一 `TechShort` composition + 5 个示例 composition，`calculateMetadata` 从 spec 推导尺寸 / fps / 帧数。
- 8 个核心原语 + Stage、DataViz；确定性代码分词器。
- 5 个模板与 5 个可校验 fixture；9:16、16:9 独立安全区；三套主题（clean-light、clean-dark、warm-paper）。
- **Code Hike 适配器**：`codehike` 在渲染前确定性分词，CodeDiff 消费纯 token 数据（Studio 无预分词时回退内置分词器）。
- **CJK 字体子集**：`npm run fonts` 从本机可再分发字体生成子集（本地生成，不提交）。
- **语义重排引擎**：同一 spec 输出 9:16 / 16:9 / 1:1，不裁切、不重叠；输出使用 cover-safe 安全区。
- **cover-safe 安全区**：竖屏左右、横屏上下 132px 基准边距，覆盖 21:9 手机 cover 播放的单侧裁切；编译器拒绝越界文本（`ELEMENT_OUT_OF_COVER_SAFE`）。
- **模板加深**：mechanism 步骤编号、code diff 标记、comparison 刻度尺、product 状态徽标、data 基线虚线。
- **真实文本测量**：`npm run measure` 用本机 Chrome/Edge 字体度量检查溢出。
- **字幕导入**：SRT / WebVTT → narration，并按时间重新关联场景。
- **离线中文语音**：Windows SAPI（Huihui zh-CN），语音优先重算场景时长与旁白区间。
- **响度归一化**：渲染后 ebur128 实测 → 增益 + 真峰值限制 → 复测，QA 自动校验 -15±2 LUFS / ≤ -1 dBTP。
- **可用音频素材**：ffmpeg 合成并归一化电平的音乐床与音效。
- 本地合成音频、ffprobe QA、音频事件对齐探针、关键帧与视频渲染。
- CI 工作流（typecheck / lint / test / validate，Node 20 与 24）。

## 下一步（尚未实现）

- **真机可读性检查**：在真实手机上播放检查；目前用 390px 缩放静图近似。
- **布局精修**：重排是流式自动布局，复杂场景需要人工微调或模板级布局规则。
- **更多数据源**：除 CSV / JSON Lines 外接入数据库导出。

## 探索

- 交互式分镜编辑器（表单 + 时间轴预览）。
- 素材与许可管理器。
- 本地预览服务器与多用户协作（仍是本地优先）。
- 国际化与多语言字幕。

## 明确不在 v0.1 范围

SaaS、云渲染 / 云 GPU、付费模型或 API、账号体系、数据库、拖拽式编辑器、社交自动发布、多租户、模型调度器。这些不会以「未来可做」的方式混进 v0.1 的完成度描述。
