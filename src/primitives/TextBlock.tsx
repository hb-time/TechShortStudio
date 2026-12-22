import type { TextElement } from "../schema";
import type { PrimitiveProps } from "../engine/types";
import { KineticText } from "./KineticText";

export function TextBlock({ element, ctx }: PrimitiveProps<TextElement>) {
  const token = ctx.theme.typography.roles[element.role];
  const fontSize = token.size * ctx.scale;
  const style = {
    width: "100%",
    height: "100%",
    fontFamily:
      element.role === "mono" ? ctx.theme.typography.families.mono : ctx.theme.typography.families.sans,
    fontSize,
    fontWeight: token.weight,
    lineHeight: token.lineHeight,
    letterSpacing: token.letterSpacing * ctx.scale,
    color: ctx.theme.tones[element.tone].fg,
    textAlign: element.align,
    overflow: "visible",
    wordBreak: "break-word" as const,
  };

  if (element.animation === "kinetic") {
    return (
      <KineticText
        text={element.content}
        frame={ctx.frame}
        visibleSince={ctx.visibleSince}
        staggerFrames={ctx.theme.motion.staggerFrames}
        style={style}
      />
    );
  }

  return <div style={style}>{element.content}</div>;
}
