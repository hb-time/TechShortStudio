import type { CodeElement } from "../schema";
import {
  actionProgress,
  actionsOfKind,
  lastActionBefore,
} from "../engine/actionMath";
import { tokenizeCodeLine, type TokenKind } from "../engine/syntax";
import { diffMarker } from "../engine/templateMath";
import { usePreparedCode } from "../engine/CodeTokensContext";
import type { Theme } from "../theme/tokens";
import type { PrimitiveProps } from "../engine/types";

function tokenColor(theme: Theme, kind: TokenKind): string {
  switch (kind) {
    case "keyword":
      return theme.colors.syntax.keyword;
    case "string":
      return theme.colors.syntax.string;
    case "number":
      return theme.colors.syntax.number;
    case "comment":
      return theme.colors.syntax.comment;
    case "function":
      return theme.colors.syntax.function;
    case "property":
      return theme.colors.syntax.property;
    case "punctuation":
      return theme.colors.syntax.punctuation;
    default:
      return theme.colors.text;
  }
}

export function CodeDiff({ element, ctx }: PrimitiveProps<CodeElement>) {
  const { theme, scale, scene, frame } = ctx;
  const prepared = usePreparedCode(scene.id, element.id);
  const highlight = lastActionBefore(scene.actions, element.id, "highlight", frame);
  const currentLine = highlight ? highlight.action.payload.line : -1;

  const outputEntry = lastActionBefore(scene.actions, element.id, "output", frame);
  const visibleOutput = outputEntry
    ? Math.ceil(
        actionProgress(outputEntry.entry, frame) * outputEntry.action.payload.count,
      )
    : 0;

  const variables = element.variables.map((variable) => ({ ...variable }));
  for (const item of actionsOfKind(scene.actions, element.id, "variable")) {
    if (item.entry.globalStart > frame) break;
    const target = variables.find((variable) => variable.name === item.action.payload.name);
    if (target) target.value = item.action.payload.value;
  }

  const fontSize = theme.typography.roles.code.size * scale;
  const lineHeight = theme.typography.roles.code.lineHeight;
  const modeLabel =
    element.executionMode === "verified"
      ? "本地验证输出"
      : element.executionMode === "simulated"
        ? "模拟输出"
        : "无执行输出";
  const modeTone =
    element.executionMode === "verified"
      ? theme.tones.success
      : element.executionMode === "simulated"
        ? theme.tones.warning
        : theme.tones.muted;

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
        borderRadius: theme.radii.m,
        boxShadow: theme.colors.shadow,
        overflow: "hidden",
        fontFamily: theme.typography.families.mono,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: `${14 * scale}px ${22 * scale}px`,
          borderBottom: `${theme.stroke.thin}px solid ${theme.colors.border}`,
          background: theme.colors.surfaceAlt,
          gap: 12 * scale,
        }}
      >
        <div
          style={{
            fontSize: fontSize * 0.8,
            color: theme.colors.text,
            fontWeight: 600,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {element.filename ?? `snippet.${element.language}`}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 * scale }}>
          <span style={{ fontSize: fontSize * 0.7, color: theme.colors.textMuted }}>
            {element.language}
          </span>
          <span
            style={{
              fontSize: fontSize * 0.66,
              color: modeTone.fg,
              border: `${theme.stroke.thin}px solid ${modeTone.border}`,
              background: modeTone.bg,
              borderRadius: theme.radii.pill,
              padding: `${3 * scale}px ${10 * scale}px`,
              whiteSpace: "nowrap",
            }}
          >
            {modeLabel}
          </span>
        </div>
      </div>

      <div
        style={{
          padding: `${18 * scale}px ${10 * scale}px ${12 * scale}px`,
          flex: "0 1 auto",
          overflow: "hidden",
        }}
      >
        {element.lines.map((line, index) => {
          const active = index === currentLine;
          return (
            <div
              key={index}
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: 14 * scale,
                padding: `${2 * scale}px ${12 * scale}px`,
                borderRadius: theme.radii.s,
                background: active ? theme.colors.accentSoft : "transparent",
                borderLeft: `${theme.stroke.thick}px solid ${
                  active ? theme.colors.accent : "transparent"
                }`,
                whiteSpace: "pre",
                fontSize,
                lineHeight,
                color: theme.tones[line.tone].fg,
              }}
            >
              <span
                style={{
                  width: 30 * scale,
                  flexShrink: 0,
                  textAlign: "right",
                  color: active ? theme.colors.accent : theme.colors.textMuted,
                  fontSize: fontSize * 0.72,
                }}
              >
                {index + 1}
              </span>
              <span
                style={{
                  width: 20 * scale,
                  flexShrink: 0,
                  textAlign: "center",
                  color: theme.tones[line.tone].fg,
                  fontWeight: 700,
                }}
              >
                {diffMarker(line.tone)}
              </span>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                {line.tone !== "neutral" ? (
                  line.text || " "
                ) : prepared?.lines[index] ? (
                  prepared.lines[index]?.map((token, tokenIndex) => (
                    <span
                      key={tokenIndex}
                      style={{ color: token.color ?? theme.colors.text }}
                    >
                      {token.text}
                    </span>
                  ))
                ) : (
                  tokenizeCodeLine(line.text, element.language).map((token, tokenIndex) => (
                    <span
                      key={tokenIndex}
                      style={{ color: tokenColor(theme, token.kind) }}
                    >
                      {token.text}
                    </span>
                  ))
                )}
              </span>
            </div>
          );
        })}
      </div>

      {element.output.length > 0 && visibleOutput > 0 ? (
        <div
          style={{
            borderTop: `${theme.stroke.thin}px solid ${theme.colors.border}`,
            padding: `${12 * scale}px ${22 * scale}px`,
            background: theme.colors.surfaceAlt,
          }}
        >
          <div
            style={{
              fontSize: fontSize * 0.68,
              color: theme.colors.textMuted,
              marginBottom: 6 * scale,
              letterSpacing: 1,
            }}
          >
            输出
          </div>
          {element.output.slice(0, visibleOutput).map((line, index) => (
            <div
              key={index}
              style={{
                fontSize,
                lineHeight,
                color: theme.tones[line.tone].fg,
                whiteSpace: "pre",
              }}
            >
              {line.text}
            </div>
          ))}
        </div>
      ) : null}

      {variables.length > 0 ? (
        <div
          style={{
            marginTop: "auto",
            display: "flex",
            flexWrap: "wrap",
            gap: 10 * scale,
            padding: `${12 * scale}px ${22 * scale}px`,
            borderTop: `${theme.stroke.thin}px solid ${theme.colors.border}`,
          }}
        >
          {variables.map((variable) => (
            <span
              key={variable.name}
              style={{
                fontSize: fontSize * 0.7,
                color: theme.colors.text,
                background: theme.colors.surfaceAlt,
                border: `${theme.stroke.thin}px solid ${theme.colors.border}`,
                borderRadius: theme.radii.pill,
                padding: `${3 * scale}px ${12 * scale}px`,
              }}
            >
              {variable.name} = {variable.value}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
