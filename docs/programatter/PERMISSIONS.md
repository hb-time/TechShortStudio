# Permissions & Trusted Approval

## 分级

- **L0**：只读发现/检查/状态/资源定位/AI 标注；无审批。UI 控制仍区分纯观察与界面定位，用户在 TopBar 暂停 AI 跟随后 `ai.focus/annotate` 返回 `CAPABILITY_UNAVAILABLE`，不会夺焦点。
- **L1**：普通编辑/打开/创建/保存/渲染/预览/快照/撤销重做/取消任务；`kind: app` risk=write + `requires_approval: true`。Studio 弹出蓝色写入/渲染授权弹窗；可选“本次会话记住该 L1 action”。会话授权保存在页面内存，绑定 **Studio session 页面 + matter/action + project UID + 规范化 argsHash**，只在相同工程、相同参数且同一页面会话内自动放行；不同参数/项目重新弹窗；刷新/关闭页面清除（状态可通过 `studio.state.sessionApprovals` 查看）。
- **L2**：删除元素/动作/关键帧、替换 SVG 源、删除绑定、retimeSegment、包含任一 L2 子命令的 batch、replaceSpec、restoreSnapshot、reclaimCache；`risk: high`，逐次审批，弹窗无会话记忆选项，拒绝返回 PM Node 原生 `approval_denied`。

## 可信执行

- 风险由 `ProgramatterService` 的 registry `riskEvaluator` + `policy` 在 Studio 端计算并强制执行；不信任调用者参数。
- 审批绑定：sessionId、matter、action、project UID、revision、resources、argsHash、planId、tier、expiresAt（5 分钟）。
- 审批弹窗展示：来源、Matter、目标资源、参数摘要、revision、工程、可撤销性、Diff 结构预览、风险说明。
- 审批期间若 revision/工程/参数/资源变化（包括真实用户键盘编辑/Undo），handleApproval 校验 `approvalStillValid` 后返回 false，事件记录 `approval.resolved { allowed:false, reason:"binding_changed" }`，旧审批失效且不会写入 session grant。
- 审批弹窗等待期间若 PM Node 健康探测失败（断开/重连），服务自动 cancel 待审批并 fail-closed，避免节点已失联时仍发生孤儿写入。
- 审批弹窗位于 PM Node overlay 之上（z-index 高于 AI 标注层），AI 标注无法遮挡/伪造审批 UI。
- 弹窗拒绝/超时由 PM Node 返回 `approval_denied` / `approval_timeout`；不产生项目或文件修改。

## 资源/会话安全

- Studio 本地服务仍绑定 127.0.0.1、校验 `x-techshort-studio` 头与 Origin。
- PM Node token 通过 `--token`/env；不写进 Pack。
- 不向 AI 返回凭据/环境变量；工程文本/字幕/文件名视为不可信数据，不参与权限决策。
