import type { CompiledScene, Timeline } from "../compiler/timeline";
import type { FocusState } from "../compiler/timeline";
import type { SceneElement } from "../schema";
import type { Theme } from "../theme/tokens";
import type { ElementMotion } from "./actionMath";

export interface SceneContext {
  timeline: Timeline;
  scene: CompiledScene;
  theme: Theme;
  /** Global frame. */
  frame: number;
  /** Frame relative to the scene start. */
  localFrame: number;
  scale: number;
  debug: boolean;
  /** Editor-preview only (Studio): ids hidden from the preview. */
  editorHidden?: Set<string>;
  /** Editor-preview only: solo element id. */
  editorSoloId?: string | null;
}

export interface ElementContext extends SceneContext {
  focusState: FocusState;
  /** Frame at which the current focus range started. */
  visibleSince: number;
  motion: ElementMotion;
}

export interface PrimitiveProps<E extends SceneElement> {
  element: E;
  ctx: ElementContext;
}
