import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileSpec } from "../src/compiler/compile";
import { computeSceneRanges } from "../src/compiler/validate";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { VideoSpecSchema } from "../src/schema/spec";
import type { Asset, Narration } from "../src/schema/scene";
import { flagNumber, flagString, parseArgs, readJson, requireCli } from "./lib";

/**
 * Offline voiceover workflow (Windows SAPI):
 * synthesize every narration line, measure it, then re-time scenes to the
 * voice (scene duration never shrinks) and place narration inside its scene.
 */
const args = parseArgs(process.argv.slice(2));
const specPath = flagString(args, "spec");
const out = flagString(args, "out");
const rate = flagNumber(args, "rate") ?? 0;
const marginSec = (flagNumber(args, "margin") ?? 200) / 1000;
const paddingSec = (flagNumber(args, "padding") ?? 600) / 1000;
requireCli(specPath, out);

const spec = VideoSpecSchema.parse(readJson(specPath as string));
const fps = spec.output.fps;
const voiceDir = resolve("public/assets/voice");
mkdirSync(voiceDir, { recursive: true });

const synthesis = spawnSync(
  "powershell",
  ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "scripts/sapi-voice.ps1", "-Spec", specPath as string, "-OutDir", voiceDir, "-Rate", String(rate), "-Prefix", `${spec.id}-`],
  { encoding: "utf8" },
);
if (synthesis.status !== 0) {
  console.error(synthesis.stdout);
  console.error(synthesis.stderr);
  console.error("语音合成失败（需要 Windows SAPI 与已安装的中文语音）。");
  process.exit(1);
}

function durationSec(path: string): number {
  const probe = spawnSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", path],
    { encoding: "utf8" },
  );
  const value = Number(probe.stdout.trim());
  if (!Number.isFinite(value) || value <= 0) throw new Error(`无法测量音频时长: ${path}`);
  return value;
}

const voiceAssets: Asset[] = [];
const voiceDuration = new Map<string, number>();
for (const item of spec.narration) {
  const fileName = `${spec.id}-${item.id}.wav`;
  const path = resolve(voiceDir, fileName);
  voiceDuration.set(item.id, durationSec(path));
  voiceAssets.push({
    id: `voice-${item.id}`,
    localPath: `assets/voice/${fileName}`,
    type: "audio",
    license: "system-voice (local use)",
    attribution: `Windows SAPI 离线合成语音（Microsoft Huihui zh-CN），不随仓库分发原始语音模型`,
    synthetic: true,
  });
}

// Scene owning each narration line (first reference wins).
const owner = new Map<string, number>();
spec.scenes.forEach((scene, index) => {
  for (const id of scene.narrationIds) if (!owner.has(id)) owner.set(id, index);
});

const scenes = spec.scenes.map((scene) => {
  const voiceIds = scene.narrationIds
    .map((id) => voiceDuration.get(id) ?? 0)
    .filter((value) => value > 0);
  if (voiceIds.length === 0) return scene;
  const needed = Math.max(...voiceIds) + marginSec + paddingSec;
  const neededFrames = Math.ceil(needed * fps);
  return { ...scene, durationFrames: Math.max(scene.durationFrames, neededFrames) };
});

const { ranges, totalFrames } = computeSceneRanges(scenes);
const narration: Narration[] = spec.narration.map((item) => {
  const sceneIndex = owner.get(item.id);
  if (sceneIndex === undefined) return item;
  const range = ranges[sceneIndex];
  const duration = voiceDuration.get(item.id) ?? 0;
  if (!range || duration === 0) return item;
  const startMs = Math.round(((range.start / fps) + marginSec) * 1000);
  return {
    ...item,
    startMs,
    endMs: Math.round(startMs + duration * 1000),
    audioAssetId: `voice-${item.id}`,
  };
});

const voiceSpec = {
  ...spec,
  narration,
  assets: [...spec.assets, ...voiceAssets],
  scenes,
  targetDurationSec: Math.round((totalFrames / fps) * 10) / 10,
};

const result = compileSpec(voiceSpec);
if (!result.ok) {
  console.error(formatDiagnostics(result.diagnostics));
  process.exit(1);
}

const outputPath = resolve(out as string);
mkdirSync(resolve(outputPath, ".."), { recursive: true });
writeFileSync(outputPath, JSON.stringify(voiceSpec, null, 2) + "\n", "utf8");
console.log(
  `✓ ${out}: ${spec.narration.length} 句离线语音 · ${ranges.length} 场景 · ${result.timeline.durationInFrames} 帧 / ${result.timeline.stats.durationSec.toFixed(1)}s（原 ${spec.scenes.reduce((sum, scene) => sum + scene.durationFrames, 0)} 帧时长总和）`,
);
for (const [id, duration] of voiceDuration) {
  console.log(`  ${id}: ${duration.toFixed(2)}s`);
}
