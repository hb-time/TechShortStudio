import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Timeline } from "../../../src/compiler/timeline";
import { findActionOverlap, actionHasDuration, actionLabel, actionTargetId, formatFrameTime } from "../model";
import { pick } from "../i18n";
import { shallowEqual, useStudioSelector, useStudioStore } from "../useStudio";

const LABEL_WIDTH = 132;

type DragState =
  | { kind: "playhead" }
  | { kind: "scene"; sceneId: string; startX: number; baseDuration: number; min: number; max: number; preview: number }
  | {
      kind: "action";
      mode: "move" | "resize";
      sceneId: string;
      actionId: string;
      startX: number;
      baseAt: number;
      baseDur: number;
      previewAt: number;
      previewDur: number;
      invalid: boolean;
      reason: string | null;
    };

interface ContextMenuState {
  x: number;
  y: number;
  items: { label: string; danger?: boolean; run: () => void }[];
}

export function TimelineView() {
  const store = useStudioStore();
  const player = useStudioSelector((state) => ({
    lang: state.lang,
    timeline: state.timeline,
    spec: state.spec,
    selection: state.selection,
    playhead: state.playhead,
    playing: state.playing,
    pxPerFrame: state.pxPerFrame,
    snapEnabled: state.snapEnabled,
    followPlayhead: state.followPlayhead,
    inFrame: state.inFrame,
    outFrame: state.outFrame,
    loop: state.loop,
    waveforms: state.waveforms,
    editorHidden: state.editorHidden,
    editorLocked: state.editorLocked,
  }), shallowEqual);
  const lang = player.lang;
  const timeline = player.timeline;
  const spec = player.spec;
  const ppf = player.pxPerFrame;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const rulerLaneRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<DragState | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = dragging;

  const totalWidth = timeline ? Math.max(200, timeline.durationInFrames * ppf) : 0;

  // Auto-follow playhead during playback.
  useEffect(() => {
    if (!timeline || !player.playing || !player.followPlayhead) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    const x = player.playhead * ppf;
    const visible = scroller.clientWidth - LABEL_WIDTH;
    if (x < scroller.scrollLeft + 10 || x > scroller.scrollLeft + visible - 30) {
      scroller.scrollLeft = Math.max(0, x - visible * 0.25);
    }
  }, [player.playhead, player.playing, player.followPlayhead, ppf, timeline]);

  // Load audio waveforms for audio events.
  const audioPaths = useMemo(() => {
    if (!timeline || !spec) return [] as string[];
    const paths = new Set<string>();
    for (const event of timeline.audio) {
      const asset = spec.assets.find((a) => a.id === event.assetId);
      if (asset && asset.type === "audio") paths.add(asset.localPath);
    }
    return [...paths];
  }, [timeline, spec]);
  const audioPathKey = audioPaths.join("|");
  useEffect(() => {
    if (audioPaths.length > 0) void store.ensureWaveforms(audioPaths);
  }, [audioPathKey]);

  // Close context menu on outside interactions.
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("blur", close);
    };
  }, [contextMenu]);

  const frameFromClientX = useCallback(
    (clientX: number): number => {
      const lane = rulerLaneRef.current;
      if (!lane || !timeline) return 0;
      const rect = lane.getBoundingClientRect();
      const frame = Math.round((clientX - rect.left) / ppf);
      return Math.max(0, Math.min(timeline.durationInFrames - 1, frame));
    },
    [ppf, timeline],
  );

  const snapGlobalFrame = useCallback(
    (rawGlobal: number, timeline0: Timeline, playhead: number): number => {
      if (!player.snapEnabled) return Math.round(rawGlobal);
      const candidates: number[] = [0, timeline0.durationInFrames, playhead, ...timeline0.beatFrames];
      for (const scene of timeline0.scenes) candidates.push(scene.range.start, scene.range.end);
      const threshold = 5 / ppf;
      let best: number | null = null;
      for (const c of candidates) {
        if (Math.abs(c - rawGlobal) <= threshold && (best === null || Math.abs(c - rawGlobal) < Math.abs(best - rawGlobal))) best = c;
      }
      return Math.round(best ?? rawGlobal);
    },
    [player.snapEnabled, ppf],
  );

  if (!spec || !timeline) {
    return (
      <section className="timeline-panel" aria-label={pick(player.lang, "多轨时间轴", "Multi-track timeline")}>
        <div className="empty">{pick(player.lang, "打开一个可编译的项目后显示时间轴。", "Open a project that compiles to see the timeline.")}</div>
      </section>
    );
  }

  const activeScene = timeline.scenes.find((sc) => sc.id === player.selection.sceneId) ?? timeline.scenes[0];
  const sceneObjects = activeScene
    ? activeScene.elements.filter((e) => !e.bleed && e.type !== "flow" && e.type !== "annotation")
    : [];
  const sceneActions = activeScene?.actions ?? [];
  const specScene = spec.scenes.find((sc) => sc.id === activeScene?.id) ?? null;
  const sceneStart = activeScene?.range.start ?? 0;

  // ---- ruler ticks ----
  const tickSecondsOptions = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60];
  const fps = timeline.fps;
  const minTicketPx = 70;
  const tickSec = tickSecondsOptions.find((sec) => sec * fps * ppf >= minTicketPx) ?? 60;
  const tickStepFrames = Math.max(1, Math.round(tickSec * fps));
  const ticks: number[] = [];
  for (let f = 0; f <= timeline.durationInFrames; f += tickStepFrames) ticks.push(f);
  const frameTicks: number[] = [];
  const frameTickStep = ppf >= 10 ? 1 : ppf >= 5 ? 5 : 0;
  if (frameTickStep > 0) for (let f = 0; f < timeline.durationInFrames; f += frameTickStep) frameTicks.push(f);

  // ---- drag plumbing ----
  const beginRulerScrub = (ev: React.PointerEvent) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    store.seekTo(frameFromClientX(ev.clientX));
    const move = (e: PointerEvent) => store.seekTo(frameFromClientX(e.clientX));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDragging(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const beginSceneResize = (ev: React.PointerEvent, sceneId: string, baseDuration: number) => {
    ev.stopPropagation();
    ev.preventDefault();
    const sceneIndex = spec.scenes.findIndex((s) => s.id === sceneId);
    const scene = spec.scenes[sceneIndex];
    if (!scene) return;
    const min = Math.max(
      1,
      scene.transitionIn.durationFrames + 1,
      ...scene.actions.map((a) => a.atFrame + a.durationFrames + 1),
      spec.scenes[sceneIndex + 1]?.transitionIn.durationFrames ? (spec.scenes[sceneIndex + 1]?.transitionIn.durationFrames ?? 0) + 1 : 1,
    );
    const max = Math.max(min, 12 * 60 * 30);
    const state: DragState = { kind: "scene", sceneId, startX: ev.clientX, baseDuration, min, max, preview: baseDuration };
    setDragging(state);
    const move = (e: PointerEvent) => {
      const rawFrames = baseDuration + Math.round((e.clientX - state.startX) / ppf);
      const snapped = e.altKey ? rawFrames : snapGlobalFrame(rawFrames, timeline, player.playhead);
      const next = Math.max(min, Math.min(max, Math.round(snapped)));
      const cur = dragRef.current;
      if (cur && cur.kind === "scene") setDragging({ ...cur, preview: next });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const cur = dragRef.current;
      setDragging(null);
      if (cur && cur.kind === "scene" && cur.preview !== cur.baseDuration) {
        store.setSceneDuration(cur.sceneId, cur.preview);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const beginActionDrag = (ev: React.PointerEvent, actionId: string, mode: "move" | "resize") => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    if (!specScene || !activeScene) return;
    const action = specScene.actions.find((a) => a.id === actionId);
    if (!action) return;
    store.selectAction(actionId, specScene.id);
    const targetId = actionTargetId(action);
    const state: DragState = {
      kind: "action",
      mode,
      sceneId: specScene.id,
      actionId,
      startX: ev.clientX,
      baseAt: action.atFrame,
      baseDur: action.durationFrames,
      previewAt: action.atFrame,
      previewDur: action.durationFrames,
      invalid: false,
      reason: null,
    };
    setDragging(state);
    const sceneDur = specScene.durationFrames;
    const move = (e: PointerEvent) => {
      const delta = Math.round((e.clientX - state.startX) / ppf);
      let at = state.baseAt;
      let dur = state.baseDur;
      if (mode === "move") {
        const rawGlobal = sceneStart + state.baseAt + delta;
        const snappedGlobal = e.altKey ? rawGlobal : snapGlobalFrame(rawGlobal, timeline, player.playhead);
        at = Math.round(snappedGlobal) - sceneStart;
        at = Math.max(0, Math.min(sceneDur - 1, at));
        if (at + dur > sceneDur) at = Math.max(0, sceneDur - dur);
      } else {
        const rawEnd = sceneStart + state.baseAt + state.baseDur + delta;
        const snappedEnd = e.altKey ? rawEnd : snapGlobalFrame(rawEnd, timeline, player.playhead);
        dur = Math.max(0, Math.min(sceneDur - state.baseAt, Math.round(snappedEnd) - sceneStart - state.baseAt));
      }
      const overlap = findActionOverlap(specScene, action.kind, targetId, at, dur, actionId);
      const tooLong = at >= sceneDur || at + dur > sceneDur;
      const cur = dragRef.current;
      if (cur && cur.kind === "action") {
        setDragging({
          ...cur,
          previewAt: at,
          previewDur: dur,
          invalid: Boolean(overlap) || tooLong,
          reason: overlap ? `与 ${overlap.id} 重叠` : tooLong ? "超出场景范围" : null,
        });
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const cur = dragRef.current;
      setDragging(null);
      if (!cur || cur.kind !== "action") return;
      if (cur.invalid) {
        if (cur.reason) store.toast("warn", pick(player.lang, `未应用：${cur.reason}`, `Not applied: ${cur.reason}`));
        return;
      }
      if (cur.previewAt === cur.baseAt && cur.previewDur === cur.baseDur) return;
      store.updateSpec((draft) => {
        const sc = draft.scenes.find((s) => s.id === cur.sceneId);
        const a = sc?.actions.find((item) => item.id === cur.actionId);
        if (!a) return;
        a.atFrame = cur.previewAt;
        if (mode === "resize") a.durationFrames = cur.previewDur;
      }, `action-${mode}`);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const isHidden = (elementId: string) => (player.editorHidden[player.selection.sceneId ?? ""] ?? []).includes(elementId);

  const waveformFor = (assetId: string): number[] => {
    const asset = spec.assets.find((a) => a.id === assetId);
    if (!asset) return [];
    return player.waveforms[asset.localPath] ?? [];
  };

  const dragAction = dragging?.kind === "action" ? dragging : null;
  const dragScene = dragging?.kind === "scene" ? dragging : null;

  return (
    <section className="timeline-panel" aria-label={pick(lang, "多轨时间轴", "Multi-track timeline")}>
      <div className="timeline-toolbar">
        <strong className="section-title">{pick(lang, "时间轴", "Timeline")}</strong>
        <span className="muted">{pick(lang, "场景", "Scene")}: {activeScene?.id ?? "-"}</span>
        <div className="toolbar-group">
          <button type="button" className="tool-btn" onClick={() => store.setPxPerFrame(ppf / 1.25)} title={pick(lang, "缩小时间轴", "Zoom out timeline")}>−</button>
          <input
            type="range"
            aria-label={pick(lang, "时间轴缩放", "Timeline zoom")}
            min={0.2}
            max={16}
            step={0.1}
            value={ppf}
            onChange={(e) => store.setPxPerFrame(Number(e.target.value))}
          />
          <button type="button" className="tool-btn" onClick={() => store.setPxPerFrame(ppf * 1.25)} title={pick(lang, "放大时间轴", "Zoom in timeline")}>＋</button>
          <span className="mono muted">{ppf.toFixed(1)} px/f</span>
          <button type="button" className="tool-btn text" onClick={() => store.setPxPerFrame(1200 / Math.max(1, timeline.durationInFrames))} title={pick(lang, "适配全片", "Fit clip")}>
            {pick(lang, "适配", "Fit")}
          </button>
        </div>
        <div className="toolbar-group">
          <button type="button" className={`tool-btn text ${player.snapEnabled ? "is-on" : ""}`} onClick={() => store.setFlag("snapEnabled", !player.snapEnabled)} title={pick(lang, "吸附到拍点/播放头/边界/对象（拖动时按住 Alt 临时关闭）", "Snap to beats/playhead/bounds; hold Alt to bypass")}>
            {pick(lang, "吸附", "Snap")} {player.snapEnabled ? "ON" : "OFF"}
          </button>
          <button type="button" className={`tool-btn text ${player.followPlayhead ? "is-on" : ""}`} onClick={() => store.setFlag("followPlayhead", !player.followPlayhead)} title={pick(lang, "播放时自动滚动跟随", "Follow playhead")}>
            {pick(lang, "跟随", "Follow")}
          </button>
        </div>
        <div className="timeline-legend" aria-label={pick(lang, "图例", "Legend")}>
          <span><i className="swatch kind-scene" />{pick(lang, "场景", "Scene")}</span>
          <span><i className="swatch kind-focus" />Focus</span>
          <span><i className="swatch kind-flow" />动作</span>
          <span><i className="swatch kind-caption" />{pick(lang, "字幕", "Caption")}</span>
          <span><i className="swatch kind-audio" />{pick(lang, "音频", "Audio")}</span>
          <span><i className="swatch kind-camera" />{pick(lang, "镜头", "Camera")}</span>
          <span className="muted">◆ = 关键帧 / 零时长动作</span>
        </div>
      </div>

      <div className="timeline-body" ref={scrollRef}>
        <div className="tl-inner" style={{ width: LABEL_WIDTH + totalWidth }}>
          {/* Ruler row */}
          <div className="tl-row tl-ruler-row">
            <div className="tl-label tl-label-head">{pick(lang, "标尺", "Ruler")}</div>
            <div
              className="tl-lane tl-ruler-lane"
              data-testid="tl-ruler"
              ref={rulerLaneRef}
              style={{ width: totalWidth }}
              onPointerDown={beginRulerScrub}
              title={pick(lang, "点击或拖动定位播放头（吸附到拍点/帧）", "Click or drag to scrub (snaps to beats/frames)")}
            >
              {ticks.map((frame) => (
                <div key={`t-${frame}`} className="ruler-tick" style={{ left: frame * ppf }}>
                  <span className="ruler-label">
                    {formatFrameTime(frame, fps)} <em>f{frame}</em>
                  </span>
                </div>
              ))}
              {frameTicks
                .filter((frame) => frame % tickStepFrames !== 0)
                .map((frame) => (
                  <div key={`ft-${frame}`} className="ruler-minor" style={{ left: frame * ppf }} />
                ))}
              {timeline.beatFrames.map((beat, index) => (
                <div key={`b-${index}`} className="ruler-beat" style={{ left: beat * ppf }} title={`beat ${index} · frame ${beat}`} />
              ))}
              {player.inFrame !== null || player.outFrame !== null ? (
                <div
                  className="ruler-loop"
                  style={{
                    left: (player.inFrame ?? 0) * ppf,
                    width: Math.max(0, ((player.outFrame ?? timeline.durationInFrames) - (player.inFrame ?? 0)) * ppf),
                  }}
                />
              ) : null}
            </div>
          </div>

          {/* Scenes */}
          <TimelineRow label={pick(lang, "场景", "Scenes")} width={totalWidth}>
            {timeline.scenes.map((scene, index) => {
              const isDragging = dragScene?.sceneId === scene.id;
              const duration = isDragging ? dragScene.preview : scene.range.end - scene.range.start;
              const selected = player.selection.sceneId === scene.id;
              const specSceneItem = spec.scenes[index];
              return (
                <div
                  key={scene.id}
                  className={`tl-clip clip-scene ${selected ? "is-selected" : ""}`}
                  data-scene-id={scene.id}
                  style={{ left: scene.range.start * ppf, width: Math.max(6, duration * ppf) }}
                  title={`${scene.id} · [${scene.range.start}, ${scene.range.end}) · ${scene.kind}${specSceneItem ? ` · transitionIn ${specSceneItem.transitionIn.type}/${specSceneItem.transitionIn.durationFrames}` : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    store.selectScene(scene.id, false);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    store.selectScene(scene.id, true);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      items: [
                        { label: pick(lang, "定位到场景起点", "Go to scene start"), run: () => store.selectScene(scene.id, true) },
                        { label: pick(lang, "复制场景", "Duplicate scene"), run: () => store.duplicateScene(scene.id) },
                        { label: pick(lang, "上移场景", "Move scene up"), run: () => store.moveScene(scene.id, -1) },
                        { label: pick(lang, "下移场景", "Move scene down"), run: () => store.moveScene(scene.id, 1) },
                        { label: pick(lang, "删除场景", "Delete scene"), danger: true, run: () => store.removeScene(scene.id) },
                      ],
                    });
                  }}
                >
                  <span className="clip-label">
                    {index + 1}. {scene.id} <em>{scene.kind}</em>
                  </span>
                  <span className="clip-sub mono">{duration}f</span>
                  <span
                    className="clip-handle clip-handle-right"
                    title={pick(lang, "拖拽调整场景时长", "Drag to resize scene")}
                    onPointerDown={(e) => beginSceneResize(e, scene.id, scene.range.end - scene.range.start)}
                  />
                </div>
              );
            })}
          </TimelineRow>

          {/* Focus ranges of the active scene */}
          <TimelineRow label={pick(lang, "Focus 状态", "Focus states")} width={totalWidth}>
            {activeScene?.focusRanges.map((range, index) => {
              const color = range.state === "active" ? "var(--accent)" : range.state === "context" ? "var(--muted)" : "var(--ok)";
              return (
                <div
                  key={`${range.elementId}-${index}`}
                  className={`tl-clip clip-focus focus-${range.state}`}
                  style={{ left: range.range.start * ppf, width: Math.max(4, (range.range.end - range.range.start) * ppf), borderColor: color }}
                  title={`${range.elementId} · ${range.state} · [${range.range.start}, ${range.range.end})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    store.selectElement(range.elementId);
                    store.seekTo(range.range.start);
                  }}
                >
                  <span className="clip-label">{range.elementId}</span>
                </div>
              );
            })}
          </TimelineRow>

          {/* Object visibility rows for the active scene */}
          {sceneObjects.map((element) => {
            const ranges = (activeScene?.focusRanges ?? []).filter((r) => r.elementId === element.id);
            const selected = player.selection.elementId === element.id;
            return (
              <TimelineRow
                key={`obj-${element.id}`}
                label={
                  <button
                    type="button"
                    className={`tl-obj-label ${selected ? "is-selected" : ""} ${isHidden(element.id) ? "is-hidden" : ""}`}
                    onClick={() => store.selectElement(element.id)}
                    title={`${element.id} · ${element.type}`}
                  >
                    {element.id}
                  </button>
                }
                width={totalWidth}
                muted={isHidden(element.id)}
              >
                {ranges.map((range, index) => (
                  <div
                    key={index}
                    className={`tl-clip clip-vis focus-${range.state} ${selected ? "is-selected" : ""}`}
                    style={{ left: range.range.start * ppf, width: Math.max(3, (range.range.end - range.range.start) * ppf) }}
                    title={`${element.id} · ${range.state} · [${range.range.start}, ${range.range.end})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      store.selectElement(element.id);
                    }}
                  />
                ))}
              </TimelineRow>
            );
          })}

          {/* Actions */}
          <TimelineRow label={pick(lang, "动作 / 关键帧", "Actions / keys")} width={totalWidth}>
            {sceneActions.map((entry) => {
              const action = entry.action;
              const isDraggingThis = dragAction?.actionId === action.id;
              const startGlobal = sceneStart + (isDraggingThis ? dragAction.previewAt : action.atFrame);
              const duration = isDraggingThis ? dragAction.previewDur : action.durationFrames;
              const width = duration > 0 ? Math.max(10, duration * ppf) : 14;
              const selected = player.selection.actionId === action.id;
              const canResize = actionHasDuration(action.kind);
              return (
                <div
                  key={action.id}
                  className={`tl-clip clip-action kind-${action.kind} ${selected ? "is-selected" : ""} ${isDraggingThis && dragAction.invalid ? "is-invalid" : ""} ${duration > 0 ? "" : "is-key"}`}
                  data-action-id={action.id}
                  data-action-kind={action.kind}
                  data-at-frame={isDraggingThis ? dragAction.previewAt : action.atFrame}
                  data-duration={duration}
                  style={{ left: startGlobal * ppf, width }}
                  title={`${actionLabel(action)} · ${action.id} · atFrame ${action.atFrame}${action.durationFrames > 0 ? ` +${action.durationFrames}f` : " (instant)"} · ${action.easing}${isDraggingThis && dragAction.reason ? ` · ${dragAction.reason}` : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    store.selectAction(action.id, specScene?.id ?? null);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    store.seekTo(sceneStart + action.atFrame);
                  }}
                  onPointerDown={(e) => {
                    if ((e.target as HTMLElement).dataset.handle === "resize") return;
                    beginActionDrag(e, action.id, "move");
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      items: [
                        { label: pick(lang, "在检查器中选中", "Select in Inspector"), run: () => store.selectAction(action.id, specScene?.id ?? null) },
                        { label: pick(lang, "跳到动作开始", "Go to action start"), run: () => store.seekTo(sceneStart + action.atFrame) },
                        { label: pick(lang, "删除动作", "Delete action"), danger: true, run: () => store.removeAction(action.id) },
                      ],
                    });
                  }}
                >
                  <span className="clip-label">{duration > 0 ? `${actionLabel(action)}${width > 70 ? ` · ${action.id}` : ""}` : "◆"}</span>
                  {canResize && duration > 0 ? (
                    <span className="clip-handle clip-handle-right" data-handle="resize" title={pick(lang, "拖拽调整时长", "Drag to resize duration")} onPointerDown={(e) => beginActionDrag(e, action.id, "resize")} />
                  ) : null}
                </div>
              );
            })}
          </TimelineRow>

          {/* Camera keyframes */}
          <TimelineRow label={pick(lang, "镜头", "Camera")} width={totalWidth}>
            {activeScene?.camera.map((keyframe, index) => (
              <button
                key={`cam-${index}`}
                type="button"
                className="tl-key diamond"
                style={{ left: keyframe.frame * ppf }}
                title={`camera keyframe @${keyframe.frame} · viewport ${Math.round(keyframe.viewport.w)}×${Math.round(keyframe.viewport.h)}`}
                onClick={(e) => {
                  e.stopPropagation();
                  store.seekTo(keyframe.frame);
                }}
              >
                ◆
              </button>
            ))}
          </TimelineRow>

          {/* Captions */}
          <TimelineRow label={pick(lang, "字幕 / 旁白", "Captions")} width={totalWidth}>
            {timeline.captions.map((caption) => (
              <div
                key={caption.id}
                className="tl-clip clip-caption"
                style={{ left: caption.range.start * ppf, width: Math.max(6, (caption.range.end - caption.range.start) * ppf) }}
                title={`${caption.id} · [${caption.range.start}, ${caption.range.end}) · ${caption.text}`}
                onClick={(e) => {
                  e.stopPropagation();
                  store.seekTo(caption.range.start);
                }}
              >
                <span className="clip-label">{caption.text}</span>
              </div>
            ))}
          </TimelineRow>

          {/* Audio */}
          {(["music", "voice", "sfx"] as const).map((kind) => (
            <TimelineRow
              key={kind}
              label={kind === "music" ? pick(lang, "音乐", "Music") : kind === "voice" ? pick(lang, "旁白", "Voice") : pick(lang, "音效", "SFX")}
              width={totalWidth}
              muted={!timeline.audio.some((event) => event.kind === kind)}
            >
              {timeline.audio
                .filter((event) => event.kind === kind)
                .map((event) => {
                  const peaks = waveformFor(event.assetId);
                  const width = Math.max(3, (event.range.end - event.range.start) * ppf);
                  return (
                    <div
                      key={event.id}
                      className={`tl-clip clip-audio audio-${kind}`}
                      style={{ left: event.range.start * ppf, width }}
                      title={`${event.id} · ${event.assetId} · [${event.range.start}, ${event.range.end}) · vol ${event.volume}${event.ducked ? " (ducked)" : ""}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        store.seekTo(event.range.start);
                      }}
                    >
                      {peaks.length > 0 ? (
                        <svg className="waveform" viewBox={`0 0 ${peaks.length} 24`} preserveAspectRatio="none" aria-hidden="true">
                          {peaks.map((peak, index) => (
                            <rect key={index} x={index + 0.15} y={12 - peak * 11} width={0.7} height={Math.max(0.6, peak * 22)} />
                          ))}
                        </svg>
                      ) : kind !== "sfx" ? (
                        <span className="clip-label">{event.assetId}</span>
                      ) : null}
                    </div>
                  );
                })}
            </TimelineRow>
          ))}

          {/* Beats */}
          <TimelineRow label={pick(lang, "节拍", "Beats")} width={totalWidth}>
            {timeline.beatFrames.map((beat, index) => (
              <div
                key={`beat-${index}`}
                className={`tl-beat ${index % 4 === 0 ? "is-bar" : ""}`}
                style={{ left: beat * ppf }}
                title={`beat ${index} · ${formatFrameTime(beat, fps)} (${timeline.bpm} BPM)`}
              />
            ))}
          </TimelineRow>

          {/* Playhead */}
          <div className="tl-playhead" data-testid="tl-playhead" data-frame={player.playhead} style={{ left: LABEL_WIDTH + player.playhead * ppf }} aria-hidden="true">
            <span className="tl-playhead-cap" />
            <span className="tl-playhead-line" />
          </div>
        </div>
      </div>

      {contextMenu ? (
        <div className="context-menu" style={{ left: contextMenu.x, top: contextMenu.y }} role="menu" onPointerDown={(e) => e.stopPropagation()}>
          {contextMenu.items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={`context-item ${item.danger ? "is-danger" : ""}`}
              onClick={() => {
                setContextMenu(null);
                item.run();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function TimelineRow({
  label,
  width,
  children,
  muted,
}: {
  label: React.ReactNode;
  width: number;
  children?: React.ReactNode;
  muted?: boolean;
}) {
  return (
    <div className={`tl-row ${muted ? "is-muted" : ""}`}>
      <div className="tl-label" title={typeof label === "string" ? label : undefined}>
        {label}
      </div>
      <div className="tl-lane" style={{ width }}>
        {children}
      </div>
    </div>
  );
}
