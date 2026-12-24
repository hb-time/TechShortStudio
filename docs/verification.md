# 验证报告（真实执行结果）

执行日期：2026-12-22 / 23。环境：Windows (win32)，Node.js 24.24.0，npm 11.12.0，Remotion 4.0.551，React 19.3.1，TypeScript 5.9.3，Zod 4.6.7，Vitest 5.1.2，ffmpeg/ffprobe 7.0（gyan.dev essentials build）。Remotion 首次渲染时下载并使用 Chrome Headless Shell 158.0.8127.2。

本报告只记录实际运行过的命令与输出；没有运行的项会明确写「未验证」。

## 1. 工程检查

| 命令 | 结果 |
|---|---|
| `npm install` | 通过（依赖安装成功，`package-lock.json` 已生成） |
| `npm run typecheck` | 通过，0 错误 |
| `npm run lint` | 通过，0 错误 0 警告 |
| `npm test` | 17 个测试文件，125 个测试全部通过 |
| `npx remotion compositions src/index.ts` | 6 个 composition：TechShort + 5 个示例 |

测试覆盖：schema / 编译器 / 拍点 / 焦点 / 动作状态 / 布局 / 媒体 / 模板 / 相机几何 / flow 几何 / 确定性扫描 / 重排 / 字幕 / 代码分词 / CSV / 主题 / Code Hike 准备。

## 2. 五个主示例校验

`npm run validate -- examples/*.json`（逐个文件执行）：

```text
✓ examples/rest-api.json: rest-api · mechanism · 1080x1920@30 · 1080 帧 / 36.00s · 7 场景 · 36 元素 · 41 动作 · 7 字幕 · 11 音频 · 72 拍 · 0 警告
✓ examples/comparison.json: comparison · comparison · 1080x1920@30 · 300 帧 / 10.00s · 3 场景 · 8 元素 · 0 动作 · 2 字幕 · 0 音频 · 20 拍 · 0 警告
✓ examples/code-execution.json: code-execution · code · 1080x1920@30 · 240 帧 / 8.00s · 3 场景 · 7 元素 · 9 动作 · 2 字幕 · 0 音频 · 16 拍 · 0 警告
✓ examples/product-demo.json: product-demo · product · 1080x1920@30 · 300 帧 / 10.00s · 3 场景 · 9 元素 · 5 动作 · 3 字幕 · 3 音频 · 20 拍 · 0 警告
✓ examples/data-story.json: data-story · data · 1920x1080@30 · 300 帧 / 10.00s · 3 场景 · 14 元素 · 3 动作 · 3 字幕 · 0 音频 · 20 拍 · 0 警告
```

主示例的 1080 帧来自：7 个场景时长之和 1086 帧 − 1 个 6 帧转场重叠 = 1080 帧（36.00s）。

非法 spec（把 `request-flow` 的目标改成不存在的元素）：

```text
✗ out/invalid.json
ERROR ACTION_TARGET [scene request / action request-flow]: action request-flow 的目标元素 missing-flow 不存在
exit=1
```

## 3. 渲染与 ffprobe QA（含响度）

输出位于 `out/`（gitignore）。所有文件都用 `scripts/render.ts` 渲染、`scripts/qa.ts` 检查（13 项含响度）。

| 输出 | 内容 | 帧数 / 时长 | QA |
|---|---|---|---|
| `out/rest-api.mp4` | 主示例 36s | 1080 帧 / 36.000s | **13/13**：h264、1080×1920、30fps、yuv420p、AAC 48kHz、-15.0 LUFS、-1.2 dBTP |
| `out/rest-api-core-6s.mp4` | 核心 6s（帧 174–354） | 180 帧 / 6.000s | **13/13**：-15.2 LUFS、-1.5 dBTP |
| `out/rest-api-voice.mp4` | 离线中文语音版 | 1342 帧 / 44.733s | **13/13**：-16.0 LUFS、-1.3 dBTP |
| `out/code-execution.mp4` | code 模板 8s | 240 帧 / 8.000s | **8/8**（无音频事件） |
| `out/comparison.mp4` | comparison 10s | 300 帧 / 10.000s | **8/8**（静音） |
| `out/product-demo.mp4` | product 10s | 300 帧 / 10.000s | **13/13**：-15.0 LUFS、-1.5 dBTP |
| `out/data-story.mp4` | data 16:9 10s | 300 帧 / 10.000s | **8/8**（静音） |
| `out/audio-probe.mp4` | 音画对齐探针 | 30 帧 / 1.000s | **13/13**：-15.0 LUFS |

### 响度：修复前后

| 文件 | 修复前 | 修复后 |
|---|---|---|
| rest-api | -32.5 LUFS / -19.0 dBTP | **-15.0 LUFS / -1.2 dBTP** |
| product-demo | -53.4 LUFS / -36.3 dBTP | **-15.0 LUFS / -1.5 dBTP** |
| rest-api-core-6s | -24.7 LUFS / -19.3 dBTP | **-15.2 LUFS / -1.5 dBTP** |

根因：合成音乐床真峰值只有 -42.5 dBFS。修复分两步：(1) 重新生成素材，音乐床归一化到 -24 LUFS，音效峰值归一化到 -6 dBFS；(2) 渲染后执行确定性响度归一化（ebur128 实测 → 增益 + alimiter → 复测）。

## 4. 关键帧静图

