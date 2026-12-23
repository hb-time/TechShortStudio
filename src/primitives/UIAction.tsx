import type { UiElement } from "../schema";
import {
  actionProgress,
  actionsOfKind,
  cursorAt,
  lastActionBefore,
  typedTextAt,
} from "../engine/actionMath";
import type { PrimitiveProps } from "../engine/types";

export function UIAction({ element, ctx }: PrimitiveProps<UiElement>) {
  const { theme, scale, scene, frame, motion } = ctx;
  const uiState = motion.status;
  const rowHeight = 66 * scale;
  const headerHeight = 58 * scale;

  const visibleRows = element.rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row }) =>
        (row.appearAtState === undefined || row.appearAtState === uiState) &&
        (row.disappearAtState === undefined || row.disappearAtState !== uiState),
    );

  const rowY = (rowIndex: number) => {
    const visibleIndex = visibleRows.findIndex(({ index }) => index === rowIndex);
    return (visibleIndex < 0 ? 0 : visibleIndex) * rowHeight + rowHeight / 2;
  };

  const interactionActions = [
    ...actionsOfKind(scene.actions, element.id, "type"),
    ...actionsOfKind(scene.actions, element.id, "click"),
  ].sort((a, b) => a.entry.globalStart - b.entry.globalStart);

  const targetX = element.rect.w * 0.66;
  const cursor = cursorAt(scene.actions, element.id, rowY, frame, targetX, {
    x: targetX,
    y: rowHeight * 0.4,
  });
  const firstInteraction = interactionActions[0];
  const cursorOpacity = firstInteraction
    ? Math.min(1, Math.max(0, (frame - (firstInteraction.entry.globalStart - 12)) / 8))
    : 0;

  const lastClick = lastActionBefore(scene.actions, element.id, "click", frame);
  const clickProgress = lastClick ? actionProgress(lastClick.entry, frame) : 1;

  const scrollEntry = lastActionBefore(scene.actions, element.id, "scroll", frame);
  const scrollOffset = scrollEntry
    ? scrollEntry.action.payload.offset * actionProgress(scrollEntry.entry, frame)
    : 0;

  const activeTyping = actionsOfKind(scene.actions, element.id, "type").find(
    (item) =>
      frame >= item.entry.globalStart &&
      frame < item.entry.globalEnd &&
      item.action.payload.rowIndex !== undefined,
  );

  const fontSize = theme.typography.roles.body.size * 0.72 * scale;
  const small = theme.typography.roles.label.size * 0.82 * scale;

  const renderRow = (row: UiElement["rows"][number], index: number) => {
    const tone = theme.tones[row.tone];
    const isClicked =
      lastClick?.action.payload.rowIndex === index &&
      frame >= lastClick.entry.globalStart &&
      clickProgress < 1;
    const typed =
      row.kind === "input"
        ? typedTextAt(scene.actions, element.id, index, frame)
        : "";
    const baseStyle = {
      height: rowHeight,
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 16 * scale,
      padding: `0 ${18 * scale}px`,
      boxSizing: "border-box" as const,
      fontFamily: theme.typography.families.sans,
      fontSize,
      color: theme.colors.text,
      borderBottom: `${theme.stroke.thin}px solid ${theme.colors.border}`,
    };

    switch (row.kind) {
      case "divider":
        return (
          <div key={index} style={{ height: rowHeight }}>
            <div style={{ height: 1, background: theme.colors.border }} />
          </div>
        );
      case "nav":
        return (
          <div key={index} style={{ ...baseStyle, fontWeight: 700 }}>
            <span>{row.label}</span>
            <span style={{ color: theme.colors.textMuted, fontSize: small }}>{row.value}</span>
          </div>
        );
      case "input":
        return (
          <div key={index} style={{ ...baseStyle }}>
            <div
              style={{
                flex: 1,
                display: "flex",
                alignItems: "center",
                height: rowHeight * 0.62,
                border: `${theme.stroke.thin}px solid ${
                  activeTyping ? theme.colors.accent : theme.colors.border
                }`,
                borderRadius: theme.radii.s,
                padding: `0 ${12 * scale}px`,
                fontFamily: theme.typography.families.mono,
                fontSize: fontSize * 0.9,
                color: typed ? theme.colors.text : theme.colors.textMuted,
                overflow: "hidden",
                whiteSpace: "nowrap",
              }}
            >
              {typed || row.value || row.label}
              {activeTyping ? (
                <span
                  style={{
                    display: "inline-block",
                    width: 2,
                    height: fontSize,
                    background: theme.colors.accent,
                    marginLeft: 4,
                    opacity: frame % 20 < 10 ? 1 : 0,
                  }}
                />
              ) : null}
            </div>
          </div>
        );
      case "button":
        return (
          <div key={index} style={{ ...baseStyle, justifyContent: "flex-start" }}>
            <span
              style={{
                padding: `${8 * scale}px ${18 * scale}px`,
                borderRadius: theme.radii.pill,
                background: isClicked ? theme.colors.accent : tone.bg,
                color: isClicked ? "#FFFFFF" : tone.fg,
                border: `${theme.stroke.thin}px solid ${
                  isClicked ? theme.colors.accent : tone.border
                }`,
                fontWeight: 600,
                transform:
                  isClicked && clickProgress < 1
                    ? `scale(${1 - 0.04 * Math.sin(clickProgress * Math.PI)})`
                    : "scale(1)",
              }}
            >
              {row.label}
            </span>
          </div>
        );
      case "result":
        return (
          <div key={index} style={{ ...baseStyle, color: tone.fg }}>
            <span style={{ fontSize: small }}>{row.label}</span>
            <span style={{ fontFamily: theme.typography.families.mono }}>
              {row.value ?? ""}
            </span>
          </div>
        );
      case "metric":
        return (
          <div key={index} style={{ ...baseStyle, alignItems: "baseline" }}>
            <span style={{ fontSize: small, color: theme.colors.textMuted }}>{row.label}</span>
            <span
              style={{
                fontFamily: theme.typography.families.mono,
                fontSize: theme.typography.roles.metric.size * 0.55 * scale,
                fontWeight: 700,
                color: tone.fg,
              }}
            >
              {row.value ?? ""}
            </span>
          </div>
        );
      default:
        return (
          <div key={index} style={{ ...baseStyle, color: tone.fg }}>
            <span>{row.label}</span>
            <span style={{ color: theme.colors.textMuted, fontSize: small }}>
              {row.value ?? ""}
            </span>
          </div>
        );
    }
  };

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        background: theme.colors.surface,
        border: `${theme.stroke.thin}px solid ${theme.colors.border}`,
        borderRadius: theme.radii.l,
        boxShadow: theme.colors.shadow,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          height: headerHeight,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          gap: 14 * scale,
          padding: `0 ${18 * scale}px`,
          borderBottom: `${theme.stroke.thin}px solid ${theme.colors.border}`,
          background: theme.colors.surfaceAlt,
        }}
      >
        <div style={{ display: "flex", gap: 7 * scale }}>
          {[theme.colors.border, theme.colors.border, theme.colors.border].map((color, i) => (
            <span
              key={i}
              style={{
                width: 9 * scale,
                height: 9 * scale,
                borderRadius: "50%",
                background: color,
              }}
            />
          ))}
        </div>
        <span
          style={{
            fontFamily: theme.typography.families.sans,
            fontSize: small,
            fontWeight: 600,
            color: theme.colors.text,
            whiteSpace: "nowrap",
          }}
        >
          {element.title}
        </span>
        {element.url ? (
          <span
            style={{
              flex: 1,
              fontFamily: theme.typography.families.mono,
              fontSize: small * 0.82,
              color: theme.colors.textMuted,
              background: theme.colors.bg,
              borderRadius: theme.radii.pill,
              padding: `${3 * scale}px ${12 * scale}px`,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {element.url}
          </span>
        ) : (
          <span style={{ flex: 1 }} />
        )}
        {uiState !== element.initialState ? (
          <span
            style={{
              fontFamily: theme.typography.families.mono,
              fontSize: small * 0.78,
              color: theme.colors.accent,
              background: theme.colors.accentSoft,
              border: `${theme.stroke.thin}px solid ${theme.colors.accent}`,
              borderRadius: theme.radii.pill,
              padding: `${2 * scale}px ${10 * scale}px`,
              whiteSpace: "nowrap",
            }}
          >
            state: {uiState}
          </span>
        ) : null}
        {element.synthetic ? (
          <span
            style={{
              fontFamily: theme.typography.families.sans,
              fontSize: small * 0.8,
              color: theme.tones.warning.fg,
              background: theme.tones.warning.bg,
              border: `${theme.stroke.thin}px solid ${theme.tones.warning.border}`,
              borderRadius: theme.radii.pill,
              padding: `${2 * scale}px ${10 * scale}px`,
              whiteSpace: "nowrap",
            }}
          >
            演示界面
          </span>
        ) : null}
      </div>

      <div style={{ position: "relative", flex: 1, overflow: "hidden" }}>
        <div style={{ transform: `translateY(${-scrollOffset}px)` }}>
          {visibleRows.map(({ row, index }) => renderRow(row, index))}
        </div>

        {cursorOpacity > 0 ? (
          <div
            style={{
              position: "absolute",
              left: cursor.x,
              top: cursor.y,
              opacity: cursorOpacity,
              pointerEvents: "none",
            }}
          >
            <svg width={26 * scale} height={30 * scale} viewBox="0 0 26 30">
              <path
                d="M2 2 L2 24 L8.5 18.5 L13 28 L17.5 26 L13 16.5 L22 16 Z"
                fill={theme.colors.text}
                stroke={theme.colors.surface}
                strokeWidth={1.6}
              />
            </svg>
            {lastClick && clickProgress < 1 ? (
              <span
                style={{
                  position: "absolute",
                  left: -6 * scale,
                  top: -6 * scale,
                  width: (10 + 34 * clickProgress) * scale,
                  height: (10 + 34 * clickProgress) * scale,
                  borderRadius: "50%",
                  border: `${theme.stroke.normal}px solid ${theme.colors.accent}`,
                  opacity: 1 - clickProgress,
                }}
              />
            ) : null}
          </div>
        ) : null}

        {element.cursorLabel ? (
          <span
            style={{
              position: "absolute",
              right: 12 * scale,
              bottom: 10 * scale,
              fontFamily: theme.typography.families.sans,
              fontSize: small * 0.72,
              color: theme.colors.textMuted,
              background: theme.colors.surface,
              border: `${theme.stroke.thin}px solid ${theme.colors.border}`,
              borderRadius: theme.radii.pill,
              padding: `${2 * scale}px ${9 * scale}px`,
            }}
          >
            {element.cursorLabel}
          </span>
        ) : null}
      </div>
    </div>
  );
}
