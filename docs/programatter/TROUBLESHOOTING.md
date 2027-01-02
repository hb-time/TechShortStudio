# Troubleshooting

| 错误码 | 原因 | 处理 |
|---|---|---|
| `web_bridge_unavailable` / `app_action_not_registered` | Studio UI 未打开/未连接 Web Bridge，或页面未加载新构建 | 运行 `npm run studio:build`，用 `pmNode/pmToken` query 或 `PM_NODE_BRIDGE_*` env 启动；查看 TopBar PM badge |
| `STUDIO_NOT_CONNECTED` | 当前无 Studio 会话 | 启动 Studio 并连接；只读 shell Matter 可用 |
| `RESOURCE_INVALID` / `RESOURCE_PATH_FORBIDDEN` | URI 非法、越界、examples 覆盖 | 使用 `studio.listResources`/`describeResource` 返回的 canonical URI |
| `RESOURCE_ALIAS_UNRESOLVED` | Shell 使用 `@current` 或 UI 未选择对象 | 传入具体 project/资源 URI；先在 Studio 打开/选择 |
| `RESOURCE_PROJECT_MISMATCH` | 命令引用其他工程资源 | 打开目标工程；每个事务只操作当前工程 |
| `RESOURCE_STALE` | 关键帧移动/删除后旧帧 URI 失效 | 重新 describe 获取新帧 URI |
| `REVISION_CONFLICT` | expectedRevision/plan baseRevision 过期 | `studio.state`/`studio.diff` 后重新 `planCommands` |
| `DISK_VERSION_CONFLICT` | 文件被外部修改 | 重新打开工程或另存为新路径 |
| `PLAN_EXPIRED` | plan TTL 10 分钟过期/已清理 | 重新 `studio.planCommands` |
| `APPROVAL_REQUIRED` | L2 命令提交到 `studio.applyCommands` | 使用 `studio.applyHighRiskCommands` |
| `APPROVAL_DENIED` / `timeout` | 用户拒绝或审批超时 | 重新发起并让用户在 Studio 弹窗允许 |
| `IDEMPOTENCY_CONFLICT` | 同 key 不同参数或请求进行中 | 换新 key 或等待；不要复用不同参数 |
| `TRANSACTION_FAILED` | EditorCommand 语义失败 | 看 `details.commandIndex/commandType/diagnostics`，用 `listCommands` 修正 |
| `PLAN_EXPIRED` / `RESOURCE_PROJECT_MISMATCH` 在审批后 | 审批期间切换工程/修改 | 重新读取 state/plan |
| `JOB_TIMEOUT` | 等待渲染超时 | 用 `studio.jobStatus` 继续观察，或重试/取消 |
| `CAPABILITY_UNAVAILABLE` | 调用了未实现能力（如 captureFrame player DOM 或用户关闭 AI 跟随） | 使用 `captureFrame mode=render`；让用户在 TopBar 恢复 AI 跟随 |
| `VALIDATION_FAILED` / `COMMAND_NOT_SUPPORTED` | schema/编译/命令等级不匹配 | 查看诊断；使用 `studio.listCommands` schema |
| `verification` 失败 | 帧数/时长/音频/响度/同步不达标 | 看 `studio.verifyJob` checks；对局部剪辑确认 request from/to 已纳入期望 |
| Shell Matter 返回 `matter_failed` | PM Node shell adapter 以非零退出；真实错误码在 `error.details.stdout` 的 JSON 里（如 `RESOURCE_ALIAS_UNRESOLVED`/`VALIDATION_FAILED`/`RESOURCE_PATH_FORBIDDEN`） | 解析 `error.details.stdout` 的 error.code；shell 不支持 `@current` 别名，传入具体 project URI |
| 审批弹窗打开时 PM Node 被杀/断开 | 健康探测将待审批取消并返回失败，不产生写入；重启 PM Node 后 Studio 自动重连（TopBar 状态与 `studio.connected` 事件） | 重启 `pm-node serve` 后重新发起 / 用幂等键重试 |
| 会话记忆的 L1 再次弹窗 | Session grant 绑定 project UID + 规范化参数，换项目/换参数/刷新页面都会重新审批 | 确认参数一致；L2 永远逐次审批 |

## 调试

```bash
# PM Node 请求日志（stderr）
PM_NODE_BIN=tools/pm-node/pm-node-linux-x64.bin ...
# Studio 页面控制台有 [pm] 桥接/审批错误；TopBar badge title 显示最后错误
# 查看持久化记录（运行时，不提交）
cat studio/programatter/state.json
```