| 文件 | 尺寸 | 帧 | 说明 |
|---|---|---|---|
| `out/keyframes/rest-hook.png` | 1080×1920 | 30 | 主示例钩子（9:16，clean-light） |
| `out/keyframes/rest-core.png` | 1080×1920 | 430 | 主示例核心（路由机制） |
| `out/keyframes/rest-conclusion.png` | 1080×1920 | 1020 | 主示例结论 |
| `out/keyframes/rest-debug.png` | 1080×1920 | 430 | 调试覆盖层 |
| `out/keyframes/comparison-dark.png` | 1080×1920 | 60 | clean-dark 主题 |
| `out/keyframes/data-16x9.png` | 1920×1080 | 60 | 16:9 独立布局 |
| `out/keyframes/product-ui.png` | 1080×1920 | 160 | 合成产品界面 + 光标 |
| `out/keyframes/relayout-rest-16x9.png` | 1920×1080 | 430 | 同一内容重排为横屏（双列） |
| `out/keyframes/relayout-rest-1x1.png` | 1080×1080 | 430 | 同一内容重排为方形 |
| `out/keyframes/relayout-code-16x9.png` | 1920×1080 | 60 | 代码内容重排为横屏 |

## 5. 语义重排

命令：

```text
✓ examples/derived/rest-api-16x9.json: rest-api 1080x1920 → 1920x1080 · 1080 帧 · 7 场景 · 1 警告（相机在边缘被钳制）
✓ examples/derived/rest-api-1x1.json: rest-api 1080x1920 → 1080x1080 · 1080 帧 · 7 场景 · 1 警告（同上）
✓ examples/derived/data-story-9x16.json: data-story 1920x1080 → 1080x1920 · 300 帧 · 3 场景 · 0 警告
✓ examples/derived/code-execution-16x9.json: code-execution 1080x1920 → 1920x1080 · 240 帧 · 3 场景 · 0 警告
```

自动化断言（`tests/relayout.test.ts`，7 个测试）：时间轴帧数、场景区间、旁白、来源、素材与原 spec 完全一致；两次重排结果相同；三个比例下任意两个非 bleed 元素不重叠；全部元素位于目标安全区；横竖往返后仍可编译；`move` 动作偏移随元素平移。

## 6. 真实文本测量

`npm run measure -- --spec <file>` 用本机 Edge 无头模式 + canvas 真实字体度量：

```text
✓ examples/rest-api.json: 29 个文本项，0 个溢出
✓ examples/comparison.json: 5 个文本项，0 个溢出
✓ examples/code-execution.json: 19 个文本项，0 个溢出
✓ examples/product-demo.json: 6 个文本项，0 个溢出
✓ examples/data-story.json: 11 个文本项，0 个溢出
```

## 7. 字幕导入

```text
✓ out/rest-api-imported.json: 导入 7 条字幕 · 编译 1080 帧 · 0 警告
```

SRT / WebVTT 解析、时间戳、多行合并、标签剥离、重叠检测由 `tests/subtitles.test.ts`（7 个测试）覆盖。

## 8. 离线中文语音

本机 SAPI 中文语音：`Microsoft Huihui Desktop (zh-CN)`。`npm run voiceover` 合成每句旁白，测量时长，再按语音重算场景时长（场景只增不减）与旁白区间：

```text
✓ examples/derived/rest-api-voice.json: 7 句离线语音 · 7 场景 · 1342 帧 / 44.7s
  n1: 4.85s  n2: 5.65s  n3: 5.18s  n4: 5.79s
  n5: 5.25s  n6: 5.28s  n7: 5.83s
```

渲染结果 `out/rest-api-voice.mp4`：44.733s，-16.0 LUFS / -1.3 dBTP，QA 13/13。语音 WAV 不提交仓库。

## 9. 双重渲染一致性

同一帧（主示例第 30 帧）分别来自 PNG 静图与 H.264 视频：

```text
SSIM All: 0.9922
PSNR average: 34.86 dB
```

差异来自有损编码（MJPEG 中间帧 → x264 CRF 19 → 4:2:0 色度抽样），不是两次不同渲染。

## 10. 音画时序（实测）

探针 spec：`tests/fixtures/audio-probe.json`，第 10 帧播放音效，无背景音乐。

- 期望起点：10 / 30 = **0.333333s**
- `ffmpeg silencedetect` 实测：**0.333396s**
- 误差：0.000063s ≈ **0.0019 帧**（阈值 ≤ 1 帧）

## 11. 整片检查与手机尺寸检查

- 用 ffmpeg 每秒抽帧拼成联系表（`out/contact-*.png`）检查了 5 条视频，发现并修复：按钮点击后保持按下态、compare 面板大片空白且底部文字贴边、data 首屏柱状图出现太慢、hook 的 UI 面板过高。
- 把 1080 宽静图缩到 390px 宽（≈ 手机 CSS 像素）检查，标题、正文、字幕均可读；context 状态的次要元素按设计低对比。
- 联系表复查后重新渲染并再次 QA：rest-api、product-demo、data-story、comparison、voice 版本全部通过。

## 12. 人工检查与修复记录

1. 节点状态徽标被卡片底边裁切 → 徽标移入标题行。
2. KineticText 中显式换行被折成一行 → 按行分组渲染。
3. 404 反例的连线穿过无关节点 → 改为并排布局。
4. 光标标签遮挡 UI 行 → 移到面板右下角。
5. context 状态的标题过暗 → 文字类 context 使用更高不透明度。
6. 点击按钮永久按下态 → 只在点击动画期间按下。
7. 合成素材电平过低导致响度不达标 → 素材归一化 + 渲染后响度归一化。
8. 零时长动作在起始帧不生效 → `actionProgress` 对零时长动作在起始帧返回 1；data 示例第 0 帧即显示完整柱状图（`out/keyframes/data-hook-0.png`），符合「0–2 秒直接展示结果」。

