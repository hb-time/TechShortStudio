import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { compileSpec } from "../src/compiler/compile";
import { migrateSpec } from "../src/schema/migrate";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { flagString, parseArgs, readJson, requireCli } from "./lib";

/**
 * Upgrades a spec file to the current schema version (0.1 → 0.2) and verifies
 * it compiles afterwards.
 * Usage: npm run migrate -- --spec examples/rest-api.json --out out/rest-api-0.2.json
 */
const args = parseArgs(process.argv.slice(2));
const specPath = flagString(args, "spec") ?? args.positionals[0];
requireCli(specPath);
const raw = readJson(specPath as string);
const result = migrateSpec(raw);
const compiled = compileSpec(result.raw);
if (!compiled.ok) {
  console.error(formatDiagnostics(compiled.diagnostics));
  process.exit(1);
}
for (const note of result.notes) console.log(`· ${note}`);
if (!result.migrated) console.log(`· 无需迁移（schemaVersion=${result.from ?? "缺失"}）`);
const out = flagString(args, "out");
if (out) {
  const output = resolve(out);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(result.raw, null, 2)}\n`, "utf8");
  console.log(`✓ ${out}: schemaVersion ${result.from ?? "?"} → ${result.to} · 编译 ${compiled.timeline.durationInFrames} 帧`);
} else {
  console.log(`✓ schemaVersion ${result.from ?? "?"} → ${result.to}（未写文件；加 --out 保存）`);
}
