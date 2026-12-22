export interface ScreenshotTimes {
  times: number[];
  invalid: string[];
}

/**
 * Screenshot times for the real-device check: an explicit comma list, or
 * hook / middle / near-end defaults. Rounded to 0.1s and clamped to the clip.
 */
export function parseScreenshotTimes(
  at: string | undefined,
  durationSec: number,
): ScreenshotTimes {
  const duration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 36;
  if (at) {
    const invalid: string[] = [];
    const times: number[] = [];
    for (const part of at.split(",")) {
      const trimmed = part.trim();
      if (trimmed === "") continue;
      const value = Number(trimmed);
      if (!Number.isFinite(value) || value < 0) {
        invalid.push(trimmed);
        continue;
      }
      times.push(Math.min(duration, Math.round(value * 10) / 10));
    }
    return { times: [...new Set(times)].sort((a, b) => a - b), invalid };
  }
  const defaults = [0.5, duration / 2, Math.max(0.5, duration - 1.5)];
  return {
    times: [...new Set(defaults.map((value) => Math.round(value * 10) / 10))].sort(
      (a, b) => a - b,
    ),
    invalid: [],
  };
}