## 13. Code Hike 适配器

- 包名核实：`@codehike/code` 在 registry 上已不存在，当前包是 `codehike@1.1.0`（`codehike/code` 导出 `highlight`）。
- 在渲染前由 CLI 分词（`src/prepare/codeTokens.ts`），Remotion 包内不引入高亮器；Studio 无预分词时回退内置分词器。
- 静图命令输出：`✓ out/keyframes/code-highlight.png · frame 60 · 1080x1920 · scene input · codehike 3 块`。
- 单测（`tests/codeTokens.test.ts`）：每个 code 元素都被分词、token 拼接后与源码逐行相等、有颜色、两次分词结果完全一致；未知语言退化为纯文本行。
- 人工检查 `code-highlight.png`：关键字、函数名、数字按 github-dark 主题着色。

## 14. CJK 字体子集与第三主题

字体子集（`npm run fonts`，源字体 NotoSansSC-VF.ttf，SIL OFL 1.1）：

```text
✓ public/assets/fonts/techshort-sans.woff2
  源字体: NotoSansSC-VF.ttf (16.9 MB)
  子集: 146 KB · 486 个字符（ASCII + 示例中全部非 ASCII 字符）
```

- 同一帧分别用子集字体和系统字体渲染，PNG 哈希不同，证明子集确实生效：
  - `rest-core-subset.png` SHA256 `3792A055…DCE1D6C`
  - `rest-core-system.png` SHA256 `2957EFA1…81401B8`
- 字体文件在本地生成并被 gitignore，仓库不分发字体。

第三主题 `warm-paper`：

- `still --spec examples/comparison.json --frame 60 --theme warm-paper` → `out/keyframes/comparison-warm.png`（暖色纸面 + 橙红强调色）。
- `tests/themes.test.ts` 覆盖：主题注册唯一、每个主题的 tone / 字体 / 三种比例安全区完整、同一个示例在三套主题下都能编译。

## 15. 转场、镜头路径与数据源

- 转场新增 `wipe` 与 `zoom`：纯函数 `src/engine/transitions.ts`，`tests/transitions.test.ts` 覆盖端点、方向与越界钳制；实际渲染 `out/keyframes/transition-wipe.png`（第 86 帧处于 8 帧 wipe 中间）与 `transition-zoom.png`（第 198 帧）。
- 镜头路径：`camera` 动作的 `path` 在 durationFrames 内依次运镜。`tests/actions.test.ts` 验证键帧序列 `[174, 274, 294, 314, 334]` 与视口宽度 `[1080, 1080, 900, 600, 450]`，并拒绝 targetId+path 冲突、路径步数大于时长、目标不存在。
- JSON Lines 数据源：`npm run data -- --jsonl examples/data/build-stages.jsonl …` → `✓ 4 个数据点 → question/chart · 编译 300 帧`；`tests/csv.test.ts` 覆盖键合并、缺失字段与非法行号。
- 重排 `--spread`：把剩余空间分到行间距（上限 40px 基准），`tests/relayout.test.ts` 断言 spread 后的元素底边更低且仍可编译；预览 `out/keyframes/relayout-spread-16x9.png`。

## 16. Studio 交互验证（已补齐）

- `npx remotion studio src/index.ts --port 3000` 在后台启动，`Server ready - Local: http://localhost:3000`。
- 在 OpenCode 桌面版内置浏览器打开 `http://localhost:3000/TechShort`：标题为 `TechShort / techshort-engine - Remotion Studio`，预览、时间轴（场景 `hook`、音轨 `music-0 / bgm-calm-120.mp3`）、右侧 Composition 配置（1080×1920、36s、30fps）和 Render 按钮都正常显示。
- 导航到 `http://localhost:3000/Example-data-story`：标题切换为 `Example-data-story / techshort-engine - Remotion Studio`，预览显示 1920×1080 图表场景，时间轴和配置同步更新。
- 截图保存在浏览器导出目录（服务器本地，不随仓库分发）。验证完成后关闭标签页并终止 dev server。

## 17. 真机检查（adb，已完成）

命令：`npm run device:check -- --file out/rest-api.mp4 --spec examples/rest-api.json --serial <设备> --at "0.5,6,12.9"`

脚本行为：唤醒并解锁 → 推送 MP4 → **按 `cmd package query-activities` 打分选择真正的播放器**（避开 ROM 的 resolver / 分享类应用）→ 用 `-n` 显式启动 → 从启动时刻计时按秒截图 → 写 `out/device/<机型-序列号>/report.json`。截图 < 50 KB 判定疑似空白并返回非零。

两台真实设备结果（机制型 `rest-api.mp4`，36s，1080×1920@30）：

| 设备 | 系统 | 屏幕 | 播放适配 | 结果 |
|---|---|---|---|---|
| PHK110（一加） | Android 16 (SDK 36) | 1240×2772 @560dpi (19.5:9) | contain 上下各留边 284px；cover 每侧裁 111px | 3 张截图（0.5s / 6.6s / 13.5s），标题、列表行、`GET /users` 胶囊、字幕均清晰可读 |
| BKL-AL20（华为） | Android 10 (SDK 29) | 1080×2160 @480dpi (18:9) | contain 上下各留边 120px；cover 每侧裁 60px | 2 张截图（1.0s / 13.5s），播放器为 `com.huawei.himovie/…FullscreenActivity`，内容与字幕清晰 |

