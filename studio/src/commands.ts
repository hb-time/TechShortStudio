import type { Action } from "../../src/schema/actions";
import type { SceneElement } from "../../src/schema/elements";
import type { SvgElement } from "../../src/schema/elements";
import type { SvgDefs, SvgKeyframe, SvgNode, SvgStrokeLink, SvgTrack } from "../../src/schema/svg";
import type { Asset, SceneSpec } from "../../src/schema/scene";
import { VideoSpecSchema, type VideoSpec } from "../../src/schema/spec";
import { compileSpec } from "../../src/compiler/compile";
import { formatDiagnostics } from "../../src/schema/diagnostics";
import { safeAreaRect } from "../../src/theme/layout";
import { getTheme } from "../../src/theme/themes";
import { trackValue } from "../../src/svg/evaluate";
import { expressionReferences, resolveBindings } from "../../src/compiler/bindings";
import type { ParameterBinding } from "../../src/schema/bindings";
import { applyMusicPolicy, type MusicPolicy } from "../../src/compiler/musicPolicy";
import { sampleFollowGuide } from "../../src/compiler/followGuide";
import { MOTION_PRESET_PROFILES, buildMotionPresetTracks, type MotionPresetKind, type MotionPresetOptions } from "../../src/motion/presetParams";
import { buildStaggerTracks, type StaggerEasing, type StaggerOrder, type StaggerProperty } from "../../src/motion/stagger";

/**
 * Pure command/patch layer for the Studio editor.
 *
 * Commands receive the current VideoSpec and return a new validated spec or a
 * concrete error. They never mutate the input. The store applies one command
 * per undo transaction, so invalid frame ranges / overlaps / locked objects
 * cannot leave a half-applied edit behind.
 */

export interface CommandContext {
  /** Element ids locked in the editor; any command touching them is rejected. */
  lockedElementIds?: string[];
  /** Action ids locked in the editor. */
  lockedActionIds?: string[];
}

export type AlignMode = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";

export type EditorCommand =
  | { type: "addElement"; sceneId: string; element: SceneElement; asset?: Asset }
  | { type: "updateElement"; sceneId: string; elementId: string; patch: Record<string, unknown> }
  | { type: "moveElements"; sceneId: string; elementIds: string[]; dx: number; dy: number }
  | { type: "deleteElements"; sceneId: string; elementIds: string[] }
  | { type: "duplicateElements"; sceneId: string; elementIds: string[]; offset?: { x: number; y: number } }
  | { type: "alignElements"; sceneId: string; elementIds: string[]; mode: AlignMode }
  | { type: "distributeElements"; sceneId: string; elementIds: string[]; axis: "x" | "y" }
  | { type: "addAction"; sceneId: string; action: Action; asset?: Asset }
  | { type: "updateAction"; sceneId: string; actionId: string; patch: Record<string, unknown> }
  | { type: "moveAction"; sceneId: string; actionId: string; atFrame?: number; durationFrames?: number }
  | { type: "moveActions"; actionIds: string[]; frameDelta: number }
  | { type: "scaleActions"; actionIds: string[]; factor: number }
  | { type: "trimAudioClip"; sceneId: string; actionId: string; edge: "left" | "right"; deltaFrames: number }
  | { type: "splitCaption"; sceneId: string; actionId: string; splitAtFrame: number }
  | { type: "deleteActions"; actionIds: string[] }
  | { type: "duplicateActions"; actionIds: string[] }
  | { type: "updateNarration"; narrationId: string; patch: Record<string, unknown> }
  | { type: "updateMusic"; patch: Record<string, unknown> }
  | { type: "updateScene"; sceneId: string; patch: Record<string, unknown> }
  | {
      type: "updateSvgNode";
      sceneId: string;
      elementId: string;
      nodeId: string;
      patch: {
        name?: string;
        hidden?: boolean;
        transform?: Partial<SvgNode["transform"]>;
        style?: Partial<SvgNode["style"]>;
        geometry?: Partial<SvgNode["geometry"]>;
        repeat?: Partial<SvgNode["repeat"]>;
        pathMotion?: SvgNode["pathMotion"];
        morph?: SvgNode["morph"] | null;
      };
    }
  | { type: "addSvgTrack"; sceneId: string; elementId: string; track: SvgTrack }
  | { type: "addSvgTracks"; sceneId: string; elementId: string; tracks: SvgTrack[] }
  | { type: "updateSvgTrack"; sceneId: string; elementId: string; trackId: string; patch: Partial<SvgTrack> }
  | { type: "addSvgKeyframe"; sceneId: string; elementId: string; trackId: string; keyframe: SvgKeyframe }
  | {
      type: "updateSvgKeyframe";
      sceneId: string;
      elementId: string;
      trackId: string;
      frame: number;
      patch: Partial<SvgKeyframe>;
    }
  | {
      type: "updateSvgKeyframes";
      sceneId: string;
      elementId: string;
      updates: { trackId: string; frame: number; patch: Partial<SvgKeyframe> }[];
    }
  | { type: "setSvgLinkEnabled"; sceneId: string; elementId: string; linkId: string; enabled: boolean }
  | { type: "deleteSvgKeyframes"; sceneId: string; elementId: string; items: { trackId: string; frame: number }[] }
  | { type: "moveSvgKeyframes"; sceneId: string; elementId: string; items: { trackId: string; frame: number }[]; deltaFrames: number }
  | {
      type: "retimeSegment";
      sceneId: string;
      elementId: string;
      startFrame: number;
      endFrame: number;
      newEndFrame: number;
      /** element = that SVG element only; scene = every SVG element, link,
       *  action (camera zoom stages, audio, caption) in the scene. */
      scope?: "element" | "scene";
      /** keep = preserve scene duration (grow only if needed); sync = shift scene
       *  duration by the retime delta; trim = cut scene to the last effective frame. */
      durationMode?: "keep" | "sync" | "trim";
      /** Explicit background-music handling when retiming a scene. */
      musicPolicy?: MusicPolicy;
    }
  | { type: "setBinding"; binding: ParameterBinding }
  | { type: "removeBinding"; bindingId: string }
  | {
      type: "rebakeFollowGuide";
      sceneId: string;
      elementId: string;
      actionId: string;
      sourceNodeId: string;
      guideNodeId?: string;
      offsetX?: number;
      offsetY?: number;
      noClamp?: boolean;
    }
  | { type: "batch"; commands: EditorCommand[]; label?: string }
  | { type: "duplicateSvgKeyframes"; sceneId: string; elementId: string; items: { trackId: string; frame: number }[]; offsetFrames?: number }
  | { type: "groupSvgNodes"; sceneId: string; elementId: string; nodeIds: string[] }
  | { type: "ungroupSvgNode"; sceneId: string; elementId: string; nodeId: string }
  | {
      type: "replaceSvgSource";
      sceneId: string;
      elementId: string;
      asset: Asset;
      viewBox: { x: number; y: number; w: number; h: number };
      nodes: SvgNode[];
      defs: SvgDefs;
    }
  | {
      type: "applyMotionPreset";
      sceneId: string;
      elementId: string;
      kind: MotionPresetKind;
      nodeId: string;
      options?: Partial<Omit<MotionPresetOptions, "sceneDurationFrames">>;
    }
  | {
      type: "applyStagger";
      sceneId: string;
      elementId: string;
      nodeIds: string[];
      options: {
        property: StaggerProperty;
        order: StaggerOrder;
        durationFrames: number;
        staggerFrames: number;
        easing?: StaggerEasing;
        startFrame?: number;
        from?: number;
        to?: number;
        idPrefix?: string;
      };
    };

export type CommandResult =
  | {
      ok: true;
      spec: VideoSpec;
      createdElementIds?: string[];
      createdActionIds?: string[];
      message?: string;
    }
  | { ok: false; code: string; error: string };

function fail(code: string, error: string): CommandResult {
  return { ok: false, code, error };
}

function clone<T>(value: T): T {
  return structuredClone(value) as T;
}

function findScene(spec: VideoSpec, sceneId: string): SceneSpec | undefined {
  return spec.scenes.find((scene) => scene.id === sceneId);
}

function findAction(spec: VideoSpec, actionId: string, sceneId?: string): { scene: SceneSpec; action: Action; index: number } | null {
  for (const scene of spec.scenes) {
    if (sceneId && scene.id !== sceneId) continue;
    const index = scene.actions.findIndex((action) => action.id === actionId);
    if (index >= 0) return { scene, action: scene.actions[index] as Action, index };
  }
  return null;
}

function findSvgElement(scene: SceneSpec, elementId: string): SvgElement | null {
  const element = scene.elements.find((item) => item.id === elementId);
  return element?.type === "svg" ? element : null;
}

function findSvgNode(nodes: SvgElement["nodes"], nodeId: string): SvgElement["nodes"][number] | null {
  for (const node of nodes) {
    if (node.id === nodeId) return node;
    const nested = findSvgNode(node.children, nodeId);
    if (nested) return nested;
  }
  return null;
}

function findSvgParent(nodes: SvgElement["nodes"], nodeId: string, parent: SvgElement["nodes"][number] | null = null): { list: SvgElement["nodes"]; index: number; parent: SvgElement["nodes"][number] | null } | null {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index] as SvgElement["nodes"][number];
    if (node.id === nodeId) return { list: nodes, index, parent };
    const nested = findSvgParent(node.children, nodeId, node);
    if (nested) return nested;
  }
  return null;
}

function collectSvgIds(nodes: SvgElement["nodes"], target = new Set<string>()): Set<string> {
  for (const node of nodes) {
    target.add(node.id);
    collectSvgIds(node.children, target);
  }
  return target;
}

function sortKeyframes(track: SvgTrack): void {
  track.keyframes.sort((a, b) => a.frame - b.frame);
}

function svgKeyframeTarget(sceneId: string, elementId: string, spec: VideoSpec, trackId: string): { scene: SceneSpec; element: SvgElement; track: SvgTrack } | null {
  const scene = findScene(spec, sceneId);
  if (!scene) return null;
  const element = findSvgElement(scene, elementId);
  if (!element) return null;
  const track = element.tracks.find((item) => item.id === trackId);
  if (!track) return null;
  return { scene, element, track };
}

// ------------------------------------------------- stroke link (opt-in) ------
interface StrokePair {
  link: SvgStrokeLink;
  trimTrack: SvgTrack;
  penTrack: SvgTrack;
}

