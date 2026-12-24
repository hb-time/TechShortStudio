# TechShort Studio｜节点级 SVG Motion 升级（schema 0.3）

本文件记录通用 SVG 动画工作台的实际能力、数据契约、编辑闭环、演示与测试证据。
结论只依据本仓库已经执行过的命令与输出；未验证项在“剩余限制”中明确列出。

## 0. 功能矩阵

| 能力 | 状态 | 证据 / 说明 |
|---|---|---|
| 原生 SVG 元素 + 递归节点树（g/path/rect/circle/ellipse/line/polyline/polygon/text） | **PASS** | `src/schema/svg.ts`、`src/primitives/SvgBlock.tsx`；demo A/B/C |
| 稳定 ID、父子层级、局部 transform/anchor、style/visibility | **PASS** | 同左；保存/重开 E2E |
| 本地 SVG 安全导入、脚本/事件/外链/CSS/SMIL 清洗 | **PASS** | `src/svg/import.ts`；恶意 SVG 单测；HTTP 上传解析回归 |
| 子节点选择、展开树、Shift 多选、编组/解组 | **PASS** | Studio SVG tree、Canvas 节点框、`groupSvgNodes/ungroupSvgNode` |
| Canvas 锚点拖柄 | **PASS** | Canvas 锚点 handle 拖拽写回 `anchorX/anchorY`；E2E 验证 |
| Timeline SVG 节点树 | **PASS** | Timeline 可展开 SVG 节点层级，点击节点同步 Inspector |
| SVG 关键帧拖动吸附 | **PASS** | 整数帧 + 拍点吸附（`snapSvgKeyDelta`），E2E 验证开/关两种结果 |
| SVG 轨道筛选 | **PASS** | Timeline 按 `target.property` 实时筛选属性 lane；E2E 验证命中/隐藏 |
| Timeline 关键帧曲线编辑 | **PASS** | Curve lane：cubic-bezier 控制柄、x1/y1/x2/y2 数值输入、linear/easeInOut/easeOut 预设、reset、复制/粘贴、spring 参数与实时响应；多选显示 mixed 并在显式编辑时通过 `updateSvgKeyframes` 单事务应用 |
| Canvas 实时关键帧属性 | **PASS** | 选中节点/组时按当前帧显示自身轨道求值，并显示其引用 gradient/mask/clipPath 的 defs 轨道求值与最终 stops，不再显示 `—` |
| 非 path mask/clip morph | **PASS（契约）** | rect → 直角路径、circle → 4 段 Bézier 近似后与目标 `d` morph；`shapeToPathData` + 单测 |
| 节点属性轨道（位置/缩放/旋转/anchor/opacity/fill/stroke/strokeWidth） | **PASS** | `SvgTrack` + 编译器校验 + Inspector/Timeline |
| Trim Path、dashoffset、路径跟随 | **PASS** | `src/svg/path.ts`、`pathMotion`、demo A/B/C |
| 任意属性组合、同帧多属性、easing/cubic-bezier/spring | **PASS** | 多轨道 demo/测试；`actionProgress` 修复 enter/exit 曲线 |
| Path Morph（兼容直接、不同构重采样） | **PASS** | `morphPathData`；demo A |
| 动态 mask/clipPath | **PASS** | defs + `maskX/Y/Scale/Opacity`；demo C |
| Mask 路径 shape morph | **PASS** | `mask.morph` + `maskMorphProgress`；demo C `veil` |
| 渐变动画 | **PASS（逐 stop + stop-count morph）** | `gradientAngle`、`gradientStopOffset`、`gradientStopColor` + `stopIndex`；`morphStops` + `gradientMorphProgress`；demo/单测/E2E |
| 重复器 + 分批错峰 | **PASS** | `repeat.count/offset/delay`；demo C |
| 曲线网络分支数据流 | **PASS** | `flow.edges[].d` + 多活动 flow；demo B |
| 相机跟踪节点 / 锁定、跟随与解锁 | **PASS** | `nodeId` + `lock: center/follow/unlock`；center 重定中心，follow 保持 zoom 并按节点位移平移；单测覆盖 |
| 运动路径可视化 | **PASS** | Canvas 虚线路径 + 起终点标记 |
| 贝塞尔锚点/控制柄图形化编辑 | **PASS** | Canvas `data-path-ref` 锚点/控制柄拖拽，`path d` 回写；E2E 拖拽验证 |
| 路径起终点 / 方向控制 | **PASS** | Canvas 起终点标记 + Inspector 反向路径按钮 |
| 控制柄切线参考线 | **PASS** | Canvas 锚点—控制柄虚线切线；E2E 验证 |
| 细粒度锚点插入/删除 | **PASS** | `insertPathAnchor`（de Casteljau 中点）/`deletePathAnchor` + Canvas 操作；单测 + E2E |
| Timeline 轨道虚拟化 | **PASS** | 300 轨道仅渲染 80 行；筛选 + 实测内存/帧率 `svg-perf.json` |
| Timeline SVG lane 矩形框选 | **PASS** | SVG lane marquee + Shift 多选 + 批量拖动；E2E 验证 |
| Player/queue/CLI 同帧对照 | **PASS（像素级容差）** | 1080×1920 Player 导出与 queue/CLI 同帧直接像素对照：0.27% 抗锯齿差异，mean 0.31；queue=CLI 哈希完全一致 |
| 旧项目 0.1/0.2 兼容 | **PASS** | migration + tests；`schemaVersion` 0.3 |
| 可编辑 SVG 素材替换 | **PASS** | `replaceSvgSource` 事务 + Inspector 替换按钮；保留元素 id/有效轨道，清理失效相机 nodeId 与旧素材 |