真机截图（本地生成，gitignore）：`out/device/PHK110-farmer-2_5555/*.png`、`out/device/BKL-AL20-farmer-3_5555/*.png`，`report.json` 记录机型、SDK、`wm size`、`wm density`、适配数学与每张截图的目标/实测秒数。

关键发现：

1. **真机比 9:16 更细长**（19.5:9 / 18:9）。默认播放器用 contain（上下留黑边），内容完整、无裁切；若平台用 cover 铺满，19.5:9 每侧裁 111px，会超过左侧安全区 72px 切到文字。这是平台播放模式问题，不是排版问题；结论已写入文档。
2. 播放器自带控件会盖住画面上下边缘（顶部标题栏约 120px、底部进度/控制条约 250px、右侧悬浮按钮），但字幕位于安全区底部之上，未被遮挡。
3. 早期截图全黑是设备息屏导致，脚本已加入 `KEYCODE_WAKEUP` + `wm dismiss-keyguard`；播放器复用上次进度的问题通过 `am force-stop` + 显式组件启动解决。

纯函数测试：`src/prepare/deviceFit.ts`（contain/cover 数学）与 `src/prepare/deviceTimes.ts`（截图时刻）共 10 个用例。

## 18. cover-safe 修复、模板加深与音频对齐自动化

**cover-safe（真机裁切修复）**

- 真机实测 PHK110（19.5:9）cover 模式每侧裁 111px，旧竖屏安全区左 72px 会被切字。
- 修复：竖屏安全区改为对称 `132/132/140/300`；新增 `coverSafeRect()` 与 `coverMargins=132`（对应 21:9 手机单侧裁 ~129px）；竖屏校验左右、横屏校验上下；字幕使用 cover-safe 边距；重排引擎改用 cover-safe 矩形。
- 编译器新增错误 `ELEMENT_OUT_OF_COVER_SAFE`（带允许与实际的 x/y 范围）。
- 四个竖屏示例共迁移 52 个元素到 `x∈[132, 948]`；`data-story` 三个标题下移到 y=132。
- 测试：`tests/coverSafe.test.ts` 4 项（全部文本元素在 cover 窗口内、竖屏示例无该诊断、字幕在窗口内、故意越界的 spec 被拒绝）；`tests/layout.test.ts` 断言 132 覆盖 21:9 的单侧裁切 126.9px。
- `measure-text` 复核：5 个示例 70 个文本项 0 溢出。
- 重新渲染（rest-api / 6s 片段 / 语音版 / code / comparison / product / data）并 QA：全部通过。
- 真机复查（新 `rest-api.mp4`）：
  - PHK110：`播放器: com.coloros.video/com.oplus.video.ui.LocalVideoPlayActivity`；截图 0.5s / 6.6s / 13.5s，0 张空白。12.9s 截图中节点显示 `#1 #2 #3 #4` 步骤编号，标题、节点、字幕均在 132px 安全区内；cover 每侧裁 111px < 132px，不再切字。工具输出：`cover 模式下每侧裁切 111px；竖屏安全区为 132px，当前内容在 cover 下不会被切字`。
  - BKL-AL20：截图 0.5s / 12.9s，播放器 `com.huawei.himovie/...FullscreenActivity`。
  - 采集期间发现播放器选择器在 PHK110 上误选第三方文件管理器（黑屏），已修正为优先系统视频应用并排除 explorer/manager 类包。

**模板加深**（`src/engine/templateMath.ts` + 5 个模板特征，见 README 表）

**音频起点对齐自动化**（`scripts/qa.ts`）

在只有独立 SFX、无音乐/旁白的片段上，用 `silencedetect` 测第一个可听起点并与时间轴比较（容差 1 帧）。`out/audio-probe.mp4` 结果：

```text
✓ 音效起点对齐: 期望 0.333s ± 1 帧 (0.033s)，实际 0.338s
结果: 14 通过, 0 失败
```

## 19. 真机 cover（铺满）模式实测

命令：`npm run device:cover -- --file out/rest-api.mp4 --spec examples/rest-api.json --serial farmer-2:5555 --at "1,7,14"`

脚本流程：唤醒/解锁 → 推送到 `/sdcard/Download/` → 启动系统视频播放器 → 唤出控件并点击右上角全屏控件 → 用 ffmpeg 采样 letterbox 区域（屏幕 y≈8.7% 处）的像素亮度判定是否已进入 cover（黑边为 0，视频内容 >12）→ 进入 cover 后按 +1s / +7s / +14s 截图 → 写 `cover-report.json`。

PHK110（1240×2772，19.5:9）实测输出：

```text
cover 预期（视频坐标）: 每侧裁 111px，可见 x=111–969，可见宽度 79.5%
播放器: com.coloros.video/com.oplus.video.ui.LocalVideoPlayActivity
尝试 1: 点击全屏 (1161, 215) → 黑边区域像素亮度 149 （已进入 cover）
截图 cover 后 +1s  → rest-api-cover+1s.png  · 黑边位置像素 顶 238 / 底 238
截图 cover 后 +7s  → rest-api-cover+7s.png  · 黑边位置像素 顶 238 / 底 238
截图 cover 后 +14s → rest-api-cover+14s.png · 黑边位置像素 顶 238 / 底 238
✓ 已在真机进入 cover/全屏模式（黑边区域显示视频内容）
```

