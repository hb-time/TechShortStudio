import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { TechShortVideo } from "../../../src/engine/TechShortVideo";
import { elementMotion } from "../../../src/engine/actionMath";
import { focusStateAt } from "../../../src/compiler/focus";
import type { SceneElement } from "../../../src/schema/elements";
import type { SvgElement } from "../../../src/schema/elements";
import { svgNodeBoxes, evaluateSingleNode, viewBoxToRect, applyMatrix, gradientAt, maskAt, trackValue } from "../../../src/svg/evaluate";
import { cameraViewportAt } from "../../../src/compiler/cameraFollow";
import { ease } from "../../../src/engine/easing";
import { pointAtProgress, samplePathData } from "../../../src/svg/path";
import { movePathPoint, pathEditPoints, pathEndpoints, insertPathAnchor, deletePathAnchor, type PathPointRef } from "../../../src/svg/pathEdit";
import { parsePathData } from "../../../src/svg/path";
import type { Rect } from "../../../src/schema/common";
import { captionRect, coverSafeRect, safeAreaRect } from "../../../src/theme/layout";
import { getTheme } from "../../../src/theme/themes";
import { pick } from "../i18n";
import { formatFrameTime } from "../model";
import { shallowEqual, useStudioSelector, useStudioStore } from "../useStudio";
import type { DialogKind } from "./TopBar";

interface Guide {
  axis: "v" | "h";
  pos: number;
}

interface DragSession {
  ids: string[];
  mode: "move" | "resize";
  startX: number;
  startY: number;
  base: Rect;
  bases: Record<string, Rect>;
  scale: number;
}

interface CanvasMarquee {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  additive: boolean;
}

interface InlineEdit {
  elementId: string;
  value: string;
}

interface SvgNodeDrag {
  nodeId: string;
  mode: "move" | "scale" | "rotate" | "path" | "anchor";
  startX: number;
  startY: number;
  box: { x: number; y: number; w: number; h: number };
  base: { x: number; y: number; scaleX: number; scaleY: number; rotation: number };
  unit: number;
  centerClientX: number;
  centerClientY: number;
  startAngle: number;
  dx: number;
  dy: number;
  factor: number;
  angle: number;
  pathRef?: PathPointRef;
  pathBaseD?: string;
  pathPoint?: { x: number; y: number };
  pathInverse?: [number, number, number, number];
  previewD?: string;
  anchorPreview?: { x: number; y: number };
}

const SNAP_PX = 6;
const EMPTY_HIDDEN: string[] = [];

function findSvgNodeIn(nodes: SvgElement["nodes"], id: string): SvgElement["nodes"][number] | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findSvgNodeIn(node.children, id);
    if (nested) return nested;
  }
  return null;
}

