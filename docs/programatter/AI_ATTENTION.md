# AI Attention & Annotation

底层使用官方 PM Node `PmWebOverlay`（浏览器标注/接管/跟踪协议兼容实现），固定层：

| 层 | z-order | 行为 |
|---|---|---|
| annotation | 10 | 高亮/矩形/箭头/文字/标记/状态卡，`pointer-events:none` 不阻塞操作 |
| takeover scrim | 20 | 可选灰层，消费交互防误触 |
| takeover annotation | 30 | 灰层之上的注解/hint |

## Matters

- `ai.focus`：`resource` / `selector` / `target` + `label/detail/reveal/ttlMs`；解析 UI target 或资源到真实 DOM 元素，返回非零归一化 bounds；支持 `ttlMs` 自动清除。找不到/不可见返回 `RESOURCE_NOT_FOUND`/`RESOURCE_STALE`，绝不静默定位 (0,0)。
- `ai.annotate`：支持多 `targets`、原始 `annotations`、`status/subtitle/hint/mode(append|clear|replace|stack)/clear/ttlMs/takeover/reveal`；返回标注数量与 overlay state。
- `ai.tracking`：启用/关闭，`dwellMs/transitionMs/pulseMs/maxQueue` 配置；关闭清除 focus。
- `ai.trackingState`：返回 focus、annotationCount、zOrder/layerZ、trackingMode 等。
- `ai.clear`：清除所有标注与 focus。

## UI Target 映射

支持 `pm://techshort/ui/<target>`：workspace, topbar, project-list, left-panel, canvas, player, timeline, inspector, diagnostics, bindings, svg-tree, render-center, render-submit, preview-export, job-list, verify-report, scroll-action, stagger, retime, statusbar, view-tabs。

也支持项目资源 URI 自动映射：project → topbar；scene → 场景/timeline clip；element → Canvas `.el-box`；action → timeline `.tl-clip`；svg-node → SVG tree；binding → bindings panel；job → job card；file/asset → 对应面板。

## 隔离与用户控制

- 标注仅存在于 DOM 覆盖层，不写入 VideoSpec、不进入 RenderQueue/ffmpeg、不影响 Undo/Redo、不改变 dirty/revision。
- TopBar `PmBridgeBadge` 显示连接状态，提供“AI跟随”暂停/恢复与“清除标注”按钮；用户暂停后 `ai.focus/annotate` 返回 `CAPABILITY_UNAVAILABLE`，不抢夺界面焦点。
- 约束：当前实现采用语义 selector 映射+reveal（切换视图/面板滚动）而非每个 React 组件单独注册 ref；资源目标若在虚拟列表/隐藏面板中通过 reveal 后重新查询；不可见时返回错误。
- 已知边界：无浏览器 DOM→Canvas 截屏库，`captureFrame(mode=player)` 不可用；`mode=render` 使用真实 RenderQueue 静帧，自动排除 AI 标注。
