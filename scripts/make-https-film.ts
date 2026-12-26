/**
 * 《一次 HTTPS 请求是如何完成的？》— 35s vertical (1080×1920) knowledge short.
 *
 * One data packet is the through-line. It is clicked into existence, then
 * travels the same continuous path: DNS lookup → TCP 3-way handshake → TLS
 * certificate/key exchange (geometric morph into an armored hex) → encrypted
 * HTTP request to the server → green response back to the browser, where the
 * page is revealed by a mask. A closing scene pulls back to a reuse recap.
 */
import { writeFileSync } from "node:fs";
import { SvgElementSchema } from "../src/schema/elements";
import { VideoSpecSchema } from "../src/schema/spec";
import type { SvgNode, SvgTrack } from "../src/schema/svg";
import { EASE, circle, group, keyframe, line, path, rect, text, track } from "./style-kit";

const W = 1080;
const H = 1920;
const FPS = 30;
const SCENE_A_FRAMES = 968;
const SCENE_B_FRAMES = 90;
const RECAP_FADE = 8;
const DUR = SCENE_A_FRAMES + SCENE_B_FRAMES - RECAP_FADE; // 1050 = 35s
const FONT = '"TechShort Sans", "Segoe UI", "Noto Sans CJK SC", sans-serif';
const MONO = '"Cascadia Mono", "Consolas", monospace';

const D = {
  bg: "#14171C",
  surface: "#1D222A",
  surfaceAlt: "#262C36",
  line: "#333B47",
  hair: "#232A34",
  text: "#F2F0EA",
  muted: "#9AA3B2",
  dim: "#6B7482",
  cyan: "#22D3EE",
  cyanSoft: "#67E8F9",
  cyanDeep: "#0B3140",
  amber: "#F5B942",
  amberSoft: "#FCD98A",
  amberDeep: "#2A2416",
  green: "#3DD68C",
  greenSoft: "#86EFAC",
  greenDeep: "#10231B",
} as const;

const kf = (frame: number, value: number | string) => keyframe(frame, value, EASE.linear);
const kfS = (frame: number, value: number | string) => keyframe(frame, value, EASE.settle);
const kfT = (frame: number, value: number | string) => keyframe(frame, value, EASE.travel);

/* ------------------------------------------------------------------ paths */

