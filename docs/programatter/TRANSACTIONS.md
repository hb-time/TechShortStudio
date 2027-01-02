# Revision / Plan / Transactions / Idempotency

## Revision

- `studio.state` 返回 `{ project, projectPath, revision, savedRevision, dirty, uiRevision }`。
- 内容变化（AI 事务、用户编辑、Undo/Redo、replaceSpec、restoreSnapshot）递增 revision；UI 选择/播放头/视图只递增 `uiRevision`。
- 所有写入 Matter 支持 `expectedRevision`；不匹配返回 `REVISION_CONFLICT`（retryable=true + suggestedActions）。
- 保存时服务端检查磁盘当前 hash 与打开/上次保存 hash；不一致返回 `DISK_VERSION_CONFLICT`，拒绝静默覆盖外部修改。
- 另存为创建新 project UID 并重置 savedRevision；覆盖原文件保持 UID。

## Plan / Diff

`studio.planCommands` 在临时 Draft 中执行全部命令（绝不修改正式工程/history/磁盘）：

- 冻结 project、资源别名与命令（`normalizedCommands`）
- 校验命令 schema、资源存在/归属、嵌套/批量上限（50 条、4 层）
- 支持 `$cmd[i].createdElementIds[j]` / `$cmd[i].createdActionIds[j]` 引用前序创建资源
- 生成 planId、planResource、baseRevision、affectedResources、riskTier、changes、deletedResources、durationChanges、warnings、diagnostics、validationPassed、expiresAt（10 分钟）
- 持久化到 server record `plan`；即使 Studio 重连/页面重载仍可读取（TTL）
- 过期/不存在返回 `PLAN_EXPIRED`；revision 变化返回 `REVISION_CONFLICT`

## Atomic apply

`studio.applyCommands` / `studio.applyHighRiskCommands`：

1. 校验 plan 或生成 plan（含审批冻结）
2. 重新校验 revision、project、resources、风险等级
3. 在 Draft 重放 normalizedCommands，确认与 plan 一致（防 TOCTOU）
4. 调用 `StudioStore.executeBatch` 一次事务提交（EditorCommand batch 在单一克隆 spec 上顺序执行，任何失败整批回滚）
5. 一次 Undo 记录、一次 revision 递增、一次 Store 状态发布
6. 记录 transaction resource（project/baseRevision/revision/commands/affectedResources/riskTier/changes）

未通过 planId 直接 applyCommands 时，审批 handler 会先预生成冻结计划并绑定到 job；handler 消费同一冻结结果。失败返回 `TRANSACTION_FAILED` + `commandIndex`/`commandType`/diagnostics。

## Undo / Redo

- 支持 `expectedRevision` 和可选 `transaction` URI。
- `undo(transaction=...)` 仅当该事务仍是最新 revision 时才允许；之后有用户/AI 编辑返回 `REVISION_CONFLICT`，不覆盖后来修改。
- Undo/Redo 产生新 revision 并记录新 transaction。

## 会话授权

`studio.state.sessionApprovals` 返回当前页面内存中的 L1 会话授权（action/matter/scope/createdAtMs）；授权仅在相同 project UID 与规范化 argsHash 下复用，L2 永不使用/创建会话授权，页面刷新即清空。

## 并发与顺序

PM Node Web Bridge 按顺序处理 app job：审批弹窗等待期间其他 app Matter 会排队；shell 只读 Matter 可直接执行。待审批期间若 PM Node 断开，健康探测会在约 0.4–1.2s 内自动取消审批并返回失败，重启后 Studio 自动重连。

## Idempotency

- 所有有副作用 Matter 支持 `requestId`/`idempotencyKey`（任一提供即启用）。
- key 作用域：`<matter>:<key>`；argsHash 绑定规范化参数（去掉 requestId/idempotencyKey/expectedRevision）与 project UID。
- 重复相同 key+参数返回原结果并附加 `idempotentReplay: true`，不再执行副作用。
- 相同 key+不同参数返回 `IDEMPOTENCY_CONFLICT`。
- 记录状态 `in_progress` / `completed`，持久化在 server state，TTL 24h；进行中重复请求返回可重试冲突；失败释放 key（可安全重试）；进程重启后已完成记录仍可重放，遗留 in_progress 记录按冲突/过期可人工清理（TTL）。
