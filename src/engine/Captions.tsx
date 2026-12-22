import { useCurrentFrame } from "remotion";
import type { Timeline } from "../compiler/timeline";
import { captionRect, contentScale, safeAreaInsets } from "../theme/layout";
import { getTheme } from "../theme/themes";

/** Subtitles rendered outside the camera transform, inside the safe area. */
export function Captions({ timeline }: { timeline: Timeline }) {
  const frame = useCurrentFrame();
  const event = timeline.captions.find(
    (caption) => frame >= caption.range.start && frame < caption.range.end,
  );
  if (!event) return null;

  const theme = getTheme(timeline.themeId);
  const scale = contentScale(timeline.width, timeline.height);
  const rect = captionRect(theme, timeline.width, timeline.height);
  const insets = safeAreaInsets(theme, timeline.width, timeline.height);
  const y = timeline.captionPosition === "top" ? insets.top : rect.y;
  const fade = Math.min(
    1,
    (frame - event.range.start) / 6,
    (event.range.end - frame) / 6,
  );
  const opacity = Math.min(1, Math.max(0, fade));

  return (
    <div
      style={{
        position: "absolute",
        left: rect.x,
        top: y,
        width: rect.w,
        height: rect.h,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        opacity,
      }}
    >
      <div
        style={{
          maxWidth: "100%",
          boxSizing: "border-box",
          padding: `${16 * scale}px ${24 * scale}px`,
          borderRadius: theme.radii.m,
          background: theme.colors.captionBg,
          border: `${theme.stroke.thin}px solid ${theme.colors.border}`,
          color: theme.colors.captionText,
          fontFamily: theme.typography.families.sans,
          fontSize: theme.typography.roles.caption.size * scale,
          fontWeight: theme.typography.roles.caption.weight,
          lineHeight: theme.typography.roles.caption.lineHeight,
          textAlign: "center",
        }}
      >
        {event.text}
      </div>
    </div>
  );
}
