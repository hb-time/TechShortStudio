# TechShort Engine｜技术短视频引擎规则 v0.1

> 本规范同时约束视频导演、内容编排器、Remotion 渲染器及 Coding Agent。放在引擎仓库根目录，命名为 AGENTS.md。规则适用于可视化技术科普、开发者工具介绍、软件产品短视频，不是单一视频的剧本。

## 0. 使命与优先级

输入一个真实技术主题、受众、来源、素材和目标时长，输出可审查的分镜、可复用的场景数据及可靠渲染的短视频。默认面向中文竖屏知识类观众，兼顾硬核技术观众和普通观众。

优先级从高到低：事实准确 > 因果完整 > 手机端可读 > 注意力引导 > 视觉辨识度 > 节奏与制作效率。冲突时以较高项为准。不得以炫酷牺牲理解。

### 1. 内容导演必须遵守的规则（MUST）
- 一条视频只解决一个核心问题；观众结束时能复述一句结论。不堆百科知识。
- 0–2 秒直接展示结果、矛盾、反常行为或具体痛点；禁止长 Logo 开场、“大家好今天讲”及无意义粒子动画。
- 先展示能观察到的现象，再建立最小模型，再拆核心机制，最后用证据或反例验证、回到结论。
- 一个镜头仅承担一个新增的信息任务。任何无信息增量的动效删掉。结论不凭空出现，必须能追溯到前面的输入、操作、规则或证据。
- 所有代码、术语、协议、命令、产品功能、数据、比较条件必须核验；来源用 sourceId 关联具体论断并注明 URL、适用版本/日期。未确认标为待核，不得包装成事实。合成示例/模拟数据须显式标“演示数据”，示意图不是实测；引用界面与素材遵守使用权，避免暴露个人信息、凭证与专有代码。
- 比较须统一任务、条件、单位与时间范围。反例须确实改变一个条件，不能伪造报错、性能或前后对照。没有可靠反例时用边界条件或实际结果，不能硬造。
- 用自然口语而非营销腔。标题有具体问题；旁白说因果，图示演示因果；保留必要字幕，不在旁边再复制整段旁白。

### 2. 五种母版（每条选一种主模式，可插同 compatible 场景）
| 模板 | 主视觉 | 叙事路径 | 禁止 |
|---|---|---|---|
| mechanism 机制型 | 节点、路径、状态 | 请求→处理→响应→异常 | 随机粒子代替实际流向 |
| comparison 对比型 | 同尺度、双轨 A/B | 同输入→各自执行→差异→选择条件 | 不同条件或无单位的柱图 |
| code 代码型 | 真实代码、当前行、变量 | 输入→执行行→状态变更→输出 | 无关代码全量展示、虚构运行 |
| product 产品型 | 真 UI 或标注的复刻界面 | 痛点→操作→反馈→结果 | 模拟 UI 冒充真实录屏、只切卡片 |
| data 数据型 | 有单位轴、时间线、重点指标 | 问题→基线→变化→解释→结论 | 截断误导、未经验证的数据 |

### 3. 注意力导演（核心：选择性看不到）
MUST：每个时刻明确指定 focus target 与观众此刻要理解的内容。视线不是测量结果；这里的注意力是教学设计。
- 状态优先使用 hidden（完全隐藏）、context（必要上下文）、active（当前目标）、resolved（已经解释）；隐藏层不渲染或受真正不透明遮罩控制，不能仅把原本密密麻麻的画面调暗。必要位置关系保留低干扰轮廓。
- 因果顺序：目标先出现 → 输入/动作 → 状态变化 → 结果 → 视线转移。光束、路径、箭头和提示线必须实际关联对应元素，不画装饰性连接。
- 同一时刻只设一个主焦点；确有对比关系时可双焦点，其他内容静止或退场。保持元素 id 与空间关系稳定，避免观众重建地图。
- 镜头先建立整体位置，再放大局部，最后恢复整体。平移/缩放围绕锚点，文字不可被切掉或被光标、叠层、字幕覆盖。禁止无限漂移与无意义浮空 UI。
- 动画快，理解不快：切换可以 6–12 帧；简单信息停留 1–2 秒，复杂代码、图表和反例通常 2–4 秒或依实际朗读时长增加。规则默认值可调，但不得因赶拍降低可读性。