人工检查三张 cover 截图（`out/device/PHK110-farmer-2_5555-cover/`）：

- 视频铺满整屏、无上下黑边 → 左右各被裁 110.5px（视频坐标），与 `phoneFit` 预测的 111px 一致；
- 「数据从哪里来?」「客户端发出请求」标题、节点 `#1 浏览器 / #2 服务器 / #3 页面 / #2 GET /users`、以及底部字幕框全部完整可见，文字距屏幕边缘约 21px（视频坐标 132 − 111）；
- 结论：132px cover-safe 安全区在真机实际 cover 裁切下有效，没有被切字。

## 20. 背景音乐重做（用户反馈「嗡嗡声」）

问题：旧 `bgm-calm-120.mp3` 是 3 个恒定正弦（196/293.66/392 Hz）叠加 + tremolo，听感是持续嗡声，没有和声进行与节奏。

新实现 `scripts/make-bgm.mjs`（Node 逐采样合成，固定种子，无第三方采样）：

- 120 BPM、45s、48kHz 立体声；4 小节循环 Am–F–C–G；
- 层：去谐双振荡器 Pad 和弦、八分音符拨弦琶音（左右交替声像）、第 1/3 拍贝斯 + 4.5 拍五度经过音、soft kick、off-beat shaker；
- 1.6s 淡入 / 3s 淡出、峰值归一，ffmpeg `loudnorm=I=-20:TP=-1.5` 编码 192 kbps MP3。

频谱验证（`out/analyze-bgm.mjs`，Goertzel 单频能量 + 包络自相关）：

```text
bar0 Am (0.6s) RMS 0.084 | A3 220=0.0220  C4 261.6=0.0128  E4 329.6=0.0100   (其他 <0.0003)
bar1 F  (2.6s) RMS 0.087 | F3 174.6=0.0149  A3 220=0.0195  C4 261.6=0.0186   (E4≈0)
bar2 C  (4.6s) RMS 0.089 | C4 261.6=0.0181  E4 329.6=0.0119  G4 392=0.0172   (A3≈0)
bar3 G  (6.6s) RMS 0.091 | G3 196=0.0253  G4 392=0.0084  B4 493.9=0.0033     (C4≈0)
envelope min/max: 0.014 / 0.226   (旧版恒定正弦包络几乎不变)
```

四小节频谱峰随和弦切换，包络存在明显节拍起伏。素材响度 -20.1 LUFS / 真峰值 -5.8 dBFS。

`npm run assets` 现在先跑 `make-bgm.mjs` 再跑 `make-assets.mjs`（后者已移除旧嗡声段）。含音乐的 4 个输出（rest-api、6s 片段、语音版、product-demo）用新音乐重新渲染并 QA。

## 21. v0.2 实施验证

规划与验收清单见 `docs/v0.2-plan.md`（6 个里程碑全部完成）。

**Schema 0.2 与迁移**

- `examples/v02-features.json` 为 `0.2`；5 个 v0.1 示例未改 schemaVersion，编译后 `timeline.schemaVersion = "0.2"`、`captionStyle = "boxed"`、`captionMaxLines = 2`。
- `npm run migrate -- --spec examples/rest-api.json --out out/rest-api-v02.json` → `schemaVersion 0.1 → 0.2 · 编译 1080 帧`。
- 测试 `tests/v02Schema.test.ts`（10 项）：解析、迁移不改其它字段、未知版本拒绝、annotation 目标校验（不存在 / 嵌套 / bleed）、annotation 越出 cover-safe、image 素材缺失/类型错误、layout 非法值。

**设计审查 `npm run lint:design`**

- 首次运行发现 3 类真实问题并已修复：
  1. 对比度：clean-light 的 success 4.45/4.29、error 4.82/4.35、warning 3.23/3.10、muted 4.29/4.13 均低于 4.5:1 → 加深为 success `#15703F`（5.44/5.24）、error `#B02A1F`（5.82/5.26）、warning `#8A5A10`（5.24/5.04）、muted `#5F6673`（5.12/4.94）；warm-paper 同步加深（accent `#B03A0B`、muted `#746355` 等）。
  2. 文本重叠：rest-api 404 场景 `route` 与 `response` 卡片重叠 24px（x 132+390 vs 498）→ 改为 132+380 / 524+380；data-story 标题与说明重叠 32px → 标题 132..224、说明 228..282、图表 286..782。
  3. 从未可见：code-execution 的 `title-1` / `title-2` 没有出现在 focus/context 中，实际从未渲染 → 加入 contextIds（重渲后标题可见）。
- 修复后 6 个示例输出：全部 `0 错误 / 0 警告`。
- `tests/designLint.test.ts`（6 项）：对比度数学、三主题 AA、低对比度报错、重叠报错、字幕超行、从未可见/过短可见。

**v0.2 示例 `examples/v02-features.json`**

- 1920×1080 16:9 mechanism，294 帧 / 9.80s，`annotation` 标注「先鉴权，再路由」指向网关（第 70 帧起 active），`image` 引用自制 `techshort-mark.svg`，`captions: plain`，`layout.density: normal`。
- 校验 0 警告；`lint:design` 0 错误 0 警告。
- 关键帧：`out/keyframes/v02-annotation.png`（帧 100：标注框 + 虚线引线 + 箭头 + 目标描边 + plain 字幕 + 右上角标记）、`out/keyframes/v02-conclusion.png`（帧 260）。
- 实际渲染 `out/v02-features.mp4`：294 帧 / 9.800s / 1920×1080@30，QA 8/8 通过（静音）。

