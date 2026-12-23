import type { AnnotationElement } from "../schema";
import { elementMotion } from "../engine/actionMath";
import type { PrimitiveProps } from "../engine/types";

/**
 * Callout for v0.2: a label box (rendered in the element's own rect) with a
 * leader line and arrow pointing at the target element's current centre, plus
 * a thin outline around the target. Coordinates are local to the box.
 */
export function AnnotationBlock({ element, ctx }: PrimitiveProps<AnnotationElement>) {
  const { theme, scale, scene, frame } = ctx;
  const tone = theme.tones[element.tone];
  const target = scene.elements.find((item) => item.id === element.targetId);
  const targetRect = target
    ? elementMotion(target, scene.actions, frame).rect
    : null;

  const w = element.rect.w;
  const h = element.rect.h;

  let line = null;
  if (targetRect) {
    const tx = targetRect.x + targetRect.w / 2 - element.rect.x;
    const ty = targetRect.y + targetRect.h / 2 - element.rect.y;
    let sx: number;
    let sy: number;
    if (element.side === "right") {
      sx = w;
      sy = h / 2;
    } else if (element.side === "left") {
      sx = 0;
      sy = h / 2;
    } else if (element.side === "top") {
      sx = w / 2;
      sy = 0;
    } else {
      sx = w / 2;
      sy = h;
    }
    const dx = tx - sx;
    const dy = ty - sy;
    const length = Math.hypot(dx, dy) || 1;
    const ux = dx / length;
    const uy = dy / length;
    // Stop the line at the target outline (~10px before centre).
    const stop = Math.max(0, length - 10 * scale);
    const ex = sx + ux * stop;
    const ey = sy + uy * stop;
    const head = 14 * scale;
    const bx = ex - ux * head;
    const by = ey - uy * head;
    const nx = -uy;
    const ny = ux;

    line = (
      <svg
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: "100%",
          height: "100%",
          overflow: "visible",
          pointerEvents: "none",
        }}
      >
        <line
          x1={sx}
          y1={sy}
          x2={ex}
          y2={ey}
          stroke={tone.border}
          strokeWidth={theme.stroke.normal}
          strokeDasharray="8 6"
          strokeLinecap="round"
        />
        <polygon
          points={`${ex},${ey} ${bx + nx * head * 0.5},${by + ny * head * 0.5} ${bx - nx * head * 0.5},${by - ny * head * 0.5}`}
          fill={tone.border}
        />
        <rect
          x={targetRect.x - element.rect.x - 8 * scale}
          y={targetRect.y - element.rect.y - 8 * scale}
          width={targetRect.w + 16 * scale}
          height={targetRect.h + 16 * scale}
          rx={theme.radii.m}
          fill="none"
          stroke={tone.border}
          strokeWidth={theme.stroke.thin}
        />
      </svg>
    );
  }

  return (
    <>
      {line}
      <div
        style={{
          position: "relative",
          zIndex: 1,
          width: "100%",
          height: "100%",
          boxSizing: "border-box",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: `${8 * scale}px ${16 * scale}px`,
          background: tone.bg,
          border: `${theme.stroke.normal}px solid ${tone.border}`,
          borderRadius: theme.radii.m,
          fontFamily: theme.typography.families.sans,
          fontSize: theme.typography.roles.label.size * 0.92 * scale,
          fontWeight: 600,
          lineHeight: theme.typography.roles.label.lineHeight,
          color: tone.fg,
          textAlign: "center",
        }}
      >
        {element.label}
      </div>
    </>
  );
}
