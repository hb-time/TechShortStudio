# 旁白脚本与核听清单 ·《一次 HTTPS 请求是如何完成的？》

- 语音：Windows SAPI 本地合成 · Microsoft Huihui（zh-CN）· Rate 3
- 采样：16-bit PCM WAV；8 句全部落在 35.000s 内
- 旁白与画面字幕同源，文本如下

| # | 文本 | 时长 | 起 | 止 | 音频 | 对应画面 |
| --- | --- | --- | --- | --- | --- | --- |
| n1 | 点开链接，生成请求。 | 2.455s | 00:00.200 | 00:02.655 | `https-first-request-2026-n1.wav` | 开场钩子、点击、焦点诞生 |
| n2 | DNS 把域名解析成服务器地址。 | 2.974s | 00:03.100 | 00:06.074 | `https-first-request-2026-n2.wav` | 焦点飞向 DNS、返回地址 |
| n3 | 三次握手，确认双方都能收发。 | 2.939s | 00:08.300 | 00:11.239 | `https-first-request-2026-n3.wav` | TCP 全景 `SYN ↓` / `SYN-ACK ↑` / `ACK ↓` |
| n4 | 服务器出示证书，浏览器核对身份。 | 3.266s | 00:13.200 | 00:16.466 | `https-first-request-2026-n4.wav` | TLS 门、证书卡、扫描/已验证 |
| n5 | 双方协商密钥，数据进入加密状态。 | 3.363s | 00:17.100 | 00:20.463 | `https-first-request-2026-n5.wav` | 密钥合并、焦点护甲、安全隧道 |
| n6 | 加密请求沿连接送达服务器。 | 2.732s | 00:21.400 | 00:24.132 | `https-first-request-2026-n6.wav` | 加密请求下行、服务器处理 |
| n7 | 响应原路返回，页面渲染出来。 | 3.093s | 00:27.400 | 00:30.493 | `https-first-request-2026-n7.wav` | 200 OK 返回、页面遮罩揭示 |
| n8 | 复用连接，跳过握手。 | 2.287s | 00:32.200 | 00:34.487 | `https-first-request-2026-n8.wav` | 收束：跳过握手、TLS 加密保持 |

## 核听方法

1. 直接播放 `narration/` 中的 8 个 WAV，逐句核对发音、断句、语速与字幕是否一致；
2. 对照上表起止时间，在 `final.mp4` 中确认每句与画面阶段对齐；
3. 若需要重生成：在 Windows 上运行 `npx tsx scripts/make-https-voice.ts 3`（脚本见 `render-kit/scripts/`），或直接复用 Pack 内 WAV。

## 说明

- 语音为**本地合成音**，不是真人录音；语音模型不随 Pack 分发。
- 音乐/音效（`bgm-calm-120.mp3`、`click/send/arrive/success.mp3`）由引擎自研合成，许可 CC0-1.0。
- 合成为离线 SAPI，不含云端请求；不同 Windows 语音包版本的音色可能略有差异。
