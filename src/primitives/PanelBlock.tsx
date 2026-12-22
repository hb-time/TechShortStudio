import type { PanelElement } from "../schema";
import type { PrimitiveProps } from "../engine/types";

export function PanelBlock({ element, ctx }: PrimitiveProps<PanelElement>) {
  const { theme, scale } = ctx;
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        padding: `${24 * scale}px ${28 * scale}px`,
        background:
          element.variant === "solid"
            ? theme.colors.surface
            : element.variant === "outline"
              ? `${theme.colors.surface}CC`
              : "transparent",
        border:
          element.variant === "plain"
            ? "none"
            : `${theme.stroke.thin}px solid ${theme.colors.border}`,
        borderRadius: theme.radii.l,
        boxShadow: element.variant === "solid" ? theme.colors.shadow : "none",
      }}
    >
      {element.title ? (
        <div
          style={{
            fontFamily: theme.typography.families.sans,
            fontSize: theme.typography.roles.label.size * scale,
            fontWeight: 600,
            color: theme.colors.text,
            marginBottom: element.subtitle ? 6 * scale : 0,
          }}
        >
          {element.title}
        </div>
      ) : null}
      {element.subtitle ? (
        <div
          style={{
            fontFamily: theme.typography.families.sans,
            fontSize: theme.typography.roles.nodeSub.size * scale,
            color: theme.colors.textMuted,
          }}
        >
          {element.subtitle}
        </div>
      ) : null}
    </div>
  );
}
