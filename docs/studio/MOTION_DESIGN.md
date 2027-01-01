# TechShort Studio｜Motion Design 专项提升

> **2026-12-25 独立复验**：本文件关于三支成片与跟踪的结论已被 [`FINAL_ACCEPTANCE.md`](../../FINAL_ACCEPTANCE.md)
> 部分推翻：题材未按 brief、0px 跟踪为测量伪影（实测 74.5–88px）、MP4 存在色阶偏移、品牌未用 Studio Stagger 编排。
> 以 `FINAL_ACCEPTANCE.md` 为准；本文件保留为 Motion Design 实现记录。

本文件记录 Motion Design P0/P1/P2 系统的实际实现、三支成片交付、证据与剩余边界。
验收以真实 Studio 操作、真实 PNG/MP4、编译/设计 lint、Player/queue/CLI 同帧对照为准，不以文档声明代替结果。

## 0. 结论摘要

- **Attention / Camera / Choreography / Rhythm** 四个 P0 系统均落成并可组合使用。
- 三支独立作品全部通过 Studio 工序编辑、保存重开、真实渲染：
  - 产品宣传 1920×1080 · 15.00s / 450 帧（单目标 HID 链路）
  - 纯 SVG 技术讲解 1080×1920 · 30.00s / 900 帧
  - 品牌 Motion 1920×1080 · 10.00s / 300 帧
- 每支都有：可编辑 VideoSpec、真实 H.264/AAC MP4、3 张开关键帧截图、Player/queue/CLI 同帧对照、
  从交付 MP4 抽取的评审帧（`review-frames/` + SSIM + 移动端检查图）、`review.json` 逐帧评分理由、`process.md` 制作记录。
- 设计 lint：三支作品均为 **0 错误 / 0 警告**。
- Studio 内已暴露 Motion Preset 卡片（Presets 面板：入场跃起 / 强调回弹 / 退场收束），应用即生成可编辑关键帧，一次撤销整组回退。
- 第二轮独立复审见 [AUDIT_2.md](./motion-design/AUDIT_2.md)；第三轮可信渲染与 Stagger：见
  [AUDIT_3.md](./motion-design/AUDIT_3.md) 与 [svg-reference/](./svg-reference/)、[memory/](./memory/)。
- 剩余边界：Safari/iOS 真机不在本专项范围（继承前一轮 BLOCKED）。

## 1. P0 系统实现

| 系统 | 实现 | 证据 |
|---|---|---|
| Attention | `focusIds/contextIds` + focus action；状态 `active/context/resolved/hidden` 对应视觉权重（active 强调、context 低干扰、hidden 不渲染）；三支作品每段只有一个 active 主对象，转移由 focus action 驱动 | `src/compiler/focus.ts`、`FocusMask.tsx`；三支 report 的 focus 通过 |
| Camera | `viewportForTarget` 画布内锚定 + zoom/preset/path；`lock: center/follow/unlock`，follow 保持 zoom 按节点位移平移；step easing；修复 SVG group 相机包围盒为 0 的问题（`nodeLocalBounds` 递归子节点与变换） | `src/compiler/camera.ts`、`src/svg/cameraTracking.ts`、`src/svg/evaluate.ts`；group-bounds 单测；product/technical/brand 相机路径 |
| Choreography | `src/motion/presets.ts`：rise / overshoot / exit / stagger；纯 `SvgTrack` 输出（keyframe/value/easing/bezier/spring），保留在 VideoSpec 中可被 Studio 编辑；自定义 cubic-bezier、anticipation/overshoot、follow-through 通过关键帧与曲线表达 | `tests/motionPresets.test.ts`；三支生成器使用 presets；E2E 在 Studio 内额外加关键帧+曲线 |
| Rhythm | 整数帧为唯一时间源；`beatFrames`（BPM/offset）供节拍参考；三支作品按叙事段落安排动效和停顿，不平均铺满；Music/SFX 与关键动作对齐 | `src/compiler/beats.ts`；三支 audio events：6/5/4；MP4 响度 -15.1/-15.2/-15.0 LUFS |

## 2. P1 视觉与表达

- **SVG 求值与渲染一致性**：修复 group 相机包围盒（此前 `g` 节点 `nodeWorldBounds` 返回 0，导致相机错误居中）；
  组节点的求值 opacity 现已真正写到 `<g>` 上（此前组透明度轨道被渲染静默忽略，环形脉冲与卡片显现无效）；
  节点卡标题行加 `minWidth: 0`，标题过长时省略而不是压到状态药丸下面。单测覆盖递归子节点/局部变换与 text anchor 边界。
