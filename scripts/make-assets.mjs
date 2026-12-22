#!/usr/bin/env node
/**
 * Generates every audio asset used by the engine examples.
 * All sounds are synthesized from sine waves with ffmpeg: no third-party
 * samples, no license questions, fully reproducible offline.
 *
 * Levels are defined, not accidental:
 * - music bed: loudnorm to -24 LUFS-I / -9 dBTP (quiet background);
 * - one-shot SFX: peak-normalized to -6 dBFS via volumedetect.
 *
 * Usage: node scripts/make-assets.mjs
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";

const OUT_DIR = resolve("public/assets/audio");
mkdirSync(OUT_DIR, { recursive: true });

const SR = 48000;

/** @param {string[]} args */
function ffmpeg(args) {
  const result = spawnSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args], {
    stdio: ["ignore", "inherit", "inherit"],
  });
  if (result.error) {
    throw new Error(`无法启动 ffmpeg: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`ffmpeg 失败 (exit ${result.status}): ${args.join(" ")}`);
  }
}

function out(name) {
  return resolve(OUT_DIR, name);
}

/** Renders a one-shot to a temp WAV, measures peak, re-encodes at target peak. */
function renderOneShot(name, args, targetPeakDbfs = -6) {
  const temp = resolve(OUT_DIR, `.tmp-${name}.wav`);
  ffmpeg([...args, temp]);
  const probe = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-nostats", "-i", temp, "-af", "volumedetect", "-f", "null", "-"],
    { encoding: "utf8" },
  );
  const match = probe.stderr.match(/max_volume:\s+(-?[\d.]+) dB/);
  if (!match) throw new Error(`无法测量 ${name} 的峰值`);
  const gain = targetPeakDbfs - Number(match[1]);
  ffmpeg([
    "-i", temp,
    "-af", `volume=${gain.toFixed(2)}dB`,
    "-ac", "1", "-b:a", "128k",
    out(name),
  ]);
  unlinkSync(temp);
  console.log(`${name}: 峰值 ${match[1]} dBFS + ${gain.toFixed(1)} dB → ${targetPeakDbfs} dBFS`);
}

// Calm 45s music bed, 196/293.66/392 Hz, slow tremolo, gentle fades.
ffmpeg([
  "-f", "lavfi", "-i", `sine=frequency=196:duration=45:sample_rate=${SR}`,
  "-f", "lavfi", "-i", `sine=frequency=293.66:duration=45:sample_rate=${SR}`,
  "-f", "lavfi", "-i", `sine=frequency=392:duration=45:sample_rate=${SR}`,
  "-filter_complex",
  "[0:a]volume=0.05[a0];[1:a]volume=0.03[a1];[2:a]volume=0.018[a2];" +
    "[a0][a1][a2]amix=inputs=3:duration=longest:normalize=0," +
    "lowpass=f=1400,tremolo=f=0.18:d=0.35," +
    "afade=t=in:st=0:d=2,afade=t=out:st=43:d=2," +
    "loudnorm=I=-24:TP=-9:LRA=7[out]",
  "-map", "[out]", "-ac", "2", "-ar", String(SR), "-b:a", "160k",
  out("bgm-calm-120.mp3"),
]);

// Short UI click.
renderOneShot("click.mp3", [
  "-f", "lavfi", "-i", `sine=frequency=1400:duration=0.06:sample_rate=${SR}`,
  "-af", "afade=t=in:d=0.002,afade=t=out:st=0.03:d=0.03",
]);

// Rising chirp for "request sent".
renderOneShot("send.mp3", [
  "-f", "lavfi", "-i", `aevalsrc=0.32*sin(2*PI*(420+2600*t)*t):d=0.22:s=${SR}`,
  "-af", "afade=t=out:st=0.12:d=0.1",
]);

// Soft ping for "packet arrived".
renderOneShot("arrive.mp3", [
  "-f", "lavfi", "-i", `sine=frequency=880:duration=0.18:sample_rate=${SR}`,
  "-af", "afade=t=out:st=0.06:d=0.12",
]);

// Descending buzz for errors / 404.
renderOneShot("error.mp3", [
  "-f", "lavfi", "-i", `aevalsrc=0.25*sin(2*PI*(220-400*t)*t)+0.12*sin(2*PI*110*t):d=0.35:s=${SR}`,
  "-af", "afade=t=out:st=0.2:d=0.15",
]);

// Two-note confirmation for success.
renderOneShot(
  "success.mp3",
  [
    "-f", "lavfi", "-i", `sine=frequency=660:duration=0.12:sample_rate=${SR}`,
    "-f", "lavfi", "-i", `sine=frequency=990:duration=0.2:sample_rate=${SR}`,
    "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1,afade=t=out:st=0.25:d=0.07",
  ],
);

console.log(`audio assets written to ${OUT_DIR}`);
