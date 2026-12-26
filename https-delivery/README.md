# 一次 HTTPS 请求是如何完成的？

一支可直接用于知识类短视频发布的作品：**35s · 1080×1920 · 30fps · 纯 SVG 动画 · 深石墨底色**。

贯穿全片的不是「同一个网络包」，而是一个**请求旅程焦点**：青色准星携带镜头，DNS / TCP / TLS / HTTP 每个阶段在焦点下方显示该阶段真正的消息。TCP 用同时容纳客户端与服务端的全景镜头表达三次方向变化；响应在服务器处理完成、生成 200 后才转绿并返回；复用段保留加密隧道与琥珀锁。

## 规格

- 1080×1920（9:16）· 30fps · 35.000s（1050 帧）
- 主题 `clean-dark`，底色 `#14171C`
- 语义色：青 `#22D3EE` = 请求；琥珀 `#F5B942` = 安全验证；绿 `#3DD68C` = 响应
- 纯 SVG；相机 = 开场/主跟拍 + TCP 全景镜头 + 收束拉远
- 字幕：40px、最多 2 行；画面关键标签 ≥16px，消息胶囊 22px
- 音频：本地合成中文旁白（Huihui zh-CN）+ 引擎自研 CC0 音效/音乐

## 交付物

| 文件/目录 | 说明 |
| --- | --- |
| `final.mp4` | 成片：1080×1920 · 30fps · 35.000s · 1050 帧 · H.264 + AAC 48kHz |
| `project.json` | Studio 保存/重开后的工程（含真实 UI 编辑） |
| `source-spec.json` | 交给 Studio 的可编辑 VideoSpec（含旁白/字幕/音频资产） |
| `studio-operation-record.mp4` | 真实 Studio 操作录像：主跟拍锚点编辑 → 证书标题填色 → 保存 → 重开 → 修改后导出 |
| `stills/` | 15 张队列渲染关键帧（f0000…f1000，含 TCP 三次方向、f770/800/816 响应时序） |
| `public/assets/audio/` | 5 个音乐/音效文件（CC0） |
| `public/assets/voice/` | 8 个旁白 WAV（本地 SAPI 合成） |
| `narration/` | 8 个旁白 WAV 副本 + `narration-script.md`，供独立核听 |
| `render-kit/` | 生成/合成脚本副本、渲染说明、引擎与工程提交号 |
| `provenance.json` | 引擎提交、工程提交、spec/project/film 哈希、13 个音频哈希、环境 |
| `report.json` | 队列 ffprobe、编辑证据、检查项、页面错误、渲染耗时 |
| `storyboard.md` | 逐秒/逐帧分镜（焦点消息、TCP 全景、响应时序、加密保持） |
| `fact-check.md` | RFC 依据、简化边界、示例数据与时序说明 |
| `production-log.md` | 真实制作过程、编辑困难、引擎限制与耗时 |
| `acceptance.md` | 发布验收清单与证据 |
| `play-final.html` | 浏览器内播放 + 关键帧/文档入口 |

**可编辑 VideoSpec 源**：`../examples/https-first-request-2026.json`（与 `source-spec.json` 一致）。

## 结构（详见 `storyboard.md`）

| 时间 | 内容 |
| --- | --- |
| 0–3s | 开场大标题钩子；点击；请求旅程焦点诞生，消息 `GET / HTTP/1.1` |
| 3–8s | DNS：`DNS 查询` → 焦点上方返回 `A 203.0.113.10` |
| 8–13s | **TCP 全景**：客户端与服务端同框；`SYN ↓` → `SYN-ACK ↑` → `ACK ↓` |
| 13–21s | TLS：`ClientHello` → `ServerHello · 证书` → 证书扫描/已验证 → `Finished · 密钥` → `加密应用数据`；焦点获得琥珀护甲，安全隧道画下 |
| 21–27s | `GET / HTTP/1.1 · 加密` 到达服务器；**处理期间停留**；解密/执行/生成 200；f800 显示 200 OK |
| 27–32s | f800–816 焦点才转绿并显示 `HTTP/1.1 200 OK`；f816 起返回；页面遮罩揭示 |
| 32–35s | 收束：左侧握手卡片划掉；右侧**青色安全隧道 + 琥珀锁「TLS 加密保持」**，绿色数据在隧道内直达服务器 |

