# Motion Design 第三轮：可信渲染、跟踪与编辑能力

> **2026-12-25 独立复验更正**：本文件第 3 节的“0px 锚点误差”是测量伪影（`motion-audit` 与相机共用未形变包围盒）。
> 独立像素测量 f180/190/200 = 74.5/82.5/88.0px，≤2px 未达成；三支作品的题材/Stagger/MP4 色阶问题见
> [`FINAL_ACCEPTANCE.md`](../../../FINAL_ACCEPTANCE.md) §5.3、§7、§12。本文件保留为第三轮历史记录。
>
> **2027-01-02 工程补齐状态**：跨组 Stagger/预览/自定义顺序、Preset 参数表单/预览、求值后包围盒（技术片锚点误差 max 2.38px，原 74.5–88px）已在 `fix/engineering-completion-v3` 实现并复验；剩余人工 1× 视听评审与 Safari/iOS 真机仍为 **BLOCKED**，详见 `FINAL_ACCEPTANCE.md` §0。

基线：本地提交 `90fec27`（含 `3c2b04c`）。本轮只做“可验证的改进”，未重做三支作品的题材
（产品 BLE/ESP32-C3、技术 HTTPS、品牌新编排仍列为 GAP，见 §6）。

## 1. 独立 SVG 像素参照（P0 2.1）→ PASS

- 参照图：手写 `reference.svg`，由 Chromium 原生 SVG 引擎渲染（`scripts/svg-pixel-reference.ts`），
  不经过 Studio 求值器。
- 引擎图：同一图形写成 VideoSpec，用项目渲染器输出 960×540 PNG。
- 覆盖：group opacity、visibility=false、polyline（fill 强制不闭合）、trimOffset 平移窗口、
  rect mask（位置/缩放/opacity）、clipPath、嵌套 transform + non-scaling-stroke、linear gradient、
  text-anchor；另有 1 帧中间插值（opacity 0.4、trim 0.2333–0.6333，独立手算）。
- 结果（`docs/studio/svg-reference/metrics.json`）：

| 用例 | mean | >8 像素占比 | max | 判定 |
|---|---|---|---|---|
| group opacity 0.5 | 0.58 | 0.0% | 1 | PASS |
| visibility=false | 1.17 | 0.0% | 2 | PASS |
| polyline | 0.04 | 0.0% | 3 | PASS |
| trimOffset | 0.00 | 0.0% | 0 | PASS |
| mask + opacity | 1.10 | 1.5% | 74 | PASS（遮罩边缘抗锯齿） |
| clipPath | 0.00 | 0.0% | 0 | PASS |
| nested transform / stroke | 0.00 | 0.0% | 0 | PASS |
| gradient | 0.00 | 0.0% | 0 | PASS |
| text-anchor | 0.00 | 0.0% | 0 | PASS |
| 中间插值 f10 | 0.24 | 0.1% | 74 | PASS（遮罩边缘抗锯齿） |

判定规则（写入脚本与 metrics）：几何/合成错误 = `max>60 且 >8 像素占比>2%`；只有边缘抗锯齿时
`>8 占比` 很低（mask 1.5%、插值 0.1%）。差异图 `diff.png` 已归档，未放宽既有渲染阈值。

## 2. 容错与素材快照（P0 2.2）→ PASS（超时项 GAP）

| 用例 | 结果 | 证据 |
|---|---|---|
| 磁盘 ENOSPC（~0.4MB 可用） | PASS | 新单测：BLOCKED + “输出磁盘空间不足/512 MB” |
| statfs EACCES | PASS | 新单测：failed check + “EACCES/无法读取输出磁盘剩余空间”，不崩溃 |
| 非法 `STUDIO_BROWSER_EXECUTABLE` | PASS | 新单测：NEEDS_SETUP + “浏览器文件不存在 + 具体路径” |
| 浏览器启动失败（ENOENT） | PASS | 新单测：NEEDS_SETUP + 原始错误 |
| 网卡/磁盘探针抛错 | PASS | 既有单测：转 BLOCKED，带错误文本 |
| 渲染超时 | **GAP** | 只有取消（cancel + aborted），无 watchdog 超时；见 §6 |
| JSON 0.3 编辑→Undo/Redo→保存重开→导出 | PASS | `studio:e2e`：valid JSON apply / undo clean / redo reapplies / saved spec persisted；motion E2E 从保存后的 spec 渲染 |
| 素材 A/B/C 快照与重试 | PASS | `studio:release`：retry reused the original red snapshot / kept original assetVersion |

## 3. 跟踪与构图（P0 3.1 / 3.2）

- **锚点误差曲线**（`motion-audit` 新增 `anchor.curve`）：只在“连续跟踪且缩放不变”的片段统计。
  技术片近景改为 1.9× 并在 180–200 帧建立 20 帧稳定跟踪段：**max/p95/mean = 0px**（≤2px 目标）。
  **2026-12-25 更正：该 0px 不成立**；独立像素测量 f180/190/200 = 74.5/82.5/88.0px，见 `FINAL_ACCEPTANCE.md` §5.3。
  接近段（80–180，镜头飞入）与释放段（200–260，回到 1:1）单独判定为有意运动，不混入跟踪误差。
- **速度连续性**：网络场景 1:1 进入（接缝 `scene-jump` 消失）；释放段峰值 2.3%/帧、从 0 速度起步；
  最大单帧平移 7.3px（原 39.6px）。audit JSON 保留逐帧曲线。