## 1. 架构



- **数据契约**：`src/schema/svg.ts` 新增 `SvgElement`、递归 `SvgNode`、`SvgTrack`、`SvgKeyframe`、渐变/裁剪/遮罩 defs。`schemaVersion` 升级为 `0.3`；`0.1`/`0.2` 项目通过 metadata-only migration 无损加载。
- **编译器**：SVG 元素进入既有 `compileSpec` → `Timeline` 流程；新增编译校验覆盖节点 ID、几何、路径、轨道目标、关键帧帧号/类型、渐变/遮罩引用和轨道冲突。
- **渲染**：`src/primitives/SvgBlock.tsx` 使用 React SVG + Remotion 整数帧，纯函数 `src/svg/evaluate.ts` 计算节点姿态；不依赖 DOM 动画、CSS/ SMIL、浏览器时间或随机数。
- **路径**：`src/svg/path.ts` 自行实现 M/L/H/V/C/S/Q/T/A/Z 解析、弧长采样、trim、路径跟随与 morph；无额外运行时依赖。
- **安全导入**：`src/svg/import.ts` 解析本地 SVG 为节点树，拒绝 script/style/事件属性/foreignObject/外链/data:/DOCTYPE/ENTITY/CDATA，清洗 paint 与 defs 引用。
- **Studio**：复用既有 command/patch 事务、undo/redo、保存重开与 JSON 契约；没有第二套编辑状态。

## 2. 原生 SVG 场景图

支持节点：`g`、`path`、`rect`、`circle`、`ellipse`、`line`、`polyline`、`polygon`、`text`。

每个节点包含：

- 稳定 `id`、`name`、`hidden`、父子 `children`；
- 局部变换 `x / y / scaleX / scaleY / rotation / anchorX / anchorY`；
- 样式 `opacity / fill / stroke / strokeWidth / strokeDasharray / linecap / linejoin / fillRule / clipPathId / maskId`；
- 几何（path d、rect、circle/ellipse、line、points、text 字体属性）；
- 可选 `pathMotion`（跟随一条本地 path 或另一个 path 节点，支持切线朝向）；
- 可选 `morph`（兼容结构直接插值，不兼容结构按弧长重采样）；
- 可选 `repeat`（count / dx / dy / stagger delay）。

