import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { relayoutSpec } from "../src/compiler/relayout";
import { compileSpec } from "../src/compiler/compile";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { VideoSpecSchema } from "../src/schema/spec";
import { flagNumber, flagString, parseArgs, readJson, requireCli } from "./lib";

const args = parseArgs(process.argv.slice(2));
const specPath = flagString(args, "spec") ?? args.positionals[0];
const width = flagNumber(args, "width");
const height = flagNumber(args, "height");
const out = flagString(args, "out");
requireCli(specPath, out);
if (!width || !height) {
  console.error("需要 --width 和 --height，例如 --width 1920 --height 1080");
  process.exit(2);
}

const parsed = VideoSpecSchema.safeParse(readJson(specPath as string));
if (!parsed.success) {
  console.error(parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n"));
  process.exit(1);
}

const density = flagString(args, "density");
if (density !== undefined && !["compact", "normal", "roomy"].includes(density)) {
  console.error("--density 只能是 compact / normal / roomy");
  process.exit(2);
}
const columnsRaw = flagNumber(args, "columns");
if (columnsRaw !== undefined && ![1, 2, 3].includes(columnsRaw)) {
  console.error("--columns 只能是 1 / 2 / 3");
  process.exit(2);
}

const relaid = relayoutSpec(parsed.data, {
  width,
  height,
  spread: args.flags["spread"] === true,
  columns: columnsRaw as 1 | 2 | 3 | undefined,
  density: density as "compact" | "normal" | "roomy" | undefined,
});
const result = compileSpec(relaid);
if (!result.ok) {
  console.error(formatDiagnostics(result.diagnostics));
  process.exit(1);
}

const output = resolve(out as string);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(relaid, null, 2) + "\n", "utf8");
console.log(
  `✓ ${out}: ${parsed.data.id} ${parsed.data.output.width}x${parsed.data.output.height} → ${width}x${height} · ${result.timeline.durationInFrames} 帧 · ${result.timeline.scenes.length} 场景 · ${result.diagnostics.length} 警告`,
);
