# Programatter Acceptance

状态说明：自动化证据与人工证据分开记录；机器 PASS 不代表人工 1× 视听/真机验收完成。

## 自动化验收矩阵

| 项 | 命令/证据 | 状态 |
|---|---|---|
| Pack strict 校验 | `npm run pm:check` → `pm-pack/pack.yaml` 41 matters (36 app / 5 shell) | PASS |
| PM Node 真实发现 + MCP | `npm run pm:contract` → 18 checks（validate/list/describe/listCommands/video.validate/video.preflight/video.designLint + 真实 MCP initialize/tools/list/tools/call） | PASS |
| Registry/资源/权限/事务单测 | `npm run pm:test` → 12 tests（含 40 命令示例逐一在真实 fixture 执行、分页/别名/权限/审批绑定/batch 回滚） | PASS |
| 核心性能基线 | `npm run pm:perf` → `docs/programatter/perf.json`（60s / 129 element 工程；4 项预算通过） | PASS |
| 真实 PM Node + Studio 闭环 | `npm run pm:e2e` → **242 checks**，含发现/资源分页与别名/错误码、L1/L2 审批与拒绝、会话记忆、真实用户键盘编辑与 stale plan、审批期间用户编辑导致 binding_changed、多命令原子回滚、保存/另存/重开/稳定 UID、快照/替换/恢复、captureFrame、events、10 命令批处理、Flow A REST、Flow B Trammel、Flow C Product/Technical/Brand、Flow D 协作、Flow E 断线重连/磁盘冲突/全 Matter 覆盖 | PASS |
| 真实渲染成片验证 | Flow A `studio.render` → `waitForJob` → `studio.verifyJob` 对 90f 1080×1920 H.264+AAC MP4 生成 report（A/V sync 通过）；Flow B `studio.preview` 90f 360×640 由真实 shell `video.avReport` 验证；Flow C 三支 Motion 真实 RenderQueue still | PASS |
| 真实渲染证据 | `docs/programatter/render-evidence.json`、`docs/programatter/evidence-rest-90f.mp4`（149 KB, SHA-256 `2caa8f31…e29c0`）、`e2e-05-render-verified.png` | PASS |
| 远端 CI Programatter job | `.github/workflows/ci.yml` → `programatter-contract` / `programatter-e2e`（artifact 供 release/nightly 复用） | PASS — run `53243498410` 14/14 jobs success（head `eb31495`） |
| 干净 checkout | `npm ci` + `pm:acceptance`（冷缓存 242 E2E）+ `npm test` 359 + validate 18 + strict lint 9 | PASS — 见 FINAL_ACCEPTANCE.md §0.6 |

## 证据文件

- `docs/programatter/contract.json`（真实 PM Node 18 checks）
- `docs/programatter/perf.json`（性能基线）
- `docs/programatter/e2e-summary.json`（242 check 名称 + render/preview/motion 证据摘要）
- `docs/programatter/render-evidence.json`（90f 成片 probe/loudness/A-V sync/SHA-256）
- `docs/programatter/evidence-rest-90f.mp4`（真实 PM Node → Studio → RenderQueue 渲染的 3.0s 样本，供人工播放）
- `docs/programatter/e2e-01-connected.png` ~ `e2e-05-render-verified.png`
- `studio/e2e/pmNodePack.e2e.ts`（可复现测试脚本）
- `tools/pm-node/pm-node-linux-x64.bin` + upstream commit `1da1eee` (MIT)

## 生产流程 A–E（全部真实链路）

| Flow | 场景 | 关键结果 |
|---|---|---|
| A | REST API 工程 | L1 审批打开、资源描述、plan/diff、原子写、Undo/Redo、真实 90f MP4、verifyJob 报告 |
| B | Trammel SVG 工程 | SVG node/track/revision-scoped keyframe 资源、moveSvgKeyframes 导致旧 URI `RESOURCE_STALE`、keyframe+caption 原子 batch、单次 Undo、preview 90f + shell `video.avReport`、真实 cancelJob 清理半成品 |
| C | Product / Technical / Brand | 逐一打开三支 Motion 工程，plan/apply `applyStagger`/`applyMotionPreset` 生成普通 SvgTrack、真实 captureFrame still（480×270 / 270×480 / 480×270）、Undo 移除轨道 |
| D | AI/用户协作 | Session remember（L1 相同工程+参数复用；换路径重新审批；L2 不可记忆）、真实键盘 ArrowRight 用户编辑、用户编辑后旧 plan 返回 `REVISION_CONFLICT`、审批弹窗期间用户 Ctrl+Z 引发 `binding_changed` 且不产生 AI 提交或 session grant |
| E | 审批失败/重连 | 待审批动作遇 PM Node 断开自动取消（health watch fail-closed，无孤儿写入）、PM Node 重启后 Web Bridge 自动重连、身份/快照/事务记录持久化、事件 sinceSeq 续接、页面刷新清空内存 session grant、外部磁盘修改返回 `DISK_VERSION_CONFLICT`、`reclaimCache` L2 逐次审批 |

## 已知限制 / 未自动验收事项

- **BLOCKED**：人工正常速度 1× 连续视听评审/听审（无头环境不能替代真人）；已提供 `docs/programatter/evidence-rest-90f.mp4` 与既有可播放成片/清单，仍需人工按 `docs/studio/MANUAL_REVIEW_CHECKLIST.md` 复核。
- **BLOCKED**：Safari/iOS 真机触控/输入法/音频（无设备；headless WebKit 不等同真机）。
- `captureFrame` 仅提供真实 RenderQueue 静帧（`mode=render`）；Player DOM 截图模式未实现，调用 `mode=player` 返回 `CAPABILITY_UNAVAILABLE`，未伪造证据。
- 事件历史仅保存在当前页面内存（TTL 15min），页面刷新后重置；工程 identity/plan/transaction/report/idempotency 持久化在 `studio/programatter/state.json`。
- PM Node Web Bridge 顺序处理 app job：审批弹窗打开时其他 app Matter 会等待，直到用户处理或断线 health watch 取消；shell 只读 Matter 不经过浏览器仍可用。
- `tools/pm-node` 二进制为 Linux x64 glibc 2.39+；其他平台需 `PM_NODE_BIN` 指向本地构建的官方 `pm-node`。
- 多标签页/多实例同时编辑未实现统一 Store 同步；通过 revision/disk hash 冲突拒绝覆盖。