export function CanvasArea({ onDialog }: { onDialog: (kind: DialogKind) => void }) {
  const store = useStudioStore();
  const playerRef = useRef<PlayerRef | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState({ w: 800, h: 600 });
  const [dragPreview, setDragPreview] = useState<{ ids: string[]; rects: Record<string, Rect>; guides: Guide[] } | null>(null);
  const [marquee, setMarquee] = useState<CanvasMarquee | null>(null);
  const [inlineEdit, setInlineEdit] = useState<InlineEdit | null>(null);
  const [inlineComposing, setInlineComposing] = useState(false);
  const [svgDrag, setSvgDrag] = useState<SvgNodeDrag | null>(null);
  const [activePathPoint, setActivePathPoint] = useState<PathPointRef | null>(null);
  const svgDragRef = useRef<SvgNodeDrag | null>(null);
  const inlineCommitRef = useRef(false);

  const s = useStudioSelector(
    (state) => ({
      lang: state.lang,
      spec: state.spec,
      previewSpec: state.previewSpec,
      previewTimeline: state.previewTimeline,
      previewLabel: state.previewLabel,
      timeline: state.timeline,
      selection: state.selection,
      playhead: state.playhead,
      playing: state.playing,
      rate: state.rate,
      muted: state.muted,
      compileDiagnostics: state.compileDiagnostics,
      snapEnabled: state.snapEnabled,
      showSafe: state.showSafe,
      showGrid: state.showGrid,
      showCover: state.showCover,
      showBoxes: state.showBoxes,
      inFrame: state.inFrame,
      outFrame: state.outFrame,
      loop: state.loop,
      canvasZoom: state.canvasZoom,
      editorHidden: state.editorHidden[state.selection.sceneId ?? ""] ?? EMPTY_HIDDEN,
      editorSolo: state.editorSolo[state.selection.sceneId ?? ""] ?? null,
      editorLocked: state.editorLocked,
      trackHidden: state.trackHidden,
      trackLocks: state.trackLocks,
      view: state.view,
    }),
    shallowEqual,
  );
  const lang = s.lang;
  const spec = s.spec;
  const timeline = s.timeline;
  const previewSpec = s.previewSpec;
  const activeTimeline = s.previewTimeline ?? timeline;
  const playerSpec = previewSpec ?? spec;

  // Measure the available stage area.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => setViewport({ w: el.clientWidth, h: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [spec !== null]);

  // Attach player events once a valid timeline exists.
  const hasTimeline = Boolean(timeline);
  const compileFailed = Boolean(spec) && (!timeline || s.compileDiagnostics.some((d) => d.severity === "error"));
  const renderable = hasTimeline && !compileFailed;
  useEffect(() => {
    if (!renderable) {
      store.attachPlayer(null);
      return;
    }
    const id = window.setTimeout(() => store.attachPlayer(playerRef.current), 0);
    return () => {
      window.clearTimeout(id);
      store.attachPlayer(null);
    };
  }, [store, renderable]);

  const inputProps = useMemo(
    () => ({
      spec: playerSpec,
      debug: false,
      useSubsetFont: false,
      editorHiddenIds: s.editorHidden,
      editorSoloId: s.editorSolo,
    }),
    [playerSpec, s.editorHidden, s.editorSolo],
  );

  const currentScene = useMemo(() => {
    if (!timeline) return null;
    const selected = timeline.scenes.find(
      (sc) => sc.id === s.selection.sceneId && s.playhead >= sc.range.start && s.playhead < sc.range.end,
    );
    return (
      selected ??
      timeline.scenes.find((sc) => s.playhead >= sc.range.start && s.playhead < sc.range.end) ??
      timeline.scenes[timeline.scenes.length - 1] ??
      null
    );
  }, [timeline, s.playhead, s.selection.sceneId]);

  const fit = timeline
    ? Math.min((viewport.w - 28) / timeline.width, (viewport.h - 28) / timeline.height)
    : 1;
  const displayScale = Math.max(0.05, fit) * s.canvasZoom;
  const displayW = timeline ? timeline.width * displayScale : 0;
  const cameraViewfinder = (() => {
    if (!timeline || !currentScene) return null;
    const viewportRect = cameraViewportAt(currentScene, s.playhead, timeline.width, timeline.height, ease);
    return {
      rect: viewportRect,
      zoom: timeline.width / Math.max(1, viewportRect.w),
    };
  })();

  useEffect(() => {
    setActivePathPoint(null);
  }, [s.selection.elementId, s.selection.svgNodeId]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = svgDragRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      let factor = drag.factor;
      let angle = drag.angle;
      let previewD = drag.previewD;
      let anchorPreview = drag.anchorPreview;
      if (drag.mode === "anchor" && drag.pathPoint && drag.pathInverse) {
        const vx = dx / drag.unit;
        const vy = dy / drag.unit;
        const [ia, ib, ic, id] = drag.pathInverse;
        anchorPreview = { x: drag.pathPoint.x + ia * vx + ic * vy, y: drag.pathPoint.y + ib * vx + id * vy };
      } else if (drag.mode === "path" && drag.pathRef && drag.pathBaseD && drag.pathPoint && drag.pathInverse) {
        const vx = dx / drag.unit;
        const vy = dy / drag.unit;
        const [ia, ib, ic, id] = drag.pathInverse;
        const point = {
          x: drag.pathPoint.x + ia * vx + ic * vy,
          y: drag.pathPoint.y + ib * vx + id * vy,
        };
        previewD = movePathPoint(drag.pathBaseD, drag.pathRef, point);
      } else if (drag.mode === "scale") {
        factor = Math.max(0.02, (drag.box.w + dx / displayScale) / Math.max(1, drag.box.w));
      } else if (drag.mode === "rotate") {
        const current = (Math.atan2(event.clientY - drag.centerClientY, event.clientX - drag.centerClientX) * 180) / Math.PI;
        angle = current - drag.startAngle;
      }
      const next = { ...drag, dx, dy, factor, angle, previewD, anchorPreview };
      svgDragRef.current = next;
      setSvgDrag(next);
    };
    const onUp = () => {
      const drag = svgDragRef.current;
      if (!drag) return;
      svgDragRef.current = null;
      setSvgDrag(null);
      if (drag.mode === "anchor") {
        if (drag.anchorPreview) store.updateSvgNode(drag.nodeId, { transform: { anchorX: drag.anchorPreview.x, anchorY: drag.anchorPreview.y } });
        return;
      }
      if (drag.mode === "path") {
        if (drag.previewD) store.updateSvgNode(drag.nodeId, { geometry: { d: drag.previewD } });
        return;
      }
      if (Math.abs(drag.dx) < 1 && Math.abs(drag.dy) < 1 && Math.abs(drag.angle) < 0.5 && drag.factor === 1) return;
      if (drag.mode === "move") {
        store.updateSvgNode(drag.nodeId, { transform: { x: drag.base.x + drag.dx / drag.unit, y: drag.base.y + drag.dy / drag.unit } });
      } else if (drag.mode === "scale") {
        store.updateSvgNode(drag.nodeId, { transform: { scaleX: Math.max(0.001, drag.base.scaleX * drag.factor), scaleY: Math.max(0.001, drag.base.scaleY * drag.factor) } });
      } else {
        store.updateSvgNode(drag.nodeId, { transform: { rotation: drag.base.rotation + drag.angle } });
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [store, displayScale]);
  const displayH = timeline ? timeline.height * displayScale : 0;
  const scaleRef = useRef(displayScale);
  scaleRef.current = displayScale;

  if (!spec) {
    return (
      <div className="canvas-area empty-canvas" ref={viewportRef}>
        <div className="empty-state">
          <h2>{pick(lang, "开始一个技术短视频项目", "Start a technical short video project")}</h2>
          <p className="muted">
            {pick(lang, "打开示例（如 REST API 讲解）或从模板新建。所有编辑都在本地完成，不需要登录。", "Open an example (e.g. REST API) or create one from a template. Everything runs locally, no login.")}
          </p>
          <div className="row gap center">
            <button type="button" className="btn btn-primary" onClick={() => onDialog("open")}>
              {pick(lang, "打开项目", "Open project")}
            </button>
            <button type="button" className="btn" onClick={() => onDialog("new")}>
              {pick(lang, "新建项目", "New project")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const theme = getTheme(timeline?.themeId ?? spec.themeId);
  const width = timeline?.width ?? spec.output.width;
  const height = timeline?.height ?? spec.output.height;
  const safeRect = safeAreaRect(theme, width, height);
  const coverRect = coverSafeRect(theme, width, height);
  const captionBox = captionRect(theme, width, height);
  const selectedElementId = s.selection.elementId;
  const selectedElementIds = s.selection.elementIds ?? (selectedElementId ? [selectedElementId] : []);
  const isElementSelected = (elementId: string) => selectedElementIds.includes(elementId);
  const lockedSet = new Set(s.editorLocked);
  const elementsOutputHidden = Boolean(currentScene?.hideElements);
  const objectsTrackHidden = Boolean(s.trackHidden.objects);
  const objectsTrackLocked = Boolean(s.trackLocks.objects);
  const selectedSvgElement =
    currentScene?.elements.find((element): element is SvgElement => element.id === selectedElementId && element.type === "svg") ?? null;
  const selectedSvgBoxes = selectedSvgElement
    ? svgNodeBoxes(selectedSvgElement, Math.max(0, s.playhead - currentScene!.range.start))
    : [];
  const selectedSvgNode = selectedSvgElement && s.selection.svgNodeId
    ? findSvgNodeIn(selectedSvgElement.nodes, s.selection.svgNodeId)
    : null;
  const selectedMotionD = selectedSvgNode?.pathMotion
    ? selectedSvgNode.pathMotion.path ?? (selectedSvgNode.pathMotion.nodeId ? findSvgNodeIn(selectedSvgElement!.nodes, selectedSvgNode.pathMotion.nodeId)?.geometry.d ?? null : null)
    : null;
  let motionStart: { x: number; y: number } | null = null;
  let motionEnd: { x: number; y: number } | null = null;
  if (selectedMotionD) {
    try {
      const sample = samplePathData(selectedMotionD);
      motionStart = pointAtProgress(sample, 0);
      motionEnd = pointAtProgress(sample, 1);
    } catch {
      motionStart = null;
      motionEnd = null;
    }
  }
  const selectedPathD = selectedSvgNode?.type === "path"
    ? (svgDrag?.mode === "path" && svgDrag.previewD ? svgDrag.previewD : selectedSvgNode.geometry.d ?? null)
    : null;
  const pathEditContext = (() => {
    if (!selectedSvgElement || !selectedSvgNode || !currentScene) return null;
    const evaluated = evaluateSingleNode(selectedSvgElement, selectedSvgNode.id, Math.max(0, s.playhead - currentScene.range.start));
    if (!evaluated) return null;
    return { matrix: evaluated.matrix, pose: evaluated.pose, node: selectedSvgNode, element: selectedSvgElement };
  })();
  const selectedSvgAnimatedTracks = selectedSvgElement && selectedSvgNode
    ? selectedSvgElement.tracks.filter((track) => track.targetId === selectedSvgNode.id)
    : [];
  const selectedSvgDefsView = (() => {
    if (!selectedSvgElement || !selectedSvgNode || !currentScene) return [];
    const frame = Math.max(0, s.playhead - currentScene.range.start);
    const refs = new Set<string>();
    const collectRefs = (node: SvgElement["nodes"][number]) => {
      for (const paint of [node.style.fill, node.style.stroke]) {
        const match = paint?.match(/url\(#([^)]+)\)/);
        if (match?.[1]) refs.add(match[1]);
      }
      if (node.style.clipPathId) refs.add(node.style.clipPathId);
      if (node.style.maskId) refs.add(node.style.maskId);
      for (const child of node.children) collectRefs(child);
    };
    collectRefs(selectedSvgNode);
    const selectedTrack = selectedSvgElement.tracks.find((track) => track.id === s.selection.svgTrackId);
    if (selectedTrack) refs.add(selectedTrack.targetId);
    const entries: { id: string; kind: "gradient" | "clip" | "mask"; rows: { key: string; label: string; value: string }[] }[] = [];
    for (const id of refs) {
      const tracks = selectedSvgElement.tracks.filter((track) => track.targetId === id);
      const gradient = selectedSvgElement.defs.gradients.find((item) => item.id === id);
      const mask = selectedSvgElement.defs.masks.find((item) => item.id === id);
      if (gradient && tracks.length > 0) {
        const evaluated = gradientAt(selectedSvgElement, gradient, frame);
        const rows = tracks.map((track) => {
          const raw = trackValue(selectedSvgElement, track.targetId, track.property, frame, track.stopIndex);
          const label = track.stopIndex === undefined ? track.property : `${track.property}[${track.stopIndex}]`;
          let value = raw === null ? "—" : typeof raw === "number" ? String(Number(raw.toFixed(2))) : String(raw);
          if (track.property === "gradientStopColor" && track.stopIndex !== undefined) {
            const stop = gradient.stops[track.stopIndex];
            value = `${value}${stop ? ` (base ${stop.color})` : ""}`;
          }
          return { key: `${track.id}`, label, value };
        });
        entries.push({
          id,
          kind: "gradient",
          rows: [...rows, { key: `${id}-final`, label: "final stops", value: evaluated.stops.map((stop) => `${Number(stop.offset.toFixed(2))}:${stop.color}`).join(" ") }],
        });
      }
      if (mask && tracks.length > 0) {
        const evaluatedMask = maskAt(selectedSvgElement, mask, frame);
        const rows: { key: string; label: string; value: string }[] = tracks.map((track) => {
          const raw = trackValue(selectedSvgElement, track.targetId, track.property, frame, track.stopIndex);
          return {
            key: `${track.id}`,
            label: track.property,
            value: raw === null ? "—" : typeof raw === "number" ? String(Number(raw.toFixed(2))) : String(raw),
          };
        });
        rows.push({
          key: `${id}-final`,
          label: "final",
          value: `opacity ${Number(evaluatedMask.opacity.toFixed(2))} · x ${Number(evaluatedMask.x.toFixed(2))} · y ${Number(evaluatedMask.y.toFixed(2))} · r ${Number(evaluatedMask.r.toFixed(2))}`,
        });
        entries.push({ id, kind: mask.usage === "clip" ? "clip" : "mask", rows });
      }
    }
    return entries;
  })();
  const pathHandlePoints = selectedPathD && pathEditContext
    ? (() => {
        // A closed subpath repeats its start as the final segment endpoint, so the
        // last "to" anchor overlaps the start anchor. Drop that duplicate so the
        // start anchor is the one a user grabs at the shared corner.
        const subpaths = parsePathData(selectedPathD);
        return pathEditPoints(selectedPathD)
          .filter((entry) => {
            if (entry.kind !== "anchor" || entry.ref.field !== "to") return true;
            const sub = subpaths[entry.ref.subpath];
            if (!sub?.closed) return true;
            return entry.ref.segment !== sub.segments.length - 1;
          })
          .map((entry) => {
            const mapped = applyMatrix(pathEditContext.matrix, entry.point);
            const canvas = viewBoxToRect(pathEditContext.element, { x: mapped.x, y: mapped.y, w: 0, h: 0 });
            return { ...entry, left: canvas.x, top: canvas.y };
          });
      })()
    : [];
  const pathTangentLinks = pathHandlePoints.length > 0
    ? pathHandlePoints.flatMap((entry) => {
        if (entry.kind !== "control") return [];
        const target = entry.ref.field === "c1"
          ? pathHandlePoints.find((point) => point.kind === "anchor" && point.ref.subpath === entry.ref.subpath &&
              ((entry.ref.segment === 0 && point.ref.field === "start") || (point.ref.field === "to" && point.ref.segment === entry.ref.segment - 1)))
          : pathHandlePoints.find((point) => point.kind === "anchor" && point.ref.subpath === entry.ref.subpath && point.ref.field === "to" && point.ref.segment === entry.ref.segment);
        if (!target) return [];
        return [{ key: `${entry.ref.subpath}-${entry.ref.segment}-${entry.ref.field}`, from: entry, to: target }];
      })
    : [];
  const pathEndpointMarkers = (() => {
    if (!selectedPathD || !pathEditContext) return null;
    const endpoint = pathEndpoints(selectedPathD);
    const start = applyMatrix(pathEditContext.matrix, endpoint.start);
    const end = applyMatrix(pathEditContext.matrix, endpoint.end);
    return {
      start: viewBoxToRect(pathEditContext.element, { x: start.x, y: start.y, w: 0, h: 0 }),
      end: viewBoxToRect(pathEditContext.element, { x: end.x, y: end.y, w: 0, h: 0 }),
      rawStart: endpoint.start,
      closed: endpoint.closed,
    };
  })();
  const selectedAnchorCanvas = (() => {
    if (!selectedSvgElement || !selectedSvgNode || !pathEditContext) return null;
    const anchor = svgDrag?.mode === "anchor" && svgDrag.anchorPreview ? svgDrag.anchorPreview : { x: selectedSvgNode.transform.anchorX, y: selectedSvgNode.transform.anchorY };
    const mapped = applyMatrix(pathEditContext.matrix, anchor);
    return { anchor, canvas: viewBoxToRect(selectedSvgElement, { x: mapped.x, y: mapped.y, w: 0, h: 0 }) };
  })();

  const visibleElements = currentScene
    ? currentScene.elements.filter((element) => {
        if (element.bleed || element.type === "flow") return false;
        return focusStateAt(currentScene.focusRanges, element.id, s.playhead) !== "hidden";
      })
    : [];

  const inFrame = s.loop && s.inFrame !== null ? Math.min(s.inFrame, s.outFrame ?? spec.scenes.length) : null;
  const outFrame = s.loop && s.outFrame !== null ? Math.max(s.outFrame, s.inFrame ?? 0) : null;

  const startDragWithPreviewFix = (event: React.PointerEvent, element: SceneElement, mode: "move" | "resize") => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    if (objectsTrackLocked) {
      store.toast("warn", pick(lang, "元素轨道已锁定", "Objects track is locked"));
      return;
    }
    if (event.shiftKey) store.selectElement(element.id, true);
    else if (!store.selectedElementIds().includes(element.id)) store.selectElement(element.id);
    if (store.state.editorLocked.includes(element.id)) return;
    const activeSpec = store.state.spec;
    const timeline0 = store.state.timeline;
    if (!activeSpec || !timeline0) return;
    store.pause();
    const sceneId = store.state.selection.sceneId;
    const specScene = activeSpec.scenes.find((sc) => sc.id === sceneId);
    const specEl = specScene?.elements.find((e) => e.id === element.id);
    if (!specScene || !specEl) return;
    const activeSceneId = specScene.id;
    const selected = store.selectedElementIds();
    if (!selected.includes(element.id) && !event.shiftKey) store.selectElement(element.id);
    const dragIds = mode === "resize" ? [element.id] : store.selectedElementIds().includes(element.id) ? store.selectedElementIds() : [element.id];
    const lockedSelected = dragIds.filter((id) => store.state.editorLocked.includes(id));
    if (lockedSelected.length > 0) {
      store.toast("warn", pick(lang, `选中项包含已锁定元素（${lockedSelected.join(", ")}），未移动。`, `Selection contains locked elements (${lockedSelected.join(", ")}); not moved.`));
      return;
    }
    const base: Rect = { ...specEl.rect };
    const bases: Record<string, Rect> = {};
    for (const id of dragIds) {
      const item = specScene.elements.find((elementItem) => elementItem.id === id);
      if (item) bases[id] = { ...item.rect };
    }
    const session: DragSession = { ids: dragIds, mode, startX: event.clientX, startY: event.clientY, base, bases, scale: scaleRef.current };
    const widthC = activeSpec.output.width;
    const heightC = activeSpec.output.height;
    const xs: number[] = [0, widthC / 2, widthC, safeRect.x, safeRect.x + safeRect.w, 132, widthC - 132];
    const ys: number[] = [0, heightC / 2, heightC, safeRect.y, safeRect.y + safeRect.h];
    const compiledScene = timeline0.scenes.find((sc) => sc.id === sceneId);
    for (const other of compiledScene?.elements ?? []) {
      if (dragIds.includes(other.id) || other.bleed) continue;
      xs.push(other.rect.x, other.rect.x + other.rect.w / 2, other.rect.x + other.rect.w);
      ys.push(other.rect.y, other.rect.y + other.rect.h / 2, other.rect.y + other.rect.h);
    }
    const threshold = SNAP_PX / Math.max(0.05, session.scale);
    const snapTo = (points: number[], targets: number[]): { delta: number; snapped: number | null } => {
      if (!store.state.snapEnabled) return { delta: 0, snapped: null };
      let best: { delta: number; snapped: number } | null = null;
      for (const point of points) {
        for (const target of targets) {
          const delta = target - point;
          if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) {
            best = { delta, snapped: target };
          }
        }
      }
      return best ? { delta: best.delta, snapped: best.snapped } : { delta: 0, snapped: null };
    };
    let latest: { rect: Rect; rects: Record<string, Rect>; guides: Guide[] } = { rect: base, rects: { ...bases }, guides: [] };
    const compute = (ev: PointerEvent): { rect: Rect; guides: Guide[] } => {
      const dx = (ev.clientX - session.startX) / session.scale;
      const dy = (ev.clientY - session.startY) / session.scale;
      const guides: Guide[] = [];
      if (session.mode === "move") {
        const sx = snapTo([base.x + dx, base.x + dx + base.w / 2, base.x + dx + base.w], xs);
        const sy = snapTo([base.y + dy, base.y + dy + base.h / 2, base.y + dy + base.h], ys);
        if (sx.snapped !== null) guides.push({ axis: "v", pos: sx.snapped });
        if (sy.snapped !== null) guides.push({ axis: "h", pos: sy.snapped });
        return {
          rect: {
            x: Math.round(Math.min(Math.max(base.x + dx + sx.delta, 0), widthC - base.w)),
            y: Math.round(Math.min(Math.max(base.y + dy + sy.delta, 0), heightC - base.h)),
            w: base.w,
            h: base.h,
          },
          guides,
        };
      }
      const minW = 32;
      const minH = 28;
      let w = Math.max(minW, Math.min(widthC - base.x, base.w + dx));
      let h = Math.max(minH, Math.min(heightC - base.y, base.h + dy));
      const ex = snapTo([base.x + w], xs);
      const ey = snapTo([base.y + h], ys);
      if (ex.snapped !== null) {
        w = Math.max(minW, Math.min(widthC - base.x, ex.snapped - base.x));
        guides.push({ axis: "v", pos: ex.snapped });
      }
      if (ey.snapped !== null) {
        h = Math.max(minH, Math.min(heightC - base.y, ey.snapped - base.y));
        guides.push({ axis: "h", pos: ey.snapped });
      }
      return { rect: { x: base.x, y: base.y, w: Math.round(w), h: Math.round(h) }, guides };
    };
    const onMove = (ev: PointerEvent) => {
      const next = compute(ev);
      const deltaX = next.rect.x - base.x;
      const deltaY = next.rect.y - base.y;
      const rects: Record<string, Rect> = { ...bases };
      if (session.mode === "move") {
        for (const id of session.ids) {
          const rect = bases[id];
          if (!rect) continue;
          rects[id] = {
            ...rect,
            x: Math.max(0, Math.min(widthC - rect.w, Math.round(rect.x + deltaX))),
            y: Math.max(0, Math.min(heightC - rect.h, Math.round(rect.y + deltaY))),
          };
        }
      } else {
        rects[session.ids[0] as string] = next.rect;
      }
      latest = { rect: next.rect, rects, guides: next.guides };
      setDragPreview({ ids: session.ids, rects, guides: next.guides });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDragPreview(null);
      const finalRect = latest.rect;
      if (finalRect.x === base.x && finalRect.y === base.y && finalRect.w === base.w && finalRect.h === base.h) return;
      if (session.mode === "move") {
        store.executeCommand({
          type: "moveElements",
          sceneId: activeSceneId,
          elementIds: session.ids,
          dx: finalRect.x - base.x,
          dy: finalRect.y - base.y,
        });
      } else {
        store.executeCommand({
          type: "updateElement",
          sceneId: activeSceneId,
          elementId: session.ids[0] as string,
          patch: { rect: { ...finalRect } },
        });
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const beginCanvasMarquee = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !currentScene) return;
    if (event.target !== event.currentTarget) return;
    const frame = frameRef.current;
    if (!frame) return;
    const frameRect = frame.getBoundingClientRect();
    const startX = event.clientX - frameRect.left;
    const startY = event.clientY - frameRect.top;
    const additive = event.shiftKey;
    const state = { startX, startY, currentX: startX, currentY: startY };
    setMarquee({ ...state, additive });
    const move = (e: PointerEvent) => {
      state.currentX = e.clientX - frameRect.left;
      state.currentY = e.clientY - frameRect.top;
      setMarquee({ ...state, additive });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const left = Math.min(state.startX, state.currentX);
      const right = Math.max(state.startX, state.currentX);
      const top = Math.min(state.startY, state.currentY);
      const bottom = Math.max(state.startY, state.currentY);
      const moved = right - left >= 3 || bottom - top >= 3;
      const ids: string[] = [];
      if (moved) {
        for (const element of visibleElements) {
          const motion = elementMotion(element, currentScene.actions, s.playhead);
          if (motion.presence <= 0.05) continue;
          const rect = {
            x: motion.rect.x * displayScale,
            y: motion.rect.y * displayScale,
            w: motion.rect.w * displayScale,
            h: motion.rect.h * displayScale,
          };
          if (rect.x < right && rect.x + rect.w > left && rect.y < bottom && rect.y + rect.h > top) ids.push(element.id);
        }
      }
      if (moved) {
        if (ids.length > 0) store.selectElements(ids, currentScene.id, additive);
        else if (!additive) store.clearSelection();
      } else if (!additive) {
        store.clearSelection();
        setInlineEdit(null);
      }
      setMarquee(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const commitInlineEdit = () => {
    if (!inlineEdit || inlineCommitRef.current) return;
    inlineCommitRef.current = true;
    setInlineComposing(false);
    const sceneId = store.state.selection.sceneId;
    const current = store.state.spec?.scenes.find((scene) => scene.id === sceneId)?.elements.find((element) => element.id === inlineEdit.elementId);
    const value = inlineEdit.value;
    if (!current || current.type !== "text") {
      setInlineEdit(null);
      inlineCommitRef.current = false;
      return;
    }
    if (value === current.content) {
      setInlineEdit(null);
      inlineCommitRef.current = false;
      return;
    }
    if (!sceneId) {
      setInlineEdit(null);
      inlineCommitRef.current = false;
      return;
    }
    store.executeCommand({ type: "updateElement", sceneId, elementId: inlineEdit.elementId, patch: { content: value } });
    setInlineEdit(null);
  };

  const imageDropAt = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (objectsTrackLocked) {
      store.toast("warn", pick(lang, "元素轨道已锁定，无法拖入素材。", "Objects track is locked; cannot drop assets."));
      return;
    }
    const path = event.dataTransfer.getData("application/x-techshort-asset") || event.dataTransfer.getData("text/plain");
    if (!path) return;
    if (!store.state.assets.some((asset) => asset.path === path && asset.kind === "image")) return;
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const x = (event.clientX - rect.left) / displayScale;
    const y = (event.clientY - rect.top) / displayScale;
    store.addImageAssetAt(path, { x, y });
  };

  const beginSvgNodeDrag = (
    event: React.PointerEvent,
    node: NonNullable<ReturnType<typeof svgNodeBoxes>[number]>,
    mode: SvgNodeDrag["mode"],
    element: SvgElement,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    const local = node.box;
    const box = frameRef.current?.getBoundingClientRect();
    if (!box) return;
    const centerClientX = box.left + (local.x + local.w / 2) * displayScale;
    const centerClientY = box.top + (local.y + local.h / 2) * displayScale;
    const unit = Math.max(0.0001, displayScale * Math.min(element.rect.w / element.viewBox.w, element.rect.h / element.viewBox.h));
    const transform = findSvgNodeIn(element.nodes, node.id)?.transform ?? { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 };
    const drag: SvgNodeDrag = {
      nodeId: node.id,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      box: local,
      base: { x: transform.x, y: transform.y, scaleX: transform.scaleX, scaleY: transform.scaleY, rotation: transform.rotation },
      unit,
      centerClientX,
      centerClientY,
      startAngle: (Math.atan2(event.clientY - centerClientY, event.clientX - centerClientX) * 180) / Math.PI,
      dx: 0,
      dy: 0,
      factor: 1,
      angle: 0,
    };
    svgDragRef.current = drag;
    setSvgDrag(drag);
    store.selectSvgNode(node.id, event.shiftKey);
  };

  const beginSvgPathDrag = (event: React.PointerEvent, node: SvgElement["nodes"][number], ref: PathPointRef, point: { x: number; y: number }, element: SvgElement) => {
    if (event.button !== 0 || !currentScene || node.type !== "path" || !node.geometry.d) return;
    event.stopPropagation();
    event.preventDefault();
    const localFrame = Math.max(0, s.playhead - currentScene.range.start);
    const evaluated = evaluateSingleNode(element, node.id, localFrame);
    if (!evaluated) return;
    const matrix = evaluated.matrix;
    const det = matrix[0] * matrix[3] - matrix[1] * matrix[2];
    if (Math.abs(det) < 1e-9) return;
    const k = Math.min(element.rect.w / element.viewBox.w, element.rect.h / element.viewBox.h);
    const drag: SvgNodeDrag = {
      nodeId: node.id,
      mode: "path",
      startX: event.clientX,
      startY: event.clientY,
      box: { x: 0, y: 0, w: 0, h: 0 },
      base: { x: node.transform.x, y: node.transform.y, scaleX: node.transform.scaleX, scaleY: node.transform.scaleY, rotation: node.transform.rotation },
      unit: Math.max(0.0001, displayScale * k),
      centerClientX: 0,
      centerClientY: 0,
      startAngle: 0,
      dx: 0,
      dy: 0,
      factor: 1,
      angle: 0,
      pathRef: ref,
      pathBaseD: node.geometry.d,
      pathPoint: point,
      pathInverse: [matrix[3] / det, -matrix[2] / det, -matrix[1] / det, matrix[0] / det],
    };
    svgDragRef.current = drag;
    setSvgDrag(drag);
    setActivePathPoint(ref);
    store.selectSvgNode(node.id);
  };

  const beginSvgAnchorDrag = (event: React.PointerEvent, node: SvgElement["nodes"][number], element: SvgElement) => {
    if (event.button !== 0 || !currentScene) return;
    event.stopPropagation();
    event.preventDefault();
    const localFrame = Math.max(0, s.playhead - currentScene.range.start);
    const evaluated = evaluateSingleNode(element, node.id, localFrame);
    if (!evaluated) return;
    const matrix = evaluated.matrix;
    const det = matrix[0] * matrix[3] - matrix[1] * matrix[2];
    if (Math.abs(det) < 1e-9) return;
    const k = Math.min(element.rect.w / element.viewBox.w, element.rect.h / element.viewBox.h);
    const drag: SvgNodeDrag = {
      nodeId: node.id,
      mode: "anchor",
      startX: event.clientX,
      startY: event.clientY,
      box: { x: 0, y: 0, w: 0, h: 0 },
      base: { x: node.transform.x, y: node.transform.y, scaleX: node.transform.scaleX, scaleY: node.transform.scaleY, rotation: node.transform.rotation },
      unit: Math.max(0.0001, displayScale * k),
      centerClientX: 0,
      centerClientY: 0,
      startAngle: 0,
      dx: 0,
      dy: 0,
      factor: 1,
      angle: 0,
      pathPoint: { x: node.transform.anchorX, y: node.transform.anchorY },
      pathInverse: [matrix[3] / det, -matrix[2] / det, -matrix[1] / det, matrix[0] / det],
    };
    svgDragRef.current = drag;
    setSvgDrag(drag);
    store.selectSvgNode(node.id);
  };

  const applyPathInsert = () => {
    if (!selectedPathD || !pathEditContext || !activePathPoint) return;
    const next = insertPathAnchor(selectedPathD, activePathPoint);
    if (next === selectedPathD) return;
    store.updateSvgNode(pathEditContext.node.id, { geometry: { d: next } });
    setActivePathPoint(null);
  };

  const applyPathDelete = () => {
    if (!selectedPathD || !pathEditContext || !activePathPoint) return;
    const next = deletePathAnchor(selectedPathD, activePathPoint);
    if (!next || next === selectedPathD) return;
    store.updateSvgNode(pathEditContext.node.id, { geometry: { d: next } });
    setActivePathPoint(null);
  };

  return (
    <section className="canvas-area" aria-label={pick(lang, "画布与预览", "Canvas & preview")}>
      <div className="canvas-toolbar" role="toolbar" aria-label={pick(lang, "播放与画布工具", "Playback & canvas tools")}>
        <div className="toolbar-group">
          <button type="button" className="tool-btn" title={pick(lang, "跳到开头 (Home)", "First frame (Home)")} onClick={() => store.seekTo(0)}>
            ⏮
          </button>
          <button type="button" className="tool-btn" title={pick(lang, "上一帧 (←)", "Previous frame (←)")} onClick={() => store.nudgePlayhead(-1)}>
            ◀|
          </button>
          <button
            type="button"
            className="tool-btn primary"
            data-testid="play-toggle"
            title={pick(lang, "播放/暂停 (Space)", "Play/Pause (Space)")}
            onClick={() => store.togglePlay()}
            disabled={!timeline}
          >
            {s.playing ? "⏸" : "▶"}
          </button>
          <button type="button" className="tool-btn" title={pick(lang, "下一帧 (→)", "Next frame (→)")} onClick={() => store.nudgePlayhead(1)}>
            |▶
          </button>
          <button type="button" className="tool-btn" title={pick(lang, "跳到结尾 (End)", "Last frame (End)")} onClick={() => timeline && store.seekTo(timeline.durationInFrames - 1)}>
            ⏭
          </button>
          <select
            className="tool-select"
            aria-label={pick(lang, "播放倍速", "Playback rate")}
            value={String(s.rate)}
            onChange={(e) => store.setRate(Number(e.target.value))}
          >
            <option value="0.5">0.5×</option>
            <option value="1">1×</option>
            <option value="1.5">1.5×</option>
            <option value="2">2×</option>
          </select>
          <button type="button" className={`tool-btn ${s.muted ? "is-on" : ""}`} title={pick(lang, "静音预览（不影响导出）", "Mute preview (does not affect export)")} onClick={() => void store.setMuted(!s.muted)}>
            {s.muted ? "🔇" : "🔊"}
          </button>
        </div>
        <div className="toolbar-group">
          <button
            type="button"
            className={`tool-btn text ${s.loop ? "is-on" : ""}`}
            title={pick(lang, "循环播放（配合 In/Out 区间）", "Loop playback (with In/Out range)")}
            onClick={() => store.toggleLoop()}
            aria-pressed={s.loop}
          >
            ⟲ {pick(lang, "循环", "Loop")}
          </button>
          <button type="button" className="tool-btn text" title={pick(lang, "将播放头设为入点", "Set In at playhead")} onClick={() => store.setInFrame(s.playhead)}>
            {pick(lang, "入点", "In")}
          </button>
          <button type="button" className="tool-btn text" title={pick(lang, "将播放头设为出点", "Set Out at playhead")} onClick={() => store.setOutFrame(s.playhead)}>
            {pick(lang, "出点", "Out")}
          </button>
          {s.inFrame !== null || s.outFrame !== null ? (
            <button
              type="button"
              className="tool-btn text"
              title={pick(lang, "清除 In/Out", "Clear In/Out")}
              onClick={() => {
                store.setInFrame(null);
                store.setOutFrame(null);
              }}
            >
              {s.inFrame ?? "0"}–{s.outFrame ?? "end"} ✕
            </button>
          ) : null}
        </div>
        {selectedElementIds.length > 0 ? (
          <div className="toolbar-group selection-tools" aria-label={pick(lang, "多选工具", "Multi-selection tools")}>
            <span className="mono muted">{selectedElementIds.length} {pick(lang, "选中", "selected")}</span>
            <select
              className="tool-select"
              aria-label={pick(lang, "对齐", "Align")}
              value=""
              disabled={selectedElementIds.length < 2}
              onChange={(e) => {
                const value = e.target.value as "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";
                if (value) store.alignSelectedElements(value);
                e.target.value = "";
              }}
              data-testid="align-elements"
              title={pick(lang, "对齐选中元素（至少两个）", "Align selected elements (2+)")}
            >
              <option value="">{pick(lang, "对齐…", "Align…")}</option>
              <option value="left">{pick(lang, "左对齐", "Left")}</option>
              <option value="hcenter">{pick(lang, "水平居中", "Center X")}</option>
              <option value="right">{pick(lang, "右对齐", "Right")}</option>
              <option value="top">{pick(lang, "顶对齐", "Top")}</option>
              <option value="vcenter">{pick(lang, "垂直居中", "Center Y")}</option>
              <option value="bottom">{pick(lang, "底对齐", "Bottom")}</option>
            </select>
            <button
              type="button"
              className="tool-btn text"
              disabled={selectedElementIds.length < 3}
              onClick={() => store.distributeSelectedElements("x")}
              title={pick(lang, "水平等距分布（至少三个）", "Distribute horizontally (3+)")}
              data-testid="distribute-x"
            >
              ⇹
            </button>
            <button
              type="button"
              className="tool-btn text"
              disabled={selectedElementIds.length < 3}
              onClick={() => store.distributeSelectedElements("y")}
              title={pick(lang, "垂直等距分布（至少三个）", "Distribute vertically (3+)")}
              data-testid="distribute-y"
            >
              ⇕
            </button>
            <button type="button" className="tool-btn text" onClick={() => store.duplicateSelectedElements()} title={pick(lang, "复制选中元素", "Duplicate selected elements")} data-testid="duplicate-elements">
              {pick(lang, "复制", "Duplicate")}
            </button>
            <button type="button" className="tool-btn text" onClick={() => store.deleteSelectedElements()} title={pick(lang, "删除选中元素", "Delete selected elements")} data-testid="delete-elements">
              {pick(lang, "删除", "Delete")}
            </button>
          </div>
        ) : null}
        <div className="toolbar-spacer" />
        <div className="toolbar-group">
          <button type="button" className={`tool-btn text ${s.showSafe ? "is-on" : ""}`} onClick={() => store.setFlag("showSafe", !s.showSafe)} title={pick(lang, "安全区参考线", "Safe area guides")}>
            {pick(lang, "安全区", "Safe")}
          </button>
          <button type="button" className={`tool-btn text ${s.showCover ? "is-on" : ""}`} onClick={() => store.setFlag("showCover", !s.showCover)} title={pick(lang, "cover-safe 边距", "Cover-safe margins")}>
            cover
          </button>
          <button type="button" className={`tool-btn text ${s.showGrid ? "is-on" : ""}`} onClick={() => store.setFlag("showGrid", !s.showGrid)} title={pick(lang, "网格", "Grid")}>
            {pick(lang, "网格", "Grid")}
          </button>
          <button type="button" className={`tool-btn text ${s.showBoxes ? "is-on" : ""}`} onClick={() => store.setFlag("showBoxes", !s.showBoxes)} title={pick(lang, "元素选择框", "Element boxes")}>
            {pick(lang, "选框", "Boxes")}
          </button>
        </div>
        <div className="toolbar-group">
          <button type="button" className="tool-btn" onClick={() => store.setCanvasZoom(s.canvasZoom - 0.1)} title={pick(lang, "缩小画布", "Zoom out")}>
            −
          </button>
          <span className="zoom-label" title={pick(lang, "画布缩放", "Canvas zoom")}>
            {Math.round(s.canvasZoom * 100)}%
          </span>
          <button type="button" className="tool-btn" onClick={() => store.setCanvasZoom(s.canvasZoom + 0.1)} title={pick(lang, "放大画布", "Zoom in")}>
            ＋
          </button>
          <button type="button" className="tool-btn text" onClick={() => store.setCanvasZoom(1)} title={pick(lang, "适配窗口", "Fit")}>
            {pick(lang, "适配", "Fit")}
          </button>
          <button
            type="button"
            className="tool-btn"
            title={pick(lang, "全屏预览", "Fullscreen preview")}
            onClick={() => {
              const el = frameRef.current;
              if (!el) return;
              if (document.fullscreenElement) void document.exitFullscreen();
              else void el.requestFullscreen?.();
            }}
          >
            ⛶
          </button>
        </div>
      </div>

      {s.compileDiagnostics.filter((d) => d.severity === "error").length > 0 ? (
        <div className="compile-banner" role="alert">
          <strong>{pick(lang, "当前 spec 无法编译：", "Spec does not compile:")}</strong>
          <span>{s.compileDiagnostics.find((d) => d.severity === "error")?.message}</span>
          <button type="button" className="btn btn-tiny" onClick={() => store.setRightTab("diagnostics")}>
            {pick(lang, "查看诊断", "Diagnostics")}
          </button>
        </div>
      ) : null}

      {previewSpec ? (
        <div className="preview-banner" role="status" data-testid="preview-banner" style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 10px", margin: "4px 8px", border: "1px solid var(--accent)", borderRadius: 6 }}>
          <span>{pick(lang, `实时预览：${s.previewLabel ?? "preview"}（未写入历史）`, `Live preview: ${s.previewLabel ?? "preview"} (not committed)`)}</span>
          <button type="button" className="btn btn-tiny btn-primary" data-testid="preview-apply" onClick={() => store.applyPreview()}>
            {pick(lang, "应用", "Apply")}
          </button>
          <button type="button" className="btn btn-tiny" data-testid="preview-cancel" onClick={() => store.cancelPreview()}>
            {pick(lang, "取消", "Cancel")}
          </button>
        </div>
      ) : null}
      <div className="canvas-viewport" ref={viewportRef}>
        {renderable && timeline && currentScene ? (
          <div
            className="player-frame-wrap"
            ref={frameRef}
            style={{ width: displayW, height: displayH }}
            onClick={(e) => e.stopPropagation()}
            onDragOver={(e) => {
              const types = Array.from(e.dataTransfer.types);
              if (types.includes("application/x-techshort-asset") || types.includes("text/plain")) {
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
              }
            }}
            onDrop={imageDropAt}
          >
            <div className="player-frame" data-testid="player-frame" data-playhead={s.playhead} style={{ width: displayW, height: displayH }}>
              <Player
                ref={playerRef}
                component={TechShortVideo as unknown as React.ComponentType<Record<string, unknown>>}
                inputProps={inputProps}
                durationInFrames={activeTimeline ? activeTimeline.durationInFrames : timeline.durationInFrames}
                fps={activeTimeline ? activeTimeline.fps : timeline.fps}
                compositionWidth={activeTimeline ? activeTimeline.width : timeline.width}
                compositionHeight={activeTimeline ? activeTimeline.height : timeline.height}
                controls={false}
                clickToPlay={false}
                doubleClickToFullscreen={false}
                allowFullscreen={false}
                spaceKeyToPlayOrPause={false}
                loop={s.loop && inFrame === null && outFrame === null}
                inFrame={inFrame}
                outFrame={outFrame}
                playbackRate={s.rate}
                overflowVisible={false}
                acknowledgeRemotionLicense
                style={{ width: "100%", height: "100%" }}
              />
              {/* Editor-only overlays (never part of the rendered video) */}
              <div className="canvas-overlay">
                <div
                  className="canvas-marquee-surface"
                  onPointerDown={beginCanvasMarquee}
                  onClick={(e) => e.stopPropagation()}
                />
                {s.showGrid ? <div className="guide-grid" /> : null}
                {s.showSafe ? (
                  <>
                    <div
                      className="guide-safe"
                      style={{ left: safeRect.x * displayScale, top: safeRect.y * displayScale, width: safeRect.w * displayScale, height: safeRect.h * displayScale }}
                    />
                    <div
                      className="guide-caption"
                      style={{ left: captionBox.x * displayScale, top: captionBox.y * displayScale, width: captionBox.w * displayScale, height: captionBox.h * displayScale }}
                    />
                  </>
                ) : null}
                {s.showCover ? (
                  <>
                    <div className="guide-cover guide-cover-left" style={{ left: coverRect.x * displayScale }} />
                    <div className="guide-cover guide-cover-right" style={{ left: (coverRect.x + coverRect.w) * displayScale }} />
                    <div className="guide-cover guide-cover-top" style={{ top: coverRect.y * displayScale }} />
                    <div className="guide-cover guide-cover-bottom" style={{ top: (coverRect.y + coverRect.h) * displayScale }} />
                  </>
                ) : null}
                {dragPreview?.guides.map((guide, index) =>
                  guide.axis === "v" ? (
                    <div key={`g${index}`} className="snap-guide snap-guide-v" style={{ left: guide.pos * displayScale }} />
                  ) : (
                    <div key={`g${index}`} className="snap-guide snap-guide-h" style={{ top: guide.pos * displayScale }} />
                  ),
                )}
                {s.showBoxes || selectedElementIds.length > 0
                  ? (elementsOutputHidden || objectsTrackHidden ? [] : visibleElements).map((element) => {
                      const motion = elementMotion(element, currentScene.actions, s.playhead);
                      if (motion.presence <= 0.05) return null;
                      const rect = dragPreview?.rects[element.id] ?? motion.rect;
                      const focus = focusStateAt(currentScene.focusRanges, element.id, s.playhead);
                      const selected = isElementSelected(element.id);
                      const locked = lockedSet.has(element.id);
                      return (
                        <div
                          key={element.id}
                          data-element-id={element.id}
                          className={`el-box ${selected ? "is-selected" : ""} ${locked ? "is-locked" : ""} focus-${focus}`}
                          style={{
                            left: rect.x * displayScale,
                            top: rect.y * displayScale,
                            width: rect.w * displayScale,
                            height: rect.h * displayScale,
                            ...(element.rotation ? { transform: `rotate(${element.rotation}deg)`, transformOrigin: "50% 50%" } : {}),
                          }}
                          onPointerDown={(e) => startDragWithPreviewFix(e, element, "move")}
                          onClick={(e) => {
                            e.stopPropagation();
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            if (element.type !== "text" || locked || objectsTrackLocked) return;
                            store.selectElement(element.id);
                            inlineCommitRef.current = false;
                            setInlineComposing(false);
                            setInlineEdit({ elementId: element.id, value: element.content });
                          }}
                          title={`${element.id} · ${element.type}${locked ? " · " + pick(lang, "已锁定", "locked") : ""}${element.type === "text" ? " · " + pick(lang, "双击内联编辑", "double-click to edit inline") : ""}`}
                        >
                          {selected ? (
                            <span className="el-tag">
                              {element.id} · {Math.round(rect.w)}×{Math.round(rect.h)}
                            </span>
                          ) : null}
                          {selected && !locked && selectedElementIds.length === 1 ? (
                            <span
                              className="el-handle"
                              data-handle="resize"
                              title={pick(lang, "拖拽调整尺寸", "Drag to resize")}
                              onPointerDown={(e) => startDragWithPreviewFix(e, element, "resize")}
                            />
                          ) : null}
                        </div>
                      );
                    })
                  : null}
                {pathTangentLinks.length > 0 ? (
                  <svg className="svg-path-tangents" aria-hidden="true">
                    {pathTangentLinks.map((link) => (
                      <line
                        key={link.key}
                        data-testid="svg-path-tangent"
                        x1={link.from.left}
                        y1={link.from.top}
                        x2={link.to.left}
                        y2={link.to.top}
                        stroke="#8ee6c6"
                        strokeWidth={1}
                        strokeDasharray="3 3"
                        opacity={0.7}
                      />
                    ))}
                  </svg>
                ) : null}
                {selectedSvgElement && selectedMotionD ? (
                  <svg
                    className="svg-motion-path"
                    viewBox={`${selectedSvgElement.viewBox.x} ${selectedSvgElement.viewBox.y} ${selectedSvgElement.viewBox.w} ${selectedSvgElement.viewBox.h}`}
                    preserveAspectRatio={selectedSvgElement.preserveAspectRatio}
                    style={{
                      left: selectedSvgElement.rect.x * displayScale,
                      top: selectedSvgElement.rect.y * displayScale,
                      width: selectedSvgElement.rect.w * displayScale,
                      height: selectedSvgElement.rect.h * displayScale,
                    }}
                  >
                    <path d={selectedMotionD} fill="none" stroke="#ffd166" strokeWidth={2} strokeDasharray="10 8" vectorEffect="non-scaling-stroke" />
                    {motionStart ? <circle cx={motionStart.x} cy={motionStart.y} r={9} fill="#8ee6c6" stroke="#061417" strokeWidth={1.5} /> : null}
                    {motionEnd ? <circle cx={motionEnd.x} cy={motionEnd.y} r={9} fill="#ef476f" stroke="#061417" strokeWidth={1.5} /> : null}
                  </svg>
                ) : null}
                {selectedSvgElement && selectedSvgNode && pathEditContext
                  ? pathHandlePoints.map((entry) => {
                      // The path start is a first-class anchor, not a separate marker:
                      // at 0:0:start the two controls share one point (and one drag ref),
                      // so the anchor carries the start badge and its pointer events.
                      const isStart =
                        entry.kind === "anchor" &&
                        entry.ref.subpath === 0 &&
                        entry.ref.segment === 0 &&
                        entry.ref.field === "start";
                      return (
                        <div
                          key={`path-${entry.ref.subpath}-${entry.ref.segment}-${entry.ref.field}`}
                          className={`svg-path-handle ${entry.kind === "anchor" ? "is-anchor" : "is-control"}${isStart ? " is-start" : ""}`}
                          data-path-ref={`${entry.ref.subpath}:${entry.ref.segment}:${entry.ref.field}`}
                          style={{ left: entry.left * displayScale, top: entry.top * displayScale }}
                          title={
                            isStart
                              ? pick(
                                  lang,
                                  "路径起点（拖动即移动起点，闭路径会保持闭合）",
                                  "Path start (drag to move; a closed path stays closed)",
                                )
                              : `${entry.kind === "anchor" ? "锚点" : "贝塞尔控制柄"} ${entry.ref.subpath}:${entry.ref.segment}:${entry.ref.field}`
                          }
                          onPointerDown={(e) =>
                            beginSvgPathDrag(e, pathEditContext.node, entry.ref, entry.point, pathEditContext.element)
                          }
                        />
                      );
                    })
                  : null}
                {selectedSvgElement && pathEndpointMarkers ? (
                  <div
                    className="svg-path-end is-end"
                    style={{ left: pathEndpointMarkers.end.x * displayScale, top: pathEndpointMarkers.end.y * displayScale }}
                    title={pick(lang, "路径终点", "Path end")}
                  />
                ) : null}
                {selectedSvgElement && selectedSvgNode && pathEditContext && selectedAnchorCanvas ? (
                  <div
                    className="svg-anchor-handle"
                    data-testid="svg-anchor-handle"
                    style={{ left: selectedAnchorCanvas.canvas.x * displayScale, top: selectedAnchorCanvas.canvas.y * displayScale }}
                    title={pick(lang, "拖拽调整锚点", "Drag to adjust node anchor")}
                    onPointerDown={(e) => beginSvgAnchorDrag(e, pathEditContext.node, pathEditContext.element)}
                  >
                    A
                  </div>
                ) : null}
                {selectedSvgElement && selectedSvgNode?.type === "path" && pathEditContext && activePathPoint ? (
                  <div className="svg-path-actions" data-testid="svg-path-actions">
                    <button type="button" className="btn btn-tiny" data-testid="svg-insert-anchor" onClick={applyPathInsert}>
                      ＋ {pick(lang, "插入锚点", "Insert anchor")}
                    </button>
                    {activePathPoint.field === "start" || activePathPoint.field === "to" ? (
                      <button type="button" className="btn btn-tiny" data-testid="svg-delete-anchor" onClick={applyPathDelete}>
                        − {pick(lang, "删除锚点", "Delete anchor")}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {selectedSvgElement
                  ? selectedSvgBoxes.map((node) => {
                      const preview = svgDrag && svgDrag.nodeId === node.id ? svgDrag : null;
                      const selected = s.selection.svgNodeIds?.includes(node.id) ?? node.id === s.selection.svgNodeId;
                      const primary = node.id === s.selection.svgNodeId;
                      const box = preview
                        ? {
                            x: node.box.x + (preview.mode === "move" ? preview.dx / displayScale : 0),
                            y: node.box.y + (preview.mode === "move" ? preview.dy / displayScale : 0),
                            w: Math.max(2, node.box.w * (preview.mode === "scale" ? preview.factor : 1)),
                            h: Math.max(2, node.box.h * (preview.mode === "scale" ? preview.factor : 1)),
                          }
                        : node.box;
                      const rotation = preview?.mode === "rotate" ? preview.angle : 0;
                      return (
                        <div
                          key={`svg-node-${node.id}`}
                          className={`svg-node-box ${selected ? "is-selected" : ""} ${primary ? "is-primary" : ""} ${node.depth > 0 ? "is-child" : ""}`}
                          data-svg-node-box={node.id}
                          style={{
                            left: box.x * displayScale,
                            top: box.y * displayScale,
                            width: Math.max(2, box.w * displayScale),
                            height: Math.max(2, box.h * displayScale),
                            ...(rotation ? { transform: `rotate(${rotation}deg)`, transformOrigin: "50% 50%" } : {}),
                          }}
                          onPointerDown={(e) => {
                            if ((e.target as HTMLElement).dataset.handle) return;
                            beginSvgNodeDrag(e, node, "move", selectedSvgElement);
                          }}
                          title={`${node.id} · ${node.type}${node.name ? ` · ${node.name}` : ""}`}
                        >
                          {primary ? <span className="svg-node-tag">{node.id}</span> : null}
                          {primary ? (
                            <>
                              <span
                                className="svg-node-handle is-scale"
                                data-handle="svg-scale"
                                title={pick(lang, "拖拽缩放节点", "Scale node")}
                                onPointerDown={(e) => beginSvgNodeDrag(e, node, "scale", selectedSvgElement)}
                              />
                              <span
                                className="svg-node-handle is-rotate"
                                data-handle="svg-rotate"
                                title={pick(lang, "拖拽旋转节点", "Rotate node")}
                                onPointerDown={(e) => beginSvgNodeDrag(e, node, "rotate", selectedSvgElement)}
                              />
                            </>
                          ) : null}
                        </div>
                      );
                    })
                  : null}
                {selectedSvgElement && selectedSvgNode && pathEditContext ? (
                  <div className="canvas-svg-props" data-testid="canvas-svg-props">
                    <div className="canvas-svg-props-head mono">
                      {selectedSvgNode.id} · f{Math.max(0, s.playhead - currentScene!.range.start)}
                    </div>
                    {selectedSvgAnimatedTracks.length === 0 && selectedSvgDefsView.length === 0 ? (
                      <span className="muted">{pick(lang, "无属性轨道", "no property tracks")}</span>
                    ) : (
                      <>
                        {selectedSvgAnimatedTracks.map((track) => {
                          const raw = (pathEditContext.pose as unknown as Record<string, number | string>)[track.property];
                          const shown = typeof raw === "number"
                            ? Number.isInteger(raw) ? String(raw) : raw.toFixed(1)
                            : typeof raw === "string" ? raw : "—";
                          return (
                            <span key={track.id} className="mono" data-svg-prop={track.property}>
                              {track.property} {shown}
                            </span>
                          );
                        })}
                        {selectedSvgDefsView.map((def) => (
                          <div key={def.id} className="canvas-svg-defs" data-svg-def={def.id}>
                            <span className="canvas-svg-defs-head mono">{def.kind}:{def.id}</span>
                            {def.rows.map((row) => (
                              <span key={row.key} className="mono" data-svg-def-prop={row.label}>
                                {row.label} {row.value}
                              </span>
                            ))}
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                ) : null}
                {cameraViewfinder && timeline ? (
                  <div className="canvas-camera-viewfinder" data-testid="canvas-camera-viewfinder">
                    <div className="canvas-camera-box">
                      <div
                        className="canvas-camera-frustum"
                        style={{
                          left: `${(cameraViewfinder.rect.x / timeline.width) * 100}%`,
                          top: `${(cameraViewfinder.rect.y / timeline.height) * 100}%`,
                          width: `${(cameraViewfinder.rect.w / timeline.width) * 100}%`,
                          height: `${(cameraViewfinder.rect.h / timeline.height) * 100}%`,
                        }}
                      />
                    </div>
                    <span className="mono">CAM {cameraViewfinder.zoom.toFixed(2)}×</span>
                  </div>
                ) : null}
                {marquee ? (
                  <div
                    className="canvas-marquee-box"
                    style={{
                      left: Math.min(marquee.startX, marquee.currentX),
                      top: Math.min(marquee.startY, marquee.currentY),
                      width: Math.abs(marquee.currentX - marquee.startX),
                      height: Math.abs(marquee.currentY - marquee.startY),
                    }}
                  />
                ) : null}
              </div>
              {inlineEdit && (() => {
                const inlineElement = currentScene.elements.find((element) => element.id === inlineEdit.elementId);
                if (!inlineElement || inlineElement.type !== "text") return null;
                const motion = elementMotion(inlineElement, currentScene.actions, s.playhead);
                return (
                  <textarea
                    className="inline-text-editor"
                    aria-label={pick(lang, "内联文本编辑", "Inline text editor")}
                    autoFocus
                    value={inlineEdit.value}
                    style={{
                      left: motion.rect.x * displayScale,
                      top: motion.rect.y * displayScale,
                      width: Math.max(50, motion.rect.w * displayScale),
                      height: Math.max(24, motion.rect.h * displayScale),
                      fontSize: Math.max(10, Math.min(20, motion.rect.h * displayScale * 0.55)),
                      textAlign: inlineElement.align,
                      ...(inlineElement.rotation ? { transform: `rotate(${inlineElement.rotation}deg)`, transformOrigin: "50% 50%" } : {}),
                    }}
                    onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                    onInput={(e) => {
                      const inputType = (e.nativeEvent as InputEvent).inputType;
                      if (inlineComposing && inputType && inputType !== "insertCompositionText") setInlineComposing(false);
                    }}
                    data-composing={inlineComposing ? "true" : "false"}
                    onCompositionStart={() => setInlineComposing(true)}
                    onCompositionEnd={() => setInlineComposing(false)}
                    onBlur={commitInlineEdit}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      // Never commit a partially composed CJK string on Enter/Escape.
                      if (inlineComposing) return;
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setInlineComposing(false);
                        setInlineEdit(null);
                      } else if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        commitInlineEdit();
                      }
                    }}
                  />
                );
              })()}
            </div>
            {s.loop && (inFrame !== null || outFrame !== null) ? (
              <div className="loop-chip">
                Loop {inFrame ?? 0} → {outFrame ?? timeline.durationInFrames - 1}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="empty-state" data-testid="canvas-error">
            <h2>{pick(lang, "无法预览：spec 编译失败", "Cannot preview: spec failed to compile")}</h2>
            <p className="muted">
              {s.compileDiagnostics.find((d) => d.severity === "error")?.message ??
                pick(lang, "请在右侧「诊断」或「JSON」标签里修复错误。", "Fix errors in the Diagnostics or JSON tab on the right.")}
            </p>
            <button type="button" className="btn" onClick={() => store.setRightTab("json")}>
              {pick(lang, "打开 JSON 编辑", "Open JSON editor")}
            </button>
            <button type="button" className="btn" onClick={() => store.setRightTab("diagnostics")}>
              {pick(lang, "查看诊断", "View diagnostics")}
            </button>
          </div>
        )}
      </div>
      <div className="canvas-foot" data-playhead={s.playhead}>
        <span>
          {timeline ? `${timeline.width}×${timeline.height} · ${timeline.fps}fps` : "—"} · {pick(lang, "帧", "Frame")} {s.playhead}
          {timeline ? ` / ${timeline.durationInFrames}` : ""} · {timeline ? formatFrameTime(s.playhead, timeline.fps) : "—"}
        </span>
        <span className="muted">
          {pick(lang, "画布选择框、参考线只存在于编辑态，不会进入渲染。拖拽元素可移动/缩放（自动吸附）。", "Selection boxes and guides exist only in the editor preview, never in renders. Drag to move/resize (snaps).")}
        </span>
      </div>
    </section>
  );
}
