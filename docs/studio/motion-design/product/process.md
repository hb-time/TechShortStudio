# 制作过程记录｜BreezeKeys 15s 产品宣传（1920×1080）

- 执行时间：2026-12-25T03:54:43.535Z
- 浏览器：Chromium 121.0.6167.57（Playwright）
- 输出：1920×1080 / 450 帧 / 15s / 19 条 SVG 轨道 / 6 字幕 / 6 音频事件
- 设计 lint：通过（0 诊断，覆盖 1 场景 / 5 元素 / 6 字幕）
- 评审来源：`review.json`（第二轮独立复审，人工逐帧观察 + 运动审计），评审帧直接从交付 MP4 抽取

## 实际 Studio 工序

1. 打开 product 的 VideoSpec，确认编译与场景数量；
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
| 40 | 1.33 | 0.9621 | BREEZE KEYS · 一次输入，只发送给选中的设备 |
| 130 | 4.33 | 0.9627 | ESP32 把按键编码成 HID 报文 |
| 280 | 9.33 | 0.9638 | 选中 Device B，只向它发送 HID 输入 |
| 360 | 12 | 0.9613 | Device B 已接收；A / C 没有收到输入 |
| 430 | 14.33 | 0.9608 | BREEZE KEYS · 一次输入，一个目标 |

移动端（844×475）：字幕 17.6px；Measured at 844px width (phone landscape): captions render 17.6px, node titles ~31px, status pills ~21px, and the HID panel rows stay readable. All five mobile frames were inspected: no caption or title glyph is clipped; the only edge touch is the caption box over the keyboard outline at f130.

## 五项评分（第二轮独立评审）

| 项 | 分数 | 依据 |
|---|---|---|
| 构图 | 8 | The 1920×1080 recomposition stages one anchor per beat: keyboard at f40, ESP32 at f130, the target row plus selection ring at f280, and the HID panel plus Device B at f360/430. The caption band sits below the device row at f280/360/430 (motion audit: zero caption overlaps). Deductions: at f130 the caption box clips the keyboard's rounded outline by roughly 10 px, and at f360 the keyboard is partly outside the frame as context. |
| 视觉统一 | 9 | All five sampled frames share one clean-dark surface, a single amber accent for input, the same pill/card chrome for ESP32 and Wi-Fi, and identical node-card styling for Device A/B/C; the HID panel uses the same app chrome as other product demos. |
| 叙事清晰度 | 9 | Captions now state the real behaviour: one HID input goes to the selected Device B while A and C stay on 待机, and the HID panel repeats target/packet/已送达. There is no broadcast implication; the signal path terminates on B and the focus moves to B plus the panel at f330. |
| 节奏 | 8 | Steps run 78/78/80/84 frames with distinct payoffs (key click f32, encode f104, target list f182, selection f236, delivery f336, CTA f398); the last 54 frames hold the result. Deduction: the middle two steps use the same glide curve, so the 4–9s section is evenly paced. |
| 运动流畅度 | 8 | Motion audit reports max pan 11.1 px/frame at 1920 wide and max zoom step 0.6%/frame, with no scene jumps or subject exits; the signal dot follows one path with easing and the selection ring uses an overshoot preset. Deduction: the signal dot starts before the Wi-Fi card finishes revealing (f96 vs f104–128), so early progress briefly follows a not-yet-visible endpoint. |

## 已知问题（不隐藏）

- Frame 130: the caption band clips the keyboard's bottom-right rounded outline by ~10 px.
- Frames 360/430: the keyboard is partly outside the frame as context while the target row is active.
- Signal dot starts at f96, a few frames before the Wi-Fi card finishes revealing (f104–128).
- The two middle camera steps share one glide curve, so the pacing is even from 4–9s.

## 检查清单（57 项全部通过）

- product compiles
- product passes design lint (1 scenes / 5 elements)
- product has 6 caption events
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
- playhead is exactly frame 280
- Player is deterministic after reverse scrubbing (820×463, mean 0.000, max 0)
- Player exports at native 1920×1080
- keyframe still 40 rendered ()
- keyframe still 130 rendered ()
- keyframe still 280 rendered ()
- keyframe still 360 rendered ()
- job accepted: out/motion-product-queue.png
- queue still rendered ()
- job accepted: out/motion-product-queue-2.png
- second queue still rendered
- queue stills are deterministic
- CLI still rendered ()
- queue and CLI decode identically
- Player vs queue: 1.11% changed, mean 3.08
- job accepted: out/motion-product-film.mp4
- full MP4 rendered ()
- full MP4 is H.264 1920×1080
- full MP4 has 450 frames
- full MP4 duration matches the timeline
- full MP4 has AAC 48kHz audio
- full MP4 loudness was measured
- reviewed 5 delivered frames
- frame 40 matches the spec (SSIM 0.9621)
- frame 130 matches the spec (SSIM 0.9627)
- frame 280 matches the spec (SSIM 0.9638)
- frame 360 matches the spec (SSIM 0.9613)
- frame 430 matches the spec (SSIM 0.9608)
- caption renders 17.6px at 375px width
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

- Player 反序 seek 复截图：820×463，mean 0.000，max 0
- Player vs queue：1.11% changed，mean 3.08
- queue vs CLI：解码像素哈希一致；queue 两次 still 哈希一致
- MP4：h264 1920×1080 / 450 帧 / 15s / aac 48000Hz / 响度 -15.1 LUFS / 真峰 -1.5