function sampleRoundedRect(x: number, y: number, w: number, h: number, r: number, step = 2): string {
  const pts: [number, number][] = [];
  const push = (px: number, py: number) => pts.push([px, py]);
  const arc = (cx: number, cy: number, start: number, dir: 1 | -1 = 1) => {
    for (let i = step; i <= 8; i += step) {
      const a = start + dir * (Math.PI / 2) * (i / 8);
      push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
  };
  push(x + r, y);
  for (let i = step; i <= 24; i += step) push(x + r + ((w - 2 * r) * i) / 24, y);
  arc(x + w - r, y + r, -Math.PI / 2, 1);
  for (let i = step; i <= 24; i += step) push(x + w, y + r + ((h - 2 * r) * i) / 24);
  arc(x + w - r, y + h - r, 0, 1);
  for (let i = step; i <= 24; i += step) push(x + w - r - ((w - 2 * r) * i) / 24, y + h);
  arc(x + r, y + h - r, Math.PI / 2, 1);
  for (let i = step; i <= 24; i += step) push(x, y + h - r - ((h - 2 * r) * i) / 24);
  arc(x + r, y + r, Math.PI, 1);
  return `${pts.map(([px, py], i) => `${i === 0 ? "M" : "L"} ${px.toFixed(2)} ${py.toFixed(2)}`).join(" ")} Z`;
}

function hexD(cx: number, cy: number, r: number, rotDeg = 0): string {
  return Array.from({ length: 6 }, (_, i) => {
    const a = ((rotDeg - 90 + i * 60) * Math.PI) / 180;
    return `${i === 0 ? "M" : "L"} ${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)}`;
  }).join(" ") + " Z";
}

function shieldD(cx: number, cy: number, halfW = 84, top = -92, bottom = 104): string {
  return `M ${cx - halfW} ${cy + top} L ${cx + halfW} ${cy + top} L ${cx + halfW} ${cy + top + 64} C ${cx + halfW} ${cy + top + 96} ${cx + halfW * 0.55} ${cy + bottom - 12} ${cx} ${cy + bottom} C ${cx - halfW * 0.55} ${cy + bottom - 12} ${cx - halfW} ${cy + top + 96} ${cx - halfW} ${cy + top + 64} Z`;
}

function polylineD(points: [number, number][]): string {
  return points.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x} ${y}`).join(" ");
}

function fractionsOf(points: [number, number][]): number[] {
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    lens.push(len);
    total += len;
  }
  let acc = 0;
  return [0, ...lens.map((len) => (acc = acc + len) / total)];
}

/* --------------------------------------------------------------- geometry */

const A: [number, number] = [540, 640]; // just below the clicked link
const B: [number, number] = [820, 860]; // DNS resolver
const SERVER: [number, number] = [540, 1288];
const GATE: [number, number] = [540, 900];
const JOURNEY_POINTS: [number, number][] = [A, B, A, SERVER, A, SERVER, GATE, SERVER, A];
const JOURNEY_D = polylineD(JOURNEY_POINTS);
const FR = fractionsOf(JOURNEY_POINTS);
const P_B = FR[1]!;
const P_C = FR[2]!;
const P_D = FR[3]!;
const P_E = FR[4]!;
const P_F = FR[5]!;
const P_G = FR[6]!;
const P_H = FR[7]!;
const P_I = FR[8]!;

const HEX_ARMOR_D = hexD(0, 0, 52, 30);

function t(id: string, x: number, y: number, value: string, size: number, opts: Parameters<typeof text>[5] = {}) {
  const rest = opts as Record<string, unknown>;
  return text(id, x, y, value, size, { ...rest, fontFamily: rest.mono ? MONO : FONT });
}

/* ================================================================ scene A */

function sceneA(): { nodes: SvgNode[]; tracks: SvgTrack[] } {
  const nodes: SvgNode[] = [];
  const tracks: SvgTrack[] = [];

  nodes.push(rect("bg", 0, 0, W, H, { style: { fill: D.bg } }));
  const grid: SvgNode[] = [];
  for (let i = 0; i <= 6; i += 1) grid.push(line(`gv-${i}`, i * 180, 0, i * 180, H, { stroke: D.hair, strokeWidth: 1, opacity: 0.55 }));
  for (let i = 0; i <= 10; i += 1) grid.push(line(`gh-${i}`, 0, i * 192, W, i * 192, { stroke: D.hair, strokeWidth: 1, opacity: 0.55 }));
  nodes.push(group("grid", grid));

  nodes.push(path("journey-guide", JOURNEY_D, { stroke: D.line, strokeWidth: 1, opacity: 0.16, style: { linecap: "round", linejoin: "round" } }));
  nodes.push(path("journey", JOURNEY_D, { stroke: "none", fill: "none", opacity: 0 }));

  nodes.push(path("conn", `M 540 600 L 540 1288`, { stroke: D.line, strokeWidth: 3, opacity: 0.7 }));

  nodes.push(
    group("tunnel", [
      path("tunnel-glow", `M 540 600 L 540 1288`, { stroke: D.cyan, strokeWidth: 18, opacity: 0.09 }),
      path("tunnel-a", `M 532 600 L 532 1288`, { stroke: D.cyan, strokeWidth: 2, opacity: 0.75, style: { strokeDasharray: "12 16", linecap: "round" } }),
      path("tunnel-b", `M 548 600 L 548 1288`, { stroke: D.cyanSoft, strokeWidth: 2, opacity: 0.75, style: { strokeDasharray: "12 16", linecap: "round" } }),
    ]),
  );

  nodes.push(
    group(
      "dns",
      [
        circle("dns-halo", 0, 0, 96, { stroke: D.cyan, strokeWidth: 1, opacity: 0.22 }),
        path("dns-hex", hexD(0, 0, 84, 0), { fill: D.surface, stroke: D.line, strokeWidth: 2 }),
        path("dns-ring", hexD(0, 0, 64, 0), { stroke: D.cyan, strokeWidth: 1.5, opacity: 0.55, style: { strokeDasharray: "5 7", linecap: "round" } }),
        t("dns-label", 0, -104, "DNS", 32, { anchor: "middle", fill: D.cyan, weight: 700 }),
        t("dns-domain", 0, -142, "example.com ?", 22, { anchor: "middle", fill: D.muted, mono: true, opacity: 0 }),
      ],
      { x: B[0], y: B[1] },
    ),
  );

  nodes.push(
    group(
      "gate",
      [
        path("gate-fill", shieldD(0, 0), { fill: D.surface, stroke: "none", opacity: 0.6 }),
        path("gate-shield", shieldD(0, 0), { fill: "none", stroke: D.amber, strokeWidth: 3, opacity: 0.95, style: { linejoin: "round" } }),
        circle("gate-keyhole", 0, -6, 18, { stroke: D.amber, strokeWidth: 2 }),
        path("gate-stem", "M 0 14 L 0 44", { stroke: D.amber, strokeWidth: 2, style: { linecap: "round" } }),
        t("gate-label", 0, -128, "TLS", 26, { anchor: "middle", fill: D.amber, weight: 700 }),
        t("gate-sub", 0, -102, "证书 · 密钥", 18, { anchor: "middle", fill: D.amberSoft }),
        circle("gate-pulse", 0, 0, 118, { stroke: D.amber, strokeWidth: 2, opacity: 0 }),
      ],
      { x: GATE[0], y: GATE[1] },
    ),
  );

  nodes.push(
    group(
      "server",
      [
        path("server-frame", sampleRoundedRect(-230, -150, 460, 300, 26), { fill: D.surface, stroke: D.line, strokeWidth: 2 }),
        rect("rack-0", -200, -112, 400, 64, { rx: 8, style: { fill: D.surfaceAlt, stroke: D.line, strokeWidth: 1 } }),
        rect("rack-1", -200, -34, 400, 64, { rx: 8, style: { fill: D.surfaceAlt, stroke: D.line, strokeWidth: 1 } }),
        rect("rack-2", -200, 44, 400, 64, { rx: 8, style: { fill: D.surfaceAlt, stroke: D.line, strokeWidth: 1 } }),
        rect("rack-slot-0", -170, -88, 220, 6, { rx: 3, style: { fill: D.line } }),
        rect("rack-slot-1", -170, -10, 180, 6, { rx: 3, style: { fill: D.line } }),
        rect("rack-slot-2", -170, 68, 200, 6, { rx: 3, style: { fill: D.line } }),
        circle("led-0", 168, -79, 7, { fill: D.green, opacity: 0.5 }),
        circle("led-1", 168, -1, 7, { fill: D.cyan, opacity: 0.5 }),
        circle("led-2", 168, 77, 7, { fill: D.amber, opacity: 0.5 }),
        t("server-label", 0, -166, "服务器", 24, { anchor: "middle", fill: D.text, weight: 600 }),
        t("server-proc", 96, 8, "处理中", 20, { fill: D.amber, anchor: "start", opacity: 0 }),
        t("server-ok", 96, 8, "200 OK", 22, { fill: D.green, weight: 700, anchor: "start", opacity: 0 }),
      ],
      { x: SERVER[0], y: SERVER[1] },
    ),
  );

  nodes.push(
    group("server-log", [
      rect("log-bg", -180, -68, 360, 136, { rx: 14, style: { fill: D.surface, stroke: D.line, strokeWidth: 1, opacity: 0.92 } }),
      t("log-title", 0, -38, "服务器处理", 16, { anchor: "middle", fill: D.muted }),
      t("log-step-0", 0, -6, "解密请求", 19, { anchor: "middle", fill: D.cyan, opacity: 0 }),
      t("log-step-1", 0, 26, "执行业务", 19, { anchor: "middle", fill: D.amber, opacity: 0 }),
      t("log-step-2", 0, 58, "生成 200 响应", 19, { anchor: "middle", fill: D.green, opacity: 0 }),
    ], { x: 540, y: 1548 }),
  );

  const browserChildren: SvgNode[] = [
    rect("browser-body", -360, -220, 720, 440, { rx: 30, style: { fill: D.surface, stroke: D.line, strokeWidth: 2 } }),
    rect("browser-bar", -360, -220, 720, 66, { rx: 30, style: { fill: D.surfaceAlt } }),
    circle("dot-0", -318, -187, 6, { fill: D.amber }),
    circle("dot-1", -296, -187, 6, { fill: D.green }),
    circle("dot-2", -274, -187, 6, { fill: D.cyan }),
    rect("url", -250, -198, 430, 34, { rx: 17, style: { fill: D.bg, stroke: D.line, strokeWidth: 1 } }),
    t("url-text", -236, -175, "https://example.com", 18, { fill: D.muted, mono: true }),
    rect("browser-lock-body", -298, -190, 16, 14, { rx: 4, style: { fill: D.amber } }),
    path("browser-lock-shackle", "M -294 -190 L -294 -197 C -294 -205 -286 -205 -286 -197 L -286 -190", { stroke: D.amber, strokeWidth: 2.5, style: { linecap: "round" } }),
    rect("browser-content", -344, -146, 688, 358, { rx: 18, style: { fill: D.bg, stroke: D.line, strokeWidth: 1 } }),
    t("page-title", -300, -92, "示例页面", 28, { fill: D.text, weight: 600 }),
    t("page-sub", -300, -58, "访问一个 HTTPS 链接", 20, { fill: D.muted }),
    rect("page-line-0", -300, -16, 470, 10, { rx: 5, style: { fill: D.surfaceAlt } }),
    rect("page-line-1", -300, 8, 410, 10, { rx: 5, style: { fill: D.surfaceAlt } }),
    rect("page-link", -170, 52, 340, 84, { rx: 20, style: { fill: D.cyanDeep, stroke: D.cyan, strokeWidth: 2 } }),
    t("page-link-text", 0, 106, "打开页面", 32, { anchor: "middle", fill: D.cyan, weight: 600 }),
    group(
      "cursor",
      [path("cursor-arrow", "M 0 0 L 0 34 L 9 26 L 17 44 L 26 40 L 18 22 L 30 20 Z", { fill: D.text, stroke: D.bg, strokeWidth: 1.5 })],
      { x: 240, y: 190, scaleX: 1.25, scaleY: 1.25 },
    ),
    circle("click-ring", 0, 94, 9, { stroke: D.cyan, strokeWidth: 3, opacity: 0 }),
  ];
  nodes.push(group("browser", browserChildren, { x: 540, y: 470 }));

  nodes.push(
    group(
      "page-render",
      [
        rect("render-bg", 196, 324, 688, 358, { rx: 18, style: { fill: D.greenDeep, stroke: "#1F6B4A", strokeWidth: 2 } }),
        t("render-title", 244, 406, "页面已加载", 26, { fill: D.green, weight: 700 }),
        t("render-sub", 244, 440, "example.com · 200 OK", 16, { fill: D.greenSoft, mono: true }),
        rect("render-line-0", 244, 470, 470, 10, { rx: 5, style: { fill: "#1B3B2E" } }),
        rect("render-line-1", 244, 496, 410, 10, { rx: 5, style: { fill: "#1B3B2E" } }),
        rect("render-line-2", 244, 522, 440, 10, { rx: 5, style: { fill: "#1B3B2E" } }),
        circle("render-check-bg", 812, 630, 28, { fill: "#173A2A", stroke: D.green, strokeWidth: 2 }),
        path("render-check", "M 799 630 L 809 640 L 826 620", { stroke: D.green, strokeWidth: 3, style: { linecap: "round" } }),
      ],
      { style: { maskId: "page-clip" } },
    ),
  );

  nodes.push(
    group(
      "cert",
      [
        rect("cert-body", -150, -108, 300, 216, { rx: 16, style: { fill: D.amberDeep, stroke: D.amber, strokeWidth: 2 } }),
        t("cert-title", -120, -62, "证书", 22, { fill: D.amber, weight: 700 }),
        t("cert-name", -120, -30, "example.com", 20, { fill: D.text, mono: true }),
        rect("cert-line-0", -120, -8, 240, 6, { rx: 3, style: { fill: D.amberSoft, opacity: 0.4 } }),
        rect("cert-line-1", -120, 8, 206, 6, { rx: 3, style: { fill: D.amberSoft, opacity: 0.4 } }),
        rect("cert-line-2", -120, 24, 226, 6, { rx: 3, style: { fill: D.amberSoft, opacity: 0.4 } }),
        circle("cert-seal", 96, 58, 22, { stroke: D.amber, strokeWidth: 2 }),
        path("cert-check", "M 84 58 L 93 68 L 109 46", { stroke: D.amber, strokeWidth: 3, style: { linecap: "round" }, opacity: 0 }),
        t("cert-verified", 96, 106, "已验证", 16, { anchor: "middle", fill: D.amber, opacity: 0 }),
        rect("cert-scan", -150, -108, 300, 4, { style: { fill: D.amber, opacity: 0 } }),
      ],
      { x: 810, y: 860, scaleX: 0.92, scaleY: 0.92 },
    ),
  );

  nodes.push(
    group(
      "key",
      [
        path("key-half-a", "M -44 -34 L 0 -50 L 0 50 L -44 34 Z", { fill: D.amber, opacity: 0 }),
        path("key-half-b", "M 44 -34 L 0 -50 L 0 50 L 44 34 Z", { fill: D.amber, opacity: 0 }),
        path("key-complete", hexD(0, 0, 34, 30), { fill: "none", stroke: D.amber, strokeWidth: 2, opacity: 0 }),
        path("key-check", "M -11 0 L -3 9 L 12 -9", { stroke: D.amber, strokeWidth: 3, style: { linecap: "round" }, opacity: 0 }),
        circle("key-hole", 0, -2, 9, { stroke: D.bg, strokeWidth: 2, opacity: 0 }),
        path("key-stem", "M 0 7 L 0 22", { stroke: D.bg, strokeWidth: 2, style: { linecap: "round" }, opacity: 0 }),
        circle("key-flash", 0, 0, 12, { stroke: D.amber, strokeWidth: 2, opacity: 0 }),
        t("key-label", 0, -84, "会话密钥", 20, { anchor: "middle", fill: D.amber, opacity: 0 }),
      ],
      { x: 300, y: 900 },
    ),
  );

  // ── 请求旅程焦点（不是同一个真实网络包：它是镜头跟随的叙事焦点，
  //    每个阶段携带该阶段真正的协议消息） ─────────────────────────────
  const focusChildren: SvgNode[] = [
    circle("focus-balance", 0, 0, 260, { fill: "none", stroke: "none", opacity: 0 }),
    circle("focus-glow", 0, 0, 64, { fill: D.cyan, opacity: 0.12 }),
    path("focus-ticks", "M -56 0 L -44 0 M 44 0 L 56 0 M 0 -56 L 0 -44 M 0 44 L 0 56", { stroke: D.cyan, strokeWidth: 2, opacity: 0.9, style: { linecap: "round" } }),
    circle("focus-rot", 0, 0, 44, { stroke: D.cyan, strokeWidth: 1, opacity: 0.28, style: { strokeDasharray: "4 8" } }),
    circle("focus-ring", 0, 0, 32, { stroke: D.cyan, strokeWidth: 3 }),
    circle("focus-inner", 0, 0, 24, { stroke: D.cyan, strokeWidth: 1, opacity: 0.5 }),
    circle("focus-core", 0, 0, 7, { fill: D.cyan }),
    path("focus-armor", HEX_ARMOR_D, { stroke: D.amber, strokeWidth: 2, opacity: 0, style: { strokeDasharray: "6 6", linecap: "round" } }),
    path("focus-check", "M -9 1 L -2 8 L 11 -8", { stroke: D.bg, strokeWidth: 4, style: { linecap: "round", linejoin: "round" }, opacity: 0 }),
    rect("focus-chip", -240, 40, 480, 46, { rx: 23, style: { fill: D.bg, stroke: D.cyan, strokeWidth: 1.5, opacity: 0.94 } }),
    t("focus-msg-http0", 0, 72, "GET / HTTP/1.1", 22, { anchor: "middle", fill: D.cyanSoft, weight: 600, opacity: 0 }),
    t("focus-msg-dns", 0, 72, "DNS 查询", 22, { anchor: "middle", fill: D.cyanSoft, weight: 600, opacity: 0 }),
    t("focus-msg-syn", 0, 72, "SYN ↓", 22, { anchor: "middle", fill: D.cyanSoft, weight: 600, opacity: 0 }),
    t("focus-msg-synack", 0, 72, "SYN-ACK ↑", 22, { anchor: "middle", fill: D.cyanSoft, weight: 600, opacity: 0 }),
    t("focus-msg-ack", 0, 72, "ACK ↓", 22, { anchor: "middle", fill: D.cyanSoft, weight: 600, opacity: 0 }),
    t("focus-msg-hello", 0, 72, "ClientHello", 22, { anchor: "middle", fill: D.amberSoft, weight: 600, opacity: 0 }),
    t("focus-msg-serverhello", 0, 72, "ServerHello · 证书", 22, { anchor: "middle", fill: D.amberSoft, weight: 600, opacity: 0 }),
    t("focus-msg-finished", 0, 72, "Finished · 密钥", 22, { anchor: "middle", fill: D.amberSoft, weight: 600, opacity: 0 }),
    t("focus-msg-encrypted", 0, 72, "加密应用数据", 22, { anchor: "middle", fill: D.cyanSoft, weight: 600, opacity: 0 }),
    t("focus-msg-http", 0, 72, "GET / HTTP/1.1 · 加密", 22, { anchor: "middle", fill: D.cyanSoft, weight: 600, opacity: 0 }),
    t("focus-msg-resp", 0, 72, "HTTP/1.1 200 OK", 22, { anchor: "middle", fill: D.greenSoft, weight: 700, opacity: 0 }),
    rect("focus-answer-chip", -170, -90, 340, 38, { rx: 19, style: { fill: D.cyanDeep, stroke: D.cyan, strokeWidth: 1.5, opacity: 0 } }),
    t("focus-msg-answer", 0, -64, "A 203.0.113.10", 20, { anchor: "middle", fill: D.cyanSoft, mono: true, opacity: 0 }),
  ];
  const focus = group("packet", focusChildren, { scaleX: 0.3, scaleY: 0.3 });
  focus.pathMotion = { nodeId: "journey", followMorph: false, orient: false, offset: 0 };
  nodes.push(focus);

  // camera framing anchor for the TCP shot (keeps both endpoints in frame)
  nodes.push(circle("tcp-frame", 540, 925, 2, { fill: "none", stroke: "none", opacity: 0 }));

  // opening question hook (fades before DNS)
  nodes.push(t("hook-title", 540, 192, "一次 HTTPS 请求，究竟发生了什么？", 44, { anchor: "middle", fill: D.text, weight: 700, opacity: 0 }));
  nodes.push(t("hook-sub", 540, 236, "跟着一个请求焦点，走完 35 秒", 24, { anchor: "middle", fill: D.muted, opacity: 0 }));

  nodes.push(t("tcp-label", 700, 760, "三次握手", 24, { anchor: "middle", fill: D.cyan, weight: 600, opacity: 0 }));

  /* --------------------------------------------------------------- tracks */

  tracks.push(track("packet-op", "packet", "opacity", [kf(0, 0), kf(26, 0), kfS(36, 1), kf(948, 1), kf(966, 0)]));
  tracks.push(track("packet-pop", "packet", "scaleX", [kf(26, 0.3), kfS(40, 1)]));
  tracks.push(track("packet-pop-y", "packet", "scaleY", [kf(26, 0.3), kfS(40, 1)]));
  tracks.push(
    track("packet-path", "packet", "pathProgress", [
      kf(0, 0),
      kf(90, 0),
      kfT(145, P_B),
      kf(165, P_B),
      kfT(220, P_C),
      kf(240, P_C),
      kfT(300, P_D),
      kfS(340, P_E),
      kfS(380, P_F),
      kf(395, P_F),
      kfT(430, P_G),
      kf(630, P_G),
      kfT(720, P_H),
      kf(816, P_H),
      kfT(930, P_I),
      kf(967, P_I),
    ]),
  );

  tracks.push(track("msg-http0", "focus-msg-http0", "opacity", [kf(0, 0), kf(44, 0), kfS(50, 1), kf(88, 1), kf(94, 0)]));
  tracks.push(track("msg-dns", "focus-msg-dns", "opacity", [kf(0, 0), kf(88, 0), kfS(96, 1), kf(234, 1), kf(242, 0)]));
  tracks.push(track("msg-answer-chip", "focus-answer-chip", "opacity", [kf(0, 0), kf(150, 0), kfS(156, 1), kf(234, 1), kf(242, 0)]));
  tracks.push(track("msg-answer", "focus-msg-answer", "opacity", [kf(0, 0), kf(150, 0), kfS(156, 1), kf(234, 1), kf(242, 0)]));
  tracks.push(track("msg-syn", "focus-msg-syn", "opacity", [kf(0, 0), kf(240, 0), kfS(246, 1), kf(300, 1), kf(306, 0)]));
  tracks.push(track("msg-synack", "focus-msg-synack", "opacity", [kf(0, 0), kf(306, 0), kfS(312, 1), kf(340, 1), kf(346, 0)]));
  tracks.push(track("msg-ack", "focus-msg-ack", "opacity", [kf(0, 0), kf(346, 0), kfS(352, 1), kf(380, 1), kf(386, 0)]));
  tracks.push(track("msg-hello", "focus-msg-hello", "opacity", [kf(0, 0), kf(394, 0), kfS(404, 1), kf(438, 1), kf(444, 0)]));
  tracks.push(track("msg-serverhello", "focus-msg-serverhello", "opacity", [kf(0, 0), kf(440, 0), kfS(446, 1), kf(498, 1), kf(504, 0)]));
  tracks.push(track("msg-finished", "focus-msg-finished", "opacity", [kf(0, 0), kf(500, 0), kfS(506, 1), kf(556, 1), kf(562, 0)]));
  tracks.push(track("msg-encrypted", "focus-msg-encrypted", "opacity", [kf(0, 0), kf(558, 0), kfS(566, 1), kf(630, 1), kf(636, 0)]));
  tracks.push(track("msg-http", "focus-msg-http", "opacity", [kf(0, 0), kf(630, 0), kfS(638, 1), kf(800, 1), kf(808, 0)]));
  tracks.push(track("msg-resp", "focus-msg-resp", "opacity", [kf(0, 0), kf(802, 0), kfS(810, 1), kf(952, 1), kf(960, 0)]));

  tracks.push(track("focus-armor-op", "focus-armor", "opacity", [kf(0, 0), kf(452, 0), kfS(486, 0.9)]));
  tracks.push(track("focus-armor-rot", "focus-armor", "rotation", [kf(452, 0), kf(967, 40)]));
  tracks.push(track("focus-rot-spin", "focus-rot", "rotation", [kf(0, 0), kf(967, 220)]));
  tracks.push(track("focus-check-op", "focus-check", "opacity", [kf(0, 0), kf(480, 0), kfS(500, 1)]));
  tracks.push(track("focus-ring-stroke", "focus-ring", "stroke", [kf(0, D.cyan), kf(800, D.cyan), kfS(816, D.green)]));
  tracks.push(track("focus-inner-stroke", "focus-inner", "stroke", [kf(0, D.cyan), kf(800, D.cyan), kfS(816, D.green)]));
  tracks.push(track("focus-core-fill", "focus-core", "fill", [kf(0, D.cyan), kf(800, D.cyan), kfS(816, D.green)]));
  tracks.push(track("focus-ticks-stroke", "focus-ticks", "stroke", [kf(0, D.cyan), kf(800, D.cyan), kfS(816, D.green)]));
  tracks.push(track("focus-glow-fill", "focus-glow", "fill", [kf(0, D.cyan), kf(800, D.cyan), kfS(816, D.green)]));
  tracks.push(track("focus-chip-stroke", "focus-chip", "stroke", [kf(0, D.cyan), kf(392, D.amber), kf(800, D.amber), kfS(816, D.green)]));
  tracks.push(track("focus-chip-op", "focus-chip", "opacity", [kf(0, 0), kf(42, 0), kfS(48, 1)]));

  tracks.push(track("hook-title-op", "hook-title", "opacity", [kf(0, 1), kf(68, 1), kf(84, 0)]));
  tracks.push(track("hook-sub-op", "hook-sub", "opacity", [kf(0, 0), kfS(8, 1), kf(68, 1), kf(84, 0)]));

  tracks.push(track("dns-op", "dns", "opacity", [kf(0, 0.35), kfS(92, 1), kf(232, 1), kf(252, 0)]));
  tracks.push(track("dns-spin", "dns-ring", "rotation", [kf(90, 0), kf(240, 150)]));
  tracks.push(track("dns-domain", "dns-domain", "opacity", [kf(0, 0), kf(92, 0), kfS(110, 1), kf(232, 1), kf(250, 0)]));

  tracks.push(track("conn-op", "conn", "opacity", [kf(0, 0.7), kf(240, 0.95), kf(560, 0.45), kf(967, 0.45)]));
  tracks.push(track("tunnel-op", "tunnel", "opacity", [kf(0, 0), kf(556, 0), kfS(600, 1), kf(930, 1), kf(954, 0)]));
  tracks.push(track("tunnel-flow-a", "tunnel-a", "dashOffset", [kf(560, 0), kf(948, -260)]));
  tracks.push(track("tunnel-flow-b", "tunnel-b", "dashOffset", [kf(560, 0), kf(948, -260)]));

  tracks.push(track("gate-op", "gate", "opacity", [kf(0, 0), kf(236, 0), kfS(250, 0.3), kf(392, 1), kf(620, 1), kf(640, 0.72)]));
  tracks.push(track("gate-pulse-op", "gate-pulse", "opacity", [kf(0, 0), kf(430, 0), kfS(446, 0.6), kf(500, 0)]));
  tracks.push(track("gate-pulse-sc", "gate-pulse", "scaleX", [kf(430, 0.8), kfS(500, 1.25)]));
  tracks.push(track("gate-pulse-scy", "gate-pulse", "scaleY", [kf(430, 0.8), kfS(500, 1.25)]));

  tracks.push(track("cert-op", "cert", "opacity", [kf(0, 0), kf(408, 0), kfS(428, 1), kf(556, 1), kf(576, 0)]));
  tracks.push(track("cert-scx", "cert", "scaleX", [kf(408, 0.92), kfS(432, 1)]));
  tracks.push(track("cert-scy", "cert", "scaleY", [kf(408, 0.92), kfS(432, 1)]));
  tracks.push(track("cert-scan-op", "cert-scan", "opacity", [kf(0, 0), kf(440, 0), kfS(448, 0.9), kf(486, 0.9), kf(492, 0)]));
  tracks.push(track("cert-scan-y", "cert-scan", "y", [kf(440, 0), kfT(490, 212)]));
  tracks.push(track("cert-check-op", "cert-check", "opacity", [kf(0, 0), kf(492, 0), kfS(502, 1)]));
  tracks.push(track("cert-verified-op", "cert-verified", "opacity", [kf(0, 0), kf(494, 0), kfS(504, 1)]));

  tracks.push(track("key-op", "key", "opacity", [kf(0, 0), kf(498, 0), kfS(512, 1), kf(616, 1), kf(626, 0)]));
  tracks.push(track("key-a-op", "key-half-a", "opacity", [kf(0, 0), kf(500, 0), kfS(514, 1), kf(540, 1), kf(556, 0)]));
  tracks.push(track("key-b-op", "key-half-b", "opacity", [kf(0, 0), kf(500, 0), kfS(514, 1), kf(540, 1), kf(556, 0)]));
  tracks.push(track("key-a-x", "key-half-a", "x", [kf(500, -64), kfS(540, 0)]));
  tracks.push(track("key-b-x", "key-half-b", "x", [kf(500, 64), kfS(540, 0)]));
  tracks.push(track("key-complete-op", "key-complete", "opacity", [kf(0, 0), kf(542, 0), kfS(548, 1), kf(616, 1), kf(626, 0)]));
  tracks.push(track("key-check-op", "key-check", "opacity", [kf(0, 0), kf(542, 0), kfS(550, 1), kf(616, 1), kf(626, 0)]));
  tracks.push(track("key-label-op", "key-label", "opacity", [kf(0, 0), kf(540, 0), kfS(550, 1), kf(616, 1), kf(626, 0)]));
  tracks.push(track("key-hole-op", "key-hole", "opacity", [kf(0, 0), kf(542, 0), kfS(548, 1), kf(616, 1), kf(626, 0)]));
  tracks.push(track("key-stem-op", "key-stem", "opacity", [kf(0, 0), kf(542, 0), kfS(548, 1), kf(616, 1), kf(626, 0)]));
  tracks.push(track("key-flash-op", "key-flash", "opacity", [kf(0, 0), kf(542, 0), kfS(548, 0.8), kf(566, 0)]));
  tracks.push(track("key-flash-sc", "key-flash", "scaleX", [kf(542, 0.2), kfS(566, 2.2)]));
  tracks.push(track("key-flash-scy", "key-flash", "scaleY", [kf(542, 0.2), kfS(566, 2.2)]));

  tracks.push(track("server-op", "server", "opacity", [kf(0, 0), kf(234, 0), kfS(256, 1), kf(800, 1), kf(850, 0)]));
  tracks.push(track("led-0", "led-0", "opacity", [kf(0, 0.4), kf(716, 0.4), kf(724, 1), kf(736, 0.35), kf(748, 1), kf(760, 0.35), kf(772, 1), kf(784, 0.5), kf(800, 1)]));
  tracks.push(track("led-1", "led-1", "opacity", [kf(0, 0.4), kf(716, 0.4), kf(728, 0.35), kf(740, 1), kf(752, 0.35), kf(764, 1), kf(776, 0.35), kf(788, 1), kf(800, 0.6)]));
  tracks.push(track("led-2", "led-2", "opacity", [kf(0, 0.4), kf(716, 0.4), kf(732, 1), kf(744, 0.35), kf(756, 1), kf(768, 0.35), kf(780, 1), kf(792, 0.5)]));
  tracks.push(track("server-proc-op", "server-proc", "opacity", [kf(0, 0), kf(716, 0), kfS(726, 1), kf(792, 1), kf(800, 0)]));
  tracks.push(track("server-ok-op", "server-ok", "opacity", [kf(0, 0), kf(792, 0), kfS(800, 1), kf(967, 1)]));
  tracks.push(track("log-op", "server-log", "opacity", [kf(0, 0), kf(694, 0), kfS(708, 1), kf(800, 1), kf(826, 0)]));
  tracks.push(track("log-step-0", "log-step-0", "opacity", [kf(0, 0), kf(718, 0), kfS(726, 1)]));
  tracks.push(track("log-step-1", "log-step-1", "opacity", [kf(0, 0), kf(746, 0), kfS(754, 1)]));
  tracks.push(track("log-step-2", "log-step-2", "opacity", [kf(0, 0), kf(786, 0), kfS(794, 1)]));

  tracks.push(track("browser-op", "browser", "opacity", [kf(0, 1), kf(250, 0.82), kf(800, 0.82), kfS(900, 1)]));
  tracks.push(track("cursor-x", "cursor", "x", [kf(0, 240), kf(10, 240), kfS(30, 0)]));
  tracks.push(track("cursor-y", "cursor", "y", [kf(0, 190), kf(10, 190), kfS(30, 94)]));
  tracks.push(track("click-sc", "click-ring", "scaleX", [kf(30, 0.2), kfS(54, 2.6)]));
  tracks.push(track("click-scy", "click-ring", "scaleY", [kf(30, 0.2), kfS(54, 2.6)]));
  tracks.push(track("click-op", "click-ring", "opacity", [kf(0, 0), kf(30, 0), kfS(36, 0.85), kf(54, 0)]));
  tracks.push(track("page-clip", "page-clip", "maskMorphProgress", [kf(0, 0), kf(912, 0), kfT(956, 1)]));
  tracks.push(track("page-render-op", "page-render", "opacity", [kf(0, 0), kf(905, 0), kfS(912, 1)]));
  tracks.push(track("lock-fill", "browser-lock-body", "fill", [kf(0, D.amber), kf(800, D.amber), kfS(900, D.green)]));
  tracks.push(track("lock-stroke", "browser-lock-shackle", "stroke", [kf(0, D.amber), kf(800, D.amber), kfS(900, D.green)]));

  tracks.push(track("tcp-label-op", "tcp-label", "opacity", [kf(0, 0), kf(242, 0), kfS(252, 1), kf(378, 1), kf(390, 0)]));

  return { nodes, tracks };
}

/* ================================================================ scene B */

function sceneB(): { nodes: SvgNode[]; tracks: SvgTrack[] } {
  const nodes: SvgNode[] = [];
  const tracks: SvgTrack[] = [];

  nodes.push(rect("recap-bg", 0, 0, W, H, { style: { fill: D.bg } }));
  const grid: SvgNode[] = [];
  for (let i = 0; i <= 6; i += 1) grid.push(line(`rgv-${i}`, i * 180, 0, i * 180, H, { stroke: D.hair, strokeWidth: 1, opacity: 0.4 }));
  for (let i = 0; i <= 10; i += 1) grid.push(line(`rgh-${i}`, 0, i * 192, W, i * 192, { stroke: D.hair, strokeWidth: 1, opacity: 0.4 }));
  nodes.push(group("recap-grid", grid));

  nodes.push(t("recap-title", 540, 250, "复用连接", 50, { anchor: "middle", fill: D.text, weight: 700 }));
  nodes.push(t("recap-sub", 540, 312, "复用同一条连接：跳过握手，加密保持", 28, { anchor: "middle", fill: D.muted }));

  nodes.push(
    group("recap-browser", [
      rect("rb-body", -260, -46, 520, 92, { rx: 22, style: { fill: D.surface, stroke: D.line, strokeWidth: 2 } }),
      rect("rb-dot", -210, -8, 18, 18, { rx: 5, style: { fill: D.cyan } }),
      t("rb-label", -170, 6, "浏览器", 24, { fill: D.text, weight: 600 }),
      t("rb-sub", 170, 6, "已渲染页面", 16, { anchor: "end", fill: D.green }),
    ], { x: 540, y: 430 }),
  );

  nodes.push(
    group("recap-server", [
      rect("rs-body", -260, -46, 520, 92, { rx: 22, style: { fill: D.surface, stroke: D.line, strokeWidth: 2 } }),
      rect("rs-rack-0", -210, -24, 150, 14, { rx: 4, style: { fill: D.surfaceAlt } }),
      rect("rs-rack-1", -210, -2, 120, 14, { rx: 4, style: { fill: D.surfaceAlt } }),
      t("rs-label", -30, 8, "服务器", 24, { fill: D.text, weight: 600 }),
      t("rs-sub", 170, 6, "200 OK", 16, { anchor: "end", fill: D.green }),
    ], { x: 540, y: 1230 }),
  );

  const skipped: [string, string, number][] = [
    ["recap-dns", "DNS 查询", 620],
    ["recap-tcp", "TCP 握手", 800],
    ["recap-tls", "TLS 握手", 980],
  ];
  for (const [id, label, y] of skipped) {
    nodes.push(
      group(id, [
        rect(`${id}-body`, -140, -34, 280, 68, { rx: 16, style: { fill: D.surfaceAlt, stroke: D.line, strokeWidth: 1, opacity: 0.8 } }),
        t(`${id}-label`, 0, 10, label, 22, { anchor: "middle", fill: D.dim, weight: 600 }),
        path(`${id}-strike`, "M -110 0 L 110 0", { stroke: D.dim, strokeWidth: 2, opacity: 0.7 }),
      ], { x: 300, y }),
    );
  }

  // 复用路径仍然是一条已加密的安全通道：青色双虚线 + 琥珀锁；绿色数据在通道内。
  nodes.push(
    group("recap-tunnel", [
      path("recap-tunnel-glow", "M 720 476 L 720 1184", { stroke: D.cyan, strokeWidth: 18, opacity: 0.08 }),
      path("recap-tunnel-a", "M 708 476 L 708 1184", { stroke: D.cyan, strokeWidth: 2, opacity: 0.6, style: { strokeDasharray: "10 12", linecap: "round" } }),
      path("recap-tunnel-b", "M 732 476 L 732 1184", { stroke: D.cyanSoft, strokeWidth: 2, opacity: 0.6, style: { strokeDasharray: "10 12", linecap: "round" } }),
    ], { style: { opacity: 0 } }),
  );
  nodes.push(
    path("recap-data", "M 720 476 L 720 1184", { stroke: D.green, strokeWidth: 3, opacity: 0.95, style: { strokeDasharray: "10 10", linecap: "round" } }),
  );
  nodes.push(
    group("recap-lock", [
      rect("recap-lock-body", -18, -8, 36, 26, { rx: 6, style: { fill: D.amberDeep, stroke: D.amber, strokeWidth: 2 } }),
      path("recap-lock-shackle", "M -10 -8 L -10 -20 C -10 -30 10 -30 10 -20 L 10 -8", { stroke: D.amber, strokeWidth: 2.5, style: { linecap: "round" } }),
      circle("recap-lock-hole", 0, 5, 4, { fill: D.amber }),
    ], { x: 720, y: 980, scaleX: 0.9, scaleY: 0.9 }),
  );
  nodes.push(t("recap-reuse", 800, 812, "复用", 26, { anchor: "middle", fill: D.green, weight: 700 }));
  nodes.push(t("recap-reuse-sub", 800, 848, "同一连接直接收发", 18, { anchor: "middle", fill: D.greenSoft }));
  nodes.push(t("recap-lock-label", 800, 996, "TLS 加密保持", 18, { anchor: "middle", fill: D.amber, weight: 600 }));
  nodes.push(t("recap-lock-sub", 800, 1024, "已建立的安全通道", 16, { anchor: "middle", fill: D.amberSoft }));
  nodes.push(t("recap-note", 540, 1360, "若新建连接，TLS 会话恢复可省去完整握手，但仍需 TCP。", 22, { anchor: "middle", fill: D.muted }));
  nodes.push(t("recap-foot", 540, 1408, "一次 HTTPS 请求 · 简化的首次连接示例", 18, { anchor: "middle", fill: D.dim }));

  tracks.push(track("recap-title-op", "recap-title", "opacity", [kf(0, 0), kf(6, 0), kfS(20, 1)]));
  tracks.push(track("recap-sub-op", "recap-sub", "opacity", [kf(0, 0), kf(12, 0), kfS(28, 1)]));
  tracks.push(track("recap-tunnel-op", "recap-tunnel", "opacity", [kf(0, 0), kf(8, 0), kfS(16, 1)]));
  tracks.push(track("recap-data-op", "recap-data", "opacity", [kf(0, 0), kf(8, 0), kfS(16, 0.95)]));
  tracks.push(track("recap-data-trim", "recap-data", "trimEnd", [kf(0, 0), kfS(10, 0), kfT(66, 1)]));
  tracks.push(track("recap-lock-op", "recap-lock", "opacity", [kf(0, 0), kf(18, 0), kfS(30, 1)]));
  tracks.push(track("recap-lock-scx", "recap-lock", "scaleX", [kf(18, 0.7), kfS(34, 1)]));
  tracks.push(track("recap-lock-scy", "recap-lock", "scaleY", [kf(18, 0.7), kfS(34, 1)]));
  tracks.push(track("recap-reuse-op", "recap-reuse", "opacity", [kf(0, 0), kf(24, 0), kfS(38, 1)]));
  tracks.push(track("recap-reuse-sub-op", "recap-reuse-sub", "opacity", [kf(0, 0), kf(28, 0), kfS(42, 1)]));
  tracks.push(track("recap-lock-label-op", "recap-lock-label", "opacity", [kf(0, 0), kf(30, 0), kfS(44, 1)]));
  tracks.push(track("recap-lock-sub-op", "recap-lock-sub", "opacity", [kf(0, 0), kf(36, 0), kfS(48, 1)]));
  tracks.push(track("recap-note-op", "recap-note", "opacity", [kf(0, 0), kf(34, 0), kfS(48, 1)]));
  tracks.push(track("recap-foot-op", "recap-foot", "opacity", [kf(0, 0), kf(42, 0), kfS(56, 1)]));

  return { nodes, tracks };
}

/* --------------------------------------------------------------- camera */

function cameraActions(sceneAId: string): Record<string, unknown>[] {
  return [
    {
      id: "cam-follow-dns",
      atFrame: 0,
      durationFrames: 224,
      easing: "linear",
      kind: "camera",
      payload: {
        targetId: sceneAId,
        follow: {
          targetId: sceneAId,
          nodeId: "packet",
          mode: "exact",
          anchorX: 0.47,
          anchorY: 0.52,
          offsetX: 0,
          offsetY: 0,
          zoom: 1.32,
          smoothingFrames: 6,
          zoomStages: [
            { atFrame: 0, zoom: 1.32, easing: "easeInOut" },
            { atFrame: 90, zoom: 1.18, easing: "easeInOut" },
          ],
        },
      },
    },
    {
      id: "cam-tcp",
      atFrame: 240,
      durationFrames: 142,
      easing: "linear",
      kind: "camera",
      payload: {
        path: [
          { targetId: sceneAId, nodeId: "browser", zoom: 1.22 },
          { targetId: sceneAId, nodeId: "tcp-frame", zoom: 1.02 },
        ],
        pathStepFrames: [12, 130],
        pathEasing: [{ bezier: EASE.travel }, { bezier: EASE.settle }],
      },
    },
    {
      id: "cam-follow-rest",
      atFrame: 390,
      durationFrames: 578,
      easing: "linear",
      kind: "camera",
      payload: {
        targetId: sceneAId,
        follow: {
          targetId: sceneAId,
          nodeId: "packet",
          mode: "exact",
          anchorX: 0.47,
          anchorY: 0.52,
          offsetX: 0,
          offsetY: 0,
          zoom: 1.2,
          smoothingFrames: 6,
          zoomStages: [
            { atFrame: 0, zoom: 1.2, easing: "easeInOut" },
            { atFrame: 40, zoom: 1.2, easing: "easeInOut" },
            { atFrame: 240, zoom: 1.14, easing: "easeInOut" },
            { atFrame: 420, zoom: 1.10, easing: "easeInOut" },
            { atFrame: 540, zoom: 1.06, easing: "easeInOut" },
          ],
        },
      },
    },
  ];
}

function recapCamera(sceneBId: string): Record<string, unknown>[] {
  return [
    {
      id: "cam-recap",
      atFrame: 0,
      durationFrames: SCENE_B_FRAMES,
      easing: "linear",
      kind: "camera",
      payload: {
        path: [
          { targetId: sceneBId, nodeId: "recap-title", zoom: 1.22 },
          { targetId: sceneBId, preset: "overview" },
        ],
        pathStepFrames: [28, 62],
        pathEasing: [{ bezier: EASE.travel }, { bezier: EASE.settle }],
      },
    },
  ];
}

/* --------------------------------------------------------------- sources */

const SOURCES = [
  {
    id: "rfc-1035",
    title: "RFC 1035 · Domain Names",
    url: "https://www.rfc-editor.org/rfc/rfc1035",
    checkedAt: "2026-12-27",
    claimNote: "DNS 查询/响应与域名到地址的解析；本片用 example.com 与文档示例 IP。",
  },
  {
    id: "rfc-9293",
    title: "RFC 9293 · TCP",
    url: "https://www.rfc-editor.org/rfc/rfc9293",
    checkedAt: "2026-12-27",
    claimNote: "TCP 三次握手（SYN / SYN-ACK / ACK）与连接建立。",
  },
  {
    id: "rfc-8446",
    title: "RFC 8446 · TLS 1.3",
    url: "https://www.rfc-editor.org/rfc/rfc8446",
    checkedAt: "2026-12-27",
    claimNote: "TLS 1.3 握手、证书、密钥协商与会话恢复（§2.2、§4.6、§4.6.1）。",
  },
  {
    id: "rfc-9112",
    title: "RFC 9112 · HTTP/1.1",
    url: "https://www.rfc-editor.org/rfc/rfc9112",
    checkedAt: "2026-12-27",
    claimNote: "HTTP 请求/响应与持久连接/复用（§9.3 Persistence）。",
  },
  {
    id: "rfc-5280",
    title: "RFC 5280 · X.509 Certificates",
    url: "https://www.rfc-editor.org/rfc/rfc5280",
    checkedAt: "2026-12-27",
    claimNote: "证书链与路径验证。",
  },
  {
    id: "rfc-9525",
    title: "RFC 9525 · TLS Service Identity",
    url: "https://www.rfc-editor.org/rfc/rfc9525",
    checkedAt: "2026-12-27",
    claimNote: "用证书核对服务器主机名身份。",
  },
  {
    id: "rfc-5737",
    title: "RFC 5737 · IPv4 Example Addresses",
    url: "https://www.rfc-editor.org/rfc/rfc5737",
    checkedAt: "2026-12-27",
    claimNote: "203.0.113.0/24 为 TEST-NET-3 文档示例网段，并非真实服务器。",
  },
  {
    id: "rfc-2606",
    title: "RFC 2606 · Reserved Example Domains",
    url: "https://www.rfc-editor.org/rfc/rfc2606",
    checkedAt: "2026-12-27",
    claimNote: "example.com 保留用于文档示例。",
  },
  {
    id: "rfc-2818",
    title: "RFC 2818 · HTTP Over TLS",
    url: "https://www.rfc-editor.org/rfc/rfc2818",
    checkedAt: "2026-12-27",
    claimNote: "HTTPS 使用 TLS 与 443 端口。",
  },
];

const NARRATION = [
  { id: "n1", text: "点开链接，生成请求。", startMs: 200, endMs: 2600 },
  { id: "n2", text: "DNS 把域名解析成服务器地址。", startMs: 3100, endMs: 7200 },
  { id: "n3", text: "三次握手，确认双方都能收发。", startMs: 8300, endMs: 12500 },
  { id: "n4", text: "服务器出示证书，浏览器核对身份。", startMs: 13200, endMs: 16700 },
  { id: "n5", text: "双方协商密钥，数据进入加密状态。", startMs: 17100, endMs: 20700 },
  { id: "n6", text: "加密请求沿连接送达服务器。", startMs: 21400, endMs: 26000 },
  { id: "n7", text: "响应原路返回，页面渲染出来。", startMs: 27400, endMs: 31400 },
  { id: "n8", text: "复用连接，跳过握手。", startMs: 32200, endMs: 34800 },
];

const ASSETS = [
  { id: "bgm-calm", localPath: "assets/audio/bgm-calm-120.mp3", type: "audio" as const, license: "CC0-1.0", attribution: "TechShort Engine 自研合成音乐（无第三方采样）", synthetic: true },
  { id: "sfx-click", localPath: "assets/audio/click.mp3", type: "audio" as const, license: "CC0-1.0", attribution: "TechShort Engine 合成音效", synthetic: true },
  { id: "sfx-send", localPath: "assets/audio/send.mp3", type: "audio" as const, license: "CC0-1.0", attribution: "TechShort Engine 合成音效", synthetic: true },
  { id: "sfx-arrive", localPath: "assets/audio/arrive.mp3", type: "audio" as const, license: "CC0-1.0", attribution: "TechShort Engine 合成音效", synthetic: true },
  { id: "sfx-success", localPath: "assets/audio/success.mp3", type: "audio" as const, license: "CC0-1.0", attribution: "TechShort Engine 合成音效", synthetic: true },
];

/* ------------------------------------------------------------------ spec */

const scaffold = (): Record<string, unknown>[] => [
  { id: "tpl-flow", type: "flow", layer: 0, rect: { x: 0, y: 0, w: 1, h: 1 }, bleed: true, tone: "neutral", edges: [{ fromId: "tpl-a", toId: "tpl-b" }] },
  { id: "tpl-a", type: "node", layer: 0, rect: { x: 0, y: 0, w: 1, h: 1 }, bleed: true, title: "A", variant: "plain", tone: "neutral" },
  { id: "tpl-b", type: "node", layer: 0, rect: { x: 0, y: 0, w: 1, h: 1 }, bleed: true, title: "B", variant: "plain", tone: "neutral" },
];

const builtA = sceneA();
const builtB = sceneB();

const svgA = SvgElementSchema.parse({
  id: "https-stage",
  type: "svg",
  layer: 2,
  rect: { x: 0, y: 0, w: W, h: H },
  bleed: true,
  viewBox: { x: 0, y: 0, w: W, h: H },
  preserveAspectRatio: "xMidYMid meet",
  nodes: builtA.nodes,
  tracks: builtA.tracks,
  defs: {
    gradients: [],
    masks: [
      {
        id: "page-clip",
        usage: "mask",
        shape: "path",
        d: "M 196 324 L 884 324 L 884 326 L 196 326 Z",
        morph: { d: "M 196 324 L 884 324 L 884 682 L 196 682 Z", mode: "resample" },
        opacity: 1,
      },
    ],
  },
});

const svgB = SvgElementSchema.parse({
  id: "recap-stage",
  type: "svg",
  layer: 2,
  rect: { x: 0, y: 0, w: W, h: H },
  bleed: true,
  viewBox: { x: 0, y: 0, w: W, h: H },
  preserveAspectRatio: "xMidYMid meet",
  nodes: builtB.nodes,
  tracks: builtB.tracks,
  defs: { gradients: [], masks: [] },
});

const spec = VideoSpecSchema.parse({
  schemaVersion: "0.3",
  id: "https-first-request-2026",
  language: "zh-CN",
  topic: "一次 HTTPS 请求是如何完成的？",
  audience: "开发者与对网络安全好奇的知识类观众",
  keyQuestion: "打开一个 HTTPS 链接后，数据到底经历了什么？",
  takeaway: "首次 HTTPS 连接依次经过 DNS 解析、TCP 三次握手、TLS 证书与密钥协商，之后请求加密发送、响应加密返回；复用同一连接时不再重做全部握手。",
  template: "mechanism",
  output: { width: W, height: H, fps: 30, format: "mp4" },
  themeId: "clean-dark",
  targetDurationSec: 35,
  bpm: 120,
  beatOffsetSec: 0,
  sources: SOURCES,
  assets: ASSETS,
  music: { assetId: "bgm-calm", volume: 0.1, duckTo: 0.04 },
  narration: NARRATION,
  captions: { enabled: true, position: "bottom", maxLines: 2, style: "boxed" },
  scenes: [
    {
      id: "https-journey",
      kind: "mechanism",
      purpose: "用一个连续数据包讲清首次 HTTPS 连接：点击 → DNS → TCP 三次握手 → TLS 证书/密钥与加密形变 → 加密请求 → 响应与页面渲染。",
      durationFrames: SCENE_A_FRAMES,
      transitionIn: { type: "cut", durationFrames: 0 },
      focusIds: ["https-stage"],
      contextIds: ["tpl-flow", "tpl-a", "tpl-b"],
      elements: [...scaffold(), svgA],
      actions: [
        ...cameraActions("https-stage"),
        { id: "a-click", atFrame: 30, durationFrames: 10, easing: "linear", kind: "audio", payload: { assetId: "sfx-click", volume: 0.55 } },
        { id: "a-dns", atFrame: 92, durationFrames: 12, easing: "linear", kind: "audio", payload: { assetId: "sfx-send", volume: 0.35 } },
        { id: "a-tcp", atFrame: 242, durationFrames: 12, easing: "linear", kind: "audio", payload: { assetId: "sfx-send", volume: 0.3 } },
        { id: "a-tls", atFrame: 490, durationFrames: 14, easing: "linear", kind: "audio", payload: { assetId: "sfx-arrive", volume: 0.4 } },
        { id: "a-req", atFrame: 632, durationFrames: 12, easing: "linear", kind: "audio", payload: { assetId: "sfx-send", volume: 0.4 } },
        { id: "a-ok", atFrame: 795, durationFrames: 16, easing: "linear", kind: "audio", payload: { assetId: "sfx-success", volume: 0.45 } },
        { id: "a-resp", atFrame: 925, durationFrames: 14, easing: "linear", kind: "audio", payload: { assetId: "sfx-arrive", volume: 0.38 } },
      ],
      narrationIds: ["n1", "n2", "n3", "n4", "n5", "n6", "n7"],
      sourceIds: ["rfc-1035", "rfc-9293", "rfc-8446", "rfc-9112", "rfc-5280", "rfc-9525", "rfc-5737", "rfc-2606", "rfc-2818"],
      props: { legend: false },
    },
    {
      id: "https-recap",
      kind: "mechanism",
      purpose: "镜头拉远收束：复用同一连接时跳过 DNS/TCP/TLS，并注明新建连接的 TLS 会话恢复仍需 TCP。",
      durationFrames: SCENE_B_FRAMES,
      transitionIn: { type: "fade", durationFrames: RECAP_FADE },
      focusIds: ["recap-stage"],
      contextIds: ["tpl-flow", "tpl-a", "tpl-b"],
      elements: [...scaffold(), svgB],
      actions: [
        ...recapCamera("recap-stage"),
        { id: "a-recap", atFrame: 14, durationFrames: 14, easing: "linear", kind: "audio", payload: { assetId: "sfx-success", volume: 0.3 } },
      ],
      narrationIds: ["n8"],
      sourceIds: ["rfc-9112", "rfc-8446"],
      props: { legend: false },
    },
  ],
}) as Record<string, unknown>;

writeFileSync("examples/https-first-request-2026.json", `${JSON.stringify(spec, null, 2)}\n`, "utf8");
type LoggedElement = { type: string; nodes: unknown[]; tracks: unknown[] };
const logged = spec as { scenes: { elements: LoggedElement[] }[] };
const a = logged.scenes[0]!.elements.find((e) => e.type === "svg")!;
const b = logged.scenes[1]!.elements.find((e) => e.type === "svg")!;
console.log(`[https] sceneA ${a.nodes.length}n/${a.tracks.length}t · sceneB ${b.nodes.length}n/${b.tracks.length}t · ${DUR}f / ${DUR / FPS}s`);
console.log(`[https] fractions B=${P_B.toFixed(4)} C=${P_C.toFixed(4)} D=${P_D.toFixed(4)} E=${P_E.toFixed(4)} F=${P_F.toFixed(4)} G=${P_G.toFixed(4)} H=${P_H.toFixed(4)}`);
