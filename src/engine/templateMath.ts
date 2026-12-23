import type { SceneElement } from "../schema";
import type { Tone } from "../schema/common";

/**
 * Node ids referenced by flow edges, numbered by first appearance.
 * Used for mechanism step badges ("#1 请求", "#2 处理"...).
 */
export function flowOrder(elements: SceneElement[]): Map<string, number> {
  const order = new Map<string, number>();
  const register = (id: string) => {
    if (!order.has(id)) order.set(id, order.size + 1);
  };
  for (const element of elements) {
    if (element.type !== "flow") continue;
    for (const edge of element.edges) {
      register(edge.fromId);
      register(edge.toId);
    }
  }
  return order;
}

/** Diff gutter marker: success lines are additions, error lines are removals. */
export function diffMarker(tone: Tone): "+" | "-" | "" {
  if (tone === "success") return "+";
  if (tone === "error") return "-";
  return "";
}

/** Evenly spaced scale ticks from 0 to max, inclusive. */
export function scaleTicks(max: number, count = 4): number[] {
  if (!Number.isFinite(max) || max <= 0 || count < 1) return [0];
  const ticks: number[] = [];
  for (let index = 0; index <= count; index += 1) {
    ticks.push(Math.round(((max * index) / count) * 100) / 100);
  }
  return ticks;
}

/** First category value as a baseline, or null when there is no data. */
export function baselineValue(categories: { value: number }[]): number | null {
  if (categories.length === 0) return null;
  const first = categories[0]?.value;
  return typeof first === "number" && Number.isFinite(first) ? first : null;
}
