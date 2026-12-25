/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Provenance manifest for the motion deliverables.
 *
 * Records, per work: commit SHA, dirty-tree state, VideoSpec SHA-256, MP4 SHA-256,
 * ffprobe stream data, a full decode pass and the review/process record hashes.
 *
 * Usage: npx tsx scripts/motion-provenance.ts
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(process.cwd());
const WORKS = [
  { key: "product", spec: "docs/studio/motion-design/product/final-video-spec.json", film: "docs/studio/motion-design/product/product.mp4" },
  { key: "technical", spec: "docs/studio/motion-design/technical/final-video-spec.json", film: "docs/studio/motion-design/technical/technical.mp4" },
  { key: "brand", spec: "docs/studio/motion-design/brand/final-video-spec.json", film: "docs/studio/motion-design/brand/brand.mp4" },
];

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(resolve(ROOT, file))).digest("hex");
}

function probe(file: string): any {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "-count_frames", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}

function decode(file: string): { ok: boolean; errors: string } {
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(ROOT, file), "-f", "null", "-"], { encoding: "utf8" });
  return { ok: result.status === 0 && result.stderr.trim() === "", errors: result.stderr.trim().slice(0, 600) };
}

const commit = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
const status = spawnSync("git", ["status", "--porcelain"], { encoding: "utf8" })
  .stdout.split("\n")
  .filter((line) => line.trim().length > 0 && !line.includes("docs/studio/motion-design/provenance.json"))
  .join("\n");

const manifest = {
  commit,
  dirty: status.length > 0,
  generatedAt: new Date().toISOString(),
  works: WORKS.map((work) => {
    const streams = probe(work.film);
    const video = streams.streams.find((s: any) => s.codec_type === "video");
    const audio = streams.streams.find((s: any) => s.codec_type === "audio");
    return {
      key: work.key,
      spec: work.spec,
      specSha256: sha256(work.spec),
      film: work.film,
      filmSha256: sha256(work.film),
      reviewSha256: sha256(`docs/studio/motion-design/${work.key}/review.json`),
      processSha256: sha256(`docs/studio/motion-design/${work.key}/process.md`),
      reportSha256: sha256(`docs/studio/motion-design/${work.key}/report.json`),
      video: { codec: video?.codec_name, width: video?.width, height: video?.height, frames: Number(video?.nb_frames), fps: video?.r_frame_rate },
      audio: { codec: audio?.codec_name, sampleRate: Number(audio?.sample_rate), channels: audio?.channels },
      durationSec: Number(streams.format?.duration),
      decode: decode(work.film),
    };
  }),
};

writeFileSync(resolve(ROOT, "docs/studio/motion-design/provenance.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
for (const work of manifest.works) {
  console.log(`${work.key}: ${work.video.width}×${work.video.height} ${work.video.frames}f ${work.video.codec}/${work.audio.codec} decode=${work.decode.ok} film=${work.filmSha256.slice(0, 12)} spec=${work.specSha256.slice(0, 12)}`);
}
console.log(`commit ${commit.slice(0, 12)} dirty=${manifest.dirty}`);
