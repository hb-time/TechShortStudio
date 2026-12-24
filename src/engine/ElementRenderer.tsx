import type { SceneElement } from "../schema";
import { focusStateAt } from "../compiler/focus";
import { elementMotion } from "./actionMath";
import type { SceneContext } from "./types";
import { FocusMask } from "../primitives/FocusMask";
import { TextBlock } from "../primitives/TextBlock";
import { NodeBlock } from "../primitives/NodeBlock";
import { PanelBlock } from "../primitives/PanelBlock";
import { CodeDiff } from "../primitives/CodeDiff";
import { CompareBlock } from "../primitives/CompareBlock";
import { UIAction } from "../primitives/UIAction";
import { DataViz } from "../primitives/DataViz";
import { ShapeBlock } from "../primitives/ShapeBlock";
import { FlowPath } from "../primitives/FlowPath";
import { AnnotationBlock } from "../primitives/AnnotationBlock";
import { ImageBlock } from "../primitives/ImageBlock";
import { SvgBlock } from "../primitives/SvgBlock";

const RING_TYPES = new Set<SceneElement["type"]>([
  "node",
  "panel",
  "code",
  "compare",
  "ui",
  "chart",
]);

export function ElementRenderer({
  element,
  ctx,
}: {
  element: SceneElement;
  ctx: SceneContext;
}) {
  const focusState = focusStateAt(ctx.scene.focusRanges, element.id, ctx.frame);
  if (focusState === "hidden") return null;
  if (ctx.editorSoloId && ctx.editorSoloId !== element.id) return null;
  if (ctx.editorHidden?.has(element.id)) return null;

  const motion = elementMotion(element, ctx.scene.actions, ctx.frame);
  if (motion.presence <= 0.001) return null;

  let visibleSince = ctx.scene.range.start;
  for (const entry of ctx.scene.focusRanges) {
    if (
      entry.elementId === element.id &&
      ctx.frame >= entry.range.start &&
      ctx.frame < entry.range.end
    ) {
      visibleSince = entry.range.start;
      break;
    }
  }

  const elementCtx = {
    ...ctx,
    focusState,
    visibleSince,
    motion,
  };

  const primitive = (() => {
    switch (element.type) {
      case "text":
        return <TextBlock element={element} ctx={elementCtx} />;
      case "node":
        return <NodeBlock element={element} ctx={elementCtx} />;
      case "panel":
        return <PanelBlock element={element} ctx={elementCtx} />;
      case "code":
        return <CodeDiff element={element} ctx={elementCtx} />;
      case "compare":
        return <CompareBlock element={element} ctx={elementCtx} />;
      case "ui":
        return <UIAction element={element} ctx={elementCtx} />;
      case "chart":
        return <DataViz element={element} ctx={elementCtx} />;
      case "shape":
        return <ShapeBlock element={element} ctx={elementCtx} />;
      case "flow":
        return <FlowPath element={element} ctx={elementCtx} />;
      case "annotation":
        return <AnnotationBlock element={element} ctx={elementCtx} />;
      case "image":
        return <ImageBlock element={element} ctx={elementCtx} />;
      case "svg":
        return <SvgBlock element={element} ctx={elementCtx} />;
      default: {
        const exhaustive: never = element;
        throw new Error(`unknown element type ${String(exhaustive)}`);
      }
    }
  })();

  return (
    <div
      style={{
        position: "absolute",
        left: motion.rect.x,
        top: motion.rect.y,
        width: motion.rect.w,
        height: motion.rect.h,
        opacity: motion.presence,
        ...(element.rotation ? { transform: `rotate(${element.rotation}deg)`, transformOrigin: "50% 50%" } : {}),
      }}
    >
      <FocusMask
        state={focusState}
        theme={ctx.theme}
        showRing={RING_TYPES.has(element.type)}
        contextOpacity={element.type === "text" ? 0.8 : 0.5}
        style={{ width: "100%", height: "100%" }}
      >
        {primitive}
      </FocusMask>
    </div>
  );
}
