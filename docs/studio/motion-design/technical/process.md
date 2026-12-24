# 制作过程记录｜纯 SVG 30s 技术讲解

- 执行时间：2026-12-24T16:42:06.767Z
- 浏览器：Chromium 121.0.6167.57（Playwright）
- 时间轴：900 帧 / 30s / 3 场景 / 10 条字幕 / 5 个音频事件 / 39 条 SVG 轨道
- 设计 lint：通过（0 诊断，覆盖 3 场景 / 15 元素 / 10 字幕）
- 评审记录来源：`review.json`（人工逐帧观察，非 E2E 常量）；评审帧直接从交付 MP4 抽取

## 实际 Studio 工序

1. 打开 technical 的 VideoSpec 项目，确认编译与场景数量；
2. 时间轴适配后定位到编辑帧，选中舞台与 SVG 节点；
3. 在 Inspector 新增 anchorX 关键帧，单选后进入 Curve lane 修改 x2；
4. Save As 到 studio/projects，reload 后重新打开，确认轨道与曲线仍在；
5. Presets 面板应用「强调回弹」，确认生成 scaleX/scaleY 可编辑关键帧，再一次撤销整组回退；
6. 播放头精确 seek 后截取 Player 画面，反序 seek 校验确定性；
7. 渲染三张 CLI 关键帧截图，queue 两次 still 与 CLI still 做像素对照；
8. queue 渲染全片 H.264/AAC MP4，ffprobe 校验帧数、时长、音频与响度；
9. 从交付 MP4 抽取评审帧并与同帧 spec still 做 SSIM 对照，同时输出 375px 宽的移动端检查图；
10. 人工逐帧检查，把评分依据写入 review.json；E2E 读取该文件并校验分数与证据帧。

## 评审帧（来自交付 MP4）

| 帧 | 秒 | SSIM（MP4 vs spec） | 字幕 |
|---|---|---|---|
| 60 | 2 | 0.981 | 描边先画出轮廓 |
| 180 | 6 | 0.9833 | 颜色与曲线一起收束成 Logo |
| 420 | 14 | 0.9697 | 芯片与路由器逐个响应 |
| 620 | 20.67 | 0.9744 | 多层图形分组后独立运动 |
| 860 | 28.67 | 0.9767 | 从路径到系统：同一份 VideoSpec 可重开继续编辑 |

移动端：375px 宽时字幕 13.9px；At 375px width, captions render 13.9px and wrap to at most two lines inside the boxed caption area; scene titles render about 21px. Node titles are 13.9px while node sub-labels fall to 10.4px, which is the reason the network scene is scored 8 for unity rather than 9. All sampled frames keep the main subject clear of the caption band.

## 五项评分（人工评审，依据写入 review.json）

| 项 | 分数 | 依据 |
|---|---|---|
| 构图 | 8 | Frames 60/180 show the mark being drawn and morphed at a stable centre; frames 420/620/860 keep the network and composite groups on the same axes. After widening the router card and shortening the device titles to A/B/C, the router title and '转发中' pill no longer overlap, and the network caption sits clear below the device row. Deduction: at frame 860 a translucent group band crosses the lower half of the '#1 GROUP' label card. |
| 视觉统一 | 8 | Three scenes share one palette, one card radius and one caption box style, and the 30s cut never changes type scale. Deduction: the network scene uses 240–280px cards with 10.4px sub-labels that sit below the 13.9px caption scale, so the same information hierarchy looks slightly denser than the other two scenes. |
| 叙事清晰度 | 9 | Captions name the mechanism in order: stroke draws the outline, colours and curves close into the logo, chip and router respond one by one, groups animate independently, and the outro ties it back to one editable VideoSpec; the signal path is on the same rails the captions describe. |
| 节奏 | 8 | The 30s cut uses three scenes of 300/300/326 frames with 12–14 frame transitions and captions on distinct beats rather than every 15 frames; the 100→180 morph, 420 network response and 860 outro each get a hold. Deduction: the logo scene's draw and morph are back-to-back, shortening its pause. |
| 运动流畅度 | 8 | Morph runs on a resampled path so the outline never jumps, group and mask tracks now inherit group opacity correctly, and the network scene stays at a 1:1 camera (1.0/1.0) so the device row never slides under the caption band, while the logo and composite scenes keep gentle 1.12 zoom steps. Deduction: the morph emits a resample warning because the two path command sets differ, which can soften corners mid-transition. |

## 已知问题（不隐藏）

- Frame 860: the group band crosses the '#1 GROUP' label card, partially covering the 'nodes' subtitle.
- Device titles are shortened to A/B/C so the status pill fits; the full names live in the caption.
- Network scene node sub-labels are 10.4px at 375px, below the 13.9px caption scale.
- The network scene runs at 1:1 camera zoom; the dashed path and signal dot carry the focus instead.

## 检查清单（56 项全部通过）

- technical compiles
- technical passes design lint (3 scenes / 15 elements)
- technical has 10 caption events
- technical has 5 audio events
- Studio shows every scene
- Canvas exposes the camera viewfinder
- Studio added an anchorX property track through the Inspector
- the new keyframe opens the Curve lane
- reopened work kept the Studio property track
- reopened work kept the Studio curve
- motion preset added editable scaleX/scaleY tracks
- preset keyframes keep explicit overshoot curves
- one undo removes the whole preset in a single step
- playhead is exactly frame 420
- Player is deterministic after reverse scrubbing (284×503, mean 0.014, max 3)
- Player exports at native 1080×1920
- keyframe still 100 rendered ()
- keyframe still 420 rendered ()
- keyframe still 760 rendered ()
- job accepted: out/motion-technical-queue.png
- queue still rendered ()
- job accepted: out/motion-technical-queue-2.png
- second queue still rendered
- queue stills are deterministic
- CLI still rendered ()
- queue and CLI decode identically
- Player vs queue: 1.47% changed, mean 3.64
- job accepted: out/motion-technical-film.mp4
- full MP4 rendered ()
- full MP4 is H.264 1080×1920
- full MP4 has 900 frames
- full MP4 duration matches the timeline
- full MP4 has AAC 48kHz audio
- full MP4 loudness was measured
- reviewed 5 delivered frames
- frame 60 matches the spec (SSIM 0.9810)
- frame 180 matches the spec (SSIM 0.9833)
- frame 420 matches the spec (SSIM 0.9697)
- frame 620 matches the spec (SSIM 0.9744)
- frame 860 matches the spec (SSIM 0.9767)
- caption renders 13.9px at 375px width
- human review record exists (review.json)
- composition scored 8 (>=8)
- composition score cites frame evidence
- visualUnity scored 8 (>=8)
- visualUnity score cites frame evidence
- narrativeClarity scored 9 (>=8)
- narrativeClarity score cites frame evidence
- rhythm scored 8 (>=8)
- rhythm score cites frame evidence
- motionSmoothness scored 8 (>=8)
- motionSmoothness score cites frame evidence
- review.json scores the same frames that were extracted from the MP4
- mobile readability observation recorded
- no unexpected console warnings/errors (0)
- no uncaught page errors

## 同帧数据

- Player 反序 seek 复截图：284×503，mean 0.014，max 3（阈值 mean<0.05、max≤3）
- Player vs queue（1080×1920）：1.47% changed，mean 3.64
- queue vs CLI：解码像素哈希一致；queue 两次 still 哈希一致
- MP4：h264 1080×1920 / 900 帧 / 30s / aac 48000Hz / 响度 -15.2 LUFS / 真峰 -1.1
