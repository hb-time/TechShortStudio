import type { ChartElement } from "../schema";
import { actionProgress, lastActionBefore } from "../engine/actionMath";
import { partialPathData, type Point } from "../engine/flow";
import { formatNumber, niceMax } from "../engine/scale";
import { baselineValue } from "../engine/templateMath";
import type { PrimitiveProps } from "../engine/types";

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function DataViz({ element, ctx }: PrimitiveProps<ChartElement>) {
  const { theme, scale, scene, frame } = ctx;
  const maxValue = Math.max(...element.categories.map((category) => category.value), 0);
  const max = element.axisMax ?? niceMax(maxValue * 1.08);

  const chartAction = lastActionBefore(scene.actions, element.id, "chart", frame);
  const revealTarget = chartAction?.action.payload.reveal ?? element.categories.length;
  const revealProgress = chartAction
    ? actionProgress(chartAction.entry, frame) * revealTarget
    : element.categories.length;

  let highlightIndex: number | null = null;
  if (chartAction?.action.payload.highlightIndex !== undefined) {
    highlightIndex = chartAction.action.payload.highlightIndex;
  }

  const headerHeight = 48 * scale;
  const footerHeight = 44 * scale;
  const marginLeft = 74 * scale;
  const marginRight = 14 * scale;
  const marginBottom = 54 * scale;
  const marginTop = 18 * scale;
  const plotW = element.rect.w - marginLeft - marginRight;
  const plotH = element.rect.h - headerHeight - footerHeight - marginTop - marginBottom;
  const n = element.categories.length;
  const slot = plotW / n;
  const labelSize = theme.typography.roles.label.size * 0.66 * scale;

  const points: Point[] = element.categories.map((category, index) => ({
    x: marginLeft + slot * index + slot / 2,
    y: headerHeight + marginTop + plotH - (category.value / max) * plotH,
  }));

  return (
    <div style={{ width: "100%", height: "100%", position: "relative" }}>
      <div
        style={{
          height: headerHeight,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontFamily: theme.typography.families.sans,
          fontSize: theme.typography.roles.label.size * 0.85 * scale,
          color: theme.colors.textMuted,
        }}
      >
        <span>
          单位：{element.unit} · {element.chartType === "bar" ? "柱状图" : "折线图"}
        </span>
        {element.synthetic ? (
          <span
            style={{
              fontSize: theme.typography.roles.label.size * 0.7 * scale,
              color: theme.tones.warning.fg,
              background: theme.tones.warning.bg,
              border: `${theme.stroke.thin}px solid ${theme.tones.warning.border}`,
              borderRadius: theme.radii.pill,
              padding: `${2 * scale}px ${10 * scale}px`,
            }}
          >
            演示数据
          </span>
        ) : null}
      </div>

      <svg
        width={element.rect.w}
        height={element.rect.h - headerHeight - footerHeight}
        style={{ overflow: "visible" }}
      >
        {[0, 1, 2, 3, 4].map((tick) => {
          const y = marginTop + plotH - (plotH * tick) / 4;
          const value = (max * tick) / 4;
          return (
            <g key={tick}>
              <line
                x1={marginLeft}
                y1={y}
                x2={marginLeft + plotW}
                y2={y}
                stroke={tick === 0 ? theme.colors.border : theme.colors.grid}
                strokeWidth={tick === 0 ? theme.stroke.thin : 1}
              />
              <text
                x={marginLeft - 10 * scale}
                y={y + 5 * scale}
                textAnchor="end"
                fontFamily={theme.typography.families.mono}
                fontSize={labelSize * 0.85}
                fill={theme.colors.textMuted}
              >
                {formatNumber(Number(value.toFixed(1)))}
              </text>
            </g>
          );
        })}

        {element.chartType === "bar" ? (() => {
          const baseline = baselineValue(element.categories);
          if (baseline === null) return null;
          const y = marginTop + plotH - (baseline / max) * plotH;
          return (
            <g opacity={Math.min(1, revealProgress)}>
              <line
                x1={marginLeft}
                y1={y}
                x2={marginLeft + plotW}
                y2={y}
                stroke={theme.colors.textMuted}
                strokeWidth={theme.stroke.thin}
                strokeDasharray="8 8"
              />
              <text
                x={marginLeft + plotW}
                y={y - 8 * scale}
                textAnchor="end"
                fontFamily={theme.typography.families.mono}
                fontSize={labelSize * 0.85}
                fill={theme.colors.textMuted}
              >
                基线 {formatNumber(baseline)}
              </text>
            </g>
          );
        })() : null}

        {element.chartType === "bar"
          ? element.categories.map((category, index) => {
              const fraction = clamp01(revealProgress - index);
              const barW = Math.min(slot * 0.52, 96 * scale);
              const x = marginLeft + slot * index + (slot - barW) / 2;
              const h = (category.value / max) * plotH * fraction;
              const highlighted = highlightIndex === index;
              return (
                <g key={index}>
                  <rect
                    x={x}
                    y={marginTop + plotH - h}
                    width={barW}
                    height={h}
                    rx={theme.radii.s}
                    fill={highlighted ? theme.colors.accentAlt : theme.colors.accent}
                    opacity={highlighted ? 1 : 0.82}
                  />
                  <text
                    x={x + barW / 2}
                    y={marginTop + plotH - h - 10 * scale}
                    textAnchor="middle"
                    fontFamily={theme.typography.families.mono}
                    fontSize={labelSize}
                    fill={theme.colors.text}
                    opacity={fraction}
                  >
                    {formatNumber(category.value)}
                  </text>
                </g>
              );
            })
          : (() => {
              const fraction = n <= 1 ? 1 : clamp01((revealProgress - 1) / (n - 1));
              return (
                <>
                  <path
                    d={partialPathData(points, fraction)}
                    fill="none"
                    stroke={theme.colors.accent}
                    strokeWidth={theme.stroke.thick}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {points.map((point, index) =>
                    index < revealProgress ? (
                      <circle
                        key={index}
                        cx={point.x}
                        cy={point.y}
                        r={(highlightIndex === index ? 10 : 6) * scale}
                        fill={
                          highlightIndex === index
                            ? theme.colors.accentAlt
                            : theme.colors.surface
                        }
                        stroke={theme.colors.accent}
                        strokeWidth={theme.stroke.normal}
                      />
                    ) : null,
                  )}
                </>
              );
            })()}

        {element.categories.map((category, index) => (
          <text
            key={`label-${index}`}
            x={marginLeft + slot * index + slot / 2}
            y={marginTop + plotH + 34 * scale}
            textAnchor="middle"
            fontFamily={theme.typography.families.sans}
            fontSize={labelSize}
            fill={highlightIndex === index ? theme.colors.text : theme.colors.textMuted}
          >
            {category.label}
          </text>
        ))}
      </svg>

      <div
        style={{
          height: footerHeight,
          display: "flex",
          alignItems: "center",
          fontFamily: theme.typography.families.sans,
          fontSize: theme.typography.roles.label.size * 0.64 * scale,
          color: theme.colors.textMuted,
          borderTop: `${theme.stroke.thin}px solid ${theme.colors.border}`,
        }}
      >
        {element.sourceNote}
      </div>
    </div>
  );
}