### 4. 视觉系统与设计 tokens
- 默认画布 1080×1920，30fps，30–45秒；参考 36s=1080 帧。另支持独立重排的 16:9、1:1，禁止把横屏直接裁切当竖屏。
- 默认主题 clean-light（米白/石墨）和 clean-dark（深石墨/浅字），产品母版可继承既有品牌色。一个主强调色，错误用红、成功用绿并同时提供图形/文字区别，勿单靠颜色。无需满屏科技 HUD、炫光及玻璃卡片。
- 1080px 宽参考字体：标题 80–100px、主信息 52–72px、标签 32–44px、代码至少 36px（实际手机检验）；优先 Noto Sans CJK SC 及等宽字体，确保中文字形、标点和代码可读。长文按语意拆行，字幕 1–2 行。避免可见文本掩码及裁切错误。
- 设计安全区以配置实现；9:16 初始内容保守边距 left 72/right 180/top 140/bottom 300（px），平台 UI 随版本变化，上传前实际预览再调整。背景可越界，重要文字、数据、操作点不得越界。
- 颜色、字重、字号、间距、圆角、阴影、线宽、焦点规则、动效参数全部集中到 theme tokens；不同母版视觉统一但场景构图独立。
- UI 的平移、尺度、遮罩、旋转须有叙事原因。默认平面/轻量 2.5D；3D 只在空间信息不可替代时启用。不要牺牲文字锐度换 motion blur。

### 5. 时间、声音与渲染
- 时间轴唯一真相：整数帧。fps 由 composition 配置决定；输入毫秒、秒、拍均统一转换到帧，例如 frame=round(seconds*fps)，拍 i 的绝对帧 round((startOffsetSec+i*60/BPM)*fps)，禁止逐拍累积四舍五入误差。
- 所有区间为 [startFrame,endFrame)，单层片段不重叠；显式声明转场重叠、音轨和覆盖层。总帧数由编译后时间轴导出，所有事件在范围内。多分辨率不得改变同一叙事的时间含义。
- 默认 120–150 BPM；120@30fps 每拍15帧。音乐跟动作走，而不是每拍强制切镜。因果声效与触发帧一致；旁白出现时压低音乐。旁白/真实录音优先，SFX 只用于点击、确认、数据抵达、异常/状态变化。不能掩盖有效信息。
- 音频资产带来源/许可。默认 48kHz 音频、可配置，最终 H.264 / AAC yuv420p MP4，CRF 18–20 作为默认质量参数；用 ffprobe 核实实际 codec、分辨率、fps、帧数和音轨。推荐整体响度约 -14 至 -16 LUFS-I、真峰值 ≤ -1 dBTP，按试听调整，不冒充平台硬性标准。

### 6. 工程结构（v0.1 可本地运行）
使用 Node.js、TypeScript strict、React、Remotion 官方 API、Zod 或等价运行时校验、SVG/CSS 静态样式。选择相互兼容且当前官方文档支持的版本，锁定依赖与 lockfile。禁止在渲染组件中使用 CSS transitions/keyframes、定时器驱动动画、未经 seed 的随机数、Date.now、实时网络取数。用 useCurrentFrame、useVideoConfig、interpolate（clamp）、spring 计算确定性画面；素材预处理及下载在渲染之前，由程序明确管理，离线可运行示例。许可需按所选版本核查。只做本地 CLI/Studio，v0.1 不引入 SaaS、云 GPU、付费 API、登录或数据库。

建议目录（文件模块可合并，不降低职责边界）：
- src/schema：VideoSpec、SceneSpec、Assets/Sources、验证；
- src/compiler：规范化、拍点编译、帧区间与层级、错误诊断；
- src/theme：tokens、字体、safe zone、纵横布局；
- src/engine：Root、Composition、SceneRegistry、Stage、Camera、AudioMixer；
- src/primitives：FocusMask、FlowPath、CodeDiff、Compare、UIAction、KineticText、BeatTimeline、DataViz 等；
- src/templates：mechanism/comparison/code/product/data；
- examples：可运行沙盒主题和本地许可素材；
- scripts：validate、preview、still、render、qa；tests：单测与烟测；docs：使用手册、样片录屏说明、模板扩展指南。

### 7. 数据契约（唯一内容入口；禁止每次修改引擎来换视频）
VideoSpec 至少：
- schemaVersion, id, language, topic, audience, keyQuestion, takeaway, template
- output:{width,height,fps,format}, themeId, targetDurationSec, bpm, beatOffsetSec, sources[], assets[], narration[], scenes[]
- source:{id,title,url,checkedAt,claimNote}; asset:{id,localPath,type,license,attribution,synthetic?}; narration:{id,text,startMs,endMs,audioAssetId?}
- 每个 SceneSpec：id、kind（与 registry 对应的判别联合类型）、purpose、durationFrames、transitionIn、focusIds、visibleLayers、elements（稳定 id）、actions、narrationIds、sourceIds、template-specialized props。
- action:{id,kind,targetId,atFrame,durationFrames,easing?,payload}; targetId 必须指向已存在元素；相对场景帧在编译时转全局。kind 通过判别联合限制 payload（移动需要坐标，状态切换需要 from/to 等）；所有矩形、相机目标、图表数值、代码行、音频范围有类型及校验。
- 支持不同主题、尺寸、字体、画面主题、源数据 JSON 不改 JSX 即可产出；同一输入+资产+固定环境应得到确定性关键帧。拒绝未知模板、重复 ID、未引用素材/来源、零/负时长、越界帧、意外重叠、非正常坐标、网络资产路径等，错误说明 scene/action ID。允许合法覆盖层/转场和无音乐无旁白模式。
- compile(spec) → Timeline（全局帧 Range、绝对 action、镜头/焦点、音频事件）；render 只读 Timeline。编辑器/AI 只提交合法数据，不在渲染期调用模型执行任意代码。
- 容许自动化 QA 发现粗略边界；图形/遮罩/真实文字碰撞需关键帧检查，不假称完全自动审美验证。

