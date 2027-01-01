import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Timeline, CameraKeyframe } from "../../../src/compiler/timeline";
import { actionHasDuration, actionLabel, actionTargetId, formatFrameTime } from "../model";
import { pick } from "../i18n";
import { shallowEqual, useStudioSelector, useStudioStore } from "../useStudio";
import type { TrackKey } from "../store";
import { splitPathDuration } from "../../../src/compiler/camera";
import { clampLeftTrimDelta, snapSvgKeyDelta } from "../timelineMath";
import type { SvgElement } from "../../../src/schema/elements";
import type { SvgKeyframe, SvgTrack } from "../../../src/schema/svg";
import type { BezierPoints } from "../../../src/schema/common";
import { easeBezier } from "../../../src/compiler/bezier";
import { springProgress } from "../../../src/svg/evaluate";
import type { StudioStore } from "../store";

const CURVE_W = 240;
const CURVE_H = 104;
const CURVE_PAD = 12;
const CURVE_Y_MIN = -0.35;
const CURVE_Y_MAX = 1.35;

const CURVE_PRESETS = {
  linear: [0, 0, 1, 1] as BezierPoints,
  easeInOut: [0.42, 0, 0.58, 1] as BezierPoints,
  easeOut: [0.33, 1, 0.68, 1] as BezierPoints,
} satisfies Record<string, BezierPoints>;

const CURVE_BY_EASING = (easing: string): BezierPoints => CURVE_PRESETS[easing as keyof typeof CURVE_PRESETS] ?? CURVE_PRESETS.easeInOut;

let curveClipboard: { bezier?: BezierPoints; spring?: SvgKeyframe["spring"] } | null = null;

interface SvgCurveTarget {
  track: SvgTrack;
  keyframe: SvgKeyframe;
  previousFrame: number | null;
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function CurveNumberField({
  label,
  value,
  min,
  max,
  testId,
  onPreview,
  onCommit,
}: {
  label: string;
  value: number | null;
  min: number;
  max: number;
  testId: string;
  onPreview: (value: number | null) => void;
  onCommit: (value: number | null) => void;
}) {
  const [draft, setDraft] = useState(value === null ? "" : String(Number(value.toFixed(3))));
  useEffect(() => setDraft(value === null ? "" : String(Number(value.toFixed(3)))), [value]);
  const parse = (raw: string): number | null => {
    if (!raw.trim()) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : null;
  };
  return (
    <label className="tl-curve-num" title={`${label} (${min}..${max})`}>
      <span>{label}</span>
      <input
        type="number"
        step={0.01}
        min={min}
        max={max}
        value={draft}
        data-testid={testId}
        placeholder="mixed"
        onChange={(event) => {
          setDraft(event.target.value);
          onPreview(parse(event.target.value));
        }}
        onBlur={() => onCommit(parse(draft))}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            (event.target as HTMLInputElement).blur();
          }
          if (event.key === "Escape") setDraft(value === null ? "" : String(value));
        }}
      />
    </label>
  );
}

