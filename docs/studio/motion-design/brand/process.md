# 制作过程记录｜TechShort 10s 品牌 Motion

- 执行时间：2026-12-24T16:43:54.909Z
- 浏览器：Chromium 121.0.6167.57（Playwright）
- 时间轴：300 帧 / 10s / 1 场景 / 1 条字幕 / 4 个音频事件 / 36 条 SVG 轨道
- 设计 lint：通过（0 诊断，覆盖 1 场景 / 4 元素 / 1 字幕）
- 评审记录来源：`review.json`（人工逐帧观察，非 E2E 常量）；评审帧直接从交付 MP4 抽取

## 实际 Studio 工序

1. 打开 brand 的 VideoSpec 项目，确认编译与场景数量；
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
| 40 | 1.33 | 0.9645 | — |
| 150 | 5 | 0.9651 | — |
| 260 | 8.67 | 0.966 | TechShort · 把技术讲清楚 |
| 290 | 9.67 | 0.9661 | — |

移动端：375px 宽时字幕 13.9px；At 375px the wordmark renders about 64px tall, the tagline about 16px, and the closing caption 13.9px; card titles render 13.9px and their sub-labels 10.4px, both fully visible after the height fix. The two role cards keep a 12px gap at 375px and never touch the frame edge.

## 五项评分（人工评审，依据写入 review.json）

| 项 | 分数 | 依据 |
|---|---|---|
| 构图 | 9 | The mark sits on the optical centre of the halo at every sampled frame, the wordmark and tagline share one baseline system at frames 260/290, and the two role cards sit in a single row with equal gaps. After raising the cards to 124px their subtitles ('paths · masks', 'frame-driven') render fully instead of being clipped at the card edge. |
| 视觉统一 | 9 | One accent pair (mint mark, amber inner diamond), one halo gradient, one card radius and one type scale carry the whole 10s piece; the orbit rings, wordmark and rule all use the same stroke weights, so nothing looks borrowed from a different system. |
| 叙事清晰度 | 8 | Draw → morph → stagger → wordmark reads as one build with a single closing caption, and the VECTOR/MOTION cards state the two halves of the tool. Deduction: the 10s limit leaves the role cards labelled but unexplained, so a cold viewer learns the name before the meaning. |
| 节奏 | 9 | Audio and motion align at 8 (click), 110 (send), 190 (success); letter stagger runs 150→206 in 6-frame steps, the tagline opens at 210–238 and the rule draws 222–252, then the last 40 frames hold the finished lockup instead of moving again. |
| 运动流畅度 | 8 | The mark morphs along a resampled path, the orbit group rotates on one continuous track, and every entrance uses explicit bezier curves; the camera follows the mark at 1.08 so the halo drifts with the subject instead of jumping. Deduction: the morph resample can soften the diamond corners for a few frames. |

## 已知问题（不隐藏）

- Card sub-labels are 10.4px at 375px, readable but visually secondary.
- The morph resample warning means the diamond corners can soften for a few frames.
- Role cards are labelled but not demonstrated within 10 seconds.

## 检查清单（55 项全部通过）

- brand compiles
- brand passes design lint (1 scenes / 4 elements)
- brand has 1 caption events
- brand has 4 audio events
- Studio shows every scene
- Canvas exposes the camera viewfinder
- Studio added an anchorX property track through the Inspector
- the new keyframe opens the Curve lane
- reopened work kept the Studio property track
- reopened work kept the Studio curve
- motion preset added editable scaleX/scaleY tracks
- preset keyframes keep explicit overshoot curves
- one undo removes the whole preset in a single step
- playhead is exactly frame 150
- Player is deterministic after reverse scrubbing (284×503, mean 0.000, max 0)
- Player exports at native 1080×1920
- keyframe still 60 rendered ()
- keyframe still 150 rendered ()
- keyframe still 260 rendered ()
- job accepted: out/motion-brand-queue.png
- queue still rendered ()
- job accepted: out/motion-brand-queue-2.png
- second queue still rendered
- queue stills are deterministic
- CLI still rendered ()
- queue and CLI decode identically
- Player vs queue: 0.61% changed, mean 0.80
- job accepted: out/motion-brand-film.mp4
- full MP4 rendered ()
- full MP4 is H.264 1080×1920
- full MP4 has 300 frames
- full MP4 duration matches the timeline
- full MP4 has AAC 48kHz audio
- full MP4 loudness was measured
- reviewed 4 delivered frames
- frame 40 matches the spec (SSIM 0.9645)
- frame 150 matches the spec (SSIM 0.9651)
- frame 260 matches the spec (SSIM 0.9660)
- frame 290 matches the spec (SSIM 0.9661)
- caption renders 13.9px at 375px width
- human review record exists (review.json)
- composition scored 9 (>=8)
- composition score cites frame evidence
- visualUnity scored 9 (>=8)
- visualUnity score cites frame evidence
- narrativeClarity scored 8 (>=8)
- narrativeClarity score cites frame evidence
- rhythm scored 9 (>=8)
- rhythm score cites frame evidence
- motionSmoothness scored 8 (>=8)
- motionSmoothness score cites frame evidence
- review.json scores the same frames that were extracted from the MP4
- mobile readability observation recorded
- no unexpected console warnings/errors (0)
- no uncaught page errors

## 同帧数据

- Player 反序 seek 复截图：284×503，mean 0.000，max 0（阈值 mean<0.05、max≤3）
- Player vs queue（1080×1920）：0.61% changed，mean 0.80
- queue vs CLI：解码像素哈希一致；queue 两次 still 哈希一致
- MP4：h264 1080×1920 / 300 帧 / 10s / aac 48000Hz / 响度 -15 LUFS / 真峰 -1.5
