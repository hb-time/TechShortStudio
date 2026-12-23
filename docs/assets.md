# 本地素材与许可

## 音频（全部本地合成，CC0-1.0）

所有音频都在本地生成，没有第三方采样，许可 **CC0-1.0**。重新生成：

```bash
npm run assets        # = node scripts/make-bgm.mjs && node scripts/make-assets.mjs
```

| 文件 | 时长 | 大小 | 生成方式 | 用途 |
|---|---|---|---|---|
| `public/assets/audio/bgm-calm-120.mp3` | 45.02s | 1.03 MB | `scripts/make-bgm.mjs`：Node 逐采样合成 120 BPM 音乐床（Am–F–C–G 和弦 Pad + 八分音符琶音 + 贝斯 + 轻 kick/shaker），ffmpeg loudnorm 到 -20 LUFS、192 kbps | 背景音乐，立体声 |
| `public/assets/audio/click.mp3` | 0.10s | 2 KB | `make-assets.mjs`：1400 Hz 正弦 + 包络 | UI 点击 |
| `public/assets/audio/send.mp3` | 0.26s | 5 KB | 上滑啁啾 | 请求发出 |
| `public/assets/audio/arrive.mp3` | 0.22s | 4 KB | 880 Hz 短 ping | 数据抵达 |
| `public/assets/audio/error.mp3` | 0.38s | 6 KB | 下滑音 + 低次谐波 | 404 / 错误 |
| `public/assets/audio/success.mp3` | 0.36s | 6 KB | 660→990 Hz 两音 | 成功确认 |

背景音乐不再是三个恒定正弦叠加的持续音（旧版听感是嗡嗡声）。`make-bgm.mjs` 的确定性：固定种子的 xorshift 噪声 + 固定和弦进行，同样输入每次生成同一文件。采样率 48kHz，MP3 编码；最终视频输出 AAC 48kHz → -15 LUFS 归一化。

## 字体

使用系统字体栈，不下载、不分发字体文件：

- 无衬线：`TechShort Sans（可选子集）→ Noto Sans CJK SC → Source Han Sans SC → Microsoft YaHei → PingFang SC`
- 等宽：`JetBrains Mono → Cascadia Mono → Consolas → Noto Sans Mono CJK SC`

`npm run fonts` 可以用本机已安装的 Noto Sans SC（SIL OFL 1.1）生成 486 字符的 CJK 子集（约 146 KB），输出到 `public/assets/fonts/`（gitignore）。仓库本身不包含任何字体文件；子集缺失时自动回退系统字体。

## 图片 / 视频 / 模型

- `public/assets/images/techshort-mark.svg`（CC0-1.0）：v0.2 自制矢量标记（圆角蓝底 + 三条白线 + 播放三角），用于 `examples/v02-features.json` 的 `image` 元素，并在该 spec 的 `assets` 中登记 `type: "image"`、`license: "CC0-1.0"`、`attribution`、`synthetic: true`。
- v0.1 没有使用任何外部图片、视频、模型或图标包。产品界面是 React 合成的虚构界面，并标注「演示界面」；数据图为标注过的演示数据。

## 离线语音（不提交）

`npm run voiceover` 用 Windows SAPI（Microsoft Huihui, zh-CN）在本地合成旁白 WAV，写入 `public/assets/voice/`，该目录已 gitignore。语音是操作系统组件，不随仓库分发；派生 spec `examples/derived/rest-api-voice.json` 记录了这些素材的 id、许可字段与说明。其他平台无法复现，需要换成自己的录音或离线 TTS。

## 来源引用

每个 `source` 都包含 URL、`checkedAt` 与 `claimNote`，并与具体场景关联。REST 示例：

- MDN HTTP GET / 200 / 404
- RFC 9110 HTTP Semantics

示例服务是教学用的本地 mock，不宣称与所有真实 API 行为一致。
