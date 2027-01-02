/** Shared output dimension limits and scale math for desktop + mobile renderers. */
export const MAX_OUTPUT_DIMENSION = 3840;

export interface OutputDimensions {
  width: number;
  height: number;
}

/**
 * Computes the output pixel dimensions after a render scale. When `even` is
 * true (H.264 video on Android), dimensions are rounded down to even pixels.
 */
export function scaledOutputDimensions(width: number, height: number, scale = 1, even = false): OutputDimensions {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  let outWidth = Math.max(1, Math.round(width * safeScale));
  let outHeight = Math.max(1, Math.round(height * safeScale));
  if (even) {
    outWidth = Math.max(2, outWidth % 2 === 0 ? outWidth : outWidth - 1);
    outHeight = Math.max(2, outHeight % 2 === 0 ? outHeight : outHeight - 1);
  }
  return { width: outWidth, height: outHeight };
}

export function exceedsOutputLimit(dimensions: OutputDimensions): boolean {
  return dimensions.width > MAX_OUTPUT_DIMENSION || dimensions.height > MAX_OUTPUT_DIMENSION;
}
