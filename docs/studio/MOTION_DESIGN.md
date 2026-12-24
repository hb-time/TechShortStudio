# TechShort Studio｜Motion Design 专项提升

本文件记录 Motion Design P0/P1/P2 系统的实际实现、三支成片交付、证据与剩余边界。
验收以真实 Studio 操作、真实 PNG/MP4、编译/设计 lint、Player/queue/CLI 同帧对照为准，不以文档声明代替结果。

## 0. 结论摘要

- **Attention / Camera / Choreography / Rhythm** 四个 P0 系统均落成并可组合使用。
- 三支独立作品全部通过 Studio 工序编辑、保存重开、真实渲染：
  - 产品宣传 15.00s / 450 帧
  - 纯 SVG 技术讲解 30.00s / 900 帧
  - 品牌 Motion 10.00s / 300 帧
- 每支都有：可编辑 VideoSpec、真实 H.264/AAC MP4、3 张开关键帧截图、Player/queue/CLI 同帧对照、过程记录与 5 项评分。
- 设计 lint：三支作品均为 **0 错误 / 0 警告**。
- Studio 内已暴露 Motion Preset 卡片（Presets 面板：入场跃起 / 强调回弹 / 退场收束），应用即生成可编辑关键帧，一次撤销整组回退。
- 剩余边界：Safari/iOS 真机不在本专项范围（继承前一轮 BLOCKED）。

## 1. P0 系统实现

| 系统 | 实现 | 证据 |
|---|---|---|
| Attention | `focusIds/contextIds` + focus action；状态 `active/context/resolved/hidden` 对应视觉权重（active 强调、context 低干扰、hidden 不渲染）；三支作品每段只有一个 active 主对象，转移由 focus action 驱动 | `src/compiler/focus.ts`、`FocusMask.tsx`；三支 report 的 focus 通过 |
| Camera | `viewportForTarget` 画布内锚定 + zoom/preset/path；`lock: center/follow/unlock`，follow 保持 zoom 按节点位移平移；step easing；修复 SVG group 相机包围盒为 0 的问题（`nodeLocalBounds` 递归子节点与变换） | `src/compiler/camera.ts`、`src/svg/cameraTracking.ts`、`src/svg/evaluate.ts`；group-bounds 单测；product/technical/brand 相机路径 |
| Choreography | `src/motion/presets.ts`：rise / overshoot / exit / stagger；纯 `SvgTrack` 输出（keyframe/value/easing/bezier/spring），保留在 VideoSpec 中可被 Studio 编辑；自定义 cubic-bezier、anticipation/overshoot、follow-through 通过关键帧与曲线表达 | `tests/motionPresets.test.ts`；三支生成器使用 presets；E2E 在 Studio 内额外加关键帧+曲线 |
| Rhythm | 整数帧为唯一时间源；`beatFrames`（BPM/offset）供节拍参考；三支作品按叙事段落安排动效和停顿，不平均铺满；Music/SFX 与关键动作对齐 | `src/compiler/beats.ts`；三支 audio events：6/5/4；MP4 响度 -15.1/-15.2/-15.0 LUFS |

## 2. P1 视觉与表达

- **SVG 求值与渲染一致性**：修复 group 相机包围盒（此前 `g` 节点 `nodeWorldBounds` 返回 0，导致相机错误居中）；单测覆盖递归子节点/局部变换。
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

| 作品 | 时长/帧 | 场景 | 轨道 | 字幕 | 音频 | 成片 |
|---|---|---|---|---|---|---|
| BreezeKeys 产品宣传 | 15.00s / 450 | 1 | 19 | 5 | 6 | `docs/studio/motion-design/product/product.mp4` |
| 纯 SVG 技术讲解 | 30.00s / 900 | 3 | 39 | 10 | 5 | `docs/studio/motion-design/technical/technical.mp4` |
| TechShort 品牌 Motion | 10.00s / 300 | 1 | 36 | 1 | 4 | `docs/studio/motion-design/brand/brand.mp4` |

