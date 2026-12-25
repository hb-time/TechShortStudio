# Motion Design 第二轮独立复审

复审对象：本地提交 `7c2e056`（含 `000abd4`）之后的工作树。方法：交付 MP4 全片按 0.5s（产品/品牌）
与 1s（技术）抽帧通读、逐镜慢放截图核对、`scripts/motion-audit.ts` 对相机速度/场景接缝/主体出画/
字幕遮挡做逐帧数值审计，再对每支作品重新独立评分。评审不以旧分数或 SSIM 作为通过依据。

## 1. 结论

- 三支作品按复审要求重做：产品与品牌改为 **1920×1080** 原生重排（非裁切、非拉伸），技术保持 **1080×1920**。
- 修复了首轮报告承认的三处问题：技术片 `#1 GROUP` 被组带压字（改为去副标题 + 结尾 focus 激活）、
  产品 CTA 残留 ESP32 卡（改为选中目标 + HID 面板收口，镜头覆盖目标行）、375px 下 10.4px 副标题
  （三支作品移除节点副标题，技术网络卡改 A/B/C 并把含义放进字幕）。
- 产品叙事改为“一次 HID 输入只发给选中的 Device B”，A/C 显示待机，字幕、状态与 HID 面板三方一致。
- 技术片相机接缝 16.7% 缩放跳变已消除（logo 段退出 1:1，network 1:1 进入）；近景 2.2× 拉近改 1.9×。
- 独立评分为 8–9 分（见 §2），低于 8 的项不再出现；仍保留 6 条已知问题（§5），未隐藏、未为了达标改阈值。

## 2. 逐镜检查表（来自交付 MP4）

### 产品宣传 15s · 1920×1080 · 450f

| 时间码 | 帧 | 观察 | 问题/扣分 | 建议 |
|---|---|---|---|---|
| 0.0–1.6s | 0–48 | 键盘按下高亮，底部字幕“一次输入，只发送给选中的设备”；ESP32 已在画面右侧 | 无 | 可让 ESP32 稍晚 6 帧进入，强化单焦点 |
| 1.6–3.5s | 48–104 | 镜头推向 ESP32，芯片描边与光晕强调；字典中无缩放跳变（≤0.6%/帧） | 无 | — |
| 3.5–6.0s | 104–180 | Wi-Fi 卡在 104–128 淡入，信号点随后出发；字幕“ESP32 把按键编码成 HID 报文” | 信号点在 Wi-Fi 卡尚未完全显现时已出发 | Wi-Fi reveal 提前到 96，或 signal 延后到 128 |
| 6.0–8.0s | 180–240 | 目标行 A/B/C 依次进入并显示“待机” | 设备卡副标题已移除，A/B/C 名称靠字幕解释 | 可给每卡加极短的状态行（≥12px） |
| 8.0–9.5s | 240–286 | 选择环 overshoot 包围 B；字幕“选中 Device B，只向它发送 HID 输入” | 环与相邻 A 卡边缘最近时约 4px | 环左移 2px 或缩小 4px |
| 9.5–12.5s | 286–375 | HID 面板（目标 Device B / BREEZE 01 / 已送达）+ B 状态“已接收” | 面板与键盘圆角在 f360 附近约 8px 接触 | 面板左移 8px 或键盘右移 |
| 12.5–15s | 375–450 | CTA“BREEZE KEYS · 一次输入，一个目标”，A/C 仍待机 | 无 | — |

### 技术讲解 30s · 1080×1920 · 900f

| 时间码 | 帧 | 观察 | 问题/扣分 | 建议 |
|---|---|---|---|---|
| 0.0–2.0s | 0–60 | 描边开始画轮廓，PATH/KEYS 卡在底部 | 无 | — |
| 2.0–4.0s | 60–120 | 近景 1.9× + 开始形变；字幕“颜色与曲线一起收束成 Logo” | 大形变形状在 110–180 会压过字标与左侧卡片，短暂遮挡 | 形变期间把字标/卡 opacity 压到 0.3 或延后 wordmark |
| 4.0–6.0s | 120–180 | 形变完成，颜色填充 | 近景跟随形变节点漂移最大 28px/帧 | 近景增加 2–3 个跟踪关键帧采样 |
| 6.0–9.6s | 180–288 | 字标与 tagline，随后淡出到网络场景 | 接缝缩放跳变已修复（1:1 → 1:1） | — |
| 9.6–19.6s | 288–588 | 芯片→路由→A/B/C 依次响应，虚线路径与信号点 | 网络卡 240–280px，密度高于其他段 | 可把三台设备改为 2×2 或加大卡片 |
| 19.6–28.5s | 588–855 | 复合组：分组、遮罩、错峰 | `#1 GROUP` 卡下缘与组带仍有叠层接触；结尾 focus 已激活标签 | 把组带裁到卡片上方 6px |
| 28.5–30s | 855–900 | 结尾字幕两行，focus 回到复合组 + 左标签 | 无 | — |

### 品牌 Motion 10s · 1920×1080 · 300f

