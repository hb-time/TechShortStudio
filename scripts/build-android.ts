/**
 * Builds the TechShort Studio Android mobile assets:
 *   1. Vite production build of the offline mobile Studio SPA into
 *      android/assets/studio (using studio/vite.mobile.config.ts)
 *   2. Combined pm-pack/pack.yaml + android/mobile-pack-extension.yaml into
 *      android/assets/pm-pack/pack.yaml (validated with real pm-node --strict)
 *
 * Use `npm run android:apk` to also package/sign the APK via android/build.sh.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolvePmNodeBinary } from "./pm-node-bin";

const ROOT = resolve(".");
function run(command: string, args: string[], label: string): void {
  console.log(`\n[android:web] ${label}`);
  const result = spawnSync(command, args, { cwd: ROOT, stdio: "inherit", env: process.env });
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit ${result.status ?? "unknown"}`);
  }
}

run(process.platform === "win32" ? "npx.cmd" : "npx", ["vite", "build", "--config", "studio/vite.mobile.config.ts"], "building offline mobile Studio bundle");

const baseRaw = readFileSync(resolve(ROOT, "pm-pack/pack.yaml"), "utf8").trimEnd();
const extension = readFileSync(resolve(ROOT, "android/mobile-pack-extension.yaml"), "utf8").trim();

// The desktop pack expresses five read-only matters as Node shell commands.
// Android has no Node/tsx; rewrite those five entries to app actions handled by
// the Studio Web Bridge (shared TS compiler/design-lint/command registry) so
// every one of the 54 Android Pack matters is executable on device.
const shellReplacements: Record<string, string> = {
  "video.preflight": `- id: video.preflight
  kind: app
  action: videoPreflight
  title: 渲染环境预检
  description: Android 原生渲染环境预检（WebView/PixelCopy/MediaCodec/存储与可选工程素材）。
  risk: read
  requires_approval: false
  params:
    resource:
      type: string
      description: 可选 project 资源 URI，用于检查素材
      default: ''
  tags:
  - level:L0
  - read-only
  - android
- id: video.validate
  kind: app
  action: videoValidate
  title: 校验 VideoSpec
  description: 编译校验工程、统计与诊断。
  risk: read
  requires_approval: false
  params:
    resource:
      type: string
      description: project 资源 URI 或相对项目路径
      required: true
  tags:
  - level:L0
  - read-only
  - android
- id: video.designLint
  kind: app
  action: videoDesignLint
  title: 设计检查
  description: 执行对比度、重叠、字幕、安全区等设计规则检查。
  risk: read
  requires_approval: false
  params:
    resource:
      type: string
      description: project 资源 URI 或相对项目路径
      required: true
    maxWarnings:
      type: integer
      description: 允许的最大 warning 数量，-1 表示不限
      default: -1
  tags:
  - level:L0
  - read-only
  - android
- id: video.avReport
  kind: app
  action: videoAvReport
  title: 成片音画验证
  description: 对视频/任务资源执行 probe、响度、真峰值和事件同步分析。
  risk: read
  requires_approval: false
  params:
    videoResource:
      type: string
      description: job 或 file 资源 URI / 输出路径
      required: true
    specResource:
      type: string
      description: project 资源 URI / 路径
      required: true
  tags:
  - level:L0
  - read-only
  - android
- id: studio.listCommands
  kind: app
  action: studioListCommands
  title: 列出 EditorCommand
  description: 从统一 Command Registry 返回全部命令、Schema、示例、资源字段和权限等级。
  risk: read
  requires_approval: false
  params:
    category:
      type: string
      description: 过滤类别，all 表示全部
      default: all
    tier:
      type: string
      description: 过滤等级 L1/L2/all
      default: all
    type:
      type: string
      description: 按命令类型过滤
      default: ''
    query:
      type: string
      description: 全文搜索
      default: ''
    includeSchema:
      type: boolean
      description: 是否返回 JSON Schema
      default: true
    includeExamples:
      type: boolean
      description: 是否返回可执行示例
      default: true
    availability:
      type: string
      description: 可用性过滤
      default: all
    limit:
      type: integer
      description: 分页大小
      default: 100
    cursor:
      type: string
      description: 分页 cursor
      default: ''
  tags:
  - level:L0
  - read-only
  - android
`,
};

const shellIds = ["video.preflight", "video.validate", "video.designLint", "video.avReport", "studio.listCommands"];
let base = baseRaw;
// Remove the five original shell blocks, then insert the replacement blocks at
// the position of the first shell matter (before studio.capabilities).
for (const id of shellIds) {
  const marker = `- id: ${id}\n`;
  const start = base.indexOf(marker);
  if (start < 0) throw new Error(`desktop pack missing expected matter: ${id}`);
  const next = base.indexOf("\n- id: ", start + marker.length);
  const end = next < 0 ? base.length : next + 1;
  base = base.slice(0, start) + base.slice(end);
}
const insertionPoint = base.indexOf("- id: studio.capabilities");
if (insertionPoint < 0) throw new Error("desktop pack missing studio.capabilities insertion point");
const replacements = shellIds.map((id) => shellReplacements[id]).join("\n");
base = `${base.slice(0, insertionPoint)}${replacements}${base.slice(insertionPoint)}`;
const combined = `${base}\n\n# --- TechShort Android APK extension (native AAR + WebView actions) ---\n${extension}\n`;
const packDir = resolve(ROOT, "android/assets/pm-pack");
mkdirSync(packDir, { recursive: true });
const packPath = resolve(packDir, "pack.yaml");
writeFileSync(packPath, combined, "utf8");
console.log(`\n[android:web] wrote combined mobile pack (${combined.split("\n").filter((line) => line.startsWith("- id:")).length} matters) -> android/assets/pm-pack/pack.yaml`);

const pmNode = resolvePmNodeBinary();
const validation = spawnSync(pmNode, ["validate", "--pack", "android/assets/pm-pack", "--strict"], { cwd: ROOT, stdio: "inherit" });
if (validation.status !== 0) throw new Error("combined Android mobile pack failed pm-node --strict validation");
console.log("[android:web] combined mobile pack validated with real pm-node --strict");
