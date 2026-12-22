import { useCurrentFrame } from "remotion";
import type { Timeline } from "../compiler/timeline";
import { activeIdsAt } from "../compiler/focus";
import { captionRect, contentScale, safeAreaRect } from "../theme/layout";
import { getTheme } from "../theme/themes";

/**
 * Debug-only overlay: safe area, caption zone, current scene, focus targets,
 * beat positions and a mini timeline with a playhead.
 */
export function DebugOverlay({ timeline }: { timeline: Timeline }) {
  const frame = useCurrentFrame();
  const theme = getTheme(timeline.themeId);
  const scale = contentScale(timeline.width, timeline.height);
  const safe = safeAreaRect(theme, timeline.width, timeline.height);
  const caption = captionRect(theme, timeline.width, timeline.height);
  const scene = timeline.scenes.find(
    (item) => frame >= item.range.start && frame < item.range.end,
  );
  const active = activeIdsAt(scene?.focusRanges ?? [], frame);
  const beatIndex = timeline.beatFrames.filter((beat) => beat <= frame).length - 1;
  const fontSize = 18 * scale;
  const debug = theme.colors.debug;

  const timelineY = timeline.height - 22 * scale;
  const timelineX = safe.x;
  const timelineW = safe.w;
  const toX = (value: number) => timelineX + (value / timeline.durationInFrames) * timelineW;

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: 999,
        fontFamily: theme.typography.families.mono,
        fontSize,
        color: debug,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: safe.x,
          top: safe.y,
          width: safe.w,
          height: safe.h,
          border: `2px dashed ${debug}`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: caption.x,
          top: caption.y,
          width: caption.w,
          height: caption.h,
          border: `1px dotted ${debug}`,
          opacity: 0.55,
        }}
      />

      <div
        style={{
          position: "absolute",
          left: safe.x,
          top: safe.y + 10 * scale,
          maxWidth: safe.w * 0.9,
          padding: `${8 * scale}px ${12 * scale}px`,
          background: "rgba(0,0,0,0.72)",
          color: "#FFFFFF",
          borderRadius: 8 * scale,
          lineHeight: 1.5,
          whiteSpace: "pre-wrap",
        }}
      >
        {`#${frame}  ${(frame / timeline.fps).toFixed(2)}s  ${timeline.width}x${timeline.height}@${timeline.fps}  ${timeline.bpm}bpm  beat ${beatIndex}
scene ${scene ? `${scene.id} [${scene.range.start},${scene.range.end}) ${scene.kind}` : "-"}
focus ${active.length > 0 ? active.join(", ") : "(none)"}  safe ${safe.x},${safe.y} ${safe.w}x${safe.h}`}
      </div>

      <div
        style={{
          position: "absolute",
          left: timelineX,
          top: timelineY,
          width: timelineW,
          height: 10 * scale,
          borderTop: `1px solid ${debug}`,
        }}
      >
        {timeline.scenes.map((item) => (
          <div
            key={item.id}
            style={{
              position: "absolute",
              left: toX(item.range.start) - timelineX,
              width: Math.max(1, toX(item.range.end) - toX(item.range.start)),
              top: 0,
              height: 6 * scale,
              background: debug,
              opacity: item.id === scene?.id ? 0.9 : 0.25,
            }}
          />
        ))}
        {timeline.beatFrames.map((beat, index) => (
          <div
            key={index}
            style={{
              position: "absolute",
              left: toX(beat) - timelineX,
              top: -4 * scale,
              width: 1,
              height: 10 * scale,
              background: debug,
              opacity: 0.6,
            }}
          />
        ))}
        <div
          style={{
            position: "absolute",
            left: toX(frame) - timelineX,
            top: -7 * scale,
            width: 3 * scale,
            height: 18 * scale,
            background: "#FFFFFF",
          }}
        />
      </div>
    </div>
  );
}
