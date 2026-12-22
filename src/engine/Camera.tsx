import type { CSSProperties, ReactNode } from "react";
import type { Rect } from "../schema/common";
import { cameraTransform } from "../compiler/camera";

/**
 * Applies the world → screen transform exactly once for a scene.
 * Children are authored in canvas coordinates.
 */
export function Camera({
  viewport,
  canvasWidth,
  canvasHeight,
  children,
}: {
  viewport: Rect;
  canvasWidth: number;
  canvasHeight: number;
  children: ReactNode;
}) {
  const transform = cameraTransform(viewport, canvasWidth);
  const style: CSSProperties = {
    position: "absolute",
    left: 0,
    top: 0,
    width: canvasWidth,
    height: canvasHeight,
    transformOrigin: "0 0",
    transform: `translate(${transform.translateX}px, ${transform.translateY}px) scale(${transform.scale})`,
  };
  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
      <div style={style}>{children}</div>
    </div>
  );
}
