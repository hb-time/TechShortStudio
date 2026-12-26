# 事实核验 ·《一次 HTTPS 请求是如何完成的？》

结论先行：本片是**一次简化的首次 HTTPS 连接（TLS 1.3）**教学示例，不是抓包回放，也不覆盖 QUIC/HTTP3。片中时序是教学节奏，不代表真实毫秒耗时。

## 视觉语义：焦点不是网络包

- 全片贯穿的青色准星是**请求旅程焦点**（镜头跟随的叙事焦点），**不是同一个真实网络包**。
- 每个阶段由焦点携带该阶段真正的消息：
  - DNS：`DNS 查询`，返回 `A 203.0.113.10`；
  - TCP：`SYN ↓` / `SYN-ACK ↑` / `ACK ↓`；
  - TLS：`ClientHello` → `ServerHello · 证书` → `Finished · 密钥` → `加密应用数据`；
  - HTTP：`GET / HTTP/1.1 · 加密`，响应 `HTTP/1.1 200 OK`。
- 这样既保持「一条旅程」的连续镜头，又不会把 DNS / TCP / TLS / HTTP 误画成同一个物理报文。

## 论断 → 依据

| # | 片中呈现 | 依据 | 说明 / 简化 |
| --- | --- | --- | --- |
| 1 | `https://example.com` 的请求走 TLS（默认 443） | RFC 2818 · HTTP Over TLS <https://www.rfc-editor.org/rfc/rfc2818> | 片中没有画端口号；HTTPS 默认 443。 |
| 2 | DNS 查询把域名解析成地址 | RFC 1035 §3.1 / §4.1.1 <https://www.rfc-editor.org/rfc/rfc1035> | 只画 A/AAAA 类解析的最小往返，不含缓存 TTL、CNAME、DNSSEC。焦点消息为 `DNS 查询` / `A 203.0.113.10`。 |
| 3 | 示例域名 `example.com` | RFC 2606 · Reserved Example Domains <https://www.rfc-editor.org/rfc/rfc2606> | 保留用于文档示例，不是真实业务域名。 |
| 4 | 示例地址 `203.0.113.10` | RFC 5737 §3 · TEST-NET-3 `203.0.113.0/24` <https://www.rfc-editor.org/rfc/rfc5737> | 文档示例网段，不可路由；片中用焦点胶囊展示，说明在 `fact-check.md`。 |
| 5 | TCP 三次握手：`SYN ↓` → `SYN-ACK ↑` → `ACK ↓` | RFC 9293 §3.5 <https://www.rfc-editor.org/rfc/rfc9293> | 片中用**同时容纳客户端与服务端**的全景镜头，三次方向改变明确；未画序列号、窗口、选项。 |
| 6 | TLS 握手：证书 + 密钥协商 | RFC 8446 §2.2 / §4.1 / §4.6.1 <https://www.rfc-editor.org/rfc/rfc8446> | TLS 1.3 完整 1-RTT 是 ClientHello → ServerHello + EncryptedExtensions + Certificate + CertificateVerify + Finished → client Finished；片中用一扇「TLS 门」把证书与密钥交换压缩为同一阶段，并用 `ClientHello / ServerHello·证书 / Finished·密钥` 三个消息胶囊提示顺序。 |
| 7 | 浏览器核对服务器身份 | RFC 5280 §6（证书链/路径验证）· RFC 9525（TLS 服务身份/主机名）<https://www.rfc-editor.org/rfc/rfc5280> · <https://www.rfc-editor.org/rfc/rfc9525> | 「扫描 + 已验证」是示意；真实校验包含签名链、有效期、用途、吊销状态（OCSP/CRL 视实现）与主机名匹配。 |
| 8 | 双方协商出会话密钥，进入加密 | RFC 8446 §2.2 / §4.6.1 / §9.3（(EC)DHE、前向保密） <https://www.rfc-editor.org/rfc/rfc8446> | 证书用于**认证**，密钥由 (EC)DHE 等协商；片中「钥匙两半合并 / 焦点获得琥珀护甲」是可视隐喻，不是证书本身派生出密钥。 |
| 9 | 加密的 HTTP 请求送达服务器，服务器处理并返回 200 | RFC 9110（HTTP 语义）· RFC 9112 §9（连接与消息） <https://www.rfc-editor.org/rfc/rfc9110> · <https://www.rfc-editor.org/rfc/rfc9112> | 片中只演示 `GET / HTTP/1.1` → `HTTP/1.1 200 OK` 的最小请求/响应；服务器「解密/业务/生成响应」是内部过程的抽象。 |
| 10 | 处理期间停留，生成响应后才变绿、显示 200 并返回 | RFC 9112（响应消息） | 这是**叙事时序**，不是实测延迟：f720–816 焦点停在服务器，f800 出现 200 OK，f800–816 才转绿并显示 `HTTP/1.1 200 OK`，f816 起返程。 |
| 11 | 响应沿连接返回，浏览器渲染页面 | RFC 9112（响应消息） | 页面渲染是客户端行为，不是协议步骤；用绿色代表响应数据。 |
| 12 | 复用同一连接跳过握手，但**加密保持** | RFC 9112 §9.3 · Persistence <https://www.rfc-editor.org/rfc/rfc9112> | 准确边界：**复用同一条已建立的连接**不再做 DNS/TCP/TLS 握手；但该连接仍处于 TLS 加密状态。片中收束场景保留青色安全隧道 + 琥珀锁「TLS 加密保持」，不暗示加密被绕过。若新建连接，TLS 会话恢复（PSK）可省去完整 TLS 握手，但仍需 DNS（可能命中缓存）与 TCP。 |

## 明确的简化（不冒充事实）

- 只讲 **TLS 1.3 首次连接**的 1-RTT 路径；不展开 0-RTT、TLS 1.2、QUIC/HTTP3、HTTP/2 多路复用。
- 不展示 DNS 缓存、CNAME、DNSSEC、TCP 选项、证书透明度（CT）、OCSP stapling、HSTS、重定向。
- 「证书扫描」「钥匙合并」「焦点护甲」「安全隧道」都是**教学可视化隐喻**，不是协议字段或真实像素。
- 片中所有时间/距离都是叙事节奏，不是实测延迟；示例 IP/域名不代表真实服务器。
- 音轨为本地合成语音与引擎自研合成音效/音乐（CC0-1.0），无版权音乐。

## 核验方式与日期

- 逐条对照 RFC 原文的章节范围（上表 URL），核验日期 2026-12-27。
- 示例地址/域名按 RFC 5737、RFC 2606 的文档保留值使用。
- 未做真实网络抓包；因此本片定位为「准确的简化教学」，而非「实测证据」。

## 颜色语义

| 颜色 | 含义 | 片中用法 |
| --- | --- | --- |
| 青 `#22D3EE` | 请求 / 请求侧消息 | 焦点准星、DNS/SYN/HTTP 消息胶囊、安全隧道 |
| 琥珀 `#F5B942` | 安全验证 / 加密状态 | TLS 盾牌、证书、扫描/勾选、密钥、焦点护甲、复用段安全锁 |
| 绿 `#3DD68C` | 响应 / 成功 | 200 OK、绿色响应焦点、页面渲染、复用数据 |
