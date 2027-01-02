# 制作过程记录｜纯 SVG 30s 技术讲解（1080×1920）

- 执行时间：2026-12-25T05:03:33.386Z
- 浏览器：Chromium 121.0.6167.57（Playwright）
- 输出：1080×1920 / 900 帧 / 30s / 39 条 SVG 轨道 / 10 字幕 / 5 音频事件
- 设计 lint：通过（0 诊断，覆盖 3 场景 / 15 元素 / 10 字幕）
- 评审来源：`review.json`（第三轮抽帧 + 运动审计 + 跟踪误差曲线）

## 实际 Studio 工序

1. 打开 technical 的 VideoSpec，确认编译与场景数量；
2. 时间轴定位编辑帧，选中舞台与 SVG 节点；
3. Inspector 新增 anchorX 关键帧，Curve lane 修改 x2；
4. Presets 面板应用「强调回弹」，再 Ctrl+Z 整组撤销；
5. 选中组节点，Inspector Stagger 面板应用交错，校验逐节点起始帧，再 Ctrl+Z 整组撤销；
6. Save As → reload → 重新打开，确认轨道与曲线保留；
7. 播放头精确 seek，截取 Player 画面并反序 seek 校验确定性；
8. CLI 渲染关键帧截图，queue 两次 still 与 CLI still 像素对照；
9. queue 渲染全片 H.264/AAC MP4，ffprobe 校验帧数、时长、音频与响度；
10. 从交付 MP4 抽取评审帧做 SSIM + 移动端检查图，人工写 review.json，E2E 校验分数与证据帧。

## 评审帧（来自交付 MP4）

| 帧 | 秒 | SSIM（MP4 vs spec） | 字幕 |
|---|---|---|---|
| 60 | 2 | 0.9811 | 描边先画出轮廓 |
| 190 | 6.33 | 0.9823 | 颜色与曲线一起收束成 Logo |
| 420 | 14 | 0.9705 | 芯片与路由器逐个响应 |
| 620 | 20.67 | 0.9748 | 多层图形分组后独立运动 |
| 860 | 28.67 | 0.9765 | 从路径到系统：同一份 VideoSpec 可重开继续编辑 |

移动端（375×667）：字幕 13.9px；Measured at 375px width (9:16): captions render 13.9px with at most two lines, scene titles ~21px, node titles 13.9px and status pills ~9.4px. All five mobile frames were inspected; no caption or title glyph is clipped, and device cards no longer sit under the caption band.

## 五项评分（独立评审）

| 项 | 分数 | 依据 |
|---|---|---|
| 构图 | 9 | Frames 60/190 keep the mark centred while it draws and morphs; the wordmark now appears at f190 after the morph ends, so the big shape no longer crosses type. The lower band strip moved 60 px down, so the #1 GROUP card no longer touches it, and the device cards were raised clear of the caption band. Deduction: the network scene still uses 240–280px cards, so its density is higher than the logo and composite scenes. |
| 视觉统一 | 8 | All three scenes keep the same palette, card radius, caption box and stroke weights at 9:16; the network cards now match the other scenes' title-only layout. Deduction: the network scene still uses 240–280px cards, so its information density is slightly higher than the logo and composite scenes. |
| 叙事清晰度 | 9 | Captions name the mechanism in order (draw outline, close into the logo, chip and router respond, groups animate, outro returns to one editable VideoSpec), and the dashed path plus signal dot follow the same route the captions describe. |
| 节奏 | 8 | Three scenes of 300/300/326 frames with fade and slide transitions; the logo close-up settles before the network cut, and the outro holds the composite. Deduction: the three scenes are near-equal in length and the logo draw-to-morph pause is short. |
| 运动流畅度 | 8 | The 16.7% zoom pop at the fade seam is gone (logo exits at 1:1, network starts at 1:1), group opacity renders correctly, and the corrected evaluated-bounds audit of the 1.9× close-up now measures max 2.38 px anchor error (mean 1.0 px), down from the earlier 74.5–88 px measurement artifact. The designed release back to 1.0 peaks at 2.3%/frame and starts from zero velocity. Deduction: residual 2.38 px tracking error and the morph resample warning. |

## 已知问题（不隐藏）

- The designed 1.9×→1.0 release peaks at 2.3% zoom/frame (audited, velocity starts at 0).
- Network status pills render ~9.4px at 375px; captions carry the meaning.
- The mark's estimated bounds touch the caption band by 5 px at frame 190.
- The network scene remains denser than the other two scenes.

## 检查清单（59 项全部通过）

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
- stagger created 3 editable tracks
- each child starts on its own frame
- one undo removes every stagger track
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
- frame 190 matches the spec (SSIM 0.9823)
- frame 420 matches the spec (SSIM 0.9705)
- frame 620 matches the spec (SSIM 0.9748)
- frame 860 matches the spec (SSIM 0.9765)
- caption renders 13.9px at 375px width
- human review record exists (review.json)
- composition scored 9 (>=8)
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
