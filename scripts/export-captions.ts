import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { compileSpec } from "../src/compiler/compile";
import { toSrt } from "../src/prepare/srt";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { flagString, parseArgs, readJson, requireCli } from "./lib";

/**
 * Exports compiled captions to SRT (round-trips with `npm run captions`).
 * Usage: npm run captions:export -- --spec examples/rest-api.json --out out/rest-api.srt
 */
const args = parseArgs(process.argv.slice(2));
const specPath = flagString(args, "spec") ?? args.positionals[0];
requireCli(specPath);
const compiled = compileSpec(readJson(specPath as string));
if (!compiled.ok) {
  console.error(formatDiagnostics(compiled.diagnostics));
  process.exit(1);
}
const { timeline } = compiled;
const out = flagString(args, "out") ?? `out/${timeline.specId}.srt`;
const output = resolve(out);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, toSrt(timeline.captions, timeline.fps), "utf8");
console.log(`✓ ${out}: ${timeline.captions.length} 条字幕 (${timeline.fps}fps)`);
