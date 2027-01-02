# EditorCommand Registry（40）

命令注册表位于 `src/programatter/commands.ts`，以 `Record<EditorCommand["type"], CommandDefinition>` 编译期约束完整性；实际类型来自 `studio/src/commands.ts` 的 `EditorCommand` 联合类型，不硬编码数量。

每个定义包含：`type/category/title/description/inputSchema/example/exampleProject/resourceFields/baseTier/riskEvaluator/mutates/undoable/supportedResources/preconditions/validation/effects/availability/version`。

## 分类

- **element (7)**: addElement, updateElement, moveElements, deleteElements, duplicateElements, alignElements, distributeElements
- **action (9)**: addAction, updateAction, moveAction, moveActions, scaleActions, trimAudioClip, splitCaption, deleteActions, duplicateActions
- **audio/narration (4)**: updateNarration, updateMusic
- **scene/timeline (3)**: updateScene, retimeSegment
- **svg (15)**: updateSvgNode, addSvgTrack, addSvgTracks, updateSvgTrack, addSvgKeyframe, updateSvgKeyframe, updateSvgKeyframes, setSvgLinkEnabled, deleteSvgKeyframes, moveSvgKeyframes, duplicateSvgKeyframes, groupSvgNodes, ungroupSvgNode, replaceSvgSource, rebakeFollowGuide, applyMotionPreset, applyStagger
- **binding (2)**: setBinding, removeBinding
- **transaction (1)**: batch

## 运行时校验

- zod 严格对象校验（未知字段拒绝）；patch 为严格字段白名单（`elementPatchSchema`、`actionPatchSchema`、`scenePatchSchema`、`narrationPatchSchema`、`musicPatchSchema`、`svgNodePatchSchema`、`svgTrackPatchSchema`、`svgKeyframePatchSchema`）。
- 语义校验由 `applyEditorCommand` + `compileSpec`/`VideoSpecSchema` 完成。
- 所有 40 个示例由 `tests/programatter.test.ts` 在声明的真实 fixture 工程上实际执行通过。

## 动态风险升级

- `deleteElements/deleteActions/deleteSvgKeyframes/replaceSvgSource/removeBinding/retimeSegment` = L2。
- `batch` = 子命令最高等级。
- `updateScene` 涉及 `durationFrames/transitionIn/elements/actions/visibleLayers/hideElements/props` → L2。
- `updateElement` 涉及 `nodes/tracks/links/defs/viewBox/assetId/type/id` → L2。
- `updateSvgTrack` patch 包含 `keyframes` → L2。
- `updateAction` patch 包含 `targetId/kind` → L2。

## resourceFields

命令参数字段支持 `pm://` 资源 URI：`sceneId/elementId/actionId/nodeId/trackId/linkId/bindingId/narrationId/asset/assetId` 以及数组 `elementIds/actionIds/nodeIds/items[].trackId/updates[].trackId`；资源统一在事务/计划冻结阶段解析并验证工程归属。跨工程引用返回 `RESOURCE_PROJECT_MISMATCH`。

## 新增/兼容

- 新增 EditorCommand 时必须同步：union 类型、`applyEditorCommand` case、`COMMAND_REGISTRY`（TS 编译强制）、schema、测试示例。
- 废弃字段先保留可选并标记，版本字段 `version: "1"`；不破坏现有 VideoSpec schema 0.3 与 Studio UI。
