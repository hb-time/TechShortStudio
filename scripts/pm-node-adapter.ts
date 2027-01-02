/**
 * Shell-side adapter for TechShort Programatter Pack read-only matters.
 *
 * Usage (called by pm-node from the repository root cwd):
 *   tsx scripts/pm-node-adapter.ts <matter> [--flag value ...]
 *
 * Every Matter emits one JSON document on stdout. Errors exit non-zero after
 * printing a structured failure envelope.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compileSpec } from "../src/compiler/compile";
import { lintDesign } from "../src/compiler/designLint";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { listCommandDefinitions, toJsonSchema } from "../src/programatter/commands";
import { buildPmUri, parsePmUri } from "../src/programatter/resources";
import { ProgramatterError, failureResult, successResult } from "../src/programatter/errors";
import { getProjectIdentity } from "../studio/server/programatter";
import { runRenderPreflight } from "../studio/server/renderPreflight";
import { analyzeVideoFile } from "../studio/server/avReport";
import { missingAssetsFor } from "../studio/server/workspace";
import { VideoSpecSchema, type VideoSpec } from "../src/schema/spec";

const root = resolve(process.cwd());

function parseArgs(argv: string[]): { matter: string; flags: Record<string, string>; positionals: string[] } {
  const [matter = "", ...rest] = argv;
  const flags: Record<string, string> = {};
  const positionals: string[] = [];
  for (let index = 0; index < rest.length; index += 1) {
    const item = rest[index] as string;
    if (item.startsWith("--")) {
      const key = item.slice(2);
      const value = rest[index + 1];
      if (value === undefined) {
        flags[key] = "true";
      } else {
        flags[key] = value;
        index += 1;
      }
    } else {
      positionals.push(item);
    }
  }
  return { matter, flags, positionals };
}

function boolFlag(flags: Record<string, string>, key: string, fallback = false): boolean {
  const value = flags[key];
  if (value === undefined || value === "") return fallback;
  return value === "true" || value === "1" || value === "yes";
}

function intFlag(flags: Record<string, string>, key: string, fallback: number): number {
  const value = Number(flags[key]);
  return Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function resolveProjectPath(resource: string): string {
  if (!resource) throw new ProgramatterError("INVALID_ARGUMENT", "缺少工程资源");
  if (!resource.startsWith("pm://")) {
    const normalized = resource.replace(/^\.\//, "").replace(/\\/g, "/");
    if (!/^(examples|studio\/projects|studio\/exports\/previews)\//.test(normalized)) {
      throw new ProgramatterError("RESOURCE_PATH_FORBIDDEN", `项目路径不在允许目录: ${normalized}`);
    }
    return normalized;
  }
  const parsed = parsePmUri(resource);
  if (parsed.kind !== "project") throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", "需要 project 资源 URI");
  if (parsed.project?.mode === "current" || parsed.alias === "current-project") {
    throw new ProgramatterError("RESOURCE_ALIAS_UNRESOLVED", "Shell adapter 无法解析 @current；请传入具体 project 资源 URI", {
      suggestedActions: ["使用 pm://techshort/projects/examples/... 或 studio/projects/..."],
    });
  }
  if (parsed.project?.mode === "path" && parsed.project.path) return parsed.project.path;
  if (parsed.project?.mode === "uid" && parsed.project.uid) {
    const identity = getProjectIdentity(root, { uid: parsed.project.uid });
    if (!identity) throw new ProgramatterError("RESOURCE_NOT_FOUND", `找不到项目身份 ${parsed.project.uid}`);
    return identity.path;
  }
  throw new ProgramatterError("RESOURCE_INVALID", `无效 project URI: ${resource}`);
}

function readSpecFile(relPath: string): unknown {
  const abs = resolve(root, relPath);
  if (!existsSync(abs)) throw new ProgramatterError("RESOURCE_NOT_FOUND", `项目文件不存在: ${relPath}`);
  try {
    return JSON.parse(readFileSync(abs, "utf8")) as unknown;
  } catch (error) {
    throw new ProgramatterError("VALIDATION_FAILED", `项目 JSON 无法解析: ${relPath}`, { details: { error: (error as Error).message } });
  }
}

function resolveVideoFile(resource: string): { file: string; specFromJob?: unknown; scale?: number } {
  if (!resource) throw new ProgramatterError("INVALID_ARGUMENT", "缺少视频资源");
  if (!resource.startsWith("pm://")) {
    const normalized = resource.replace(/^\.\//, "").replace(/\\/g, "/");
    if (!/^(out|studio\/exports)\//.test(normalized) || normalized.includes("..")) {
      throw new ProgramatterError("RESOURCE_PATH_FORBIDDEN", `视频文件不在允许输出目录: ${normalized}`);
    }
    return { file: resolve(root, normalized) };
  }
  const parsed = parsePmUri(resource);
  if (parsed.kind === "file") {
    const rel = parsed.filePath ?? "";
    if (!/^(out|studio\/exports)\//.test(rel) || rel.includes("..")) throw new ProgramatterError("RESOURCE_PATH_FORBIDDEN", `文件资源不在允许输出目录: ${rel}`);
    return { file: resolve(root, rel) };
  }
  if (parsed.kind === "job" && parsed.jobId) {
    const jobsFile = resolve(root, "studio/renders/jobs.json");
    if (!existsSync(jobsFile)) throw new ProgramatterError("RESOURCE_NOT_FOUND", "渲染历史不存在");
    const jobs = JSON.parse(readFileSync(jobsFile, "utf8")) as Array<{
      id: string;
      status: string;
      request?: { outputPath?: string; scale?: number };
      metadata?: { file?: string; width?: number; height?: number };
    }>;
    const job = Array.isArray(jobs) ? jobs.find((item) => item.id === parsed.jobId) : undefined;
    if (!job) throw new ProgramatterError("JOB_NOT_FOUND", `任务 ${parsed.jobId} 不存在`);
    if (job.status !== "done") throw new ProgramatterError("JOB_NOT_FOUND", `任务 ${parsed.jobId} 状态为 ${job.status}，未完成`, { details: { status: job.status } });
    const rel = job.request?.outputPath ?? "";
    if (!rel) throw new ProgramatterError("RESOURCE_NOT_FOUND", "任务缺少输出路径");
    let specFromJob: unknown;
    const specFile = resolve(root, "studio/renders/specs", `${parsed.jobId}.json`);
    if (existsSync(specFile)) {
      try {
        specFromJob = (JSON.parse(readFileSync(specFile, "utf8")) as { spec?: unknown }).spec;
      } catch {
        specFromJob = undefined;
      }
    }
    return { file: resolve(root, rel), specFromJob, scale: typeof job.request?.scale === "number" ? job.request.scale : 1 };
  }
  throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", "需要 job 或 file 资源 URI");
}

function commandJson(def: ReturnType<typeof listCommandDefinitions>[number], includeSchema: boolean, includeExamples: boolean): Record<string, unknown> {
  return {
    type: def.type,
    resource: buildPmUri(["commands", def.type]),
    category: def.category,
    title: def.title,
    description: def.description,
    tier: def.baseTier,
    baseTier: def.baseTier,
    requiresApproval: true,
    mutates: def.mutates,
    undoable: def.undoable,
    supportedResources: def.supportedResources,
    resourceFields: def.resourceFields,
    preconditions: def.preconditions,
    validation: def.validation,
    effects: def.effects,
    availability: def.availability,
    version: def.version,
    ...(includeSchema ? { inputSchema: toJsonSchema(def.inputSchema), riskSchemaVersion: 1 } : {}),
    ...(includeExamples ? { example: def.example, exampleProject: def.exampleProject ?? null } : {}),
  };
}

async function main(): Promise<void> {
  const { matter, flags } = parseArgs(process.argv.slice(2));
  const requestId = undefined;
  switch (matter) {
    case "video.preflight": {
      const resource = flags.resource ?? "";
      let spec: unknown = undefined;
      if (resource) {
        const path = resolveProjectPath(resource);
        spec = readSpecFile(path);
      }
      const preflight = await runRenderPreflight({ root, spec });
      process.stdout.write(`${JSON.stringify(successResult(requestId, { ok: true, status: preflight.status, preflight, data: preflight }))}\n`);
      return;
    }
    case "video.validate": {
      const path = resolveProjectPath(flags.resource ?? "");
      const raw = readSpecFile(path);
      const compiled = compileSpec(raw);
      if (!compiled.ok) {
        const diagnostics = compiled.diagnostics;
        throw new ProgramatterError("VALIDATION_FAILED", formatDiagnostics(diagnostics), { details: { resource: buildPmUri(["projects", ...path.split("/")]), diagnostics } });
      }
      const timeline = compiled.timeline;
      const parsedSpec = VideoSpecSchema.parse(raw) as VideoSpec;
      const missing = missingAssetsFor(root, parsedSpec);
      if (missing.length > 0) {
        throw new ProgramatterError("VALIDATION_FAILED", `缺少素材: ${missing.map((item) => `${item.assetId}: ${item.localPath}`).join("; ")}`, {
          details: { missingAssets: missing, diagnostics: compiled.diagnostics },
        });
      }
      process.stdout.write(
        `${JSON.stringify(
          successResult(requestId, {
            ok: true,
            project: buildPmUri(["projects", ...path.split("/")]),
            data: {
              specId: timeline.specId,
              template: timeline.template,
              width: timeline.width,
              height: timeline.height,
              fps: timeline.fps,
              durationInFrames: timeline.durationInFrames,
              durationSec: timeline.durationInFrames / timeline.fps,
              stats: timeline.stats,
              diagnostics: compiled.diagnostics,
              warnings: compiled.diagnostics.filter((item) => item.severity === "warning").map((item) => item.message),
              validationPassed: true,
            },
          }),
        )}\n`,
      );
      return;
    }
    case "video.designLint": {
      const path = resolveProjectPath(flags.resource ?? "");
      const maxWarnings = intFlag(flags, "maxWarnings", -1);
      const raw = readSpecFile(path);
      const result = lintDesign(raw);
      const errors = result.diagnostics.filter((item) => item.severity === "error").length;
      const warnings = result.diagnostics.filter((item) => item.severity === "warning").length;
      if (errors > 0 || (maxWarnings >= 0 && warnings > maxWarnings)) {
        throw new ProgramatterError("VALIDATION_FAILED", `设计检查未通过：${errors} errors / ${warnings} warnings`, {
          details: { errors, warnings, maxWarnings, diagnostics: result.diagnostics, contrast: result.contrast },
        });
      }
      process.stdout.write(
        `${JSON.stringify(
          successResult(requestId, {
            ok: true,
            project: buildPmUri(["projects", ...path.split("/")]),
            data: { ...result, errors, warnings, maxWarnings },
          }),
        )}\n`,
      );
      return;
    }
    case "video.avReport": {
      const video = resolveVideoFile(flags.videoResource ?? "");
      let specRaw: unknown;
      if (flags.specResource) {
        specRaw = readSpecFile(resolveProjectPath(flags.specResource));
      } else if (video.specFromJob) {
        specRaw = video.specFromJob;
      } else {
        throw new ProgramatterError("INVALID_ARGUMENT", "video.avReport 需要 specResource");
      }
      const report = await analyzeVideoFile(video.file, specRaw, { assetRoot: root, scale: video.scale ?? 1 });
      const reportResource = buildPmUri(["files", ...video.file.replace(`${root}/`, "").split("/")]);
      const response = successResult(requestId, {
        ok: report.ok,
        data: { report, reportResource, videoResource: flags.videoResource, checks: report.checks, loudness: report.loudness, sync: report.sync },
      });
      process.stdout.write(`${JSON.stringify(response)}\n`);
      if (!report.ok) process.exitCode = 1;
      return;
    }
    case "studio.listCommands": {
      const category = flags.category && flags.category !== "all" ? flags.category : undefined;
      const tier = flags.tier && flags.tier !== "all" ? flags.tier : undefined;
      const type = flags.type || undefined;
      const query = flags.query || undefined;
      const availability = flags.availability && flags.availability !== "all" ? flags.availability : undefined;
      const includeSchema = boolFlag(flags, "includeSchema", true);
      const includeExamples = boolFlag(flags, "includeExamples", true);
      const limit = Math.max(1, Math.min(500, intFlag(flags, "limit", 100)));
      const cursor = Math.max(0, intFlag(flags, "cursor", 0));
      const all = listCommandDefinitions({ category, tier, type, query, availability });
      const slice = all.slice(cursor, cursor + limit);
      const categories: Record<string, number> = {};
      const tiers: Record<string, number> = { L1: 0, L2: 0 };
      for (const item of all) {
        categories[item.category] = (categories[item.category] ?? 0) + 1;
        const tierValue = item.riskEvaluator(item.example);
        tiers[tierValue] = (tiers[tierValue] ?? 0) + 1;
      }
      process.stdout.write(
        `${JSON.stringify(
          successResult(requestId, {
            ok: true,
            data: {
              version: "1",
              catalogResource: buildPmUri(["commands"]),
              total: all.length,
              count: slice.length,
              commands: slice.map((item) => commandJson(item, includeSchema, includeExamples)),
              categories,
              tiers,
              nextCursor: cursor + limit < all.length ? String(cursor + limit) : null,
            },
          }),
        )}\n`,
      );
      return;
    }
    default:
      throw new ProgramatterError("COMMAND_NOT_SUPPORTED", `Shell adapter 不支持 Matter: ${matter}`);
  }
}

main().catch((error) => {
  process.stdout.write(`${JSON.stringify(failureResult(error, undefined, { shellAdapter: true }))}\n`);
  process.exitCode = 1;
});
