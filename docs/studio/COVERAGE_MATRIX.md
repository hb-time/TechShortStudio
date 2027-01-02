# TechShort Studio｜覆盖矩阵与最终交付（维护轮）

> **2027-01-02 status note**: this file records a historical round and its
> "GO" verdict was superseded by the independent audit in
> [`FINAL_ACCEPTANCE.md`](../../FINAL_ACCEPTANCE.md). Current engineering and
> release verification is recorded in `FINAL_ACCEPTANCE.md` §0. The
> Programatter Pack (PM Node, 41 matters, 40 EditorCommands, 242-check real
> E2E) is recorded in `FINAL_ACCEPTANCE.md` §0.6 and
> [`docs/programatter/ACCEPTANCE.md`](../programatter/ACCEPTANCE.md).


状态图例：**PASS** = 有实际测试/真实渲染证据；**PARTIAL** = 有实现或验证但缺一项（原因写明）；
**BLOCKED** = 当前无法验证；**N/A** = 稳定版本目标不包含。

本轮实际跑过的核心命令（详见文末“实测记录”）：

- `npm test` → **273 passed / 34 files**
- `npx tsc --noEmit` / `npm run lint` / `npm run build` / `npm run studio:build` → 全过
- `studio:svg-e2e` → **80 checks**
- `studio:svg-feature` → **40 checks**（本轮新增，24.80s 完整成片）
- `studio:release` 30 / `studio:ci-render` 14 / `studio:acceptance` 76 / `studio:e2e` 208+129
- `studio:perf` 12 / `studio:svg-perf` 10 / `studio:scroll-action` 8 / `studio:svg-demos` 3 / `verify:visuals` 8
- 浏览器：Chromium / Edge / Firefox / WebKit 的 editing 套件均 **129 PASS**；
  Chromium / WebKit acceptance **76 PASS**；Firefox acceptance **75 PASS**（浏览器契约，见矩阵）。

## 1. 完整作品（阶段三）

项目：`examples/svg-feature-film.json`（生成脚本 `scripts/make-svg-feature.ts`），Studio 编辑后
保存为 `studio/projects/svg-feature-studio.json`，证据副本：
`docs/studio/svg-feature/final-video-spec.json`（Studio 工序后的最终 spec）与
`docs/studio/svg-feature/source-video-spec.json`。

| 要求 | 实际 |
|---|---|
| 时长 15–30s | 编译后 **744 帧 / 24.80s @30fps** |
| 多场景 | 3 场景：logo-build → network → composite，fade + slide 转场 |
| 独立节点/属性轨道 | 3 个 SVG 元素、39 条轨道（含 morph、trim、pathProgress、mask、gradient、spring、cubic-bezier） |
| 曲线 | 每场景至少一条自定义 cubic-bezier `[0.16,1,0.3,1]`；Studio 内另加 anchorX 曲线 `0.22` |
| 形变 | A `morphProgress`，C `veil.maskMorphProgress` + path morph |
| 位置/缩放/旋转 | A/B/C 均有 x/y/scale/rotation 轨道 |
| focus | 每场景 3 个 focus action（active → context → active） |
| 字幕 | 9 条 caption action，`captions.enabled=true`，编译 stats 9 |
| 音频 | 自研 CC0 BGM + 3 个 SFX，真实 AAC 48kHz，响度 **-15.4 LUFS / -1.4 dBTP** |
| Studio 工序 | E2E 真实打开 → Inspector 加 keyframe → Curve lane 改贝塞尔 → Save As → 关闭重开 → 继续编辑 → 队列/CLI/Player |
| 真实成片 | `docs/studio/svg-feature/svg-feature-film.mp4`（H.264 1080×1920，744 帧，AAC） |

同帧对照（frame 600，场景 C）：

- queue 两次渲染像素哈希完全一致；
- queue 与 CLI still 解码像素完全一致；
- Player 原生 1080×1920 截图 vs queue：**1.23% changed, mean 4.11, max 675**；
  阈值 `<2% + mean<8`，差异集中在文字/渐变边缘抗锯齿；位置、形变、遮罩、字幕、时序均一致。
- Player 正反 seek 回同一帧哈希一致。

## 2. Action 覆盖

