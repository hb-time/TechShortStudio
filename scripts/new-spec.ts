import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { compileSpec } from "../src/compiler/compile";
import { scaffoldSpec } from "../src/prepare/scaffold";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { TemplateSchema, ThemeIdSchema } from "../src/schema/common";
import { flagString, parseArgs, requireCli } from "./lib";

/**
 * Creates a new spec file from a template scaffold, validated before writing.
 * Usage: npm run new -- --template mechanism --id my-video [--topic "主题"] [--theme clean-dark] [--out examples/my-video.json]
 */
const args = parseArgs(process.argv.slice(2));
const template = flagString(args, "template") ?? args.positionals[0];
const id = flagString(args, "id") ?? "new-video";
requireCli(template);

const parsedTemplate = TemplateSchema.safeParse(template);
if (!parsedTemplate.success) {
  console.error(`未知模板 "${template}"。可选: ${TemplateSchema.options.join(", ")}`);
  process.exit(2);
}
const themeRaw = flagString(args, "theme");
const theme = ThemeIdSchema.safeParse(themeRaw ?? "clean-light");
if (!theme.success) {
  console.error(`未知主题 "${themeRaw}"。可选: ${ThemeIdSchema.options.join(", ")}`);
  process.exit(2);
}

const spec = scaffoldSpec({
  template: parsedTemplate.data,
  id,
  topic: flagString(args, "topic"),
  themeId: theme.data,
});
const compiled = compileSpec(spec);
if (!compiled.ok) {
  console.error(formatDiagnostics(compiled.diagnostics));
  process.exit(1);
}

const out = flagString(args, "out") ?? `examples/${id}.json`;
const output = resolve(out);
if (existsSync(output) && args.flags["force"] !== true) {
  console.error(`文件已存在: ${out}（加 --force 覆盖）`);
  process.exit(1);
}
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(spec, null, 2)}\n`, "utf8");
console.log(
  `✓ ${out}: ${spec.template} · ${spec.output.width}x${spec.output.height}@${spec.output.fps} · ${compiled.timeline.durationInFrames} 帧 / ${compiled.timeline.stats.durationSec.toFixed(2)}s · ${compiled.diagnostics.length} 警告`,
);
console.log(`下一步: npm run validate -- ${out} && npm run storyboard -- --spec ${out}`);
