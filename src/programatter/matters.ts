import type { PermissionTier } from "./policy";

export type MatterKind = "app" | "shell";

export interface MatterMeta {
  id: string;
  kind: MatterKind;
  action?: string;
  tier: PermissionTier;
  requiresApproval: boolean;
  title: string;
  description: string;
  mutates: boolean;
  idempotent: boolean;
}

export const MATTERS: MatterMeta[] = [
  // L0 shell read-only
  { id: "video.preflight", kind: "shell", tier: "L0", requiresApproval: false, title: "渲染环境预检", description: "检查 ffmpeg/ffprobe、Chromium、磁盘、内存与可选工程素材。", mutates: false, idempotent: false },
  { id: "video.validate", kind: "shell", tier: "L0", requiresApproval: false, title: "校验 VideoSpec", description: "编译校验工程、统计与诊断。", mutates: false, idempotent: false },
  { id: "video.designLint", kind: "shell", tier: "L0", requiresApproval: false, title: "设计检查", description: "执行对比度、重叠、字幕、安全区等设计规则检查。", mutates: false, idempotent: false },
  { id: "video.avReport", kind: "shell", tier: "L0", requiresApproval: false, title: "成片音画验证", description: "对视频/任务资源执行 probe、响度、真峰值和事件同步分析。", mutates: false, idempotent: false },
  { id: "studio.listCommands", kind: "shell", tier: "L0", requiresApproval: false, title: "列出 EditorCommand", description: "从统一 Command Registry 返回全部命令、Schema、示例、资源字段和权限等级。", mutates: false, idempotent: false },

  // L0 app discovery/observe
  { id: "studio.capabilities", kind: "app", action: "studioCapabilities", tier: "L0", requiresApproval: false, title: "Studio 能力发现", description: "返回 Pack/Studio/协议版本、Matter、命令、资源类型、特性、限制、连接与渲染环境能力。", mutates: false, idempotent: false },
  { id: "studio.state", kind: "app", action: "studioState", tier: "L0", requiresApproval: false, title: "当前 Studio 状态", description: "返回当前项目资源、revision、dirty、选择、playhead、诊断和任务摘要。", mutates: false, idempotent: false },
  { id: "studio.getDiagnostics", kind: "app", action: "studioGetDiagnostics", tier: "L0", requiresApproval: false, title: "读取诊断", description: "返回 schema/compile/design lint 诊断与缺失素材。", mutates: false, idempotent: false },
  { id: "studio.inspectTimeline", kind: "app", action: "studioInspectTimeline", tier: "L0", requiresApproval: false, title: "检查时间轴", description: "返回场景区间、时长、动作/字幕/音频统计和资源链接。", mutates: false, idempotent: false },
  { id: "studio.listTransactions", kind: "app", action: "studioListTransactions", tier: "L0", requiresApproval: false, title: "列出事务", description: "列出已记录事务、revision、撤销状态与资源。", mutates: false, idempotent: false },
  { id: "studio.listSnapshots", kind: "app", action: "studioListSnapshots", tier: "L0", requiresApproval: false, title: "列出快照", description: "列出当前项目快照资源。", mutates: false, idempotent: false },
  { id: "studio.diff", kind: "app", action: "studioDiff", tier: "L0", requiresApproval: false, title: "比较工程差异", description: "比较当前工程与指定 revision/spec/计划的结构化差异。", mutates: false, idempotent: false },
  { id: "studio.listResources", kind: "app", action: "studioListResources", tier: "L0", requiresApproval: false, title: "枚举资源", description: "按 root/kind/depth/limit/cursor 列出 pm:// 资源树。", mutates: false, idempotent: false },
  { id: "studio.describeResource", kind: "app", action: "studioDescribeResource", tier: "L0", requiresApproval: false, title: "描述资源", description: "解析 pm:// URI 并返回 canonical URI、父子关系、revision、可操作 Matter/命令与限制。", mutates: false, idempotent: false },

  // L1 app write/render
  { id: "studio.openProject", kind: "app", action: "studioOpenProject", tier: "L1", requiresApproval: true, title: "打开工程", description: "按 pm:// project 资源打开工程到 Studio（需要审批）。", mutates: true, idempotent: true },
  { id: "studio.createProject", kind: "app", action: "studioCreateProject", tier: "L1", requiresApproval: true, title: "创建工程", description: "在 studio/projects 创建并打开新工程（需要审批）。", mutates: true, idempotent: true },
  { id: "studio.saveProject", kind: "app", action: "studioSaveProject", tier: "L1", requiresApproval: true, title: "保存工程", description: "保存当前或另存到 studio/projects；检查外部磁盘变更与 revision。", mutates: true, idempotent: true },
  { id: "studio.createSnapshot", kind: "app", action: "studioCreateSnapshot", tier: "L1", requiresApproval: true, title: "创建快照", description: "为当前工程创建快照并返回 snapshot 资源。", mutates: true, idempotent: true },
  { id: "studio.planCommands", kind: "app", action: "studioPlanCommands", tier: "L0", requiresApproval: false, title: "规划命令/预览 Diff", description: "在临时 Draft 中完整验证命令并生成 planId、Diff、风险等级与过期时间，不修改正式工程。", mutates: false, idempotent: false },
  { id: "studio.applyCommands", kind: "app", action: "studioApplyCommands", tier: "L1", requiresApproval: true, title: "原子应用普通命令", description: "原子执行 L1 命令/plan，单次 Undo、一次 revision 递增，返回 transaction 资源。", mutates: true, idempotent: true },
  { id: "studio.applyHighRiskCommands", kind: "app", action: "studioApplyHighRiskCommands", tier: "L2", requiresApproval: true, title: "原子应用高风险命令", description: "L2：执行删除/替换/retime 等高风险命令或包含高风险子命令的 batch，逐次审批。", mutates: true, idempotent: true },
  { id: "studio.undo", kind: "app", action: "studioUndo", tier: "L1", requiresApproval: true, title: "撤销", description: "按 expectedRevision/transactionId 安全检查后撤销并产生新 revision。", mutates: true, idempotent: true },
  { id: "studio.redo", kind: "app", action: "studioRedo", tier: "L1", requiresApproval: true, title: "重做", description: "按 expectedRevision 安全检查后重做并产生新 revision。", mutates: true, idempotent: true },
  { id: "studio.seek", kind: "app", action: "studioSeek", tier: "L0", requiresApproval: false, title: "跳转播放头", description: "移动播放头并切到指定视图，界面实时更新。", mutates: false, idempotent: false },
  { id: "studio.select", kind: "app", action: "studioSelect", tier: "L0", requiresApproval: false, title: "选择资源", description: "通过资源 URI 选中场景/元素/动作/SVG 节点/关键帧/绑定，界面实时高亮。", mutates: false, idempotent: false },
  { id: "studio.captureFrame", kind: "app", action: "studioCaptureFrame", tier: "L0", requiresApproval: false, title: "捕获真实画面", description: "按当前/指定 revision 捕获真实静帧（Player 或队列渲染，明确 captureMode），返回文件资源与诊断。", mutates: false, idempotent: false },
  { id: "studio.getEvents", kind: "app", action: "studioGetEvents", tier: "L0", requiresApproval: false, title: "读取事件", description: "按 sinceSeq/type 过滤、分页读取 Studio/事务/渲染/审批事件。", mutates: false, idempotent: false },
  { id: "studio.render", kind: "app", action: "studioRender", tier: "L1", requiresApproval: true, title: "提交渲染", description: "通过真实 RenderQueue 提交 still/video 任务，绑定 revision/素材快照，界面实时光反馈。", mutates: true, idempotent: true },
  { id: "studio.preview", kind: "app", action: "studioPreview", tier: "L1", requiresApproval: true, title: "生成预览", description: "生成独立预览工程并提交渲染（时长/分辨率/静音/去字幕）。", mutates: true, idempotent: true },
  { id: "studio.jobStatus", kind: "app", action: "studioJobStatus", tier: "L0", requiresApproval: false, title: "查询渲染任务", description: "返回 job 资源状态、进度、元数据、输出与报告链接。", mutates: false, idempotent: false },
  { id: "studio.waitForJob", kind: "app", action: "studioWaitForJob", tier: "L0", requiresApproval: false, title: "等待渲染任务", description: "等待 job 结束/取消，支持 timeoutMs 和非阻塞查询。", mutates: false, idempotent: false },
  { id: "studio.cancelJob", kind: "app", action: "studioCancelJob", tier: "L1", requiresApproval: true, title: "取消渲染任务", description: "取消任务并清理半成品，界面实时更新。", mutates: true, idempotent: true },
  { id: "studio.verifyJob", kind: "app", action: "studioVerifyJob", tier: "L0", requiresApproval: false, title: "验证成片", description: "对已完成视频任务执行内置探针/响度/音画同步报告并保存 report 资源。", mutates: false, idempotent: false },
  { id: "studio.replaceSpec", kind: "app", action: "studioReplaceSpec", tier: "L2", requiresApproval: true, title: "替换完整 Spec", description: "L2：校验并替换当前工程完整 VideoSpec。", mutates: true, idempotent: true },
  { id: "studio.restoreSnapshot", kind: "app", action: "studioRestoreSnapshot", tier: "L2", requiresApproval: true, title: "恢复快照", description: "L2：恢复历史快照并覆盖当前项目文件。", mutates: true, idempotent: true },
  { id: "studio.reclaimCache", kind: "app", action: "studioReclaimCache", tier: "L2", requiresApproval: true, title: "清理缓存历史", description: "L2：清理未引用素材快照和可选历史任务。", mutates: true, idempotent: true },

  // AI attention L0
  { id: "ai.focus", kind: "app", action: "aiFocus", tier: "L0", requiresApproval: false, title: "AI 注意力定位", description: "将 AI focus 框定位到资源 URI 或 UI target，非阻塞。", mutates: false, idempotent: false },
  { id: "ai.annotate", kind: "app", action: "aiAnnotate", tier: "L0", requiresApproval: false, title: "AI 标注", description: "在资源/UI target 上绘制高亮、矩形、箭头、文字、步骤编号与状态卡。", mutates: false, idempotent: false },
  { id: "ai.tracking", kind: "app", action: "aiTracking", tier: "L0", requiresApproval: false, title: "AI 跟踪模式", description: "开启/关闭跟踪和 dwell/transition/pulse 配置；可在 Studio UI 暂停。", mutates: false, idempotent: false },
  { id: "ai.trackingState", kind: "app", action: "aiTrackingState", tier: "L0", requiresApproval: false, title: "AI 跟踪状态", description: "返回 overlay focus、annotation、tracking 状态与 z-order。", mutates: false, idempotent: false },
  { id: "ai.clear", kind: "app", action: "aiClear", tier: "L0", requiresApproval: false, title: "清除 AI 标注", description: "清除所有 AI 标注、focus 与 takeover 状态。", mutates: false, idempotent: false },
];

export const MATTER_BY_ID = new Map(MATTERS.map((matter) => [matter.id, matter]));
export const MATTER_BY_ACTION = new Map(MATTERS.filter((matter) => matter.action).map((matter) => [matter.action as string, matter]));

export function matterForAction(action: string): MatterMeta | null {
  return MATTER_BY_ACTION.get(action) ?? null;
}

export const APP_ACTION_NAMES = MATTERS.filter((matter) => matter.kind === "app" && matter.action).map((matter) => matter.action as string);