| 时间码 | 帧 | 观察 | 问题/扣分 | 建议 |
|---|---|---|---|---|
| 0.0–1.3s | 0–40 | 轨道环与光晕淡入，标记起笔 | 无 | — |
| 1.3–2.7s | 40–80 | 六边形描边完成 | 无 | — |
| 2.7–6.3s | 80–190 | 形变到菱形，颜色填充与内芯出现 | morph 重采样警告，角部可软化数帧 | 统一两条路径命令集 |
| 6.0–8.7s | 180–260 | 字母 stagger + 字标、tagline、分隔线 | 字标与 tagline 有 4 帧重叠 | tagline 延后 4 帧 |
| 8.7–10s | 260–300 | 品牌锁定与字幕 | 字幕盒与 VECTOR 卡下缘约 2px 接触 | 卡片上移 4px |

## 3. 运动审计数值（`scripts/motion-audit.ts`）

| 作品 | 最大单帧平移 | 最大单帧缩放变化 | 场景跳变 | 主体出画 | 字幕遮挡 |
|---|---|---|---|---|---|
| 产品 | 11.1px @f103 | 0.6% @f25 | 无 | 无 | 无 |
| 技术 | 39.6px @f231（近景跟踪 28px/帧） | 2.6% @f230 | 修复后无 | 近景边缘 -7px 一帧（估计框） | mark 框与字幕带 5px 接触 |
| 品牌 | 无（0px） | 0% | 无 | 无 | 无（2px 边角接触另记） |

> 说明：技术片 28–40px/帧出现在 1.9× 近景跟踪形变标记的阶段，属连续漂移而非跳变；建议增加跟踪采样。

## 4. 修复清单（本轮代码）

| 问题 | 处理 | 证据 |
|---|---|---|
| 产品/品牌 1080×1920 与要求不符 | 用 1920×1080 viewBox 与画布重新排布（产品：键盘/芯片/路由/目标行/HID 面板；品牌：左标记右字标），未裁切拉伸 | `examples/motion-breeze-keys.json` / `motion-brand-10.json` 输出 1920×1080；MP4 探针一致 |
| 产品暗示广播 | 改为 A/B/C 目标列表 + 选中 B + HID 面板“目标 Device B / 已送达”，A/C 待机 | f280/f360 帧 + 字幕 + 状态动作 |
| 产品 CTA 残留 ESP32 | CTA 镜头覆盖目标行与 HID 面板，ESP32 变为背景上下文 | f430 |
| 技术 `#1 GROUP` 被压 | 去掉节点副标题；结尾 focus 激活复合组与左标签 | f860 |
| 10.4px 副标题 | 三支作品移除节点副标题；技术设备名 A/B/C，含义进字幕 | 375px 帧检查 |
| 技术接缝 16.7% 缩放跳变 | logo 段退出 1:1，network 以 1:1 进入 | 审计 `scene-jump` 消失 |
| 技术近景 2.2× 漂移/边缘出画 | 拉近降到 1.9× | 审计 max pan 39.6px，主体框仅 -7px |
| 组透明度不生效（上一轮发现） | `<g>` 写入求值 opacity | `tests/svgRenderSemantics.test.ts` + 产品 Wi-Fi 隐藏 |
| `style.visible=false` 仍渲染 | NodeGroup 与 `svgNodeBoxes` 均跳过 | 新增单测 |
| `trimOffset` 未参与渲染 | 新的 `trimWindow()` 平移可视段 | 新增单测（5 项） |

## 5. 已知问题与 GAP（不隐藏）

| 项 | 状态 | 说明 |
|---|---|---|
| 技术近景跟踪漂移 | OPEN | 形变节点只有两个相机采样，28–40px/帧连续漂移，建议加跟踪关键帧 |
| 技术字标被形变形状短暂遮挡 | OPEN | 110–180 帧大形状经过字标区 |
| 技术 `#1 GROUP` 卡与组带接触 | OPEN | 叠层接触，非裁切；建议组带上收 6px |
| 产品字幕与键盘圆角 ~8–10px 接触 | OPEN | 不覆盖文字/按键 |
| 品牌字幕与 VECTOR 卡 2px 接触 | OPEN | 边角接触 |
| 独立原生 SVG 像素参考 | **GAP** | 本轮只做到 markup + 单测级别的 mask/clip/opacity/polyline/visible/trimOffset 校验，未实现“独立渲染器逐像素参考图”自动比较 |
| Studio 内 stagger preset / 预设参数表单 | NOT IMPLEMENTED | Presets 面板只有 rise/overshoot/exit 三张卡片，参数固定；stagger 仅库内可用 |
| 60s/100+ 节点性能 | PARTIAL | `studio:perf`、`studio:svg-perf` 已有既有门槛，见 §7 运行结果 |
| Safari/iOS 真机 | BLOCKED | 无设备，不用无头 WebKit 冒充 |
| 真人“正常速度观看” | PARTIAL | 以 0.5s/1s 抽帧 + 逐镜静帧核对代替逐帧播放录像，未做真人眼动/主观测试 |