保留 `viewBox`、本地渐变、clipPath、mask、text 与层级 transform。静态 `image` 与可编辑 `svg` 是两种独立元素；导入 SVG 后可在 Studio 树中选择子节点、展开层级、Shift 多选、组内选择、编组/解组。

### 2.1 导入兼容矩阵（明确拒绝，不静默丢失）

| 特性 | 状态 | 说明 |
|---|---|---|
| `g/path/rect/circle/ellipse/line/polyline/polygon/text` | 支持 | 展开为可编辑节点 |
| 本地 `linearGradient/radialGradient/stop` | 支持 | 保留 id、逐 stop 颜色/offset |
| 本地 `clipPath/mask`（rect/circle/path 形状） | 支持 | 映射为 defs，clip 与 mask 区分 |
| `transform` translate/scale/rotate/matrix | 支持 | 解析为局部 transform |
| `skewX/skewY` | 明确拒绝 | 提示先在源文件展开为平移/旋转/缩放 |
| `use` / `filter` / `feImage` / `image` | 明确拒绝 | 外链/滤镜/引用不安全或不可无损表达 |
| `script/style/foreignObject/animate*/set` | 明确拒绝 | 不执行脚本、CSS/SMIL |
| `on*`、`href/xlink:href`、`javascript:`、`data:`、http(s) 引用 | 明确拒绝 | 安全边界 |
| CSS animation / SMIL 时间轴 | 不支持 | 以帧驱动重画为唯一时间源 |
| 未知标签/属性、非法 path/transform | 明确拒绝 | 报错并指出限制，不做静默降级 |

单测：`tests/svgMotion.test.ts` 对 script/event/http/非法 path/skew/use/filter/foreignObject 均有拒绝断言。

## 3. 属性关键帧

轨道属性：`x`、`y`、`scaleX`、`scaleY`、`rotation`、`anchorX`、`anchorY`、`letterSpacing`、`opacity`、`fill`、`stroke`、`strokeWidth`、`trimStart`、`trimEnd`、`trimOffset`、`pathProgress`、`morphProgress`、`dashOffset`、`gradientAngle`、`gradientStopOffset`、`gradientStopColor`、`gradientMorphProgress`、`maskX`、`maskY`、`maskScale`、`maskOpacity`、`maskMorphProgress`。

规则：

- 帧为场景内整数帧；同一 track 同一帧只允许一个 keyframe（编译报错）。
- 第一个 keyframe 之前保持其值；最后 keyframe 之后保持其值。
- 数字线性插值；颜色（hex/rgb/rgba/常用命名色）在 RGB(A) 空间插值；无法解析的颜色按离散步进。
- 每个 keyframe 可指定 `easing`、自定义 cubic-bezier，或确定性 spring（stiffness/damping/mass）。
- 同一 `targetId + property` 只能有一条轨道（`SVG_TRACK_CONFLICT`），避免双重写入。
- `trimStart/trimEnd/pathProgress/morphProgress` 限定 0..1；opacity 限定 0..1；其余由渲染/编译检查有限数。
- 轨道目标可以是节点，也可以是渐变/遮罩 id（defs 级动画）。
- 组轨道影响父级 transform，子节点继承；重复器每个副本按其 `delayFrames` 独立评估同一条轨道（错峰）。

`enter/exit` 已改为使用统一 `actionProgress`，自定义 cubic-bezier 现在同时作用于 presence，而不是固定 `easeOut`。

## 4. 高级运动

