# 制作过程记录｜纯 SVG 30s 技术讲解

- 执行时间：2026-12-24T14:57:59.612Z
- 浏览器：Chromium 121.0.6167.57（Playwright）
- 时间轴：900 帧 / 30s / 3 场景 / 10 条字幕 / 5 个音频事件 / 39 条 SVG 轨道
- 设计 lint：通过（0 诊断，覆盖 3 场景 / 15 元素 / 10 字幕）

## 实际 Studio 工序

1. 打开 technical 的 VideoSpec 项目，确认编译与场景数量；
2. 时间轴适配后定位到编辑帧，选中舞台与 SVG 节点；
3. 在 Inspector 新增 anchorX 关键帧，单选后进入 Curve lane 修改 x2；
4. Save As 到 studio/projects，reload 后重新打开，确认轨道与曲线仍在；
5. 在 Presets 面板应用「强调回弹」运动预设，确认生成 scaleX/scaleY 可编辑关键帧，再一次撤销回到应用前；
6. 播放头精确 seek 后截取 Player 原生 1080×1920 画面，反序 seek 校验确定性；
7. 渲染三张 CLI 关键帧截图，queue 两次 still 与 CLI still 做像素对照；
8. queue 渲染全片 H.264/AAC MP4，ffprobe 校验帧数、时长、音频与响度。

## 检查清单（36 项全部通过）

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
- Player is deterministic after reverse scrubbing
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
- Player vs queue: 2.15% changed, mean 5.75
- job accepted: out/motion-technical-film.mp4
- full MP4 rendered ()
- full MP4 is H.264 1080×1920
- full MP4 has 900 frames
- full MP4 duration matches the timeline
- full MP4 has AAC 48kHz audio
- full MP4 loudness was measured
- no unexpected console warnings/errors (0)
- no uncaught page errors
