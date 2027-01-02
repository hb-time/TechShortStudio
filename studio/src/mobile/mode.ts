let mobileHostMode = false;

/** Called by the Android mobile entrypoint only; desktop builds keep the 5 shell matters. */
export function enableMobileHostMode(): void {
  mobileHostMode = true;
}

export function isMobileHostMode(): boolean {
  return mobileHostMode;
}
