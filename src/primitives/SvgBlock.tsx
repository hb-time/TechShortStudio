import type { SvgElement } from "../schema/elements";
import type { SvgNode, SvgStyle } from "../schema/svg";
import type { PrimitiveProps } from "../engine/types";
import { FONT_SANS } from "../theme/tokens";
import {
  evaluateNodePose,
  gradientAt,
  localMatrix,
  maskAt,
  multiplyMatrix,
  nodeMorphData,
  trackValue,
  type Matrix,
} from "../svg/evaluate";
import { samplePathData, parsePoints } from "../svg/path";

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function matrixAttr(matrix: Matrix): string {
  return `matrix(${matrix.map((n) => (Math.round(n * 10000) / 10000).toString()).join(" ")})`;
}

function rewritePaint(value: string, prefix: string): string {
  return value.replace(/url\(\s*#([^)]+)\)/g, (_all, id: string) => `url(#${prefix}${id})`);
}

export function trimWindow(pose: { trimStart: number; trimEnd: number; trimOffset: number }): { start: number; end: number } {
  // trimOffset shifts the whole visible window along the path (fraction of
  // length), so a creator can slide a dash segment without changing its length.
  const start = Math.min(1, Math.max(0, pose.trimStart + pose.trimOffset));
  const end = Math.min(1, Math.max(start, pose.trimEnd + pose.trimOffset));
  return { start, end };
}

function pathTrims(element: SvgElement, node: SvgNode, frame: number, d: string) {
  const pose = evaluateNodePose(element, node, frame);
  let total: number;
  try {
    total = samplePathData(d).totalLength;
  } catch {
    total = 0;
  }
  const window = trimWindow(pose);
  const active = total > 0 && (window.start > 0 || window.end < 1);
  return {
    pathLength: active ? 1 : undefined,
    strokeDasharray: active ? `${Math.max(0, window.end - window.start)} 1` : node.style.strokeDasharray,
    strokeDashoffset: active ? -(window.start + pose.dashOffset) : pose.dashOffset,
  };
}

function ShapeNode({ element, node, frame, prefix }: { element: SvgElement; node: SvgNode; frame: number; prefix: string }) {
  const pose = evaluateNodePose(element, node, frame);
  const stroke = rewritePaint(pose.stroke, prefix);
  const fill = rewritePaint(pose.fill, prefix);
  const style: SvgStyle = node.style;
  const common = {
    fill,
    stroke,
    strokeWidth: pose.strokeWidth,
    opacity: pose.opacity,
    strokeLinecap: style.strokeLinecap,
    strokeLinejoin: style.strokeLinejoin,
    fillRule: style.fillRule,
    vectorEffect: "non-scaling-stroke" as const,
  };
  const g = node.geometry;
  if (node.type === "rect") {
    return <rect x={g.x ?? 0} y={g.y ?? 0} width={Math.max(0, g.width ?? 0)} height={Math.max(0, g.height ?? 0)} rx={g.rx} ry={g.ry} {...common} />;
  }
  if (node.type === "circle") {
    return <circle cx={g.cx ?? 0} cy={g.cy ?? 0} r={Math.max(0, g.r ?? 0)} {...common} />;
  }
  if (node.type === "ellipse") {
    return <ellipse cx={g.cx ?? 0} cy={g.cy ?? 0} rx={Math.max(0, g.rx ?? 0)} ry={Math.max(0, g.ry ?? 0)} {...common} />;
  }
  if (node.type === "line") {
    return <line x1={g.x1 ?? 0} y1={g.y1 ?? 0} x2={g.x2 ?? 0} y2={g.y2 ?? 0} {...common} />;
  }
  if (node.type === "polyline" || node.type === "polygon") {
    const points = parsePoints(g.points ?? "");
    return (
      <polygon
        points={points.map((point) => `${point.x},${point.y}`).join(" ")}
        {...common}
        {...(node.type === "polyline" ? { fill: "none" } : {})}
      />
    );
  }
  if (node.type === "text") {
    const letterSpacing = trackValue(element, node.id, "letterSpacing", frame);
    return (
      <text
        x={g.x ?? 0}
        y={g.y ?? 0}
        fill={fill}
        stroke={stroke}
        strokeWidth={pose.strokeWidth}
        opacity={pose.opacity}
        fontFamily={g.fontFamily ?? FONT_SANS}
        fontSize={g.fontSize}
        fontWeight={g.fontWeight}
        letterSpacing={typeof letterSpacing === "number" ? letterSpacing : g.letterSpacing}
        textAnchor={g.textAnchor}
        dominantBaseline="alphabetic"
      >
        {g.text ?? ""}
      </text>
    );
  }
  return null;
}

function NodeGroup({ element, node, frame, prefix, parentMatrix }: { element: SvgElement; node: SvgNode; frame: number; prefix: string; parentMatrix: Matrix }) {
  if (node.hidden || node.style.visible === false) return null;
  const copies: React.ReactNode[] = [];
  const count = Math.max(1, Math.round(node.repeat.count));
  for (let index = 0; index < count; index += 1) {
    const playFrame = Math.max(0, frame - index * node.repeat.delayFrames);
    const pose = evaluateNodePose(element, node, frame, index);
    const matrix = multiplyMatrix(parentMatrix, localMatrix(pose));
    const clip = node.style.clipPathId ? `url(#${prefix}${node.style.clipPathId})` : undefined;
    const mask = node.style.maskId ? `url(#${prefix}${node.style.maskId})` : undefined;
    const pathD = nodeMorphData(element, node, playFrame)?.d ?? node.geometry.d;
    const trim = node.type === "path" && pathD ? pathTrims(element, node, playFrame, pathD) : null;
    const content =
      node.type === "path" && pathD ? (
        <path
          d={pathD}
          pathLength={trim?.pathLength}
          strokeDasharray={trim?.strokeDasharray}
          strokeDashoffset={trim?.strokeDashoffset}
          style={node.style.strokeDasharray && !trim?.pathLength ? { strokeDasharray: node.style.strokeDasharray } : undefined}
          fill={rewritePaint(pose.fill, prefix)}
          stroke={rewritePaint(pose.stroke, prefix)}
          strokeWidth={pose.strokeWidth}
          opacity={pose.opacity}
          strokeLinecap={node.style.strokeLinecap}
          strokeLinejoin={node.style.strokeLinejoin}
          fillRule={node.style.fillRule}
          vectorEffect="non-scaling-stroke"
        />
      ) : (
        <ShapeNode element={element} node={node} frame={playFrame} prefix={prefix} />
      );
    copies.push(
      <g
        key={`${node.id}-${index}`}
        transform={matrixAttr(matrix)}
        clipPath={clip}
        mask={mask}
        opacity={node.children.length > 0 ? pose.opacity : undefined}
      >
        {content}
        {node.children.length > 0
          ? node.children.map((child) => (
              <NodeGroup key={child.id} element={element} node={child} frame={playFrame} prefix={prefix} parentMatrix={IDENTITY} />
            ))
          : null}
      </g>,
    );
  }
  return <>{copies}</>;
}

function Defs({ element, frame, prefix }: { element: SvgElement; frame: number; prefix: string }) {
  return (
    <defs>
      {element.defs.gradients.map((gradient) => {
        const next = gradientAt(element, gradient, frame);
        const id = `${prefix}${gradient.id}`;
        if (next.type === "radial") {
          return (
            <radialGradient key={gradient.id} id={id} cx={next.cx} cy={next.cy} r={next.r}>
              {next.stops.map((stop, index) => (
                <stop key={index} offset={stop.offset} stopColor={stop.color} />
              ))}
            </radialGradient>
          );
        }
        return (
          <linearGradient key={gradient.id} id={id} x1={next.x1} y1={next.y1} x2={next.x2} y2={next.y2} gradientUnits="objectBoundingBox">
            {next.stops.map((stop, index) => (
              <stop key={index} offset={stop.offset} stopColor={stop.color} />
            ))}
          </linearGradient>
        );
      })}
      {element.defs.masks.map((mask) => {
        const next = maskAt(element, mask, frame);
        const id = `${prefix}${mask.id}`;
        const shape =
          next.shape === "circle" ? (
            <circle cx={next.cx} cy={next.cy} r={next.r} />
          ) : next.shape === "path" ? (
            <path d={next.d ?? ""} />
          ) : (
            <rect x={next.x} y={next.y} width={next.w} height={next.h} />
          );
        if (next.usage === "mask") {
          return (
            <mask key={mask.id} id={id}>
              <g opacity={next.opacity} fill="#fff" stroke="#fff">
                {shape}
              </g>
            </mask>
          );
        }
        return (
          <clipPath key={mask.id} id={id}>
            {shape}
          </clipPath>
        );
      })}
    </defs>
  );
}

export function SvgBlock({ element, ctx }: PrimitiveProps<SvgElement>) {
  const frame = ctx.localFrame;
  const prefix = `ts-${element.id}-`;
  return (
    <svg
      width="100%"
      height="100%"
      viewBox={`${element.viewBox.x} ${element.viewBox.y} ${element.viewBox.w} ${element.viewBox.h}`}
      preserveAspectRatio={element.preserveAspectRatio}
      style={{ position: "absolute", inset: 0, overflow: "visible", pointerEvents: "none" }}
      data-svg-element={element.id}
    >
      <Defs element={element} frame={frame} prefix={prefix} />
      {element.nodes.map((node) => (
        <NodeGroup key={node.id} element={element} node={node} frame={frame} prefix={prefix} parentMatrix={IDENTITY} />
      ))}
    </svg>
  );
}
