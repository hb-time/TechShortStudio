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

export interface CameraKeyframe {
  frame: number;
  /** World-space rectangle that fills the screen at this keyframe. */
  viewport: Rect;
  easing: "linear" | "easeInOut" | "easeOut";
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
  props: Record<string, unknown>;
  sourceIds: string[];
  narrationIds: string[];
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
  range: FrameRange;
  volume: number;
  kind: "music" | "voice" | "sfx";
  /** Offset into the asset in seconds so split music segments continue the track. */
  startFromSec: number;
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