### 8. 核心组件行为
1. Stage/SafeArea：尺寸、背景、布局、内容安全区及调试覆盖。
2. Camera：有限边界缩放/平移、target rect 锚定、插值和镜头切换；不重复应用坐标变换，世界坐标转屏幕坐标有测试。
3. FocusMask：hidden 真隐藏、context 低干扰、active 强调、resolved 回归；支持两目标对照，避免伪造眼动数据。
4. FlowPath：SVG 路径进度、真实方向、节点激活、包到达后才能改变状态；不得穿无关节点或装饰性流动。
5. CodeDiff：Code Hike 或受控文本差异、高亮当前行、变量状态；执行示例安全本地验证或明确标注模拟；不执行来自输入的任意代码。
6. Compare：同一尺度/输入/时间轴，两者状态、明确单位及边界。
7. UIAction：可测试的 cursor/typing/click/scroll；点击后响应；真实 UI 截图或重建标识，不要求用户凭证。
8. KineticText：短句/术语逐次出现、稳定布局、中文不截断。
9. BeatTimeline/AudioMixer：可替换音轨、帧精确事件、ducking；静音输入可渲染；无外部付费调用。
10. DataViz：数据来源、单位、尺度、标注、条件动画；变化有前后状态并保留真实数据。

### 9. 36秒参考母版（不是硬性剧本）
- 0–2s/0–60帧：钩子和结果；2–6s/60–180：问题和上下文；
- 6–12s/180–360：核心输入与动作；12–20s/360–600：可视化处理机制；
- 20–26s/600–780：反例/条件变化；26–32s/780–960：真实证据；32–36s/960–1080：回扣结论。
每片均根据真实内容编排，不强制 36 秒、不强制发言速度；技术解释允许 45–60 秒。

### 10. 导演流程与验收门槛
每条真实生产视频：核验主题和证据 → 输出脚本+分镜（每镜目的、旁白、元素/焦点、动作、来源、帧区间）→ 至少3张关键帧静图（钩子/核心/结论）→ 5–8s 核心动效样片 → 预审通过后全片。用户只要草稿时不必做完整渲染；构建引擎的自动测试样例允许在同次任务中本地渲染以验收。

MUST PASS：
- npm/ pnpm install、typecheck、lint、unit test、validate 示例均通过；无假测试；
- 至少两个不同主模板、不同输入通过同一引擎渲染，五个模板均有最小合法 fixture 和可运行场景；两种主题，9:16 与 16:9 重排关键帧通过。
- 时间轴：duration 算术、fps/拍点、区间边界、重复/不存在 id、转场、focus 同时数量、路径触发顺序、非法 spec 拒绝；单独检查示例文字内容不越界。
- 渲染：3 张真正 PNG 关键帧 + 6 秒样片 + 1 条 30–45 秒主示例 MP4；ffprobe 验证真实输出；双渲染关键帧像素一致或解释编码差异。音画时序误差≤1帧（事件时间），手机尺寸/比例下读得清，手工检查3帧和样片。
- 检查素材授权、本地字体、来源、演示标签、敏感信息、无网络依赖；呈现真实条件、正确数值。
- 未通过的列出具体命令、输出、阻塞原因；禁止编造已通过、虚构评分或隐藏错误。

### 11. 参考（不照搬原视频、版权素材或 UI）
- https://www.youtube.com/watch?v=hQUjpbb75eY （ByteByteGo 快速原理表达）
- https://www.youtube.com/watch?v=Gjnup-PuquQ （Fireship 技术叙事）
- https://launchscene.app/v/remotion-remotion-edit-agent-made-videos （产品分镜参考）
- https://www.remotion.dev/templates/code-hike
- https://www.remotion.dev/docs/spring
- https://www.remotion.dev/docs/interpolate
- https://www.remotion.dev/docs/troubleshooting/css-animations
- https://www.remotion.dev/docs/captions/api
- https://ads.tiktok.com/business/en/creative-codes
