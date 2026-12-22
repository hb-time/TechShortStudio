import type { ReactNode } from "react";
import { AbsoluteFill } from "remotion";
import type { Theme } from "../theme/tokens";

/** Full-canvas background and clipping boundary. */
export function Stage({
  theme,
  children,
}: {
  theme: Theme;
  children: ReactNode;
}) {
  return (
    <AbsoluteFill
      style={{
        backgroundColor: theme.colors.bg,
        overflow: "hidden",
      }}
    >
      {children}
    </AbsoluteFill>
  );
}
