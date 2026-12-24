import type { NodeElement } from "../schema";
import { statusTone } from "../engine/actionMath";
import { flowOrder } from "../engine/templateMath";
import type { PrimitiveProps } from "../engine/types";

export function NodeBlock({ element, ctx }: PrimitiveProps<NodeElement>) {
  const { theme, scale, motion } = ctx;
  const toneId = element.tone !== "neutral" ? element.tone : statusTone(motion.status);
  const tone = theme.tones[toneId];
  const status = motion.status;
  const showStatus = status !== "idle" && status !== "";
  const step =
    ctx.scene.kind === "mechanism"
      ? flowOrder(ctx.scene.elements).get(element.id) ?? null
      : null;

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 6 * scale,
        padding: element.variant === "plain" ? 0 : `${14 * scale}px ${22 * scale}px`,
        background:
          element.variant === "card"
            ? tone.bg
            : element.variant === "pill"
              ? tone.bg
              : "transparent",
        border:
          element.variant === "plain"
            ? "none"
            : `${theme.stroke.normal}px solid ${tone.border}`,
        borderRadius: element.variant === "pill" ? theme.radii.pill : theme.radii.m,
        boxShadow: element.variant === "card" ? theme.colors.shadow : "none",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12 * scale,
        }}
      >
        <div
          style={{
            minWidth: 0,
            fontFamily: theme.typography.families.sans,
            fontSize: theme.typography.roles.nodeTitle.size * scale,
            fontWeight: theme.typography.roles.nodeTitle.weight,
            lineHeight: theme.typography.roles.nodeTitle.lineHeight,
            color: tone.fg,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            display: "flex",
            alignItems: "baseline",
            gap: 10 * scale,
          }}
        >
          {step ? (
            <span
              style={{
                fontFamily: theme.typography.families.mono,
                fontSize: theme.typography.roles.nodeSub.size * 0.9 * scale,
                color: theme.colors.textMuted,
              }}
            >
              #{step}
            </span>
          ) : null}
          <span>{element.title}</span>
        </div>
        {showStatus ? (
          <div
            style={{
              flexShrink: 0,
              padding: `${3 * scale}px ${10 * scale}px`,
              borderRadius: theme.radii.pill,
              border: `${theme.stroke.thin}px solid ${tone.border}`,
              color: tone.fg,
              fontFamily: theme.typography.families.mono,
              fontSize: theme.typography.roles.nodeSub.size * 0.9 * scale,
              lineHeight: 1.2,
            }}
          >
            {status}
          </div>
        ) : null}
      </div>
      {element.subtitle ? (
        <div
          style={{
            fontFamily: theme.typography.families.sans,
            fontSize: theme.typography.roles.nodeSub.size * scale,
            lineHeight: theme.typography.roles.nodeSub.lineHeight,
            color: theme.colors.textMuted,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {element.subtitle}
        </div>
      ) : null}
    </div>
  );
}
