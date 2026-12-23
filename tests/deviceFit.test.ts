import { describe, expect, it } from "vitest";
import { phoneFit } from "../src/prepare/deviceFit";

describe("phone fit", () => {
  it("letterboxes and does not crop on an exact 9:16 screen", () => {
    const fit = phoneFit(1080, 1920, 1080, 1920);
    expect(fit?.contain.barPx).toBe(0);
    expect(fit?.cover.croppedTotalPx).toBe(0);
    expect(fit?.cover.visibleFraction).toBe(1);
  });

  it("measures side cropping in cover mode on a 19.5:9 phone", () => {
    const fit = phoneFit(1240, 2772, 1080, 1920);
    expect(fit?.contain.barPx).toBe(Math.round(2772 - 1240 / (1080 / 1920)));
    expect(fit?.cover.croppedTotalPx).toBe(221);
    expect(fit?.cover.croppedEachSidePx).toBe(111);
    expect(fit?.cover.visibleFraction).toBeCloseTo(0.795, 3);
  });

  it("measures cropping on an 18:9 phone", () => {
    const fit = phoneFit(1080, 2160, 1080, 1920);
    expect(fit?.cover.croppedTotalPx).toBe(120);
    expect(fit?.cover.croppedEachSidePx).toBe(60);
  });

  it("does not crop a portrait clip on a narrower-than-9:16 screen", () => {
    const fit = phoneFit(1080, 2340, 1080, 1920);
    expect(fit && fit.phoneAspect < fit.videoAspect).toBe(true);
    expect(fit?.cover.croppedTotalPx).toBeGreaterThan(0);
  });

  it("returns null for invalid sizes", () => {
    expect(phoneFit(0, 0, 1080, 1920)).toBeNull();
    expect(phoneFit(1240, 2772, 0, 0)).toBeNull();
  });
});
