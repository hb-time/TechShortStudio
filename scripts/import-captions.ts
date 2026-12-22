import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { checkCues, cuesToNarration, parseSubtitles } from "../src/compiler/subtitles";
import { compileSpec } from "../src/compiler/compile";
import { computeSceneRanges } from "../src/compiler/validate";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { VideoSpecSchema } from "../src/schema/spec";
import { flagString, parseArgs, readJson, requireCli } from "./lib";

const args = parseArgs(process.argv.slice(2));
const specPath = flagString(args, "spec");
const captionsPath = flagString(args, "captions") ?? flagString(args, "subs");
const out = flagString(args, "out");
const keepExisting = args.flags["keep-existing"] === true;
requireCli(specPath, captionsPath, out);

const spec = VideoSpecSchema.parse(readJson(specPath as string));
const cues = parseSubtitles(readFileSync(resolve(captionsPath as string), "utf8"));
if (cues.length === 0) {
  console.error(`没有从 ${captionsPath} 解析出任何字幕`);
  process.exit(1);
}
for (const problem of checkCues(cues)) console.error(`✗ ${problem.message}`);

// Narration ids referenced by scenes must keep existing when merging.
const narration = keepExisting
  ? [...spec.narration, ...cuesToNarration(cues)]
  : cuesToNarration(cues);
let scenes = spec.scenes;
if (!keepExisting) {
  // Re-associate scenes with the imported cues by time overlap.
  const fps = spec.output.fps;
  const { ranges } = computeSceneRanges(spec.scenes);
  scenes = spec.scenes.map((scene, index) => {
    const range = ranges[index];
    if (!range) return scene;
    const startMs = (range.start / fps) * 1000;
    const endMs = (range.end / fps) * 1000;
    const ids = cues
      .filter((cue) => cue.startMs < endMs && cue.endMs > startMs)
      .map((cue) => `sub-${cue.index}`);
    return { ...scene, narrationIds: ids };
  });
}
const next = { ...spec, narration, scenes };

const result = compileSpec(next);
if (!result.ok) {
  console.error(formatDiagnostics(result.diagnostics));
  process.exit(1);
}

const output = resolve(out as string);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(next, null, 2) + "\n", "utf8");
console.log(
  `✓ ${out}: 导入 ${cues.length} 条字幕${keepExisting ? "（保留原有旁白）" : ""} · 编译 ${result.timeline.durationInFrames} 帧 · ${result.diagnostics.length} 警告`,
);
