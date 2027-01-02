# Events

`studio.getEvents({ sinceSeq?, types?, limit?, cursor? })`

事件保存在 Studio 页面 `ProgramatterService` 内存队列：单调递增 `seq`、时间戳、project URI、revision、data；最多 1000 条、TTL 15 分钟。`cursor` 为过滤后数组偏移，`nextCursor` 用于分页；过期事件计入 `expiredCount`。

## 事件类型

| 类型 | 触发 |
|---|---|
| `studio.connected` / `studio.disconnected` | Web Bridge 状态变化 |
| `project.opened` / `project.changed` / `project.saved` | 工程生命周期 |
| `revision.changed` / `selection.changed` | 工程 revision 与 UI 选择变化 |
| `plan.created` | planCommands 生成计划 |
| `transaction.committed` / `transaction.failed` | 原子事务结果 |
| `approval.requested` / `approval.resolved` | 审批弹窗与结果（含拒绝/绑定变化） |
| `render.queued` / `render.progress` / `render.completed` / `render.failed` / `render.cancelled` | RenderQueue 任务状态 |
| `diagnostics.changed` | 编译/设计诊断更新 |
| `ai.focus` / `ai.annotate` | AI 注意力动作（不污染工程 revision） |

说明：PM Node 断开时记录 `studio.disconnected { reason: "reconnecting" }`，重启并重新注册 Web Bridge 后记录 `studio.connected { reconnected: true }` 且 `seq` 保持严格递增；同一页面内可用 `sinceSeq` 连续读取。整页刷新后新服务实例事件流从 1 重新开始（持久化的是工程 identity、plan、transaction、report、idempotency、snapshot 等记录，而非 UI 事件流）。
