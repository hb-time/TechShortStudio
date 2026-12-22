import type { CSSProperties, ReactNode } from "react";
import type { FocusState } from "../compiler/timeline";
import type { Theme } from "../theme/tokens";

/**
 * Applies the four focus states:
 * hidden is not rendered at all, context is low-distraction, active is
 * emphasized, resolved returns to normal without a ring.
 */
export function FocusMask({
  state,
  theme,
  showRing = false,
  radius,
  contextOpacity = 0.5,
  style,
  children,
}: {
  state: FocusState;
  theme: Theme;
  showRing?: boolean;
  radius?: number;
  contextOpacity?: number;
  style?: CSSProperties;
  children: ReactNode;
}) {
  if (state === "hidden") return null;
  const contextFactor = state === "context" ? contextOpacity : 1;
  const baseOpacity = typeof style?.opacity === "number" ? style.opacity : 1;
  const ring =
    showRing && state === "active"
      ? `${theme.stroke.normal}px solid ${theme.colors.accent}`
      : showRing && state === "context"
        ? `${theme.stroke.thin}px dashed ${theme.colors.border}`
        : "none";
  return (
    <div
      style={{
        ...style,
        opacity: baseOpacity * contextFactor,
        outline: ring,
        outlineOffset: ring === "none" ? 0 : 8,
        borderRadius: radius ?? theme.radii.m,
      }}
    >
      {children}
    </div>
  );
}
