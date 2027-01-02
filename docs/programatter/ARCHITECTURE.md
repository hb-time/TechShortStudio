# Architecture

```text
AI Agent / PM Core / MCP / HTTP
        │
        ▼
Real PM Node (`pm-node serve --pack pm-pack`)
  ├─ shell L0: video.preflight/validate/designLint/avReport + studio.listCommands
  └─ app L0/L1/L2 (36): routed to Studio browser via /v1/web/bridge/*
        │
        ▼
Studio UI (Chromium)
  ├─ ProgramatterService (`studio/src/pmNode/service.ts`)
  │    ├─ Resource resolver (pm://techshort/...)
  │    ├─ Policy / approval binding / idempotency / revision / plan-diff
  │    ├─ StudioStore adapter (EditorCommand transactions only)
  │    └─ Mixture of official PM Node Web Bridge + PmWebOverlay
  ├─ StudioStore / EditorCommand engine (`studio/src/commands.ts`)
  ├─ VideoSpec / Compiler / RenderQueue / avReport
  └─ React UI (Canvas/Timeline/Inspector/RenderCenter) + approval modal
        │
        ▼
Local Studio server (state, identity, plans, transactions, reports, idempotency,
                   project files, RenderQueue, FFmpeg/ffprobe)
```

## 唯一事实源

- `VideoSpec` 是工程内容唯一事实源；所有编辑进入 `EditorCommand` → `applyEditorCommand` → `StudioStore`。
- Programatter 不维护第二套工程/时间轴状态；`ProgramatterService` 只维护协议侧 session 状态（revision、plan、事务记录、审批绑定、事件）。
- AI 标注由 DOM 覆盖层（PM Node `PmWebOverlay`）绘制，不进入 VideoSpec、Undo/Redo、渲染队列或成片。
- 所有真实渲染进入现有 `RenderQueue`；任务绑定提交时 spec 快照、asset snapshot、request。
- 手工 CLI、Studio UI 与 Programatter 共用同一编译/渲染/验证实现。

## 组件职责

| 模块 | 位置 | 职责 |
|---|---|---|
| Pack | `pm-pack/pack.yaml` | Matter 声明、参数 schema、risk/requires_approval、shell 入口 |
| Shell adapter | `scripts/pm-node-adapter.ts` | 只读环境预检/校验/设计 lint/成片 report/listCommands |
| Core protocol | `src/programatter/*` | errors、resources、command registry、policy、diff、matters 元数据 |
| Browser service | `studio/src/pmNode/service.ts` | 真实 app action、revision、事务、plan、idempotency、events、render |
| Approval UI | `studio/src/pmNode/PmBridgeUi.tsx` | L1/L2 授权弹窗、Diff、Bridge 状态、AI 跟随开关/清除 |
| Persistent state | `studio/server/programatter.ts` + Studio API `/api/pg/*` | project uid/revision、记录持久化（TTL） |
| Vendor web client | `studio/src/pmNode/vendor/*` | 官方 PM Node Web Bridge/Overlay 协议兼容客户端（MIT upstream） |

## 限制与边界

- Browser Bridge 需要 Studio 页面已加载；Studio 未连接时 `studio.*`/`ai.*` app Matter 返回 `web_bridge_unavailable`/`app_action_not_registered`，只读 shell Matter 可用。
- `captureFrame` 当前只提供 `mode=render`（真实 RenderQueue 静帧）；浏览器 DOM 截图模式返回 `CAPABILITY_UNAVAILABLE`，不伪造 player 截图。
- 事件历史保存在当前页面服务内存（15 分钟 TTL，最多 1000 条）；页面刷新/服务重启后事件历史重置，任务/身份/事务/幂等/报告持久化在 `studio/programatter/state.json`。
- 未实现多标签页共享 Store 同步协议；不同标签页通过服务端文件/记录与 disk revision 检查防止静默覆盖。