**工作流 CLI**

```text
✓ out/storyboards/rest-api.md: 7 场景 · 1080 帧 / 36.00s · 7 字幕
✓ out/rest-api.srt: 7 条字幕 (30fps)
✓ out/scaffold/mechanism.json: mechanism · 300 帧 / 10.00s · 0 警告   （其余 4 模板同为 0 警告）
✓ out/rest-api-v02.json: schemaVersion 0.1 → 0.2 · 编译 1080 帧
```

- `scaffoldSpec` 生成的 5 个模板 spec 均 `compileSpec` 0 诊断且 `lintDesign` 0 诊断（`tests/workflow.test.ts`）。
- SRT 导出与 `parseSrt` 往返一致（7 条，首条 0–2000ms）。

**布局提示**

- `tests/relayout.test.ts` 新增：`placeAnnotationBox` 四方向与钳制；`layout.columns=3` 与 `--columns 3` 产出 3 列；`density` compact 比 roomy 更紧凑；v02-features 重排到 9:16 后标注仍锚定目标、不重叠、在安全区内。

**重渲与 QA**：主题/示例变更后重渲 rest-api（-15.0 LUFS）、6s 片段（-15.1）、语音版（-15.2）、code-execution、product-demo（-15.0）、data-story、v02-features；comparison（clean-dark 未改）复核。8 个输出 QA 全部通过：含音频的 13/13，静音的 8/8。

**测试总览**：25 个测试文件，185 个测试全部通过；`typecheck` / `lint` 通过；6 个示例 `validate` 0 警告、`lint:design --max-warnings 0` 0 错误 0 警告。

## 22. 未验证 / 已知限制

- **真机 cover 模式**：PHK110 上已通过 ColorOS 播放器全屏控件实测（见第 20 节），文字无裁切；BKL-AL20 的华为视频全屏控件坐标未适配，其他 ROM 需要 `--fullscreen-x/--fullscreen-y`。未在抖音/视频号等 App 内预览。
- **语音质量**：SAPI Huihui 是机械音；只在 Windows 可用，其他平台无法复现。
- **重排质量**：自动流式布局，复杂场景仍需人工检查（已看 16:9 / 1:1 / 横版代码三张关键帧）。
- **文字碰撞**：浏览器测量检查溢出，但不做完整的自动审美验收。
- 使用系统字体，不同机器字形可能不同；子集字体需要本机已有可再分发的源字体。

## 23. v0.3 本地 Studio 工作台验证

实现与限制详见 [studio.md](./studio.md)，证据在 `docs/studio/` 与 `out/`。

**命令与结果**

```text
npm run typecheck                     → 通过
npm run lint                          → 通过（eslint .，含 studio）
npm test                              → 26 files / 206 tests passed
npm run validate -- examples/*.json   → 6 示例通过，0 警告
npx tsx scripts/qa.ts --file out/rest-api.mp4 --spec examples/rest-api.json
                                      → 13 通过 / 0 失败（-15.0 LUFS / -1.5 dBTP）
npm run studio:build                  → Vite 构建 studio/dist 成功
npm run studio:e2e                    → 208 项检查全部通过（Edge headless + 本机 server + 真实 Remotion 渲染）
```

**E2E 关键实测**（`docs/studio/e2e-summary.json`）

- 工作区：打开 `rest-api` / `data-story` / `code-execution`，Player DOM 文本随时间轴变化；截图 `01-workspace-1366.png`、`02-workspace-1920.png`。
- 时间轴：标尺点击定位（40px→帧 20、160px→帧 80）；播放 0.9s 从帧 40 推进到 66；动作拖动 `atFrame 40→60`、动作时长拖拽吸附到帧 120（8→20 帧）、场景拖拽 `60→70` 帧，撤销/重做精确还原；In/Out 绘制与清除。
- 画布：`data-story` 标题从 `(100,132)` 拖到 `(140,163)`，缩放手柄改变尺寸，撤销回到 `1200×92`；Inspector 文本编辑实时进入 Player，撤销/重做还原。
- 数据/持久化：JSON 非法与 schema 非法都被拒绝且不脏；合法 JSON 修改 id/topic 后另存为 `studio/projects/studio-e2e-rest.json`；手动快照、覆盖保存快照（共 2 份）、恢复最新快照回滚到 `E2E topic v2`；刷新页面后重新打开仍为 v2。
- 诊断/安全：损坏 schema 项目不替换当前项目并报错；缺失素材项目显示 `ASSET_MISSING` + 路径、渲染按钮禁用；无头 403、查询令牌只在媒体路由有效、路径穿越/越界 400、恶意 SVG 与 `.exe` 拒绝、未确认覆盖示例 409 且示例字节不变。
- 分镜：7 张真实 `renderStill` 缩略图（1080×1920）经媒体端点加载；Markdown 预览、`.md` 与 SRT 下载内容实测；截图 `03-storyboard-1366.png`。
- 渲染：静帧 `out/studio-e2e-frame.png`（1080×1920，118035 字节，SHA-256 `4487e693…d64e`）；6 秒片段 `out/studio-e2e-clip.mp4`（1080×1920@30、180 帧、6.00s、H.264 + AAC 48kHz、366097 字节、−15.1 LUFS / −1.5 dBTP）；独立 ffprobe 与 UI 元数据一致；媒体 Range 206；截图 `04-render-center-1366.png`、`04b-render-jobs-1366.png`。
- 确定性/冻结：两次独立静帧 PNG SHA-256 完全一致；提交 6 秒视频后在 UI 修改文本（任务仍为 running），任务以原 `specHash` 完成，编辑器保留新编辑且可撤销。
- 取消/重试：取消运行中 1080 帧长任务、取消排队任务、重试已取消任务再取消，最终均为 `cancelled` 且无输出文件残留；重启第二个 `RenderQueue` 后完成任务的 180 帧元数据仍在。
- UI：命令面板过滤并切换分镜、快捷键弹窗、深浅主题、中英文、专注模式与 Esc 退出；截图 `05-command-palette-1366.png`。