## 6. 上轮 P0 逐项复验

| 项 | 结果 | 证据 |
|---|---|---|
| JSON 0.3 合法属性编辑 → 撤销/重做 → 保存重开 → 导出 | PASS | `studio:e2e` 208 checks：`valid JSON apply marks project dirty`、`undo after JSON apply is clean`、`redo re-applies JSON edit`、`saved JSON is a full VideoSpec with edit persisted`；motion E2E 从保存后的 spec 渲染 MP4 |
| 素材快照 A/B/C 与重试 | PASS | `studio:release` 30 checks：`retry reused the original red asset snapshot, not the green overwrite`、`retry kept the original assetVersion` |
| 组 opacity / trimOffset / mask / clip 语义 | PARTIAL | 组 opacity、trimOffset、clip/mask 引用与形状有单测与 markup 断言；未做独立原生 SVG 逐像素参考 |
| polyline 不被闭合、`visible=false` 隐藏 | PASS | `tests/svgRenderSemantics.test.ts` 5 项（polygon fill=none、visible 隐藏与 box 过滤、clip/mask 引用） |
| 预检异常结构化诊断 | PARTIAL | `tests/renderPreflight.test.ts` 4 项：缺素材、READY、`network probe crashed`/`disk probe crashed`/spawn 失败转 BLOCKED、浏览器自动下载 NEEDS_SETUP；未单独造 ENOSPC/EACCES/chromium 路径非法用例 |

## 7. Studio 实际创作能力矩阵

| 能力 | 状态 | 证据 / 缺口 |
|---|---|---|
| 空白项目 → 导入 SVG → 节点选择 → 属性编辑 | PASS | `studio:svg-e2e` 80 checks：导入、替换资源、节点树、属性面板、保存重开 |
| 关键帧 / 曲线精确编辑 / 批量关键帧 | PASS | Curve lane、批量编辑与一次撤销；`studio:e2e`、motion E2E 的 anchorX + bezier 编辑 |
| 编组 / 取消编组 | PASS | Studio command + `svg-e2e` 分组操作 |
| 焦点 / 相机 / 转场 / 字幕 | PASS | focus lane、camera lane（含 follow/anchor）、fade/slide、caption 编辑；motion E2E 全链路 |
| defs 实时属性 / 路径控制柄 | PASS | gradient/mask/clip 轨道与画布控制柄、求值预览 |
| 节奏标记 / 动作分组缩放 | PASS | beat ticks、整组 ×0.5–×2 缩放（`studio:e2e`） |
| 模板可编辑性 | PASS | template rules、layout/columns/density、relayout 支持 |
| Motion Preset 应用 | PASS | Presets 面板三张卡片 → 可编辑轨道 + 一次撤销 |
| Motion Preset 参数表单 | PARTIAL | 卡片参数固定（26/22/12 帧、0→1、0.86→1），应用后只能改关键帧/曲线 |
| Stagger 预设（多目标） | NOT IMPLEMENTED | 仅 `src/motion/presets.ts` 库内可用，Studio 无入口 |
| 全片运动审计 / 评审抽帧 / provenance | GAP（外部脚本） | 依赖 `scripts/motion-audit.ts`、`motion-review.ts`、`motion-provenance.ts`，Studio 无对应按钮 |
| 60s / 100+ 节点 / 300+ 轨道 / 800+ 关键帧 | PARTIAL | 既有 `studio:perf`、`studio:svg-perf` 门槛，本轮运行数据见 §8 |

## 8. 回归

| 套件 | 结果 |
|---|---|
| `npm test` | 280 passed（新增 5 项渲染语义） |
| `tsc --noEmit` / `eslint` / `format:check` | 全部通过 |
| `studio:svg-e2e` | 80 checks |
| `studio:svg-feature` | 40 checks |
| `studio:acceptance` | 76 checks |
| `studio:e2e` | 208 checks |
| `studio:release` | 30 checks |
| `studio:ci-render` | 14 checks |
| `studio:scroll-action` | 8 checks |
| `studio:motion:product` | 57 checks |
| `studio:motion:technical` | 56 checks |
| `studio:motion:brand` | 55 checks |
| `studio:perf` / `studio:svg-perf` | 12 / 10 checks（60s/129 元素打开 592ms、播放 27.3fps；60s/101 节点打开 922ms、seek 23ms、300 轨道虚拟化、播放 26.8fps） |

## 9. 发布判断

- **GO（本地稳定版）**：P0 复验中 JSON/快照/可见性/polyline/组透明度/接缝均已闭环，三支 MP4 由最终可编辑
  VideoSpec 重渲染，并通过全片抽帧复审与运动审计。
- **NO-GO（“专业视觉上限已全部达成”）**：技术近景跟踪漂移、字标短暂遮挡、独立原生 SVG 像素参考 GAP
  仍是明确缺口；Stagger 预设未进 Studio UI。以上不隐藏，作为发布边界。
