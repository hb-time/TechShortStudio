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

## 17. 真机检查（adb，当前阻塞）

已实现 `npm run device:check`（`scripts/device-check.ts`）：

- 校验 adb 设备状态（必须是 `device`，已授权）；没有设备时打印 USB / 无线配对 / tcpip 三种接入方式并以退出码 2 结束；
- 读取机型、SDK、`wm size`、`wm density`；
- 推送 MP4 到 `/sdcard/Download/`，用 `am start -a android.intent.action.VIEW` 播放；
- 按秒截图（默认 0.5s / 中点 / 结尾前 1.5s，可用 `--at "0.5,6,12.9"`）到 `out/device/`，并写 `report.json`；
- 截图小于 50 KB 视为疑似空白并返回非零退出码。

时间解析抽成纯函数 `src/prepare/deviceTimes.ts`，由 `tests/deviceTimes.test.ts`（5 个用例）覆盖默认值、排序去重、越界钳制、非法输入报告、异常时长回退。

**本轮实测状况**：`adb devices` 为空；历史条目 `farmer-3:5555` 状态 offline，主机 `192.168.2.125` ping 不可达、5555 端口无响应；ARP 表中的其他主机也都没有开放 5555。因此真机截图**尚未采集**，这是唯一需要外部条件的未完成项。

设备上线后执行：

```bash
adb devices                                   # 确认状态为 device
npm run device:check -- --file out/rest-api.mp4 --spec examples/rest-api.json --at "0.5,6,12.9"
```

然后人工查看 `out/device/*.png` 与 `report.json`，确认机制型视频在真机尺寸下字幕、字号与安全区可读。

## 18. 未验证 / 已知限制

- **真机可读性**：`npm run device:check` 已就绪，但当前没有可用的 adb 设备（`farmer-3:5555` offline、主机不可达），所以真机截图尚未采集；现有结论仍来自 390px 缩放静图。
- **语音质量**：SAPI Huihui 是机械音；只在 Windows 可用，其他平台无法复现。
- **重排质量**：自动流式布局，复杂场景仍需人工检查（已看 16:9 / 1:1 / 横版代码三张关键帧）。
- **文字碰撞**：浏览器测量检查溢出，但不做完整的自动审美验收。
- 使用系统字体，不同机器字形可能不同；子集字体需要本机已有可再分发的源字体。