**限制（v0.3 初版记录，后续已扩展）**：单元素选择/复制、时间轴上镜头关键帧/字幕/音频只读、无曲线/拖放/内联/裁剪等限制已在 v0.3.1 编辑闭环中补齐，见第 24 节。

## 24. v0.3.1 统一编辑事务 / 时间轴 / 画布 / 曲线验证

代码：`studio/src/commands.ts`（纯 command/patch）、`studio/src/store.ts`、`TimelineView`、`CanvasArea`、`Inspector`、`src/compiler/bezier.ts`、`AudioMixer`、`SceneRenderer`。新增单元：`tests/studioCommands.test.ts`、`tests/easing.test.ts`。

**命令与结果**

```text
npm run typecheck                     → 通过
npm run lint                          → 通过
npm test                              → 28 files / 227 tests passed
npm run validate -- examples/*.json   → 6 示例通过，0 警告
npx tsx scripts/qa.ts --file out/rest-api.mp4 --spec examples/rest-api.json
                                      → 13 通过 / 0 失败
npm run studio:build                  → 通过
npm run studio:e2e                    → 337 checks passed（Edge 159：208 + 129）
$env:STUDIO_E2E_BROWSER="chromium"; node node_modules/tsx/dist/cli.mjs studio/e2e/editing.e2e.ts
                                      → Chromium 121 → 129 checks passed
$env:STUDIO_E2E_BROWSER="firefox"; node node_modules/tsx/dist/cli.mjs studio/e2e/editing.e2e.ts
                                      → Firefox 162 → 129 checks passed
$env:STUDIO_E2E_BROWSER="webkit"; node node_modules/tsx/dist/cli.mjs studio/e2e/editing.e2e.ts
                                      → WebKit 27.2 → 129 checks passed（1 条 AudioContext 告警按 allowlist 记录）
npm run studio:acceptance              → 64 checks（450 帧 / 15s / 130 BPM，见 STUDIO_3_0_ACCEPTANCE.md）
npm run studio:perf                    → 12 checks（60s / 129 元素；实测见 docs/studio/perf-studio30.json）
npm run studio:smoke                  → Edge 13 checks（Chromium/Firefox/WebKit 证据见 docs/studio/browser-smoke-*.json）
```

**编辑闭环 E2E 实测**（`docs/studio/editing-summary.json`）