/** Timeline lane that edits one or more SVG keyframes' easing/spring through one command. */
function SvgCurveLane({
  store,
  targets,
  fps,
  lang,
}: {
  store: StudioStore;
  targets: SvgCurveTarget[];
  fps: number;
  lang: "zh" | "en";
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ handle: 1 | 2; points: BezierPoints } | null>(null);
  const latestRef = useRef<BezierPoints | null>(null);
  const [preview, setPreview] = useState<BezierPoints | null>(null);
  const [springDraft, setSpringDraft] = useState<SvgKeyframe["spring"] | null | undefined>(undefined);
  const first = targets[0]!;
  const count = targets.length;
  const firstBase = first.keyframe.easingBezier ?? CURVE_BY_EASING(first.keyframe.easing);
  const mixedBezier = targets.some((target) => !sameJson(target.keyframe.easingBezier ?? CURVE_BY_EASING(target.keyframe.easing), firstBase));
  const firstSpring = first.keyframe.spring;
  const mixedSpring = targets.some((target) => !sameJson(target.keyframe.spring, firstSpring));
  const spring = springDraft === undefined ? (mixedSpring ? null : firstSpring) : springDraft;
  const points = preview ?? (mixedBezier ? firstBase : firstBase);
  const shownSpring = spring !== undefined && spring !== null ? spring : null;

  const patchAll = (patch: Partial<SvgKeyframe>) => {
    setPreview(null);
    setSpringDraft(undefined);
    latestRef.current = null;
    store.updateSvgKeyframes(targets.map((target) => ({ trackId: target.track.id, frame: target.keyframe.frame, patch })));
  };

  const commitBezier = (next: BezierPoints) => patchAll({ easingBezier: next, spring: undefined });
  const commitSpring = (next: NonNullable<SvgKeyframe["spring"]>) => {
    setPreview(null);
    latestRef.current = null;
    store.updateSvgKeyframes(
      targets.map((target) => ({ trackId: target.track.id, frame: target.keyframe.frame, patch: { spring: next } })),
    );
  };

  const curvePoints = useMemo(() => {
    const coords: string[] = [];
    if (shownSpring) {
      const span = Math.max(1, first.keyframe.frame - (first.previousFrame ?? 0));
      for (let index = 0; index <= 40; index += 1) {
        const p = index / 40;
        coords.push(`${curveX(p)},${curveY(springProgress(p * span, fps, shownSpring))}`);
      }
    } else {
      const pointsForCurve = mixedBezier ? firstBase : points;
      for (let index = 0; index <= 40; index += 1) {
        const p = index / 40;
        coords.push(`${curveX(p)},${curveY(easeBezier(p, pointsForCurve))}`);
      }
    }
    return coords.join(" ");
  }, [shownSpring, first.keyframe.frame, first.previousFrame, fps, points, mixedBezier, firstBase]);

  const updateFromPointer = (event: React.PointerEvent<SVGCircleElement>) => {
    const drag = dragRef.current;
    const svg = svgRef.current;
    if (!drag || !svg) return;
    const rect = svg.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left - CURVE_PAD) / (CURVE_W - CURVE_PAD * 2)));
    const value = CURVE_Y_MIN + (1 - Math.min(1, Math.max(0, (event.clientY - rect.top - CURVE_PAD) / (CURVE_H - CURVE_PAD * 2))) * (CURVE_Y_MAX - CURVE_Y_MIN));
    const next = [...drag.points] as BezierPoints;
    next[drag.handle === 1 ? 0 : 2] = x;
    next[drag.handle === 1 ? 1 : 3] = Math.min(3, Math.max(-2, value));
    latestRef.current = next;
    setPreview(next);
  };

  const setPointComponent = (index: 0 | 1 | 2 | 3, value: number | null) => {
    if (value === null) {
      setPreview(null);
      return;
    }
    const next = [...(preview ?? points)] as BezierPoints;
    next[index] = value;
    setPreview(next);
  };

  const meta = (() => {
    const prefix = count > 1 ? `${count} keys · ` : "";
    const targetsLabel = count > 1
      ? `${first.track.targetId}.${first.track.property}`
      : `${first.track.targetId}.${first.track.property}[${first.keyframe.frame}]`;
    if (shownSpring) return `${prefix}${targetsLabel} · f${first.keyframe.frame} · spring ${shownSpring.stiffness}/${shownSpring.damping}/${shownSpring.mass}`;
    if (mixedSpring) return `${prefix}${targetsLabel} · f${first.keyframe.frame} · mixed spring`;
    if (mixedBezier) return `${prefix}${targetsLabel} · f${first.keyframe.frame} · mixed bezier (edit to apply to all)`;
    return `${prefix}${targetsLabel} · f${first.keyframe.frame} · ${first.keyframe.easing}${first.keyframe.easingBezier ? " · custom" : " (default)"}`;
  })();

  return (
    <div className="tl-svg-curve-wrap">
      <svg ref={svgRef} className="tl-svg-curve" data-testid="tl-svg-curve" width={CURVE_W} height={CURVE_H} viewBox={`0 0 ${CURVE_W} ${CURVE_H}`}>
        <rect x={0} y={0} width={CURVE_W} height={CURVE_H} fill="rgba(6,20,23,0.55)" />
        {[0.25, 0.5, 0.75].map((p) => (
          <line key={`v${p}`} x1={curveX(p)} y1={CURVE_PAD} x2={curveX(p)} y2={CURVE_H - CURVE_PAD} stroke="rgba(142,230,198,0.18)" strokeWidth={1} />
        ))}
        {[0.25, 0.5, 0.75].map((p) => (
          <line key={`h${p}`} x1={CURVE_PAD} y1={curveY(p)} x2={CURVE_W - CURVE_PAD} y2={curveY(p)} stroke="rgba(142,230,198,0.18)" strokeWidth={1} />
        ))}
        <line x1={curveX(0)} y1={curveY(0)} x2={curveX(1)} y2={curveY(1)} stroke="rgba(255,255,255,0.2)" strokeDasharray="3 4" strokeWidth={1} />
        <polyline
          points={curvePoints}
          fill="none"
          stroke="#ffd166"
          strokeWidth={2}
          strokeDasharray={mixedBezier && !shownSpring ? "4 3" : undefined}
          opacity={mixedBezier && !shownSpring ? 0.75 : 1}
        />
        {shownSpring ? (
          <text x={CURVE_W - CURVE_PAD} y={CURVE_PAD + 12} textAnchor="end" fill="#8ee6c6" fontSize={10}>
            spring {shownSpring.stiffness}/{shownSpring.damping}/{shownSpring.mass}
          </text>
        ) : mixedBezier ? (
          <text x={CURVE_W - CURVE_PAD} y={CURVE_PAD + 12} textAnchor="end" fill="#ef476f" fontSize={10}>
            mixed · first shown
          </text>
        ) : (
          <>
            {([
              { handle: 1 as const, x: curveX(points[0]), y: curveY(points[1]) },
              { handle: 2 as const, x: curveX(points[2]), y: curveY(points[3]) },
            ]).map((entry) => (
              <circle
                key={`handle-${entry.handle}`}
                data-curve-handle={entry.handle}
                cx={entry.x}
                cy={entry.y}
                r={6}
                fill="#ffd166"
                stroke="#061417"
                strokeWidth={1.5}
                style={{ cursor: "move", touchAction: "none" }}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.stopPropagation();
                  event.preventDefault();
                  (event.currentTarget as SVGCircleElement).setPointerCapture(event.pointerId);
                  dragRef.current = { handle: entry.handle, points: [...points] as BezierPoints };
                }}
                onPointerMove={(event) => {
                  if (dragRef.current) updateFromPointer(event);
                }}
                onPointerUp={() => {
                  const next = latestRef.current;
                  dragRef.current = null;
                  if (next) commitBezier(next);
                }}
                onPointerCancel={() => {
                  dragRef.current = null;
                  setPreview(null);
                  latestRef.current = null;
                }}
              />
            ))}
            <line x1={curveX(0)} y1={curveY(0)} x2={curveX(points[0])} y2={curveY(points[1])} stroke="#ffd166" strokeWidth={1} opacity={0.5} />
            <line x1={curveX(1)} y1={curveY(1)} x2={curveX(points[2])} y2={curveY(points[3])} stroke="#ffd166" strokeWidth={1} opacity={0.5} />
          </>
        )}
      </svg>
      <div className="tl-svg-curve-side">
        <span className="tl-svg-curve-meta mono" data-testid="tl-svg-curve-meta">
          {meta}
        </span>
        <div className="row gap wrap">
          {(Object.keys(CURVE_PRESETS) as string[]).map((name) => (
            <button
              key={name}
              type="button"
              className="btn btn-tiny"
              data-testid={`tl-svg-curve-${name.toLowerCase()}`}
              onClick={() => commitBezier(CURVE_PRESETS[name as keyof typeof CURVE_PRESETS])}
            >
              {name}
            </button>
          ))}
          <button type="button" className="btn btn-tiny" data-testid="tl-svg-curve-reset" onClick={() => patchAll({ easingBezier: undefined, spring: undefined })}>
            {pick(lang, "重置", "Reset")}
          </button>
          <button
            type="button"
            className="btn btn-tiny"
            data-testid="tl-svg-curve-copy"
            disabled={mixedBezier || mixedSpring}
            onClick={() => {
              curveClipboard = { bezier: points, spring: shownSpring ?? undefined };
            }}
          >
            {pick(lang, "复制曲线", "Copy")}
          </button>
          <button
            type="button"
            className="btn btn-tiny"
            data-testid="tl-svg-curve-paste"
            disabled={!curveClipboard}
            onClick={() => {
              if (!curveClipboard) return;
              patchAll({ easingBezier: curveClipboard.bezier, spring: curveClipboard.spring });
            }}
          >
            {pick(lang, "粘贴曲线", "Paste")}
          </button>
          {shownSpring ? (
            <button type="button" className="btn btn-tiny" data-testid="tl-svg-curve-unspring" onClick={() => commitBezier(CURVE_PRESETS.easeInOut)}>
              {pick(lang, "改用贝塞尔", "Use bezier")}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-tiny"
              data-testid="tl-svg-curve-spring-toggle"
              onClick={() => commitSpring(shownSpring ?? { stiffness: 170, damping: 26, mass: 1 })}
            >
              {pick(lang, "弹簧", "Spring")}
            </button>
          )}
        </div>
        {spring === null ? (
          <span className="tl-svg-curve-mixed" data-testid="tl-svg-curve-spring-mixed">{pick(lang, "弹簧参数混合", "mixed spring params")}</span>
        ) : null}
        {shownSpring ? (
          <div className="row gap wrap tl-curve-spring">
            {(["stiffness", "damping", "mass"] as const).map((key) => (
              <CurveNumberField
                key={key}
                label={key}
                value={shownSpring[key]}
                min={key === "mass" ? 0.1 : 1}
                max={key === "mass" ? 20 : key === "stiffness" ? 1000 : 200}
                testId={`tl-svg-curve-${key}`}
                onPreview={(value) => setSpringDraft(value === null ? null : { ...shownSpring, [key]: value })}
                onCommit={(value) => {
                  if (value === null) return;
                  commitSpring({ ...shownSpring, [key]: value });
                }}
              />
            ))}
          </div>
        ) : mixedBezier || mixedSpring ? null : (
          <div className="row gap wrap tl-curve-nums">
            {(["x1", "y1", "x2", "y2"] as const).map((name, index) => (
              <CurveNumberField
                key={name}
                label={name}
                value={points[index] ?? 0}
                min={index % 2 === 0 ? 0 : -2}
                max={index % 2 === 0 ? 1 : 3}
                testId={`tl-svg-curve-${name}`}
                onPreview={(value) => setPointComponent(index as 0 | 1 | 2 | 3, value)}
                onCommit={(value) => {
                  if (value === null) return;
                  const next = [...(preview ?? points)] as BezierPoints;
                  next[index as 0 | 1 | 2 | 3] = value;
                  commitBezier(next);
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
function curveX(p: number): number {
  return CURVE_PAD + p * (CURVE_W - CURVE_PAD * 2);
}

function curveY(value: number): number {
  const norm = (value - CURVE_Y_MIN) / (CURVE_Y_MAX - CURVE_Y_MIN);
  return CURVE_PAD + (1 - norm) * (CURVE_H - CURVE_PAD * 2);
}

interface SvgKeyDrag {
  startX: number;
  delta: number;
  primaryGlobal: number;
  items: { trackId: string; frame: number }[];
}

const LABEL_WIDTH = 132;

type ClipDragMode = "move" | "resize-left" | "resize-right" | "audio-trim-left" | "audio-trim-right";

type DragState =
  | { kind: "playhead" }
  | { kind: "scene"; sceneId: string; startX: number; baseDuration: number; min: number; max: number; preview: number }
  | {
      kind: "action";
      mode: ClipDragMode;
      sceneId: string;
      actionId: string;
      startX: number;
      baseAt: number;
      baseDur: number;
      previewAt: number;
      previewDur: number;
      /** All action ids that should move together (primary + shift-selected). */
      selectedActionIds: string[];
      invalid: boolean;
      reason: string | null;
    }
  | {
      kind: "camera";
      mode: "start" | "end" | "step";
      sceneId: string;
      actionId: string;
      startX: number;
      baseAt: number;
      baseDur: number;
      previewAt: number;
      previewDur: number;
      stepIndex?: number;
      baseSteps?: number[];
      previewSteps?: number[];
      selectedActionIds: string[];
      invalid: boolean;
      reason: string | null;
    }
  | {
      kind: "narration";
      mode: "move" | "resize-left" | "resize-right";
      narrationId: string;
      startX: number;
      baseStart: number;
      baseEnd: number;
      baseSourceIn: number;
      previewStart: number;
      previewEnd: number;
      previewSourceIn: number;
      invalid: boolean;
      reason: string | null;
    }
  | {
      kind: "music";
      mode: "move" | "resize-left" | "resize-right";
      startX: number;
      baseStart: number;
      baseDuration: number;
      baseSourceIn: number;
      previewStart: number;
      previewDuration: number;
      previewSourceIn: number;
      invalid: boolean;
      reason: string | null;
    };

type MarqueeLane = "camera" | "actions" | "captions" | "sfx" | "svg";

interface MarqueeState {
  sceneId: string;
  lane: MarqueeLane;
  startFrame: number;
  currentFrame: number;
}

interface ContextMenuState {
  x: number;
  y: number;
  items: { label: string; danger?: boolean; run: () => void }[];
}

function TimelinePlayhead({
  scrollRef,
  ppf,
}: {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  ppf: number;
}) {
  const state = useStudioSelector(
    (s) => ({
      playhead: s.playhead,
      playing: s.playing,
      followPlayhead: s.followPlayhead,
      hasTimeline: Boolean(s.timeline),
    }),
    shallowEqual,
  );
  useEffect(() => {
    if (!state.hasTimeline || !state.playing || !state.followPlayhead) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    const x = state.playhead * ppf;
    const visible = scroller.clientWidth - LABEL_WIDTH;
    if (x < scroller.scrollLeft + 10 || x > scroller.scrollLeft + visible - 30) {
      scroller.scrollLeft = Math.max(0, x - visible * 0.25);
    }
  }, [state.playhead, state.playing, state.followPlayhead, state.hasTimeline, ppf, scrollRef]);
  return (
    <div
      className="tl-playhead"
      data-testid="tl-playhead"
      data-frame={state.playhead}
      style={{ left: LABEL_WIDTH + state.playhead * ppf }}
      aria-hidden="true"
    >
      <span className="tl-playhead-cap" />
      <span className="tl-playhead-line" />
    </div>
  );
}

function SplitCaptionButton({
  sceneStart,
  atFrame,
  durationFrames,
  lang,
}: {
  sceneStart: number;
  atFrame: number;
  durationFrames: number;
  lang: "zh" | "en";
}) {
  const store = useStudioStore();
  const canSplit = useStudioSelector((s) => {
    const local = s.playhead - sceneStart;
    return local > atFrame && local < atFrame + durationFrames;
  });
  if (!canSplit) return null;
  return (
    <button
      type="button"
      className="tool-btn text"
      onClick={() => store.splitSelectedCaptionAtPlayhead()}
      title={pick(lang, "在播放头切分字幕", "Split caption at playhead")}
      data-testid="split-caption"
    >
      {pick(lang, "切分字幕", "Split caption")}
    </button>
  );
}

export function TimelineView() {
  const store = useStudioStore();
  const player = useStudioSelector((state) => ({
    lang: state.lang,
    timeline: state.timeline,
    spec: state.spec,
    selection: state.selection,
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
    trackLocks: state.trackLocks,
    trackHidden: state.trackHidden,
    selectedSvgKeys: state.selectedSvgKeys,
    expandedSvgNodes: state.expandedSvgNodes,
  }), shallowEqual);
  const lang = player.lang;
  const timeline = player.timeline;
  const spec = player.spec;
  const ppf = player.pxPerFrame;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const rulerLaneRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<DragState | null>(null);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [svgKeyDrag, setSvgKeyDrag] = useState<SvgKeyDrag | null>(null);
  const [svgTreeOpen, setSvgTreeOpen] = useState(false);
  const [svgTrackFilter, setSvgTrackFilter] = useState("");
  const [timelineScrollTop, setTimelineScrollTop] = useState(0);
  const [svgBlockTop, setSvgBlockTop] = useState(0);
  const svgTrackBlockRef = useRef<HTMLDivElement | null>(null);
  const svgKeyDragRef = useRef<SvgKeyDrag | null>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = dragging;

  useLayoutEffect(() => {
    const block = svgTrackBlockRef.current;
    const scroller = scrollRef.current;
    if (!block || !scroller) return;
    const top = block.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    setSvgBlockTop((current) => (Math.abs(current - top) > 1 ? top : current));
  }, [timelineScrollTop, svgTreeOpen, player.expandedSvgNodes, player.selection.elementId]);

  const totalWidth = timeline ? Math.max(200, timeline.durationInFrames * ppf) : 0;

  // Playhead auto-follow is isolated inside <TimelinePlayhead /> to avoid 30fps timeline re-renders.

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = svgKeyDragRef.current;
      if (!drag) return;
      const rawDelta = (event.clientX - drag.startX) / ppf;
      const delta = snapSvgKeyDelta(rawDelta, drag.primaryGlobal, timeline?.beatFrames ?? [], player.snapEnabled);
      const next = { ...drag, delta };
      svgKeyDragRef.current = next;
      setSvgKeyDrag(next);
    };
    const onUp = () => {
      const drag = svgKeyDragRef.current;
      if (!drag) return;
      svgKeyDragRef.current = null;
      setSvgKeyDrag(null);
      if (drag.delta !== 0) store.moveSelectedSvgKeys(drag.delta);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [ppf, store, player.snapEnabled, timeline]);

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
    ? activeScene.elements.filter((e) => (e.type === "svg" || !e.bleed) && e.type !== "flow" && e.type !== "annotation")
    : [];
  const sceneActions = activeScene?.actions ?? [];
  const specScene = spec.scenes.find((sc) => sc.id === activeScene?.id) ?? null;
  const selectedSvgElement = specScene?.elements.find(
    (element): element is SvgElement => element.type === "svg" && element.id === player.selection.elementId,
  ) ?? null;
  const svgCurveTarget = (() => {
    if (!selectedSvgElement || player.selectedSvgKeys.length === 0) return null;
    const targets: SvgCurveTarget[] = [];
    for (const selection of player.selectedSvgKeys) {
      const track = selectedSvgElement.tracks.find((item) => item.id === selection.trackId);
      const keyframe = track?.keyframes.find((key) => key.frame === selection.frame);
      if (!track || !keyframe) continue;
      const previous = [...track.keyframes].filter((key) => key.frame < keyframe.frame).sort((a, b) => b.frame - a.frame)[0] ?? null;
      targets.push({ track, keyframe, previousFrame: previous ? previous.frame : null });
    }
    return targets.length > 0 ? targets : null;
  })();
  const svgVisibleTracks = selectedSvgElement
    ? selectedSvgElement.tracks.filter((track) => {
        const query = svgTrackFilter.trim().toLowerCase();
        if (!query) return true;
        return `${track.targetId}.${track.property}`.toLowerCase().includes(query);
      })
    : [];
  const SVG_TRACK_ROW_HEIGHT = 28;
  const SVG_VIRTUAL_LIMIT = 30;
  const SVG_VIRTUAL_OVERSCAN = 80;
  const svgVirtualized = svgVisibleTracks.length > SVG_VIRTUAL_LIMIT;
  const svgWindowStart = svgVirtualized
    ? Math.max(0, Math.floor((timelineScrollTop - svgBlockTop) / SVG_TRACK_ROW_HEIGHT) - 8)
    : 0;
  const svgWindowEnd = svgVirtualized
    ? Math.min(svgVisibleTracks.length, svgWindowStart + SVG_VIRTUAL_OVERSCAN)
    : svgVisibleTracks.length;

  const renderSvgNodeRows = (nodes: SvgElement["nodes"], depth = 0): React.ReactNode[] =>
    nodes.flatMap((node) => {
      const expanded = player.expandedSvgNodes[node.id] ?? false;
      const selected = player.selection.svgNodeIds?.includes(node.id) ?? node.id === player.selection.svgNodeId;
      return [
        <TimelineRow
          key={`svg-tree-${node.id}`}
          label={
            <div className="tl-svg-tree-label" style={{ paddingLeft: depth * 10 }}>
              {node.children.length > 0 ? (
                <button
                  type="button"
                  className="tl-svg-tree-toggle"
                  data-testid={`tl-svg-tree-toggle-${node.id}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    store.toggleSvgNodeExpanded(node.id);
                  }}
                >
                  {expanded ? "▾" : "▸"}
                </button>
              ) : (
                <span className="tl-svg-tree-toggle muted">·</span>
              )}
              <button
                type="button"
                className={`tl-obj-label tl-svg-tree-node ${selected ? "is-selected" : ""}`}
                data-testid={`tl-svg-tree-node-${node.id}`}
                onClick={() => store.selectSvgNode(node.id)}
                title={`${node.id} · ${node.type}${node.name ? ` · ${node.name}` : ""}`}
              >
                {node.id}
              </button>
            </div>
          }
          width={totalWidth}
        >
          <span className="tl-svg-tree-meta mono">{node.type}{node.hidden ? " · hidden" : ""}</span>
        </TimelineRow>,
        ...(expanded ? renderSvgNodeRows(node.children, depth + 1) : []),
      ];
    });
  const sceneStart = activeScene?.range.start ?? 0;
  const findActionWithScene = (actionId: string): { sceneId: string; sceneStart: number; scene: (typeof spec.scenes)[number]; action: import("../../../src/schema/actions").Action } | null => {
    for (const scene of spec.scenes) {
      const action = scene.actions.find((item) => item.id === actionId);
      if (!action) continue;
      const range = timeline.scenes.find((item) => item.id === scene.id)?.range;
      if (!range) continue;
      return { sceneId: scene.id, sceneStart: range.start, scene, action };
    }
    return null;
  };
  const selectedActionIds = player.selection.actionIds ?? (player.selection.actionId ? [player.selection.actionId] : []);
  const isActionSelected = (actionId: string) => selectedActionIds.includes(actionId);
  const trackKeyForKind = (kind: string): string =>
    kind === "camera" ? "camera" : kind === "caption" ? "captions" : kind === "audio" ? "audio" : "actions";
  const isTrackLocked = (track: string): boolean => Boolean(player.trackLocks.actions || player.trackLocks[track]);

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
    dragRef.current = state;
    setDragging(state);
    const move = (e: PointerEvent) => {
      const rawFrames = baseDuration + Math.round((e.clientX - state.startX) / ppf);
      const snapped = e.altKey ? rawFrames : snapGlobalFrame(rawFrames, timeline, store.state.playhead);
      const next = Math.max(min, Math.min(max, Math.round(snapped)));
      const cur = dragRef.current;
      if (cur && cur.kind === "scene") {
        const updated = { ...cur, preview: next };
        dragRef.current = updated;
        setDragging(updated);
      }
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

  const beginActionDrag = (ev: React.PointerEvent, actionId: string, mode: ClipDragMode, additive = false) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    const located = findActionWithScene(actionId);
    if (!located) return;
    const track = trackKeyForKind(located.action.kind);
    if (isTrackLocked(track)) {
      store.toast("warn", pick(player.lang, `轨道 ${track} 已锁定`, `Track ${track} is locked`));
      return;
    }
    store.pause();
    const action = located.action;
    if (additive) store.selectAction(actionId, located.sceneId, true);
    else if (!isActionSelected(actionId)) store.selectAction(actionId, located.sceneId, false);
    const selected = store
      .selectedActionIds()
      .filter((id) => located.scene.actions.some((item) => item.id === id));
    if (!selected.includes(actionId)) return;
    const state: DragState = {
      kind: "action",
      mode,
      sceneId: located.sceneId,
      actionId,
      startX: ev.clientX,
      baseAt: action.atFrame,
      baseDur: action.durationFrames,
      previewAt: action.atFrame,
      previewDur: action.durationFrames,
      selectedActionIds: selected,
      invalid: false,
      reason: null,
    };
    dragRef.current = state;
    setDragging(state);
    const sceneDur = located.scene.durationFrames;
    const ownerStart = located.sceneStart;
    const selectedSet = new Set(selected);
    const overlapWithOthers = (candidate: import("../../../src/schema/actions").Action): string | null => {
      const candidateTarget = actionTargetId(candidate);
      const aStart = candidate.atFrame;
      const aEnd = candidate.atFrame + Math.max(1, candidate.durationFrames);
      for (const other of located.scene.actions) {
        if (selectedSet.has(other.id) || other.id === candidate.id) continue;
        if (other.kind !== candidate.kind) continue;
        if (candidate.kind !== "camera" && actionTargetId(other) !== candidateTarget) continue;
        const bStart = other.atFrame;
        const bEnd = other.atFrame + Math.max(1, other.durationFrames);
        if (aStart < bEnd && bStart < aEnd) return other.id;
      }
      return null;
    };
    const move = (e: PointerEvent) => {
      const delta = Math.round((e.clientX - state.startX) / ppf);
      let at = state.baseAt;
      let dur = state.baseDur;
      if (mode === "move") {
        const rawGlobal = ownerStart + state.baseAt + delta;
        const snappedGlobal = e.altKey ? rawGlobal : snapGlobalFrame(rawGlobal, timeline, store.state.playhead);
        at = Math.round(snappedGlobal) - ownerStart;
        at = Math.max(0, Math.min(sceneDur - 1, at));
        if (at + dur > sceneDur) at = Math.max(0, sceneDur - dur);
      } else if (mode === "resize-left" || mode === "audio-trim-left") {
        const rawGlobal = ownerStart + state.baseAt + delta;
        const snappedGlobal = e.altKey ? rawGlobal : snapGlobalFrame(rawGlobal, timeline, store.state.playhead);
        at = Math.round(snappedGlobal) - ownerStart;
        at = Math.max(0, Math.min(state.baseAt + state.baseDur - 1, at));
        dur = state.baseAt + state.baseDur - at;
      } else {
        const rawEnd = ownerStart + state.baseAt + state.baseDur + delta;
        const snappedEnd = e.altKey ? rawEnd : snapGlobalFrame(rawEnd, timeline, store.state.playhead);
        dur = Math.round(snappedEnd) - ownerStart - state.baseAt;
      }
      const candidate = { ...action, atFrame: at, durationFrames: dur } as import("../../../src/schema/actions").Action;
      const minDuration = mode === "resize-right" ? 0 : 1;
      const overlap = overlapWithOthers(candidate);
      const tooShort = dur < minDuration;
      const outOfBounds = at < 0 || at >= sceneDur || at + Math.max(0, dur) > sceneDur;
      const cur = dragRef.current;
      if (cur && cur.kind === "action") {
        const updated = {
          ...cur,
          previewAt: at,
          previewDur: dur,
          invalid: Boolean(overlap) || tooShort || outOfBounds,
          reason: overlap ? `与 ${overlap} 重叠` : tooShort ? "最短为 1 帧" : outOfBounds ? "超出场景范围" : null,
        };
        dragRef.current = updated;
        setDragging(updated);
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
      if (cur.mode === "move") {
        if (cur.selectedActionIds.length > 1) {
          store.executeCommand({ type: "moveActions", actionIds: cur.selectedActionIds, frameDelta: cur.previewAt - cur.baseAt });
        } else {
          store.executeCommand({ type: "moveAction", sceneId: cur.sceneId, actionId: cur.actionId, atFrame: cur.previewAt, durationFrames: cur.previewDur });
        }
        return;
      }
      if (cur.mode === "audio-trim-left" || cur.mode === "audio-trim-right") {
        store.executeCommand({
          type: "trimAudioClip",
          sceneId: cur.sceneId,
          actionId: cur.actionId,
          edge: cur.mode === "audio-trim-left" ? "left" : "right",
          deltaFrames: cur.mode === "audio-trim-left" ? cur.previewAt - cur.baseAt : cur.previewDur - cur.baseDur,
        });
        return;
      }
      store.executeCommand({
        type: "updateAction",
        sceneId: cur.sceneId,
        actionId: cur.actionId,
        patch: { atFrame: cur.previewAt, durationFrames: cur.previewDur },
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const beginCameraDrag = (ev: React.PointerEvent, keyframe: CameraKeyframe, mode: "start" | "end" | "step", additive = false, stepIndex?: number) => {
    if (ev.button !== 0 || !keyframe.actionId) return;
    ev.stopPropagation();
    ev.preventDefault();
    const located = findActionWithScene(keyframe.actionId);
    if (!located || located.action.kind !== "camera") return;
    if (isTrackLocked("camera")) {
      store.toast("warn", pick(player.lang, "镜头轨道已锁定", "Camera track is locked"));
      return;
    }
    store.pause();
    if (additive) store.selectAction(keyframe.actionId, located.sceneId, true);
    else if (!isActionSelected(keyframe.actionId)) store.selectAction(keyframe.actionId, located.sceneId, false);
    const selected = store
      .selectedActionIds()
      .filter((id) => located.scene.actions.some((item) => item.id === id && item.kind === "camera"));
    if (!selected.includes(keyframe.actionId)) return;
    const steps = located.action.payload.path?.length ?? 0;
    const baseSteps =
      mode === "step"
        ? located.action.payload.pathStepFrames &&
          located.action.payload.pathStepFrames.length === steps &&
          located.action.payload.pathStepFrames.reduce((sum, value) => sum + value, 0) === located.action.durationFrames
          ? [...located.action.payload.pathStepFrames]
          : splitPathDuration(located.action.durationFrames, steps)
        : undefined;
    const state: DragState = {
      kind: "camera",
      mode,
      sceneId: located.sceneId,
      actionId: keyframe.actionId,
      startX: ev.clientX,
      baseAt: located.action.atFrame,
      baseDur: located.action.durationFrames,
      previewAt: located.action.atFrame,
      previewDur: located.action.durationFrames,
      stepIndex,
      baseSteps,
      previewSteps: baseSteps ? [...baseSteps] : undefined,
      selectedActionIds: selected,
      invalid: false,
      reason: null,
    };
    dragRef.current = state;
    setDragging(state);
    const sceneDur = located.scene.durationFrames;
    const ownerStart = located.sceneStart;
    const selectedSet = new Set(selected);
    const move = (e: PointerEvent) => {
      const delta = Math.round((e.clientX - state.startX) / ppf);
      if (mode === "step" && state.baseSteps && stepIndex !== undefined) {
        const stepsNow = [...state.baseSteps];
        const left = stepsNow[stepIndex] as number;
        const right = stepsNow[stepIndex + 1] as number;
        const shift = Math.max(1 - left, Math.min(right - 1, Math.round(delta)));
        stepsNow[stepIndex] = left + shift;
        stepsNow[stepIndex + 1] = right - shift;
        const cur = dragRef.current;
        if (cur && cur.kind === "camera") {
          const updated: DragState = {
            ...cur,
            previewSteps: stepsNow,
            invalid: false,
            reason: null,
          };
          dragRef.current = updated;
          setDragging(updated);
        }
        return;
      }
      let at = state.baseAt;
      let dur = state.baseDur;
      if (mode === "start") {
        const rawGlobal = ownerStart + state.baseAt + delta;
        const snapped = e.altKey ? rawGlobal : snapGlobalFrame(rawGlobal, timeline, store.state.playhead);
        at = Math.round(snapped) - ownerStart;
        at = Math.max(0, Math.min(sceneDur - Math.max(1, state.baseDur), at));
      } else {
        const rawEnd = ownerStart + state.baseAt + state.baseDur + delta;
        const snapped = e.altKey ? rawEnd : snapGlobalFrame(rawEnd, timeline, store.state.playhead);
        dur = Math.max(1, Math.min(sceneDur - state.baseAt, Math.round(snapped) - ownerStart - state.baseAt));
      }
      const outOfBounds = at < 0 || at >= sceneDur || at + Math.max(1, dur) > sceneDur;
      let overlapId: string | null = null;
      for (const other of located.scene.actions) {
        if (other.kind !== "camera" || selectedSet.has(other.id) || other.id === keyframe.actionId) continue;
        const aEnd = at + Math.max(1, dur);
        const bEnd = other.atFrame + Math.max(1, other.durationFrames);
        if (at < bEnd && other.atFrame < aEnd) overlapId = other.id;
      }
      const cur = dragRef.current;
      if (cur && cur.kind === "camera") {
        const updated = {
          ...cur,
          previewAt: at,
          previewDur: dur,
          invalid: Boolean(overlapId) || outOfBounds,
          reason: overlapId ? `与 ${overlapId} 重叠` : outOfBounds ? "超出场景范围" : null,
        };
        dragRef.current = updated;
        setDragging(updated);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const cur = dragRef.current;
      setDragging(null);
      if (!cur || cur.kind !== "camera") return;
      if (cur.invalid) {
        if (cur.reason) store.toast("warn", pick(player.lang, `未应用：${cur.reason}`, `Not applied: ${cur.reason}`));
        return;
      }
      if (cur.mode === "step") {
        if (!cur.previewSteps || !cur.baseSteps) return;
        if (cur.previewSteps.every((value, index) => value === cur.baseSteps?.[index])) return;
        const found = findActionWithScene(cur.actionId);
        if (!found || found.action.kind !== "camera") return;
        store.executeCommand({
          type: "updateAction",
          sceneId: cur.sceneId,
          actionId: cur.actionId,
          patch: { payload: { ...found.action.payload, pathStepFrames: cur.previewSteps } },
        });
        return;
      }
      if (cur.previewAt === cur.baseAt && cur.previewDur === cur.baseDur) return;
      if (cur.selectedActionIds.length > 1) {
        store.executeCommand({ type: "moveActions", actionIds: cur.selectedActionIds, frameDelta: cur.previewAt - cur.baseAt });
      } else {
        store.executeCommand({ type: "moveAction", sceneId: cur.sceneId, actionId: cur.actionId, atFrame: cur.previewAt, durationFrames: cur.previewDur });
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const beginCameraMarquee = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0 || !activeScene || !specScene) return;
    if (ev.target !== ev.currentTarget) return;
    ev.preventDefault();
    const startFrame = frameFromClientX(ev.clientX);
    setMarquee({ sceneId: activeScene.id, lane: "camera", startFrame, currentFrame: startFrame });
    const move = (e: PointerEvent) => {
      setMarquee((current) => (current ? { ...current, currentFrame: frameFromClientX(e.clientX) } : null));
    };
    const up = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const endFrame = frameFromClientX(e.clientX);
      const low = Math.min(startFrame, endFrame);
      const high = Math.max(startFrame, endFrame);
      const actionIds = new Set<string>();
      for (const keyframe of activeScene.camera) {
        if (!keyframe.actionId) continue;
        if (keyframe.frame >= low && keyframe.frame <= high) actionIds.add(keyframe.actionId);
      }
      if (high - low >= 2 && actionIds.size > 0) store.selectActions([...actionIds], activeScene.id);
      setMarquee(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const beginLaneMarquee = (lane: Exclude<MarqueeLane, "camera">, ev: React.PointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0 || !activeScene) return;
    if (ev.target !== ev.currentTarget) return;
    ev.preventDefault();
    const additive = ev.shiftKey;
    const startFrame = frameFromClientX(ev.clientX);
    setMarquee({ sceneId: activeScene.id, lane, startFrame, currentFrame: startFrame });
    const move = (e: PointerEvent) => {
      setMarquee((current) => (current ? { ...current, currentFrame: frameFromClientX(e.clientX) } : null));
    };
    const up = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const endFrame = frameFromClientX(e.clientX);
      const low = Math.min(startFrame, endFrame);
      const high = Math.max(startFrame, endFrame);
      const ids = new Set<string>();
      if (lane === "svg" && selectedSvgElement) {
        const items: { trackId: string; frame: number }[] = [];
        for (const track of selectedSvgElement.tracks) {
          for (const keyframe of track.keyframes) {
            const global = sceneStart + keyframe.frame;
            if (global >= low && global <= high) items.push({ trackId: track.id, frame: keyframe.frame });
          }
        }
        if (high - low >= 2) store.selectSvgKeys(items, additive);
        setMarquee(null);
        return;
      }
      for (const action of specScene?.actions ?? []) {
        const matches =
          lane === "actions" ? true : lane === "captions" ? action.kind === "caption" : action.kind === "audio";
        if (!matches) continue;
        const actionStart = sceneStart + action.atFrame;
        const actionEnd = actionStart + Math.max(1, action.durationFrames);
        if (actionStart <= high && actionEnd >= low) ids.add(action.id);
      }
      if (high - low >= 2) {
        if (ids.size > 0) store.selectActions([...ids], activeScene.id, additive);
        else if (!additive) store.selectActions([], activeScene.id);
      }
      setMarquee(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const marqueeBox = (state: MarqueeState) => ({
    left: Math.min(state.startFrame, state.currentFrame) * ppf,
    width: Math.max(2, Math.abs(state.currentFrame - state.startFrame) * ppf),
  });

  const isHidden = (elementId: string) => (player.editorHidden[player.selection.sceneId ?? ""] ?? []).includes(elementId);

  const framesToMs = (frame: number): number => Math.round((frame * 1000) / fpsMs);
  const fpsMs = timeline.fps || 30;

  const narrationRange = (narrationId: string | null | undefined): { start: number; end: number } | null => {
    if (!narrationId) return null;
    const item = spec.narration.find((entry) => entry.id === narrationId);
    if (!item) return null;
    return { start: Math.round((item.startMs / 1000) * fpsMs), end: Math.round((item.endMs / 1000) * fpsMs) };
  };

  const musicBase = (): { start: number; duration: number } | null => {
    if (!spec.music || !timeline) return null;
    const total = timeline.durationInFrames;
    const start = Math.max(0, Math.min(total - 1, spec.music.startFrame ?? 0));
    return { start, duration: Math.min(total - start, spec.music.durationFrames ?? total - start) };
  };

  const beginNarrationDrag = (
    ev: React.PointerEvent<HTMLElement>,
    narrationId: string,
    mode: "move" | "resize-left" | "resize-right",
  ) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const base = narrationRange(narrationId);
    if (!base || !timeline) return;
    const baseSourceIn = spec.narration.find((item) => item.id === narrationId)?.sourceInFrame ?? 0;
    const total = timeline.durationInFrames;
    const others = spec.narration
      .filter((item) => item.id !== narrationId)
      .map((item) => ({
        start: Math.round((item.startMs / 1000) * fpsMs),
        end: Math.round((item.endMs / 1000) * fpsMs),
      }));
    const state: DragState = {
      kind: "narration",
      mode,
      narrationId,
      startX: ev.clientX,
      baseStart: base.start,
      baseEnd: base.end,
      baseSourceIn,
      previewStart: base.start,
      previewEnd: base.end,
      previewSourceIn: baseSourceIn,
      invalid: false,
      reason: null,
    };
    dragRef.current = state;
    setDragging(state);
    store.pause();
    store.selectNarration(narrationId);
    const move = (e: PointerEvent) => {
      const delta = Math.round((e.clientX - state.startX) / ppf);
      let start = state.baseStart;
      let end = state.baseEnd;
      let sourceIn = state.baseSourceIn;
      if (mode === "move") {
        start += delta;
        end += delta;
      } else if (mode === "resize-left") {
        const applied = clampLeftTrimDelta(delta, {
          start: state.baseStart,
          sourceIn: state.baseSourceIn,
          duration: state.baseEnd - state.baseStart,
        });
        start += applied;
        sourceIn = state.baseSourceIn + applied;
      } else end += delta;
      start = Math.max(0, Math.min(total - 1, start));
      end = Math.max(1, Math.min(total, end));
      if (mode !== "resize-right") end = Math.max(start + 1, end);
      if (mode !== "resize-left") start = Math.min(end - 1, start);
      if (end - start < 1) {
        const curInvalid = { invalid: true, reason: "旁白至少 1 帧" };
        dragRef.current = { ...(dragRef.current as DragState), ...curInvalid } as DragState;
        setDragging((cur) => (cur && cur.kind === "narration" ? { ...cur, ...curInvalid } : cur));
        return;
      }
      let overlap: string | null = null;
      const clash = others.find((item) => start < item.end && item.start < end);
      if (clash) overlap = "与相邻旁白重叠";
      const updated: DragState = {
        ...(dragRef.current as Extract<DragState, { kind: "narration" }>),
        previewStart: start,
        previewEnd: end,
        previewSourceIn: sourceIn,
        invalid: Boolean(overlap),
        reason: overlap,
      };
      dragRef.current = updated;
      setDragging(updated);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const cur = dragRef.current;
      setDragging(null);
      if (!cur || cur.kind !== "narration") return;
      if (cur.invalid) {
        if (cur.reason) store.toast("warn", pick(player.lang, `未应用：${cur.reason}`, `Not applied: ${cur.reason}`));
        return;
      }
      if (cur.previewStart === cur.baseStart && cur.previewEnd === cur.baseEnd && cur.previewSourceIn === cur.baseSourceIn) return;
      store.updateNarration(cur.narrationId, {
        startMs: framesToMs(cur.previewStart),
        endMs: framesToMs(cur.previewEnd),
        ...(cur.mode === "resize-left" ? { sourceInFrame: Math.round(cur.previewSourceIn) } : {}),
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const beginMusicDrag = (ev: React.PointerEvent<HTMLElement>, mode: "move" | "resize-left" | "resize-right") => {
    if (ev.button !== 0 || !timeline) return;
    ev.preventDefault();
    ev.stopPropagation();
    const base = musicBase();
    if (!base) return;
    const baseSourceIn = spec.music?.sourceInFrame ?? 0;
    const total = timeline.durationInFrames;
    const state: DragState = {
      kind: "music",
      mode,
      startX: ev.clientX,
      baseStart: base.start,
      baseDuration: base.duration,
      baseSourceIn,
      previewStart: base.start,
      previewDuration: base.duration,
      previewSourceIn: baseSourceIn,
      invalid: false,
      reason: null,
    };
    dragRef.current = state;
    setDragging(state);
    store.pause();
    store.selectMusic();
    const move = (e: PointerEvent) => {
      const delta = Math.round((e.clientX - state.startX) / ppf);
      let start = state.baseStart;
      let duration = state.baseDuration;
      let sourceIn = state.baseSourceIn;
      if (mode === "move") start += delta;
      else if (mode === "resize-left") {
        const applied = clampLeftTrimDelta(delta, {
          start: state.baseStart,
          sourceIn: state.baseSourceIn,
          duration: state.baseDuration,
        });
        start += applied;
        duration -= applied;
        sourceIn = state.baseSourceIn + applied;
      } else duration += delta;
      start = Math.max(0, Math.min(total - 1, start));
      duration = Math.max(1, Math.min(total - start, duration));
      const updated: DragState = {
        ...(dragRef.current as Extract<DragState, { kind: "music" }>),
        previewStart: start,
        previewDuration: duration,
        previewSourceIn: sourceIn,
      };
      dragRef.current = updated;
      setDragging(updated);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const cur = dragRef.current;
      setDragging(null);
      if (!cur || cur.kind !== "music") return;
      if (cur.previewStart === cur.baseStart && cur.previewDuration === cur.baseDuration && cur.previewSourceIn === cur.baseSourceIn) return;
      store.updateMusic({
        startFrame: cur.previewStart,
        durationFrames: cur.previewDuration,
        ...(cur.mode === "resize-left" ? { sourceInFrame: Math.round(cur.previewSourceIn) } : {}),
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const waveformFor = (assetId: string): number[] => {
    const asset = spec.assets.find((a) => a.id === assetId);
    if (!asset) return [];
    return player.waveforms[asset.localPath] ?? [];
  };

  const dragAction = dragging?.kind === "action" ? dragging : null;
  const dragScene = dragging?.kind === "scene" ? dragging : null;
  const dragCamera = dragging?.kind === "camera" ? dragging : null;
  const dragNarration = dragging?.kind === "narration" ? dragging : null;
  const dragMusic = dragging?.kind === "music" ? dragging : null;
  const primarySelected = player.selection.actionId ? findActionWithScene(player.selection.actionId) : null;
  const elementsOutputHidden = Boolean(specScene?.hideElements);
  const captionsOutputHidden = !spec.captions.enabled;
  const trackDefs: { key: TrackKey; zh: string; en: string; outputHidden?: boolean; toggleOutput?: () => void; outputTestId?: string }[] = [
    { key: "objects", zh: "元素", en: "Objects", outputHidden: elementsOutputHidden, toggleOutput: () => store.setElementsOutputHidden(!elementsOutputHidden), outputTestId: "output-hide-objects" },
    { key: "actions", zh: "动作", en: "Actions" },
    { key: "camera", zh: "镜头", en: "Camera" },
    { key: "captions", zh: "字幕", en: "Captions", outputHidden: captionsOutputHidden, toggleOutput: () => store.setCaptionsOutputHidden(!captionsOutputHidden), outputTestId: "output-hide-captions" },
    { key: "audio", zh: "音频", en: "Audio" },
  ];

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
          <button type="button" className={`tool-btn text ${player.snapEnabled ? "is-on" : ""}`} data-testid="timeline-snap-toggle" onClick={() => store.setFlag("snapEnabled", !player.snapEnabled)} title={pick(lang, "吸附到拍点/播放头/边界/对象（拖动时按住 Alt 临时关闭）", "Snap to beats/playhead/bounds; hold Alt to bypass")}>
            {pick(lang, "吸附", "Snap")} {player.snapEnabled ? "ON" : "OFF"}
          </button>
          <button type="button" className={`tool-btn text ${player.followPlayhead ? "is-on" : ""}`} onClick={() => store.setFlag("followPlayhead", !player.followPlayhead)} title={pick(lang, "播放时自动滚动跟随", "Follow playhead")}>
            {pick(lang, "跟随", "Follow")}
          </button>
          <input
            className="input tl-svg-filter"
            data-testid="timeline-svg-filter"
            value={svgTrackFilter}
            onChange={(event) => setSvgTrackFilter(event.target.value)}
            placeholder={pick(lang, "筛选 SVG 轨道…", "Filter SVG tracks…")}
            title={pick(lang, "按 target.property 筛选 SVG 属性轨道", "Filter SVG tracks by target.property")}
          />
        </div>
        <div className="toolbar-group">
          <button type="button" className="tool-btn text" onClick={() => store.addCameraKeyframeAtPlayhead()} title={pick(lang, "在播放头添加镜头关键帧", "Add camera keyframe at playhead")} data-testid="add-camera-keyframe">
            ＋{pick(lang, "镜头关键帧", "Camera key")}
          </button>
        </div>
        {selectedActionIds.length > 0 ? (
          <div className="toolbar-group" aria-label={pick(lang, "选中对象操作", "Selected objects")}>
            <span className="mono muted">{selectedActionIds.length} {pick(lang, "选中", "selected")}</span>
            <button type="button" className="tool-btn text" onClick={() => store.duplicateSelectedActions()} title={pick(lang, "复制选中关键帧/动作", "Duplicate selected actions")} data-testid="duplicate-actions">
              {pick(lang, "复制", "Duplicate")}
            </button>
            {primarySelected?.action.kind === "caption" ? (
              <SplitCaptionButton
                sceneStart={primarySelected.sceneStart}
                atFrame={primarySelected.action.atFrame}
                durationFrames={primarySelected.action.durationFrames}
                lang={lang}
              />
            ) : null}
            <button type="button" className="tool-btn text" onClick={() => store.deleteSelectedActions()} title={pick(lang, "删除选中动作", "Delete selected actions")} data-testid="delete-actions">
              {pick(lang, "删除", "Delete")}
            </button>
          </div>
        ) : null}
        {selectedActionIds.length > 0 ? (
          <div className="toolbar-group" aria-label={pick(lang, "整组时长缩放", "Group duration scale")}>
            <span className="mono muted">{pick(lang, "整组时长", "Group length")}</span>
            {([0.5, 0.75, 1.5, 2] as const).map((factor) => (
              <button
                key={factor}
                type="button"
                className="tool-btn text"
                onClick={() => store.scaleSelectedActions(factor)}
                title={pick(lang, `按 ×${factor} 缩放选中动作的起点与时长（组内相对间距同步缩放）`, `Scale selected action starts/durations by ×${factor}`)}
                data-testid={`scale-actions-${factor}`}
              >
                {factor}×
              </button>
            ))}
          </div>
        ) : null}
        <div className="toolbar-group track-controls" aria-label={pick(lang, "轨道锁定与隐藏", "Track locks & visibility")}>
          {trackDefs.map((track) => {
            const hidden = Boolean(player.trackHidden[track.key]);
            const locked = Boolean(player.trackLocks[track.key]);
            return (
              <span key={track.key} className={`track-control ${hidden ? "is-hidden" : ""} ${locked ? "is-locked" : ""}`} data-track={track.key}>
                <span className="track-name">{pick(lang, track.zh, track.en)}</span>
                <button
                  type="button"
                  className={`track-mini ${hidden ? "is-on" : ""}`}
                  aria-pressed={hidden}
                  onClick={() => store.setTrackHidden(track.key, !hidden)}
                  title={pick(lang, "仅预览隐藏（不写入 spec，最终仍渲染）", "Preview-only hide (does not alter the spec; still rendered)")}
                  data-testid={`track-hide-${track.key}`}
                >
                  {hidden ? "H" : "V"}
                </button>
                <button
                  type="button"
                  className={`track-mini ${locked ? "is-on" : ""}`}
                  aria-pressed={locked}
                  onClick={() => store.setTrackLock(track.key, !locked)}
                  title={pick(lang, "锁定轨道编辑（不会阻止最终渲染）", "Lock track editing (does not stop final rendering)")}
                  data-testid={`track-lock-${track.key}`}
                >
                  {locked ? "U" : "L"}
                </button>
                {track.toggleOutput ? (
                  <button
                    type="button"
                    className={`track-mini ${track.outputHidden ? "is-danger" : ""}`}
                    aria-pressed={track.outputHidden}
                    onClick={track.toggleOutput}
                    title={pick(lang, "输出隐藏：写入 spec，最终不渲染", "Output hide: writes the spec and skips final rendering")}
                    data-testid={track.outputTestId}
                  >
                    OUT
                  </button>
                ) : null}
              </span>
            );
          })}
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

      <div
        className="timeline-body"
        ref={scrollRef}
        onScroll={(event) => setTimelineScrollTop(event.currentTarget.scrollTop)}
      >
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
          <TimelineRow label={pick(lang, "Focus 状态", "Focus states")} width={totalWidth} trackHidden={Boolean(player.trackHidden.objects)} trackLocked={Boolean(player.trackLocks.objects)}>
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
                trackHidden={Boolean(player.trackHidden.objects)}
                trackLocked={Boolean(player.trackLocks.objects)}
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

          {selectedSvgElement ? (
            <TimelineRow
              label={
                <button
                  type="button"
                  className={`tl-obj-label ${svgTreeOpen ? "is-selected" : ""}`}
                  data-testid="tl-svg-tree-toggle"
                  onClick={() => setSvgTreeOpen((open) => !open)}
                  title={pick(lang, "展开/收起 SVG 节点树", "Expand/collapse SVG node tree")}
                >
                  {svgTreeOpen ? "▾" : "▸"} {pick(lang, "SVG 节点", "SVG nodes")}
                </button>
              }
              width={totalWidth}
              trackHidden={Boolean(player.trackHidden.objects)}
              trackLocked={Boolean(player.trackLocks.objects)}
            >
              <span className="tl-svg-tree-meta mono">
                {(() => {
                  let count = 0;
                  const walk = (nodes: SvgElement["nodes"]) => nodes.forEach((node) => { count += 1; walk(node.children); });
                  walk(selectedSvgElement.nodes);
                  return `${count} nodes`;
                })()} · {selectedSvgElement.id}
              </span>
            </TimelineRow>
          ) : null}
          {selectedSvgElement && svgTreeOpen ? renderSvgNodeRows(selectedSvgElement.nodes) : null}

          {selectedSvgElement ? (
            <div className="tl-svg-track-block" ref={svgTrackBlockRef} data-testid="svg-track-block" data-virtualized={svgVirtualized ? "true" : "false"}>
              {svgVirtualized && svgWindowStart > 0 ? (
                <div className="tl-virtual-spacer" data-testid="svg-virtual-before" style={{ height: svgWindowStart * SVG_TRACK_ROW_HEIGHT }} />
              ) : null}
              {svgVisibleTracks.slice(svgWindowStart, svgWindowEnd).map((track) => {
                const keySelected = (frame: number) => player.selectedSvgKeys.some((item) => item.trackId === track.id && item.frame === frame);
                return (
                  <TimelineRow
                    key={`svg-track-${track.id}`}
                    label={
                      <button
                        type="button"
                        className={`tl-obj-label ${player.selection.svgTrackId === track.id ? "is-selected" : ""}`}
                        onClick={() => store.selectSvgTrack(track.id)}
                        title={`${track.id} · ${track.targetId}.${track.property}`}
                      >
                        {track.targetId}.{track.property}{track.stopIndex === undefined ? "" : `[${track.stopIndex}]`}
                      </button>
                    }
                    width={totalWidth}
                    trackHidden={Boolean(player.trackHidden.objects)}
                    trackLocked={Boolean(player.trackLocks.objects)}
                    onLanePointerDown={(e) => beginLaneMarquee("svg", e)}
                  >
                    {marquee && marquee.sceneId === activeScene?.id && marquee.lane === "svg" ? (
                      <div className="tl-marquee" style={marqueeBox(marquee)} />
                    ) : null}
                    {track.keyframes.map((keyframe) => {
                      const dragging = svgKeyDrag?.items.some((item) => item.trackId === track.id && item.frame === keyframe.frame);
                      const frame = sceneStart + keyframe.frame + (dragging ? svgKeyDrag!.delta : 0);
                      return (
                        <div
                          key={`${track.id}-${keyframe.frame}`}
                          className={`tl-svg-key ${keySelected(keyframe.frame) ? "is-selected" : ""}`}
                          data-svg-track-id={track.id}
                          data-key-frame={keyframe.frame}
                          style={{ left: frame * ppf }}
                          title={`${track.targetId}.${track.property} · f${keyframe.frame} · ${keyframe.easing}${keyframe.spring ? " · spring" : ""}`}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            e.preventDefault();
                            const wasSelected = keySelected(keyframe.frame);
                            if (e.shiftKey) store.selectSvgKeys([{ trackId: track.id, frame: keyframe.frame }], true);
                            else if (!wasSelected) store.selectSvgKeys([{ trackId: track.id, frame: keyframe.frame }]);
                            const items = wasSelected && !e.shiftKey
                              ? player.selectedSvgKeys
                              : store.state.selectedSvgKeys;
                            const targetItems = items.length > 0 ? items : [{ trackId: track.id, frame: keyframe.frame }];
                            const drag = { startX: e.clientX, delta: 0, primaryGlobal: sceneStart + keyframe.frame, items: targetItems };
                            svgKeyDragRef.current = drag;
                            setSvgKeyDrag(drag);
                          }}
                        >
                          ◆
                        </div>
                      );
                    })}
                  </TimelineRow>
                );
              })}
              {svgVirtualized && svgWindowEnd < svgVisibleTracks.length ? (
                <div className="tl-virtual-spacer" data-testid="svg-virtual-after" style={{ height: (svgVisibleTracks.length - svgWindowEnd) * SVG_TRACK_ROW_HEIGHT }} />
              ) : null}
            </div>
          ) : null}

          {svgCurveTarget ? (
            <TimelineRow
              tall
              label={
                <span className="tl-svg-curve-label" data-testid="tl-svg-curve-row">
                  {pick(lang, "曲线 / Curve", "Curve")} · f{svgCurveTarget[0]!.keyframe.frame}
                  {svgCurveTarget.length > 1 ? ` · ${svgCurveTarget.length} keys` : ""}
                </span>
              }
              width={totalWidth}
            >
              <SvgCurveLane
                store={store}
                targets={svgCurveTarget}
                fps={timeline.fps}
                lang={lang}
              />
            </TimelineRow>
          ) : null}

          {/* Actions */}
          <TimelineRow label={pick(lang, "动作 / 关键帧", "Actions / keys")} width={totalWidth} trackHidden={Boolean(player.trackHidden.actions)} trackLocked={Boolean(player.trackLocks.actions)} onLanePointerDown={(e) => beginLaneMarquee("actions", e)}>
            {marquee && marquee.sceneId === activeScene?.id && marquee.lane === "actions" ? (
              <div className="tl-marquee" style={marqueeBox(marquee)} />
            ) : null}
            {sceneActions.map((entry) => {
              const action = entry.action;
              const isDraggingThis = dragAction?.actionId === action.id;
              const startGlobal = sceneStart + (isDraggingThis ? dragAction.previewAt : action.atFrame);
              const duration = isDraggingThis ? dragAction.previewDur : action.durationFrames;
              const width = duration > 0 ? Math.max(10, duration * ppf) : 14;
              const selected = isActionSelected(action.id);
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
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    store.seekTo(sceneStart + action.atFrame);
                  }}
                  onPointerDown={(e) => {
                    if ((e.target as HTMLElement).dataset.handle === "resize") return;
                    beginActionDrag(e, action.id, "move", e.shiftKey);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    store.selectAction(action.id, specScene?.id ?? null);
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      items: [
                        { label: pick(lang, "在检查器中选中", "Select in Inspector"), run: () => { store.selectAction(action.id, specScene?.id ?? null); store.setRightTab("props"); } },
                        { label: pick(lang, "跳到动作开始", "Go to action start"), run: () => store.seekTo(sceneStart + action.atFrame) },
                        { label: pick(lang, "复制选中动作", "Duplicate selected actions"), run: () => store.duplicateSelectedActions() },
                        ...(action.kind === "caption" ? [{ label: pick(lang, "在播放头切分字幕", "Split caption at playhead"), run: () => store.splitSelectedCaptionAtPlayhead() }] : []),
                        { label: pick(lang, "删除选中动作", "Delete selected actions"), danger: true, run: () => store.deleteSelectedActions() },
                      ],
                    });
                  }}
                >
                  <span className="clip-label">{duration > 0 ? `${actionLabel(action)}${width > 70 ? ` · ${action.id}` : ""}` : "◆"}</span>
                  {canResize && duration > 0 ? (
                    <span className="clip-handle clip-handle-right" data-handle="resize" title={pick(lang, "拖拽调整时长", "Drag to resize duration")} onPointerDown={(e) => beginActionDrag(e, action.id, "resize-right")} />
                  ) : null}
                </div>
              );
            })}
          </TimelineRow>

          {/* Camera keyframes */}
          <TimelineRow
            label={pick(lang, "镜头关键帧", "Camera keys")}
            width={totalWidth}
            onLanePointerDown={beginCameraMarquee}
            onLaneDoubleClick={(e) => {
              if (e.target === e.currentTarget) store.addCameraKeyframeAtGlobalFrame(frameFromClientX(e.clientX));
            }}
            trackHidden={Boolean(player.trackHidden.camera)}
            trackLocked={Boolean(player.trackLocks.camera)}
          >
            {marquee && marquee.sceneId === activeScene?.id && marquee.lane === "camera" ? (
              <div className="tl-marquee" style={marqueeBox(marquee)} />
            ) : null}
            {activeScene?.camera.map((keyframe) => {
              const editable = Boolean(keyframe.actionId) && keyframe.role !== "scene-start";
              const selected = Boolean(keyframe.actionId && isActionSelected(keyframe.actionId));
              let displayFrame = keyframe.frame;
              if (dragCamera && keyframe.actionId === dragCamera.actionId) {
                if (keyframe.role === "shot-start") displayFrame = sceneStart + dragCamera.previewAt;
                else if (keyframe.role === "shot-end") displayFrame = sceneStart + dragCamera.previewAt + dragCamera.previewDur;
                else if (keyframe.role === "shot-step" && dragCamera.previewSteps) {
                  const stepIndex = Number(keyframe.id.match(/-step-(\d+)$/)?.[1] ?? -1);
                  if (stepIndex >= 0) {
                    const sum = dragCamera.previewSteps.slice(0, stepIndex + 1).reduce((total, value) => total + value, 0);
                    displayFrame = sceneStart + dragCamera.previewAt + sum;
                  }
                } else if (keyframe.role === "shot-step" && keyframe.frame >= sceneStart + dragCamera.baseAt) {
                  displayFrame = keyframe.frame + (dragCamera.previewAt - dragCamera.baseAt);
                }
              }
              const roleLabel =
                keyframe.role === "scene-start"
                  ? pick(lang, "场景起点（只读）", "scene start (read-only)")
                  : keyframe.role === "shot-start"
                    ? pick(lang, "镜头起点（可拖动）", "shot start (draggable)")
                    : keyframe.role === "shot-end"
                      ? pick(lang, "镜头终点（可拖动时长）", "shot end (draggable duration)")
                      : pick(lang, "路径中间关键帧（拖动调整步长）", "path step (drag to adjust step length)");
              return (
                <button
                  key={keyframe.id}
                  type="button"
                  className={`tl-key diamond ${selected ? "is-selected" : ""} ${editable ? "" : "is-readonly"} ${dragCamera?.actionId === keyframe.actionId ? "is-dragging" : ""}`}
                  data-keyframe-id={keyframe.id}
                  data-action-id={keyframe.actionId ?? ""}
                  data-camera-role={keyframe.role}
                  data-frame={displayFrame}
                  style={{ left: displayFrame * ppf }}
                  title={`${keyframe.id} · ${roleLabel} @${displayFrame} · viewport ${Math.round(keyframe.viewport.w)}×${Math.round(keyframe.viewport.h)} · ${keyframe.easing}`}
                  onPointerDown={(e) => {
                    if (!editable || !keyframe.actionId) return;
                    if (keyframe.role === "shot-step") {
                      const stepIndex = Number(keyframe.id.match(/-step-(\d+)$/)?.[1] ?? -1);
                      if (stepIndex >= 0) beginCameraDrag(e, keyframe, "step", e.shiftKey, stepIndex);
                    } else {
                      beginCameraDrag(e, keyframe, keyframe.role === "shot-start" ? "start" : "end", e.shiftKey);
                    }
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!editable && keyframe.actionId) store.selectAction(keyframe.actionId, activeScene?.id ?? null, e.shiftKey);
                    store.seekTo(displayFrame);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!keyframe.actionId) {
                      setContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        items: [{ label: pick(lang, "场景起点关键帧只读", "Scene-start keyframe is read-only"), run: () => undefined }],
                      });
                      return;
                    }
                    store.selectAction(keyframe.actionId, activeScene.id);
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      items: [
                        { label: pick(lang, "在检查器中编辑镜头", "Edit camera in Inspector"), run: () => store.setRightTab("props") },
                        { label: pick(lang, "跳到关键帧", "Seek to keyframe"), run: () => store.seekTo(displayFrame) },
                        { label: pick(lang, "复制关键帧", "Duplicate keyframe"), run: () => store.duplicateSelectedActions() },
                        { label: pick(lang, "删除关键帧", "Delete keyframe"), danger: true, run: () => store.deleteSelectedActions() },
                      ],
                    });
                  }}
                >
                  ◆
                </button>
              );
            })}
            <span className="lane-hint muted">{pick(lang, "框选多选 · 双击空白添加", "Marquee · double-click to add")}</span>
          </TimelineRow>

          {/* Captions */}
          <TimelineRow label={pick(lang, "字幕 / 旁白", "Captions")} width={totalWidth} trackHidden={Boolean(player.trackHidden.captions)} trackLocked={Boolean(player.trackLocks.captions)} onLanePointerDown={(e) => beginLaneMarquee("captions", e)}>
            {marquee && marquee.sceneId === activeScene?.id && marquee.lane === "captions" ? (
              <div className="tl-marquee" style={marqueeBox(marquee)} />
            ) : null}
            {timeline.captions.map((caption) => {
              const actionId = caption.id.startsWith("cap-") ? caption.id.slice(4) : null;
              const narrationId = caption.narrationId ?? null;
              const located = actionId ? findActionWithScene(actionId) : null;
              const actionEditable = Boolean(located && located.action.kind === "caption");
              const editable = actionEditable || Boolean(narrationId);
              const selected = Boolean(actionId && isActionSelected(actionId)) || Boolean(narrationId && player.selection.narrationId === narrationId);
              const action = located?.action.kind === "caption" ? located.action : null;
              let start = caption.range.start;
              let duration = caption.range.end - caption.range.start;
              if (dragAction && located && dragAction.actionId === actionId) {
                start = located.sceneStart + dragAction.previewAt;
                duration = dragAction.previewDur;
              }
              if (dragNarration && narrationId && dragNarration.narrationId === narrationId) {
                start = dragNarration.previewStart;
                duration = dragNarration.previewEnd - dragNarration.previewStart;
              }
              const width = Math.max(6, duration * ppf);
              return (
                <div
                  key={caption.id}
                  className={`tl-clip clip-caption ${selected ? "is-selected" : ""} ${editable ? "is-editable" : "is-readonly"}`}
                  data-caption-id={caption.id}
                  data-action-id={actionId ?? ""}
                  data-start={start}
                  data-duration={duration}
                  style={{ left: start * ppf, width }}
                  title={
                    narrationId && !actionEditable
                      ? `${caption.id} · [${start}, ${start + duration}) · ${caption.text} · ${pick(lang, "来自 narration；可拖动/裁剪/编辑文本", "narration-derived; draggable, trimmable, text editable")}`
                      : actionEditable
                        ? `${caption.id} · [${start}, ${start + duration}) · ${caption.text} · ${pick(lang, "可拖动/裁剪", "draggable & trimmable")}`
                        : `${caption.id} · [${start}, ${start + duration}) · ${caption.text} · ${pick(lang, "来自 narration，只读；请在旁白/JSON 中修改时间", "narration-derived; read-only; edit timing via narration/JSON")}`
                  }
                  onPointerDown={(e) => {
                    if (!editable) return;
                    if ((e.target as HTMLElement).dataset.handle) return;
                    if (actionEditable && actionId) beginActionDrag(e, actionId, "move", e.shiftKey);
                    else if (narrationId) beginNarrationDrag(e, narrationId, "move");
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (narrationId) {
                      store.selectNarration(narrationId);
                      store.setRightTab("props");
                    } else if (actionId && actionEditable) {
                      store.selectAction(actionId, located?.sceneId ?? null);
                      store.setRightTab("props");
                    }
                    store.seekTo(start);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (narrationId) store.selectNarration(narrationId);
                    else if (!editable) store.seekTo(start);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (narrationId && !actionEditable) {
                      store.selectNarration(narrationId);
                      setContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        items: [
                          { label: pick(lang, "在检查器中编辑旁白", "Edit narration in Inspector"), run: () => store.setRightTab("props") },
                          { label: pick(lang, "跳到字幕起点", "Seek to caption start"), run: () => store.seekTo(start) },
                        ],
                      });
                      return;
                    }
                    if (!editable || !actionId) {
                      setContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        items: [{ label: pick(lang, "旁白字幕只读：在 JSON 中修改 narration", "Narration caption is read-only in the timeline"), run: () => undefined }],
                      });
                      return;
                    }
                    store.selectAction(actionId, located?.sceneId ?? null);
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      items: [
                        { label: pick(lang, "在检查器中编辑文本", "Edit text in Inspector"), run: () => store.setRightTab("props") },
                        { label: pick(lang, "跳到字幕起点", "Seek to caption start"), run: () => store.seekTo(start) },
                        { label: pick(lang, "复制字幕片段", "Duplicate caption"), run: () => store.duplicateSelectedActions() },
                        { label: pick(lang, "在播放头切分", "Split at playhead"), run: () => store.splitSelectedCaptionAtPlayhead() },
                        { label: pick(lang, "删除字幕片段", "Delete caption"), danger: true, run: () => store.deleteSelectedActions() },
                      ],
                    });
                  }}
                >
                  {editable ? (
                    <span
                      className="clip-handle clip-handle-left"
                      title={pick(lang, "拖拽裁剪字幕起点", "Trim caption start")}
                      onPointerDown={(e) => (actionEditable && action ? beginActionDrag(e, action.id, "resize-left") : narrationId ? beginNarrationDrag(e, narrationId, "resize-left") : undefined)}
                    />
                  ) : null}
                  <span className="clip-label">{caption.text}</span>
                  {editable ? (
                    <span
                      className="clip-handle clip-handle-right"
                      title={pick(lang, "拖拽裁剪字幕终点", "Trim caption end")}
                      onPointerDown={(e) => (actionEditable && actionId ? beginActionDrag(e, actionId, "resize-right") : narrationId ? beginNarrationDrag(e, narrationId, "resize-right") : undefined)}
                    />
                  ) : null}
                </div>
              );
            })}
            <span className="lane-hint muted">{pick(lang, "空白处框选 · Shift 追加", "Marquee on empty lane · Shift adds")}</span>
          </TimelineRow>

          {/* Audio */}
          {(["music", "voice", "sfx"] as const).map((kind) => (
            <TimelineRow
              key={kind}
              label={kind === "music" ? pick(lang, "音乐", "Music") : kind === "voice" ? pick(lang, "旁白", "Voice") : pick(lang, "音效", "SFX")}
              width={totalWidth}
              muted={!timeline.audio.some((event) => event.kind === kind)}
              trackHidden={Boolean(player.trackHidden.audio)}
              trackLocked={Boolean(player.trackLocks.audio)}
              onLanePointerDown={kind === "sfx" ? (e) => beginLaneMarquee("sfx", e) : undefined}
              onLaneDragOver={
                kind === "sfx"
                  ? (e) => {
                      const types = Array.from(e.dataTransfer.types);
                      if (types.includes("application/x-techshort-asset") || types.includes("text/plain")) {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "copy";
                      }
                    }
                  : undefined
              }
              onLaneDrop={
                kind === "sfx"
                  ? (e) => {
                      e.preventDefault();
                      const path = e.dataTransfer.getData("application/x-techshort-asset") || e.dataTransfer.getData("text/plain");
                      if (!path) return;
                      // WebKit only exposes text/plain for asset rows; ignore arbitrary text.
                      if (!spec.assets.some((asset) => asset.localPath === path)) return;
                      const globalFrame = frameFromClientX(e.clientX);
                      store.addAudioAssetAt(path, globalFrame);
                    }
                  : undefined
              }
            >
              {kind === "sfx" && marquee && marquee.sceneId === activeScene?.id && marquee.lane === "sfx" ? (
                <div className="tl-marquee" style={marqueeBox(marquee)} />
              ) : null}
              {timeline.audio
                .filter((event) => event.kind === kind)
                .map((event, index, allEvents) => {
                  const actionId = kind === "sfx" && event.id.startsWith("sfx-") ? event.id.slice(4) : null;
                  const narrationId = kind === "voice" && event.id.startsWith("voice-") ? event.id.slice(6) : null;
                  const musicTrack = kind === "music" && Boolean(spec.music);
                  const located = actionId ? findActionWithScene(actionId) : null;
                  const actionEditable = Boolean(located && located.action.kind === "audio");
                  const editable = actionEditable || Boolean(narrationId) || musicTrack;
                  const selected =
                    Boolean(actionId && isActionSelected(actionId)) ||
                    Boolean(narrationId && player.selection.narrationId === narrationId) ||
                    Boolean(musicTrack && player.selection.musicSelected);
                  let start = event.range.start;
                  let duration = event.range.end - event.range.start;
                  if (dragAction && located && dragAction.actionId === actionId) {
                    start = located.sceneStart + dragAction.previewAt;
                    duration = dragAction.previewDur;
                  }
                  if (narrationId && dragNarration && dragNarration.narrationId === narrationId) {
                    start = dragNarration.previewStart;
                    duration = dragNarration.previewEnd - dragNarration.previewStart;
                  }
                  if (musicTrack && dragMusic) {
                    const base = musicBase();
                    if (base && base.duration > 0) {
                      const scale = dragMusic.previewDuration / base.duration;
                      const offset = event.range.start - base.start;
                      start = dragMusic.previewStart + offset * scale;
                      duration = duration * scale;
                    }
                  }
                  const width = Math.max(3, duration * ppf);
                  const peaks = waveformFor(event.assetId);
                  const sourceLabel = `${pick(lang, "源", "source")} [${event.sourceInFrame}, ${event.sourceOutFrame})`;
                  return (
                    <div
                      key={event.id}
                      className={`tl-clip clip-audio audio-${kind} ${selected ? "is-selected" : ""} ${editable ? "is-editable" : "is-readonly"}`}
                      data-audio-id={event.id}
                      data-action-id={actionId ?? ""}
                      data-start={start}
                      data-duration={duration}
                      data-source-in={event.sourceInFrame}
                      data-source-out={event.sourceOutFrame}
                      style={{ left: start * ppf, width }}
                      title={`${event.id} · ${event.assetId} · [${start}, ${start + duration}) · ${sourceLabel} · vol ${event.volume}${event.fadeInFrames ? ` · fadeIn ${event.fadeInFrames}f` : ""}${event.fadeOutFrames ? ` · fadeOut ${event.fadeOutFrames}f` : ""}${event.ducked ? " (ducked)" : ""}${editable ? ` · ${pick(lang, "可移动/裁剪", "move & trim")}` : ` · ${pick(lang, "由 spec 生成，只读", "derived from spec, read-only")}`}`}
                      onPointerDown={(e) => {
                        if (!editable) return;
                        if ((e.target as HTMLElement).dataset.handle) return;
                        if (actionEditable && actionId) beginActionDrag(e, actionId, "move", e.shiftKey);
                        else if (narrationId) beginNarrationDrag(e, narrationId, "move");
                        else if (musicTrack) beginMusicDrag(e, "move");
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        if (narrationId) {
                          store.selectNarration(narrationId);
                          store.setRightTab("props");
                        } else if (musicTrack) {
                          store.selectMusic();
                          store.setRightTab("props");
                        } else if (actionId && actionEditable) {
                          store.selectAction(actionId, located?.sceneId ?? null);
                          store.setRightTab("props");
                        }
                        store.seekTo(start);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (narrationId) store.selectNarration(narrationId);
                        else if (musicTrack) store.selectMusic();
                        else if (!actionEditable) store.seekTo(start);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (narrationId) {
                          store.selectNarration(narrationId);
                          setContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            items: [
                              { label: pick(lang, "在检查器中编辑旁白", "Edit narration in Inspector"), run: () => store.setRightTab("props") },
                              { label: pick(lang, "跳到旁白起点", "Seek to voice start"), run: () => store.seekTo(start) },
                            ],
                          });
                          return;
                        }
                        if (musicTrack) {
                          store.selectMusic();
                          setContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            items: [
                              { label: pick(lang, "编辑音乐窗口/音量/ducking", "Edit music window/volume/ducking"), run: () => store.setRightTab("props") },
                              { label: pick(lang, "跳到音乐起点", "Seek to music start"), run: () => store.seekTo(start) },
                            ],
                          });
                          return;
                        }
                        if (!actionEditable || !actionId) {
                          setContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            items: [{ label: pick(lang, "该片段只读", "This clip is read-only"), run: () => undefined }],
                          });
                          return;
                        }
                        store.selectAction(actionId, located?.sceneId ?? null);
                        setContextMenu({
                          x: e.clientX,
                          y: e.clientY,
                          items: [
                            { label: pick(lang, "编辑音量/淡入淡出/裁剪", "Edit volume/fades/trim in Inspector"), run: () => store.setRightTab("props") },
                            { label: pick(lang, "跳到片段起点", "Seek to clip start"), run: () => store.seekTo(start) },
                            { label: pick(lang, "复制音频片段", "Duplicate audio clip"), run: () => store.duplicateSelectedActions() },
                            { label: pick(lang, "删除音频片段", "Delete audio clip"), danger: true, run: () => store.deleteSelectedActions() },
                          ],
                        });
                      }}
                    >
                      {editable && narrationId ? (
                        <span
                          className="clip-handle clip-handle-left"
                          data-handle="narration-left"
                          title={pick(lang, "拖拽裁剪旁白起点（字幕同步）", "Trim voice start (caption syncs)")}
                          onPointerDown={(e) => beginNarrationDrag(e, narrationId, "resize-left")}
                        />
                      ) : null}
                      {editable && musicTrack && index === 0 ? (
                        <span
                          className="clip-handle clip-handle-left"
                          data-handle="music-left"
                          title={pick(lang, "拖拽裁剪音乐起点", "Trim music start")}
                          onPointerDown={(e) => beginMusicDrag(e, "resize-left")}
                        />
                      ) : null}
                      {editable && actionEditable && actionId ? (
                        <span
                          className="clip-handle clip-handle-left"
                          data-handle="trim-left"
                          title={pick(lang, "左裁剪：同步 timelineStart 与 sourceIn", "Left trim: move timelineStart and sourceIn together")}
                          onPointerDown={(e) => beginActionDrag(e, actionId, "audio-trim-left")}
                        />
                      ) : null}
                      {peaks.length > 0 ? (
                        <svg className="waveform" viewBox={`0 0 ${peaks.length} 24`} preserveAspectRatio="none" aria-hidden="true">
                          {peaks.map((peak, index) => (
                            <rect key={index} x={index + 0.15} y={12 - peak * 11} width={0.7} height={Math.max(0.6, peak * 22)} />
                          ))}
                        </svg>
                      ) : kind !== "sfx" || !editable ? (
                        <span className="clip-label">{event.assetId}</span>
                      ) : null}
                      {editable && narrationId ? (
                        <span
                          className="clip-handle clip-handle-right"
                          data-handle="narration-right"
                          title={pick(lang, "拖拽裁剪旁白终点（字幕同步）", "Trim voice end (caption syncs)")}
                          onPointerDown={(e) => beginNarrationDrag(e, narrationId, "resize-right")}
                        />
                      ) : null}
                      {editable && musicTrack && index === allEvents.length - 1 ? (
                        <span
                          className="clip-handle clip-handle-right"
                          data-handle="music-right"
                          title={pick(lang, "拖拽裁剪音乐终点", "Trim music end")}
                          onPointerDown={(e) => beginMusicDrag(e, "resize-right")}
                        />
                      ) : null}
                      {editable && actionEditable && actionId ? (
                        <span
                          className="clip-handle clip-handle-right"
                          data-handle="trim-right"
                          title={pick(lang, "右裁剪：只改 duration/sourceOut", "Right trim: change duration/sourceOut only")}
                          onPointerDown={(e) => beginActionDrag(e, actionId, "audio-trim-right")}
                        />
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

          {/* Playhead (isolated subscription to avoid 30fps timeline re-renders) */}
          <TimelinePlayhead scrollRef={scrollRef} ppf={ppf} />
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
  tall,
  onLanePointerDown,
  onLaneDoubleClick,
  onLaneDragOver,
  onLaneDrop,
  trackHidden,
  trackLocked,
}: {
  label: React.ReactNode;
  width: number;
  children?: React.ReactNode;
  muted?: boolean;
  tall?: boolean;
  onLanePointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onLaneDoubleClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
  onLaneDragOver?: (event: React.DragEvent<HTMLDivElement>) => void;
  onLaneDrop?: (event: React.DragEvent<HTMLDivElement>) => void;
  trackHidden?: boolean;
  trackLocked?: boolean;
}) {
  return (
    <div className={`tl-row ${muted ? "is-muted" : ""} ${tall ? "is-tall" : ""} ${trackHidden ? "is-track-hidden" : ""} ${trackLocked ? "is-track-locked" : ""}`}>
      <div className="tl-label" title={typeof label === "string" ? label : undefined}>
        {label}
      </div>
      <div
        className="tl-lane"
        style={{ width }}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) onLanePointerDown?.(event);
        }}
        onDoubleClick={(event) => {
          if (event.target === event.currentTarget) onLaneDoubleClick?.(event);
        }}
        onDragOver={onLaneDragOver}
        onDrop={onLaneDrop}
      >
        {children}
      </div>
    </div>
  );
}
