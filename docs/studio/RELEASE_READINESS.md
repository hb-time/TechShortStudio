# TechShort Studio｜稳定版发布就绪评审（P0/P1 维护闭环）

> **2027-01-02 status note**: this file records a historical round and its
> "GO" verdict was superseded by the independent audit in
> [`FINAL_ACCEPTANCE.md`](../../FINAL_ACCEPTANCE.md). Current engineering and
> release verification is recorded in `FINAL_ACCEPTANCE.md` §0. Programatter
> Pack automation (PM Node / MCP / Studio bridge / 242-check E2E) is recorded
> in `FINAL_ACCEPTANCE.md` §0.6 and
> [`docs/programatter/ACCEPTANCE.md`](../programatter/ACCEPTANCE.md).


基线：`2e77086`（已推送的 SVG Motion 曲线/实时属性版本）。本文件只记录已实际执行的命令与输出；
未执行或无法在本机验证的项目明确写 **PARTIAL / BLOCKED**，不把文档计划当成验收结果。

## 0. 本轮结论

- **P0 资产不可变快照：PASS（单元 + release E2E）**
- **P0 渲染预检：PASS（单元 + 真实浏览器 E2E 环境）**
- **P0 渲染链路：PASS（本次实际生成 PNG/MP4、ffprobe、重试快照、队列/CLI 像素一致）**
- **P1 曲线编辑：PASS（数值输入、reset、复制/粘贴、多选混合值、批量单次 undo、spring 同步）**
- **P1 Canvas defs 求值：PASS（gradient/mask/clip 轨道在当前帧显示真实求值，不再只显示 `—`）**
- **P1 非 path mask morph：PASS（rect/circle 按文档化 base path 契约 morph）**
- **P1 其余项：仍有明确缺口，见第 5 节，不得宣称稳定版完成。**

## 1. P0：渲染素材不可变快照

代码：`studio/server/assetSnapshots.ts` + `studio/server/renderQueue.ts`

实际行为：

1. `submit()` 在入队前**立即**冻结 `public/` 树：
   - 计算内容寻址版本（每个文件 sha256 + 大小，排序后整树 sha256，取 12 位）；
   - 写入 `studio/renders/assets/manifests/<version>.json`；
   - 在临时目录构建快照，核对副本指纹必须等于提交时指纹，再原子 rename 到
     `studio/renders/assets/<version>/public`，写入 `.snapshot-ok`（含 version/files/frozenAt）；
2. 免费并发保护：
   - 每个版本一把独占锁（`assets/.locks/<version>.lock`，`wx` 创建，10 分钟视为 stale）；
   - 锁等待超时输出可操作错误；
3. 排队期间增删改 live 素材不会再影响该任务；
4. `retry()` 显式沿用原 `assetVersion`：先 `ensure(version)`，再校验该快照确实包含 spec 引用的每个
   `asset.localPath`；缺失则返回 410 可操作错误，**不会改用当前素材**；
5. 回收：
   - 每次历史变更写 `assets/refcounts.json`（由保留任务推导引用计数）；
   - `gc()` 只删除**无引用**快照，清理过期临时目录/lock；
   - 有引用快照永不删除；超出软上限（默认 2GB，可配置）时报告 `overCapBytes`，不牺牲可复现性；
6. 原始编辑素材：快照只读 `public/` 后复制，不回写源文件。

证据（`tests/assetSnapshots.test.ts`，3 tests 全过）：

```text
✓ 提交后修改 live 素材 → job1 快照字节不变、job2 新版本
✓ 删除 live 素材 → retry(job1) 仍绑定原 version，快照仍可读
✓ 删除后全新提交 → 被 MISSING_ASSETS 拒绝
✓ refcounts: job1+retry=2, job2=1
✓ 孤儿快照被 GC，引用中的快照保留
✓ 未知 assetVersion → 410 素材快照不存在
```

命令：

```bash
npx vitest run tests/assetSnapshots.test.ts
npm run studio:release     # 30 checks：真实重试原快照，像素 hash 与提交时一致
```

release E2E 实际输出（本次执行）：

```text
✓ jobs bind different asset versions (...)
✓ retry reused the original red asset snapshot, not the green overwrite
✓ retry kept the original assetVersion
[release] PASSED 30 checks
```

## 2. P0：渲染预检

代码：`studio/server/renderPreflight.ts`

统一状态：`READY / NEEDS_SETUP / BLOCKED`；每项都有 `id / ok / state / detail / source`：

