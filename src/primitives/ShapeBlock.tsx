import type { ShapeElement } from "../schema";
import type { PrimitiveProps } from "../engine/types";

export function ShapeBlock({ element, ctx }: PrimitiveProps<ShapeElement>) {
  const { theme, scale } = ctx;
  const tone = theme.tones[element.tone];
  const { w, h } = element.rect;

  if (element.shape === "rect" || element.shape === "circle") {
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          boxSizing: "border-box",
          borderRadius: element.shape === "circle" ? "50%" : theme.radii.m,
          background: element.fill ? tone.bg : "transparent",
          border: element.fill ? "none" : `${theme.stroke.thin}px solid ${tone.border}`,
        }}
      />
    );
  }

  const horizontal = element.direction === "right" || element.direction === "left";
  const x1 = element.direction === "left" ? w : 0;
  const x2 = element.direction === "left" ? 0 : w;
  const y1 = element.direction === "up" ? h : 0;
  const y2 = element.direction === "up" ? 0 : h;
  const mx = horizontal ? (x1 + x2) / 2 : w / 2;
  const my = horizontal ? h / 2 : (y1 + y2) / 2;
  const arrowSize = 12 * scale;

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ overflow: "visible" }}>
      <line
        x1={horizontal ? x1 : mx}
        y1={horizontal ? my : y1}
        x2={horizontal ? x2 : mx}
        y2={horizontal ? my : y2}
        stroke={tone.border}
        strokeWidth={theme.stroke.normal}
      />
      {element.shape === "arrow" ? (
        <polygon
          points={
            horizontal
              ? element.direction === "right"
                ? `${x2},${my} ${x2 - arrowSize},${my - arrowSize / 2} ${x2 - arrowSize},${my + arrowSize / 2}`
                : `${x2},${my} ${x2 + arrowSize},${my - arrowSize / 2} ${x2 + arrowSize},${my + arrowSize / 2}`
              : element.direction === "down"
                ? `${mx},${y2} ${mx - arrowSize / 2},${y2 - arrowSize} ${mx + arrowSize / 2},${y2 - arrowSize}`
                : `${mx},${y2} ${mx - arrowSize / 2},${y2 + arrowSize} ${mx + arrowSize / 2},${y2 + arrowSize}`
          }
          fill={tone.border}
        />
      ) : null}
    </svg>
  );
}
