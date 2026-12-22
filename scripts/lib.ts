import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compileSpec, type CompileResult } from "../src/compiler/compile";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { VideoSpecSchema, type VideoSpec } from "../src/schema/spec";
import type { Timeline } from "../src/compiler/timeline";

export interface CliArgs {
  flags: Record<string, string | boolean>;
  positionals: string[];
}

export function parseArgs(argv: string[]): CliArgs {
  const flags: Record<string, string | boolean> = {};
  const positionals: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i] as string;
    if (item.startsWith("--")) {
      const body = item.slice(2);
      const eq = body.indexOf("=");
      if (eq >= 0) {
        flags[body.slice(0, eq)] = body.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags[body] = next;
          i += 1;
        } else {
          flags[body] = true;
        }
      }
    } else {
      positionals.push(item);
    }
  }
  return { flags, positionals };
}

export function flagString(
  args: CliArgs,
  name: string,
  fallback?: string,
): string | undefined {
  const value = args.flags[name];
  if (typeof value === "string") return value;
  if (value === true) return "";
  return fallback;
}

export function flagNumber(args: CliArgs, name: string): number | undefined {
  const value = flagString(args, name);
  if (value === undefined || value === "") return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`--${name} 需要数字，收到 ${value}`);
  return parsed;
}

export function flagBool(args: CliArgs, name: string): boolean {
  return args.flags[name] === true || args.flags[name] === "true";
}

export function readJson(path: string): unknown {
  const absolute = resolve(path);
  if (!existsSync(absolute)) throw new Error(`文件不存在: ${absolute}`);
  return JSON.parse(readFileSync(absolute, "utf8")) as unknown;
}

/** Parses and validates a spec file; throws with readable messages. */
export function readSpec(path: string): VideoSpec {
  return VideoSpecSchema.parse(readJson(path));
}

export function compileFile(path: string): CompileResult {
  return compileSpec(readJson(path));
}

export function requireCli(...values: (string | undefined)[]): void {
  const missing = values.some((value) => value === undefined || value === "");
  if (missing) {
    console.error("缺少参数。用法见 README.md");
    process.exit(2);
  }
}

/** Checks that every declared asset exists under public/ (compiler does no I/O). */
export function missingAssets(timeline: Timeline, publicDir = resolve("public")): string[] {
  const missing: string[] = [];
  for (const asset of timeline.assets) {
    const path = resolve(publicDir, asset.localPath);
    if (!existsSync(path)) missing.push(`${asset.id}: ${asset.localPath}`);
  }
  return missing;
}

export function printCompileFailure(result: Extract<CompileResult, { ok: false }>): void {
  console.error(formatDiagnostics(result.diagnostics));
}