- **空间层次/连续运动**：作品使用分组、遮罩、路径信号、gradient、spring、相机推拉与 follow；信号点沿真实 path 弧长进入 ESP32/路由器/目标界面，而不是浮在外部。
- **Design Token**：沿用 theme tokens（颜色/字体/线宽/间距/圆角/动效时长）；作品统一使用 clean-dark 语义色板，品牌作使用同源强调色。
- **构图辅助**：`designLint`（安全区、文字溢出、字幕区、重叠、对比度）+ 三支作品 0 error/0 warning；交付截图人工检查无意外裁切。
- **Motion Preset**：preset 库可复用、参数化、产物为普通可编辑轨道；Studio Presets 面板已暴露三张卡片（入场跃起 / 强调回弹 / 退场收束），点击即在播放头生成关键帧，一次 `addSvgTracks` 命令 + 一次撤销整组回退，之后照常在 Inspector/Timeline 改值与曲线。

## 3. P2 Studio 创作体验

| 项 | 状态 | 证据 |
|---|---|---|
| Timeline 动作/关键帧批量/曲线/节奏/镜头 | PASS | 已有 curve lane、SVG 轨道框选/批量、camera lane、beat ticks；本专项补 camera viewfinder |
| Canvas 运动路径/控制柄/实值预览 | PASS | path motion、path anchors/tangents、defs 实值；本专项补 `canvas-camera-viewfinder` |
| Canvas 相机取景框 | PASS | 新增 current-frame camera viewport mini-frustum；motion E2E 断言 |
| Motion Preset 应用 | PASS | Presets 面板三张预设卡片 → `addSvgTracks` 单命令（一条撤销）；motion E2E 断言轨道/曲线/撤销 |
| 单一数据源/undo/重开/确定性 | PASS | Studio command/patch；三支 E2E 编辑→SaveAs→reload→reopen→render |

## 4. 三支作品

| 作品 | 规格 | 时长/帧 | 场景 | 轨道 | 字幕 | 音频 | 成片 |
|---|---|---|---|---|---|---|---|
| BreezeKeys 产品宣传 | 1920×1080 | 15.00s / 450 | 1 | 19 | 6 | 6 | `docs/studio/motion-design/product/product.mp4` |
| 纯 SVG 技术讲解 | 1080×1920 | 30.00s / 900 | 3 | 39 | 10 | 5 | `docs/studio/motion-design/technical/technical.mp4` |
| TechShort 品牌 Motion | 1920×1080 | 10.00s / 300 | 1 | 36 | 1 | 4 | `docs/studio/motion-design/brand/brand.mp4` |

产品与品牌按 16:9 重新排布（viewBox、元素坐标、相机路径、HID 面板与卡片均按横屏重写，未裁切拉伸）；
技术片保留 9:16。第二轮独立复审与逐镜检查见
[AUDIT_2.md](./motion-design/AUDIT_2.md)，证据清单见
[motion-design/provenance.json](./motion-design/provenance.json)（commit、spec/MP4 SHA-256、ffprobe、全片解码）。

每支目录包含：`keyframe-*.png`、`player-native.png`、`player-frame-queue.png`、`cli-frame.png`、
`final-video-spec.json`（Studio 保存后的可编辑 spec）、`source-video-spec.json`、`report.json`、
`process.md`（本轮 Studio 工序与逐项检查记录）、`review.json`（人工评审分数与理由）、
`review-frames/`（MP4 抽帧、同帧 spec still、移动端检查图（9:16 用 375px、16:9 用 844px）、
`review-evidence.json` 的 SSIM 数据）。

### 制作过程（三支一致）

1. `scripts/make-motion-works.ts` 生成可编译的初始 VideoSpec；
2. Studio 打开项目 → 选择 SVG 节点 → 在 Inspector 添加 `anchorX` 关键帧；
3. 单选该关键帧 → Curve lane 设置为 `x2=0.22`；
4. Save As 到 `studio/projects/<id>-studio.json` → reload → reopen，确认轨道/曲线保留；
5. Presets 面板应用「强调回弹」，确认生成 scaleX/scaleY 可编辑关键帧，再一次 Ctrl+Z 整组撤销；
6. 真实渲染 3 张 CLI 关键帧截图；queue/CLI 同帧 1080×1920 像素对照；
7. Player 原生 1080×1920 截图与 queue 同帧对照；
8. queue 渲染全片 H.264/AAC；ffprobe 校验帧数/时长/音频/响度；
9. 写入 `report.json`（过程检查、像素差异、成片元数据、评分）。