- **Path Morph**：同子路径/同命令结构的路径直接插值控制点；结构不同则按弧长重采样为同一采样数，输出仍是合法 path。`morph.mode = "reject"` 时编译拒绝不兼容目标。
- **Path Follow**：弧长采样后取点/切线；`orient` 控制旋转；进度由 `pathProgress` 轨道驱动，因此速度曲线、停留、倒序都由关键帧决定。
- **Trim / Dash**：`pathLength=1` + dash 窗口实现 Trim Path；`strokeDasharray` 与 `dashOffset` 独立。
- **Mask / Clip**：支持 rect/circle/path 的本地 clipPath/mask；`maskX/maskY/maskScale/maskOpacity` 可动画。
- **渐变**：支持 linear/radial stops；`gradientAngle` 平滑改变线性方向，`gradientStopOffset` 平移 stop 位置；`morphStops` + `gradientMorphProgress` 按 offset union 插值改变 stop 数量（同数量按索引）。
- **Repeater / Stagger**：`repeat.count/offsetX/offsetY/delayFrames`，同一轨道在副本间延迟评估。
- **相机跟踪节点**：`camera.payload.nodeId` 指定 SVG 子节点；编译 keyframe 记录 `trackElementId/trackNodeId/trackMode/trackBaseFrame`。center 模式重算节点包围盒并居中；follow 模式保持 authored zoom，并按节点中心相对基准帧的位移平移视口；unlock 不跟踪。坐标只从 viewBox 映射到画布一次。
- **曲线网络数据流**：`flow.edges[].d` 可指定真实曲线；同一 flow 元素允许同帧多分支启动，`FlowPath` 同时绘制所有活动分支，信号点沿每条 edge 的弧长移动；状态动作可在到达后切换节点状态。

## 5. Studio 编辑闭环

- **Canvas**：选中 SVG 元素后显示节点包围框；可拖拽移动节点、右下角缩放、顶部旋转；选中节点时显示锚点拖柄（`A`），拖拽直接写回 `anchorX/anchorY`；选中路径节点时显示可拖拽的贝塞尔锚点/控制柄；右上角实时属性面板按当前帧显示该节点（含子树）每条轨道求值后的 position/scale/rotation/opacity/trim/fill 等，并显示被引用 gradient/mask/clipPath 的 defs 轨道求值与最终 stop，移动播放头即更新；选中带 `pathMotion` 的节点时 Canvas 显示虚线运动路径与起终点标记。Inspector 另有 anchor/path/geometry/style 数值编辑与反向路径按钮。
- **Timeline**：对象行可选择 SVG 元素；选中后出现可展开的 SVG 节点树（点击行同步选中 Inspector），每个属性轨道出现独立 lane，关键帧菱形支持选择、Shift 多选、矩形框选、拖动吸附（整数帧 + 拍点阈值，关闭吸附时仍取整帧）、批量移动、删除、复制 +5 帧。单/多选关键帧时出现 **Curve lane**：显示当前 easing 曲线或 spring 实际帧响应；支持拖拽控制柄、x1/y1/x2/y2 数值输入、预设、reset、复制/粘贴；多选时若曲线不同明确显示 `mixed`，不会自动合并，显式编辑通过 `updateSvgKeyframes` 单事务应用；spring 参数与 Inspector 同步。
- **Inspector**：节点树（展开/收起、可见性、编组/解组、替换素材）；节点 transform/style/geometry；属性轨道列表；当前帧值 + “添加关键帧”；每个关键帧的 frame/value/easing/bezier/spring 编辑。
- **导入/替换**：LeftPanel 拾取本地 `.svg` 文件 → 服务端安全解析 → 作为原生 `svg` 元素插入当前场景；Inspector 的“替换素材”走 `replaceSvgSource` 事务，保留元素 id、prune 失效轨道并清理只在旧素材上生效的相机 `nodeId`，旧素材无引用时从 `assets` 移除。
- **事务**：所有节点/轨道/关键帧/编组操作走 `EditorCommand`，一次命令一次 undo；保存/重开使用同一 VideoSpec/JSON。

## 6. 演示项目

| 项目 | 内容 | 文件 |
|---|---|---|
| A. 图标描边 → 形变 → Logo 收束 | 导入 SVG path、trim 描边、morph 到闭合 logo、spring 缩放、文字字距、相机节点跟踪 | `examples/svg-demo-a-icon.json` |
| B. 键盘信号沿曲线网络 | 芯片→路由器→三个设备，曲线 edge + 同时分支 flow、到达后状态、SVG 电缆/扫描/渐变与相机 | `examples/svg-demo-b-network.json` |
| C. 编组 / 遮罩 / 错峰 / 相机跟随 | group 轨道、动态圆形 clip、repeater+stagger、独立节点轨道、路径跟随相机、渐变角度 | `examples/svg-demo-c-composite.json` |
| 压力 | 60s / 101 节点 / 300 属性轨道 / 801 keyframes | `examples/svg-stress-100.json` |

