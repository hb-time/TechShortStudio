import type { SceneContext } from "../engine/types";
import { renderElements } from "../engine/elements";
import { captionRect, safeAreaRect } from "../theme/layout";

export function MechanismTemplate({ ctx }: { ctx: SceneContext }) {
  const { theme, timeline, scale } = ctx;
  const legend = ctx.scene.props.legend === true;
  const tones = new Set(
    ctx.scene.elements
      .filter((element) => element.type === "node" && element.tone !== "neutral")
      .map((element) => (element.type === "node" ? element.tone : "neutral")),
  );
  const safe = safeAreaRect(theme, timeline.width, timeline.height);
  const caption = captionRect(theme, timeline.width, timeline.height);

  return (
    <>
      {renderElements(ctx)}
      {legend && tones.size > 0 ? (
        <div
          style={{
            position: "absolute",
            left: safe.x,
            top: caption.y - 48 * scale,
            display: "flex",
            gap: 18 * scale,
            fontFamily: theme.typography.families.sans,
            fontSize: theme.typography.roles.label.size * 0.7 * scale,
            color: theme.colors.textMuted,
          }}
        >
          {[...tones].map((tone) => (
            <span key={tone} style={{ display: "flex", alignItems: "center", gap: 8 * scale }}>
              <span
                style={{
                  width: 12 * scale,
                  height: 12 * scale,
                  borderRadius: "50%",
                  background: theme.tones[tone].border,
                }}
              />
              {tone === "success" ? "成功" : tone === "error" ? "异常" : tone === "accent" ? "处理中" : tone}
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
}