| Action | 状态 | 证据 |
|---|---|---|
| enter | PASS | `tests/actions.test.ts` + demo A/feature |
| exit | PASS | easing/action unit |
| move | PASS | actionMath unit |
| state | PASS | demo B 网络状态 + compiler tests |
| focus | PASS | feature 9 focus actions + focus unit |
| flow | PASS | demo B/feature，真实曲线分叉与信号点 |
| caption | PASS | feature 9 captions，AAC 成片含字幕 |
| audio | PASS | release E2E 真实 AAC/trim + feature BGM/SFX |
| camera | PASS | camera unit 11 + demo/feature 相机路径 |
| type / click | PASS | schema + compiler + unit |
| highlight / output | PASS（schema+examples validate） | 无独立视觉回归，仍由编译器校验 |
| chart / variable | PASS（schema+examples validate） | 数据模板示例通过 validate，无专属断言 |
| scroll | PASS | `scrollOffsetAt` 单测 + `studio:scroll-action` 真实 still 回归（f0=f10，f30/f40 位移不同） |

## 3. SVG 属性/轨道覆盖

| 类别 | 状态 | 证据 |
|---|---|---|
| x / y / scaleX / scaleY / rotation / anchorX / anchorY | PASS | schema/validate + demo A/B/C + Studio E2E |
| opacity / fill / stroke / strokeWidth | PASS | demo/feature + E2E |
| trimStart / trimEnd / trimOffset / dashOffset | PASS | demo A/B/C + path unit |
| pathProgress / pathMotion 切线 | PASS | demo A/B/C + E2E |
| morphProgress（兼容直接 / 重采样） | PASS | demo A/feature，refuse/reject 单测 |
| letterSpacing | PASS | demo A/B/C，字幕/标题 |
| gradientAngle | PASS | demo A/B/C |
| gradientStopOffset（整组/逐 stop） | PASS | 单测 + demo |
| gradientStopColor（逐 stop） | PASS | 单测 + SVG 轨道 E2E |
| gradientMorphProgress（stop 数量 morph） | PASS | `morphStops` union 重采样契约；单测 + Studio UI E2E |
| maskX/Y/Scale/Opacity | PASS | demo C + E2E |
| maskMorphProgress（path 与非 path 契约） | PASS | path demo + rect/circle 单测 |
| defs 级动画在 Canvas 实时求值 | PASS | E2E `gradientStopColor[0]` / `final stops`，无 `—` |

## 4. Canvas / Timeline / Inspector 操作

| 操作 | 状态 | 证据 |
|---|---|---|
| 选中 SVG 节点、组内选择、展开层级、编组/解组 | PASS | atom/E2E |
| 拖动/缩放/旋转节点 | PASS | editing/studio E2E |
| 锚点拖柄 | PASS | svg E2E |
| 路径锚点/控制柄拖拽、切线参考线、反向 | PASS | svg E2E |
| 路径细粒度锚点插入/删除 | PASS | Canvas 插入/删除锚点（de Casteljau 中点、合法路径）；单测 + svg E2E |
| 关键帧添加/删除/复制/批量移动 | PASS | svg E2E |
| SVG 轨道矩形框选/Shift 多选 | PASS | svg E2E |
| 拍点/整数帧吸附 | PASS | svg E2E 开关两种结果 |
| Curve lane 控制柄/数值/预设/reset/copy-paste | PASS | svg E2E |
| 多选 mixed 曲线、不自动合并、单事务 undo | PASS | svg E2E |
| Spring 曲线/Inspector 同步 | PASS | svg E2E |
| SVG 轨道筛选 | PASS | svg E2E |
| 轨道虚拟化 | PASS | SVG 轨道 DOM 窗口化：300 轨道仅渲染 80 行，内存/帧率写入 `svg-perf.json` |
| 撤销/重做、保存重开、继续编辑 | PASS | svg/feature E2E |

## 5. 素材、保存恢复、导出

| 链路 | 状态 | 证据 |
|---|---|---|
| 本地 SVG 安全导入/复杂树/clip/gradient | PASS | svg E2E |
| 可编辑 SVG 素材替换 | PASS | svg E2E + unit |
| 素材不可变快照/原快照重试/GC/refcount | PASS | `assetSnapshots` 3 tests + release 30 |
| 保存/关闭/重开/继续编辑 | PASS | svg E2E + feature E2E |
| 恢复记录/取消/重试 | PASS | editing 129 + release |
| 队列 still/video + ffprobe | PASS | ci-render 14 + feature 40 |
| CLI still/视频 | PASS | release/feature 队列 vs CLI 像素一致 |
| Player 同帧/反序/原生导出 | PASS | svg E2E + feature 40 |
| MP4 H.264/AAC/响度 | PASS | release + feature（AAC 48k，-15.4 LUFS） |

## 6. 浏览器矩阵（实际运行）