生成脚本：`npx tsx scripts/make-svg-demos.ts`。

## 7. 实际证据

- `npm run studio:svg-e2e` (Chromium): **80/80 PASSED** - real import, editable SVG asset replacement, node edit, Canvas anchor drag, Bezier anchor/control drag, reverse path, SVG timeline node tree + lane marquee, beat-snapped and unsnapped keyframe drag, Canvas live evaluated property panel + defs gradient evaluation, Timeline curve lane (drag handle, numeric x2, preset, batch paste, mixed multi-select, spring parameter sync, undo), per-stop gradient keyframe, undo/redo, save/reopen, continue editing, Player reverse-seek hash, Player vs queue/CLI 1080x1920 direct pixel comparison (0.27% anti-alias diff), 45-frame H.264/AAC MP4.
- `npm run studio:svg-perf`：**10 checks PASSED**。60s/101 节点/300 轨道/801 keyframes 项目：open ≈968ms，最差 seek ≈24ms，3s 播放 ≈26.75fps，添加关键帧 ≈288ms，保存 ≈116ms；300 轨道仅渲染 80 行，JS heap ≈24.5MB；无 page/console error。
- `npm run studio:svg-demos`：三个 demo 各真实 PNG + 45 帧 MP4，重复帧哈希一致；ffprobe 校验 PNG 1080×1920、H.264 1080×1920、45 帧、AAC。
- 证据目录：`docs/studio/svg-motion/`（`demos.json`、`svg-motion-e2e.json`、`svg-perf.json`、PNG/MP4）。
- 回归：`npm test` 272 passed；`studio:e2e` 208+129；`studio:acceptance` 76；`studio:perf` 12 passed；typecheck/lint/format/build 通过。

## 8. 剩余限制

- SVG 导入不接受 `skew`/filter/foreignObject/`use`/外部图片引用；遇到时明确拒绝或提示先在源文件展开，不会静默生成错误树。
- 路径编辑支持锚点/贝塞尔控制柄拖拽、参考切线、反向、插入/删除锚点；删除锚点按段删除并保持路径合法，不保证删除前后视觉形状相同。
- 关键帧拖动只支持整数帧与 3 帧阈值的拍点吸附；没有子帧自由时间轴。
- 动态 mask/clip 支持 rect/circle/path 的平移/缩放/透明度；rect/circle 自身 morph 使用明确 base path 契约。
- 渐变动画支持逐 stop 颜色/位置与 stop 数量 morph（offset union 重采样）；任意颜色空间/渐变类型 morph 不扩展到 radial 几何。
- Curve lane 多选不同属性轨道时只显示第一组目标标签，实际批量编辑按各自 keyframe 应用。
- 相机支持 center/follow/unlock；推拉通过 zoom，没有“仅跟随不居中且自动变焦”的组合模式。
- Player 与 queue/CLI 的同帧直接像素对照达到 0.27% 抗锯齿差异（mean 0.31）；不是浏览器合成与离线渲染的 bit-identical。
- Safari 真机/iOS 未在本轮验证；Chromium/Firefox/WebKit 的既有回归范围不变。
- 这些项目为本地工作台演示，未发布正式版本、未加入账号/云协作/多租户。

## 9. 复现

```bash
npx tsx scripts/make-svg-demos.ts
npm run validate -- examples/svg-demo-a-icon.json examples/svg-demo-b-network.json examples/svg-demo-c-composite.json examples/svg-stress-100.json
STUDIO_BROWSER_EXECUTABLE=<chromium> npm run studio:svg-demos
STUDIO_E2E_BROWSER=chromium STUDIO_CHROMIUM_PATH=<chromium> npm run studio:svg-e2e
STUDIO_E2E_BROWSER=chromium STUDIO_CHROMIUM_PATH=<chromium> npm run studio:svg-perf
```