- 从 rest-api 示例改 id/topic 另存为 `studio-e2e-edit.json`；添加镜头关键帧并通过 Timeline 拖动，`atFrame 30→36`，Inspector atFrame 与 JSON/编译相机关键帧一致，撤销恢复；镜头起点/终点共享稳定 action id。
- 字幕 action：添加、左裁剪（start+duration 同步）、播放头切分得到两个 id、将右侧文本改为「拆分后的字幕文本」，JSON 持久化。
- 音频：将 `click.mp3` 拖入 SFX 轨生成 `audio-clip`，左裁剪 1 帧后 `timelineStart +1 / sourceIn 1 / sourceOut 不变 / duration -1`，Inspector 设置 volume 0.72、fadeIn/Out 2 帧；素材路径未变。
- 图片：将 `techshort-mark.svg` 拖入画布，生成 image 元素并注册稳定 image asset id（安全区钳制）。
- Canvas Shift 多选 title+note，批量同 delta 移动；undo/redo 精确恢复；锁定 title 后批量拖动整体被拒绝，note 零位移并出现真实拒绝提示。
- 双击文本内联编辑：Esc 不改 JSON、Enter 提交、失焦提交；最终保存内容为「失焦提交的内联标题」。
- 时间轴镜头轨框选：空白处拖出橡皮筋（`.tl-marquee` 出现并在释放后清除），框内关键帧 action 被选中、工具栏显示 1 选中；选中后复制/删除仍走同一 command 事务。
- 字幕轨框选：在字幕行顶部空白处从第一段左侧拖到第二段右侧，橡皮筋出现/清除，工具栏显示 2 选中、两个切分半段都高亮；随后点「0.5×」，两段 durationFrames 各自减半、第二段 atFrame 49→44（以组内最早起点为锚）、首段 atFrame 不变、稳定 id 不变；undo 精确恢复两段 atFrame/duration。
- 音效轨框选：拖入音频后在该轨空白处框选，工具栏显示 1 选中且同一 `audio-clip` 片段高亮；继续左裁剪时仍沿用同一个 action，证明框选只改选择、不改数据。
- 画布三元素对齐/分布：Shift 选中 title/ui-panel/note 后点工具栏「垂直居中」→ 三元素中心共线且 title/note 均发生真实位移，undo 精确还原；「垂直分布」→ 中间元素位移、上下间距 170/170、两端锚点不动，undo 精确还原。
- 批量复制/删除：复制三元素生成 `title-copy` 等 3 个新稳定 id，副本自动进入源元素的 focus/context 层（否则编译为 hidden）并被夹在安全区；删除只移除副本、原始元素保留；先撤销删除恢复副本，再撤销复制回 3 元素 —— 说明复制/删除各自是单事务。
- 播放时提交编辑：真实播放 30→38，对齐命令提交后播放头停在 39（继续等 800ms 不前进），按钮回 ▶、rect 已写入 JSON，undo 可还原。
- 跨浏览器：同一套 129 项编辑闭环在 Edge 159、Chromium 121、Firefox 162、WebKit 27.2 全量通过，另各 13 项冒烟（真实打开 rest-api、Player 尺寸、标尺 seek 45、逐帧）。WebKit 无头没有 AudioContext，1 条对应告警写入 `allowedConsoleIssues`，其它 console/page error 仍为 0；WebKit 原生拖放只暴露 `text/plain`，通过 `text/plain` 回退 + 已知素材路径校验后音频拖入成功；快速指针事件下时间轴拖动改为同步 `dragRef`，四引擎均能提交同一事务。Safari 真机未验证。
- 轨道：预览隐藏不写 spec、仅移除编辑器选框且 Player 内容不变；对象输出隐藏写 `hideElements=true` 使同源 Player 跳过这些元素，undo 恢复；字幕输出隐藏关闭 captions；动作轨锁定后拖动被拒绝且 atFrame 不变。
- cubic-bezier：Inspector 切换 custom，拖动控制柄提交 `[0.51,0.31,0.58,1]`；x 控制点保持 [0,1]；元素动作与相机共用 `easeBezier`；单元测试覆盖 0/1、极端控制点、重复帧、不同 FPS。
- 保存→刷新→重开：镜头、两个字幕半段与文本、音频 source+音量+淡入淡出、图片、内联文本、贝塞尔曲线全部一致，项目启动为已保存。
- 同帧 45 的 Player 截图 `06-editing-player-frame45.png` 与真实 still `evidence-edit-still.png`（1080×1920）内容一致；2 秒导出 `evidence-edit-clip.mp4` 为 60 帧 H.264+AAC（−15.0 LUFS / −3.3 dBTP）。
- 越界左裁剪被事务拒绝，JSON 保持原值并提示；无异常 console/page error。

**仍未实现 / 只读**：缓动曲线按单 action 配置（无逐 step/多关键帧独立曲线）；内联编辑只限 text；无音频录制/波形编辑；Safari 真机与 iOS 触摸/音频按维护者决定暂缓（WebKit 引擎已在无头环境全量通过）。

## 25. Studio 3.0 发布前验收

依据与逐项矩阵见 [STUDIO_3_0_ACCEPTANCE.md](./STUDIO_3_0_ACCEPTANCE.md)。

- 渲染预检：`GET /api/render/preflight` 返回 Node/ffmpeg/ffprobe/browser 四项；本地 Chromium 可通过 `STUDIO_BROWSER_EXECUTABLE` / `REMOTION_BROWSER_EXECUTABLE` 固定，未设置时明确标记为 Remotion 自动下载（环境限制与数据错误分开）；渲染中心显示 OK/BLOCKED 与逐项详情。
- `npm run studio:acceptance`（`studio/e2e/studio30.e2e.ts`）实际通过 **64 项**：450 帧 / 15s / 130 BPM 工程；narration 字幕拖动、旁白裁剪、音乐右裁剪与音量、镜头中间 step 拖动（`pathStepFrames` 100/125→110/115，sum 225）、旋转 18°、中文 IME 组合期间 Enter 不关闭编辑器、1024px 窄窗口无横向溢出、预检、保存重开一致。
- Studio 队列真实渲染：帧 45 PNG（1080×1920）与全片 450 帧 MP4（H.264/AAC、15.00s、ffprobe 450 帧）；同一保存 spec 的 Studio still 与 CLI still 在帧 45 解码 RGB 完全一致。
- CLI 导出 `out/acceptance.mp4`：`qa` 13 通过 / 0 失败（1080×1920、30fps、yuv420p、450 帧、15.000s、AAC 48kHz、−15.4 LUFS / −1.2 dBTP）。
- 单测：**29 文件 / 232 测试**；新增 `tests/studio30.test.ts` 覆盖旋转、音乐窗口、pathStepFrames、渲染预检（含注入 spawn/exists 的纯函数测试）。
- 回归：`npm run studio:e2e` 仍为 208 + 129 全通过；`npm run studio:smoke` Edge 13 通过。
- 已知未完成：P1.6 已在同一 60s/129 元素工程上对比 `e801fee`（before）与当前构建（after），并做了一个实测优化：`openProject` 直接使用服务端已返回的 timeline/diagnostics/lint/missingAssets，不再重复 schema parse + compileSpec + lintDesign + 素材扫描（该工程实测每次打开节省 2.2ms）。打开 580→570ms、缩放 562→548ms、12 选 441→406ms、拖动 319→316ms、脏保存 5→3ms、播放 27.01→27.45fps（见 `docs/studio/perf-studio30.json` / `perf-baseline.json`）。P1.5 逐 step 缓动/曲线已通过单测与 64 项验收。P1.7 五模板+三比例真实 PNG 由 `npm run verify:visuals` 生成（`docs/studio/visuals/`、`verification.json`）。Safari 真机仍暂缓。