/** 该轨道所属、且已启用的笔画联动；未启用时返回 null（两条轨道各自独立）。 */
function strokePairForTrack(element: SvgElement, trackId: string): StrokePair | null {
  for (const link of element.links ?? []) {
    if (!link.enabled) continue;
    const trimTrack = element.tracks.find((track) => track.targetId === link.pathNodeId && track.property === "trimEnd");
    const penTrack = element.tracks.find((track) => track.targetId === link.penNodeId && track.property === "pathProgress");
    if (!trimTrack || !penTrack) continue;
    if (trimTrack.id === trackId || penTrack.id === trackId) return { link, trimTrack, penTrack };
  }
  return null;
}

function trimProgress(element: SvgElement, pathNodeId: string, frame: number): number {
  const value = trackValue(element, pathNodeId, "trimEnd", frame);
  return typeof value === "number" ? value : 0;
}

/**
 * 把登记的事件组按「触发点进度不变」整体平移：
 * - 每组只认一个 trigger 关键帧（命中 / 交点 / 转折 / 计数切换），进度是设计时写死的弧长比例；
 * - 触发点落到新曲线中第一个到达该进度的帧（绝不提前），二次编辑不会累积漂移；
 * - 组内所有关键帧用同一个 delta 平移，起手/回位/闪光时长因此保持不变，不会交叉或重复；
 * - 组与组之间的帧冲突时，整组顺延 1 帧，而不是拆开单个关键帧。
 */
function remapStrokeEvents(
  element: SvgElement,
  pair: StrokePair,
  captured: Array<{ group: string; trackId: string; frame: number; trigger: boolean; progress: number }>,
  oldEnd: number,
  newEnd: number,
  maxFrame: number,
  actions?: Action[],
  patchedFrames?: Map<string, number>,
): void {
  const groups = new Map<string, typeof captured>();
  for (const event of captured) {
    const list = groups.get(event.group) ?? [];
    list.push(event);
    groups.set(event.group, list);
  }
  const trigger = (entries: typeof captured) => entries.find((event) => event.trigger);
  const ordered = [...groups.entries()].sort((left, right) => {
    const a = trigger(left[1]);
    const b = trigger(right[1]);
    return (a?.progress ?? 0) - (b?.progress ?? 0) || (a?.frame ?? 0) - (b?.frame ?? 0);
  });
  const registered = new Set(captured.map((event) => `${event.trackId}@${event.frame}`));
  for (const [key, frame] of patchedFrames ?? []) registered.add(`${key.split("@")[0]}@${frame}`);
  const placed = new Map<string, Set<number>>();
  const results: typeof captured = [];

  for (const [, entries] of ordered) {
    const point = trigger(entries);
    if (!point) {
      for (const event of entries) results.push({ ...event });
      continue;
    }
    let newTrigger: number;
    if (point.progress <= 1e-9) {
      newTrigger = point.frame;
    } else if (point.progress >= 0.9999) {
      newTrigger = point.frame + (newEnd - oldEnd);
    } else {
      const scanEnd = pair.trimTrack.keyframes[pair.trimTrack.keyframes.length - 1]?.frame ?? newEnd;
      newTrigger = scanEnd;
      for (let frame = 0; frame <= scanEnd; frame += 1) {
        if (trimProgress(element, pair.link.pathNodeId, frame) >= point.progress - 1e-9) {
          newTrigger = frame;
          break;
        }
      }
    }
    const ownByTrack = new Map<string, Set<number>>();
    for (const event of entries) {
      const set = ownByTrack.get(event.trackId) ?? new Set<number>();
      set.add(event.frame);
      ownByTrack.set(event.trackId, set);
    }
    const conflict = (shift: number) =>
      entries.some((event) => {
        const target = event.frame + shift;
        if (target < 0 || target > maxFrame) return true;
        if ((placed.get(event.trackId) ?? new Set<number>()).has(target)) return true;
        const track = element.tracks.find((item) => item.id === event.trackId);
        const clash = (track?.keyframes ?? []).find((key) => key.frame === target);
        return Boolean(clash && !registered.has(`${event.trackId}@${clash.frame}`));
      });
    let shift = newTrigger - point.frame;
    let guard = 0;
    while (conflict(shift) && guard < 24) {
      shift += 1;
      guard += 1;
    }
    const resolved: Array<{ event: (typeof entries)[number]; track: SvgTrack; key: SvgKeyframe; target: number }> = [];
    for (const event of entries) {
      const track = element.tracks.find((item) => item.id === event.trackId);
      const key =
        track?.keyframes.find((item) => item.frame === event.frame) ??
        track?.keyframes.find((item) => item.frame === patchedFrames?.get(`${event.trackId}@${event.frame}`));
      if (!track || !key) {
        results.push({ ...event });
        continue;
      }
      resolved.push({ event, track, key, target: Math.min(maxFrame, Math.max(0, event.frame + shift)) });
    }
    for (const item of resolved) {
      item.key.frame = item.target;
      const set = placed.get(item.event.trackId) ?? new Set<number>();
      set.add(item.target);
      placed.set(item.event.trackId, set);
      results.push({ ...item.event, frame: item.target });
    }
    for (const track of new Set(resolved.map((item) => item.track))) sortKeyframes(track);
  }
  pair.link.events = results;
  if (actions) {
    const arrive = results.find((event) => event.group === `${pair.link.id}-arrive` && event.trigger)?.frame;
    const complete = results.find((event) => event.group === `${pair.link.id}-end` && event.trigger)?.frame;
    const pourAudio = pair.link.audioActionId
      ? actions.find((item) => item.id === pair.link.audioActionId && item.kind === "audio")
      : undefined;
    if (pourAudio && typeof arrive === "number" && typeof complete === "number" && complete >= arrive) {
      pourAudio.atFrame = arrive;
      pourAudio.durationFrames = complete - arrive + 1;
    }
    const completionAudio = pair.link.completionAudioActionId
      ? actions.find((item) => item.id === pair.link.completionAudioActionId && item.kind === "audio")
      : undefined;
    if (completionAudio && typeof complete === "number") completionAudio.atFrame = complete;
  }
}

/**
 * 批量关键帧修改：先对每条笔画抓一次进度快照，再镜像写入两条轨道，最后统一重算派生事件。
 * 一次命令 = 一次 undo；批内不会出现「中间曲线」把事件带偏。
 */
function applySvgKeyframeBatch(
  element: SvgElement,
  updates: Array<{ trackId: string; frame: number; patch: Partial<SvgKeyframe> }>,
  maxFrame: number,
  actions?: Action[],
): string | null {
  const states = new Map<string, { pair: StrokePair; captured: Array<{ group: string; trackId: string; frame: number; trigger: boolean; progress: number }>; oldEnd: number; newEnd: number }>();
  for (const update of updates) {
    const pair = strokePairForTrack(element, update.trackId);
    if (!pair || states.has(pair.link.id)) continue;
    const trimUpdate = updates.find((item) => item.trackId === pair.trimTrack.id && typeof item.patch.frame === "number");
    const last = pair.trimTrack.keyframes[pair.trimTrack.keyframes.length - 1]?.frame ?? update.frame;
    const movedEnd = trimUpdate && trimUpdate.frame === last ? trimUpdate.patch.frame! : last;
    states.set(pair.link.id, {
      pair,
      captured: pair.link.events.map((event) => ({ ...event })),
      oldEnd: last,
      newEnd: movedEnd,
    });
  }
  for (const update of updates) {
    const track = element.tracks.find((item) => item.id === update.trackId);
    if (!track) return `属性轨道 ${update.trackId} 不存在`;
    const keyframe = track.keyframes.find((item) => item.frame === update.frame);
    if (!keyframe) return `轨道 ${update.trackId} 在帧 ${update.frame} 没有关键帧`;
    Object.assign(keyframe, update.patch);
    sortKeyframes(track);
    const pair = strokePairForTrack(element, track.id);
    if (pair) {
      const other = track.id === pair.trimTrack.id ? pair.penTrack : pair.trimTrack;
      const otherKey = other.keyframes.find((item) => item.frame === update.frame);
      if (otherKey) {
        Object.assign(otherKey, update.patch);
        sortKeyframes(other);
      }
    }
  }
  for (const [, state] of states) {
    const patched = new Map<string, number>();
    for (const update of updates) {
      if (!state.pair.link.events.some((event) => event.trackId === update.trackId)) continue;
      const patchedFrame = typeof update.patch.frame === "number" ? update.patch.frame : update.frame;
      patched.set(`${update.trackId}@${update.frame}`, patchedFrame);
      // The mirror write lands on the paired pen/trim track with the same patch.
      const pair = strokePairForTrack(element, update.trackId);
      const mirrored = pair ? (update.trackId === pair.trimTrack.id ? pair.penTrack : pair.trimTrack) : null;
      if (mirrored) patched.set(`${mirrored.id}@${update.frame}`, patchedFrame);
    }
    remapStrokeEvents(element, state.pair, state.captured, state.oldEnd, state.newEnd, maxFrame, actions, patched);
  }
  return null;
}

/**
 * 一次关键帧修改。若轨道属于启用的笔画联动：
 * 1) 同一补丁（时间/数值/缓动）写到另一条轨道；2) 按进度重算派生事件。全部在同一命令里。
 */
function applySvgKeyframeUpdate(
  element: SvgElement,
  track: SvgTrack,
  frame: number,
  patch: Partial<SvgKeyframe>,
  maxFrame: number,
  actions?: Action[],
): string | null {
  return applySvgKeyframeBatch(element, [{ trackId: track.id, frame, patch }], maxFrame, actions);
}

function allActionIds(spec: VideoSpec): Set<string> {
  return new Set(spec.scenes.flatMap((scene) => scene.actions.map((action) => action.id)));
}

function allElementIds(spec: VideoSpec): Set<string> {
  return new Set(spec.scenes.flatMap((scene) => scene.elements.map((element) => element.id)));
}

function bindingForKeyframe(
  spec: VideoSpec,
  sceneId: string,
  elementId: string,
  trackId: string,
  frame: number,
): ParameterBinding | undefined {
  return (spec.bindings ?? []).find(
    (binding) =>
      binding.enabled !== false &&
      binding.target.kind === "svgKeyframe" &&
      binding.target.sceneId === sceneId &&
      binding.target.elementId === elementId &&
      binding.target.trackId === trackId &&
      binding.target.frame === frame,
  );
}

