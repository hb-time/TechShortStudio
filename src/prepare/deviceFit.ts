export interface PhoneFit {
  /** contain: whole frame visible with bars; cover: fills screen and crops. */
  contain: { barPx: number };
  cover: { croppedTotalPx: number; croppedEachSidePx: number; visibleFraction: number };
  phoneAspect: number;
  videoAspect: number;
}

/**
 * How a 9:16 clip lands on a phone screen.
 * - contain: letterbox, whole frame visible.
 * - cover: fill screen, crop the sides (or top/bottom on wide screens).
 */
export function phoneFit(
  phoneWidth: number,
  phoneHeight: number,
  videoWidth: number,
  videoHeight: number,
): PhoneFit | null {
  if (
    !Number.isFinite(phoneWidth) ||
    !Number.isFinite(phoneHeight) ||
    !Number.isFinite(videoWidth) ||
    !Number.isFinite(videoHeight) ||
    phoneWidth <= 0 ||
    phoneHeight <= 0 ||
    videoWidth <= 0 ||
    videoHeight <= 0
  ) {
    return null;
  }
  const phoneAspect = phoneWidth / phoneHeight;
  const videoAspect = videoWidth / videoHeight;
  // contain: fit width, bars above and below.
  const displayedHeight = phoneWidth / videoAspect;
  const barPx = Math.max(0, Math.round(phoneHeight - displayedHeight));
  // cover: fit height, crop width.
  const croppedTotalPx =
    phoneAspect >= videoAspect
      ? 0
      : Math.round(videoWidth * (1 - phoneAspect / videoAspect));
  return {
    contain: { barPx },
    cover: {
      croppedTotalPx,
      croppedEachSidePx: Math.round(croppedTotalPx / 2),
      visibleFraction: 1 - croppedTotalPx / videoWidth,
    },
    phoneAspect,
    videoAspect,
  };
}