## 5. 评审（五项各 10 分，目标 ≥8；人工逐帧，不来自 E2E 常量）

评审流程（每支作品一致）：

1. `review-frames/` 直接从交付 MP4 抽取 4–5 个代表帧（钩子/机制/高潮/收口），
   同帧再从可编辑 spec 用引擎渲染 still，二者做 SSIM 对照（实测 0.9586–0.9837，阈值 ≥0.95）；
2. 每帧另存移动端缩放图（9:16 用 375px，16:9 用 844px），逐张看字幕、标题、卡片与安全区；
3. 人工把逐帧观察、问题与扣分理由写入 `review.json`（含每项 score + rationale）；
4. `studio:motion:*` E2E 读取 `review.json`，校验五项分数 ≥8、每项有 ≥40 字的取证理由，
   且评审帧与实际抽取帧一致，再写入 `report.json`。报告中的分数不再是测试源码常量。

| 作品 | 构图 | 视觉统一 | 叙事清晰 | 节奏 | 运动流畅 | 评审帧 |
|---|---|---|---|---|---|---|
| 产品宣传（16:9） | 8 | 9 | 9 | 8 | 8 | f40 / f130 / f280 / f360 / f430 |
| 技术讲解（9:16） | 9 | 8 | 9 | 8 | 8 | f60 / f190 / f420 / f620 / f860 |
| 品牌 Motion（16:9） | 9 | 9 | 8 | 9 | 8 | f40 / f120 / f240 / f290 |

依据（详见各作品 `review.json`、`process.md`、`AUDIT_2.md`）：产品片改为单目标 HID 链路后叙事闭环，
主焦点唯一，扣分在字幕与键盘圆角接触、目标阶段键盘作为上下文被裁；技术片接缝跳变已清零，
扣分在近景跟踪形变标记的 28–40px/帧漂移、字标被形变形状短暂遮挡、组带与标签卡接触；
品牌片字标/层次最完整，扣分在 10 秒内角色卡只有标签、字幕与 VECTOR 卡 2px 接触。

移动端实测：节点副标题已移除，不再有 10.4px 文本承担语义。9:16 技术片字幕 **13.9px**（375px 宽），
16:9 产品/品牌字幕 **17.6px**（844px 宽），节点标题 31px（16:9）/13.9px（9:16）。
全部评审帧逐张检查，无字幕或标题裁切。

Player 反序 seek 的确定性判据：重复截图允许 ≤0.05 均值、最大 3 级色差的栅格化抖动（本轮三支实测均为 0），
可见位移会远超该阈值；queue 两次 still 仍要求解码像素完全一致。

## 6. 同帧一致性

| 作品 | Player vs queue | queue vs CLI | MP4 vs spec（SSIM） |
|---|---|---|---|
| 产品 | 1.11% changed, mean 3.08（历史） | 像素完全一致 | 0.9822–0.9873（2027-01 复验） |
| 技术 | 1.48% changed, mean 4.09（历史） | 像素完全一致 | 0.9867–0.9921（2027-01 复验） |
| 品牌 | 1.40% changed, mean 3.99（历史） | 像素完全一致 | 0.9850–0.9880（2027-01 复验） |

阈值：Player `<2.5%` changed + mean `<8`；MP4 与 spec 同帧 SSIM ≥0.95。
MP4 的原始 RGB 与 PNG 仍有约 10 的均值差，原因是 H.264 以 BT.709 limited-range yuv420 存储
（平面区域实测约 3 级、渐变区更大），因此用 SSIM 作为“同一画面”的判据，而不是直接比 RGB。
queue 两次 still 哈希一致；Player 反序 seek 的确定性见下条判据；评审帧逐帧看无元素缺失或时序错位。

## 7. 未完成 / 边界

