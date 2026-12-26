# 发布验收 ·《一次 HTTPS 请求是如何完成的？》

本验收按**发布质量**判断，不按 E2E 数量判断。每项给出可检查的证据。

## 1. 技术准确

- 逐条 RFC 依据与简化边界见 `fact-check.md`：DNS（RFC 1035）、TCP 三次握手（RFC 9293 §3.5）、TLS 1.3 证书/密钥（RFC 8446 §2.2/§4.6.1）、证书链/主机名（RFC 5280/9525）、HTTP 与持久连接（RFC 9110/9112 §9.3）。
- 示例域名 `example.com`（RFC 2606）与地址 `203.0.113.10`（RFC 5737 TEST-NET-3）均为文档保留值；不是真实服务器。
- 收束场景明确区分：复用**同一连接**跳过 DNS/TCP/TLS 握手，但 **TLS 加密保持**；**新建连接**仍可做 TLS 会话恢复，但仍需 TCP。
- 明确标注为「简化的首次 HTTPS（TLS 1.3）连接」；不冒充抓包或真实毫秒耗时。

## 2. 手机可读

- 字幕在相机之外、底部安全区内：40px（1080 宽）、最多 2 行；手机端约 13pt。
- 开场大标题 44px + 副题 24px；画面内关键标签 ≥16px，消息胶囊 22px；没有 12px 细字。
- 安全区：左右 132px、上 140px、下 300px；字幕框 1470–1620px。
- 证据：`stills/f0000.png`、`f0030`、`f0145`、`f0340`、`f0480`、`f0700`、`f0816`、`f0940`、`f1000`。

## 3. 叙事连续

- 贯穿全片的是**请求旅程焦点**，不是同一个真实网络包；每阶段显示该阶段真正的消息：`GET / HTTP/1.1`、`DNS 查询` / `A 203.0.113.10`、`SYN ↓` / `SYN-ACK ↑` / `ACK ↓`、`ClientHello` / `ServerHello · 证书` / `Finished · 密钥` / `加密应用数据`、`GET / HTTP/1.1 · 加密`、`HTTP/1.1 200 OK`。
- 因果链：点击 → 请求焦点 → DNS 解析 → TCP 三次握手 → 证书/密钥 → 加密请求 → 服务器处理 → 响应返回 → 页面渲染 → 复用连接。
- **TCP 镜头保留客户端/服务端空间关系**：两端同框，三次方向变化明确（`SYN ↓` → `SYN-ACK ↑` → `ACK ↓`）。
- **响应时序**：f720–816 焦点停在服务器；f800 服务器显示 `200 OK`；f800–816 焦点才转绿并显示 `HTTP/1.1 200 OK`；f816 起才返程，f930 到浏览器。
- 收束：左侧 DNS/TCP/TLS **握手卡片**被划掉；右侧保留青色安全隧道 + 琥珀锁「TLS 加密保持」，绿色数据在隧道内直达服务器，不暗示加密被绕过。

## 4. 构图清晰

- 竖屏 1080×1920 的垂直链路：浏览器（上）→ DNS（右中）→ TLS 门（中）→ 服务器（下）；同一时刻只保留当前阶段。
- 语义色稳定：青=请求、琥珀=安全验证、绿=响应；没有用颜色单独承担错误/成功含义。
- 已消除：DNS 标签被浏览器裁切、TLS 门与服务器标签拥挤、消息胶囊压住按钮、0 面积遮罩漏绿线、服务器日志落到平台 UI 区。
- 证据：关键帧 + 静音/有声播放 `play-final.html`（手机尺寸预览）。

## 5. 镜头自然

- 三条相机动作：`cam-follow-dns`（0–224）、`cam-tcp`（240–382，TCP 全景，zoom 1.22→1.02）、`cam-follow-rest`（390–968，zoom 1.2/1.14/1.10/1.06）。
- 224–240 与 382–390 用 8–16 帧关键帧插值平滑过渡，无硬切；TCP 全景同时容纳两端。
- 场景 B 独立收束，8 帧淡入衔接，避开 follow 视口不夹紧导致的硬跳。
- 证据：`studio-operation-record.mp4`、`final.mp4` 0–35s 连续播放；`report.json` 的相机检查（2 个 follow + 1 个 TCP framing）。

