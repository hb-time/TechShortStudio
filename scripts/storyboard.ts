import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { compileSpec } from "../src/compiler/compile";
import { renderStoryboard } from "../src/prepare/storyboard";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { VideoSpecSchema } from "../src/schema/spec";
import { flagString, parseArgs, readJson, requireCli } from "./lib";

/**
 * Generates a Markdown storyboard (review document) from a spec.
 * Usage: npm run storyboard -- --spec examples/rest-api.json [--out out/storyboards/rest-api.md]
 */
const args = parseArgs(process.argv.slice(2));
const specPath = flagString(args, "spec") ?? args.positionals[0];
requireCli(specPath);
const spec = VideoSpecSchema.parse(readJson(specPath as string));
const compiled = compileSpec(spec);
if (!compiled.ok) {
  console.error(formatDiagnostics(compiled.diagnostics));
  process.exit(1);
}
const out = flagString(args, "out") ?? `out/storyboards/${spec.id}.md`;
const output = resolve(out);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, renderStoryboard(spec, compiled.timeline), "utf8");
console.log(
  `✓ ${out}: ${compiled.timeline.scenes.length} 场景 · ${compiled.timeline.stats.totalFrames} 帧 / ${compiled.timeline.stats.durationSec.toFixed(2)}s · ${compiled.timeline.stats.captionCount} 字幕`,
);