## 事实与简化

- 逐条 RFC 依据见 `fact-check.md`：DNS（RFC 1035）、TCP（RFC 9293 §3.5）、TLS 1.3（RFC 8446 §2.2/§4.6.1）、证书（RFC 5280/9525）、HTTP/持久连接（RFC 9110/9112 §9.3）。
- `example.com`（RFC 2606）与 `203.0.113.10`（RFC 5737 TEST-NET-3）是文档保留示例。
- 本片是**简化的首次 HTTPS（TLS 1.3）连接**；不覆盖 QUIC/HTTP3、0-RTT、DNSSEC、OCSP 等。
- 复用**同一条连接**才跳过 DNS/TCP/TLS 握手；**TLS 加密状态仍然保留**。新建连接可做 TLS 会话恢复，但仍需 TCP。

## 真实 Studio 操作

`studio-operation-record.mp4` 记录：
1. 主跟拍 `cam-follow-rest` 屏幕锚点 `0.47 → 0.45`（Inspector）；
2. 证书标题填色 `#F5B942 → #FCD98A`（SVG Inspector）；
3. 保存 → 重开 → 两处编辑仍在；
4. Render Center 导出修改后的 f480 静帧；
5. Studio 队列导出 15 张关键帧与整片（1050f，60.22s，job `job_527e0749`）；
6. E2E 78 checks、0 page errors；成片 SHA-256 `14ba274f…adfb49`；操作录像 23.0s。

## 音频与独立核听

Pack 内含 **13 个音频文件**：
- `public/assets/voice/https-first-request-2026-n1…n8.wav`（8 句旁白，SAPI，Huihui zh-CN，Rate 3）；
- `public/assets/audio/bgm-calm-120.mp3`、`click.mp3`、`send.mp3`、`arrive.mp3`、`success.mp3`（5 个 CC0 音乐/音效）。

`narration/` 提供 8 个旁白 WAV 副本与 `narration-script.md`（id、文本、时长、起止、音频路径），可逐句独立核听。生成脚本在 `render-kit/scripts/`。

旁白为本地 SAPI 合成音，不是真人录音；语音模型不随 Pack 分发。音乐/音效为引擎自研 CC0 素材。

## 换电脑复现

引擎提交：`f84580b`（本任务未改引擎/Studio 底层）。工程提交见 `provenance.json`（包含 spec、生成/合成脚本、8 个 WAV、E2E、文档）。
1. 取引擎工程提交（父提交为 `f84580b`）；
2. 把 `public/assets/`（13 个音频）放到仓库 `public/assets/`；
3. `npm ci && npm run studio:build`；
4. `npx tsx scripts/make-https-film.ts` → `npx tsx scripts/make-https-voice.ts 3`（或直接使用 Pack 里的 8 个 WAV）；
5. `npx tsx scripts/render.ts --spec examples/https-first-request-2026.json --out out/preview.mp4 --crf 20`；
6. 或在 Studio 打开 `project.json` 后从 Render Center 导出。

## 已知限制

- TLS 1.3 完整报文压缩为一扇「TLS 门」+ 证书卡 + 密钥合并，是教学简化。
- TCP 全景镜头为了同时容纳两端，使用了独立的 framing 镜头；与前后跟拍通过 8–16 帧平滑过渡衔接。
- 旁白为合成音；本人（AI）无法代替真人做主观试听，Pack 提供 8 个 WAV 便于独立核听。
- 引擎 follow 视口不夹紧；收束场景仍用独立场景 + 8 帧淡入。
