import { renameSync, rmSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { runProcessAsync } from "./process";

export interface LoudnessMeasurement {
  integrated: number;
  truePeak: number;
}

export interface LoudnessAsyncOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

function parseEbur128Summary(stderr: string): LoudnessMeasurement {
  const summary = stderr.slice(stderr.lastIndexOf("Summary:"));
  const integrated = summary.match(/I:\s+(-?[\d.]+) LUFS/);
  const truePeak = summary.match(/Peak:\s+(-?[\d.]+) dBFS/);
  if (!integrated || !truePeak) throw new Error(`无法解析 ebur128 输出:\n${summary}`);
  return { integrated: Number(integrated[1]), truePeak: Number(truePeak[1]) };
}

export function measureLoudness(file: string): LoudnessMeasurement {
  const result = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"],
    { encoding: "utf8" },
  );
  if (result.error) throw new Error(`无法运行 ffmpeg: ${result.error.message}`);
  return parseEbur128Summary(result.stderr);
}

export async function measureLoudnessAsync(
  file: string,
  options: LoudnessAsyncOptions = {},
): Promise<LoudnessMeasurement> {
  const result = await runProcessAsync(
    "ffmpeg",
    ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"],
    { signal: options.signal, timeoutMs: options.timeoutMs },
  );
  return parseEbur128Summary(result.stderr);
}

export const TARGET_LUFS = -15;
export const TARGET_TP = -1.5;

/**
 * Deterministic EBU R128 normalization: measure, apply gain through a true-peak
 * limiter, re-measure, up to three rounds. Video is stream-copied; only audio
 * is re-encoded. Same algorithm as scripts/render.ts.
 */
export function normalizeLoudness(file: string, durationSec: number): LoudnessMeasurement {
  let current = measureLoudness(file);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (Math.abs(current.integrated - TARGET_LUFS) <= 1 && current.truePeak <= -1) break;
    const gainDb = TARGET_LUFS - current.integrated;
    const temp = file.replace(/\.mp4$/, ".loudnorm.mp4");
    try {
      const apply = spawnSync(
        "ffmpeg",
        [
          "-y", "-hide_banner", "-loglevel", "error", "-i", file, "-map", "0",
          "-c:v", "copy",
          "-af", `volume=${gainDb.toFixed(2)}dB,alimiter=limit=0.841:attack=5:release=50:level=false`,
          "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
          "-t", durationSec.toFixed(3),
          "-movflags", "+faststart",
          temp,
        ],
        { encoding: "utf8" },
      );
      if (apply.status !== 0) throw new Error(`响度归一化失败: ${apply.stderr}`);
      renameSync(temp, file);
    } catch (error) {
      try {
        rmSync(temp, { force: true });
      } catch {
        // ignore cleanup failure
      }
      throw error;
    }
    current = measureLoudness(file);
  }
  if (Math.abs(current.integrated - TARGET_LUFS) > 2 || current.truePeak > -1) {
    throw new Error(`响度归一化未达标: ${current.integrated} LUFS / ${current.truePeak} dBTP`);
  }
  return current;
}

/**
 * Non-blocking EBU R128 normalization with AbortSignal cancellation, per-step
 * timeout, and guaranteed cleanup of temporary `.loudnorm.mp4` files.
 */
export async function normalizeLoudnessAsync(
  file: string,
  durationSec: number,
  options: LoudnessAsyncOptions = {},
): Promise<LoudnessMeasurement> {
  const deadline = options.timeoutMs ? Date.now() + options.timeoutMs : undefined;
  const remainingMs = (): number | undefined => {
    if (deadline === undefined) return undefined;
    return Math.max(1, deadline - Date.now());
  };

  let current = await measureLoudnessAsync(file, { signal: options.signal, timeoutMs: remainingMs() });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (Math.abs(current.integrated - TARGET_LUFS) <= 1 && current.truePeak <= -1) break;
    const gainDb = TARGET_LUFS - current.integrated;
    const temp = file.replace(/\.mp4$/, ".loudnorm.mp4");
    try {
      const apply = await runProcessAsync(
        "ffmpeg",
        [
          "-y", "-hide_banner", "-loglevel", "error", "-i", file, "-map", "0",
          "-c:v", "copy",
          "-af", `volume=${gainDb.toFixed(2)}dB,alimiter=limit=0.841:attack=5:release=50:level=false`,
          "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
          "-t", durationSec.toFixed(3),
          "-movflags", "+faststart",
          temp,
        ],
        { signal: options.signal, timeoutMs: remainingMs() },
      );
      if (apply.code !== 0) throw new Error(`响度归一化失败: ${apply.stderr}`);
      await rename(temp, file);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
    current = await measureLoudnessAsync(file, { signal: options.signal, timeoutMs: remainingMs() });
  }
  if (Math.abs(current.integrated - TARGET_LUFS) > 2 || current.truePeak > -1) {
    throw new Error(`响度归一化未达标: ${current.integrated} LUFS / ${current.truePeak} dBTP`);
  }
  return current;
}
