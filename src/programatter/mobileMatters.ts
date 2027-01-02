import type { MatterMeta } from "./matters";

/**
 * Android host replacement for the five desktop shell matters plus the 13
 * Android AAR extension matters. The desktop Pack remains 41 matters
 * (36 app + 5 shell); the Android combined Pack rewrites the 5 shell entries
 * to app actions served by the Studio Web Bridge and appends the 13 native
 * AAR matters so all 54 Android Pack matters are executable offline.
 */
export const MOBILE_SHELL_REPLACEMENTS: MatterMeta[] = [
  {
    id: "video.preflight",
    kind: "app",
    action: "videoPreflight",
    tier: "L0",
    requiresApproval: false,
    title: "渲染环境预检",
    description: "Android 原生渲染环境预检（WebView/PixelCopy/MediaCodec/存储与可选工程素材）。",
    mutates: false,
    idempotent: false,
  },
  {
    id: "video.validate",
    kind: "app",
    action: "videoValidate",
    tier: "L0",
    requiresApproval: false,
    title: "校验 VideoSpec",
    description: "编译校验工程、统计与诊断（Android 离线 TS 引擎）。",
    mutates: false,
    idempotent: false,
  },
  {
    id: "video.designLint",
    kind: "app",
    action: "videoDesignLint",
    tier: "L0",
    requiresApproval: false,
    title: "设计检查",
    description: "执行对比度、重叠、字幕、安全区等设计规则检查（Android 离线 TS 引擎）。",
    mutates: false,
    idempotent: false,
  },
  {
    id: "video.avReport",
    kind: "app",
    action: "videoAvReport",
    tier: "L0",
    requiresApproval: false,
    title: "成片音画验证",
    description: "对 MP4 输出执行 MediaExtractor probe、MediaCodec 解码后的响度/真峰值和事件同步分析。",
    mutates: false,
    idempotent: false,
  },
  {
    id: "studio.listCommands",
    kind: "app",
    action: "studioListCommands",
    tier: "L0",
    requiresApproval: false,
    title: "列出 EditorCommand",
    description: "从统一 Command Registry 返回全部命令、Schema、示例、资源字段和权限等级（Android 离线）。",
    mutates: false,
    idempotent: false,
  },
];

export const ANDROID_EXTENSION_MATTERS: MatterMeta[] = [
  { id: "android.deviceInfo", kind: "app", action: "androidDeviceInfo", tier: "L0", requiresApproval: false, title: "Android 设备信息", description: "返回设备型号、Android API、ABI、屏幕尺寸、应用版本和内嵌 PM Node 端口（不含 token）。", mutates: false, idempotent: false },
  { id: "android.status", kind: "app", action: "androidStatus", tier: "L0", requiresApproval: false, title: "Android 宿主状态", description: "返回嵌入节点运行状态、Pack 版本、已注册/缺失 action 数量、WebView 与原生覆盖层状态。", mutates: false, idempotent: false },
  { id: "web.read", kind: "app", action: "webRead", tier: "L0", requiresApproval: false, title: "读取 WebView 文档", description: "通过 AAR PmWebViewAction 读取当前 Studio WebView 的 title/url/text/html。", mutates: false, idempotent: false },
  { id: "web.input", kind: "app", action: "webInput", tier: "L1", requiresApproval: true, title: "写入 WebView 输入", description: "通过 AAR PmWebViewAction 设置 WebView DOM 输入框并触发 input 事件。", mutates: true, idempotent: false },
  { id: "web.click", kind: "app", action: "webClick", tier: "L1", requiresApproval: true, title: "点击 WebView 元素", description: "通过 AAR PmWebViewAction 点击当前 Studio WebView 中的 DOM 元素。", mutates: true, idempotent: false },
  { id: "app.setTitle", kind: "app", action: "setTitle", tier: "L1", requiresApproval: true, title: "设置应用顶部标题", description: "通过 AAR PmUiAction 在 Android 主线程更新原生标题栏文本（需要原生审批弹窗）。", mutates: true, idempotent: false },
  { id: "ui.annotate", kind: "app", action: "annotationDraw", tier: "L0", requiresApproval: false, title: "原生注意力标注", description: "通过 AAR PmAnnotationController 在原生标题栏与 Studio WebView 上绘制高亮/箭头/步骤标注。", mutates: false, idempotent: false },
  { id: "ui.takeover", kind: "app", action: "annotationTakeover", tier: "L0", requiresApproval: false, title: "原生接管灰层", description: "开关 AAR 的触摸阻断灰层（z=20）及其顶层注解。", mutates: false, idempotent: false },
  { id: "ui.clear", kind: "app", action: "annotationClear", tier: "L0", requiresApproval: false, title: "清除原生标注", description: "清除 AAR 覆盖层标注、focus 与 takeover 状态。", mutates: false, idempotent: false },
  { id: "ui.tracking", kind: "app", action: "annotationTracking", tier: "L0", requiresApproval: false, title: "原生跟踪模式", description: "开关 AAR 的 UI 动作跟踪高亮（支持 dwell/transition/pulse/maxQueue）。", mutates: false, idempotent: false },
  { id: "ui.trackingState", kind: "app", action: "annotationState", tier: "L0", requiresApproval: false, title: "原生跟踪状态", description: "读取 AAR 原生覆盖层的 tracking/focus/drawMode/z-order 状态。", mutates: false, idempotent: false },
  { id: "ui.remoteAnnotate", kind: "app", action: "annotationRemote", tier: "L0", requiresApproval: false, title: "远程原生标注", description: "渲染由外部控制器/PM Node 下发的任意 AAR 标注、状态卡、stack/clear 模式与 takeover。", mutates: false, idempotent: false },
  { id: "ui.drawNext", kind: "app", action: "annotationNext", tier: "L0", requiresApproval: false, title: "原生标注下一步", description: "完成当前 AAR stack/clear 绘制步骤并推进到队列下一步。", mutates: false, idempotent: false },
];

export const MOBILE_BRIDGE_ACTION_NAMES = MOBILE_SHELL_REPLACEMENTS.map((matter) => matter.action as string);

const MOBILE_MATTER_BY_ACTION = new Map<string, MatterMeta>(
  [...MOBILE_SHELL_REPLACEMENTS, ...ANDROID_EXTENSION_MATTERS].filter((matter) => matter.action).map((matter) => [matter.action as string, matter]),
);

export function mobileMatterForAction(action: string): MatterMeta | null {
  return MOBILE_MATTER_BY_ACTION.get(action) ?? null;
}

/** All 54 Android Pack matters with the 5 shell entries replaced by mobile app actions. */
export function mobileCapabilityMatters(desktopMatters: MatterMeta[]): MatterMeta[] {
  const replacements = new Map(MOBILE_SHELL_REPLACEMENTS.map((matter) => [matter.id, matter]));
  const core = desktopMatters.map((matter) => replacements.get(matter.id) ?? matter);
  return [...core, ...ANDROID_EXTENSION_MATTERS];
}

export function resolveHostMatterForAction(action: string, desktopLookup: (action: string) => MatterMeta | null, mobile: boolean): MatterMeta | null {
  if (mobile) {
    const mobileMatter = mobileMatterForAction(action);
    if (mobileMatter) return mobileMatter;
  }
  return desktopLookup(action);
}
