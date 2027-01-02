/**
 * Programatter contract gate: validates pack manifests with the real PM Node
 * binary, inspects matters/commands through PM Node, and writes reproducible
 * contract evidence to docs/programatter/contract.json.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolvePmNodeBinary } from "./pm-node-bin";

function run(args: string[]): { status: number; stdout: string; stderr: string } {
  const pm = resolvePmNodeBinary();
  const result = spawnSync(pm, args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

const failures: string[] = [];
let totalChecks = 0;
function check(ok: boolean, message: string): void {
  totalChecks += 1;
  if (!ok) failures.push(message);
  console.log(`${ok ? "✓" : "✗"} ${message}`);
}

const pm = resolvePmNodeBinary();
const version = run(["--version"]);
check(version.status === 0 && version.stdout.includes("pm-node"), `pm-node version available (${version.stdout.trim()})`);
const validate = run(["validate", "--pack", "pm-pack", "--strict"]);
check(validate.status === 0 && validate.stdout.includes("41 matter"), "pack validates strict with 41 matters");
const list = run(["list", "--pack", "pm-pack", "--json"]);
check(list.status === 0, "pm-node list --json succeeds");
let listJson: { matters?: Array<{ id?: string; kind?: string }> } = {};
try {
  listJson = JSON.parse(list.stdout) as typeof listJson;
} catch {
  failures.push("pm-node list --json returned invalid JSON");
}
const matters = listJson.matters ?? [];
check(matters.length === 41, `pm-node discovers 41 matters (got ${matters.length})`);
check(matters.filter((m) => m.kind === "app").length === 36, "36 app matters discovered");
check(matters.filter((m) => m.kind === "shell").length === 5, "5 shell matters discovered");
const commands = run(["run", "studio.listCommands", "--pack", "pm-pack", "--args", '{"includeSchema":false,"includeExamples":false,"limit":100}', "--json"]);
check(commands.status === 0, "studio.listCommands executes via real PM Node");
let commandOutput: { ok?: boolean; output?: { ok?: boolean; data?: { total?: number; count?: number; commands?: Array<{ type?: string; resource?: string }> } } } = {};
try {
  commandOutput = JSON.parse(commands.stdout) as typeof commandOutput;
} catch {
  failures.push("listCommands output invalid JSON");
}
const catalog = commandOutput.output?.data;
check(commandOutput.ok === true && commandOutput.output?.ok === true, "listCommands returns success envelope");
check(catalog?.total === 40 && catalog?.count === 40, `listCommands exposes 40 EditorCommands (got ${catalog?.total ?? "?"}/${catalog?.count ?? "?"})`);
check(Boolean(catalog?.commands?.some((c) => c.type === "applyMotionPreset" && c.resource === "pm://techshort/commands/applyMotionPreset")), "catalog includes applyMotionPreset resource");
check(Boolean(catalog?.commands?.some((c) => c.type === "applyStagger" && c.resource === "pm://techshort/commands/applyStagger")), "catalog includes applyStagger resource");
const describe = run(["describe", "studio.capabilities", "--pack", "pm-pack", "--json"]);
check(describe.status === 0 && describe.stdout.includes("studioCapabilities"), "pm-node describe resolves app action schema");
const runValidate = run(["run", "video.validate", "--pack", "pm-pack", "--args", '{"resource":"pm://techshort/projects/examples/rest-api.json"}', "--json"]);
check(runValidate.status === 0 && runValidate.stdout.includes('"validationPassed": true'), "video.validate executes via real PM Node shell path");

const preflight = run(["run", "video.preflight", "--pack", "pm-pack", "--args", '{"resource":"pm://techshort/projects/examples/rest-api.json"}', "--json"]);
let preflightOut: { ok?: boolean; output?: { ok?: boolean; status?: string; data?: { status?: string; checks?: unknown[] } } } = {};
try {
  preflightOut = JSON.parse(preflight.stdout) as typeof preflightOut;
} catch {
  failures.push("video.preflight output invalid JSON");
}
check(
  preflight.status === 0 && preflightOut.ok === true && preflightOut.output?.ok === true && typeof preflightOut.output.status === "string" && Array.isArray(preflightOut.output.data?.checks),
  `video.preflight executes via real PM Node shell path (${preflightOut.output?.data?.status ?? "?"})`,
);

const designLint = run(["run", "video.designLint", "--pack", "pm-pack", "--args", '{"resource":"pm://techshort/projects/examples/rest-api.json","maxWarnings":0}', "--json"]);
let lintOut: { ok?: boolean; output?: { ok?: boolean; data?: { errors?: number; warnings?: number } } } = {};
try {
  lintOut = JSON.parse(designLint.stdout) as typeof lintOut;
} catch {
  failures.push("video.designLint output invalid JSON");
}
check(
  designLint.status === 0 && lintOut.ok === true && lintOut.output?.ok === true && lintOut.output.data?.errors === 0 && lintOut.output.data?.warnings === 0,
  "video.designLint executes via real PM Node shell path with 0 errors/0 warnings",
);

const mcpInput = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "pm-contract", version: "1" } } },
  { jsonrpc: "2.0", method: "notifications/initialized", params: {} },
  { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
  { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "studio__listCommands", arguments: { includeSchema: false, includeExamples: false, limit: 5 } } },
]
  .map((line) => JSON.stringify(line))
  .join("\n") + "\n";
const mcp = spawnSync(pm, ["mcp", "--pack", "pm-pack"], { encoding: "utf8", input: mcpInput, timeout: 20000, maxBuffer: 16 * 1024 * 1024 });
const mcpLines = mcp.stdout.trim().split("\n").filter(Boolean);
const mcpResponses = new Map<number, { id?: number; result?: { serverInfo?: { name?: string }; tools?: Array<{ name?: string }>; content?: Array<{ text?: string }> } }>();
for (const line of mcpLines) {
  try {
    const parsed = JSON.parse(line) as { id?: number; result?: { serverInfo?: { name?: string }; tools?: Array<{ name?: string }>; content?: Array<{ text?: string }> } };
    if (typeof parsed.id === "number") mcpResponses.set(parsed.id, parsed);
  } catch {
    failures.push("pm-node mcp returned non-JSON line");
  }
}
const mcpInit = mcpResponses.get(1);
const mcpTools = mcpResponses.get(2);
const mcpCall = mcpResponses.get(3);
const mcpToolNames: string[] = Array.isArray(mcpTools?.result?.tools) ? mcpTools.result.tools.map((tool) => String(tool.name ?? "")) : [];
let mcpCatalog: { ok?: boolean; data?: { total?: number; count?: number } } = {};
try {
  mcpCatalog = JSON.parse(String(mcpCall?.result?.content?.[0]?.text ?? "{}")) as typeof mcpCatalog;
} catch {
  failures.push("pm-node mcp tools/call output was not JSON text");
}
check(mcp.status === 0 && mcpInit?.result?.serverInfo?.name === "techshort-engine", "real PM Node MCP server initializes over stdio");
check(mcpToolNames.length === 41 && mcpToolNames.includes("studio__applyCommands") && mcpToolNames.includes("video__validate"), `MCP tools/list exposes 41 mapped tools (got ${mcpToolNames.length})`);
check(mcpCatalog.ok === true && mcpCatalog.data?.total === 40 && mcpCatalog.data?.count === 5, "MCP tools/call studio__listCommands executes real shell matter with pagination");

const report = {
  generatedAt: new Date().toISOString(),
  pmNode: { binary: pm.replace(process.cwd(), "."), version: version.stdout.trim() },
  checks: { total: totalChecks, passed: totalChecks - failures.length, failures },
  pack: { matters: matters.length, app: matters.filter((m) => m.kind === "app").length, shell: matters.filter((m) => m.kind === "shell").length },
  commands: { total: catalog?.total ?? 0 },
  mcp: { tools: mcpToolNames.length, initialized: mcpInit?.result?.serverInfo?.name === "techshort-engine" },
  ok: failures.length === 0,
};
mkdirSync(resolve("docs/programatter"), { recursive: true });
writeFileSync(resolve("docs/programatter/contract.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
if (failures.length > 0) {
  console.error(`\nContract failures:\n${failures.join("\n")}`);
  process.exit(1);
}
console.log(`\n[pm:contract] PASSED ${report.checks.total} checks`);
