# 本地素材与许可

## 音频（全部合成）

所有音频都在本地用 ffmpeg 正弦波合成，没有第三方采样，许可 **CC0-1.0**。重新生成：

```bash
node scripts/make-assets.mjs
```

| 文件 | 时长 | 大小 | 用途 |
|---|---|---|---|
| `public/assets/audio/bgm-calm-120.mp3` | 45.02s | 901 KB | 120 BPM 平静背景音，立体声 |
| `public/assets/audio/click.mp3` | 0.10s | 2 KB | UI 点击 |
| `public/assets/audio/send.mp3` | 0.26s | 5 KB | 请求发出（上滑音） |
| `public/assets/audio/arrive.mp3` | 0.22s | 4 KB | 数据抵达（短 ping） |
| `public/assets/audio/error.mp3` | 0.38s | 6 KB | 404 / 错误 |
| `public/assets/audio/success.mp3` | 0.36s | 6 KB | 成功确认（两音） |

合成参数（正弦频率、包络、tremolo、lowpass）见 `scripts/make-assets.mjs`，可逐行复核。采样率 48kHz，MP3 编码；最终视频输出 AAC 48kHz。

## 字体

使用系统字体栈，不下载、不分发字体文件：

- 无衬线：`TechShort Sans（可选子集）→ Noto Sans CJK SC → Source Han Sans SC → Microsoft YaHei → PingFang SC`
- 等宽：`JetBrains Mono → Cascadia Mono → Consolas → Noto Sans Mono CJK SC`

`npm run fonts` 可以用本机已安装的 Noto Sans SC（SIL OFL 1.1）生成 486 字符的 CJK 子集（约 146 KB），输出到 `public/assets/fonts/`（gitignore）。仓库本身不包含任何字体文件；子集缺失时自动回退系统字体。

## 图片 / 视频 / 模型

v0.1 没有使用任何外部图片、视频、模型或图标包。产品界面是 React 合成的虚构界面，并标注「演示界面」；数据图为标注过的演示数据。

## 离线语音（不提交）

`npm run voiceover` 用 Windows SAPI（Microsoft Huihui, zh-CN）在本地合成旁白 WAV，写入 `public/assets/voice/`，该目录已 gitignore。语音是操作系统组件，不随仓库分发；派生 spec `examples/derived/rest-api-voice.json` 记录了这些素材的 id、许可字段与说明。其他平台无法复现，需要换成自己的录音或离线 TTS。

## 来源引用

每个 `source` 都包含 URL、`checkedAt` 与 `claimNote`，并与具体场景关联。REST 示例：

- MDN HTTP GET / 200 / 404
- RFC 9110 HTTP Semantics

示例服务是教学用的本地 mock，不宣称与所有真实 API 行为一致。