每支目录包含：`keyframe-*.png`、`player-native.png`、`player-frame-queue.png`、`cli-frame.png`、
`final-video-spec.json`（Studio 保存后的可编辑 spec）、`source-video-spec.json`、`report.json`、
`process.md`（本次 Studio 工序与逐项检查记录）。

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

## 5. 评审（五项各 10 分，目标 ≥8）

| 作品 | 构图 | 视觉统一 | 叙事清晰 | 节奏 | 运动流畅 |
|---|---|---|---|---|---|
| 产品宣传 | 8 | 8 | 9 | 8 | 8 |
| 技术讲解 | 8 | 8 | 9 | 8 | 8 |
| 品牌 Motion | 9 | 9 | 8 | 9 | 8 |

依据：关键帧截图与成片人工评审；构图/安全区由 design lint 0 错误，主焦点每段唯一；
技术讲解的 B 段节点卡文字较密集，构图只给 8；品牌作的中心标记/字标层次最完整，给 9。

## 6. 同帧一致性

| 作品 | Player vs queue | queue vs CLI |
|---|---|---|
| 产品 | 1.11% changed, mean 2.70, max 645 | 像素完全一致 |
| 技术 | 2.15% changed, mean 5.75, max 680 | 像素完全一致 |
| 品牌 | 0.46% changed, mean 0.63, max 203 | 像素完全一致 |

阈值：Player `<2.5%` changed + mean `<8`；差异集中在文字/渐变边缘抗锯齿，未发现位置/元素缺失/时序错误。
queue 两次 still 哈希一致；Player 反序 seek 哈希一致。

## 7. 未完成 / 边界

| 项 | 状态 | 说明 |
|---|---|---|
| 纯 SVG 技术 B 段构图 | 8/10 | 节点标签信息密度偏高；已通过降 camera zoom/caption bottom 改善，仍可继续压缩 |
| Safari/iOS 真机 | BLOCKED | 无设备；WebKit 无头不冒充 |
| 账号/云/多租户 | N/A | 不在本地工作台目标 |

## 8. 回归与同帧对照判据

在本轮最终代码上跑的完整回归：

| 套件 | 结果 |
|---|---|
| `npm test`（vitest） | 275 passed（含 motion presets 与 group bounds） |
| `tsc --noEmit` / `eslint .` / `format:check` | 通过（285 个文本文件） |
| `studio:build` | 通过 |
| `studio:svg-e2e` | 80 checks PASSED |
| `studio:svg-feature` | 40 checks PASSED |
| `studio:scroll-action` | 8 checks PASSED |
| `studio:ci-render` | 14 checks PASSED |
| `studio:release` | 30 checks PASSED |
| `studio:e2e` | 208 checks PASSED |
| `studio:acceptance` | 76 checks PASSED |
| `studio:motion:product` / `technical` / `brand` | 各 36 checks PASSED |

Player 截图与离线 still 的比对判据：Player 由 Chromium 以 DPR 1 栅格化，still 来自 Remotion 渲染器，
字形边缘存在亚像素抗锯齿差异。`svg-e2e` 改为同时校验整帧（改变像素 < 1%、均值 < 1.5）和
540×960 lanczos 降采样（均值 < 1，边缘噪声被平均而真实位移仍会放大）。实测 svg-e2e 为
0.44% / mean 1.35 / 降采样 mean 0.69，三支 Motion 作品 0.46%–2.15% / mean 0.63–5.75（阈值 2.5% / 8）。
差异集中在文字与渐变边缘，未出现元素位移、缺失或时序错位；queue 两次渲染与 CLI 渲染像素完全一致。

## 9. 复现

```bash
npx tsx scripts/make-motion-works.ts
npm run validate -- examples/motion-breeze-keys.json examples/svg-technical-30.json examples/motion-brand-10.json
npx tsx scripts/design-lint.ts --max-warnings 0 examples/motion-breeze-keys.json examples/svg-technical-30.json examples/motion-brand-10.json
npm run studio:motion:product
npm run studio:motion:technical
npm run studio:motion:brand
npm test
```
