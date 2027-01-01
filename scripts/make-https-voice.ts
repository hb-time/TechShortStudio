/**
 * Offline Chinese voiceover for the HTTPS film (Windows SAPI, Huihui zh-CN).
 *
 * Synthesizes every narration line, measures it, and writes the final editable
 * spec with voice assets and end-times fitted inside the fixed 35s timeline.
 * Scene durations do NOT change (unlike the generic make-voiceover script).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileSpec } from "../src/compiler/compile";
import { formatDiagnostics } from "../src/schema/diagnostics";

const SPEC = "examples/https-first-request-2026.json";
const PREFIX = "https-first-request-2026-";
const RATE = Number(process.argv[2] ?? 1);
const VOICE_DIR = resolve("public/assets/voice");
mkdirSync(VOICE_DIR, { recursive: true });

const synth = spawnSync(
  "powershell",
  ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "scripts/sapi-voice.ps1", "-Spec", SPEC, "-OutDir", VOICE_DIR, "-Rate", String(RATE), "-Prefix", PREFIX],
  { encoding: "utf8" },
);
if (synth.status !== 0) {
  console.error(synth.stdout);
  console.error(synth.stderr);
  throw new Error("SAPI voice synthesis failed");
}

function durationMs(file: string): number {
  const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", file], { encoding: "utf8" });
  const value = Number(probe.stdout.trim());
  if (!Number.isFinite(value) || value <= 0) throw new Error(`cannot measure ${file}`);
  return Math.round(value * 1000);
}

interface VoiceAssetLike {
  id?: string;
  localPath?: string;
  type?: string;
  license?: string;
  attribution?: string;
  synthetic?: boolean;
  [key: string]: unknown;
}

interface NarrationLineLike {
  id: string;
  startMs: number;
  endMs?: number;
  audioAssetId?: string;
  [key: string]: unknown;
}

interface HttpsSpecLike {
  narration?: NarrationLineLike[];
  assets?: VoiceAssetLike[];
  [key: string]: unknown;
}

const spec = JSON.parse(readFileSync(SPEC, "utf8")) as HttpsSpecLike;
const narration = spec.narration ?? [];
const voiceAssets: VoiceAssetLike[] = [];
const measured: { id: string; start: number; dur: number; end: number; maxEnd: number; fits: boolean }[] = [];

for (let i = 0; i < narration.length; i += 1) {
  const line = narration[i]!;
  const file = resolve(VOICE_DIR, `${PREFIX}${line.id}.wav`);
  const dur = durationMs(file);
  const nextStart = i + 1 < narration.length ? narration[i + 1]!.startMs : 35000;
  const maxEnd = nextStart - 120;
  const naturalEnd = line.startMs + dur + 60;
  const end = Math.round(Math.min(naturalEnd, maxEnd));
  line.endMs = end;
  line.audioAssetId = `voice-${line.id}`;
  voiceAssets.push({
    id: `voice-${line.id}`,
    localPath: `assets/voice/${PREFIX}${line.id}.wav`,
    type: "audio",
    license: "system-voice (local use)",
    attribution: "Windows SAPI 离线合成语音（Microsoft Huihui zh-CN）；不随仓库分发语音模型",
    synthetic: true,
  });
  measured.push({ id: line.id, start: line.startMs, dur, end, maxEnd, fits: naturalEnd <= maxEnd + 1 });
}

spec.assets = [...(spec.assets ?? []).filter((asset) => !String(asset.id).startsWith("voice-")), ...voiceAssets];
writeFileSync(SPEC, `${JSON.stringify(spec, null, 2)}\n`, "utf8");

const compiled = compileSpec(spec);
if (!compiled.ok) {
  console.error(formatDiagnostics(compiled.diagnostics));
  process.exit(1);
}
for (const item of measured) {
  console.log(`${item.fits ? "OK " : "TIGHT"} ${item.id}: start ${item.start}ms + ${item.dur}ms -> end ${item.end}ms (max ${item.maxEnd})`);
}
console.log(`✓ ${SPEC}: ${compiled.timeline.durationInFrames} frames / ${compiled.timeline.stats.durationSec.toFixed(2)}s · ${voiceAssets.length} voice assets · rate ${RATE}`);