## 6. 发布技术规格

以 `report.json` 的 ffprobe 为准：

- 画幅：**1080×1920**（9:16）
- **30fps** · **35.000s** · **1050 帧**
- H.264 High、yuv420p、tv range、bt709；AAC 48kHz 立体声
- 全片 ffmpeg 解码 0 错误
- 响度：**−15.1 LUFS-I** / 真峰值 **−1.2 dBTP**（队列归一化）
- 成片 SHA-256：`14ba274f0b8caecc6bd4a4932f967e37da8adcec6b4380c21e99565804adfb49`
- 大小：7,878,323 bytes；Studio 队列渲染墙钟 60.22s（job `job_527e0749`）

## 7. 真实操作与检查

- Studio 实际操作：`cam-follow-rest` 锚点 `0.47 → 0.45`；证书标题填色 `#F5B942 → #FCD98A`；保存 → 重开 → 两处编辑仍在；Render Center 导出修改后 f480；队列导出 15 张关键帧与整片。
- E2E：**PASSED 78 checks**；两段页面会话均 0 page errors；操作录像 23.0s / H.264 1440×900；`report.json` 记录 76 项存储检查（另 2 项为渲染门禁）。
- 工程：保存/重开后编译为 1080×1920 ·1050f；保留 2 个 follow + 1 个 TCP framing；8 个旁白资产仍在。

## 8. 音频与独立核听

- Pack 内含 **13 个音频文件**：8 个旁白 WAV（`public/assets/voice/`）+ 5 个 CC0 音乐/音效（`public/assets/audio/`）。
- `narration/` 提供 8 个旁白 WAV 副本 + `narration-script.md`（文本、时长、起止、路径），可逐句独立核听。
- 生成脚本在 `render-kit/scripts/`；`provenance.json` 记录 13 个音频哈希。
- 旁白为本地 SAPI 合成音（Huihui zh-CN，Rate 3），不是真人录音；语音模型不随 Pack 分发。音乐/音效为引擎自研 CC0 素材。

## 9. 已知限制（不隐瞒）

- TLS 1.3 完整 1-RTT 报文被压缩为一扇「TLS 门」+ 证书卡 + 密钥合并；这是教学简化（`fact-check.md` 已列）。
- 旁白为本地 SAPI 合成音，不是真人录音；**AI 无法代替真人做主观试听**，因此提供 8 个 WAV + 文本/时间表供独立复核。
- TCP 全景镜头牺牲了「一直跟单点」的连续感，换取两端空间关系；用 8–16 帧平滑过渡弥补。
- 引擎 follow 视口不夹紧；本片用独立收束场景与 TCP path 镜头绕开，未改引擎。
- 本任务引擎基线为 `f84580b`；本机工作树中 `scripts/render.ts` / `studio/server/renderQueue.ts` 的 colorSpace 写法为渲染兼容差异，只影响容器颜色标签，不改动画与工程；详见 `provenance.json`。

## 10. 证据索引

| 证据 | 路径 |
| --- | --- |
| 成片 | `final.mp4` |
| 可编辑 VideoSpec | `../examples/https-first-request-2026.json` / `source-spec.json` |
| Studio 工程 | `project.json` |
| 实际操作录像 | `studio-operation-record.mp4` |
| 分镜 | `storyboard.md` |
| 事实核验 | `fact-check.md` |
| 渲染/检查 | `report.json` |
| 制作记录 | `production-log.md` |
| 关键帧 | `stills/`（15 张） |
| 音频与脚本 | `public/assets/`、`narration/`、`render-kit/` |
| 引擎/工程提交与哈希 | `provenance.json` |
