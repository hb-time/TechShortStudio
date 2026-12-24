import type { FlowElement } from "../schema";
import { actionProgress, actionsOfKind, elementMotion } from "../engine/actionMath";
import {
  edgePathData,
  routePathSample,
  shortestPath,
  type Point,
} from "../engine/flow";
import { partialPathFromPoints, pointAtProgress as pointOnPath } from "../svg/path";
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

  const flows = actionsOfKind(scene.actions, element.id, "flow")
    .map((entry) => {
      const progress = actionProgress(entry.entry, frame);
      const route = shortestPath(
        element.edges,
        entry.action.payload.fromNodeId,
        entry.action.payload.toNodeId,
      );
      const sample = routePathSample(route, element.edges, center);
      return { progress, route, sample };
    })
    .filter((flow) => flow.progress > 0 && flow.sample !== null);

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
            <path
              d={edgePathData(edge, from, to)}
              fill="none"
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

      {flows.map((flow, index) =>
        flow.sample ? (
          <g key={`flow-${index}`}>
            <path
              d={partialPathFromPoints(flow.sample.points, flow.progress)}
              fill="none"
              stroke={tone.border}
              strokeWidth={theme.stroke.thick}
              strokeLinecap="round"
            />
            {(() => {
              const point = pointOnPath(flow.sample!, flow.progress);
              return (
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={13 * scale}
                  fill={tone.border}
                  stroke={theme.colors.surface}
                  strokeWidth={theme.stroke.normal}
                />
              );
            })()}
          </g>
        ) : null,
      )}
    </svg>
  );
}