function updateBindingFrames(
  spec: VideoSpec,
  sceneId: string,
  elementId: string,
  trackId: string,
  oldFrame: number,
  newFrame: number,
): void {
  for (const binding of spec.bindings ?? []) {
    if (
      binding.target.kind === "svgKeyframe" &&
      binding.target.sceneId === sceneId &&
      binding.target.elementId === elementId &&
      binding.target.trackId === trackId &&
      binding.target.frame === oldFrame
    ) {
      binding.target.frame = newFrame;
    }
  }
}

function uniqueId(base: string, used: Set<string>): string {
  let candidate = base;
  let index = 1;
  while (used.has(candidate)) {
    candidate = `${base}-${index}`;
    index += 1;
  }
  used.add(candidate);
  return candidate;
}

function isLocked(context: CommandContext, elementIds: string[] = [], actionIds: string[] = []): string | null {
  const lockedElements = new Set(context.lockedElementIds ?? []);
  const lockedActions = new Set(context.lockedActionIds ?? []);
  for (const id of elementIds) if (lockedElements.has(id)) return `元素 ${id} 已锁定`;
  for (const id of actionIds) if (lockedActions.has(id)) return `动作 ${id} 已锁定`;
  return null;
}

function overlapsOtherAction(
  scene: SceneSpec,
  action: Action,
  exclude?: string | Set<string>,
): string | null {
  const excludeIds = typeof exclude === "string" ? new Set([exclude]) : exclude;
  const targetId = "targetId" in action ? action.targetId : null;
  for (const other of scene.actions) {
    if (excludeIds?.has(other.id)) continue;
    if (other.kind !== action.kind) continue;
    if (action.kind === "flow" && other.kind === "flow" && action.atFrame === other.atFrame) continue;
    if (action.kind !== "camera" && actionTargetIdOf(other) !== targetId) continue;
    const [aStart, aEnd] = [action.atFrame, action.atFrame + Math.max(1, action.durationFrames)];
    const [bStart, bEnd] = [other.atFrame, other.atFrame + Math.max(1, other.durationFrames)];
    if (aStart < bEnd && bStart < aEnd) {
      return `与已有动作 ${other.id}（${other.kind}）在 [${other.atFrame}, ${other.atFrame + Math.max(1, other.durationFrames)} ) 帧重叠`;
    }
  }
  return null;
}

function actionTargetIdOf(action: Action): string | null {
  return "targetId" in action ? action.targetId : null;
}

function actionFrameError(scene: SceneSpec, action: Action): string | null {
  if (!Number.isInteger(action.atFrame) || action.atFrame < 0) return `起始帧 ${action.atFrame} 必须是非负整数`;
  if (!Number.isInteger(action.durationFrames) || action.durationFrames < 0) return `时长 ${action.durationFrames} 必须是整数`;
  if (action.atFrame >= scene.durationFrames) {
    return `起始帧 ${action.atFrame} 必须小于场景时长 ${scene.durationFrames}`;
  }
  if (action.atFrame + action.durationFrames > scene.durationFrames) {
    return `结束帧 ${action.atFrame + action.durationFrames} 超出场景时长 ${scene.durationFrames}`;
  }
  return null;
}

function actionTargetError(scene: SceneSpec, action: Action): string | null {
  if (!("targetId" in action)) return null;
  if (!scene.elements.some((element) => element.id === action.targetId)) {
    return `动作目标 ${action.targetId} 不存在`;
  }
  return null;
}

function clampRect(spec: VideoSpec, element: SceneElement, dx: number, dy: number): SceneElement {
  const next = clone(element);
  next.rect = {
    ...next.rect,
    x: Math.max(0, Math.min(spec.output.width - next.rect.w, Math.round(next.rect.x + dx))),
    y: Math.max(0, Math.min(spec.output.height - next.rect.h, Math.round(next.rect.y + dy))),
  };
  return next;
}

