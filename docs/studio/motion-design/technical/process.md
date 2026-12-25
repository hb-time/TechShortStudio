# 制作过程记录｜纯 SVG 30s 技术讲解（1080×1920）

- 执行时间：2026-12-25T03:56:57.318Z
- 浏览器：Chromium 121.0.6167.57（Playwright）
- 输出：1080×1920 / 900 帧 / 30s / 39 条 SVG 轨道 / 10 字幕 / 5 音频事件
- 设计 lint：通过（0 诊断，覆盖 3 场景 / 15 元素 / 10 字幕）
- 评审来源：`review.json`（第二轮独立复审，人工逐帧观察 + 运动审计），评审帧直接从交付 MP4 抽取

## 实际 Studio 工序

1. 打开 technical 的 VideoSpec，确认编译与场景数量；
2. 时间轴定位编辑帧，选中舞台与该场景的 SVG 节点；
3. Inspector 新增 anchorX 关键帧，Curve lane 修改 x2；
4. Save As → reload → 重新打开，确认轨道与曲线保留；
5. Presets 面板应用「强调回弹」，确认 scaleX/scaleY 可编辑关键帧，再 Ctrl+Z 整组撤销；
6. 播放头精确 seek，截取 Player 画面并反序 seek 校验确定性；
7. CLI 渲染关键帧截图，queue 两次 still 与 CLI still 像素对照；
8. queue 渲染全片 H.264/AAC MP4，ffprobe 校验帧数、时长、音频与响度；
9. 从交付 MP4 抽取评审帧，与同帧 spec still 做 SSIM，并输出移动端检查图；
10. 人工逐帧检查写入 review.json；E2E 读取该文件并校验分数与证据帧。

## 评审帧（来自交付 MP4）

| 帧 | 秒 | SSIM（MP4 vs spec） | 字幕 |
|---|---|---|---|
| 60 | 2 | 0.9811 | 描边先画出轮廓 |
| 190 | 6.33 | 0.9837 | 颜色与曲线一起收束成 Logo |
| 420 | 14 | 0.9705 | 芯片与路由器逐个响应 |
| 620 | 20.67 | 0.9746 | 多层图形分组后独立运动 |
| 860 | 28.67 | 0.9761 | 从路径到系统：同一份 VideoSpec 可重开继续编辑 |

移动端（375×667）：字幕 13.9px；Measured at 375px width (9:16): captions render 13.9px with at most two lines, scene titles ~21px, node titles 13.9px and status pills ~9.4px. All five mobile frames were inspected; no caption or title glyph is clipped, and device cards no longer sit under the caption band.

## 五项评分（第二轮独立评审）

| 项 | 分数 | 依据 |
|---|---|---|
| 构图 | 8 | Frames 60/190 keep the mark centred while it draws and morphs; 420 shows the network row with raised device cards, and 620/860 keep the composite group on axis. The node sub-lines were removed so no 10.4px text is used for meaning, and the device row no longer reaches the caption band. Deduction: at 860 the translucent group band still crosses the '#1 GROUP' card's lower edge. |
| 视觉统一 | 8 | All three scenes keep the same palette, card radius, caption box and stroke weights at 9:16; the network cards now match the other scenes' title-only layout. Deduction: the network scene still uses 240–280px cards, so its information density is slightly higher than the logo and composite scenes. |
| 叙事清晰度 | 9 | Captions name the mechanism in order (draw outline, close into the logo, chip and router respond, groups animate, outro returns to one editable VideoSpec), and the dashed path plus signal dot follow the same route the captions describe. |
| 节奏 | 8 | Three scenes of 300/300/326 frames with fade and slide transitions; the logo close-up settles before the network cut, and the outro holds the composite. Deduction: the three scenes are near-equal in length and the logo draw-to-morph pause is short. |
| 运动流畅度 | 8 | The 16.7% zoom pop at the fade seam is gone (logo exits at 1:1, network starts at 1:1), group opacity now renders correctly, and the network scene runs at 1.12 with device cards cleared of the caption band. Deduction: the 1.9× close-up drifts up to 28 px/frame while following the morphing mark, and the 1.0× pull-back moves 39.6 px/frame at f231; the morph also emits a resample warning. |

## 已知问题（不隐藏）

- Frame 860: the group band crosses the '#1 GROUP' card's lower edge (overlap, not crop).
- The 1.9× logo close-up drifts up to 28 px/frame while following the morphing mark.
- Network status pills render ~9.4px at 375px; they are state cues, the captions carry the meaning.
- The mark's estimated bounds touch the caption band by 5 px at frame 190.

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
- Player is deterministic after reverse scrubbing (284×503, mean 0.000, max 0)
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
- Player vs queue: 1.48% changed, mean 4.09
- job accepted: out/motion-technical-film.mp4
- full MP4 rendered ()
- full MP4 is H.264 1080×1920
- full MP4 has 900 frames
- full MP4 duration matches the timeline
- full MP4 has AAC 48kHz audio
- full MP4 loudness was measured
- reviewed 5 delivered frames
- frame 60 matches the spec (SSIM 0.9811)
- frame 190 matches the spec (SSIM 0.9837)
- frame 420 matches the spec (SSIM 0.9705)
- frame 620 matches the spec (SSIM 0.9746)
- frame 860 matches the spec (SSIM 0.9761)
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

- Player 反序 seek 复截图：284×503，mean 0.000，max 0
- Player vs queue：1.48% changed，mean 4.09
- queue vs CLI：解码像素哈希一致；queue 两次 still 哈希一致
- MP4：h264 1080×1920 / 900 帧 / 30s / aac 48000Hz / 响度 -15.2 LUFS / 真峰 -1.1
