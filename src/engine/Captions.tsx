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
  const plain = timeline.captionStyle === "plain";
  const maxLines = timeline.captionMaxLines;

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
          padding: plain ? `${6 * scale}px ${10 * scale}px` : `${16 * scale}px ${24 * scale}px`,
          borderRadius: plain ? 0 : theme.radii.m,
          background: plain ? "transparent" : theme.colors.captionBg,
          border: plain ? "none" : `${theme.stroke.thin}px solid ${theme.colors.border}`,
          color: theme.colors.captionText,
          fontFamily: theme.typography.families.sans,
          fontSize: theme.typography.roles.caption.size * scale,
          fontWeight: plain ? 700 : theme.typography.roles.caption.weight,
          lineHeight: theme.typography.roles.caption.lineHeight,
          textAlign: "center",
          textShadow: plain
            ? theme.mode === "light"
              ? `0 ${2 * scale}px ${8 * scale}px rgba(255,255,255,0.95), 0 0 ${3 * scale}px rgba(255,255,255,0.95)`
              : `0 ${2 * scale}px ${10 * scale}px rgba(0,0,0,0.9), 0 0 ${3 * scale}px rgba(0,0,0,0.9)`
            : undefined,
          display: "-webkit-box",
          WebkitLineClamp: maxLines,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {event.text}
      </div>
    </div>
  );
}
