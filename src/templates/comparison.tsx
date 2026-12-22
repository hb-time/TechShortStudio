import type { SceneContext } from "../engine/types";
import { renderElements } from "../engine/elements";
import { safeAreaRect } from "../theme/layout";

export function ComparisonTemplate({ ctx }: { ctx: SceneContext }) {
  const { theme, timeline, scale } = ctx;
  const compare = ctx.scene.elements.find((element) => element.type === "compare");
  const emphasize = ctx.scene.props.emphasizeScale === true;
  const safe = safeAreaRect(theme, timeline.width, timeline.height);

  return (
    <>
      {renderElements(ctx)}
      {emphasize && compare && compare.type === "compare" ? (
        <div
          style={{
            position: "absolute",
            right: safe.x,
            top: safe.y,
            display: "flex",
            alignItems: "center",
            gap: 8 * scale,
            fontFamily: theme.typography.families.mono,
            fontSize: theme.typography.roles.label.size * 0.66 * scale,
            color: theme.colors.textMuted,
            border: `${theme.stroke.thin}px solid ${theme.colors.border}`,
            borderRadius: theme.radii.pill,
            padding: `${4 * scale}px ${12 * scale}px`,
            background: theme.colors.surface,
          }}
        >
          A/B 同尺度 · 0–{compare.scaleMax ?? "auto"} {compare.unit}
        </div>
      ) : null}
    </>
  );
}
