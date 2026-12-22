import type { Transition } from "../schema/common";
import { easeOut } from "./easing";

export interface TransitionStyle {
  opacity: number;
  translateX: number;
  scale: number;
  clipPath?: string;
}

/**
 * Pure transition math for a scene entering over the previous one.
 * `progress` is 0 at the first overlapping frame and 1 when the transition ends.
 */
export function transitionStyle(
  type: Transition["type"],
  progress: number,
  scale: number,
  direction: "left" | "right" = "left",
): TransitionStyle {
  const p = Math.min(1, Math.max(0, progress));
  switch (type) {
    case "cut":
      return { opacity: 1, translateX: 0, scale: 1 };
    case "fade":
      return { opacity: p, translateX: 0, scale: 1 };
    case "slide": {
      const eased = easeOut(p);
      return {
        opacity: eased,
        translateX: (1 - eased) * 80 * scale * (direction === "left" ? 1 : -1),
        scale: 1,
      };
    }
    case "wipe": {
      const eased = easeOut(p);
      const hidden = (1 - eased) * 100;
      return {
        opacity: 1,
        translateX: 0,
        scale: 1,
        clipPath:
          direction === "left"
            ? `inset(0 ${hidden}% 0 0)`
            : `inset(0 0 0 ${hidden}%)`,
      };
    }
    case "zoom": {
      const eased = easeOut(p);
      return {
        opacity: eased,
        translateX: 0,
        scale: 0.94 + 0.06 * eased,
      };
    }
    default: {
      const exhaustive: never = type;
      throw new Error(`unknown transition ${String(exhaustive)}`);
    }
  }
}