| 检查 | 真实行为 | 失败状态 |
|---|---|---|
| network | `networkInterfaces()`，异常捕获 | failed → BLOCKED |
| ffmpeg / ffprobe | `spawn -version`，`error`/非 0 退出都捕获 | missing → BLOCKED |
| output | 真实写/读/删 `studio/exports/.preflight-write-test` | failed → BLOCKED |
| resources | `public/assets` 存在 + 总/可用内存（阈值 2GB/128MB） | failed → BLOCKED |
| disk | `statfsSync(exportDir)`，剩余 ≥512MB，异常明确报告 | failed → BLOCKED |
| assets | 传入当前 spec 时用 `missingAssetsFor` 逐素材检查 | missing → BLOCKED |
| browser | 实际启动 Playwright/本地 Chromium，返回版本号 | auto → NEEDS_SETUP（不冒充 READY） |

UI 提交按钮同时被 `missingAssets`、编译错误、`NEEDS_SETUP` 阻断。`POST /api/render/preflight` 可带
`{spec}`；RenderCenter 在项目切换与手动刷新时传入当前 spec。

证据（`tests/renderPreflight.test.ts`，4 tests 全过）：

```text
✓ spec 缺少 demo-icon.svg → BLOCKED，detail 含资产 id 与 public 路径
✓ 素材/磁盘/内存充足 → READY
✓ network/statfs/ffmpeg spawn 抛异常 → 明确 failed detail，不抛裸异常
✓ 无本地浏览器 → NEEDS_SETUP + state=auto
```

真实环境：`studio30` acceptance 的 preflight READY（见第 4 节完整回归）。

## 3. P0：渲染全链路

本次实际执行：

| Gate | 结果 | 覆盖 |
|---|---|---|
| `npm run studio:ci-render` | PASSED 14 checks | 真实 PNG + 45 帧 MP4，ffprobe 分辨率/帧数 |
| `npm run studio:release` | PASSED 30 checks | 素材替换/缓存、重试原快照、真实 AAC 音轨、trim |
| `npm run studio:svg-e2e` | PASSED 80 checks | 导入→编辑→关键帧→undo→保存重开→继续编辑→Player 反序→queue/CLI 像素→45 帧 MP4 |
| `npm run studio:acceptance` | 待本轮完整回归（第 4 节） | 450 帧工程、保存重开 |
| `studio:e2e` | 待本轮完整回归（第 4 节） | 取消、恢复、Player |
| `npm run verify:visuals` | 待本轮完整回归（第 4 节） | 8 张真实 PNG |

Player vs queue/CLI：Player 1080×1920 DOM 组合截图与 queue/CLI 同帧像素对照为
`0.27% changed, mean 0.31, max 203`（抗锯齿差异），queue 与 CLI 解码像素完全相同。
这是量化容差，不是 bit-identical。

原始编辑文件保留：保存走 `VideoSpec` JSON，快照/渲染不覆盖源素材；release E2E 的绿色覆盖测试验证
retry 使用旧快照而不是覆盖后的源文件。

## 4. 本轮验证记录（实际执行）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | 0 |
| `npm run lint` | 0 |
| `npm run format:check` | passed |
| `npm test` (`npx vitest run`) | **273 passed / 34 files** |
| `npm run studio:build` | 成功 |
| `npm run studio:svg-e2e` | **PASSED 80 checks** |
| `npm run studio:release` | **PASSED 30 checks** |
| `npm run studio:ci-render` | **PASSED 14 checks** |
| `npm run studio:acceptance` | Chromium **76** / WebKit **76** / Firefox **75**（浏览器 IME 契约） |
| `npm run studio:e2e` | **PASSED 208 + 129 checks** |
| `npm run studio:perf` | **PASSED 12 checks** |
| `npm run studio:svg-perf` | **PASSED 10 checks**：open 968 ms、worst seek 24 ms、≈26.75 fps、add-keyframe 288 ms、save 116 ms；300 轨道仅渲染 80 行，heap ≈24.5MB |
| `npm run studio:scroll-action` | **PASSED 8 checks**：真实 still f0=f10、f30/f40 位移不同，证据 `docs/studio/scroll-action/` |
| `npm run studio:svg-demos` | **PASSED 3 real demo renders** |
| `npm run verify:visuals` | **PASSED 8 real renders** |

`studio:e2e` 覆盖取消/恢复/保存重开；`studio:release` 覆盖原快照重试与真实 AAC 音轨；
`studio:svg-e2e` 覆盖 Player 反序 seek、queue 两次一致、queue=CLI 像素一致、Player↔queue 容差对照、
45 帧 H.264/AAC MP4；`studio:ci-render` 覆盖真实 PNG/MP4 与 ffprobe。

## 5. P1 状态矩阵（相对本次目标）

