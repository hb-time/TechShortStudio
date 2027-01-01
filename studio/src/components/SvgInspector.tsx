import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CheckboxField, NumberField, SelectField, TextField } from "./fields";
import { useStudioSelector, useStudioStore } from "../useStudio";
import { pick } from "../i18n";
import type { SvgElement } from "../../../src/schema/elements";
import type { SvgProperty, SvgNode } from "../../../src/schema/svg";
import { SVG_PROPERTIES } from "../../../src/schema/svg";
import { basePose, trackValue } from "../../../src/svg/evaluate";
import { pathEndpoints, reversePathData } from "../../../src/svg/pathEdit";
import type { SceneSpec } from "../../../src/schema/scene";
import type { Action } from "../../../src/schema/actions";

function nodeById(nodes: SvgNode[], id: string | null): SvgNode | null {
  if (!id) return null;
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = nodeById(node.children, id);
    if (nested) return nested;
  }
  return null;
}


function collectNodeOptions(nodes: SvgNode[]): { id: string; type: string }[] {
  const out: { id: string; type: string }[] = [];
  const visit = (items: SvgNode[]) => {
    for (const node of items) {
      out.push({ id: node.id, type: node.type });
      if (node.children.length > 0) visit(node.children);
    }
  };
  visit(nodes);
  return out;
}

function pathNodeOptions(nodes: SvgNode[], selfId: string): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [{ value: "", label: "(none)" }];
  const visit = (items: SvgNode[]) => {
    for (const node of items) {
      if (node.type === "path" && node.id !== selfId) options.push({ value: node.id, label: node.id });
      if (node.children.length > 0) visit(node.children);
    }
  };
  visit(nodes);
  return options;
}

const NUMERIC = new Set<SvgProperty>([
  "x", "y", "scaleX", "scaleY", "rotation", "anchorX", "anchorY", "letterSpacing", "opacity", "strokeWidth",
  "trimStart", "trimEnd", "trimOffset", "pathProgress", "morphProgress", "dashOffset", "gradientAngle",
  "gradientStopOffset", "gradientMorphProgress", "maskX", "maskY", "maskScale", "maskOpacity",
]);

function basePropertyValue(element: SvgElement, node: SvgNode, property: SvgProperty): number | string {
  const pose = basePose(node);
  const p = property as string;
  if (p in pose) {
    const value = (pose as unknown as Record<string, unknown>)[p];
    if (typeof value === "number" || typeof value === "string") return value;
  }
  if (property === "letterSpacing") return node.geometry.letterSpacing ?? 0;
  return 0;
}

function propertyValue(element: SvgElement, node: SvgNode, property: SvgProperty, frame: number): number | string {
  const animated = trackValue(element, node.id, property, frame);
  return animated ?? basePropertyValue(element, node, property);
}

function parseValue(raw: string, numeric: boolean): number | string {
  if (!numeric) return raw;
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
}

