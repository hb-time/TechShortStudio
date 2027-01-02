# pm:// Resource Model

## 命名空间

`pm://techshort/<collection>/<path...>`；canonical URI 由解析器统一生成。项目资源同时支持路径型与稳定 UID 型：

```text
pm://techshort/workspace
pm://techshort/projects/examples/rest-api.json
pm://techshort/projects/proj_ab12cd34ef56
pm://techshort/projects/proj_ab12cd34ef56/scenes/hook/actions/hook-click
pm://techshort/projects/proj_ab12cd34ef56/scenes/trammel/elements/trammel-stage/tracks/pen-x/keyframes/256
pm://techshort/assets/svg/demo-icon.svg
pm://techshort/jobs/job_1234abcd
pm://techshort/files/out/rest-api.mp4
pm://techshort/ui/canvas
pm://techshort/commands/updateAction
pm://techshort/plans/plan_xxx
pm://techshort/transactions/tx_xxx
pm://techshort/reports/rpt_xxx
pm://techshort/snapshots/<projectId>/<file>
pm://techshort/ui/<target>
```

## 资源类型

workspace, project, draft, scene, element, action, narration, music, binding, svg-node, svg-link, svg-track, svg-keyframe, project-asset, asset, job, file, ui, command, commands, snapshot, revision, transaction, plan, report, preview, session。

## 别名（事务开始/计划时冻结）

```text
pm://techshort/projects/@current
pm://techshort/projects/@current/scenes/@active
pm://techshort/projects/@current/scenes/@active/elements/@selected
pm://techshort/projects/@current/scenes/@active/actions/@selected
```

Shell adapter 无可视上下文，遇到 `@current` 返回 `RESOURCE_ALIAS_UNRESOLVED`；app 桥接在执行/审批冻结时解析成 canonical UID URI。

## 解析与安全

- 禁止 `..`、空段、反斜杠、控制字符、非法百分号编码、query/fragment；拒绝超过 4096 字符。
- 项目只允许 `examples/`、`studio/projects/`、`studio/exports/previews/`；examples 可读，保存默认禁止覆盖。
- 文件资源只允许 `out/`、`studio/exports/`；素材只允许 `assets/`。
- 项目路径用最长合法前缀匹配后解析子资源。
- 关键帧使用 `frame` 寻址（`revisionScoped: true`）；移动后旧帧 URI 返回 `RESOURCE_STALE`，返回新 URI 应从 describe/apply 结果获取。
- 项目 UID 持久化在 `studio/programatter/state.json`；重命名保持 UID，另存为创建新 UID。
- 资源 URI 不做授权；每个 Matter 仍执行 L0/L1/L2 与审批检查。

## 错误码

`RESOURCE_INVALID`, `RESOURCE_NOT_FOUND`, `RESOURCE_ALIAS_UNRESOLVED`, `RESOURCE_TYPE_MISMATCH`, `RESOURCE_PROJECT_MISMATCH`, `RESOURCE_PATH_FORBIDDEN`, `RESOURCE_STALE`, `RESOURCE_AMBIGUOUS`, `RESOURCE_PERMISSION_DENIED`。
