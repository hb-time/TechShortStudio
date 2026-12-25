# 制作过程记录｜TechShort 10s 品牌 Motion（1920×1080）

- 执行时间：2026-12-25T05:05:21.357Z
- 浏览器：Chromium 121.0.6167.57（Playwright）
- 输出：1920×1080 / 300 帧 / 10s / 36 条 SVG 轨道 / 1 字幕 / 4 音频事件
- 设计 lint：通过（0 诊断，覆盖 1 场景 / 4 元素 / 1 字幕）
- 评审来源：`review.json`（第三轮抽帧 + 运动审计 + 跟踪误差曲线）

## 实际 Studio 工序

1. 打开 brand 的 VideoSpec，确认编译与场景数量；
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
| 40 | 1.33 | 0.9653 | — |
| 120 | 4 | 0.9628 | — |
| 240 | 8 | 0.9586 | TechShort · 把技术讲清楚 |
| 290 | 9.67 | 0.9589 | — |

移动端（844×475）：字幕 17.6px；Measured at 844px width (phone landscape): the wordmark renders ~58px tall, the tagline ~18px, the caption 17.6px, and the card titles ~31px; all four mobile frames were inspected and the caption, tagline and cards are fully legible with no clipped glyphs.

## 五项评分（独立评审）

| 项 | 分数 | 依据 |
|---|---|---|
| 构图 | 9 | The 1920×1080 layout puts the halo and mark on the left optical centre while the wordmark, tagline, rule and VECTOR/MOTION cards stack on the right; the two-column balance holds at f240 and f290, and no title or card text is clipped. Deduction: at f240 the caption box touches the VECTOR card's bottom radius by about 2 px. |
| 视觉统一 | 9 | One mint/amber accent pair, one halo gradient and one card radius carry the whole 10s; the mark, orbit rings, wordmark and rule share stroke weights, and the cards no longer carry the 10.4px English sub-lines. |
| 叙事清晰度 | 8 | Draw → morph → letter stagger → tagline → rule reads as one build, and the closing caption states the brand promise. Deduction: the VECTOR/MOTION cards are still labels without a demonstration inside 10 seconds, so a cold viewer learns the name before the meaning. |
| 节奏 | 9 | Audio and motion align at f8 (click), f110 (send), f190 (success); letters stagger 150–206 in 6-frame steps, the tagline opens 210–238 and the rule draws 222–252, then the last 48 frames hold the finished lockup without extra movement. |
| 运动流畅度 | 8 | The mark morphs on a resampled path, the orbit rotates on one continuous track, and the camera follows the mark at 1.06 with no audit flags (no scene jump, no subject exit). Deduction: the morph resample warning means the diamond corners can soften for a few frames. |

## 已知问题（不隐藏）

- Frame 240: the caption box touches the VECTOR card's bottom radius by ~2 px.
- The morph resample warning can soften the diamond corners for a few frames.
- Role cards are labels only; the 10s cut has no room to demonstrate them.

## 检查清单（58 项全部通过）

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
- stagger created 9 editable tracks
- each child starts on its own frame
- one undo removes every stagger track
- playhead is exactly frame 240
- Player is deterministic after reverse scrubbing (820×463, mean 0.000, max 0)
- Player exports at native 1920×1080
- keyframe still 40 rendered ()
- keyframe still 180 rendered ()
- keyframe still 290 rendered ()
- job accepted: out/motion-brand-queue.png
- queue still rendered ()
- job accepted: out/motion-brand-queue-2.png
- second queue still rendered
- queue stills are deterministic
- CLI still rendered ()
- queue and CLI decode identically
- Player vs queue: 1.40% changed, mean 3.99
- job accepted: out/motion-brand-film.mp4
- full MP4 rendered ()
- full MP4 is H.264 1920×1080
- full MP4 has 300 frames
- full MP4 duration matches the timeline
- full MP4 has AAC 48kHz audio
- full MP4 loudness was measured
- reviewed 4 delivered frames
- frame 40 matches the spec (SSIM 0.9653)
- frame 120 matches the spec (SSIM 0.9628)
- frame 240 matches the spec (SSIM 0.9586)
- frame 290 matches the spec (SSIM 0.9589)
- caption renders 17.6px at 375px width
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

- Player 反序 seek 复截图：820×463，mean 0.000，max 0
- Player vs queue：1.40% changed，mean 3.99
- queue vs CLI：解码像素哈希一致；queue 两次 still 哈希一致
- MP4：h264 1920×1080 / 300 帧 / 10s / aac 48000Hz / 响度 -15 LUFS / 真峰 -1.5