- **构图修复**：
  - 技术片：字标/tagline 延迟到 f190/f206（形变在 f188 结束），大形状不再压字；
    组带下层条带下移 60px，`#1 GROUP` 卡不再与组带接触；设备行抬高 45px，字幕带不再压卡。
  - 产品片：键盘上移 16px、左移 30px，字幕盒与键盘不再接触（audit 0 caption overlap）。
- 采用的规则：文字/主体与字幕带不得非预期遮挡；有意穿越/叠层在 review.json 的 issues 中显式记录。

## 4. Stagger 与编辑能力（P1 4.1 / 4.2）

- 新增 Store `applyStagger(groupId, {property, order, durationFrames, staggerFrames})`：
  - 选中组（≥2 子节点）后在 Inspector 出现 Stagger 面板；
  - 顺序支持 forward / reverse / center-out / edges-in；属性 opacity / y / scaleX；
  - 生成的是普通 `SvgTrack`（关键帧可继续编辑），一条 `addSvgTracks` 命令 + 一次 Undo；
  - 冲突（子节点已有同属性轨道）、越界（超出场景末帧）、空选区均给出明确提示并拒绝；
  - 仅支持“选中组的直接子节点”，跨组/任意多选、应用前预览仍为 GAP。
- 三支 motion E2E 新增 `[3c]`：在 Studio 内实际应用 stagger（产品键盘 37 轨、技术 layers 3 轨、
  品牌 letters 9 轨），校验“每个子节点起始帧不同”与“一次撤销全部移除”。
- 2026-12-25 运行：product 60 / technical 59 / brand 58 checks（含既有 Inspector 关键帧、Curve、
  Preset、SaveAs/Reopen、Player/queue/CLI、MP4 探针、评审校验）。
- 曲线数值输入/批量曲线、spring 编辑、defs 实时求值沿用既有实现（本轮未新增改动）；
  预设参数表单仍固定默认值（PARTIAL）。

## 5. 性能与内存（P1 5）

`scripts/studio-memory.ts`（`npm run studio:memory`）在 60s / 101 SVG 节点 / 300 轨道 / 800+ 关键帧
压力工程上执行 **30 次真实编辑（删除相机 clip）+ 撤销 + 每 5 次重开项目 + 深 seek**，逐 10 次
强制 GC 后采样：

| 采样 | JS heap | Studio server RSS | chrome 合计 RSS |
|---|---|---|---|
| baseline | 9.52 MB | 237.15 MB | 327.83 MB |
| cycle-10 | 11.56 MB | 152.53 MB | 359.34 MB |
| cycle-20 | 11.51 MB | 156.87 MB | 352.40 MB |
| cycle-30 | 11.71 MB | 166.51 MB | 354.46 MB |

- heap 增长 +2.19 MB（阈值 16 MB），无持续无界增长；chrome 峰值 359 MB；server RSS GC 后下降。
- 机器：Windows / Node 24 / Chromium 121 headless / 1440×900，单机无其他 Chrome 实例；
  chrome RSS 为进程工作集之和（非精确 PSS），属于已知测量局限。
- 既有 perf 门槛保持：`studio:perf` 12 checks（60s/129 元素 592ms 打开、27.3fps、保存 3ms）、
  `studio:svg-perf` 10 checks（101 节点 922ms、seek 23ms、300 轨道虚拟化、26.8fps）。

## 6. GAP 与未完成（本轮明确未做）

| 项 | 状态 | 影响 |
|---|---|---|
| 三支作品题材重做（产品 BLE/ESP32-C3/目标切换；技术 HTTPS 30s；品牌以新 Stagger 编排） | **NOT DONE** | 现有片仍是上一轮题材 + 本轮画质修复；§6 验收不满足 |
| Stagger 跨组/任意多选、应用前预览、自定义逐节点顺序 | NOT IMPLEMENTED | 只能对选中组的直接子节点一次性应用 |
| 预设参数表单（帧数/值域/缓动可编辑） | PARTIAL | Presets 卡片参数固定，应用后改关键帧 |
| 渲染超时 watchdog | NOT IMPLEMENTED | 只能手动取消，无自动超时诊断 |
| 曲线批量混合状态 UI / spring 实时反馈复核 | NOT RE-AUDITED | 沿用既有实现，本轮未复验 |
| 全片连续观看/逐帧人工复核 | **BLOCKED（工具环境）** | 使用抽帧 + 运动审计替代，未伪称观看 |
| Safari/iOS 真机、远端 CI 上传 | BLOCKED | 无设备/无远端权限 |

## 7. 本轮判定

- **本地稳定版（已验证部分）：GO** — 独立像素参照、预检异常、跟踪曲线、遮挡修复、Stagger UI、
  内存趋势均有可复现证据；全量回归见 `docs/studio/MOTION_DESIGN.md` §8 与本轮日志。
- **本轮 DoD：NO-GO** — 三支成片题材未按本轮要求重做，Stagger 预览/跨组、超时与曲线批量复核仍缺。
- **远端发布 / 专业 Motion Design 能力：NO-GO** — 无远端 CI 证据，题材与编排能力仍有上述 GAP。


---

> 2027-01-02 Programatter addendum: the three motion works (product /
> technical / brand) are also verified through the real PM Node + Studio bridge
> flow C — `applyStagger`/`applyMotionPreset` generate ordinary editable SVG
> tracks, real RenderQueue stills (480×270 / 270×480 / 480×270) are produced,
> and single Undo removes the generated tracks. Evidence:
> `docs/programatter/e2e-summary.json` and `docs/programatter/ACCEPTANCE.md`.
