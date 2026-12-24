# 制作过程记录｜BreezeKeys 15s 产品宣传

- 执行时间：2026-12-24T16:39:41.284Z
- 浏览器：Chromium 121.0.6167.57（Playwright）
- 时间轴：450 帧 / 15s / 1 场景 / 5 条字幕 / 6 个音频事件 / 20 条 SVG 轨道
- 设计 lint：通过（0 诊断，覆盖 1 场景 / 2 元素 / 5 字幕）
- 评审记录来源：`review.json`（人工逐帧观察，非 E2E 常量）；评审帧直接从交付 MP4 抽取

## 实际 Studio 工序

1. 打开 product 的 VideoSpec 项目，确认编译与场景数量；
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
| 40 | 1.33 | 0.9695 | 一次按键，先进入键盘主控 |
| 180 | 6 | 0.9748 | — |
| 330 | 11 | 0.9735 | 目标设备收到输入并确认 |
| 420 | 14 | 0.9733 | BREEZE KEYS · 让输入路径可见 |

移动端：375px 宽时字幕 13.9px；Reviewed every sampled frame at 375px width (scale 0.347). Boxed captions render 13.9px and stay inside the cover-safe caption box; node titles render 13.9px and node sub-labels 10.4px (e.g. '本地路由 · 低延迟 10.4px' is secondary and legible only at close distance). At frame 420 the target panel reaches x≈20..355 of 375, so 'incoming' stays readable but has little side margin.

## 五项评分（人工评审，依据写入 review.json）

| 项 | 分数 | 依据 |
|---|---|---|
| 构图 | 8 | Frames 40/180/330 hold one anchor each (keyboard → chip → target UI) with the camera centred on it; the Wi-Fi card is hidden until frame 132 so the hook has a single focus. Deduction: at frame 420 the ESP32 card peeks out below the target-device panel, adding a residual shape under the CTA. |
| 视觉统一 | 9 | All four sampled frames share the same clean-dark teal surface, one amber accent (active key, ESP32 stroke, signal dot) and identical pill chrome; captions use the same boxed token style, so the 15s film reads as one system. |
| 叙事清晰度 | 9 | Captions advance the chain key press → ESP32 encodes → Wi-Fi routes → target confirms, and the signal dot travels the same path in that order; the target panel shows '输入事件 / BREEZE 01 / 状态 已确认' so the result is observable rather than narrated. |
| 节奏 | 8 | Camera steps last 82/84/80/84 frames with distinct payoffs (key click 36, send 128, route 196, arrive 306, success 350); the target UI holds for 90 frames before the CTA, giving a pause instead of continuous motion. Deduction: the second and third stations are similar in duration, so the middle feels evenly paced. |
| 运动流畅度 | 8 | The first camera step now uses the snap bezier so the keyboard focus settles before the caption's midpoint; signal progress is one continuous path motion with easing rather than per-frame hops. Deduction: around frame 200 the signal dot crosses the Wi-Fi subtitle for a few frames. |

## 已知问题（不隐藏）

- Frame 420: ESP32 card remains partly visible below the target-device panel.
- Frame ~200: the travelling signal dot briefly crosses the Wi-Fi subtitle text.
- Middle stations (chip/router) use near-equal durations, so the 6–11s stretch feels evenly paced.

## 检查清单（55 项全部通过）

- product compiles
- product passes design lint (1 scenes / 2 elements)
- product has 5 caption events
- product has 6 audio events
- Studio shows every scene
- Canvas exposes the camera viewfinder
- Studio added an anchorX property track through the Inspector
- the new keyframe opens the Curve lane
- reopened work kept the Studio property track
- reopened work kept the Studio curve
- motion preset added editable scaleX/scaleY tracks
- preset keyframes keep explicit overshoot curves
- one undo removes the whole preset in a single step
- playhead is exactly frame 120
- Player is deterministic after reverse scrubbing (284×503, mean 0.000, max 0)
- Player exports at native 1080×1920
- keyframe still 60 rendered ()
- keyframe still 180 rendered ()
- keyframe still 330 rendered ()
- job accepted: out/motion-product-queue.png
- queue still rendered ()
- job accepted: out/motion-product-queue-2.png
- second queue still rendered
- queue stills are deterministic
- CLI still rendered ()
- queue and CLI decode identically
- Player vs queue: 0.89% changed, mean 2.24
- job accepted: out/motion-product-film.mp4
- full MP4 rendered ()
- full MP4 is H.264 1080×1920
- full MP4 has 450 frames
- full MP4 duration matches the timeline
- full MP4 has AAC 48kHz audio
- full MP4 loudness was measured
- reviewed 4 delivered frames
- frame 40 matches the spec (SSIM 0.9695)
- frame 180 matches the spec (SSIM 0.9748)
- frame 330 matches the spec (SSIM 0.9735)
- frame 420 matches the spec (SSIM 0.9733)
- caption renders 13.9px at 375px width
- human review record exists (review.json)
- composition scored 8 (>=8)
- composition score cites frame evidence
- visualUnity scored 9 (>=8)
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

- Player 反序 seek 复截图：284×503，mean 0.000，max 0（阈值 mean<0.05、max≤3）
- Player vs queue（1080×1920）：0.89% changed，mean 2.24
- queue vs CLI：解码像素哈希一致；queue 两次 still 哈希一致
- MP4：h264 1080×1920 / 450 帧 / 15s / aac 48000Hz / 响度 -15.1 LUFS / 真峰 -1
