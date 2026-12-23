import { lintDesign } from "../src/compiler/designLint";
import { formatDiagnostic } from "../src/schema/diagnostics";
import { flagString, parseArgs, readJson } from "./lib";

/**
 * Design lint: contrast (WCAG), overlapping text, caption length, short
 * visibility and small text. Exit code 1 on error-level findings.
 *
 * Usage: npm run lint:design -- examples/*.json [--max-warnings 0] [--json]
 */
const args = parseArgs(process.argv.slice(2));
const files = args.positionals;
if (files.length === 0) {
  console.error("用法: npm run lint:design -- <spec.json> [更多文件] [--max-warnings N] [--json]");
  process.exit(2);
}
const maxWarningsFlag = flagString(args, "max-warnings");
const maxWarnings = maxWarningsFlag !== undefined ? Number(maxWarningsFlag) : Number.POSITIVE_INFINITY;
const asJson = args.flags["json"] === true;

let errors = 0;
let warnings = 0;
const summaries: unknown[] = [];

for (const file of files) {
  const result = lintDesign(readJson(file));
  const fileErrors = result.diagnostics.filter((item) => item.severity === "error").length;
  const fileWarnings = result.diagnostics.filter((item) => item.severity === "warning").length;
  errors += fileErrors;
  warnings += fileWarnings;
  if (asJson) {
    summaries.push({ file, ...result });
    continue;
  }
  const flag = fileErrors > 0 ? "✗" : fileWarnings > 0 ? "!" : "✓";
  console.log(
    `${flag} ${file}: ${result.checked.scenes} 场景 / ${result.checked.elements} 元素 / ${result.checked.captions} 字幕 · ${fileErrors} 错误 / ${fileWarnings} 警告`,
  );
  for (const item of result.diagnostics) console.log(`   ${formatDiagnostic(item)}`);
  if (args.flags["contrast"] === true) {
    for (const entry of result.contrast) {
      console.log(`   ${entry.level === "pass" ? "·" : "!"} ${entry.name}: ${entry.ratio}:1`);
    }
  }
}

if (asJson) {
  console.log(JSON.stringify({ files: summaries, errors, warnings }, null, 2));
} else {
  console.log(`\n设计审查: ${files.length} 个文件 · ${errors} 错误 / ${warnings} 警告（警告上限 ${Number.isFinite(maxWarnings) ? maxWarnings : "不限"}）`);
}
process.exit(errors > 0 || warnings > maxWarnings ? 1 : 0);