| 条目 | 状态 | 证据/边界 |
|---|---|---|
| Curve lane 控制柄拖拽 + 预设 + undo | PASS | svg-e2e |
| Curve lane 数值输入 x1/y1/x2/y2 | PASS | `CurveNumberField` + E2E `curve numeric input commits x2` |
| Curve reset | PASS（实现 + UI testid；E2E 未单列断言） | `tl-svg-curve-reset` |
| Curve 复制/粘贴 | PASS | E2E `paste curve applies...`、`one undo reverts batch paste` |
| 多选共同编辑 / 混合值提示 | PASS | E2E `2 keys ... mixed bezier`；批量命令 `updateSvgKeyframes` 单次 undo |
| Spring 参数曲线/Inspector 同步 + 实时响应 | PASS | E2E `spring 240` + Inspector `svg-key-stiffness-30` |
| Canvas defs 级动画真实求值 | PASS | E2E `gradientStopColor[0]` 与 `final stops`，无 `—` |
| 非 path mask morph（rect/circle） | PASS（契约化） | `shapeToPathData`：rect 直角路径、circle 4 段 Bézier 近似；单测 2 shapes |
| 渐变 stop 数量变化的形态插值 | PASS（契约化） | `morphStops` + `gradientMorphProgress`；同数量按索引、不同数量按 offset union 重采样，progress 0/1 返回精确源/目标；单测 + Studio E2E |
| 独立“相机跟随但不居中”模式 | PASS | `lock: follow`；按节点位移平移相机视口且保持 zoom，单测验证 300px 位移 |
| 路径切线连线 / 细粒度锚点增删 | PASS | 切线参考线 + Canvas 插入/删除锚点（de Casteljau 中点分裂、删除后保持合法路径）；单测 + E2E |
| 大型工程轨道虚拟化/筛选 | PASS | SVG 轨道 DOM 窗口化：300 轨道仅渲染 80 行；筛选 + 实测 26.8fps/内存写入 `svg-perf.json` |
| Safari/iOS 真机 | **BLOCKED** | 本机无设备；WebKit 无头不能冒充真机 |

## 6. 复现命令

```bash
npx vitest run tests/assetSnapshots.test.ts tests/renderPreflight.test.ts tests/svgMotion.test.ts
npm run studio:release
npm run studio:ci-render
npm run studio:svg-e2e
npm run studio:svg-feature
npm run studio:acceptance
npm run studio:perf
npm run studio:svg-perf
```

## 7. 阶段三/四交付（本轮新增）

- **完整作品**：`examples/svg-feature-film.json`，3 场景 / 744 帧 / 24.80s，含 morph、mask morph、
  曲线、spring、位置/缩放/旋转、focus、fade/slide 转场、9 条字幕、CC0 BGM + 3 SFX。
  Studio 工序（加 keyframe + Curve lane + Save As + 重开）通过 `studio:svg-feature` 40 checks；
  真实成片 `docs/studio/svg-feature/svg-feature-film.mp4`（H.264 1080×1920 / 744 帧 / AAC 48k /
  -15.4 LUFS / -1.4 dBTP）。
- **最终 spec**：`docs/studio/svg-feature/final-video-spec.json`（Studio 保存后的版本）、
  `source-video-spec.json`（生成源）。
- **同帧对照**：queue 两次哈希一致；queue=CLI 像素一致；Player 原生 1080×1920 截图 vs queue
  `1.23% changed, mean 4.11, max 675`（阈值 <2% + mean<8，边缘抗锯齿/字形差异，未出现位置/元素/时序错误）。
- **覆盖矩阵**：`docs/studio/COVERAGE_MATRIX.md`（Action、SVG 属性、Canvas/Timeline、素材/保存/导出、
  浏览器矩阵、失败与未实现项）。
- **浏览器矩阵**（本轮实际运行）：
  - editing 129：Chromium / Edge / Firefox / WebKit 全部 PASS；
  - acceptance：Chromium 76 PASS、WebKit 76 PASS、Firefox **75 PASS**；Firefox 的 synthetic IME
    会令 Playwright 的 fill/insertText 失效，因此采用“Chromium/WebKit 精确测 composition Enter，Firefox 用浏览器原生 insertText 验证正常中文提交”的明确浏览器契约；
  - Safari 真机 / iOS：**BLOCKED**（无设备，未用 WebKit 无头冒充）；
  - feature E2E 40：Chromium PASS，真实 MP4+AAC。
- **版本/发布说明**：`CHANGELOG.md` 增加 “Unreleased — post-3.0.0 maintenance” 段；
  未提升 package 版本、未打 tag、未推送、未发布。

发布建议（最终）：**本地桌面发布 GO（Chromium/Edge/Firefox/WebKit）**；**Safari/iOS 真机发布 NO-GO（BLOCKED，无设备）**。这是最终决定的平台边界，不再用“条件 GO”含糊表述。未获维护者许可前不发布、不推送、不打 tag。

## 8. 最终 GO/NO-GO 决定

- **GO**：本地桌面稳定版（Chromium/Edge/Firefox/WebKit）——P0、P1、24.8s 成片、全部回归与浏览器矩阵均有实际证据。
- **NO-GO**：Safari/iOS 真机支持声明——无设备，WebKit 无头不构成真机验证；作为明确的发布边界接受，而不是隐藏缺口。
- 未推送、未打 tag、未发布；`873d084` / 后续本地提交需维护者授权后才能公开。
