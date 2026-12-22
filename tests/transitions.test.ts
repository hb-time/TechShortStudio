import { describe, expect, it } from "vitest";
import { transitionStyle } from "../src/engine/transitions";

describe("scene transitions", () => {
  it("a cut is instant", () => {
    expect(transitionStyle("cut", 0, 1)).toEqual({ opacity: 1, translateX: 0, scale: 1 });
  });

  it("fade goes 0 → 1", () => {
    expect(transitionStyle("fade", 0, 1).opacity).toBe(0);
    expect(transitionStyle("fade", 0.5, 1).opacity).toBe(0.5);
    expect(transitionStyle("fade", 1, 1).opacity).toBe(1);
  });

  it("slide enters from the side and settles", () => {
    expect(transitionStyle("slide", 0, 1).translateX).toBe(80);
    expect(transitionStyle("slide", 1, 1).translateX).toBe(0);
    expect(transitionStyle("slide", 0, 1, "right").translateX).toBe(-80);
    expect(transitionStyle("slide", 0.5, 2).translateX).toBeGreaterThan(0);
  });

  it("wipe reveals from the chosen side", () => {
    expect(transitionStyle("wipe", 0, 1).clipPath).toBe("inset(0 100% 0 0)");
    expect(transitionStyle("wipe", 1, 1).clipPath).toBe("inset(0 0% 0 0)");
    expect(transitionStyle("wipe", 0, 1, "right").clipPath).toBe("inset(0 0 0 100%)");
  });

  it("zoom scales up into place", () => {
    expect(transitionStyle("zoom", 0, 1).scale).toBeCloseTo(0.94, 5);
    expect(transitionStyle("zoom", 0.5, 1).scale).toBeGreaterThan(0.94);
    expect(transitionStyle("zoom", 1, 1).scale).toBeCloseTo(1, 5);
  });

  it("clamps progress outside 0..1", () => {
    expect(transitionStyle("fade", -1, 1).opacity).toBe(0);
    expect(transitionStyle("fade", 2, 1).opacity).toBe(1);
  });
});
