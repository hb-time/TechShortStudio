import { describe, expect, it } from "vitest";
import {
  partialPathData,
  pointAtProgress,
  polylineLength,
  shortestPath,
} from "../src/engine/flow";
import { formatNumber, niceMax } from "../src/engine/scale";

describe("flow geometry", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];

  it("finds the shortest directed path", () => {
    const edges = [
      { fromId: "a", toId: "b" },
      { fromId: "b", toId: "c" },
      { fromId: "a", toId: "c" },
    ];
    expect(shortestPath(edges, "a", "c")).toEqual(["a", "c"]);
    expect(shortestPath(edges, "c", "a")).toEqual([]);
    expect(shortestPath(edges, "a", "a")).toEqual(["a"]);
  });

  it("measures and samples a polyline", () => {
    expect(polylineLength(points)).toBe(200);
    expect(pointAtProgress(points, 0)).toEqual({ x: 0, y: 0 });
    expect(pointAtProgress(points, 0.25)).toEqual({ x: 50, y: 0 });
    expect(pointAtProgress(points, 0.75)).toEqual({ x: 100, y: 50 });
    expect(pointAtProgress(points, 1)).toEqual({ x: 100, y: 100 });
  });

  it("builds partial SVG path data", () => {
    expect(partialPathData(points, 0)).toBe("");
    expect(partialPathData(points, 0.25)).toBe("M 0 0 L 50 0");
    expect(partialPathData(points, 0.75)).toBe("M 0 0 L 100 0 L 100 50");
    expect(partialPathData(points, 1)).toBe("M 0 0 L 100 0 L 100 100");
  });
});

describe("chart scale", () => {
  it("rounds axis maxima to readable bounds", () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(65)).toBe(100);
    expect(niceMax(137)).toBe(200);
    expect(niceMax(0.4)).toBe(0.5);
    expect(niceMax(8)).toBe(10);
  });

  it("formats integers and decimals", () => {
    expect(formatNumber(87)).toBe("87");
    expect(formatNumber(0.5)).toBe("0.5");
    expect(formatNumber(12.5)).toBe("12.5");
  });
});