export function SvgInspector({ element, scene }: { element: SvgElement; scene: SceneSpec }) {
  const store = useStudioStore();
  const s = useStudioSelector((state) => ({
    lang: state.lang,
    selection: state.selection,
    playhead: state.playhead,
    timeline: state.timeline,
    expandedSvgNodes: state.expandedSvgNodes,
    selectedSvgKeys: state.selectedSvgKeys,
    previewLabel: state.previewLabel,
  }));
  const lang = s.lang;
  const sceneRange = s.timeline?.scenes.find((item) => item.id === scene.id)?.range;
  const localFrame = Math.max(0, Math.min(scene.durationFrames - 1, s.playhead - (sceneRange?.start ?? 0)));
  const selectedNodeId = s.selection.svgNodeId ?? null;
  const selectedNode = useMemo(() => nodeById(element.nodes, selectedNodeId), [element.nodes, selectedNodeId]);
  const morphTargetOptions = useMemo(
    () => pathNodeOptions(element.nodes, selectedNodeId ?? ""),
    [element.nodes, selectedNodeId],
  );
  const selectedTrackId = s.selection.svgTrackId ?? null;
  const selectedTrack = element.tracks.find((track) => track.id === selectedTrackId) ?? null;
  const replaceRef = useRef<HTMLInputElement | null>(null);
  const [newProperty, setNewProperty] = useState<SvgProperty>("x");
  const [newValue, setNewValue] = useState("0");
  const [staggerProperty, setStaggerProperty] = useState<"opacity" | "x" | "y" | "scaleX" | "scaleY" | "rotation">("opacity");
  const [staggerOrder, setStaggerOrder] = useState<"forward" | "reverse" | "center" | "outside" | "custom">("forward");
  const [staggerDuration, setStaggerDuration] = useState(18);
  const [staggerGap, setStaggerGap] = useState(4);
  const [staggerEasing, setStaggerEasing] = useState<"glide" | "snap" | "press" | "linear">("glide");
  const [staggerStart, setStaggerStart] = useState<number | null>(null);
  const [staggerCustomOrder, setStaggerCustomOrder] = useState<string[]>([]);
  const [staggerDragId, setStaggerDragId] = useState<string | null>(null);
  const [retimeStart, setRetimeStart] = useState(283);
  const [retimeEnd, setRetimeEnd] = useState(401);
  const [retimeNewEnd, setRetimeNewEnd] = useState(381);
  const [retimeScope, setRetimeScope] = useState<"element" | "scene">("scene");
  const [retimeDurationMode, setRetimeDurationMode] = useState<"keep" | "sync" | "trim">("keep");
  const [retimeMusicPolicy, setRetimeMusicPolicy] = useState<"keep" | "follow" | "trim" | "fit">("keep");
  const followActions = scene.actions.filter((action): action is Extract<Action, { kind: "camera" }> => action.kind === "camera" && Boolean(action.payload.follow));
  const [rebakeActionId, setRebakeActionId] = useState("");
  const [rebakeSourceNodeId, setRebakeSourceNodeId] = useState("pen");
  const [rebakeOffsetX, setRebakeOffsetX] = useState(0);
  const [rebakeOffsetY, setRebakeOffsetY] = useState(0);
  useEffect(() => {
    if (followActions.length === 0) return;
    if (!followActions.some((action) => action.id === rebakeActionId)) setRebakeActionId(followActions[0]!.id);
  }, [followActions, rebakeActionId]);
  useEffect(() => {
    if (selectedNodeId) setRebakeSourceNodeId(selectedNodeId);
  }, [selectedNodeId]);

  const selectedNodeIds = useMemo(() => {
    const ids = s.selection.svgNodeIds ?? (selectedNodeId ? [selectedNodeId] : []);
    return ids.filter((id) => Boolean(nodeById(element.nodes, id)));
  }, [s.selection.svgNodeIds, selectedNodeId, element.nodes]);
  const legacyStaggerGroup = selectedNode && selectedNode.type === "g" && selectedNode.children.length > 0 && selectedNodeIds.length <= 1 ? selectedNode : null;
  const staggerTargets = useMemo(
    () => (legacyStaggerGroup ? legacyStaggerGroup.children.map((child) => child.id) : selectedNodeIds),
    [legacyStaggerGroup, selectedNodeIds],
  );
  useEffect(() => {
    setStaggerCustomOrder((previous) => {
      const kept = previous.filter((id) => staggerTargets.includes(id));
      const added = staggerTargets.filter((id) => !kept.includes(id));
      return [...kept, ...added];
    });
  }, [staggerTargets]);
  const staggerConflicts = staggerTargets.filter((id) =>
    element.tracks.some((track) => track.targetId === id && track.property === staggerProperty && track.stopIndex === undefined),
  );
  const staggerOptions = () => ({
    property: staggerProperty,
    order: staggerOrder,
    durationFrames: staggerDuration,
    staggerFrames: staggerGap,
    easing: staggerEasing,
    startFrame: staggerStart ?? localFrame,
  });
  const staggerOrderedTargets = () =>
    staggerOrder === "custom" && staggerCustomOrder.length > 0
      ? staggerCustomOrder.filter((id) => staggerTargets.includes(id))
      : staggerTargets;
  const moveCustomTarget = (id: string, direction: -1 | 1) => {
    setStaggerCustomOrder((previous) => {
      const list = [...previous];
      const index = list.indexOf(id);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= list.length) return list;
      const [item] = list.splice(index, 1);
      if (item) list.splice(nextIndex, 0, item);
      return list;
    });
  };
  const dropCustomTarget = (targetId: string) => {
    if (!staggerDragId || staggerDragId === targetId) return;
    setStaggerCustomOrder((previous) => {
      const list = previous.filter((id) => id !== staggerDragId);
      const at = list.indexOf(targetId);
      if (at < 0) return previous;
      list.splice(at, 0, staggerDragId);
      return list;
    });
    setStaggerDragId(null);
  };
  // While a stagger preview is active, parameter/order edits refresh it live.
  useEffect(() => {
    if (s.previewLabel !== "stagger:live" && s.previewLabel?.startsWith("stagger:") !== true) return;
    if (staggerTargets.length === 0 || staggerConflicts.length > 0) return;
    const ordered = staggerOrder === "custom" ? staggerOrderedTargets() : staggerTargets;
    store.previewStagger(ordered, {
      property: staggerProperty,
      order: staggerOrder,
      durationFrames: staggerDuration,
      staggerFrames: staggerGap,
      easing: staggerEasing,
      startFrame: staggerStart ?? localFrame,
      idPrefix: legacyStaggerGroup?.id ?? "selection",
    });
  }, [staggerProperty, staggerOrder, staggerDuration, staggerGap, staggerEasing, staggerStart, staggerCustomOrder, s.previewLabel]);

  useEffect(() => {
    if (!selectedNode) return;
    setNewValue(String(propertyValue(element, selectedNode, newProperty, localFrame)));
  }, [element, selectedNode, newProperty, localFrame]);

  const renderTree = (nodes: SvgNode[], depth = 0): ReactNode[] =>
    nodes.flatMap((node) => {
      const isExpanded = s.expandedSvgNodes[node.id] ?? depth < 1;
      const selected = s.selection.svgNodeIds?.includes(node.id) ?? node.id === selectedNodeId;
      const primary = node.id === selectedNodeId;
      return [
        <div
          key={`node-${node.id}`}
          className={`svg-node-row ${selected ? "is-selected" : ""} ${primary ? "is-primary" : ""}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          data-svg-node-id={node.id}
          onClick={(e) => store.selectSvgNode(node.id, e.shiftKey)}
          title={`${node.id} · ${node.type}${node.name ? ` · ${node.name}` : ""}`}
        >
          {node.children.length > 0 ? (
            <button
              type="button"
              className="svg-node-toggle"
              onClick={(e) => {
                e.stopPropagation();
                store.toggleSvgNodeExpanded(node.id);
              }}
            >
              {isExpanded ? "▾" : "▸"}
            </button>
          ) : (
            <span className="svg-node-toggle muted">·</span>
          )}
          <span className={`svg-node-chip svg-node-${node.type}`}>{node.type}</span>
          <span className="svg-node-name mono">{node.id}</span>
          {node.hidden ? <span className="bad-chip compact">{pick(lang, "隐藏", "hidden")}</span> : null}
        </div>,
        ...(isExpanded ? renderTree(node.children, depth + 1) : []),
      ];
    });

  const numeric = selectedNode ? NUMERIC.has(newProperty) : true;
  const activeTracks = element.tracks;
  const nodePropertyOptions = SVG_PROPERTIES.filter((property) => !property.startsWith("gradient") && !property.startsWith("mask"));

  return (
    <div className="svg-inspector">
      <div className="row gap wrap">
        <strong>{pick(lang, "SVG 节点树", "SVG node tree")}</strong>
        <span className="muted">{element.nodes.length} top · {element.tracks.length} tracks</span>
        <button type="button" className="btn btn-tiny" onClick={() => store.groupSelectedSvgNodes()} data-testid="svg-group">
          {pick(lang, "编组选中", "Group selected")}
        </button>
        <button
          type="button"
          className="btn btn-tiny"
          disabled={!selectedNode || selectedNode.type !== "g"}
          onClick={() => selectedNode && store.ungroupSvgNode(selectedNode.id)}
          data-testid="svg-ungroup"
        >
          {pick(lang, "解组", "Ungroup")}
        </button>
        <button type="button" className="btn btn-tiny" data-testid="svg-replace" onClick={() => replaceRef.current?.click()}>
          {pick(lang, "替换素材", "Replace asset")}
        </button>
        <input
          ref={replaceRef}
          type="file"
          hidden
          accept=".svg,image/svg+xml"
          data-testid="svg-replace-input"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) await store.replaceSvgAsset(element.id, file);
          }}
        />
      </div>
      <div className="svg-tree" data-testid="svg-tree">{renderTree(element.nodes)}</div>

      {selectedNode ? (
        <>
          <div className="row gap wrap">
            <span className="type-chip">node {selectedNode.type}</span>
            <strong className="mono">{selectedNode.id}</strong>
            <span className="muted">f{localFrame}</span>
          </div>
          <TextField label={pick(lang, "名称", "Name")} value={selectedNode.name ?? ""} onCommit={(value) => store.updateSvgNode(selectedNode.id, { name: value || undefined })} />
          <CheckboxField label={pick(lang, "隐藏节点", "Node hidden")} checked={selectedNode.hidden} onCommit={(value) => store.updateSvgNode(selectedNode.id, { hidden: value })} />
          <div className="field-grid">
            <NumberField label="x" value={selectedNode.transform.x} onCommit={(v) => store.updateSvgNode(selectedNode.id, { transform: { x: v } })} />
            <NumberField label="y" value={selectedNode.transform.y} onCommit={(v) => store.updateSvgNode(selectedNode.id, { transform: { y: v } })} />
            <NumberField label="scaleX" value={selectedNode.transform.scaleX} min={0.001} step={0.01} onCommit={(v) => store.updateSvgNode(selectedNode.id, { transform: { scaleX: v } })} />
            <NumberField label="scaleY" value={selectedNode.transform.scaleY} min={0.001} step={0.01} onCommit={(v) => store.updateSvgNode(selectedNode.id, { transform: { scaleY: v } })} />
            <NumberField label="rotation" value={selectedNode.transform.rotation} step={1} suffix="°" onCommit={(v) => store.updateSvgNode(selectedNode.id, { transform: { rotation: v } })} />
            <NumberField label="anchorX" value={selectedNode.transform.anchorX} onCommit={(v) => store.updateSvgNode(selectedNode.id, { transform: { anchorX: v } })} />
            <NumberField label="anchorY" value={selectedNode.transform.anchorY} onCommit={(v) => store.updateSvgNode(selectedNode.id, { transform: { anchorY: v } })} />
          </div>
          <div className="field-grid">
            <NumberField label="opacity" value={selectedNode.style.opacity} min={0} max={1} step={0.01} onCommit={(v) => store.updateSvgNode(selectedNode.id, { style: { opacity: v } })} />
            <NumberField label="strokeWidth" value={selectedNode.style.strokeWidth} min={0} step={0.5} onCommit={(v) => store.updateSvgNode(selectedNode.id, { style: { strokeWidth: v } })} />
          </div>
          <div className="field-grid">
            <TextField label="fill" value={selectedNode.style.fill} onCommit={(v) => store.updateSvgNode(selectedNode.id, { style: { fill: v || "none" } })} />
            <TextField label="stroke" value={selectedNode.style.stroke} onCommit={(v) => store.updateSvgNode(selectedNode.id, { style: { stroke: v || "none" } })} />
          </div>
          {selectedNode.type === "path" ? (
            <>
              <TextField label="path d" value={selectedNode.geometry.d ?? ""} multiline onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { d: v } })} />
              {(() => {
                if (!selectedNode.geometry.d) return null;
                try {
                  const endpoint = pathEndpoints(selectedNode.geometry.d);
                  return (
                    <div className="row gap wrap svg-path-meta">
                      <span className="muted">start ({endpoint.start.x.toFixed(1)}, {endpoint.start.y.toFixed(1)})</span>
                      <span className="muted">→ end ({endpoint.end.x.toFixed(1)}, {endpoint.end.y.toFixed(1)})</span>
                      <span className="muted">{endpoint.segments} seg · {endpoint.closed ? "closed" : "open"}</span>
                      <button
                        type="button"
                        className="btn btn-tiny"
                        data-testid="svg-reverse-path"
                        onClick={() => store.updateSvgNode(selectedNode.id, { geometry: { d: reversePathData(selectedNode.geometry.d as string) } })}
                      >
                        {pick(lang, "反向绘制方向", "Reverse direction")}
                      </button>
                    </div>
                  );
                } catch {
                  return null;
                }
              })()}
              <div className="stack svg-morph-target">
                <div className="field-grid">
                  <SelectField
                    label={pick(lang, "Morph 目标节点", "Morph target node")}
                    value={selectedNode.morph?.nodeId ?? ""}
                    options={morphTargetOptions}
                    testId="svg-morph-target-node"
                    onCommit={(value) => {
                      if (value) store.updateSvgNode(selectedNode.id, { morph: { nodeId: value, mode: selectedNode.morph?.mode ?? "resample" } });
                      else if (selectedNode.morph?.d) store.updateSvgNode(selectedNode.id, { morph: { d: selectedNode.morph.d, mode: selectedNode.morph.mode } });
                      else store.updateSvgNode(selectedNode.id, { morph: null });
                    }}
                  />
                  <SelectField
                    label="morph mode"
                    value={selectedNode.morph?.mode ?? "resample"}
                    options={[
                      { value: "resample", label: "resample" },
                      { value: "reject", label: "reject" },
                    ]}
                    onCommit={(value) => {
                      if (!selectedNode.morph) return;
                      store.updateSvgNode(selectedNode.id, {
                        morph: {
                          ...(selectedNode.morph.nodeId ? { nodeId: selectedNode.morph.nodeId } : {}),
                          ...(selectedNode.morph.d ? { d: selectedNode.morph.d } : {}),
                          mode: value as "resample" | "reject",
                        },
                      });
                    }}
                  />
                </div>
                <TextField
                  label={pick(lang, "Morph 目标 d（内联路径）", "Morph target d (inline)")}
                  value={selectedNode.morph?.d ?? ""}
                  multiline
                  testId="svg-morph-target-d"
                  onCommit={(value) => {
                    if (value.trim()) store.updateSvgNode(selectedNode.id, { morph: { d: value, mode: selectedNode.morph?.mode ?? "resample" } });
                    else if (selectedNode.morph?.nodeId) store.updateSvgNode(selectedNode.id, { morph: { nodeId: selectedNode.morph.nodeId, mode: selectedNode.morph.mode } });
                    else store.updateSvgNode(selectedNode.id, { morph: null });
                  }}
                />
                <div className="row gap wrap">
                  <button type="button" className="btn btn-tiny" data-testid="svg-morph-zero" onClick={() => store.setSvgNodeKeyframe(selectedNode.id, "morphProgress", 0)}>◆ morph 0</button>
                  <button type="button" className="btn btn-tiny" data-testid="svg-morph-one" onClick={() => store.setSvgNodeKeyframe(selectedNode.id, "morphProgress", 1)}>◆ morph 1</button>
                  {selectedNode.morph ? (
                    <button type="button" className="btn btn-tiny" data-testid="svg-morph-clear" onClick={() => store.updateSvgNode(selectedNode.id, { morph: null })}>
                      {pick(lang, "清除 morph", "Clear morph")}
                    </button>
                  ) : null}
                </div>
              </div>
            </>
          ) : null}
          {selectedNode.pathMotion ? (
            <div className="field-grid">
              <CheckboxField
                label={pick(lang, "路径切线朝向", "Orient to path tangent")}
                checked={selectedNode.pathMotion.orient}
                onCommit={(value) => store.updateSvgNode(selectedNode.id, { pathMotion: { ...selectedNode.pathMotion!, orient: value } })}
              />
              <NumberField label="path offset" value={selectedNode.pathMotion.offset} min={0} max={1} step={0.01} onCommit={(value) => store.updateSvgNode(selectedNode.id, { pathMotion: { ...selectedNode.pathMotion!, offset: value } })} />
            </div>
          ) : null}
          {selectedNode.type === "rect" ? (
            <div className="field-grid">
              <NumberField label="rect x" value={selectedNode.geometry.x ?? 0} onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { x: v } })} />
              <NumberField label="rect y" value={selectedNode.geometry.y ?? 0} onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { y: v } })} />
              <NumberField label="width" value={selectedNode.geometry.width ?? 0} onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { width: v } })} />
              <NumberField label="height" value={selectedNode.geometry.height ?? 0} onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { height: v } })} />
            </div>
          ) : null}
          {selectedNode.type === "circle" || selectedNode.type === "ellipse" ? (
            <div className="field-grid">
              <NumberField label="cx" value={selectedNode.geometry.cx ?? 0} onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { cx: v } })} />
              <NumberField label="cy" value={selectedNode.geometry.cy ?? 0} onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { cy: v } })} />
              <NumberField label="r" value={selectedNode.geometry.r ?? 0} onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { r: v } })} />
              <NumberField label="rx" value={selectedNode.geometry.rx ?? 0} onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { rx: v } })} />
              <NumberField label="ry" value={selectedNode.geometry.ry ?? 0} onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { ry: v } })} />
            </div>
          ) : null}
          {selectedNode.type === "text" ? (
            <>
              <TextField label={pick(lang, "SVG 文本", "SVG text")} value={selectedNode.geometry.text ?? ""} multiline onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { text: v } })} />
              <div className="field-grid">
                <NumberField label="fontSize" value={selectedNode.geometry.fontSize ?? 32} onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { fontSize: v } })} />
                <NumberField label="letterSpacing" value={selectedNode.geometry.letterSpacing ?? 0} onCommit={(v) => store.updateSvgNode(selectedNode.id, { geometry: { letterSpacing: v } })} />
              </div>
            </>
          ) : null}
          <div className="field-grid">
            <NumberField label="repeat count" value={selectedNode.repeat.count} min={1} max={32} onCommit={(v) => store.updateSvgNode(selectedNode.id, { repeat: { count: Math.round(v) } })} />
            <NumberField label="stagger delay" value={selectedNode.repeat.delayFrames} min={0} max={600} onCommit={(v) => store.updateSvgNode(selectedNode.id, { repeat: { delayFrames: Math.round(v) } })} />
            <NumberField label="repeat dx" value={selectedNode.repeat.offsetX} step={1} onCommit={(v) => store.updateSvgNode(selectedNode.id, { repeat: { offsetX: v } })} />
            <NumberField label="repeat dy" value={selectedNode.repeat.offsetY} step={1} onCommit={(v) => store.updateSvgNode(selectedNode.id, { repeat: { offsetY: v } })} />
          </div>
        </>
      ) : (
        <p className="muted">{pick(lang, "在节点树中点选一个 SVG 节点。", "Select an SVG node in the tree.")}</p>
      )}

      {element.defs.gradients.length > 0 || element.defs.masks.length > 0 ? (
        <div className="svg-defs" data-testid="svg-defs">
          <strong>{pick(lang, "渐变 / 遮罩参数", "Gradient / mask parameters")}</strong>
          {element.defs.gradients.map((gradient) => (
            <div key={gradient.id} className="svg-def-row" data-svg-gradient={gradient.id}>
              <span className="mono">{gradient.id}</span>
              {gradient.stops.map((stop, index) => (
                <div key={`${gradient.id}-${index}`} className="svg-stop-row">
                  <NumberField
                    label={`stop ${index}`}
                    value={stop.offset}
                    min={0}
                    max={1}
                    step={0.01}
                    onCommit={(value) => {
                      const gradients = element.defs.gradients.map((item) => item.id === gradient.id
                        ? { ...item, stops: item.stops.map((entry, stopIndex) => (stopIndex === index ? { ...entry, offset: value } : entry)) }
                        : item);
                      store.updateSvgDefs({ ...element.defs, gradients });
                    }}
                  />
                  <TextField
                    label="color"
                    value={stop.color}
                    onCommit={(value) => {
                      const gradients = element.defs.gradients.map((item) => item.id === gradient.id
                        ? { ...item, stops: item.stops.map((entry, stopIndex) => (stopIndex === index ? { ...entry, color: value } : entry)) }
                        : item);
                      store.updateSvgDefs({ ...element.defs, gradients });
                    }}
                  />
                  <button type="button" className="btn btn-tiny" onClick={() => store.setSvgNodeKeyframe(gradient.id, "gradientStopOffset", stop.offset, index)}>
                    ◆ offset
                  </button>
                  <button type="button" className="btn btn-tiny" onClick={() => store.setSvgNodeKeyframe(gradient.id, "gradientStopColor", stop.color, index)}>
                    ◆ color
                  </button>
                </div>
              ))}
              <button type="button" className="btn btn-tiny" onClick={() => store.setSvgNodeKeyframe(gradient.id, "gradientAngle", 0)}>
                ◆ angle
              </button>
              {gradient.morphStops ? (
                <>
                  <span className="muted">
                    morph {gradient.stops.length} → {gradient.morphStops.length} ({gradient.morphMode})
                  </span>
                  {gradient.morphStops.map((stop, index) => (
                    <div key={`morph-${gradient.id}-${index}`} className="svg-stop-row">
                      <NumberField
                        label={`target ${index}`}
                        value={stop.offset}
                        min={0}
                        max={1}
                        step={0.01}
                        onCommit={(value) => {
                          const gradients = element.defs.gradients.map((item) => item.id === gradient.id
                            ? { ...item, morphStops: item.morphStops?.map((entry, stopIndex) => (stopIndex === index ? { ...entry, offset: value } : entry)) }
                            : item);
                          store.updateSvgDefs({ ...element.defs, gradients });
                        }}
                      />
                      <TextField
                        label="target color"
                        value={stop.color}
                        onCommit={(value) => {
                          const gradients = element.defs.gradients.map((item) => item.id === gradient.id
                            ? { ...item, morphStops: item.morphStops?.map((entry, stopIndex) => (stopIndex === index ? { ...entry, color: value } : entry)) }
                            : item);
                          store.updateSvgDefs({ ...element.defs, gradients });
                        }}
                      />
                    </div>
                  ))}
                  <button
                    type="button"
                    className="btn btn-tiny"
                    data-testid={`svg-gradient-add-morph-${gradient.id}`}
                    onClick={() => {
                      const last = gradient.morphStops?.[gradient.morphStops.length - 1] ?? gradient.stops[gradient.stops.length - 1]!;
                      const previous = gradient.morphStops?.[gradient.morphStops.length - 2] ?? gradient.stops[gradient.stops.length - 2] ?? last;
                      const gradients = element.defs.gradients.map((item) => item.id === gradient.id
                        ? { ...item, morphStops: [...(item.morphStops ?? item.stops), { offset: Math.min(1, Math.max(0, (last.offset + previous.offset) / 2)), color: last.color }] }
                        : item);
                      store.updateSvgDefs({ ...element.defs, gradients });
                    }}
                  >
                    ＋ stop
                  </button>
                  <button type="button" className="btn btn-tiny" data-svg-gradient-morph={gradient.id} onClick={() => store.setSvgNodeKeyframe(gradient.id, "gradientMorphProgress", 0)}>
                    ◆ morph
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-tiny"
                  data-testid={`svg-gradient-init-morph-${gradient.id}`}
                  onClick={() => {
                    const gradients = element.defs.gradients.map((item) => item.id === gradient.id
                      ? { ...item, morphStops: item.stops.map((stop) => ({ ...stop })) }
                      : item);
                    store.updateSvgDefs({ ...element.defs, gradients });
                  }}
                >
                  morph stops
                </button>
              )}
            </div>
          ))}
          {element.defs.masks.map((mask) => (
            <div key={mask.id} className="svg-def-row" data-svg-mask={mask.id}>
              <span className="mono">{mask.id}</span>
              <span className="muted">{mask.usage} · {mask.shape}</span>
              <button type="button" className="btn btn-tiny" onClick={() => store.setSvgNodeKeyframe(mask.id, "maskX", mask.cx)}>◆ x</button>
              <button type="button" className="btn btn-tiny" onClick={() => store.setSvgNodeKeyframe(mask.id, "maskY", mask.cy)}>◆ y</button>
              <button type="button" className="btn btn-tiny" onClick={() => store.setSvgNodeKeyframe(mask.id, "maskOpacity", mask.opacity)}>◆ opacity</button>
              {mask.shape === "path" && mask.morph ? (
                <button type="button" className="btn btn-tiny" onClick={() => store.setSvgNodeKeyframe(mask.id, "maskMorphProgress", 0)}>◆ morph</button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="row gap wrap">
        <strong>{pick(lang, "属性关键帧", "Property keyframes")}</strong>
        <span className="muted">{activeTracks.length} tracks</span>
        <button type="button" className="btn btn-tiny" onClick={() => store.deleteSelectedSvgKeys()} disabled={s.selectedSvgKeys.length === 0}>
          {pick(lang, "删除选中关键帧", "Delete keys")}
        </button>
        <button type="button" className="btn btn-tiny" onClick={() => store.duplicateSelectedSvgKeys()} disabled={s.selectedSvgKeys.length === 0}>
          {pick(lang, "复制 +5f", "Duplicate +5f")}
        </button>
      </div>
      {selectedNode ? (
        <div className="field-grid svg-add-key">
          <SelectField
            label={pick(lang, "属性", "Property")}
            value={newProperty}
            options={nodePropertyOptions.map((property) => ({ value: property, label: property }))}
            onCommit={(value) => {
              setNewProperty(value);
              setNewValue(String(propertyValue(element, selectedNode, value, localFrame)));
            }}
          />
          <TextField label={pick(lang, "值", "Value")} value={newValue} onCommit={(value) => setNewValue(value)} />
          <button
            type="button"
            className="btn btn-tiny btn-primary"
            data-testid="svg-add-keyframe"
            onClick={() => store.setSvgNodeKeyframe(selectedNode.id, newProperty, parseValue(newValue, numeric))}
          >
            ◆ {pick(lang, `在 f${localFrame} 添加关键帧`, `Add key at f${localFrame}`)}
          </button>
        </div>
      ) : null}
      {staggerTargets.length > 0 ? (
        <div className="field-grid svg-stagger" data-testid="svg-stagger">
          <strong style={{ gridColumn: "1 / -1" }}>
            {pick(lang, `Stagger（${staggerTargets.length} 个节点，支持跨组/多选）`, `Stagger (${staggerTargets.length} nodes, cross-group/multi-select)`)}
          </strong>
          <SelectField
            label={pick(lang, "Stagger 属性", "Stagger property")}
            value={staggerProperty}
            options={[
              { value: "opacity", label: "opacity" },
              { value: "x", label: "x (position)" },
              { value: "y", label: "y (position)" },
              { value: "scaleX", label: "scaleX" },
              { value: "scaleY", label: "scaleY" },
              { value: "rotation", label: "rotation" },
            ]}
            onCommit={(value) => setStaggerProperty(value as "opacity" | "x" | "y" | "scaleX" | "scaleY" | "rotation")}
          />
          <SelectField
            label={pick(lang, "顺序", "Order")}
            value={staggerOrder}
            testId="svg-stagger-order"
            options={[
              { value: "forward", label: pick(lang, "顺序", "forward") },
              { value: "reverse", label: pick(lang, "反向", "reverse") },
              { value: "center", label: pick(lang, "中心向外", "center out") },
              { value: "outside", label: pick(lang, "两端向内", "edges in") },
              { value: "custom", label: pick(lang, "自定义拖拽顺序", "custom drag order") },
            ]}
            onCommit={(value) => setStaggerOrder(value as "forward" | "reverse" | "center" | "outside" | "custom")}
          />
          <NumberField
            label={pick(lang, "时长", "Duration")}
            value={staggerDuration}
            min={1}
            max={180}
            onCommit={(value) => setStaggerDuration(Math.round(value))}
          />
          <NumberField
            label={pick(lang, "间隔", "Gap")}
            value={staggerGap}
            min={0}
            max={60}
            onCommit={(value) => setStaggerGap(Math.round(value))}
          />
          <SelectField
            label={pick(lang, "缓动", "Easing")}
            value={staggerEasing}
            options={[
              { value: "glide", label: "glide" },
              { value: "snap", label: "snap" },
              { value: "press", label: "press" },
              { value: "linear", label: "linear" },
            ]}
            onCommit={(value) => setStaggerEasing(value as "glide" | "snap" | "press" | "linear")}
          />
          <NumberField
            label={pick(lang, "起始帧", "Start frame")}
            value={staggerStart ?? localFrame}
            min={0}
            max={scene.durationFrames - 1}
            onCommit={(value) => setStaggerStart(Math.round(value))}
          />
          {staggerOrder === "custom" ? (
            <div style={{ gridColumn: "1 / -1" }} data-testid="svg-stagger-custom-order">
              <div className="muted">{pick(lang, "拖拽或上下移动节点，决定先后顺序：", "Drag or move nodes to set the custom order:")}</div>
              {staggerOrderedTargets().map((id, index) => (
                <div
                  key={id}
                  className="row gap"
                  draggable
                  data-testid={`stagger-order-item-${id}`}
                  onDragStart={() => setStaggerDragId(id)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => dropCustomTarget(id)}
                  style={{ padding: "2px 0", cursor: "grab" }}
                >
                  <span className="mono">{index + 1}. {id}</span>
                  <button type="button" className="btn btn-tiny" onClick={() => moveCustomTarget(id, -1)} title={pick(lang, "上移", "Move up")}>↑</button>
                  <button type="button" className="btn btn-tiny" onClick={() => moveCustomTarget(id, 1)} title={pick(lang, "下移", "Move down")}>↓</button>
                </div>
              ))}
            </div>
          ) : null}
          {staggerConflicts.length > 0 ? (
            <span className="hint-text" style={{ gridColumn: "1 / -1" }} data-testid="svg-stagger-conflict">
              {pick(lang, `冲突：${staggerConflicts.join(", ")} 已有 ${staggerProperty} 轨道，需先移除或换属性。`, `Conflict: ${staggerConflicts.join(", ")} already animate ${staggerProperty}.`)}
            </span>
          ) : null}
          <button
            type="button"
            className="btn btn-tiny"
            data-testid="svg-preview-stagger"
            disabled={staggerConflicts.length > 0}
            onClick={() => {
              const ordered = staggerOrder === "custom" ? staggerOrderedTargets() : staggerTargets;
              store.previewStagger(ordered, {
                property: staggerProperty,
                order: staggerOrder,
                durationFrames: staggerDuration,
                staggerFrames: staggerGap,
                easing: staggerEasing,
                startFrame: staggerStart ?? localFrame,
                idPrefix: legacyStaggerGroup?.id ?? "selection",
              });
            }}
          >
            👁 {pick(lang, "实时预览", "Live preview")}
          </button>
          <button
            type="button"
            className="btn btn-tiny btn-primary"
            data-testid="svg-apply-stagger"
            disabled={staggerConflicts.length > 0}
            onClick={() => {
              if (legacyStaggerGroup && staggerOrder !== "custom") {
                store.applyStagger(legacyStaggerGroup.id, staggerOptions());
              } else {
                const ordered = staggerOrder === "custom" ? staggerOrderedTargets() : staggerTargets;
                store.applyStagger(ordered, staggerOptions());
              }
            }}
          >
            ✦ {pick(lang, `应用 stagger（${staggerTargets.length} 节点）`, `Apply stagger (${staggerTargets.length} nodes)`)}
          </button>
          <span className="hint-text" style={{ gridColumn: "1 / -1" }}>
            {pick(lang, "生成可编辑关键帧，一次撤销整组回退；预览可随时取消，不污染工程。", "Emits editable keys; one undo reverts the whole group. Preview is non-destructive and cancellable.")}
          </span>
        </div>
      ) : null}
      <div className="svg-track-list">
        {activeTracks.map((track) => (
          <button
            key={track.id}
            type="button"
            className={`svg-track-row ${track.id === selectedTrackId ? "is-selected" : ""}`}
            data-svg-track-id={track.id}
            onClick={() => store.selectSvgTrack(track.id)}
          >
            <span className="mono">{track.targetId}</span>
            <span>{track.property}{track.stopIndex === undefined ? "" : `[stop ${track.stopIndex}]`}</span>
            <span className="muted">{track.keyframes.length} keys</span>
            <span className="mono muted">
              {track.keyframes.map((keyframe) => `f${keyframe.frame}`).join(" ")}
            </span>
          </button>
        ))}
      </div>

      {element.links?.length ? (
        <div className="svg-link-box">
          {element.links.map((link) => (
            <label key={link.id} className="svg-link-row" style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0" }}>
              <input
                type="checkbox"
                data-testid={`svg-link-${link.id}`}
                checked={link.enabled}
                onChange={(event) => store.setSvgLinkEnabled(link.id, event.target.checked)}
              />
              <span>{pick(lang, "联动：线端 ↔ 笔尖", "Link: path end ↔ pen")}</span>
              <span className="muted mono">{link.events.length} keys</span>
            </label>
          ))}
        </div>
      ) : null}

      <div className="svg-link-box">
        <strong>{pick(lang, "段落重定时", "Retime a motion segment")}</strong>
        <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", padding: "6px 0" }}>
          <NumberField label={pick(lang, "段起点", "Start")} value={retimeStart} min={0} max={scene.durationFrames - 1} testId="svg-retime-start" onCommit={setRetimeStart} />
          <NumberField label={pick(lang, "完成帧", "End")} value={retimeEnd} min={0} max={scene.durationFrames - 1} testId="svg-retime-end" onCommit={setRetimeEnd} />
          <NumberField label={pick(lang, "新完成帧", "New end")} value={retimeNewEnd} min={0} max={scene.durationFrames - 1} testId="svg-retime-new-end" onCommit={setRetimeNewEnd} />
          <label className="field-label" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {pick(lang, "范围", "Scope")}
            <select
              className="input"
              data-testid="svg-retime-scope"
              value={retimeScope}
              onChange={(event) => setRetimeScope(event.target.value === "element" ? "element" : "scene")}
            >
              <option value="scene">{pick(lang, "整场景（所有 SVG / 相机 / 音频 / 字幕）", "Scene (all SVG, camera, audio, captions)")}</option>
              <option value="element">{pick(lang, "仅此 SVG 元素（其它轨道不动）", "This SVG element only (other tracks untouched)")}</option>
            </select>
          </label>
          <label className="field-label" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {pick(lang, "场景时长策略", "Duration mode")}
            <select
              className="input"
              data-testid="svg-retime-duration-mode"
              value={retimeDurationMode}
              onChange={(event) => setRetimeDurationMode(event.target.value as "keep" | "sync" | "trim")}
            >
              <option value="keep">{pick(lang, "保持原时长（内容超出时增长）", "Keep original duration (grow if needed)")}</option>
              <option value="sync">{pick(lang, "同步调整场景时长（±delta）", "Sync scene duration (±delta)")}</option>
              <option value="trim">{pick(lang, "裁剪至最后有效动作", "Trim to last effective frame")}</option>
            </select>
          </label>
          <label className="field-label" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {pick(lang, "音乐床策略", "Music bed policy")}
            <select
              className="input"
              data-testid="svg-retime-music-policy"
              value={retimeMusicPolicy}
              onChange={(event) => setRetimeMusicPolicy(event.target.value as "keep" | "follow" | "trim" | "fit")}
            >
              <option value="keep">{pick(lang, "保持原位", "Keep in place")}</option>
              <option value="follow">{pick(lang, "随场景移动", "Follow scene")}</option>
              <option value="trim">{pick(lang, "裁剪到片尾", "Trim to end")}</option>
              <option value="fit">{pick(lang, "适配新时长", "Fit duration")}</option>
            </select>
          </label>
          <button
            type="button"
            className="btn btn-tiny btn-primary"
            data-testid="svg-retime-apply"
            onClick={() =>
              store.executeCommand({
                type: "retimeSegment",
                sceneId: scene.id,
                elementId: element.id,
                startFrame: retimeStart,
                endFrame: retimeEnd,
                newEndFrame: retimeNewEnd,
                scope: retimeScope,
                durationMode: retimeDurationMode,
                musicPolicy: retimeMusicPolicy,
              })
            }
          >
            {pick(lang, "重定时该段", "Retime segment")}
          </button>
        </div>
        <span className="hint-text">
          {pick(lang, "整场景：段内关键帧压缩，段后所有 SVG 元素的关键帧、联动事件、相机变焦点、音频与字幕一起平移；仅此元素：只动这个 SVG，其它轨道原样保留。一次撤销整组回退。", "Scene: warps the segment and shifts every SVG element, linked event, camera zoom point, audio and caption action. Element: only this SVG moves; other tracks are left untouched. One undo reverts the whole edit.")}
        </span>
      </div>

      {followActions.length > 0 ? (
        <div className="svg-link-box" data-testid="svg-rebake-guide">
          <strong>{pick(lang, "相机跟随引导关键帧重生成", "Rebake follow-camera guide keyframes")}</strong>
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", padding: "6px 0" }}>
            <label className="field-label" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {pick(lang, "跟随相机动作", "Follow camera action")}
              <select className="input" data-testid="svg-rebake-action" value={rebakeActionId} onChange={(event) => setRebakeActionId(event.target.value)}>
                {followActions.map((action) => (
                  <option key={action.id} value={action.id}>{action.id} → {action.payload.follow?.nodeId}</option>
                ))}
              </select>
            </label>
            <label className="field-label" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {pick(lang, "采样源节点", "Source node")}
              <select className="input" data-testid="svg-rebake-source" value={rebakeSourceNodeId} onChange={(event) => setRebakeSourceNodeId(event.target.value)}>
                {collectNodeOptions(element.nodes).map((node) => (
                  <option key={node.id} value={node.id}>{node.id} ({node.type})</option>
                ))}
              </select>
            </label>
            <NumberField label="offsetX" value={rebakeOffsetX} step={1} onCommit={setRebakeOffsetX} />
            <NumberField label="offsetY" value={rebakeOffsetY} step={1} onCommit={setRebakeOffsetY} />
            <button
              type="button"
              className="btn btn-tiny btn-primary"
              data-testid="svg-rebake-apply"
              disabled={!rebakeActionId || !rebakeSourceNodeId}
              onClick={() =>
                store.executeCommand({
                  type: "rebakeFollowGuide",
                  sceneId: scene.id,
                  elementId: element.id,
                  actionId: rebakeActionId,
                  sourceNodeId: rebakeSourceNodeId,
                  offsetX: rebakeOffsetX,
                  offsetY: rebakeOffsetY,
                })
              }
            >
              {pick(lang, "重生成引导关键帧", "Rebake guide keys")}
            </button>
          </div>
          <span className="hint-text">
            {pick(lang, "按源节点当前求值位置逐帧重算引导节点 x/y 轨道（受缩放视口钳制），一次撤销可回退；用于修改笔尖/参数后重新跟随。", "Re-samples the source node's evaluated position per frame into the guide node x/y tracks (clamped by zoom), one undo reverts.")}
          </span>
        </div>
      ) : null}

      {selectedTrack ? (
        <div className="svg-keyframe-editor">
          <strong className="mono">{selectedTrack.id}</strong>
          {selectedTrack.keyframes.map((keyframe) => {
            const numericKey = NUMERIC.has(selectedTrack.property);
            return (
              <div key={keyframe.frame} className="svg-keyframe-row" data-svg-keyframe={keyframe.frame}>
                <NumberField label="f" value={keyframe.frame} min={0} max={scene.durationFrames - 1} testId={`svg-key-frame-${keyframe.frame}`} onCommit={(v) => store.updateSvgKeyframe(selectedTrack.id, keyframe.frame, { frame: v })} />
                <TextField label="value" value={String(keyframe.value)} testId={`svg-key-value-${keyframe.frame}`} onCommit={(v) => store.updateSvgKeyframe(selectedTrack.id, keyframe.frame, { value: parseValue(v, numericKey) })} />
                <SelectField
                  label="easing"
                  value={keyframe.easing}
                  options={[
                    { value: "linear", label: "linear" },
                    { value: "easeInOut", label: "easeInOut" },
                    { value: "easeOut", label: "easeOut" },
                  ]}
                  onCommit={(v) => store.updateSvgKeyframe(selectedTrack.id, keyframe.frame, { easing: v })}
                />
                <TextField
                  label="bezier"
                  value={keyframe.easingBezier?.join(", ") ?? ""}
                  hint="x1, y1, x2, y2"
                  onCommit={(v) => {
                    const parts = v.split(",").map((part) => Number(part.trim()));
                    if (parts.length === 4 && parts.every((part) => Number.isFinite(part))) {
                      store.updateSvgKeyframe(selectedTrack.id, keyframe.frame, { easingBezier: parts as [number, number, number, number] });
                    } else if (!v.trim()) {
                      store.updateSvgKeyframe(selectedTrack.id, keyframe.frame, { easingBezier: undefined });
                    }
                  }}
                />
                <CheckboxField
                  label="spring"
                  checked={Boolean(keyframe.spring)}
                  onCommit={(checked) => store.updateSvgKeyframe(selectedTrack.id, keyframe.frame, { spring: checked ? { stiffness: 170, damping: 26, mass: 1 } : undefined })}
                />
                {keyframe.spring ? (
                  <div className="field-grid">
                    <NumberField label="stiffness" value={keyframe.spring.stiffness} min={1} testId={`svg-key-stiffness-${keyframe.frame}`} onCommit={(v) => store.updateSvgKeyframe(selectedTrack.id, keyframe.frame, { spring: { ...keyframe.spring!, stiffness: v } })} />
                    <NumberField label="damping" value={keyframe.spring.damping} min={1} testId={`svg-key-damping-${keyframe.frame}`} onCommit={(v) => store.updateSvgKeyframe(selectedTrack.id, keyframe.frame, { spring: { ...keyframe.spring!, damping: v } })} />
                    <NumberField label="mass" value={keyframe.spring.mass} min={0.1} step={0.1} testId={`svg-key-mass-${keyframe.frame}`} onCommit={(v) => store.updateSvgKeyframe(selectedTrack.id, keyframe.frame, { spring: { ...keyframe.spring!, mass: v } })} />
                  </div>
                ) : null}
                <button type="button" className="btn btn-tiny" onClick={() => store.selectSvgKeys([{ trackId: selectedTrack.id, frame: keyframe.frame }])}>
                  ◆
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