| 浏览器 | editing 129 | acceptance | feature 40 | 结论 |
|---|---|---|---|---|
| Chromium 121 | PASS | 76 PASS | PASS | 主验证通道 |
| Edge（本机） | PASS | 未跑本轮 acceptance | 未跑 | editing 通过 |
| Firefox 1589 | PASS | **75 PASS（浏览器契约）** | 未跑 | 合成 IME 契约见下 |
| WebKit（Playwright） | PASS | 76 PASS | 未跑 | 无头 WebKit，不等同 Safari 真机 |
| Safari 真机 / iOS | — | — | — | **BLOCKED**：无设备，不冒充 |

Firefox 浏览器契约：Playwright 的 `dispatchEvent("compositionstart")` 不是真实 IME 会话，之后 Firefox 的
controlled textarea 不再接受 fill/insertText。Chromium/WebKit 保留“composition 期间 Enter 不关闭 +
composition 后 Enter 提交”精确断言；Firefox 用浏览器原生 `document.execCommand("insertText")` 验证正常
中文内联提交（75 checks）。这是明确的浏览器差异契约，不冒充 Firefox 通过同一合成 IME 路径。

## 7. 仍未完成（必须保留）

| 项 | 状态 | 原因 |
|---|---|---|
| Safari/iOS 真机 | BLOCKED | 无设备；WebKit 无头不算真机 |
| 账号/云协作/多租户/SaaS | N/A | 不在稳定版目标 |
| Firefox 同一 synthetic IME 路径 | 契约化 | 改用浏览器原生 insertText；Chromium/WebKit 保留精确 IME 断言 |

## 8. 最终 GO/NO-GO 决定

- **GO**：本地桌面稳定版（Chromium / Edge / Firefox / WebKit）。P0 和 P1 均有实际测试、真实渲染与浏览器矩阵证据；24.8s 成片可独立播放。
- **NO-GO**：Safari/iOS 真机支持声明。无设备，WebKit 无头不构成真机验证；作为明确的发布边界接受，不隐藏。
- 未获维护者许可前不发布、不推送、不打 tag；本轮 P1 修复为本地提交。

## 9. 复现

```bash
npx tsx scripts/make-svg-feature.ts
npm run validate -- examples/svg-feature-film.json
npm run studio:svg-feature          # 40 checks；真实 744 帧 MP4+AAC
npm run studio:svg-e2e              # 80 checks
npx vitest run
npx tsc --noEmit && npm run lint && npm run studio:build
STUDIO_E2E_BROWSER=firefox npx tsx studio/e2e/editing.e2e.ts
STUDIO_E2E_BROWSER=webkit  npx tsx studio/e2e/studio30.e2e.ts
```

## 10. Motion Design 专项

三支实际 Studio 编辑流程产出的成片（详细实现与评分见
[docs/studio/MOTION_DESIGN.md](./MOTION_DESIGN.md)）：

| 作品 | 规格 | 时长 | MP4 帧数 | Studio E2E | 设计 lint |
|---|---|---|---|---|---|
| BreezeKeys 产品宣传 | 1920×1080 | 15.00s | 450 | 60 checks PASS | 0 错误 / 0 警告 |
| 纯 SVG 技术讲解 | 1080×1920 | 30.00s | 900 | 59 checks PASS | 0 错误 / 0 警告 |
| TechShort 品牌 Motion | 1920×1080 | 10.00s | 300 | 58 checks PASS | 0 错误 / 0 警告 |

三支 E2E 都在 Studio 内完成：Inspector 加关键帧、Curve lane 改 `x2`、Save As 后重开、
Presets 面板应用「强调回弹」运动预设并一次撤销、Player 原生截图、queue/CLI 同帧对照、全片 MP4 探针，
并从交付 MP4 抽取评审帧与 spec 同帧做 SSIM（≥0.95）、生成移动端检查图（9:16 375px / 16:9 844px）、
读取 `review.json` 校验五项评分 ≥8 且每项有逐帧取证理由。评分不再来自 E2E 源码常量；
第二轮逐镜检查与剩余 GAP 见 [AUDIT_2.md](./motion-design/AUDIT_2.md)。

复现：

```bash
npx tsx scripts/make-motion-works.ts
npm run studio:motion:product
npm run studio:motion:technical
npm run studio:motion:brand
```

Player 与离线渲染同帧对照的判据说明：Player 截图由 Chromium 以 DPR 1 栅格化，离线 still 来自
Remotion 渲染器，字形边缘存在亚像素抗锯齿差异。`svg-e2e` 因此同时校验整帧（占比 < 1%、均值 < 1.5）
与 540×960 lanczos 降采样（均值 < 1）；实测三支 Motion 作品与 svg-e2e 均在阈值内，差异仅出现在
文字/渐变边缘，未出现元素位移、缺失或时序差异。

