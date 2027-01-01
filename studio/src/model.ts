import { compileSpec } from "../../src/compiler/compile";
import { lintDesign, type DesignLintResult } from "../../src/compiler/designLint";
import type { Timeline, CompiledScene, CompiledAction, FocusState } from "../../src/compiler/timeline";
import { elementMotion } from "../../src/engine/actionMath";
import { focusStateAt } from "../../src/compiler/focus";
import type { Rect } from "../../src/schema/common";
import type { Action } from "../../src/schema/actions";
import type { SceneElement } from "../../src/schema/elements";
import type { SceneSpec } from "../../src/schema/scene";
import { formatDiagnostics, type Diagnostic } from "../../src/schema/diagnostics";
import { VideoSpecSchema, type VideoSpec } from "../../src/schema/spec";
import { scaffoldSpec } from "../../src/prepare/scaffold";
import { TemplateSchema } from "../../src/schema/common";
import type { Template } from "../../src/schema/common";

export interface Analysis {
  timeline: Timeline | null;
  compileDiagnostics: Diagnostic[];
  schemaDiagnostics: Diagnostic[];
  lint: DesignLintResult;
  errorCount: number;
  warningCount: number;
}

export function runDesignLint(raw: unknown): DesignLintResult {
  try {
    return lintDesign(raw);
  } catch {
    return { ok: false, diagnostics: [], contrast: [], checked: { scenes: 0, elements: 0, captions: 0 } };
  }
}

export function analyze(
  raw: unknown,
  options: { skipLint?: boolean; fallbackLint?: DesignLintResult } = {},
): Analysis {
  const parsed = VideoSpecSchema.safeParse(raw);
  const schemaDiagnostics: Diagnostic[] = parsed.success
    ? []
    : parsed.error.issues.map((issue) => ({
        severity: "error" as const,
        code: "SCHEMA",
        message: issue.message,
        path: issue.path.map(String).join(".") || "(root)",
      }));
  const target = parsed.success ? parsed.data : raw;
  const compiled = compileSpec(target);
  const compileDiagnostics = compiled.ok ? [] : compiled.diagnostics;
  const lint = options.skipLint
    ? (options.fallbackLint ?? { ok: true, diagnostics: [], contrast: [], checked: { scenes: 0, elements: 0, captions: 0 } })
    : runDesignLint(target);
  const all = [...schemaDiagnostics, ...compileDiagnostics, ...lint.diagnostics];
  return {
    timeline: compiled.ok ? compiled.timeline : null,
    compileDiagnostics,
    schemaDiagnostics,
    lint,
    errorCount: all.filter((d) => d.severity === "error").length,
    warningCount: all.filter((d) => d.severity === "warning").length,
  };
}

export function assertSpec(raw: unknown): VideoSpec {
  return VideoSpecSchema.parse(raw);
}

export function sceneAtFrame(timeline: Timeline, frame: number): CompiledScene {
  return (
    timeline.scenes.find((scene) => frame >= scene.range.start && frame < scene.range.end) ??
    (timeline.scenes[timeline.scenes.length - 1] as CompiledScene)
  );
}

export function sceneIndexById(spec: VideoSpec, sceneId: string | null): number {
  if (!sceneId) return -1;
  return spec.scenes.findIndex((scene) => scene.id === sceneId);
}

export function compiledClipFor(
  timeline: Timeline,
  scene: CompiledScene,
  element: SceneElement,
  frame: number,
): { visible: boolean; focus: FocusState; rect: Rect; opacity: number } {
  const focus = focusStateAt(scene.focusRanges, element.id, frame);
  const motion = elementMotion(element, scene.actions, frame);
  const visible = focus !== "hidden" && motion.presence > 0.05 && !element.bleed && element.type !== "flow";
  return { visible, focus, rect: motion.rect, opacity: motion.presence };
}

export function uniqueId(base: string, existing: Set<string>): string {
  let candidate = base;
  let n = 1;
  while (existing.has(candidate)) {
    candidate = `${base}-${n}`;
    n += 1;
  }
  return candidate;
}

