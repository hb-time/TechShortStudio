import type { BezierPoints } from "../schema/common";

function cubicValue(a: number, b: number, t: number): number {
  const mt = 1 - t;
  return 3 * mt * mt * t * a + 3 * mt * t * t * b + t * t * t;
}

/**
 * CSS cubic-bezier(x1,y1,x2,y2) evaluated at progress t.
 * x coordinates are clamped by the schema to [0,1], so x(t) is monotonic;
 * y may overshoot for a deliberate back/anticipation curve.
 */
export function easeBezier(progress: number, points: BezierPoints): number {
  const p = Math.min(1, Math.max(0, progress));
  if (p === 0) return 0;
  if (p === 1) return 1;
  const [x1, y1, x2, y2] = points;
  let low = 0;
  let high = 1;
  let t = p;
  for (let iteration = 0; iteration < 24; iteration += 1) {
    const x = cubicValue(x1, x2, t);
    if (Math.abs(x - p) < 1e-6) break;
    if (x < p) low = t;
    else high = t;
    t = (low + high) / 2;
  }
  return cubicValue(y1, y2, t);
}
