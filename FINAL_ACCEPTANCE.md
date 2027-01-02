# FINAL ACCEPTANCE｜TechShortStudio 发布前独立复盘

> **2027-01-02 当前复验（修复分支 `fix/engineering-completion-v3`）**：本文件 §1–§14 是 2026-12-25 在基线 `2ea1a03` 上的历史独立验收（当时结论 NO-GO）。本轮已完成 P0 工程修复、Studio 能力补齐、真实项目/成片重渲染与自动化回归；当前结论与证据见下方 **§0**。历史章节保留用于追溯，不再代表当前树状态。

## 0. 当前复验（2027-01-02，修复后）

基线：分支 `fix/engineering-completion-v3`，验证提交 `7446b70`（父提交 `4db6867`；其后仅 docs 验收记录提交）；PR [`#1`](https://github.com/hb-time/TechShortStudio/pull/1)；远端 CI Run [`53202972131`](https://github.com/hb-time/TechShortStudio/actions/runs/53202972131)（attempt 2，12/12 jobs success）。本机环境：Ubuntu 26.04、Node `v26.15.0`、npm `11.21.3`、ffmpeg/ffprobe `7.0.2-static`、Playwright Chromium `161.0.8219.4`（Chromium 1260）；远端 CI 使用 Node 20/24 + Ubuntu + Playwright Chromium + ffmpeg。

### 0.1 修复前后对照

| 项 | 修复前（`4db6867`） | 修复后（本提交） | 证据 |
|---|---|---|---|
| `studio/server/process.ts` | 文件缺失，3 处 import 失败 | 完整实现进程执行/二进制输出/超时/AbortSignal/输出上限/进程组清理 | `studio/server/process.ts`；`tests/process.test.ts` 8 tests |
| `npm run typecheck` | 5 errors | 0 errors | 命令退出码 0 |
| `npm run lint` | 11 errors（trammel 脚本） | 0 errors / 0 warnings | 命令退出码 0 |
| `npm test` | 247 pass / 4 suites fail（37 files） | **45 files / 347 tests pass** | `npm test` |
| `npm run studio:web` | `ERR_MODULE_NOT_FOUND ./process` | 启动成功；`GET /api/health` 200 `version 3.0.0 staticReady true` | 实测 |
| `examples/trammel-18s-2026.json` validate | 缺 6 个音频素材失败 | 0 errors / 0 warnings（6 个 CC0 音频已随仓库提交） | `npm run validate` |
| Chrome 161 大 JSON 编辑 | 44k 行 textarea 挂死（Chromium 1260） | `formatJsonForEditor` 压缩小对象/数组 + 延迟渲染详情；正常编辑 | `studio/src/model.ts`、`studio/src/components/Inspector.tsx` |
| 相机/跟踪包围盒（P0-1） | `nodeWorldBounds` 用静态几何，morph/trim 偏差 74.5–88px | 使用 `nodeEvaluatedLocalBounds`；`svgNodeBoxes` 同步；`motion-audit` 改用 `cameraViewportAt` 并识别 follow | `src/svg/evaluate.ts`、`scripts/motion-audit.ts`、`tests/svgRenderSemantics.test.ts` |
| Studio GAPS B1–B9 | linked keys/rebake/retime trim/multi-field undo/dependency view/preview export/audio sync/music policy 缺失 | 全部实现并验证（见 0.2/0.3） | 下方矩阵 |
| README HTTPS 帧数 | 写 1058 帧，实际 1050 帧 | 修正为 1050 帧 / 35s | `README.md` |

### 0.2 自动化验收矩阵（本机真实执行）

| 检查 | 结果 | 证据 |
|---|---|---|
| `npm ci` | PASS（424 packages） | 退出码 0 |
| `npm run typecheck` | PASS | 退出码 0 |
| `npm run lint` | PASS | 退出码 0 |
| `npm run format:check` | PASS | 见最终提交日志 |
| `npm test` | **PASS — 45 files / 347 tests** | `tests/process.test.ts`、`bindings`、`preview`、`avReport`、`musicPolicy`、`followGuide`、`staggerPreset`、`studioCapabilities` 等 |
| `npm run validate`（17 examples） | PASS（0 errors；既有警告保留） | 含 trammel/https/svg-feature/shape-v3 |
| `npm run lint:design:strict`（9 baseline fixtures） | PASS 0 errors / 0 warnings | 退出码 0 |
| `npm run studio:build` | PASS | Vite build |
| `npm run studio:web` + `/api/health` | PASS | `{"ok":true,"name":"TechShort Studio","version":"3.0.0","staticReady":true}` |
| `npm run studio:ci-render` | PASS 14 checks | real PNG + 45f H.264/AAC MP4 |
| `npm run studio:e2e` | PASS 208 + 130 checks（不挂起） | `docs/studio/e2e-summary.json`、`editing-summary-chromium.json` |
| `npm run studio:acceptance` | PASS 76 checks | 450f 项目 + real MP4 |
| `npm run studio:release` | PASS 30 checks | snapshot retry + real AAC trim |
| `npm run studio:perf` / `studio:svg-perf` | PASS 12 / 10 checks | `perf-studio30.json` / `svg-perf.json` |
| `npm run studio:svg-demos` / `verify:visuals` | PASS 3 / 8 real renders | `docs/studio/svg-motion/`、`docs/studio/visuals/` |
| `npm run studio:scroll-action` | PASS 8 checks | `docs/studio/scroll-action/` |
| `npm run studio:memory` | PASS（30 cycles，heap 趋势低于 16MB 阈值） | `docs/studio/memory/memory-report.json` |
| `npm run studio:svg-e2e` | PASS 80 checks | `docs/studio/svg-motion/svg-motion-e2e.json` |
| `npm run studio:svg-feature` | PASS 40 checks；744f / 24.80s / 1080×1920 / H.264+AAC 48k / −15.4 LUFS / −1.4 dBTP；SHA-256 `f679e810…08b378` | `docs/studio/svg-feature/` |
| `npm run studio:motion:product` | PASS 60 checks；450f / 1920×1080 / H.264+AAC 48k / −15.1 LUFS / −1.5 dBTP；SHA-256 `5f848e7c…08fde0` | `docs/studio/motion-design/product/` |
| `npm run studio:motion:technical` | PASS 59 checks；900f / 1080×1920 / H.264+AAC 48k / −15.2 LUFS / −1.1 dBTP；SHA-256 `6241d0aa…f619f0` | `docs/studio/motion-design/technical/` |
| `npm run studio:motion:brand` | PASS 58 checks；300f / 1920×1080 / H.264+AAC 48k / −15.0 LUFS / −1.5 dBTP；SHA-256 `99241818…a08f3d` | `docs/studio/motion-design/brand/` |
| `npm run studio:capabilities` | PASS 38 checks（真实 Chromium + Studio UI + queue + MP4 + 验证报告） | `docs/studio/capabilities/summary.json`、`preview-verify-report.json`、`preview-export.mp4` |
| `npx tsx scripts/motion-audit.ts`（三支 Motion） | product 0 flags；brand 0 flags；technical anchor max 2.38px / mean 1.0px（原 74.5–88px），3 flags（设计释放段 2.1/2.3% zoom-spike；转场边界 scene-jump） | `docs/studio/motion-design/*/motion-audit.json` |
| `studio/e2e/trammelDelivery.e2e.ts` | PASS 65 checks（linked 参数联动 + retime + save/reopen + retimed film + recording） | `trammel-18s/editing-evidence.json`、`retimed.mp4`、`retimed-project.json` |
| `npx tsx scripts/verify-trammel.ts` | PASS 23 / 0 failures | `trammel-18s/verify-geometry.json` |
| `npx tsx scripts/verify-trammel-retimed.ts` | PASS 12 / 0 failures | `trammel-18s/verify-retimed.json` |
| `npm run av-report -- --file trammel-18s/retimed.mp4 --spec trammel-18s/retimed-project.json` | PASS 9/9 checks；5 SFX events max |offset| 0.15f；−15.0 LUFS / −2.9 dBTP | `trammel-18s/retimed-verify-report.json` |
| 干净 worktree 复验 | PASS（detached `7446b70`：`npm ci` 424 packages；typecheck / lint / format / 45 files 347 tests / `studio:build` / main E2E 208；另 detached `4273d4d` 覆盖 validate 17 / strict design lint 9 / `studio:ci-render` 14 / `studio:web` health `3.0.0 staticReady true`，detached `9bd215d` 覆盖 editing 130） | 见 §0.5 |
| 远端 CI（PR） | PASS — 12/12 jobs（check Node 20/24、studio-smoke、studio-render、studio-editing、studio-release、studio-feature、studio-perf、motion product/technical/brand、studio-capabilities；attempt 2 重跑 2 个因 GitHub runner setup apt 挂起的 jobs） | https://github.com/hb-time/TechShortStudio/actions/runs/53202972131 |

> **CI 迭代记录**：首轮 PR run `53192603013` 仅 `studio-editing` 失败——Ubuntu ffprobe 下 `click.mp3` 裁后为 1 帧（8px），测试固定点击 `x=12` 落在片段外，被时间轴轨道拦截。修复为按真实 boundingBox 中心点击并增加可点击框断言（130 checks）。复跑中 `npm run studio:e2e` 在 GitHub runner 曾挂起；CI 先拆为 build+main E2E 与 editing E2E 两个各 `timeout-minutes: 12` 的步骤，随后日志定位到主 E2E 打印 `PASSED 208` 后进程仍不退出：取消任务时 `selectComposition` 未收到 Remotion `cancelSignal`，被 `raceWithAbort` 放弃的 composition 选择仍可能留下 Chromium 句柄。已在 `RenderQueue` 将 `cancelSignal` 传入 `selectComposition`（含缩略图路径）并新增取消回归测试；修复后验证 run `53202972131` 12/12 全绿（attempt 2 重跑 feature/product 两个 runner setup 挂起的 jobs）。`trammel-18s/SHA256SUMS.txt` 已按 25 个已提交文件重新生成并通过 `sha256sum -c`。

### 0.3 真实项目与成片验收

- **Trammel-18s**：f276–414 → f394 retime 验证三种时长策略：`keep` = 554 帧（保留 20f 尾帧）、`sync` = 534 帧、`trim` = 534 帧；相机 `cam-ellipse` 138→118f、`cam-finale` 394f、字幕 `cap-same` 312f、音效 `sfx-ellipse-close` 394f / `sfx-final` 438f、音乐策略 `keep/follow/trim/fit` 均已断言；参数绑定 `penX` 125→100 一次联动 pen-x f276/f553 与 ellipse scale-x/y f256/f553，一次 Undo 全部恢复、一次 Redo 全部重放；相机引导重烘焙按求值后 pen 位置重写 guide-d；预览导出真实 540×960 9s 270f AAC MP4（A/V sync 验证 3 个事件，max |offset| 0.45f）并通过内置验证报告；final 成片 554f / 1080×1920 / H.264+AAC / −15.1 LUFS / −2.8 dBTP / SHA-256 `838f65c4…0f9b`（av-report 9/9，5 SFX max |offset| 0.15f）；retimed 成片 554f / 1080×1920 / H.264+AAC / −15.0 LUFS / −2.9 dBTP / SHA-256 `285b2ec7…6595d`（av-report 9/9，5 SFX max |offset| 0.15f）；capabilities preview 270f / 540×960 / AAC / −15.0 LUFS / −3.4 dBTP / SHA-256 `7016a5bd…a644`（av-report 9/9，3 events max |offset| 0.45f）。
- **Product / Technical / Brand 三支 Motion 成片**：三支作品均通过 Studio 真实 UI 编辑（Inspector 关键帧 + Curve lane + Save As/reopen + Preset 单次 Undo + Stagger 单次 Undo）、Player/queue/CLI 同帧像素对照、真实队列全片 H.264/AAC 导出与 ffprobe/解码；评审抽帧与 spec still SSIM ≥ 0.982；product 60 / technical 59 / brand 58 checks 全部通过。SHA-256 分别为 `5f848e7c…08fde0`、`6241d0aa…f619f0`、`99241818…a08f3d`。
- **SVG Feature 成片**：744 帧 / 24.80s / 1080×1920 / H.264+AAC 48k / −15.4 LUFS / −1.4 dBTP；SHA-256 `f679e810ad753f1854bba3f86d8e3185cf9ade213284bcc89e2856c86108b378`；Studio 真实 UI 加关键帧/曲线、Save As/重开、Player 反序 seek 一致、queue 两次 still 一致、queue=CLI 像素一致、Player vs queue 0.00% changed、40 checks 全部通过。
- 可播放成片路径：`docs/studio/motion-design/product/product.mp4`、`docs/studio/motion-design/technical/technical.mp4`、`docs/studio/motion-design/brand/brand.mp4`、`trammel-18s/retimed.mp4`、`docs/studio/svg-feature/svg-feature-film.mp4`、`docs/studio/capabilities/preview-export.mp4`、`trammel-18s/final.mp4`。

### 0.4 人工验收（明确 BLOCKED）

- **正常速度 1× 连续视听评审 / 人工听审：BLOCKED**。本执行环境为无头自动化环境，无法由人工以 1× 连续观看并主观听审；抽帧、SSIM、像素探针、自动解码与自动 A/V 同步报告仅作为辅助证据，不冒充连续观看。待人工验收清单见 `docs/studio/MANUAL_REVIEW_CHECKLIST.md`：① 三支 Motion 成片与 trammel/SVG feature 全片 1× 播放（构图、视觉统一、叙事、节奏、运动、遮挡、字幕可读性、移动端表现）；② 音频主观听审（旁白自然度、音乐/音效平衡）；③ 逐条核对 `docs/studio/motion-design/*/review.json` 的人工评分与理由；④ Safari/iOS 真机触控与音频。
- **Safari / iOS 真机：BLOCKED**（无设备；无头 WebKit 不等同真机）。

### 0.5 剩余风险与最终判定

- **干净 worktree 复验**：`git worktree add --detach` 于 `/tmp/opencode/clean-final2` 检出最新验证提交 `7446b70`，执行 `npm ci`（424 packages）、`npm run typecheck`、`npm run lint`、`npm run format:check`、`npm test`（45 files / 347 tests）、`npm run studio:build`、`studio/e2e/studio.e2e.ts`（208 checks）全部通过；另于 detached `4273d4d` 完成 `validate` 17 examples / strict design lint 9 fixtures / `studio:ci-render` 14 checks / `studio:web` health `3.0.0 staticReady true` 的干净复验，于 detached `9bd215d` 完成 `studio:e2e` 208+130 的干净复验。无未提交必要文件、无本地缓存依赖。
- **工程自动验收：PASS**（上述全部自动化检查通过、远端 CI 全绿、干净 checkout 可复现）。
- **本地桌面自动回归：PASS**（Chromium/Edge/Firefox/WebKit 引擎既有证据 + 本轮 Chromium 真实渲染回归）。
- **正式发布验收：PARTIAL / BLOCKED**——人工 1× 连续视听评审与 Safari/iOS 真机验收未完成，**不得宣称正式发布验收全部完成**；仅可判定工程自动化与本地桌面自动回归通过。
- 其他风险：Chromium 161 对超大 textarea 的布局回归已用紧凑 JSON 格式化规避，但未来浏览器仍需回归；`motion-audit` 对旧版非 follow 相机仍使用解析关键帧，新增 follow 相机已支持；技术片修正后的锚点误差仍为 max 2.38px（原 74.5–88px），略高于 2px 目标；设计释放段存在 2.1–2.3%/帧 zoom-spike 与转场边界相机差异，需人工 1× 复核接受度；`npm audit --omit=dev` 为 0，但完整 dev 依赖审计仍报告 9 项（2 moderate / 6 high / 1 critical，待依赖升级专项处理）；本机使用 Node 26，远端 CI 同时覆盖 Node 20/24。

---


日期：2026-12-25（本机）
角色：独立 QA / 代码审查 / Motion Design 评审
机器可读矩阵：[`docs/studio/qa/acceptance-matrix.json`](./qa/acceptance-matrix.json)
本报告不复用此前的自评、测试数量或功能说明作为当前结论；所有 PASS 都要求能在本仓库当前树上复现。


### 0.6 Programatter Pack 复验（2027-01-02，追加）

在 §0 工程修复与 Studio 能力补齐之后，本轮追加完整 **Programatter Pack** 集成（验证代码提交 `eb31495d9e70fd1497a8305b33436e9f5b3ba52e`；其后仅验收文档提交）。所有写入仍走统一 `VideoSpec` / `EditorCommand` / `StudioStore` / `RenderQueue`，不维护第二套 AI 时间轴或工程副本；AI 标注只存在于 DOM 覆盖层。

| 项 | 本机实际结果 | 证据 |
|---|---|---|
| Pack strict validate | PASS — `pm-pack/pack.yaml` 41 matters（36 app / 5 shell） | `npm run pm:check` → `pack 'techshort-engine' v1.0.0 ok` |
| 命令注册表 | PASS — 40 个 `EditorCommand` 类型均有 Zod 严格 Schema/示例/资源字段/动态风险；全部示例在真实 fixture 上执行成功 | `npm run pm:test` → **12 tests PASS**；`tests/programatter.test.ts` |
| 真实 PM Node 契约 + MCP | PASS — **18 checks**：validate/list/describe/listCommands/video.validate/video.preflight(READY)/video.designLint + 真实 `pm-node mcp` stdio initialize/tools/list/tools/call | `npm run pm:contract` → `docs/programatter/contract.json` |
| 性能基线 | PASS — 4 项预算：validate x1000 avg 0.02ms、listResources depth2/limit200 avg 1.2ms、describe avg 0.03ms、diff 60s/129el avg 1.2ms | `npm run pm:perf` → `docs/programatter/perf.json` |
| 真实 PM Node + Studio + Chromium + RenderQueue E2E | PASS — **242 checks**；含发现/资源分页/别名/错误码、L1/L2 审批与拒绝、会话记忆作用域、真实键盘用户编辑与 stale plan、审批期间用户 Ctrl+Z 触发 `binding_changed`、10 命令原子回滚、保存/另存/重开、快照/替换/恢复、`captureFrame`、events、Flow A–E | `npm run pm:e2e` → `docs/programatter/e2e-summary.json`、5 张 `e2e-*.png` |
| Flow A REST 真实渲染 | PASS — 90f 1080×1920 H.264+AAC MP4，SHA-256 `2caa8f31381c146dabcbb440d53302a2ac9811323131f82046e053c36c7e29c0`（149074 bytes）；`studio.verifyJob` 内置报告通过（含 A/V sync） | `docs/programatter/render-evidence.json`、`docs/programatter/evidence-rest-90f.mp4` |
| Flow B Trammel | PASS — SVG node/track/keyframe 资源、`moveSvgKeyframes` 后旧帧 URI `RESOURCE_STALE`、keyframe+caption 原子 batch + 单次 Undo、90f 360×640 真实 preview 由 shell `video.avReport` 验证、`cancelJob` 清理半成品 | `docs/programatter/e2e-summary.json`（evidence.preview） |
| Flow C Product/Technical/Brand | PASS — 三支 Motion 工程逐一打开，`applyStagger`/`applyMotionPreset` 生成普通 SVG 轨道，真实 RenderQueue still 480×270 / 270×480 / 480×270，单次 Undo 移除轨道 | `docs/programatter/e2e-summary.json`（evidence.flows.motion） |
| Flow D AI/用户协作 | PASS — L1 session grant 仅相同页面会话+project UID+argsHash 复用，换路径重新审批；L2 不显示/不接受记忆；真实键盘 ArrowRight 用户编辑；用户编辑后旧 plan 返回 `REVISION_CONFLICT`；审批弹窗期间真实 Ctrl+Z 导致 `approval_denied` + `binding_changed` 且无孤儿提交/无 session grant | `studio/e2e/pmNodePack.e2e.ts` [13] |
| Flow E 审批失败/重连/磁盘冲突 | PASS — 待审批动作遇 PM Node 被杀自动取消（health watch fail-closed），重启后自动重连，身份/快照/事务持久化，事件 `studio.disconnected`/`studio.connected` 与 `sinceSeq` 续接、seq 单调；`reclaimCache` L2 逐次审批；外部磁盘修改返回 `DISK_VERSION_CONFLICT` 且不覆盖文件；页面刷新清空内存 session grant | `studio/e2e/pmNodePack.e2e.ts` [16] |
| 完整单测/验证/构建 | PASS — 46 files / **359 tests**；validate 18 examples；strict design lint 9 fixtures 0/0；typecheck/lint/format；`studio:build` | 本机命令输出 |
| 干净 checkout 复验 | PASS — detached clean worktree：`npm ci`；`npm run pm:acceptance`（pack strict + typecheck/lint/format + 12 tests + 18 contract incl. MCP + 4 perf budgets + **242 E2E**，冷缓存）PASS；`npm test` **46 files / 359 tests** PASS；validate 18 examples exit 0；strict design lint 9 fixtures 0/0 | 见下方干净 checkout 记录 |
| 远端 CI | PASS — run `53243498410`（head `eb31495d9e70fd1497a8305b33436e9f5b3ba52e`）**14/14 jobs success**，含 `programatter-contract` / `programatter-e2e` 与全部既有 Studio/motion/render jobs | https://github.com/hb-time/TechShortStudio/actions/runs/53243498410 |

#### 实现要点与修复

- `pm-pack/pack.yaml`（41 Matter）+ `scripts/pm-node-adapter.ts`（shell 只读 5 Matter）+ 官方 `hb-pm-node` 0.1.0 Linux x64 二进制（MIT，`tools/pm-node/`，可由 `PM_NODE_BIN` 覆盖）；真实 MCP stdio 入口 41 工具。
- `src/programatter/`：errors、resources（27 资源类型、稳定 UID/路径 URI、别名、分页、路径安全、revision-scoped 关键帧）、commands（40 类型 + `applyMotionPreset`/`applyStagger` 接入真实 `EditorCommand` 引擎）、policy（L0/L1/L2、session grant、审批绑定漂移检测）、diff、matters。
- `studio/src/pmNode/`：vendored Web Bridge/Overlay 协议客户端（MIT）、`ProgramatterService` 全部 app Matter 处理器、审批队列/弹窗（来源/Matter/资源/revision/输出路径/可撤销性/风险/Diff 计数）、AI 注意力覆盖层与 TopBar 暂停/清除控制、idempotency/revision/plan/transaction/report/snapshot 持久化、render/preview/cancel/verify/captureFrame、事件与重连语义。
- 安全修复：session grant 绑定 project UID + argsHash 且只在审批绑定有效后写入；审批弹窗等待期间健康探测 PM Node，节点失联时取消待审批并 fail-closed，避免孤儿写入；审批期间真实用户编辑 → `binding_changed` 拒绝。
- 干净 checkout 首次冷缓存渲染暴露 `studio.captureFrame` pack `timeout_ms: 30000` 小于其默认 120s 等待：已在 `pm-pack/pack.yaml` 提升到 180000 并重新从冷缓存通过完整 `pm:acceptance`（242 E2E）。
- `studio/server/avReport.ts` 支持片段渲染范围校验（`studio.verifyJob` 对 90f 片段按请求 from/to 校验，不再误用全片帧数）；`vitest.config.ts` testTimeout 15s 避免并行重测试抖动。
- 文档：`docs/programatter/` 13 份文档、contract/perf/e2e/render 证据与 90f 可播放样本；CI 新增 `programatter-contract` / `programatter-e2e`（PR/push/nightly/release 复用）。

#### 干净 checkout 记录

`git worktree add --detach /tmp/opencode/clean-programatter 43a9d24`（与最终提交代码一致；验证期间仅另含下方 `pack.yaml` timeout 修复与验收文档）→ `npm ci` → 清空 `studio/cache`、`studio/renders`、`studio/programatter` 后执行：

```text
npm run pm:acceptance   # pack 41 matters; typecheck/lint/format PASS; 12 tests; 18 contract incl. MCP; 4 perf budgets; pm:e2e PASSED 242 checks (冷缓存)
npm test                # Test Files 46 passed (46) / Tests 359 passed (359)
npm run validate -- <18 examples>   # exit 0 (既有 SVG_MORPH_RESAMPLE / NODE_TITLE_OVERFLOW 警告保留)
npm run lint:design:strict -- <9 baseline fixtures>  # 9 files, 0 errors / 0 warnings
```

#### 边界（如实说明）

- **BLOCKED**：人工正常速度 1× 连续视听评审/主观听审（无头环境不能替代真人）；提供 `docs/programatter/evidence-rest-90f.mp4` 与既有成片/`docs/studio/MANUAL_REVIEW_CHECKLIST.md`，仍待人工复核。
- **BLOCKED**：Safari/iOS 真机验证（无设备；headless WebKit 不等同真机）。
- `captureFrame` 仅支持真实 RenderQueue 静帧（`mode=render`）；Player DOM 截图模式返回 `CAPABILITY_UNAVAILABLE`，未伪造。
- 事件历史保存在 Studio 页面内存（TTL 15min，最多 1000 条）；刷新/服务重启重置事件流，但工程身份/plan/transaction/report/snapshot/idempotency 持久化在 `studio/programatter/state.json`（运行时忽略）。
- PM Node Web Bridge 按顺序处理 app job：审批弹窗打开期间其他 app Matter 排队；shell 只读 Matter 可独立运行。
- 未实现多标签页共享 StudioStore；通过 revision 与磁盘 hash 冲突拒绝静默覆盖。
- Programatter 自动验收为 **PASS**；正式发布验收仍受上述人工/真机 BLOCKED 项限制，保持 **PARTIAL / BLOCKED**（与 §0.5 一致）。


### 0.7 Android APK + PM Node AAR 复验（2027-01-02，追加）

| 项 | 结果 | 证据 |
|---|---|---|
| 离线移动 API 单测 | PASS — **6 tests**（list/open/validate、save/create/duplicate/snapshot/restore/recovery、非 Android 环境诚实 BLOCKED/501、上传/SVG/安全/引用、native 渲染队列/取消/重试/预览/缩略图/缓存、sha256、pg 身份/记录/磁盘 hash） | `npm run android:test` → `tests/mobileApi.test.ts` |
| APK 构建 | PASS — `npm run android:apk`（`3.0.0-mobile.2`）：Vite mobile+render 双入口 → 54/54 app combined pack（真实 `pm-node validate --strict`）→ aapt2/javac/d8/zipalign/apksigner；平移约 27.5 MB | `android/build/techshort-studio-mobile.apk`（git-ignored 构建产物） |
| APK 静态检查 | PASS — **32 checks**：package/label/launchable、minSdk 28/targetSdk 35、INTERNET、classes.dex/resources.arsc、mobile.html + render.html、mobile/render JS + 12 audio、54 全 app matters、无 shell、5 改写 actions、TechShortNative/MobileRenderer/MobileMediaAnalyzer、AAR PmNode/PmWebViewAction/PmAnnotationController、3 ABI JNI、字体、apksigner 验签 | `npm run android:check` → `docs/mobile/evidence/apk-check.json` |
| 真机设备 E2E | PASS — **77 checks**（Xiaomi 23113RKC6C，Android 16，arm64-v8a，debug APK）：54/54 matters（41 Web Bridge + 13 AAR）、5 shell 等效 Matter、`video.validate @current` 拒绝、1080×1920 PNG/MP4 + 7 缩略图、9 项 `verifyJob`（解码 PCM 响度/同步）+ `video.avReport`、静音预览 360×640、取消无残留、2× 2160×3840 分块静帧/视频、16:9 1920×1080 横屏静帧/视频、文件选择器上传 SVG + 持久化、MediaStore 下载、原生审批/标注、0 console/page 错误 | `npm run android:device-e2e` → `docs/mobile/evidence/device-e2e.json`、`device-studio.png`、`device-native-approval.png`、`device-native-annotation.png`、`device-render-thumbnails.png` |
| AAR 修复 | PASS — upstream `1da1eee` + `android/patches/hb-pm-node-web-bridge-android.patch` 重编 AAR；Android JNI `kind: app` 在 Web Bridge 注册 action/approval 时走 Web Bridge（Studio 41 actions），否则走原生 AAR handler（13 Android extension actions） | `android/libs/hb-pm-node-android-0.1.0.aar`（sha256 `db9771a7…f4bc0`）、`android/libs/PM-NODE-LICENSE.txt` |
| 文档 | PASS | `docs/mobile/ANDROID_APK.md`、`android/README.md`、README/CHANGELOG/THIRD_PARTY_NOTICES |
| 干净 checkout 构建 | PASS — 见 §0.9（最终代码提交上 detached worktree `npm ci` + `npm run android:acceptance` + `npm test`） | clean worktree 产物 |
| 远端 CI | PASS — run `53253019985`（初版 `65881f4`）与 §0.9 最终提交 run；含 `android-apk` job | https://github.com/hb-time/TechShortStudio/actions/runs/53253019985 |

#### Android 边界（如实说明）

- 开发版 APK 使用 debug keystore 签名且 `debuggable=true`、WebView 调试开启；未做 release 上架签名/混淆/Play 审核配置。
- APK 内**没有** Remotion/Chromium/FFmpeg/Node 运行时；已改用 Android 原生链路补全离线渲染：render WebView（共享 TechShortVideo/Thumbnail）+ PixelCopy + 分块拼接 + MediaCodec H.264/AAC + MediaMuxer + WebAudio OfflineAudioContext 混音 + JS BS.1770 响度归一化 + MediaExtractor/MediaCodec 成片验证。不承诺与桌面 Chromium/x264/FFmpeg 像素级一致；CRF 映射为 VBR 码率近似，AAC 约 64ms 尾部填充，实测 1080p 约 4fps，长片批量导出仍建议桌面 Studio。
- 54/54 Android Pack matters 均为 app 可执行：41 个 Web Bridge app（36 核心 + 5 个桌面 shell 的离线改写）+ 13 个 AAR 原生；桌面 `pm-pack/pack.yaml` 保持 41（36 app + 5 shell）不变。
- 数据存储于 WebView localStorage（quota 满时保留内存态）；上传素材/渲染输出/spec 快照/PCM 位于应用私有 `mobile-fs`；清除 App 数据会重置全部本地状态。未实现多标签页共享 Store。
- 真机验收仅当前 Xiaomi Android 16 arm64 设备；其他厂商 ROM/iOS 未验证；人工 1× 视听与 Safari/iOS 真机 BLOCKED 不变。

### 0.8 Studio 取消渲染生命周期修复与最终 CI（2027-01-02，追加）

| 项 | 结果 | 证据 |
|---|---|---|
| 根因 | `@remotion/renderer` 4.0.551 的 `internalRenderFramesRaw` 在 setup 期被 `cancelSignal` 取消时，`Promise.race` 已 reject，但晚到的 setup 分支仍启动 `innerRenderFrames` 与 `cycleBrowserTabs()`；该 200ms 定时器从未被 stop，浏览器关闭后持续报 `Protocol error (...): Target closed` 或空转，Node 进程无法退出，导致 `studio-editing` CI 在 `PASSED 208` 后挂到 12 分钟超时 | 取消复现脚本（pinned Chromium 1260） |
| 修复 | `scripts/patch-remotion-renderer.mjs` 经根 `postinstall` 幂等应用 CJS/ESM 补丁：setup 期取消记录 `cancelledBeforeSetup`，晚到分支只 `cleanupServer(false)` 不启动渲染；`cycleBrowserTabs` 遇关闭目标立即停止重排；Remotion 代码形状变化时脚本响亮失败 | `package.json` `postinstall`、`CHANGELOG.md` |
| 回归 | PASS — 复现脚本 8 种取消时机（0/50/100/200/400/700/1000/1500ms）全部 `cancelled`，0 残留定时器，自然退出 0；本机主 Studio E2E 208 checks PASS exit 0（0 条 `ProtocolError`）；editing E2E 130 checks PASS exit 0；`npm test` 47 files / 363 tests PASS；typecheck/lint/format:check PASS | 本机命令输出 |
| 远端 CI | PASS — run `53259882246`（head `f4928bd`，PR #2，attempt 1）**15/15 jobs success**，含 `studio-editing`（main E2E + editing E2E）与 `android-apk`；此前 docs-only 提交 `d5fcd12` 的 run `53253984279` 因该 Remotion 泄漏 14/15 失败（日志显示 `PASSED 208` 后定时器超时） | https://github.com/hb-time/TechShortStudio/actions/runs/53259882246 |

### 0.9 Android 端全能力补全（2027-01-02，追加）

本节记录 `3.0.0-mobile.2` 的 Android 端全能力补全；与 §0.7 初版记录冲突处以本节为准。

| 项 | 结果 | 证据 |
|---|---|---|
| Shell 等效 Matter | PASS — Android combined Pack 将 `video.preflight`/`video.validate`/`video.designLint`/`video.avReport`/`studio.listCommands` 改写为 5 个 Web Bridge app actions；54/54 matters 全 app/available；`@current` 别名按桌面语义拒绝 | `src/programatter/mobileMatters.ts`、`scripts/build-android.ts`、`docs/mobile/evidence/device-e2e.json` |
| 原生离线静帧/缩略图 | PASS — render WebView Thumbnail → PixelCopy → PNG；`captureFrame` 1080×1920、2× 分块 2160×3840、16:9 1920×1080；7 张场景缩略图经 UI 生成并加载 | `studio/src/render/RenderHarness.tsx`、`android/.../MobileRenderer.java`、`device-render-thumbnails.png` |
| 原生离线视频/混音 | PASS — 15f 1080×1920 H.264+AAC MP4、静音 360×640 预览 6f、取消无残留、2× 2160×3840 2f 分块视频、1920×1080 8f 横屏视频；WebAudio 混音 + BS.1770 归一化 + MediaCodec/MediaMuxer | `studio/src/mobile/audio.ts`、`renderQueue.ts`、`MobileRenderer.java` |
| 成片验证 | PASS — `studio.verifyJob` 对输出 MP4 真实解码验证 9 项 checks（probe/codec/resolution/fps/frames/duration/audio/loudness/av_sync）全 PASS；`video.avReport` 对 job 与预览文件均 PASS | `Android/.../MobileMediaAnalyzer.java`、`docs/mobile/evidence/device-e2e.json` |
| 上传/SVG/下载持久化 | PASS — 文件选择器上传 SVG → native `mobile-fs` + SVG 可编辑导入 + WebView 重载后仍在；Blob 下载经 MediaStore 保存到 `Download/TechShortStudio/`；上传素材/SVG/引用/队列取消/重试/预览/缩略图/缓存单测 | `studio/src/mobile/native.ts`、`downloads.ts`、`tests/mobileApi.test.ts`（6 tests） |
| 静态/真机门禁 | PASS — `npm run android:acceptance`：6 tests、32 静态 APK checks、APK 27.5 MB；真机 `android:device-e2e` **77/77 PASS**（Xiaomi 23113RKC6C / Android 16 / arm64）；`npm test` 47 files / **365 tests**；typecheck/lint/format PASS | 本机命令输出；`docs/mobile/evidence/apk-check.json`、`device-e2e.json` |
| 干净 checkout | PASS — detached worktree `/tmp/opencode/clean-android-cap` @ `b78de18`：`npm ci` PASS；`npm run android:acceptance` PASS（6 mobile API tests + Vite mobile/render build + 54/54 app pack strict validate + APK 27.5 MB + 32 静态 checks）；`npm test` 47 files / **365 tests** PASS；在该 clean-built APK 上真机 `android:device-e2e` **77/77 PASS**（evidence 已更新，`docs/mobile/evidence/apk-check.json` sha256 为 clean APK `e8e3810d…`，bytes 28,859,982） | clean worktree 命令输出、`docs/mobile/evidence/` |
| 远端 CI | PASS — run `53275612478`（head `b78de18`，PR #2，attempt 1）**15/15 jobs success**，含 `android-apk`（`npm run android:acceptance`，APK + 32 checks）与全部 check/studio-editing/render/motion/programatter jobs | https://github.com/hb-time/TechShortStudio/actions/runs/53275612478 |

**全能力补全后的诚实边界**：

- 渲染由 Android WebView/PixelCopy/MediaCodec 实现，不是 Remotion/Chromium/FFmpeg；与桌面 x264/FFmpeg 不承诺像素级一致；CRF→VBR 近似、AAC 约 64ms 尾部填充、JS BS.1770 响度（与 ffmpeg 差异约 0.6 LU 内）、1080p 约 4fps；2×/4K 分块更慢且占内存。
- Debug APK；无多标签共享 Store；其他 ROM/iOS 未验证；人工 1× 视听与 Safari/iOS 真机仍 **BLOCKED**。

### 0.10 Android 能力补全后的加固与一致性修复（2027-01-02，追加）

本节记录在综合审查后补齐的 Android 端一致性/安全能力，与 §0.9 的计数冲突处以本节为准。

| 项 | 结果 | 证据 |
|---|---|---|
| 素材不可变快照 | PASS — 任务提交按引用素材内容 SHA-256 冻结到 native `studio/renders/assets/<version>/`（manifest + `.snapshot-ok`）；重试校验文件长度/hash 后复用原快照，篡改/缺失返回 410 `ASSET_SNAPSHOT_MISSING`；`reclaimCache` 清理未引用版本并返回真实 GC；WebView 渲染/离屏混音/验证模板均从快照读取 | `studio/src/mobile/renderQueue.ts`、`audio.ts`、`studio/src/engine/AssetBaseUrl.tsx`、`studio/src/render/RenderHarness.tsx`、`android/.../TechShortNative.java` `readFileBase64`；`tests/mobileApi.test.ts`（8 tests） |
| 缩放后成片验证 | PASS — 桌面 server/CLI、Programatter shell 与 Android `studio.verifyJob` / `video.avReport` 按任务 scale/metadata 校验 resolution；真机 2× 2160×3840 视频的 `resolution` check PASS | `studio/server/avReport.ts`、`studio/server/server.ts`、`studio/src/mobile/renderQueue.ts`、`scripts/pm-node-adapter.ts`、`scripts/av-report.ts`、`docs/mobile/evidence/device-e2e.json` |
| 输出尺寸上限 | PASS — 共享 `scaledOutputDimensions` / `MAX_OUTPUT_DIMENSION=3840`，桌面/移动队列与 `MobileRenderer` 均拒绝 scale 后宽或高超过 3840 的输出；2× 1080×1920 → 2160×3840 保持可用 | `src/compiler/renderLimits.ts`、`studio/server/renderQueue.ts`、`android/.../MobileRenderer.java`、`tests/mobileApi.test.ts` |
| Android 安全边界 | PASS — Studio/render WebView 仅允许 `127.0.0.1:<webPort>` 同源导航（外部 http(s) 交系统浏览器、其余阻止）、mixed content `NEVER_ALLOW`、禁多窗口；Manifest 仅保留 `INTERNET`；Network Security Config 仅允许 loopback 明文；静态检查新增权限/配置断言 | `android/.../MobileStudioActivity.java`、`MobileRenderer.java`、`AndroidManifest.xml`、`android/res/xml/network_security_config.xml`、`android/build.sh`、`scripts/android-check.ts`（34 checks） |
| 桌面 SVG 上传原子性 | PASS — 上传前先做危险内容与可编辑子集解析，失败返回 400/422 且不写磁盘；SVG 响应附加 `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`；HTTP 单测覆盖 | `studio/server/server.ts`、`workspace.ts`、`tests/studioServer.test.ts` |
| 本机门禁 | PASS — `android:test` **8/8**、`android:check` **34/34**、真机 `android:device-e2e` **80/80**（Xiaomi 23113RKC6C / Android 16 / arm64-v8a）、`npm test` 47 files / **367 tests**、typecheck/lint/format、`studio:build`、`pm:contract` 18/18 | 本机命令输出；`docs/mobile/evidence/` |
| 干净 checkout | PASS — detached worktree `/tmp/opencode/clean-android-hardening` @ `115277a`：`npm ci` PASS；`npm run android:acceptance` PASS（**8 mobile API tests** + Vite mobile/render build + 54/54 app pack strict validate + APK 28,876,447 bytes / sha256 `8a70f33d…f66ad1d` + **34 static checks**）；`npm test` 47 files / **367 tests** PASS；在该 clean-built APK 上真机 `android:device-e2e` **80/80 PASS**（evidence 已更新） | clean worktree 命令输出；`docs/mobile/evidence/apk-check.json`、`device-e2e.json` |
| 远端 CI | PASS — run `53280774591`（head `ddfa9b1`，PR #3，attempt 1）**15/15 jobs success**，含 `android-apk`（`npm run android:acceptance`，8 tests + APK + 34 static checks）与全部 check/studio-editing/render/motion/programatter jobs | https://github.com/hb-time/TechShortStudio/actions/runs/53280774591 |

**加固后的诚实边界**：loopback 文件服务仍无跨进程鉴权；debug APK 仍 debug 签名/`debuggable=true`/WebView 调试开启；人工 1× 视听与 Safari/iOS 真机仍 **BLOCKED**；iOS/其他 ROM 未验证。

---

## 1. 验收基线

| 项 | 值 |
|---|---|
| 分支 / commit | `master` / `2ea1a033132d90d1e5c73cc76a39948351730065`（`2ea1a03`） |
| 验收开始时工作区 | clean |
| 版本 | `techshort-engine@3.0.0` |
| Node / npm | v24.24.0 / 11.12.0 |
| OS | Windows 11 10.0.26300 x64 |
| Chromium | 121.0.6167.57 |
| ffmpeg | 7.0-essentials_build（ffprobe 同版本） |
| 远端 | `git@github.com:hb-time/TechShortStudio.git`（public） |
| 远端 CI | run `51739095521`，headSha 精确为 `2ea1a03`，conclusion `success` |
| 依赖 | lockfile 存在；`npm ls --depth=0` 无缺失；Remotion 4.0.551 / React 19.3.1 / zod 4.6.7 / Playwright 1.66.1 |
| 验收结束时工作区 | 仅被本轮审计产物修改（`docs/studio/qa/**`、`scripts/qa-motion-metrics.ts`、`studio/e2e/qaBlank.e2e.ts`、重跑后的 docs 证据）；未提交、未推送、未打 tag |

> 代码/数据基线是 `2ea1a03`。本报告新增的审计文件本身不参与“当前版本”判定；clean install 验证是在 `git worktree add --detach 2ea1a03` 的干净树中完成的。

---

## 2. 三个独立结论

| 结论 | 判定 | 具体阻断条件 |
|---|---|---|
| **本地稳定版** | **NO-GO** | P0-1 跟踪指标不成立（实测 74.5–88px，不是 2px）；P0-2 三支成片题材未按本轮要求交付；P1-1 MP4 与 Player/spec 存在系统性色阶偏移；P1-2 渲染超时缺失；P2-3 `studio:e2e` 命令在 208 检查后不退出 |
| **远端发行版** | **NO-GO** | 上述内容/跟踪阻断；已提交证据中存在本机绝对路径；远端 CI 虽绿但不覆盖 `studio:e2e` / release / perf / 三支 Motion E2E；未打 tag、未生成发布物 |
| **专业 Motion Design 工作台** | **NO-GO** | 技术片不是 HTTPS 片；产品片缺 BLE、ESP32-C3、目标切换；品牌片没有用新 Stagger 实际编排并保存；Stagger 无预览/跨组/起始帧/自定义顺序；预设参数表单与跟踪/色彩缺陷 |

这不是“测试全绿所以 GO”。本轮所有单项检查（见 §4）确实通过，但核心 P0 验收项与交付物不成立，所以按既定纪律必须 NO-GO。

---

## 3. 需求追踪矩阵（摘要）

完整 51 项见 `acceptance-matrix.json`。状态含义：PASS / FAIL / PARTIAL / BLOCKED / NOT IMPLEMENTED。

### 3.1 已实现且已验证（PASS）

- Player → VideoSpec → Remotion PNG/MP4；preflight 真正启动浏览器、检查 ffmpeg/ffprobe/磁盘/网络/资源（`studio30` 76 检查、`ci-render` 14 检查）。
- 字幕/音乐/旁白左裁、camera path 中间帧、Undo/Redo、保存重开（`editing` 129 检查、`studio30` 76 检查）。
- JSON 0.3 合法编辑 → Undo/Redo → 保存重开 → 导出；素材快照 A/B/C 与重试复用提交时快照（`studio:e2e` 208、`release` 30）。
- ENOSPC、statfs EACCES、非法 Chromium 路径、浏览器启动失败、探针异常均返回结构化诊断（`tests/renderPreflight.test.ts` 8 项）。
- 独立原生 SVG 像素参照 9 个语义用例 + 1 个中间插值帧：8 项 mean 0–1.17、max ≤3；mask 边缘 AA max 74（1.5%）；未放宽阈值、未删失败用例（`docs/studio/svg-reference/`）。
- 历史语义：group opacity、`visible=false`、polyline、trimOffset、mask/clipPath、非缩放描边、gradient、text-anchor。
- 60s / 129 元素性能：打开 576ms、缩放 550ms、12 选 449ms、拖动 308ms、保存 4ms、27.0fps。
- 60s / 101 节点 / 300 轨道 / 801 关键帧：打开 945ms、最差 seek 24ms、26.2fps、加关键帧 251ms、保存 91ms。
- 30 次删除 clip + Undo + 每 5 次重开 + 深 seek：heap 9.52→11.72MB（+2.19，阈值 16），chrome 峰值 359.14MB，server RSS 237.5→160.4MB。
- Stagger（选中组的直接子节点）：属性 opacity/y/scaleX，4 种顺序，时长/间隔，冲突/越界/空选区拒绝，一条命令一次 Undo，产物是普通可编辑 SvgTrack。产品 37 轨、技术 3 轨、品牌 9 轨，空白工程实际 8 轨并一次撤销。
- 曲线数值输入与控制柄同步、spring 关键帧、defs 实时求值：既有 E2E 复跑通过。
- 空白工程：UI 新建项目 → 上传 SVG（9 节点）→ 组 Stagger → x 关键帧 + curve x2=0.22 → preset + Undo → 文本编辑 → 保存/重载/重开 → 队列渲染 30 帧 1080×1920 H.264；25 项检查通过。
- 安全边界：路径遍历、绝对路径、符号链接、SVG script/事件/外部 href、上传 20MB、JSON 4MB、API token/Origin 均有实现与检查；未发现密钥。
- 干净环境：`2ea1a03` worktree 中 `npm ci` 425 包 28s → build 2.52s → `studio:ci-render` 14/14。
- 三支 MP4：product 1920×1080/450f、technical 1080×1920/900f、brand 1920×1080/300f，H.264/AAC，`decode.ok=true`；重跑后 SHA-256 与 `provenance.json` 完全一致（byte-identical）。

### 3.2 已实现但未验证 / 仅有部分证据（PARTIAL）

| 项 | 缺口 |
|---|---|
| 旧版迁移 | 引擎 `compileSpec` 迁移 0.1/0.2；但 `openProject` 返回的 spec 仍是 0.2，Studio 保存也保留 0.2，没有“打开即升级到 0.3” |
| 全浏览器 | Chromium/Edge/Firefox/headless WebKit 有检查；**Safari 真机 / iOS 触控与音频 BLOCKED**，未用 headless WebKit 冒充 |
| 技术片构图修复 | 大形状不再压字（字标 f190 后出现）成立；但 f150 字幕盒压到 `#1 PATH` 卡上边缘，f150/f190 的 `#2 KEYS` 被 1.9× 近景裁掉 |
| `#1 GROUP` 与组带 | f620/f860 抽样看已分离；但 `review.json` 自己的 `noAccidentalCrop` 又说 f860 组带穿过卡片，文字自相矛盾，缺少数值包围盒证据 |
| 产品字幕/键盘 | 字幕不再压键盘；但键盘左列/左侧圆角在 f280–f430 被裁，HID 面板在 f360/f430 压住 Device A 左缘与 `#3` 排名 |
| Stagger 能力 | 组子节点级已可用；应用前预览、跨组/任意多选、起始帧输入、逐节点自定义顺序 **未实现** |
| 曲线批量/spring | 既有实现有检查；本轮未重新审查“多选混合态 UI”和“spring 实时反馈”的交互完整性 |
| 预设参数表单 | 预设卡片参数固定，应用后才能改关键帧；应用前不可编辑 |
| 素材快照完整性 | capture 阶段内容寻址很强；但 `hasSnapshot` 复核只比对文件大小，不比 hash；同尺寸篡改可通过 |
| 缓存回收 | `gc` 返回 `overCapBytes` 但不驱逐被引用快照；长期任务可能无界增长 |
| 全量编辑矩阵 | 空白工程只覆盖 F1 子集；多选/分组/锁定/复制删除/图层顺序/音频/镜头/遮罩/描边/渐变/转场/spring 由既有 demo-project E2E 覆盖，未全部从空白工程重走 |

### 3.3 未实现 / 明确失败（FAIL / NOT IMPLEMENTED）

| 项 | 证据 |
|---|---|
| **持续跟踪 ≤2px@1080p** | 独立像素测量 f180/190/200 = 74.5/82.5/88.0px；内置 audit 报 0，因为 audit 与相机共用“未形变”包围盒 |
| 8px 负对照 | PASS：平移 +8px 后检测器报 8.0px（说明 2px 可分辨） |
| 渲染超时 watchdog | 只有手动 cancel/aborted；无自动超时/诊断 |
| 产品片 BLE / ESP32-C3 / 目标切换 | 规格只有 `ESP32`、`Wi-Fi`、A/B/C 一次选 B；无 BLE、无 C3、无 A→B 切换 |
| HTTPS 技术片 | 技术片是 “SIGNAL ROUTING” SVG Motion（logo-build/network/composite），没有 HTTPS/DNS/TCP/TLS/加密请求响应 |
| 品牌片新 Stagger 编排 | `final-video-spec.json` 中 stagger 轨 0；字母动画来自生成器，E2E 只是应用后撤销 |
| 连续正常速度观看 | **BLOCKED**：本环境无视频播放；只用 0.5s/1s 接触表 + 全分辨率关键帧 + 密集静帧，不能冒充完整播放 |
| Safari/iOS 真机 | BLOCKED（无设备） |
| 本机绝对路径清理 | FAIL：`docs/studio/browser-smoke-chromium.json` 含 `C:\Users\<user>\...`，多个 summary 含 `D:\Project\<repo>\...` |
| `studio:e2e` 命令可完成 | FAIL(命令层)：208 PASS 后进程 957s 不退出；第二次空闲运行 >13min 仍不退出；`editing` 单独 129 PASS |

---

## 4. 本轮实际执行的测试（同一棵树）

| 套件 | 结果 | 状态 | 日志 |
|---|---|---|---|
| `npx vitest run` | 36 files / **284 tests** | PASS | `qa/logs/unit.log` |
| `npx tsc --noEmit` | exit 0 | PASS | `qa/logs/tsc.log` |
| `npm run lint` | exit 0 | PASS | `qa/logs/lint.log` |
| `npm run format:check` | exit 0（306 tracked text files） | PASS | `qa/logs/format.log` |
| `npm run studio:svg-e2e` | **80** checks | PASS | `qa/logs/svg-e2e.log` |
| `npm run studio:svg-feature` | **40** checks | PASS | `qa/logs/svg-feature.log` |
| `npm run studio:e2e` | 208 checks 打印 PASS，随后进程不退出；`editing` 未启动 | **PARTIAL** | `qa/logs/studio-e2e-hung.log` |
| `npx tsx studio/e2e/editing.e2e.ts` | **129** checks | PASS | `qa/logs/editing-alone.log` |
| `npm run studio:acceptance` | **76** checks | PASS | `qa/logs/acceptance.log` |
| `npm run studio:release` | **30** checks | PASS | `qa/logs/release.log` |
| `npm run studio:ci-render` | **14** checks | PASS | `qa/logs/ci-render.log` |
| `npm run studio:scroll-action` | **8** checks | PASS | `qa/logs/scroll-action.log` |
| `npm run studio:perf` | **12** checks（27.0fps） | PASS | `qa/logs/perf.log` |
| `npm run studio:svg-perf` | **10** checks（26.2fps） | PASS | `qa/logs/svg-perf.log` |
| `npm run studio:motion:product` | **60** checks；MP4 哈希不变 | PASS | `qa/logs/motion-product.log` |
| `npm run studio:motion:technical` | **59** checks；MP4 哈希不变 | PASS | `qa/logs/motion-technical.log` |
| `npm run studio:motion:brand` | **58** checks；MP4 哈希不变 | PASS | `qa/logs/motion-brand.log` |
| `scripts/svg-pixel-reference.ts` | 9 用例 + 插值帧 | PASS | `qa/logs/svg-reference.log` |
| `npm run studio:memory` | heap +2.19MB / chrome 峰值 359.14MB | PASS | `qa/logs/memory.log` |
| `studio/e2e/qaBlank.e2e.ts` | **25** checks；30f MP4 | PASS | `qa/logs/blank-project.log` |
| 干净 worktree `npm ci` + build + ci-render | 425 包 / 28s；14/14 | PASS | `qa/clean-env/`、`qa/clean-install-cirender.json` |

> 说明：`studio:e2e` 的 208 项检查本身是真实通过的；失败的是“命令能在合理时间内退出/继续”。这不是把检查判失败，而是把可用的回归门禁判 PARTIAL。

### 4.1 远端 CI（精确 commit）

`gh run view 51739095521`：4 个 job 全绿（check 20、check 24、studio-smoke、studio-render），包含 `npm ci`、typecheck、lint、format、284 单测、validate、design lint、build、smoke、ci-render、acceptance、svg-demos、svg-e2e、svg-perf。

**但远端 CI 不覆盖**：`studio:e2e` 208+129、`studio:release`、`studio:perf`、三支 Motion E2E、浏览器矩阵中的 Firefox/WebKit 全量。因此不能拿它当“全链路已验收”，只能当“核心 CI 绿”。

---

## 5. 独立代码与架构复查

### 5.1 数据源一致性

- Player、时间轴、Inspector、JSON、保存、queue、CLI 都走同一个 `compileSpec` + `VideoSpec`；保存后的 `final-video-spec.json` 就是 queue/CLI 渲染的同一份 spec，没有“导出另一份数据”。
- `studio:e2e` 的 Player 反序 seek、queue 两次 still 哈希、queue vs CLI 解码像素一致提供了同帧证据。
- `openProject` 的 spec 没有先 `migrateSpec`，旧版本会以 0.2 保存在 Studio 中；编译时间轴会迁移，但保存版本不升级（P2-4）。

### 5.2 历史缺陷修复核验

| 缺陷 | 结果 | 证据 |
|---|---|---|
| JSON 0.3 应用/撤销/保存重开/导出 | PASS | `studio:e2e` 208；`qa-blank` 25 |
| 素材不可变快照 + 重试 | PASS（capture 内容寻址；复核仅 size，PARTIAL） | `release` 30；`assetSnapshots.ts` |
| `visibility=false` | PASS | 单测 + 原生参照 |
| polyline 不闭合 | PASS | 原生参照 max 3 |
| group opacity 写到 `<g>` | PASS | 原生参照 mean 0.58 |
| trimOffset 平移可视窗口 | PASS | 原生参照 0.00 |
| mask / clipPath | PASS | 原生参照（mask 边缘 AA 1.5%） |
| 预检 ENOSPC/EACCES/非法 Chromium/启动失败 | PASS | 8 单测 |
| 渲染超时 | **NOT IMPLEMENTED** | 仅 cancel |

### 5.3 新发现（本轮最重要的两条）

#### P0-1：相机跟踪的包围盒只算“未形变几何”，audit 自证 0px

`src/svg/evaluate.ts` 的 `nodeLocalBounds(path)` 使用 `geometry.d`，`svgWorldRect` 与 `motion-audit` 都调用它；渲染器却用 `nodeMorphData()` 画 morph 后的路径。

- 技术片 `mark`：基础六边形中心 local (60,60)，morph 后盾形中心 (60,70)；icon `scaleX/scaleY` 在 f172–205 从 4 增到 4.8。
- 因此可见盾形中心比相机锚点低 `10 × scale × 1.9 = 76–91px`。
- 独立像素测量（最大亮连通域 bbox 中心 vs 画面中心）：

| 帧 | 内置 audit | 独立像素 dy | 结论 |
|---|---|---|---|
| f180 | 0.00px | **74.5px** | FAIL |
| f190 | 0.00px | **82.5px** | FAIL |
| f200 | 0.00px | **88.0px**（x 被进入的字标污染，纵向仍可靠） | FAIL |

- 8px 负对照：f180 整体右移 8px，检测器从 -0.5 → +7.5，读数 **8.0px**，证明 2px 阈值可分辨。
- 同一缺陷影响编辑器：`svgNodeBoxes` 对 morph/trim 节点使用基础几何，点击可见盾形下半部可能选不中；group 包围盒用 `basePose(child)`，忽略子节点 x/y/scale 轨道。这是 P1 的编辑命中问题，与 P0-1 同根。
- `motion-audit` 还只读取 `payload.targetId + payload.nodeId`：产品片的 4 步 `path[]` 相机被完全跳过（0 个被审计跟踪节点）；品牌片无 camera action（`review.json` 的 “camera follows at 1.06” 没有数据依据）。

证据：[`qa/anchor-independent.json`](./qa/anchor-independent.json)、`qa/anchor/frame-180/190/200.png`、`qa/anchor/frame-180-shift8.png`。

#### P1-1：MP4 色阶与 Player/spec 不一致

同一帧 MP4 vs spec PNG：

```
spec 背景 (7,18,22) → mp4 (2,15,19)
mean diff 9.8–10.3，86–91% 像素 >6，SSIM 0.9586–0.9824
ffprobe color_range=tv / bt709
```

`renderQueue.ts` 与 `scripts/render.ts` 的 `ffmpegOverride` 加了 `-color_range tv -colorspace bt709`，但没有把 full-range RGB 显式转到 limited YUV。结果三支成片都比 Player 暗 3–5 级。`review.json` 把这些 SSIM 当作“正常编码差异”，没有诊断；这属于交付画质问题，不是审美分。

### 5.4 资源释放、异步、路径与安全

- **P1-3**：`StudioServerHandle.close()` 只调用 `server.close()`，没有 `closeAllConnections()`/超时。`studio:e2e` 打印 208 PASS 后进程 957s 不退，第二次 >13min；端口已关闭但 `handle.close()` 的 Promise 一直 pending。修复：先 `closeAllConnections()`（或 grace 后强关）+ 超时，测试 harness 在打印 PASS 后 `process.exit(0)`。
- **P2-1**：快照 `hasSnapshot` 首次验证后只比 size，不比 hash，同尺寸篡改可通过。
- **P2-2**：`gc` 计算 `overCapBytes` 但不驱逐 referenced snapshot，磁盘可无界增长。
- **P2-3**：已提交的 `browser-smoke-chromium.json` / `studio30-summary.json` 含本机绝对路径。无密钥、无凭证。
- 安全路径：`resolveInside` 拒绝绝对路径、`..`、NUL、符号链接逃逸、非白名单前缀；SVG import 拒绝 script/style/foreignObject/iframe/animate/use/image/filter/href，DOCTYPE/ENTITY/CDATA；上传 20MB、JSON 4MB；API token + Origin；均 PASS。
- 异步/缓存：`ensureBundle` 失败会删除缓存 Promise；快照 copy 后重算 hash 能拒绝 copy 期间的素材竞态；这两点 PASS。`waveformCache` 无上限、缩略图无 GC/超时是 P3。
- 未实现入口：没有假进度；preflight 的 `BLOCKED/NEEDS_SETUP` 明确；HID 面板 `synthetic:true` 且标“演示界面”。没有发现静默失败冒充成功。

---

## 6. 从空白工程的实际生产流程

脚本：[`studio/e2e/qaBlank.e2e.ts`](../e2e/qaBlank.e2e.ts)（本轮新增审计 harness；真实 UI + 真实 server + 真实 queue）。产物：[`docs/studio/qa/`](./)。

实际步骤与检查（25/25 PASS）：

1. **新建**：UI “新建项目” → id `qa-blank-flow`，template `mechanism`，topic 自填；2 个场景、1080×1920。
2. **上传 SVG**：`complex-icon.svg` → 自动插入 native svg；9 个可编辑节点；`clipPath`、`url(#gradient)` 保留。
3. **选中组 + Stagger**：`e2eRoot`（8 子节点）→ 应用 opacity stagger → 8 条普通轨道、每个子节点起始帧不同；**一次 Ctrl+Z 全部移除**。
4. **关键帧 + 曲线**：`e2eDot` x 关键帧 → Curve lane 把 x2 改为 0.22，JSON 持久化。
5. **预设 + 撤销**：`e2eDot` 应用 overshoot → 2 条可编辑 scaleX/scaleY 轨道、3 个关键帧带 bezier；一次 Ctrl+Z 全部移除。
6. **文本**：`e2eText` 改为 `QA BLANK VECTOR`，写入 `geometry.text`。
7. **保存/重载/重开**：保存 → reload → 从项目卡重开；关键帧、curve、文本全部保留。
8. **真实导出**：queue 渲染 30 帧 1080×1920 H.264，ffprobe 校验 codec/尺寸/帧数；`blank-clip.mp4` 归档。
9. 全程 0 page error。

**未从空白工程重走**：多选/分组/锁定/复制删除/图层顺序/音频/镜头/遮罩/描边/渐变/转场/spring。这些在 `editing` 129 与 `svg-e2e` 80 中有真实 UI 检查，但属于 demo-project 路径，所以矩阵记为 PARTIAL。

---

## 7. Motion Design 专项复查

### 7.1 观看条件（必须先声明）

**完整正常速度观看：BLOCKED。** 本环境没有视频播放器，无法以 30fps 连续观看。实际使用：

- 0.5s（技术）/1s（产品）/0.5s（品牌）接触表；
- 全分辨率关键帧（`keyframe-*.png`、`review-frames/*-spec.png`）；
- 交付 MP4 的逐帧解码 + 独立像素跟踪；
- 0.5s 密集帧检查遮挡。

因此下面的审美评分是“静帧 + 时间码证据”的**暂定分**，不能冒充完整播放评审；技术要求与题材要求不受此限制。

### 7.2 独立评分（目标 ≥8）

| 片 | 构图 | 统一性 | 叙事 | 节奏 | 运动 | 结论 |
|---|---|---|---|---|---|---|
| 产品 15s | **6** | 9 | **5** | **7** | **7** | 4 项未达 8 |
| 技术 30s | 8 | 8 | **4** | **7** | **4** | 3 项未达 8 |
| 品牌 10s | 8 | 9 | **6** | **6** | 8 | 2 项未达 8 |

现有 `review.json` 的自评是 8/9/9/8/8、9/8/9/8/8、9/9/8/9/8。我没有修改它；下面的差异是独立判断。

#### 产品片

- **构图 6**：f280（9.33s）键盘左列 Q 与左圆角在画外；f360/f430（12–14.33s）HID 面板压住 Device A 左缘与 `#3` 排名；上半画面大量空区，主体集中在下半与右侧。字幕带本身已不再压键盘。
- **统一性 9**：同一 clean-dark 表面、琥珀强调、ESP32/Wi-Fi 同一卡框、A/B/C 同一节点卡。
- **叙事 5（对 brief）**：只有 keyboard → ESP32(HID) → Wi-Fi → 选 B → B 已接收；**没有 BLE、没有 ESP32-C3、没有 A→B 切换**。若只看交付的故事，约 7；对 brief 是 5。
- **节奏 7**：78/78/80/84 步；9–14s 基本是同一 tableau 加状态文字；结尾 54 帧保持。
- **运动 7**：信号点 f96 早于 Wi-Fi 卡完成 reveal（f104–128，自评已承认）；相机 max pan 11.1px/frame@1920（独立 `camera-metrics`）。
- **改进时间段**：f280 重排键盘留出左安全区；f360–430 把 HID 面板移到 A 卡上方或缩窄，保证 A 的 `#3` 可见；补 BLE/C3/切换。

#### 技术片

- **构图 8**：f190/f420/f620/f860 竖屏重心稳定，字标在形变后出现；扣分：f150 字幕盒压 `#1 PATH` 上边缘，f150/f190 `#2 KEYS` 被 1.9× 近景裁掉。
- **统一性 8**：三场同一 palette/卡框/描边；network 场信息密度更高。
- **叙事 4（对 brief）**：不是 HTTPS 片；没有 DNS→TCP→TLS→加密请求/响应。片内 “SIGNAL ROUTING” 自身讲得清楚（约 8），但对 brief 是 4。0–4s 是 logo draw，违反 0–2s 先给结果/矛盾的规则。
- **节奏 7**：300/300/326；20–28s composite 基本保持；4s logo build 偏慢。
- **运动 4**：f180/190/200 的可见主体偏离相机锚点 **74.5/82.5/88.0px**，不是 0；内置 audit 的 0px 是自证。释放段峰值 2.3%/帧、从 0 速度起步，这一点可接受；场景边界 0 跳变。
- **改进时间段**：f150–200 重排 group 卡与字幕；f0–120 换 hook；整片换 HTTPS 题材；修包围盒后重测 ≤2px。

#### 品牌片

- **构图 8**：左 mark/右 wordmark 平衡；f240 字幕盒与 VECTOR 卡下圆角接触约 2px。
- **统一性 9**：mint/amber、halo、卡框一致。
- **叙事 6**：draw → morph → letters → tagline；VECTOR/MOTION 只是标签，10s 内没有演示；只有 f220 一条字幕，且重复 wordmark。
- **节奏 6**：0–4s 一个慢 morph，信息增量低；5–7s 字母；7–10s 保持。
- **运动 8**：morph 平滑；字母视觉上是 6 帧步进，但**不是 Studio Stagger**；`final-video-spec.json` 中 stagger 轨为 0；也没有 camera action（自评 “camera follows at 1.06” 无依据）。
- **改进时间段**：0–4s 增加一次有意义的状态变化；用 Studio Stagger 重新编排并保存；f220 字幕改写为不重复品牌名的信息。

### 7.3 三处指定构图复核

| 项 | 结果 |
|---|---|
| 技术片 f110–180 大形状压字 | 大形状不再压字（字标 f190 后出现）；但 f150 字幕/`#1 PATH` 接触，`#2 KEYS` 被近景裁掉 → **PARTIAL** |
| `#1 GROUP` 与组带接触 | f620/f860 抽样已分离；但 `review.json` 的 `noAccidentalCrop` 说 f860 仍穿过，证据矛盾，缺数值 → **PARTIAL** |
| 产品字幕与键盘圆角 | 字幕不再接触键盘；但键盘左列被裁、HID 面板压 A 卡 → **PARTIAL** |

---

## 8. 三支成片的产物核验

| 片 | 规格 | 帧 | 音频 | 解码 | SHA-256 vs provenance |
|---|---|---|---|---|---|
| product | 1920×1080 @30 | 450 | AAC 48kHz | `decode.ok=true` | 一致（重跑后 byte-identical） |
| technical | 1080×1920 @30 | 900 | AAC 48kHz | `decode.ok=true` | 一致 |
| brand | 1920×1080 @30 | 300 | AAC 48kHz | `decode.ok=true` | 一致 |

- 重跑三支 Motion E2E 后，三个 MP4 的 SHA-256 与 `provenance.json` **完全相同**，这是强可复现证据。
- `provenance.json` 固定代码 commit `39ab769`（films 生成时的树），`dirty=false`；`2ea1a03` 只是随后补的 provenance 文档提交。
- Player/queue/CLI：Player 反序 seek 同帧、queue 两次 still 哈希相同、queue vs CLI 解码像素相同；但 **Player/spec 与最终 MP4 存在 P1-1 的色阶差**，不属于“编码噪声”。

---

## 9. 性能与内存（本轮实测）

| 项 | 值 |
|---|---|
| 60s/129 元素打开 | 576ms |
| 时间轴缩放 | 550ms |
| 12 元素多选 | 449ms |
| 多元素拖动 | 308ms |
| 保存 | 4ms |
| 播放 | 27.0fps（3s 前进 89 帧） |
| 101 节点/300 轨道/801 关键帧打开 | 945ms |
| 最差 seek | 24ms（3/24/10/19/9/18） |
| 播放 | 26.2fps |
| 加关键帧 | 251ms |
| 保存 | 91ms |
| 30 次编辑/撤销/重开 | heap 9.52→11.72MB（+2.19）；chrome 峰值 359.14MB；server RSS 237.5→160.4MB |

没有用降对象/降分辨率掩盖；阈值沿用既有（heap 16MB、chrome 512MB）。局限：chrome 为进程工作集之和，非 PSS；内存编辑只覆盖“删除 camera clip + Undo”。

---

## 10. P0/P1/P2 缺陷表（完整 12 项见 matrix）

| ID | 级别 | 问题 | 预期 / 实际 | 根因 | 建议 |
|---|---|---|---|---|---|
| P0-1 | P0 | 相机/跟踪包围盒忽略 morph/trim；audit 自证 0px | 2px / 74.5–88px | `nodeLocalBounds` 用 `geometry.d` | 用求值后的可视包围盒（morph/trim/子节点 pose）做相机、hit-test、audit |
| P0-2 | P0 | 三支题材未交付 | brief / 实际题材 | 范围未执行 | 重做 HTTPS、BLE/C3/切换、品牌 Stagger |
| P1-1 | P1 | MP4 色阶暗 3–5 级 | 与 Player 一致 / SSIM 0.96 | `-color_range tv` 未转换 | 显式 full→limited 或去掉 tag；加解码电平断言 |
| P1-2 | P1 | 无渲染超时 | 自动超时+诊断 / 只能 cancel | 未实现 | 加 timeout+abort+重试 |
| P1-3 | P1 | server close 可永久挂起 | 正常退出 / 957s+ | `server.close()` 无 closeAllConnections | 强制关连接 + 超时 + harness exit |
| P1-4 | P1 | review 过度宣称、无 audit 归档 | 可复现证据 / 0px、brand camera、矛盾文本 | 手写 review 未跑 audit | 归档 motion-audit，分数与证据绑定 |
| P1-5 | P1 | 产品/技术构图裁切与遮挡 | 无意外裁切 / 键盘左列、A 卡、#2 KEYS、字幕压卡 | 取景与 HUD 未重排 | 重排或显式标记有意叠层 |
| P2-1 | P2 | 快照复核只比 size | hash 不符即拒绝 / 同尺寸可过 | `hasSnapshot` 用 size | 比 hash |
| P2-2 | P2 | GC 上限只报告 | 有界 / 不驱逐 | referenced 永不删 | 保留上限或阻塞告警 |
| P2-3 | P2 | docs 泄漏本机绝对路径 | 相对路径 / C:\Users、D:\Project | 原样写诊断 | 写入时脱敏 |
| P2-4 | P2 | 旧项目不在 Studio 升级 | 打开即 0.3 / 停留 0.2 | openProject 未 migrate | 解析前 migrate |
| P2-5 | P2 | 小性能/资源项 | 单次 compile、 bounded cache / 双 compile、无界 waveform、缩略图无 GC | 代码细节 | 复用结果、限缓存 |

---

## 11. 测试真实性

| 类型 | 内容 |
|---|---|
| **真实端到端（真实 UI + server + queue + ffprobe/解码）** | `studio:e2e` 208（检查层面）、`editing` 129、`studio30` 76、`svg-e2e` 80、`svg-feature` 40、`release` 30、`ci-render` 14、`scroll` 8、`perf` 12、`svg-perf` 10、三支 Motion 60/59/58、`qa-blank` 25 |
| **单元/集成（无浏览器或只测模块）** | 284 vitest：schema/migration、SVG 语义、预检故障注入、素材快照、版本、音频等 |
| **真实 Chromium 但合成图形** | `svg-pixel-reference` 9+1：验证求值器 vs 原生 SVG，不是成片 |
| **模拟/采样** | 内存探针（真实 CDP + 合成 60s 工程）、design lint、抽帧 + SSIM |
| **无法验证** | 正常速度连续观看；Safari/iOS 真机；远端 CI 的 motion/release/perf 覆盖；chrome PSS；显示器色彩管理 |

`review.json` 的分数由人工填写，E2E 只校验“分数 ≥8、帧号一致、理由 ≥40 字”，不能证明评审者真的连续看过；因此本轮没有把它当作观看证据。

---

## 12. 对上轮结论的修正

| 上轮说法 | 本轮修正 |
|---|---|
| 技术片稳定跟踪段 **0px 锚点误差**、≤2px 目标达成 | **不成立**。可见主体在 f180/190/200 偏离 74.5/82.5/88.0px；0px 来自与相机共用的未形变包围盒。8px 负对照本身 PASS（8.0px）。 |
| 品牌片 “camera follows the mark at 1.06，无 audit flags” | 品牌 spec 无任何 camera action；也没有归档的 audit 输出。 |
| 品牌片 “nine-letter stagger 150–206” 使用了新 Stagger | 视觉上有 6 帧步进，但来自生成器；最终 spec 的 stagger 轨为 0；新 Stagger 只被应用后撤销。 |
| 三支作品已按修正规格重渲染 | 画质/确定性为真（哈希 byte-identical）；但**题材规格**仍不是本轮要求：无 HTTPS、无 BLE/C3/切换、品牌非 Stagger 编排。 |
| 产品片 “no broadcast implication / no text is cut” | 单目标语义成立；但键盘左列被裁、HID 面板压 A 卡 `#3`，属于未记录的裁切/叠层。 |
| `#1 GROUP` 已离开组带 | f620/f860 抽样看已分离；但 review 文本自相矛盾，不能作为“已数值验证”的证据。 |
| 远端 CI BLOCKED / 无证据 | 现在有精确 commit 的绿色 run `51739095521`；但覆盖不全（无 studio:e2e/release/perf/motion），不能当全链路 CI。 |
| 全量回归全绿 | 所有**单项检查**通过；但 `studio:e2e` 命令在 208 PASS 后不退出，第二次空闲运行 >13min。全量门禁判 PARTIAL。 |
| MP4 与 spec 的 SSIM 0.96–0.98 只是编码差异 | 实际是系统性色阶偏移（背景 7,18,22 → 2,15,19；86–91% 像素 >6）。 |

---

## 13. 还差什么（按优先级）

1. **重做技术片**：30s/1080×1920，HTTPS 冷连接 → DNS → TCP → TLS → 加密请求/响应；0–2s 给结果/矛盾，不要 logo 开场；以真实 9:16 重排。
2. **产品片补 BLE / ESP32-C3 / 目标切换**：键盘 → BLE → C3 → Wi-Fi → 选中 → A→B 切换 → 只向活动目标发 HID；同时修键盘裁切与 HID/A 遮挡。
3. **品牌片用 Studio Stagger 实际编排并保存**：不只要 E2E 应用/撤销；最终 `final-video-spec.json` 必须含可编辑 stagger 轨，最好再导出一次。
4. **修可视包围盒**：morph/trim/子节点 pose 进入相机、hit-test、audit；用独立像素/负对照复测 ≤2px；归档 `motion-audit.json`。
5. **修色阶**：full→limited 显式转换或去掉 `-color_range tv`；ci-render 加“MP4 解码背景电平 vs spec”断言；不再用 SSIM 掩盖。
6. **超时与关服务**：job timeout + abort + 诊断；`server.closeAllConnections()`/超时；E2E 打印 PASS 后强制退出。
7. **Stagger 完整化**：预览、跨组/任意多选、起始帧输入、逐节点自定义顺序；预设参数应用前可编辑。
8. **证据与发布**：脱敏本机绝对路径；把 `studio:e2e`、release、perf、三支 Motion E2E 加进远端 CI；重新生成 provenance（如代码变更）。
9. **真机与观看**：Safari/iOS 真机；用可播放环境做一次正常速度整片评审，再更新五项分数。
10. **验收口径**：把“题材是否匹配 brief”做成可机器检查的 stage/node/caption 断言，避免再出现“测试全绿但题材不对”。

---

## 14. 归档与复现

| 产物 | 路径 |
|---|---|
| 本报告 / 机器矩阵 | `FINAL_ACCEPTANCE.md` / `docs/studio/qa/acceptance-matrix.json` |
| 原始测试日志 | `docs/studio/qa/logs/*.txt`（含两组 `studio-e2e` 不退出日志） |
| 空白工程 | `docs/studio/qa/blank-project-spec.json`、`blank-workspace.png`、`blank-clip.mp4`、`blank-flow.json` |
| 独立跟踪 | `docs/studio/qa/anchor-independent.json`、`docs/studio/qa/anchor/` |
| 相机指标 | `docs/studio/qa/camera-metrics.json` |
| 干净安装 | `docs/studio/qa/clean-env/`、`clean-install-cirender.json` |
| 原生 SVG 参考 | `docs/studio/svg-reference/` |
| 内存 | `docs/studio/memory/memory-report.json` |
| 三支成片 | `docs/studio/motion-design/{product,technical,brand}/` |

复现关键命令：

```bash
npm ci
npx tsc --noEmit && npm run lint && npm run format:check && npx vitest run
npm run studio:svg-e2e && npm run studio:svg-feature
npm run studio:e2e            # 注意：本机在 208 后不退出；分开跑 editing
npx tsx studio/e2e/editing.e2e.ts
npm run studio:acceptance && npm run studio:release && npm run studio:ci-render
npm run studio:scroll-action && npm run studio:perf && npm run studio:svg-perf
npm run studio:motion:product && npm run studio:motion:technical && npm run studio:motion:brand
npx tsx scripts/svg-pixel-reference.ts
npm run studio:memory
npx tsx studio/e2e/qaBlank.e2e.ts
npx tsx scripts/qa-motion-metrics.ts
```

> 本报告未推送、未合并、未打 tag、未发布。工作区仅新增/刷新审计产物；代码基线与远端仍是 `2ea1a03`。
