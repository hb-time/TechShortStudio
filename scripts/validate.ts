import { compileSpec } from "../src/compiler/compile";
import { formatDiagnostics } from "../src/schema/diagnostics";
import {
  missingAssets,
  parseArgs,
  readJson,
} from "./lib";

const args = parseArgs(process.argv.slice(2));
const files = args.positionals;
if (files.length === 0) {
  console.error("用法: npm run validate -- examples/rest-api.json [更多文件]");
  process.exit(2);
}

let failed = false;
for (const file of files) {
  const result = compileSpec(readJson(file));
  if (!result.ok) {
    console.error(`✗ ${file}`);
    console.error(formatDiagnostics(result.diagnostics));
    failed = true;
    continue;
  }
  const missing = missingAssets(result.timeline);
  for (const item of missing) {
    console.error(`✗ ${file}: 素材缺失 ${item}（public/ 下找不到）`);
    failed = true;
  }
  const warnings = result.diagnostics;
  const stats = result.timeline.stats;
  console.log(
    `✓ ${file}: ${result.timeline.specId} · ${result.timeline.template} · ${result.timeline.width}x${result.timeline.height}@${result.timeline.fps} · ${stats.totalFrames} 帧 / ${stats.durationSec.toFixed(2)}s · ${stats.sceneCount} 场景 · ${stats.elementCount} 元素 · ${stats.actionCount} 动作 · ${stats.captionCount} 字幕 · ${stats.audioEventCount} 音频 · ${stats.beatCount} 拍 · ${warnings.length} 警告`,
  );
  if (warnings.length > 0) console.log(formatDiagnostics(warnings));
}

process.exit(failed ? 1 : 0);
