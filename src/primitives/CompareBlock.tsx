import type { CompareElement } from "../schema";
import { formatNumber, niceMax } from "../engine/scale";
import { scaleTicks } from "../engine/templateMath";
import type { PrimitiveProps } from "../engine/types";

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function CompareBlock({ element, ctx }: PrimitiveProps<CompareElement>) {
  const { theme, scale, frame, visibleSince } = ctx;
  const maxValue = Math.max(element.optionA.value, element.optionB.value, 0);
  const scaleMax = element.scaleMax ?? niceMax(maxValue * 1.05);
  const elapsed = frame - visibleSince;
  const progressA = clamp01(elapsed / 18);
  const progressB = clamp01((elapsed - 6) / 18);
  const delta = Math.abs(element.optionA.value - element.optionB.value);

  const row = (
    label: string,
    value: number,
    detail: string | undefined,
    progress: number,
    color: string,
    soft: string,
  ) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 * scale }}>
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 16 * scale,
        }}
      >
        <span
          style={{
            fontFamily: theme.typography.families.sans,
            fontSize: theme.typography.roles.body.size * scale,
            fontWeight: 600,
            color: theme.colors.text,
          }}
        >
          {label}
        </span>
        <span
          style={{
            fontFamily: theme.typography.families.mono,
            fontSize: theme.typography.roles.headline.size * scale,
            fontWeight: 700,
            color,
            whiteSpace: "nowrap",
          }}
        >
          {formatNumber(value)}
          <span style={{ fontSize: theme.typography.roles.label.size * scale, marginLeft: 8 * scale }}>
            {element.unit}
          </span>
        </span>
      </div>
      <div
        style={{
          width: "100%",
          height: 34 * scale,
          borderRadius: theme.radii.pill,
          background: soft,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${(value / scaleMax) * 100 * progress}%`,
            height: "100%",
            borderRadius: theme.radii.pill,
            background: color,
          }}
        />
      </div>
      {detail ? (
        <div
          style={{
            fontFamily: theme.typography.families.sans,
            fontSize: theme.typography.roles.label.size * scale,
            color: theme.colors.textMuted,
          }}
        >
          {detail}
        </div>
      ) : null}
    </div>
  );

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 34 * scale,
        padding: `${8 * scale}px 0`,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 * scale, flexWrap: "wrap" }}>
        <span
          style={{
            fontFamily: theme.typography.families.sans,
            fontSize: theme.typography.roles.label.size * scale,
            color: theme.colors.textMuted,
          }}
        >
          同一任务 · 同一时间轴 · 单位 {element.unit}
        </span>
        {element.synthetic ? (
          <span
            style={{
              fontFamily: theme.typography.families.sans,
              fontSize: theme.typography.roles.label.size * 0.85 * scale,
              color: theme.tones.warning.fg,
              background: theme.tones.warning.bg,
              border: `${theme.stroke.thin}px solid ${theme.tones.warning.border}`,
              borderRadius: theme.radii.pill,
              padding: `${3 * scale}px ${12 * scale}px`,
            }}
          >
            演示数据
          </span>
        ) : null}
      </div>

      {row(
        element.optionA.label,
        element.optionA.value,
        element.optionA.detail,
        progressA,
        theme.colors.accent,
        theme.colors.accentSoft,
      )}
      {row(
        element.optionB.label,
        element.optionB.value,
        element.optionB.detail,
        progressB,
        theme.colors.accentAlt,
        theme.colors.accentAltSoft,
      )}

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          borderTop: `${theme.stroke.thin}px dashed ${theme.colors.border}`,
          paddingTop: 6 * scale,
          fontFamily: theme.typography.families.mono,
          fontSize: theme.typography.roles.label.size * 0.62 * scale,
          color: theme.colors.textMuted,
        }}
      >
        {scaleTicks(scaleMax).map((tick) => (
          <span key={tick}>
            {formatNumber(tick)}
          </span>
        ))}
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8 * scale,
          borderTop: `${theme.stroke.thin}px solid ${theme.colors.border}`,
          paddingTop: 18 * scale,
        }}
      >
        <span
          style={{
            fontFamily: theme.typography.families.mono,
            fontSize: theme.typography.roles.label.size * scale,
            color: theme.colors.text,
            whiteSpace: "nowrap",
          }}
        >
          相差 {formatNumber(delta)} {element.unit}
        </span>
        {element.verdict ? (
          <span
            style={{
              fontFamily: theme.typography.families.sans,
              fontSize: theme.typography.roles.label.size * scale,
              color: theme.colors.textMuted,
            }}
          >
            {element.verdict}
          </span>
        ) : null}
      </div>
    </div>
  );
}
