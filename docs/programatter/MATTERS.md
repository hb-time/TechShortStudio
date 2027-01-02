# Matters（41）

## L0 Shell（无副作用，可脱离 Studio）

| Matter | 参数 | 输出摘要 |
|---|---|---|
| `video.preflight` | `resource?` | preflight READY/NEEDS_SETUP/BLOCKED + checks |
| `video.validate` | `resource` | compile stats/diagnostics/missing assets |
| `video.designLint` | `resource`, `maxWarnings?` | lint diagnostics/contrast/errors/warnings |
| `video.avReport` | `videoResource`, `specResource` | probe/SHA256/loudness/sync/checks |
| `studio.listCommands` | filters + pagination | 40 commands, JSON schema, examples, tiers, pm:// resource links |

## L0 App（只读/观察/注意力，无审批）

`studio.capabilities`, `studio.state`, `studio.getDiagnostics`, `studio.inspectTimeline`, `studio.listTransactions`, `studio.listSnapshots`, `studio.diff`, `studio.listResources`, `studio.describeResource`, `studio.planCommands`, `studio.seek`, `studio.select`, `studio.captureFrame`, `studio.getEvents`, `studio.jobStatus`, `studio.waitForJob`, `studio.verifyJob`, `ai.focus`, `ai.annotate`, `ai.tracking`, `ai.trackingState`, `ai.clear`.

## L1 App（写入/渲染，UI 授权，可选 L1 会话记忆）

`studio.openProject`, `studio.createProject`, `studio.saveProject`, `studio.createSnapshot`, `studio.applyCommands`, `studio.undo`, `studio.redo`, `studio.render`, `studio.preview`, `studio.cancelJob`.

## L2 App（高风险，逐次审批、不可记入会话）

`studio.applyHighRiskCommands`, `studio.replaceSpec`, `studio.restoreSnapshot`, `studio.reclaimCache`.

> 最终权限由 Studio 端动态计算：Matter 声明 tier + 命令/字段/影响 Diff + 批量最大子风险；调用者不能自报豁免。
> `studio.applyCommands` 拒绝 L2 命令并提示申请 `studio.applyHighRiskCommands`；`batch` 继承最高子命令等级。
