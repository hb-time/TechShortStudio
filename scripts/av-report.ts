/**
 * Generate a verification report for a rendered MP4:
 * probe metadata, file SHA-256, loudness / true-peak checks, and event-vs-waveform
 * A/V sync analysis.
 *
 * Usage:
 *   npx tsx scripts/av-report.ts --file out/render.mp4 --spec examples/rest-api.json [--out out/report.json]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { analyzeVideoFile } from "../studio/server/avReport";
import { flagString, parseArgs } from "./lib";

const args = parseArgs(process.argv.slice(2));
const file = flagString(args, "file") ?? args.positionals[0];
const specPath = flagString(args, "spec") ?? args.positionals[1];
const outPath = flagString(args, "out");
const scaleRaw = flagString(args, "scale");
const scale = scaleRaw === undefined ? 1 : Number(scaleRaw);
if (!file || !specPath) {
  console.error("用法：npx tsx scripts/av-report.ts --file <video.mp4> --spec <spec.json> [--out report.json] [--scale 1]");
  process.exit(2);
}
if (!Number.isFinite(scale) || scale <= 0 || scale > 2) {
  console.error("--scale 必须在 (0, 2]");
  process.exit(2);
}
const spec = JSON.parse(readFileSync(resolve(specPath), "utf8")) as unknown;
const report = await analyzeVideoFile(resolve(file), spec, { scale });
const serialized = `${JSON.stringify(report, null, 2)}\n`;
if (outPath) {
  const abs = resolve(outPath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, serialized, "utf8");
}
console.log(
  JSON.stringify(
    {
      file: report.file,
      ok: report.ok,
      sha256: report.sha256,
      bytes: report.bytes,
      loudness: report.loudness,
      sync: report.sync ? { ok: report.sync.ok, events: report.sync.events.length, maxAbsOffsetFrames: report.sync.maxAbsOffsetFrames } : null,
      checks: report.checks,
    },
    null,
    2,
  ),
);
if (!report.ok) process.exit(1);
