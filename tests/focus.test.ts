import { describe, expect, it } from "vitest";
import {
  activeIdsAt,
  compileFocus,
  focusStateAt,
} from "../src/compiler/focus";

const base = {
  start: 100,
  end: 160,
  elementIds: ["a", "b", "c", "d"],
  contextIds: [] as string[],
  focusIds: ["a"] as string[],
  events: [] as {
    frame: number;
    ids: string[];
    mode: "active" | "context" | "resolved" | "hidden";
  }[],
};

describe("focus compiler", () => {
  it("keeps the initial focus active and everything else hidden", () => {
    const result = compileFocus(base);
    expect(focusStateAt(result.ranges, "a", 100)).toBe("active");
    expect(focusStateAt(result.ranges, "b", 100)).toBe("hidden");
    expect(result.violations).toEqual([]);
  });

  it("moves the active focus and resolves the previous target", () => {
    const result = compileFocus({
      ...base,
      events: [{ frame: 120, ids: ["b"], mode: "active" }],
    });
    expect(focusStateAt(result.ranges, "a", 110)).toBe("active");
    expect(focusStateAt(result.ranges, "a", 130)).toBe("resolved");
    expect(focusStateAt(result.ranges, "b", 130)).toBe("active");
    expect(focusStateAt(result.ranges, "b", 110)).toBe("hidden");
  });

  it("supports necessary context and explicit hiding", () => {
    const result = compileFocus({
      ...base,
      contextIds: ["c"],
      events: [
        { frame: 120, ids: ["b"], mode: "active" },
        { frame: 140, ids: ["c"], mode: "hidden" },
      ],
    });
    expect(focusStateAt(result.ranges, "c", 110)).toBe("context");
    expect(focusStateAt(result.ranges, "c", 150)).toBe("hidden");
  });

  it("allows two simultaneous focus targets for comparisons", () => {
    const result = compileFocus({
      ...base,
      focusIds: ["a", "b"],
    });
    expect(activeIdsAt(result.ranges, 100).sort()).toEqual(["a", "b"]);
    expect(result.violations).toEqual([]);
  });

  it("reports a violation when more than two elements are active", () => {
    const result = compileFocus({
      ...base,
      focusIds: ["a", "b", "c"],
    });
    expect(result.violations.length).toBeGreaterThan(0);
    expect(result.violations[0]?.ids.length).toBe(3);
  });

  it("returns ranges in global frames", () => {
    const result = compileFocus({
      ...base,
      events: [{ frame: 130, ids: ["d"], mode: "active" }],
    });
    const b = result.ranges.find((entry) => entry.elementId === "d");
    expect(b?.range.start).toBe(130);
    expect(b?.range.end).toBe(160);
  });

  it("merges nothing across hidden gaps: hidden ranges are simply omitted", () => {
    const result = compileFocus({
      ...base,
      events: [
        { frame: 120, ids: ["b"], mode: "active" },
        { frame: 140, ids: ["a"], mode: "active" },
      ],
    });
    const aRanges = result.ranges.filter((entry) => entry.elementId === "a");
    expect(aRanges.map((entry) => [entry.state, entry.range.start, entry.range.end])).toEqual([
      ["active", 100, 120],
      ["resolved", 120, 140],
      ["active", 140, 160],
    ]);
  });
});
