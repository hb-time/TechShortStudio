import type { Easing } from "../schema/common";

export function easeInOut(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOut(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - x, 3);
}

export function easeLinear(t: number): number {
  return Math.min(1, Math.max(0, t));
}

export function ease(name: Easing, t: number): number {
  switch (name) {
    case "linear":
      return easeLinear(t);
    case "easeOut":
      return easeOut(t);
    case "easeInOut":
      return easeInOut(t);
    default: {
      const exhaustive: never = name;
      throw new Error(`unknown easing ${String(exhaustive)}`);
    }
  }
}