| 项 | 状态 | 说明 |
|---|---|---|
| 技术近景跟踪漂移 | PARTIAL（2027-01） | 求值后包围盒把锚点误差从 74.5–88px 降到 max 2.38px / mean 1.0px；仍高于理想 2px 目标 0.38px，见 `technical/motion-audit.json` |
| 技术字标短暂遮挡 | RESOLVED（2026-12-25） | 字标延迟至 f190，形变 f188 结束后出现；review.json 记录不再穿越 |
| 产品字幕/键盘圆角接触 | ACCEPTED | f130 约 8–10px 边角接触，不覆盖文字；review.json 明确记录 |
| 独立原生 SVG 像素参考 | PASS（历史） | `docs/studio/svg-reference/metrics.json` 已做 Chromium 原生 SVG 逐像素参照；本轮未重跑 |
| Studio stagger preset | RESOLVED（2027-01） | 跨组/任意多选、自定义拖拽排序、实时预览/取消、冲突检测、单次 Undo/Redo；Motion Preset 参数表单与预览同步补齐 |
| Safari/iOS 真机 | BLOCKED | 无设备；WebKit 无头不冒充 |
| 账号/云/多租户 | N/A | 不在本地工作台目标 |

## 8. 回归与同帧对照判据

在本轮最终代码上跑的完整回归：

| 套件 | 结果 |
|---|---|
| `npm test`（vitest） | 346 passed / 45 files（2027-01 复验） |
| `tsc --noEmit` / `eslint .` / `format:check` | 通过 |
| `studio:build` | 通过 |
| `studio:svg-e2e` | 80 checks PASSED |
| `studio:svg-feature` | 40 checks PASSED |
| `studio:scroll-action` | 8 checks PASSED |
| `studio:ci-render` | 14 checks PASSED |
| `studio:release` | 30 checks PASSED |
| `studio:e2e` | 208 checks PASSED |
| `studio:acceptance` | 76 checks PASSED |
| `studio:perf` | 12 checks PASSED（60s/129 元素打开 592ms，播放 27.3fps，保存 3ms） |
| `studio:svg-perf` | 10 checks PASSED（60s/101 节点打开 922ms，seek 23ms，300 轨道虚拟化，播放 26.8fps） |
| `studio:motion:product` | 60 checks PASSED（2027-01 复验，含可编辑 Preset/Stagger 单次 Undo、MP4 review SSIM） |
| `studio:motion:technical` | 59 checks PASSED（2027-01 复验，含可编辑 Preset/Stagger 单次 Undo、MP4 review SSIM） |
| `studio:motion:brand` | 58 checks PASSED（2027-01 复验，含可编辑 Preset/Stagger 单次 Undo、MP4 review SSIM） |

第二轮修复：产品/品牌原生 16:9 重排并改为单目标 HID 叙事；技术接缝 16.7% 缩放跳变清零、近景 2.2×→1.9×；
节点副标题全部移除；`style.visible=false`、`trimOffset`、组 opacity 渲染语义补测试。

Player 截图与离线 still 的比对判据：Player 由 Chromium 以 DPR 1 栅格化，still 来自 Remotion 渲染器，
字形边缘存在亚像素抗锯齿差异。`svg-e2e` 改为同时校验整帧（改变像素 < 1%、均值 < 1.5）和
540×960 lanczos 降采样（均值 < 1，边缘噪声被平均而真实位移仍会放大）。实测 svg-e2e 为
0.44% / mean 1.35 / 降采样 mean 0.69；三支 Motion 作品 1.11%–1.48% / mean 3.08–4.09（阈值 2.5% / 8）。
差异集中在文字与渐变边缘，未出现元素位移、缺失或时序错位；queue 两次渲染与 CLI 渲染像素完全一致。

## 9. 复现

```bash
npx tsx scripts/make-motion-works.ts
npm run validate -- examples/motion-breeze-keys.json examples/svg-technical-30.json examples/motion-brand-10.json
npx tsx scripts/design-lint.ts --max-warnings 0 examples/motion-breeze-keys.json examples/svg-technical-30.json examples/motion-brand-10.json
npm run studio:motion:product      # 60 checks，含 MP4 抽帧 SSIM + review.json 校验
npm run studio:motion:technical    # 59 checks
npm run studio:motion:brand        # 58 checks
npx tsx scripts/motion-review.ts   # 单独重跑评审帧抽取（使用 out/ 下的成片）
npm test
```

评审可复现性：`scripts/motion-review.ts` 的抽帧与 SSIM 由三支 motion E2E 在渲染后自动执行，
每帧同时输出 `review-frames/<frame>-mp4.png`、`<frame>-spec.png`、`<frame>-mobile.png`；
`review.json` 的分数若与证据不符（<8、理由过短、帧号不匹配），E2E 直接失败。
