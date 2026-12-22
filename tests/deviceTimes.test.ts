import { describe, expect, it } from "vitest";
import { parseScreenshotTimes } from "../src/prepare/deviceTimes";

describe("device screenshot times", () => {
  it("defaults to hook, middle and near-end", () => {
    expect(parseScreenshotTimes(undefined, 36).times).toEqual([0.5, 18, 34.5]);
    expect(parseScreenshotTimes(undefined, 10).times).toEqual([0.5, 5, 8.5]);
  });

  it("keeps a short clip inside its duration", () => {
    const { times } = parseScreenshotTimes(undefined, 1);
    expect(times.every((value) => value >= 0 && value <= 1)).toBe(true);
    expect(times.length).toBeGreaterThan(0);
  });

  it("parses, sorts, dedupes and clamps an explicit list", () => {
    const { times, invalid } = parseScreenshotTimes("12.94,0.5, 12.9,,99", 36);
    expect(times).toEqual([0.5, 12.9, 36]);
    expect(invalid).toEqual([]);
  });

  it("reports invalid entries instead of silently dropping them", () => {
    const { times, invalid } = parseScreenshotTimes("0.5,abc,-2,6", 36);
    expect(times).toEqual([0.5, 6]);
    expect(invalid).toEqual(["abc", "-2"]);
  });

  it("falls back to the full default set for a bad duration", () => {
    expect(parseScreenshotTimes(undefined, 0).times).toEqual([0.5, 18, 34.5]);
  });
});