/** Builds a new valid scene for the given template from the scaffold. */
export function createScene(kind: Template, existingSceneIds: string[], index: number): SceneSpec {
  const scaffold = scaffoldSpec({ template: kind, id: "scratch" });
  const sourceId = existingSceneIds.includes("scene") ? undefined : "scene";
  const scene: SceneSpec = structuredClone(scaffold.scenes[0] as SceneSpec);
  scene.id = sourceId ?? uniqueId("scene", new Set(existingSceneIds));
  scene.purpose = `新场景 ${index + 1}`;
  scene.transitionIn = { type: "cut", durationFrames: 0 };
  scene.durationFrames = kind === "mechanism" ? 150 : 150;
  scene.actions = scene.actions.map((action) => ({
    ...action,
    id: uniqueId(`${scene.id}-${action.id}`, new Set(existingSceneIds)),
  }));
  return scene;
}

export function duplicateScene(scene: SceneSpec, existingSceneIds: string[]): SceneSpec {
  const copy = structuredClone(scene) as SceneSpec;
  copy.id = uniqueId(`${scene.id}-copy`, new Set(existingSceneIds));
  copy.purpose = `${scene.purpose}（副本）`;
  copy.transitionIn = { type: "fade", durationFrames: 6 };
  copy.actions = copy.actions.map((action, index) => ({
    ...action,
    id: uniqueId(`${copy.id}-${index}`, new Set(existingSceneIds)),
  }));
  return copy;
}

export function actionLabel(action: Action): string {
  switch (action.kind) {
    case "enter":
      return "进入";
    case "exit":
      return "退出";
    case "move":
      return "移动";
    case "state":
      return "状态";
    case "focus":
      return "焦点";
    case "flow":
      return "流转";
    case "highlight":
      return "高亮行";
    case "output":
      return "显示输出";
    case "type":
      return "打字";
    case "click":
      return "点击";
    case "scroll":
      return "滚动";
    case "caption":
      return "字幕";
    case "audio":
      return "音效";
    case "camera":
      return "镜头";
    case "chart":
      return "图表";
    case "variable":
      return "变量";
  }
}

export function actionHasDuration(kind: Action["kind"]): boolean {
  return kind !== "state" && kind !== "focus" && kind !== "variable";
}

export function actionTargetId(action: Action): string | null {
  return "targetId" in action ? action.targetId : null;
}

function rangeOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** Effective [start, end) with zero-length actions treated as one frame. */
export function effective(start: number, duration: number): [number, number] {
  return duration > 0 ? [start, start + duration] : [start, start + 1];
}

/**
 * Checks whether moving/resizing an action would overlap another action of the
 * same kind on the same target (or camera globally) inside the scene.
 */
export function findActionOverlap(
  scene: SceneSpec,
  kind: Action["kind"],
  targetId: string | null,
  start: number,
  duration: number,
  excludeActionId?: string,
): Action | null {
  const [aStart, aEnd] = effective(start, duration);
  for (const other of scene.actions) {
    if (other.id === excludeActionId) continue;
    if (other.kind !== kind) continue;
    if (kind === "camera") {
      // camera actions never overlap any camera action
    } else if (actionTargetId(other) !== targetId) continue;
    const [bStart, bEnd] = effective(other.atFrame, other.durationFrames);
    if (rangeOverlap(aStart, aEnd, bStart, bEnd)) return other;
  }
  return null;
}

/** Clamps a scene duration so its own transition and the next scene stay valid. */
export function clampSceneDuration(spec: VideoSpec, index: number, nextDuration: number): number {
  const scene = spec.scenes[index];
  if (!scene) return 1;
  const min = Math.max(
    1,
    scene.transitionIn.durationFrames + 1,
    (spec.scenes[index + 1]?.transitionIn.durationFrames ?? 0) + 1,
  );
  let lowerBound = min;
  // keep existing actions inside the scene
  for (const action of scene.actions) {
    lowerBound = Math.max(lowerBound, action.atFrame + action.durationFrames + 1);
  }
  return Math.max(lowerBound, Math.round(nextDuration));
}