function validateResult(spec: VideoSpec, beforeCompiled: boolean, command: string): CommandResult {
  const parsed = VideoSpecSchema.safeParse(spec);
  if (!parsed.success) {
    return fail("SCHEMA_INVALID", `${command}: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`).join("; ")}`);
  }
  const resolved = resolveBindings(parsed.data);
  if (!resolved.ok) {
    return fail("BINDING_INVALID", `${command}: ${formatDiagnostics(resolved.diagnostics)}`);
  }
  const compiled = compileSpec(resolved.spec);
  if (!compiled.ok && beforeCompiled) {
    return fail("COMPILE_INVALID", `${command}: ${formatDiagnostics(compiled.diagnostics)}`);
  }
  return { ok: true, spec: resolved.spec };
}

export interface CommandSelection {
  sceneId: string | null;
  elementId: string | null;
  elementIds: string[];
  actionId: string | null;
  actionIds: string[];
}

function selectionForElements(sceneId: string, elementIds: string[], actionIds: string[] = []): CommandSelection {
  return {
    sceneId,
    elementId: elementIds[0] ?? null,
    elementIds,
    actionId: actionIds[0] ?? null,
    actionIds,
  };
}

/** Applies exactly one editor command to a cloned spec. */
export function applyEditorCommand(spec: VideoSpec, command: EditorCommand, context: CommandContext = {}): CommandResult {
  // Copy/paste is a normal command: the store never leaves partial mutations.
  const draft = clone(spec);
  const beforeCompiled = compileSpec(spec).ok;

  switch (command.type) {
    case "batch": {
      if (command.commands.length === 0) return fail("EMPTY_BATCH", "批量事务没有命令");
      let current = draft;
      for (let index = 0; index < command.commands.length; index += 1) {
        const sub = command.commands[index] as EditorCommand;
        if (sub.type === "batch") return fail("NESTED_BATCH", "批量事务不能嵌套");
        const result = applyEditorCommand(current, sub, context);
        if (!result.ok) {
          return fail(result.code, `batch[${index}] ${sub.type}: ${result.error}`);
        }
        current = result.spec;
      }
      return validateResult(current, beforeCompiled, `batch(${command.commands.length})`);
    }
    case "setBinding": {
      const binding = clone(command.binding);
      const list = draft.bindings ?? [];
      const index = list.findIndex((item) => item.id === binding.id);
      if (index >= 0) list[index] = binding;
      else list.push(binding);
      draft.bindings = list;
      return validateResult(draft, beforeCompiled, `setBinding ${binding.id}`);
    }
    case "removeBinding": {
      const list = draft.bindings ?? [];
      if (!list.some((item) => item.id === command.bindingId)) return fail("BINDING_NOT_FOUND", `绑定 ${command.bindingId} 不存在`);
      let kept = list.filter((item) => item.id !== command.bindingId);
      let changed = true;
      while (changed) {
        changed = false;
        const ids = new Set(kept.map((item) => item.id));
        const next = kept.filter((item) => {
          if (!item.expression?.trim()) return true;
          try {
            return expressionReferences(item.expression).every((ref) => ids.has(ref));
          } catch {
            return false;
          }
        });
        if (next.length !== kept.length) {
          kept = next;
          changed = true;
        }
      }
      if (kept.length > 0) draft.bindings = kept;
      else delete draft.bindings;
      return validateResult(draft, beforeCompiled, `removeBinding ${command.bindingId}`);
    }
    case "rebakeFollowGuide": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      const action = scene.actions.find((item) => item.id === command.actionId);
      if (!action || action.kind !== "camera") return fail("ACTION_NOT_FOUND", `相机动作 ${command.actionId} 不存在`);
      if (!action.payload.follow) return fail("NOT_FOLLOW", "只有 follow 相机动作可以重烘焙引导关键帧");
      const guideNodeId = command.guideNodeId ?? action.payload.follow.nodeId;
      const result = sampleFollowGuide({
        action,
        element,
        sourceNodeId: command.sourceNodeId,
        guideNodeId,
        sceneDurationFrames: scene.durationFrames,
        width: draft.output.width,
        height: draft.output.height,
        offsetX: command.offsetX,
        offsetY: command.offsetY,
        noClamp: command.noClamp,
      });
      if (!result.ok) return fail(result.code, result.error);
      for (const [property, keys] of [["x", result.xKeys], ["y", result.yKeys]] as const) {
        const existing = element.tracks.find((track) => track.targetId === guideNodeId && track.property === property && track.stopIndex === undefined);
        if (existing) {
          existing.keyframes = keys;
        } else {
          const used = new Set(element.tracks.map((track) => track.id));
          let id = `${guideNodeId}-${property}`.replace(/[^A-Za-z0-9._-]/g, "-");
          let suffix = 1;
          while (used.has(id)) {
            id = `${id}-${suffix}`;
            suffix += 1;
          }
          element.tracks.push({ id, targetId: guideNodeId, property, keyframes: keys });
        }
      }
      const validated = validateResult(draft, beforeCompiled, "rebakeFollowGuide");
      return validated.ok ? { ...validated, message: `已重烘焙 ${guideNodeId} 的相机引导（${result.frames} 帧采样，来自 ${command.sourceNodeId}）` } : validated;
    }
    case "updateElement": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = scene.elements.find((item) => item.id === command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `元素 ${command.elementId} 不存在`);
      const locked = isLocked(context, [command.elementId]);
      if (locked) return fail("LOCKED", locked);
      if (typeof command.patch.id === "string" && command.patch.id !== element.id) return fail("ID_IMMUTABLE", "不能通过属性补丁修改元素 id");
      if (typeof command.patch.type === "string" && command.patch.type !== element.type) return fail("TYPE_IMMUTABLE", "不能修改元素类型");
      Object.assign(element, command.patch);
      return validateResult(draft, beforeCompiled, "updateElement");
    }
    case "updateSvgNode": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      const node = findSvgNode(element.nodes, command.nodeId);
      if (!node) return fail("NODE_NOT_FOUND", `SVG 节点 ${command.nodeId} 不存在`);
      const locked = isLocked(context, [command.elementId]);
      if (locked) return fail("LOCKED", locked);
      if (command.patch.name !== undefined) node.name = command.patch.name;
      if (command.patch.hidden !== undefined) node.hidden = command.patch.hidden;
      if (command.patch.transform) node.transform = { ...node.transform, ...command.patch.transform };
      if (command.patch.style) node.style = { ...node.style, ...command.patch.style };
      if (command.patch.geometry) node.geometry = { ...node.geometry, ...command.patch.geometry };
      if (command.patch.repeat) node.repeat = { ...node.repeat, ...command.patch.repeat };
      if (command.patch.pathMotion !== undefined) node.pathMotion = command.patch.pathMotion;
      if (command.patch.morph === null) delete node.morph;
      else if (command.patch.morph !== undefined) node.morph = command.patch.morph;
      return validateResult(draft, beforeCompiled, "updateSvgNode");
    }
    case "addSvgTrack": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      if (element.tracks.some((track) => track.id === command.track.id)) return fail("DUPLICATE_TRACK", `属性轨道 ${command.track.id} 已存在`);
      if (element.tracks.some((track) => track.targetId === command.track.targetId && track.property === command.track.property && track.stopIndex === command.track.stopIndex)) {
        return fail("TRACK_EXISTS", `${command.track.targetId} 的 ${command.track.property}${command.track.stopIndex === undefined ? "" : ` stop ${command.track.stopIndex}`} 轨道已存在`);
      }
      element.tracks.push(command.track);
      sortKeyframes(command.track);
      return validateResult(draft, beforeCompiled, "addSvgTrack");
    }
    case "addSvgTracks": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      const ids = new Set(element.tracks.map((track) => track.id));
      const slots = new Set(element.tracks.map((track) => `${track.targetId}|${track.property}|${track.stopIndex ?? ""}`));
      for (const track of command.tracks) {
        if (ids.has(track.id)) return fail("DUPLICATE_TRACK", `属性轨道 ${track.id} 已存在`);
        const slot = `${track.targetId}|${track.property}|${track.stopIndex ?? ""}`;
        if (slots.has(slot)) return fail("TRACK_EXISTS", `${track.targetId} 的 ${track.property} 轨道已存在`);
        ids.add(track.id);
        slots.add(slot);
      }
      for (const track of command.tracks) {
        element.tracks.push(track);
        sortKeyframes(track);
      }
      return validateResult(draft, beforeCompiled, "addSvgTracks");
    }
    case "updateSvgTrack": {
      const target = svgKeyframeTarget(command.sceneId, command.elementId, draft, command.trackId);
      if (!target) return fail("TRACK_NOT_FOUND", `属性轨道 ${command.trackId} 不存在`);
      if (command.patch.id !== undefined && command.patch.id !== target.track.id) return fail("ID_IMMUTABLE", "不能通过属性补丁修改轨道 id");
      Object.assign(target.track, command.patch);
      sortKeyframes(target.track);
      return validateResult(draft, beforeCompiled, "updateSvgTrack");
    }
    case "addSvgKeyframe": {
      const target = svgKeyframeTarget(command.sceneId, command.elementId, draft, command.trackId);
      if (!target) return fail("TRACK_NOT_FOUND", `属性轨道 ${command.trackId} 不存在`);
      if (target.track.keyframes.some((keyframe) => keyframe.frame === command.keyframe.frame)) {
        return fail("KEYFRAME_EXISTS", `轨道 ${command.trackId} 在帧 ${command.keyframe.frame} 已有关键帧`);
      }
      target.track.keyframes.push(command.keyframe);
      sortKeyframes(target.track);
      return validateResult(draft, beforeCompiled, "addSvgKeyframe");
    }
    case "updateSvgKeyframe": {
      const target = svgKeyframeTarget(command.sceneId, command.elementId, draft, command.trackId);
      if (!target) return fail("TRACK_NOT_FOUND", `属性轨道 ${command.trackId} 不存在`);
      const binding = bindingForKeyframe(draft, command.sceneId, command.elementId, command.trackId, command.frame);
      if (binding && binding.expression?.trim() && command.patch.value !== undefined) {
        return fail("BOUND_TARGET", `关键帧由绑定 ${binding.id} 驱动；请编辑源参数或先解除绑定`);
      }
      const error = applySvgKeyframeUpdate(target.element, target.track, command.frame, command.patch, target.scene.durationFrames - 1, target.scene.actions);
      if (error) return fail("KEYFRAME_NOT_FOUND", error);
      if (typeof command.patch.frame === "number" && command.patch.frame !== command.frame) {
        updateBindingFrames(draft, command.sceneId, command.elementId, command.trackId, command.frame, command.patch.frame);
      }
      return validateResult(draft, beforeCompiled, "updateSvgKeyframe");
    }
    case "updateSvgKeyframes": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      for (const update of command.updates) {
        const binding = bindingForKeyframe(draft, command.sceneId, command.elementId, update.trackId, update.frame);
        if (binding && binding.expression?.trim() && update.patch.value !== undefined) {
          return fail("BOUND_TARGET", `关键帧由绑定 ${binding.id} 驱动；请编辑源参数或先解除绑定`);
        }
      }
      const error = applySvgKeyframeBatch(element, command.updates, scene.durationFrames - 1, scene.actions);
      if (error) return fail("KEYFRAME_NOT_FOUND", error);
      for (const update of command.updates) {
        if (typeof update.patch.frame === "number" && update.patch.frame !== update.frame) {
          updateBindingFrames(draft, command.sceneId, command.elementId, update.trackId, update.frame, update.patch.frame);
        }
      }
      return validateResult(draft, beforeCompiled, "updateSvgKeyframes");
    }
    case "setSvgLinkEnabled": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      const link = (element.links ?? []).find((item) => item.id === command.linkId);
      if (!link) return fail("LINK_NOT_FOUND", `笔画联动 ${command.linkId} 不存在`);
      link.enabled = command.enabled;
      return validateResult(draft, beforeCompiled, "setSvgLinkEnabled");
    }
    case "deleteSvgKeyframes": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      for (const item of command.items) {
        const track = element.tracks.find((entry) => entry.id === item.trackId);
        if (!track) continue;
        track.keyframes = track.keyframes.filter((keyframe) => keyframe.frame !== item.frame);
        draft.bindings = (draft.bindings ?? []).filter(
          (binding) =>
            !(
              binding.target.kind === "svgKeyframe" &&
              binding.target.sceneId === command.sceneId &&
              binding.target.elementId === command.elementId &&
              binding.target.trackId === item.trackId &&
              binding.target.frame === item.frame
            ),
        );
      }
      // Remove bindings whose expressions depended on bindings removed above.
      let pruned = draft.bindings ?? [];
      let changedBindings = true;
      while (changedBindings) {
        changedBindings = false;
        const ids = new Set(pruned.map((binding) => binding.id));
        const next = pruned.filter((binding) => {
          if (!binding.expression?.trim()) return true;
          try {
            return expressionReferences(binding.expression).every((ref) => ids.has(ref));
          } catch {
            return false;
          }
        });
        if (next.length !== pruned.length) {
          pruned = next;
          changedBindings = true;
        }
      }
      if (pruned.length > 0) draft.bindings = pruned;
      else delete draft.bindings;
      element.tracks = element.tracks.filter((track) => track.keyframes.length > 0);
      return validateResult(draft, beforeCompiled, "deleteSvgKeyframes");
    }
    case "moveSvgKeyframes": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      const updates: Array<{ trackId: string; frame: number; patch: Partial<SvgKeyframe> }> = [];
      for (const item of command.items) {
        const track = element.tracks.find((entry) => entry.id === item.trackId);
        if (!track) continue;
        const keyframe = track.keyframes.find((entry) => entry.frame === item.frame);
        if (!keyframe) continue;
        const next = Math.max(0, Math.min(scene.durationFrames - 1, keyframe.frame + command.deltaFrames));
        updates.push({ trackId: item.trackId, frame: item.frame, patch: { frame: next } });
      }
      if (updates.length > 0) {
        const error = applySvgKeyframeBatch(element, updates, scene.durationFrames - 1, scene.actions);
        if (error) return fail("KEYFRAME_NOT_FOUND", error);
        for (const update of updates) {
          if (typeof update.patch.frame === "number" && update.patch.frame !== update.frame) {
            updateBindingFrames(draft, command.sceneId, command.elementId, update.trackId, update.frame, update.patch.frame);
          }
        }
      }
      for (const track of element.tracks) sortKeyframes(track);
      return validateResult(draft, beforeCompiled, "moveSvgKeyframes");
    }
    case "retimeSegment": {
      const sceneIndex = draft.scenes.findIndex((item) => item.id === command.sceneId);
      if (sceneIndex < 0) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const scene = draft.scenes[sceneIndex] as SceneSpec;
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      const startFrame = Math.round(command.startFrame);
      const endFrame = Math.round(command.endFrame);
      const newEndFrame = Math.round(command.newEndFrame);
      if (endFrame <= startFrame + 2) return fail("BAD_SEGMENT", "段太短");
      if (newEndFrame <= startFrame + 2) return fail("BAD_SEGMENT", "新完成帧太早");
      if (newEndFrame === endFrame) return fail("NO_CHANGE", "完成帧没有变化");
      if (endFrame > scene.durationFrames - 1 || newEndFrame > scene.durationFrames - 1) {
        return fail("FRAME_OUT_OF_RANGE", "完成帧超出场景");
      }
      const delta = newEndFrame - endFrame;
      const ratio = (newEndFrame - startFrame) / (endFrame - startFrame);
      const warp = (frame: number): number => {
        if (frame <= startFrame) return frame;
        if (frame <= endFrame) return startFrame + Math.round((frame - startFrame) * ratio);
        return frame + delta;
      };
      const scope = command.scope ?? "scene";
      const durationMode = command.durationMode ?? "keep";
      if (scope === "element" && durationMode !== "keep") {
        return fail("DURATION_SCOPE", "仅场景范围（scope=scene）支持 sync / trim 场景时长策略");
      }
      const targets = scope === "scene" ? scene.elements.filter((item): item is SvgElement => item.type === "svg") : [element];
      const warpElement = (target: SvgElement): number => {
        let keys = 0;
        for (const track of target.tracks) {
          const kept: typeof track.keyframes = [];
          for (const keyframe of track.keyframes) {
            if (keyframe.frame > startFrame && keyframe.frame <= endFrame) {
              keyframe.frame = Math.max(startFrame + 1, warp(keyframe.frame));
              keys += 1;
            } else if (keyframe.frame > endFrame) {
              keyframe.frame = keyframe.frame + delta;
            }
            kept.push(keyframe);
          }
          const byFrame = new Map<number, (typeof kept)[number]>();
          for (const keyframe of kept) {
            const existing = byFrame.get(keyframe.frame);
            if (existing) Object.assign(existing, keyframe);
            byFrame.set(keyframe.frame, keyframe);
          }
          track.keyframes = [...byFrame.values()].sort((a, b) => a.frame - b.frame);
        }
        for (const link of target.links ?? []) {
          for (const event of link.events) event.frame = warp(event.frame);
          link.events.sort((a, b) => a.frame - b.frame || a.group.localeCompare(b.group) || a.trackId.localeCompare(b.trackId));
        }
        return keys;
      };
      let movedKeys = 0;
      for (const target of targets) movedKeys += warpElement(target);
      if (movedKeys === 0) return fail("KEYFRAME_NOT_FOUND", "该段内没有可重定时的关键帧");
      let movedActions = 0;
      if (scope === "scene") {
        for (const action of scene.actions) {
          const oldStart = action.atFrame;
          const oldDuration = action.durationFrames;
          const oldEnd = oldStart + Math.max(0, oldDuration);
          const newStart = warp(oldStart);
          const newEnd = warp(oldEnd);
          const changed = newStart !== oldStart || newEnd !== oldEnd;
          if (changed) movedActions += 1;
          action.atFrame = newStart;
          action.durationFrames = Math.max(0, newEnd - newStart);
          if (action.kind === "camera") {
            const follow = action.payload.follow;
            if (follow) {
              follow.zoomStages = (follow.zoomStages ?? []).map((stage) => {
                const absolute = oldStart + stage.atFrame;
                return { ...stage, atFrame: Math.max(0, warp(absolute) - newStart) };
              });
            }
            if (action.payload.pathStepFrames && action.payload.pathStepFrames.length > 0) {
              let cursor = oldStart;
              const warpedSteps = action.payload.pathStepFrames.map((step) => {
                const stepStart = cursor;
                const stepEnd = cursor + step;
                cursor = stepEnd;
                return Math.max(1, warp(stepEnd) - warp(stepStart));
              });
              const sum = warpedSteps.reduce((total, value) => total + value, 0);
              const difference = action.durationFrames - sum;
              if (difference !== 0 && warpedSteps.length > 0) {
                const lastIndex = warpedSteps.length - 1;
                const adjusted = (warpedSteps[lastIndex] as number) + difference;
                if (adjusted >= 1) warpedSteps[lastIndex] = adjusted;
                else delete action.payload.pathStepFrames;
              }
              if (action.payload.pathStepFrames) action.payload.pathStepFrames = warpedSteps;
            }
          }
          if (action.kind === "audio") {
            if (action.payload.sourceOutFrame !== undefined) {
              action.payload.sourceOutFrame = (action.payload.sourceInFrame ?? 0) + Math.max(1, action.durationFrames);
            }
            if (action.payload.fadeInFrames !== undefined) action.payload.fadeInFrames = Math.min(action.payload.fadeInFrames, action.durationFrames);
            if (action.payload.fadeOutFrames !== undefined) action.payload.fadeOutFrames = Math.min(action.payload.fadeOutFrames, action.durationFrames);
          }
        }
      }
      let maxFrame = 0;
      for (const target of targets) {
        for (const track of target.tracks) for (const keyframe of track.keyframes) maxFrame = Math.max(maxFrame, keyframe.frame);
        for (const link of target.links ?? []) for (const event of link.events) maxFrame = Math.max(maxFrame, event.frame);
      }
      if (scope === "scene") {
        for (const action of scene.actions) maxFrame = Math.max(maxFrame, action.atFrame + Math.max(0, action.durationFrames - 1));
      }
      const oldDuration = scene.durationFrames;
      const oldTotalFrames = draft.scenes.reduce(
        (total, item, index) => total + item.durationFrames - (index === 0 ? 0 : item.transitionIn.durationFrames),
        0,
      );
      const sceneStartFrame = draft.scenes.slice(0, sceneIndex).reduce(
        (total, item, index) => total + item.durationFrames - (index === 0 ? 0 : item.transitionIn.durationFrames),
        0,
      );
      if (durationMode === "keep") {
        if (maxFrame > scene.durationFrames - 1) scene.durationFrames = maxFrame + 1;
      } else if (durationMode === "sync") {
        const nextDuration = oldDuration + delta;
        if (nextDuration < 1) return fail("DURATION_TOO_SHORT", "同步调整后场景时长必须大于 0");
        if (maxFrame > nextDuration - 1) {
          return fail("DURATION_TOO_SHORT", `同步调整后场景 ${nextDuration} 帧容纳不下最后内容 f${maxFrame}；请使用 keep 或 trim 策略`);
        }
        scene.durationFrames = nextDuration;
      } else {
        if (maxFrame < 0) return fail("EMPTY_RESULT", "裁剪后没有有效内容");
        scene.durationFrames = Math.max(1, maxFrame + 1);
      }
      // For multi-scene retimes, shift narration entries that start after the
      // retimed segment so subsequent scenes keep their voice alignment.
      if (scope === "scene" && delta !== 0) {
        const fps = draft.output.fps;
        const endMs = (endFrame / fps) * 1000;
        const deltaMs = (delta / fps) * 1000;
        for (const item of draft.narration) {
          if (item.startMs >= endMs) {
            item.startMs = Math.max(0, Math.round((item.startMs + deltaMs) * 1000) / 1000);
            item.endMs = Math.max(item.startMs + 1, Math.round((item.endMs + deltaMs) * 1000) / 1000);
          }
        }
      }
      const newTotalFrames = draft.scenes.reduce(
        (total, item, index) => total + item.durationFrames - (index === 0 ? 0 : item.transitionIn.durationFrames),
        0,
      );
      if (scope === "scene" && command.musicPolicy) {
        applyMusicPolicy(draft, command.musicPolicy, {
          deltaFrames: delta,
          sceneStartFrame,
          oldTotalFrames,
          newTotalFrames,
        });
      }
      // Keep parameter bindings attached to warped keyframes.
      for (const binding of draft.bindings ?? []) {
        if (binding.target.kind !== "svgKeyframe") continue;
        if (binding.target.sceneId !== command.sceneId) continue;
        if (!targets.some((target) => target.id === binding.target.elementId)) continue;
        const frame = binding.target.frame;
        if (frame > endFrame) binding.target.frame = frame + delta;
        else if (frame > startFrame && frame <= endFrame) binding.target.frame = Math.max(startFrame + 1, warp(frame));
      }
      const validated = validateResult(
        draft,
        beforeCompiled,
        `retimeSegment f${startFrame}–f${endFrame} → f${startFrame}–f${newEndFrame} · scope=${scope} · duration=${durationMode} · ${movedKeys} keys / ${targets.length} SVG · ${movedActions} actions`,
      );
      return validated.ok
        ? {
            ...validated,
            message: `retime ${scope}/${durationMode}: scene ${oldDuration} → ${scene.durationFrames}f, total ${oldTotalFrames} → ${newTotalFrames}f${command.musicPolicy ? `, music=${command.musicPolicy}` : ""}`,
          }
        : validated;
    }
    case "duplicateSvgKeyframes": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      const offset = command.offsetFrames ?? 5;
      for (const item of command.items) {
        const track = element.tracks.find((entry) => entry.id === item.trackId);
        if (!track) continue;
        const source = track.keyframes.find((entry) => entry.frame === item.frame);
        if (!source) continue;
        const targetFrame = Math.max(0, Math.min(scene.durationFrames - 1, source.frame + offset));
        if (track.keyframes.some((entry) => entry.frame === targetFrame)) continue;
        track.keyframes.push({ ...source, frame: targetFrame });
      }
      for (const track of element.tracks) sortKeyframes(track);
      return validateResult(draft, beforeCompiled, "duplicateSvgKeyframes");
    }
    case "groupSvgNodes": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      if (command.nodeIds.length < 2) return fail("GROUP_SIZE", "编组至少需要两个节点");
      const parents = command.nodeIds.map((id) => findSvgParent(element.nodes, id));
      if (parents.some((parent) => !parent)) return fail("NODE_NOT_FOUND", "编组节点不存在");
      const first = parents[0]!;
      if (parents.some((parent) => parent!.list !== first.list)) return fail("GROUP_SCOPE", "只能编组同一层级的节点");
      const unique = [...new Set(command.nodeIds)];
      if (unique.length !== command.nodeIds.length) return fail("GROUP_DUPLICATE", "编组节点重复");
      const ids = collectSvgIds(element.nodes);
      const groupId = uniqueId("group", ids);
      const indexes = parents.map((parent) => parent!.index).sort((a, b) => a - b);
      const at = indexes[0] as number;
      const children = unique.map((id) => first.list.find((node) => node.id === id) as SvgElement["nodes"][number]);
      const remaining = first.list.filter((node) => !unique.includes(node.id));
      first.list.splice(0, first.list.length, ...remaining);
      first.list.splice(Math.min(at, first.list.length), 0, {
        id: groupId,
        type: "g",
        hidden: false,
        transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 },
        style: { opacity: 1, fill: "none", stroke: "none", strokeWidth: 1, visible: true },
        geometry: {},
        repeat: { count: 1, offsetX: 0, offsetY: 0, delayFrames: 0 },
        children,
      });
      return validateResult(draft, beforeCompiled, "groupSvgNodes");
    }
    case "ungroupSvgNode": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      const parent = findSvgParent(element.nodes, command.nodeId);
      if (!parent) return fail("NODE_NOT_FOUND", `SVG 节点 ${command.nodeId} 不存在`);
      const node = parent.list[parent.index] as SvgElement["nodes"][number];
      if (node.type !== "g" || node.children.length === 0) return fail("UNGROUP", "只有包含子节点的 group 可以解组");
      parent.list.splice(parent.index, 1, ...node.children);
      return validateResult(draft, beforeCompiled, "ungroupSvgNode");
    }
    case "replaceSvgSource": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      const existingAsset = draft.assets.find((asset) => asset.id === command.asset.id);
      if (existingAsset && existingAsset.localPath !== command.asset.localPath) {
        return fail("ASSET_ID_CONFLICT", `素材 id ${command.asset.id} 已指向 ${existingAsset.localPath}`);
      }
      if (!existingAsset) draft.assets.push(command.asset);
      const oldAssetId = element.assetId;
      element.assetId = command.asset.id;
      element.viewBox = command.viewBox;
      element.nodes = command.nodes;
      element.defs = command.defs;
      const validTargets = collectSvgIds(element.nodes);
      for (const gradient of element.defs.gradients) validTargets.add(gradient.id);
      for (const mask of element.defs.masks) validTargets.add(mask.id);
      element.tracks = element.tracks.filter((track) => validTargets.has(track.targetId));
      for (const action of scene.actions) {
        if (action.kind !== "camera") continue;
        if (action.payload.nodeId && !validTargets.has(action.payload.nodeId)) delete action.payload.nodeId;
        for (const step of action.payload.path ?? []) {
          if (step.nodeId && !validTargets.has(step.nodeId)) delete step.nodeId;
        }
      }
      if (oldAssetId && oldAssetId !== command.asset.id) {
        const stillUsed =
          draft.scenes.some((item) => item.elements.some((el) => (el.type === "image" || el.type === "svg") && el.assetId === oldAssetId)) ||
          draft.narration.some((narration) => narration.audioAssetId === oldAssetId) ||
          draft.music?.assetId === oldAssetId ||
          draft.scenes.some((item) => item.actions.some((action) => action.kind === "audio" && action.payload.assetId === oldAssetId));
        if (!stillUsed) draft.assets = draft.assets.filter((asset) => asset.id !== oldAssetId);
      }
      return validateResult(draft, beforeCompiled, "replaceSvgSource");
    }
    case "addElement": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      if (scene.elements.some((element) => element.id === command.element.id)) {
        return fail("DUPLICATE_ELEMENT_ID", `元素 id 已存在: ${command.element.id}`);
      }
      const element = command.element;
      if (command.asset) {
        const existing = draft.assets.find((asset) => asset.id === command.asset?.id);
        if (existing && existing.localPath !== command.asset.localPath) {
          return fail("ASSET_ID_CONFLICT", `素材 id ${command.asset.id} 已指向 ${existing.localPath}`);
        }
        if (!existing) draft.assets.push(command.asset);
      }
      if (element.type === "annotation" && !scene.elements.some((existing) => existing.id === element.targetId)) {
        return fail("TARGET_MISSING", `标注目标 ${element.targetId} 不存在`);
      }
      if (element.type === "image") {
        const asset = draft.assets.find((item) => item.id === element.assetId);
        if (!asset || asset.type !== "image") return fail("ASSET_MISSING", `图片素材 ${element.assetId} 未在 assets 中声明`);
      }
      scene.elements.push(element);
      const result = validateResult(draft, beforeCompiled, "addElement");
      return result.ok ? { ...result, createdElementIds: [element.id] } : result;
    }
    case "moveElements": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      if (command.elementIds.length === 0) return fail("EMPTY_SELECTION", "没有要移动的元素");
      if (!Number.isFinite(command.dx) || !Number.isFinite(command.dy)) return fail("INVALID_DELTA", "位移必须是有限数字");
      const locked = isLocked(context, command.elementIds);
      if (locked) return fail("LOCKED", locked);
      let moved = false;
      for (const elementId of command.elementIds) {
        const element = scene.elements.find((item) => item.id === elementId);
        if (!element) return fail("ELEMENT_NOT_FOUND", `元素 ${elementId} 不存在`);
        const next = clampRect(draft, element, command.dx, command.dy);
        moved = moved || next.rect.x !== element.rect.x || next.rect.y !== element.rect.y;
        element.rect = next.rect;
      }
      if (!moved) return { ok: true, spec: draft, message: "位置未变化" };
      const result = validateResult(draft, beforeCompiled, "moveElements");
      return result.ok ? { ...result, message: `移动 ${command.elementIds.length} 个元素` } : result;
    }
    case "deleteElements": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      if (command.elementIds.length === 0) return fail("EMPTY_SELECTION", "没有要删除的元素");
      const locked = isLocked(context, command.elementIds);
      if (locked) return fail("LOCKED", locked);
      const ids = new Set(command.elementIds);
      for (const id of ids) {
        if (!scene.elements.some((element) => element.id === id)) return fail("ELEMENT_NOT_FOUND", `元素 ${id} 不存在`);
      }
      const remaining = scene.elements
        .filter((element) => !ids.has(element.id) && !(element.type === "annotation" && ids.has(element.targetId)))
        .flatMap((element): SceneElement[] => {
          if (element.type !== "flow") return [element];
          const edges = element.edges.filter((edge) => !ids.has(edge.fromId) && !ids.has(edge.toId));
          return edges.length > 0 ? [{ ...element, edges }] : [];
        });
      if (remaining.length === 0) return fail("SCENE_EMPTY", "场景至少需要保留一个元素");
      scene.elements = remaining;
      scene.actions = scene.actions.flatMap((action): Action[] => {
        if ("targetId" in action && ids.has(action.targetId)) return [];
        if (action.kind === "focus") {
          const remainingIds = action.payload.ids.filter((id) => !ids.has(id));
          if (remainingIds.length === 0) return [];
          return [{ ...action, payload: { ...action.payload, ids: remainingIds } }];
        }
        if (action.kind === "camera") {
          const payload = { ...action.payload };
          if (payload.targetId && ids.has(payload.targetId)) delete payload.targetId;
          if (payload.path) {
            const steps = payload.path.filter((step) => !ids.has(step.targetId));
            if (steps.length === 0) delete payload.path;
            else payload.path = steps;
          }
          return [{ ...action, payload }];
        }
        if (action.kind === "flow" && (ids.has(action.payload.fromNodeId) || ids.has(action.payload.toNodeId))) return [];
        return [action];
      });
      scene.focusIds = scene.focusIds.filter((id) => !ids.has(id));
      scene.contextIds = scene.contextIds.filter((id) => !ids.has(id));
      const result = validateResult(draft, beforeCompiled, "deleteElements");
      return result.ok ? { ...result, message: `删除 ${command.elementIds.length} 个元素` } : result;
    }
    case "duplicateElements": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      if (command.elementIds.length === 0) return fail("EMPTY_SELECTION", "没有要复制的元素");
      const locked = isLocked(context, command.elementIds);
      if (locked) return fail("LOCKED", locked);
      const used = allElementIds(draft);
      const actionIds = allActionIds(draft);
      const offset = command.offset ?? { x: 24, y: 24 };
      const safe = safeAreaRect(getTheme(draft.themeId), draft.output.width, draft.output.height);
      const created: string[] = [];
      for (const sourceId of command.elementIds) {
        const source = scene.elements.find((element) => element.id === sourceId);
        if (!source) return fail("ELEMENT_NOT_FOUND", `元素 ${sourceId} 不存在`);
        const copy = clone(source);
        copy.id = uniqueId(`${source.id}-copy`, used);
        const place = (x: number, y: number) => {
          const canvas = {
            x: Math.max(0, Math.min(draft.output.width - copy.rect.w, x)),
            y: Math.max(0, Math.min(draft.output.height - copy.rect.h, y)),
          };
          if (source.bleed) return canvas;
          const maxX = safe.x + safe.w - copy.rect.w;
          const maxY = safe.y + safe.h - copy.rect.h;
          if (maxX < safe.x || maxY < safe.y) return canvas;
          return {
            x: Math.max(safe.x, Math.min(maxX, canvas.x)),
            y: Math.max(safe.y, Math.min(maxY, canvas.y)),
          };
        };
        // Offset the copy but keep it inside the safe area; a plain +24px shift
        // would otherwise be rejected for wide elements hugging the right edge.
        copy.rect = { ...copy.rect, ...place(source.rect.x + offset.x, source.rect.y + offset.y) };
        if (copy.type === "annotation" && !scene.elements.some((element) => element.id === copy.targetId)) {
          return fail("TARGET_MISSING", `标注目标 ${copy.targetId} 不存在`);
        }
        scene.elements.push(copy);
        created.push(copy.id);
        // Keep the copy in the same focus layer as its source; elements absent from
        // focusIds/contextIds compile as "hidden" and would never render.
        if (scene.focusIds.includes(sourceId)) scene.focusIds.push(copy.id);
        else if (scene.contextIds.includes(sourceId)) scene.contextIds.push(copy.id);
        // Duplicate actions that target this element when copying an element.
        for (const action of scene.actions) {
          if (!("targetId" in action) || action.targetId !== sourceId) continue;
          const copyAction = clone(action) as Action;
          const id = uniqueId(`${action.id}-copy`, actionIds);
          copyAction.id = id;
          if ("targetId" in copyAction) copyAction.targetId = copy.id;
          scene.actions.push(copyAction);
        }
      }
      const result = validateResult(draft, beforeCompiled, "duplicateElements");
      return result.ok ? { ...result, createdElementIds: created, message: `复制 ${created.length} 个元素` } : result;
    }
    case "alignElements": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      if (command.elementIds.length < 2) return fail("SELECTION_TOO_SMALL", "对齐至少需要两个元素");
      const locked = isLocked(context, command.elementIds);
      if (locked) return fail("LOCKED", locked);
      const targets = scene.elements.filter((element) => command.elementIds.includes(element.id));
      if (targets.length !== command.elementIds.length) return fail("ELEMENT_NOT_FOUND", "部分选中元素不存在");
      const minX = Math.min(...targets.map((element) => element.rect.x));
      const maxX = Math.max(...targets.map((element) => element.rect.x + element.rect.w));
      const minY = Math.min(...targets.map((element) => element.rect.y));
      const maxY = Math.max(...targets.map((element) => element.rect.y + element.rect.h));
      for (const element of targets) {
        if (command.mode === "left") element.rect.x = minX;
        if (command.mode === "right") element.rect.x = maxX - element.rect.w;
        if (command.mode === "hcenter") element.rect.x = (minX + maxX) / 2 - element.rect.w / 2;
        if (command.mode === "top") element.rect.y = minY;
        if (command.mode === "bottom") element.rect.y = maxY - element.rect.h;
        if (command.mode === "vcenter") element.rect.y = (minY + maxY) / 2 - element.rect.h / 2;
        element.rect.x = Math.round(element.rect.x);
        element.rect.y = Math.round(element.rect.y);
      }
      const result = validateResult(draft, beforeCompiled, "alignElements");
      return result.ok ? { ...result, message: `对齐 ${targets.length} 个元素` } : result;
    }
    case "distributeElements": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      if (command.elementIds.length < 3) return fail("SELECTION_TOO_SMALL", "分布至少需要三个元素");
      const locked = isLocked(context, command.elementIds);
      if (locked) return fail("LOCKED", locked);
      const targets = scene.elements
        .filter((element) => command.elementIds.includes(element.id))
        .sort((a, b) => (command.axis === "x" ? a.rect.x - b.rect.x : a.rect.y - b.rect.y));
      if (targets.length !== command.elementIds.length) return fail("ELEMENT_NOT_FOUND", "部分选中元素不存在");
      const first = targets[0] as SceneElement;
      const last = targets[targets.length - 1] as SceneElement;
      const span =
        command.axis === "x"
          ? last.rect.x + last.rect.w - first.rect.x
          : last.rect.y + last.rect.h - first.rect.y;
      const totalSize = targets.reduce(
        (sum, element) => sum + (command.axis === "x" ? element.rect.w : element.rect.h),
        0,
      );
      const gap = (span - totalSize) / (targets.length - 1);
      let cursor = command.axis === "x" ? first.rect.x : first.rect.y;
      for (const element of targets) {
        if (command.axis === "x") element.rect.x = Math.round(cursor);
        else element.rect.y = Math.round(cursor);
        cursor += (command.axis === "x" ? element.rect.w : element.rect.h) + gap;
      }
      const result = validateResult(draft, beforeCompiled, "distributeElements");
      return result.ok ? { ...result, message: `分布 ${targets.length} 个元素` } : result;
    }
    case "addAction": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      if (command.asset) {
        const existing = draft.assets.find((asset) => asset.id === command.asset?.id);
        if (existing && existing.localPath !== command.asset.localPath) {
          return fail("ASSET_ID_CONFLICT", `素材 id ${command.asset.id} 已指向 ${existing.localPath}`);
        }
        if (!existing) draft.assets.push(command.asset);
      }
      if (allActionIds(draft).has(command.action.id)) return fail("DUPLICATE_ACTION_ID", `动作 id 已存在: ${command.action.id}`);
      const action = command.action;
      const frameError = actionFrameError(scene, action);
      if (frameError) return fail("ACTION_FRAME", frameError);
      if (actionTargetError(scene, action)) return fail("ACTION_TARGET", actionTargetError(scene, action) as string);
      if (action.kind === "audio") {
        const asset = draft.assets.find((item) => item.id === action.payload.assetId);
        if (!asset || asset.type !== "audio") return fail("ASSET_MISSING", `音频素材 ${action.payload.assetId} 未声明或类型不是 audio`);
      }
      if (isLocked(context, [], [action.id])) return fail("LOCKED", `动作 ${action.id} 已锁定`);
      const overlap = overlapsOtherAction(scene, action);
      if (overlap) return fail("ACTION_OVERLAP", overlap);
      scene.actions.push(action);
      const result = validateResult(draft, beforeCompiled, "addAction");
      return result.ok ? { ...result, createdActionIds: [action.id] } : result;
    }
    case "updateAction": {
      const found = findAction(draft, command.actionId, command.sceneId);
      if (!found) return fail("ACTION_NOT_FOUND", `动作 ${command.actionId} 不存在`);
      const locked = isLocked(context, [], [command.actionId]);
      if (locked) return fail("LOCKED", locked);
      if (typeof command.patch.id === "string" && command.patch.id !== found.action.id) return fail("ID_IMMUTABLE", "不能通过属性补丁修改动作 id");
      if (typeof command.patch.kind === "string" && command.patch.kind !== found.action.kind) return fail("KIND_IMMUTABLE", "不能修改动作 kind");
      const { payload, ...rest } = command.patch;
      if (payload && typeof payload === "object" && "payload" in found.action && found.action.payload && typeof found.action.payload === "object") {
        Object.assign(found.action.payload, payload as Record<string, unknown>);
      }
      Object.assign(found.action, rest);
      const frameError = actionFrameError(found.scene, found.action);
      if (frameError) return fail("ACTION_FRAME", frameError);
      const overlap = overlapsOtherAction(found.scene, found.action, found.action.id);
      if (overlap) return fail("ACTION_OVERLAP", overlap);
      return validateResult(draft, beforeCompiled, "updateAction");
    }
    case "moveAction": {
      const found = findAction(draft, command.actionId, command.sceneId);
      if (!found) return fail("ACTION_NOT_FOUND", `动作 ${command.actionId} 不存在`);
      const locked = isLocked(context, [], [command.actionId]);
      if (locked) return fail("LOCKED", locked);
      if (command.atFrame !== undefined) found.action.atFrame = Math.round(command.atFrame);
      if (command.durationFrames !== undefined) found.action.durationFrames = Math.round(command.durationFrames);
      const frameError = actionFrameError(found.scene, found.action);
      if (frameError) return fail("ACTION_FRAME", frameError);
      const overlap = overlapsOtherAction(found.scene, found.action, found.action.id);
      if (overlap) return fail("ACTION_OVERLAP", overlap);
      return validateResult(draft, beforeCompiled, "moveAction");
    }
    case "moveActions": {
      if (command.actionIds.length === 0) return fail("EMPTY_SELECTION", "没有要移动的动作");
      if (!Number.isFinite(command.frameDelta)) return fail("INVALID_DELTA", "动作位移必须是有限帧");
      const delta = Math.round(command.frameDelta);
      const locked = isLocked(context, [], command.actionIds);
      if (locked) return fail("LOCKED", locked);
      const selected = new Set(command.actionIds);
      const foundActions: NonNullable<ReturnType<typeof findAction>>[] = [];
      for (const id of command.actionIds) {
        const found = findAction(draft, id);
        if (!found) return fail("ACTION_NOT_FOUND", `动作 ${id} 不存在`);
        foundActions.push(found);
      }
      for (const found of foundActions) found.action.atFrame = Math.round(found.action.atFrame + delta);
      for (const found of foundActions) {
        const frameError = actionFrameError(found.scene, found.action);
        if (frameError) return fail("ACTION_FRAME", frameError);
        const overlap = overlapsOtherAction(found.scene, found.action, selected);
        if (overlap) return fail("ACTION_OVERLAP", overlap);
      }
      return validateResult(draft, beforeCompiled, "moveActions");
    }
    case "scaleActions": {
      if (command.actionIds.length === 0) return fail("EMPTY_SELECTION", "没有要缩放的动作");
      if (!Number.isFinite(command.factor) || command.factor <= 0) return fail("INVALID_FACTOR", "缩放倍数必须是正的有限数");
      const factor = command.factor;
      const locked = isLocked(context, [], command.actionIds);
      if (locked) return fail("LOCKED", locked);
      const foundActions: NonNullable<ReturnType<typeof findAction>>[] = [];
      for (const id of command.actionIds) {
        const found = findAction(draft, id);
        if (!found) return fail("ACTION_NOT_FOUND", `动作 ${id} 不存在`);
        foundActions.push(found);
      }
      const firstFound = foundActions[0];
      if (!firstFound) return fail("EMPTY_SELECTION", "没有要缩放的动作");
      const firstScene = firstFound.scene;
      if (foundActions.some((found) => found.scene.id !== firstScene.id)) {
        return fail("SCENE_MISMATCH", "整组时长缩放只支持同一场景内的动作");
      }
      const anchor = Math.min(...foundActions.map((found) => found.action.atFrame));
      for (const found of foundActions) {
        const action = found.action;
        const newAt = Math.round(anchor + (action.atFrame - anchor) * factor);
        const newDuration = action.durationFrames > 0 ? Math.max(1, Math.round(action.durationFrames * factor)) : 0;
        action.atFrame = newAt;
        action.durationFrames = newDuration;
        // Keep an explicit source window consistent when scaling audio clips.
        if (action.kind === "audio" && action.payload.sourceOutFrame !== undefined) {
          action.payload.sourceOutFrame = (action.payload.sourceInFrame ?? 0) + newDuration;
        }
      }
      const selected = new Set(command.actionIds);
      for (const found of foundActions) {
        const frameError = actionFrameError(found.scene, found.action);
        if (frameError) return fail("ACTION_FRAME", frameError);
        const overlap = overlapsOtherAction(found.scene, found.action, selected);
        if (overlap) return fail("ACTION_OVERLAP", overlap);
      }
      const result = validateResult(draft, beforeCompiled, "scaleActions");
      return result.ok ? { ...result, message: `缩放 ${foundActions.length} 个动作 ×${factor}` } : result;
    }
    case "trimAudioClip": {
      const found = findAction(draft, command.actionId, command.sceneId);
      if (!found) return fail("ACTION_NOT_FOUND", `动作 ${command.actionId} 不存在`);
      if (found.action.kind !== "audio") return fail("NOT_AUDIO", `动作 ${command.actionId} 不是音频片段`);
      const locked = isLocked(context, [], [command.actionId]);
      if (locked) return fail("LOCKED", locked);
      if (!Number.isFinite(command.deltaFrames)) return fail("INVALID_DELTA", "裁剪量必须是有限帧");
      const delta = Math.round(command.deltaFrames);
      const payload = found.action.payload;
      const sourceIn = payload.sourceInFrame ?? 0;
      const duration = found.action.durationFrames;
      const sourceOut = payload.sourceOutFrame ?? sourceIn + duration;
      if (command.edge === "left") {
        const newAt = found.action.atFrame + delta;
        const newSourceIn = sourceIn + delta;
        const newDuration = duration - delta;
        if (newAt < 0) return fail("ACTION_FRAME", "左裁剪后起始帧不能为负");
        if (newSourceIn < 0) return fail("AUDIO_SOURCE", "左裁剪超出素材起点");
        if (newDuration < 1) return fail("ACTION_FRAME", "音频片段最短为 1 帧");
        if (newAt + newDuration > found.scene.durationFrames) return fail("ACTION_FRAME", "左裁剪后片段超出场景时长");
        found.action.atFrame = newAt;
        found.action.durationFrames = newDuration;
        payload.sourceInFrame = newSourceIn;
        payload.sourceOutFrame = newSourceIn + newDuration;
      } else {
        const newDuration = duration + delta;
        if (newDuration < 1) return fail("ACTION_FRAME", "音频片段最短为 1 帧");
        if (found.action.atFrame + newDuration > found.scene.durationFrames) return fail("ACTION_FRAME", "右裁剪后片段超出场景时长");
        found.action.durationFrames = newDuration;
        payload.sourceInFrame = sourceIn;
        payload.sourceOutFrame = sourceOut + delta;
        if (payload.sourceOutFrame <= sourceIn) return fail("AUDIO_SOURCE", "右裁剪后素材窗口为空");
      }
      const overlap = overlapsOtherAction(found.scene, found.action, found.action.id);
      if (overlap) return fail("ACTION_OVERLAP", overlap);
      return validateResult(draft, beforeCompiled, "trimAudioClip");
    }
    case "splitCaption": {
      const found = findAction(draft, command.actionId, command.sceneId);
      if (!found) return fail("ACTION_NOT_FOUND", `动作 ${command.actionId} 不存在`);
      if (found.action.kind !== "caption") return fail("NOT_CAPTION", `动作 ${command.actionId} 不是字幕片段`);
      const splitAt = Math.round(command.splitAtFrame);
      if (splitAt <= 0 || splitAt >= found.action.durationFrames) {
        return fail("SPLIT_RANGE", `切分帧 ${splitAt} 必须位于片段内部 (0, ${found.action.durationFrames})`);
      }
      const locked = isLocked(context, [], [command.actionId]);
      if (locked) return fail("LOCKED", locked);
      const leftDuration = splitAt;
      const rightDuration = found.action.durationFrames - splitAt;
      const right: Action = {
        ...clone(found.action),
        id: uniqueId(`${found.action.id}-b`, allActionIds(draft)),
        atFrame: found.action.atFrame + splitAt,
        durationFrames: rightDuration,
      };
      found.action.durationFrames = leftDuration;
      found.scene.actions.push(right);
      const frameError = actionFrameError(found.scene, right);
      if (frameError) return fail("ACTION_FRAME", frameError);
      const result = validateResult(draft, beforeCompiled, "splitCaption");
      return result.ok ? { ...result, createdActionIds: [right.id] } : result;
    }
    case "deleteActions": {
      if (command.actionIds.length === 0) return fail("EMPTY_SELECTION", "没有要删除的动作");
      const locked = isLocked(context, [], command.actionIds);
      if (locked) return fail("LOCKED", locked);
      for (const actionId of command.actionIds) {
        const found = findAction(draft, actionId);
        if (!found) return fail("ACTION_NOT_FOUND", `动作 ${actionId} 不存在`);
        found.scene.actions.splice(found.index, 1);
      }
      const result = validateResult(draft, beforeCompiled, "deleteActions");
      return result.ok ? { ...result, message: `删除 ${command.actionIds.length} 个动作` } : result;
    }
    case "duplicateActions": {
      if (command.actionIds.length === 0) return fail("EMPTY_SELECTION", "没有要复制的动作");
      const used = allActionIds(draft);
      const created: string[] = [];
      for (const actionId of command.actionIds) {
        const found = findAction(draft, actionId);
        if (!found) return fail("ACTION_NOT_FOUND", `动作 ${actionId} 不存在`);
        const locked = isLocked(context, [], [actionId]);
        if (locked) return fail("LOCKED", locked);
        const source = found.action;
        const copy = clone(source) as Action;
        copy.id = uniqueId(`${source.id}-copy`, used);
        let placed = false;
        const startOffset = Math.max(1, source.durationFrames);
        for (let offset = startOffset; offset < found.scene.durationFrames; offset += Math.max(1, source.durationFrames || 1)) {
          const candidateAt = source.atFrame + offset;
          copy.atFrame = candidateAt;
          const frameError = actionFrameError(found.scene, copy);
          if (frameError) break;
          if (!overlapsOtherAction(found.scene, copy)) {
            placed = true;
            break;
          }
        }
        if (!placed) {
          copy.atFrame = source.atFrame;
          const frameError = actionFrameError(found.scene, copy);
          if (frameError) return fail("ACTION_FRAME", `无法放置动作副本：${frameError}`);
          return fail("ACTION_OVERLAP", `动作 ${source.id} 的副本没有可用的不重叠位置`);
        }
        found.scene.actions.push(copy);
        created.push(copy.id);
      }
      const result = validateResult(draft, beforeCompiled, "duplicateActions");
      return result.ok ? { ...result, createdActionIds: created, message: `复制 ${created.length} 个动作` } : result;
    }
    case "updateNarration": {
      const item = draft.narration.find((entry) => entry.id === command.narrationId);
      if (!item) return fail("NARRATION_NOT_FOUND", `旁白 ${command.narrationId} 不存在`);
      if (typeof command.patch.id === "string" && command.patch.id !== item.id) return fail("ID_IMMUTABLE", "不能修改旁白 id");
      Object.assign(item, command.patch);
      if (typeof item.text !== "string" || item.text.trim().length === 0) return fail("NARRATION_TEXT", "旁白文本不能为空");
      if (!Number.isFinite(item.startMs) || !Number.isFinite(item.endMs)) return fail("NARRATION_FRAME", "旁白时间必须是有限毫秒");
      if (item.startMs < 0) return fail("NARRATION_FRAME", "旁白起点不能为负");
      const fps = draft.output.fps;
      const minMs = (1000 / fps) * 0.5;
      if (item.endMs - item.startMs < minMs) return fail("NARRATION_FRAME", "旁白至少 1 帧");
      const totalFrames = draft.scenes.reduce((sum, scene) => sum + scene.durationFrames, 0);
      if ((item.endMs / 1000) * fps > totalFrames + 0.5) return fail("NARRATION_FRAME", "旁白超出时间轴末尾");
      const result = validateResult(draft, beforeCompiled, "updateNarration");
      return result.ok ? { ...result, message: `更新旁白 ${item.id}` } : result;
    }
    case "updateMusic": {
      if (!draft.music) return fail("MUSIC_MISSING", "当前项目没有背景音乐");
      const music = draft.music;
      if (typeof command.patch.assetId === "string" && command.patch.assetId !== music.assetId) {
        const asset = draft.assets.find((item) => item.id === command.patch.assetId);
        if (!asset || asset.type !== "audio") return fail("MUSIC_ASSET", `音乐素材 ${command.patch.assetId} 不存在或不是音频`);
      }
      Object.assign(music, command.patch);
      const totalFrames = draft.scenes.reduce((sum, scene) => sum + scene.durationFrames, 0);
      const start = music.startFrame ?? 0;
      const duration = music.durationFrames ?? totalFrames - start;
      if (!Number.isInteger(start) || start < 0 || start >= totalFrames) return fail("MUSIC_FRAME", "音乐起点必须是时间轴内的整数帧");
      if (!Number.isInteger(duration) || duration < 1) return fail("MUSIC_FRAME", "音乐时长至少 1 帧");
      if (start + duration > totalFrames) return fail("MUSIC_FRAME", "音乐超出时间轴末尾");
      const result = validateResult(draft, beforeCompiled, "updateMusic");
      return result.ok ? { ...result, message: "更新背景音乐" } : result;
    }
    case "updateScene": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      if (typeof command.patch.id === "string" && command.patch.id !== scene.id) return fail("ID_IMMUTABLE", "不能修改场景 id");
      if (Object.prototype.hasOwnProperty.call(command.patch, "durationFrames")) {
        const duration = Number(command.patch.durationFrames);
        if (!Number.isInteger(duration) || duration <= 0) return fail("SCENE_DURATION", "场景时长必须是正整数");
      }
      Object.assign(scene, command.patch);
      const result = validateResult(draft, beforeCompiled, "updateScene");
      return result.ok ? { ...result, message: `更新场景 ${scene.id}` } : result;
    }
    case "applyMotionPreset": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      if (!findSvgNode(element.nodes, command.nodeId)) return fail("NODE_NOT_FOUND", `SVG 节点 ${command.nodeId} 不存在`);
      const profile = MOTION_PRESET_PROFILES[command.kind];
      if (!profile) return fail("PRESET_NOT_FOUND", `未知运动预设: ${String(command.kind)}`);
      const blocked = profile.tracks.find((entry) => element.tracks.some((track) => track.targetId === command.nodeId && track.property === entry.property && track.stopIndex === undefined));
      if (blocked) return fail("TRACK_EXISTS", `${command.nodeId} 已有 ${blocked.property} 轨道，不能应用会覆盖它的预设`);
      const used = new Set(element.tracks.map((track) => track.id));
      const built = buildMotionPresetTracks(command.kind, command.nodeId, { ...(command.options ?? {}), startFrame: command.options?.startFrame ?? 0, sceneDurationFrames: scene.durationFrames }, used);
      if (!built.ok) return fail(built.code, built.error);
      for (const track of built.tracks) {
        element.tracks.push(track);
        sortKeyframes(track);
      }
      return validateResult(draft, beforeCompiled, `applyMotionPreset ${command.kind}`);
    }
    case "applyStagger": {
      const scene = findScene(draft, command.sceneId);
      if (!scene) return fail("SCENE_NOT_FOUND", `场景 ${command.sceneId} 不存在`);
      const element = findSvgElement(scene, command.elementId);
      if (!element) return fail("ELEMENT_NOT_FOUND", `SVG 元素 ${command.elementId} 不存在`);
      const built = buildStaggerTracks(element, command.nodeIds, {
        ...command.options,
        startFrame: command.options.startFrame ?? 0,
        sceneDurationFrames: scene.durationFrames,
        idPrefix: command.options.idPrefix ?? "stagger",
      });
      if (!built.ok) return fail(built.code, built.error);
      for (const track of built.tracks) {
        if (element.tracks.some((existing) => existing.id === track.id)) return fail("DUPLICATE_TRACK", `轨道 ${track.id} 已存在`);
      }
      for (const track of built.tracks) {
        element.tracks.push(track);
        sortKeyframes(track);
      }
      return validateResult(draft, beforeCompiled, `applyStagger(${built.tracks.length})`);
    }
    default: {
      const exhaustive: never = command;
      return fail("UNKNOWN_COMMAND", `未知命令: ${String(exhaustive)}`);
    }
  }
}

/** Selection metadata for commands that create objects. */
export function selectionAfterCommand(command: EditorCommand, result: CommandResult): CommandSelection | null {
  if (!result.ok) return null;
  if (command.type === "duplicateElements" && result.createdElementIds) {
    return selectionForElements(command.sceneId, result.createdElementIds);
  }
  if (command.type === "addElement" && result.createdElementIds) {
    return selectionForElements(command.sceneId, result.createdElementIds);
  }
  if (command.type === "addAction" && result.createdActionIds) {
    return {
      sceneId: command.sceneId,
      elementId: null,
      elementIds: [],
      actionId: result.createdActionIds[0] ?? null,
      actionIds: result.createdActionIds,
    };
  }
  if (command.type === "duplicateActions" && result.createdActionIds) {
    return {
      sceneId: null,
      elementId: null,
      elementIds: [],
      actionId: result.createdActionIds[0] ?? null,
      actionIds: result.createdActionIds,
    };
  }
  if (command.type === "moveActions" || command.type === "scaleActions") {
    return {
      sceneId: null,
      elementId: null,
      elementIds: [],
      actionId: command.actionIds[0] ?? null,
      actionIds: command.actionIds,
    };
  }
  if (command.type === "trimAudioClip") {
    return {
      sceneId: command.sceneId,
      elementId: null,
      elementIds: [],
      actionId: command.actionId,
      actionIds: [command.actionId],
    };
  }
  if (command.type === "splitCaption") {
    return {
      sceneId: command.sceneId,
      elementId: null,
      elementIds: [],
      actionId: result.createdActionIds?.[0] ?? command.actionId,
      actionIds: result.createdActionIds ?? [command.actionId],
    };
  }
  if (command.type === "moveElements" || command.type === "alignElements" || command.type === "distributeElements") {
    return selectionForElements(command.sceneId, command.elementIds);
  }
  return null;
}
