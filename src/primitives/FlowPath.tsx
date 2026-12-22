import type { FlowElement } from "../schema";
import { actionProgress, elementMotion, lastActionBefore } from "../engine/actionMath";
import {
  partialPathData,
  pointAtProgress,
  shortestPath,
  type Point,
} from "../engine/flow";
import type { PrimitiveProps } from "../engine/types";

export function FlowPath({ element, ctx }: PrimitiveProps<FlowElement>) {
  const { theme, scale, scene, frame } = ctx;
  const nodeRects = new Map<string, { x: number; y: number; w: number; h: number }>();
  for (const candidate of scene.elements) {
    if (candidate.type !== "node") continue;
    nodeRects.set(candidate.id, elementMotion(candidate, scene.actions, frame).rect);
  }
  const center = (id: string): Point | null => {
    const rect = nodeRects.get(id);
    if (!rect) return null;
    return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
  };

  const flowAction = lastActionBefore(scene.actions, element.id, "flow", frame);
  const progress = flowAction ? actionProgress(flowAction.entry, frame) : 0;
  const route = flowAction
    ? shortestPath(
        element.edges,
        flowAction.action.payload.fromNodeId,
        flowAction.action.payload.toNodeId,
      )
    : [];
  const routePoints = route
    .map((id) => center(id))
    .filter((point): point is Point => point !== null);

  const tone = theme.tones[element.tone];
  const { rect } = element;

  return (
    <svg
      width={rect.w}
      height={rect.h}
      viewBox={`${rect.x} ${rect.y} ${rect.w} ${rect.h}`}
      style={{ position: "absolute", left: 0, top: 0, overflow: "visible", pointerEvents: "none" }}
    >
      {element.edges.map((edge, index) => {
        const from = center(edge.fromId);
        const to = center(edge.toId);
        if (!from || !to) return null;
        return (
          <g key={`${edge.fromId}-${edge.toId}-${index}`}>
            <line
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              stroke={theme.colors.grid}
              strokeWidth={theme.stroke.thin}
              strokeDasharray="10 12"
            />
            {edge.label ? (
              <g>
                <rect
                  x={(from.x + to.x) / 2 - 52 * scale}
                  y={(from.y + to.y) / 2 - 20 * scale}
                  width={104 * scale}
                  height={40 * scale}
                  rx={20 * scale}
                  fill={theme.colors.bg}
                  stroke={theme.colors.border}
                  strokeWidth={theme.stroke.thin}
                />
                <text
                  x={(from.x + to.x) / 2}
                  y={(from.y + to.y) / 2 + 8 * scale}
                  textAnchor="middle"
                  fontFamily={theme.typography.families.mono}
                  fontSize={24 * scale}
                  fill={theme.colors.textMuted}
                >
                  {edge.label}
                </text>
              </g>
            ) : null}
          </g>
        );
      })}

      {routePoints.length >= 2 && progress > 0 ? (
        <>
          <path
            d={partialPathData(routePoints, progress)}
            fill="none"
            stroke={tone.border}
            strokeWidth={theme.stroke.thick}
            strokeLinecap="round"
          />
          {(() => {
            const point = pointAtProgress(routePoints, progress);
            return (
              <g>
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={13 * scale}
                  fill={tone.border}
                  stroke={theme.colors.surface}
                  strokeWidth={theme.stroke.normal}
                />
              </g>
            );
          })()}
        </>
      ) : null}
    </svg>
  );
}
