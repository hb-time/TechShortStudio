import type {
  Action,
  Asset,
  Music,
  Narration,
  Rect,
  SceneElement,
  Source,
  Template,
  ThemeId,
  Transition,
} from "../schema";

/** Half-open frame interval: [start, end). */
export interface FrameRange {
  start: number;
  end: number;
}

export type FocusState = "hidden" | "context" | "active" | "resolved";

export interface FocusRange {
  elementId: string;
  state: FocusState;
  range: FrameRange;
}

export interface CompiledAction {
  sceneId: string;
  action: Action;
  /** scene.range.start + action.atFrame */
  globalStart: number;
  /** globalStart + action.durationFrames */
  globalEnd: number;
}

export interface CameraFollowZoomStage {
  /** Scene-local, relative to the follow action start. */
  atFrame: number;
  zoom: number;
  easing?: "linear" | "easeInOut" | "easeOut";
  easingBezier?: import("../schema/common").BezierPoints;
}

export interface CompiledCameraFollow {
  actionId: string;
  sceneId: string;
  /** Global frames, inclusive start/end for camera evaluation. */
  start: number;
  end: number;
  targetId: string;
  nodeId: string;
  mode: "exact" | "smooth";
  anchorX: number;
  anchorY: number;
  offsetX: number;
  offsetY: number;
  zoom: number;
  smoothingFrames: number;
  zoomStages: CameraFollowZoomStage[];
}

export interface CameraKeyframe {
  /** Stable editor id: scene start, or action start/end/step. */
  id: string;
  sceneId: string;
  /** Null only for the read-only scene-start keyframe. */
  actionId: string | null;
  role: "scene-start" | "shot-start" | "shot-step" | "shot-end";
  frame: number;
  /** World-space rectangle that fills the screen at this keyframe. */
  viewport: Rect;
  easing: "linear" | "easeInOut" | "easeOut";
  /** Optional custom cubic-bezier (shared with action tracks). */
  easingBezier?: import("../schema/common").BezierPoints;
  /** When set, the viewport is recomputed from this SVG node at the keyframe. */
  trackElementId?: string;
  trackNodeId?: string;
  trackMode?: "center" | "follow";
  /** Global frame whose node box is the reference for follow-mode translation. */
  trackBaseFrame?: number;
}

export interface CompiledTransition {
  type: Transition["type"];
  durationFrames: number;
  /** Frames shared with the previous scene, null for a cut. */
  range: FrameRange | null;
}

export interface CompiledScene {
  id: string;
  kind: Template;
  index: number;
  range: FrameRange;
  transitionIn: CompiledTransition;
  purpose: string;
  elements: SceneElement[];
  actions: CompiledAction[];
  focusRanges: FocusRange[];
  camera: CameraKeyframe[];
  cameraFollows?: CompiledCameraFollow[];
  props: Record<string, unknown>;
  sourceIds: string[];
  narrationIds: string[];
  /** Output-only track hide (elements skipped in final render). */
  hideElements?: boolean;
}

export interface CaptionEvent {
  id: string;
  text: string;
  range: FrameRange;
  narrationId?: string;
}

export interface AudioEvent {
  id: string;
  assetId: string;
  /** Global timeline placement [start, end). */
  range: FrameRange;
  volume: number;
  kind: "music" | "voice" | "sfx";
  /** Source trim offset in frames (never applied to the source file). */
  sourceInFrame: number;
  /** Exclusive source trim end in frames. */
  sourceOutFrame: number;
  /** Timeline fade lengths in frames. */
  fadeInFrames: number;
  fadeOutFrames: number;
  /** Music segment lowered because narration is speaking. */
  ducked?: boolean;
}

export interface TimelineStats {
  sceneCount: number;
  elementCount: number;
  actionCount: number;
  captionCount: number;
  audioEventCount: number;
  beatCount: number;
  totalFrames: number;
  durationSec: number;
}

export interface Timeline {
  specId: string;
  /** Normalized schema version after migration (always the current version). */
  schemaVersion: string;
  language: string;
  topic: string;
  audience: string;
  keyQuestion: string;
  takeaway: string;
  template: Template;
  themeId: ThemeId;
  width: number;
  height: number;
  fps: number;
  bpm: number;
  beatOffsetSec: number;
  durationInFrames: number;
  beatFrames: number[];
  scenes: CompiledScene[];
  actions: CompiledAction[];
  captions: CaptionEvent[];
  audio: AudioEvent[];
  sources: Source[];
  assets: Asset[];
  narration: Narration[];
  music?: Music;
  captionPosition: "bottom" | "top";
  captionMaxLines: 1 | 2;
  captionStyle: "boxed" | "plain";
  stats: TimelineStats;
}

export function rangesOverlap(a: FrameRange, b: FrameRange): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Treat zero-length ranges as one frame for overlap checks. */
export function effectiveRange(range: FrameRange): FrameRange {
  return range.end > range.start ? range : { start: range.start, end: range.start + 1 };
}