export function defaultAction(kind: Action["kind"], targetId: string, atFrame: number, element?: SceneElement): Action | null {
  const base = { id: "", atFrame, durationFrames: 12, easing: "easeInOut" as const };
  switch (kind) {
    case "enter":
      return { ...base, id: "enter", kind: "enter", targetId, durationFrames: 10 };
    case "exit":
      return { ...base, id: "exit", kind: "exit", targetId, durationFrames: 10 };
    case "move":
      return { ...base, id: "move", kind: "move", targetId, durationFrames: 24, payload: { to: { x: 0, y: 0 } } };
    case "state": {
      const from =
        element?.type === "ui"
          ? element.initialState
          : element?.type === "node"
            ? element.badge ?? "idle"
            : "idle";
      return { ...base, id: "state", kind: "state", targetId, durationFrames: 0, payload: { from, to: "更新" } };
    }
    case "focus":
      return { ...base, id: "focus", kind: "focus", durationFrames: 0, payload: { ids: [targetId], mode: "active" } };
    case "camera":
      return { ...base, id: "camera", kind: "camera", durationFrames: 30, payload: { targetId, preset: "detail" } };
    case "flow":
      return element?.type === "flow"
        ? {
            ...base,
            id: "flow",
            kind: "flow",
            targetId,
            durationFrames: 30,
            payload: { fromNodeId: element.edges[0]?.fromId ?? "", toNodeId: element.edges[0]?.toId ?? "" },
          }
        : null;
    case "highlight":
      return element?.type === "code"
        ? { ...base, id: "highlight", kind: "highlight", targetId, durationFrames: 20, payload: { line: 0 } }
        : null;
    case "output":
      return element?.type === "code"
        ? { ...base, id: "output", kind: "output", targetId, durationFrames: 10, payload: { count: 1 } }
        : null;
    case "variable":
      return element?.type === "code" && element.variables[0]
        ? { ...base, id: "variable", kind: "variable", targetId, durationFrames: 0, payload: { name: element.variables[0].name, value: "?" } }
        : null;
    case "type":
      return element?.type === "ui"
        ? { ...base, id: "type", kind: "type", targetId, durationFrames: 24, payload: { rowIndex: 0, text: "输入" } }
        : null;
    case "click":
      return element?.type === "ui"
        ? { ...base, id: "click", kind: "click", targetId, durationFrames: 12, payload: { rowIndex: 0 } }
        : null;
    case "scroll":
      return element?.type === "ui"
        ? { ...base, id: "scroll", kind: "scroll", targetId, durationFrames: 20, payload: { offset: 60 } }
        : null;
    case "chart":
      return element?.type === "chart"
        ? { ...base, id: "chart", kind: "chart", targetId, durationFrames: 30, payload: { reveal: element.categories.length } }
        : null;
    case "caption":
      return { ...base, id: "caption", kind: "caption", durationFrames: 60, payload: { text: "新字幕" } };
    case "audio":
      return null;
    default:
      return null;
  }
}

export function formatFrameTime(frame: number, fps: number): string {
  const sec = frame / fps;
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(2).padStart(5, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function diagText(diagnostics: Diagnostic[]): string {
  return formatDiagnostics(diagnostics);
}

export const TEMPLATES: readonly Template[] = TemplateSchema.options;

export function layeredElements(elements: SceneElement[]): SceneElement[] {
  return [...elements].sort((a, b) => b.layer - a.layer);
}

export function compiledActionsOfScene(timeline: Timeline | null, sceneId: string | null): CompiledAction[] {
  if (!timeline || !sceneId) return [];
  return timeline.actions.filter((entry) => entry.sceneId === sceneId);
}

/**
 * Human-readable JSON with small objects/arrays kept inline. Huge VideoSpecs
 * (e.g. thousands of SVG keyframes) stay editable in a single textarea without
 * tens of thousands of lines, which also avoids pathological textarea layout
 * cost in recent Chromium versions.
 */
export function formatJsonForEditor(value: unknown, maxInlineLength = 140): string {
  const format = (current: unknown, indent: number): string => {
    const compact = JSON.stringify(current);
    if (compact === undefined) return "null";
    if (current === null || typeof current !== "object") return compact;
    if (compact.length <= maxInlineLength) return compact;
    const pad = "  ".repeat(indent + 1);
    const close = "  ".repeat(indent);
    if (Array.isArray(current)) {
      if (current.length === 0) return "[]";
      const items = current
        .map((item) => JSON.stringify(item) === undefined ? null : item)
        .map((item) => pad + format(item, indent + 1));
      return `[\n${items.join(",\n")}\n${close}]`;
    }
    const entries = Object.entries(current as Record<string, unknown>).filter(([, item]) => JSON.stringify(item) !== undefined);
    if (entries.length === 0) return "{}";
    return `{\n${entries.map(([key, item]) => `${pad}${JSON.stringify(key)}: ${format(item, indent + 1)}`).join(",\n")}\n${close}}`;
  };
  return format(value, 0);
}
