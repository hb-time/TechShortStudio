import type { Action, VideoSpec } from "../schema";
import type { Diagnostic } from "../schema/diagnostics";
import { hasErrors } from "../schema/diagnostics";
import { VideoSpecSchema } from "../schema/spec";
import { migrateSpec } from "../schema/migrate";
import type { SceneSpec } from "../schema/scene";
import { compileAudioEvents } from "./audio";
import { beatFrames } from "./beats";
import { canvasViewport, cameraZoom, splitPathDuration, viewportForTarget } from "./camera";
import { followViewportAt } from "./cameraFollow";
import { compileCaptions } from "./captions";
import { compileFocus } from "./focus";
import { parseTemplateProps } from "./templateRules";
import type {
  CameraKeyframe,
  CompiledAction,
  CompiledCameraFollow,
  CompiledScene,
  FrameRange,
  Timeline,
} from "./timeline";
import { computeSceneRanges, validateSpec } from "./validate";
import { resolveBindings } from "./bindings";

export type CompileResult =
  | { ok: true; timeline: Timeline; diagnostics: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[] };

function readRaw(raw: unknown, path: PropertyKey[]): unknown {
  let node: unknown = raw;
  for (const key of path) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<PropertyKey, unknown>)[key];
  }
  return node;
}

function contextForPath(
  raw: unknown,
  path: PropertyKey[],
): Pick<Diagnostic, "sceneId" | "actionId" | "elementId"> {
  const context: Pick<Diagnostic, "sceneId" | "actionId" | "elementId"> = {};
  if (path[0] !== "scenes" || typeof path[1] !== "number") return context;
  const sceneIndex = path[1];
  const scene = readRaw(raw, ["scenes", sceneIndex]) as Record<string, unknown> | undefined;
  if (!scene || typeof scene !== "object") return context;
  if (typeof scene.id === "string") context.sceneId = scene.id;
  const actionIndex = path.indexOf("actions");
  const actionAt = actionIndex >= 0 ? path[actionIndex + 1] : undefined;
  if (actionIndex >= 0 && typeof actionAt === "number") {
    const action = readRaw(scene, ["actions", actionAt]) as
      | Record<string, unknown>
      | undefined;
    if (action && typeof action.id === "string") context.actionId = action.id;
  }
  const elementIndex = path.indexOf("elements");
  const elementAt = elementIndex >= 0 ? path[elementIndex + 1] : undefined;
  if (elementIndex >= 0 && typeof elementAt === "number") {
    const element = readRaw(scene, ["elements", elementAt]) as
      | Record<string, unknown>
      | undefined;
    if (element && typeof element.id === "string") context.elementId = element.id;
  }
  return context;
}

function parseSpec(raw: unknown): { spec: VideoSpec } | { diagnostics: Diagnostic[] } {
  const migrated = migrateSpec(raw);
  const parsed = VideoSpecSchema.safeParse(migrated.raw);
  if (parsed.success) return { spec: parsed.data };
  return {
    diagnostics: parsed.error.issues.map((issue) => ({
      severity: "error" as const,
      code: "SCHEMA",
      message: issue.message,
      path: issue.path.map(String).join(".") || "(root)",
      ...contextForPath(raw, issue.path),
    })),
  };
}

function compileCameraKeyframes(params: {
  sceneId: string;
  start: number;
  end: number;
  width: number;
  height: number;
  actions: CompiledAction[];
  elementsById: Map<string, SceneSpec["elements"][number]>;
}): { keyframes: CameraKeyframe[]; follows: CompiledCameraFollow[] } {
  const { sceneId, start, width, height } = params;
  const follows: CompiledCameraFollow[] = [];
  const keyframes: CameraKeyframe[] = [
    {
      id: `${sceneId}-camera-start`,
      sceneId,
      actionId: null,
      role: "scene-start",
      frame: start,
      viewport: canvasViewport(width, height),
      easing: "linear",
    },
  ];
  const cameraActions = params.actions
    .filter((entry) => entry.action.kind === "camera")
    .sort((a, b) => a.globalStart - b.globalStart);

  for (const entry of cameraActions) {
    const action = entry.action;
    if (action.kind !== "camera") continue;
    const followPayload = action.payload.follow;
    if (followPayload) {
      const targetId = followPayload.targetId ?? action.payload.targetId;
      const target = targetId ? params.elementsById.get(targetId) : undefined;
      if (target && target.type === "svg") {
        const follow: CompiledCameraFollow = {
          actionId: action.id,
          sceneId,
          start: entry.globalStart,
          end: entry.globalEnd,
          targetId: target.id,
          nodeId: followPayload.nodeId,
          mode: followPayload.mode,
          anchorX: followPayload.anchorX,
          anchorY: followPayload.anchorY,
          offsetX: followPayload.offsetX,
          offsetY: followPayload.offsetY,
          zoom: followPayload.zoom,
          smoothingFrames: followPayload.smoothingFrames,
          zoomStages: [...followPayload.zoomStages].sort((a, b) => a.atFrame - b.atFrame),
        };
        follows.push(follow);
        const startLocal = entry.globalStart - start;
        const endLocal = entry.globalEnd - start;
        const startViewport =
          followViewportAt(target, follow, startLocal, width, height, 0) ??
          (keyframes[keyframes.length - 1] as CameraKeyframe).viewport;
        const endViewport =
          followViewportAt(target, follow, endLocal, width, height, entry.globalEnd - entry.globalStart) ??
          startViewport;
        keyframes.push({
          id: `${action.id}-start`,
          sceneId,
          actionId: action.id,
          role: "shot-start",
          frame: entry.globalStart,
          viewport: startViewport,
          easing: "linear",
        });
        keyframes.push({
          id: `${action.id}-end`,
          sceneId,
          actionId: action.id,
          role: "shot-end",
          frame: entry.globalEnd,
          viewport: endViewport,
          easing: action.easing,
          ...(action.easingBezier ? { easingBezier: action.easingBezier } : {}),
        });
      }
      continue;
    }
    const steps =
      action.payload.path && action.payload.path.length > 0
        ? action.payload.path.map((step) => ({
            targetId: step.targetId,
            nodeId: step.nodeId ?? action.payload.nodeId,
            lock: step.lock ?? action.payload.lock,
            zoom: cameraZoom({
              zoom: step.zoom ?? action.payload.zoom,
              preset: step.preset ?? action.payload.preset,
            }),
          }))
        : [
            {
              targetId: action.payload.targetId,
              nodeId: action.payload.nodeId,
              lock: action.payload.lock,
              zoom: cameraZoom(action.payload),
            },
          ];
    const durations =
      action.payload.pathStepFrames &&
      action.payload.pathStepFrames.length === steps.length &&
      action.payload.pathStepFrames.reduce((sum, value) => sum + value, 0) === Math.max(0, entry.globalEnd - entry.globalStart)
        ? action.payload.pathStepFrames
        : splitPathDuration(Math.max(0, entry.globalEnd - entry.globalStart), steps.length);
    let cursor = entry.globalStart;
    steps.forEach((step, index) => {
      const target = step.targetId
        ? params.elementsById.get(step.targetId)
        : undefined;
      const viewport = target
        ? viewportForTarget(width, height, target.rect, step.zoom).viewport
        : viewportForTarget(
            width,
            height,
            { x: width / 2, y: height / 2, w: 0, h: 0 },
            step.zoom,
          ).viewport;
      const last = keyframes[keyframes.length - 1] as CameraKeyframe;
      const track =
        target && target.type === "svg" && step.nodeId && step.lock !== "unlock"
          ? {
              trackElementId: target.id,
              trackNodeId: step.nodeId,
              trackMode: step.lock === "follow" ? ("follow" as const) : ("center" as const),
              trackBaseFrame: entry.globalStart,
            }
          : {};
      if (cursor > last.frame) {
        keyframes.push({
          id: `${action.id}-start`,
          sceneId,
          actionId: action.id,
          role: "shot-start",
          frame: cursor,
          viewport: last.viewport,
          easing: "linear",
          ...track,
        });
      }
      cursor += durations[index] ?? 0;
      const isLast = index === steps.length - 1;
      keyframes.push({
        id: isLast ? `${action.id}-end` : `${action.id}-step-${index}`,
        sceneId,
        actionId: action.id,
        role: isLast ? "shot-end" : "shot-step",
        frame: cursor,
        viewport,
        easing: action.payload.pathEasing?.[index]?.easing ?? action.easing,
        easingBezier: action.payload.pathEasing?.[index]?.bezier ?? action.easingBezier,
        ...track,
      });
    });
  }

  const deduped: CameraKeyframe[] = [];
  for (const keyframe of keyframes.sort((a, b) => a.frame - b.frame)) {
    const last = deduped[deduped.length - 1];
    if (last && last.frame === keyframe.frame) deduped[deduped.length - 1] = keyframe;
    else deduped.push(keyframe);
  }
  return { keyframes: deduped, follows };
}

function buildTimeline(
  spec: VideoSpec,
  ranges: FrameRange[],
  totalFrames: number,
): Timeline {
  const fps = spec.output.fps;
  const scenes: CompiledScene[] = [];
  const allActions: CompiledAction[] = [];
  const captionActions: { id: string; frame: number; durationFrames: number; text: string }[] = [];
  const audioActions: {
    id: string;
    frame: number;
    durationFrames: number;
    assetId: string;
    volume: number;
    sourceInFrame?: number;
    sourceOutFrame?: number;
    fadeInFrames?: number;
    fadeOutFrames?: number;
  }[] = [];

  spec.scenes.forEach((scene, index) => {
    const range = ranges[index] as FrameRange;
    const actions: CompiledAction[] = scene.actions.map((action: Action) => ({
      sceneId: scene.id,
      action,
      globalStart: range.start + action.atFrame,
      globalEnd: range.start + action.atFrame + action.durationFrames,
    }));
    allActions.push(...actions);
    const elementsById = new Map(scene.elements.map((element) => [element.id, element]));

    for (const entry of actions) {
      if (entry.action.kind === "caption") {
        captionActions.push({
          id: entry.action.id,
          frame: entry.globalStart,
          durationFrames: entry.action.durationFrames,
          text: entry.action.payload.text,
        });
      }
      if (entry.action.kind === "audio") {
        audioActions.push({
          id: entry.action.id,
          frame: entry.globalStart,
          durationFrames: entry.action.durationFrames,
          assetId: entry.action.payload.assetId,
          volume: entry.action.payload.volume,
          sourceInFrame: entry.action.payload.sourceInFrame,
          sourceOutFrame: entry.action.payload.sourceOutFrame,
          fadeInFrames: entry.action.payload.fadeInFrames,
          fadeOutFrames: entry.action.payload.fadeOutFrames,
        });
      }
    }

    const focus = compileFocus({
      start: range.start,
      end: range.end,
      focusIds: scene.focusIds,
      contextIds: scene.contextIds,
      elementIds: scene.elements.map((element) => element.id),
      events: actions
        .filter((entry) => entry.action.kind === "focus")
        .map((entry) => {
          const action = entry.action;
          if (action.kind !== "focus") throw new Error("unreachable");
          return {
            frame: entry.globalStart,
            ids: action.payload.ids,
            mode: action.payload.mode,
            actionId: action.id,
          };
        }),
    });

    const templateProps = parseTemplateProps(scene, `scenes[${index}]`);
    const cameraCompiled = compileCameraKeyframes({
      sceneId: scene.id,
      start: range.start,
      end: range.end,
      width: spec.output.width,
      height: spec.output.height,
      actions,
      elementsById,
    });

    scenes.push({
      id: scene.id,
      kind: scene.kind,
      index,
      range,
      transitionIn: {
        type: scene.transitionIn.type,
        durationFrames: scene.transitionIn.durationFrames,
        range:
          scene.transitionIn.durationFrames > 0
            ? {
                start: range.start,
                end: range.start + scene.transitionIn.durationFrames,
              }
            : null,
      },
      purpose: scene.purpose,
      elements: scene.elements,
      actions,
      focusRanges: focus.ranges,
      camera: cameraCompiled.keyframes,
      cameraFollows: cameraCompiled.follows,
      props: templateProps.props,
      sourceIds: scene.sourceIds,
      narrationIds: scene.narrationIds,
      hideElements: scene.hideElements,
    });
  });

  const captions = compileCaptions({
    fps,
    durationInFrames: totalFrames,
    narration: spec.narration,
    captionActions,
    enabled: spec.captions.enabled,
  });

  const audio = compileAudioEvents({
    fps,
    durationInFrames: totalFrames,
    narration: spec.narration,
    music: spec.music,
    audioActions,
  }).events;

  const beatFramesList = beatFrames(totalFrames, {
    bpm: spec.bpm,
    beatOffsetSec: spec.beatOffsetSec,
    fps,
  });

  return {
    specId: spec.id,
    schemaVersion: spec.schemaVersion,
    language: spec.language,
    topic: spec.topic,
    audience: spec.audience,
    keyQuestion: spec.keyQuestion,
    takeaway: spec.takeaway,
    template: spec.template,
    themeId: spec.themeId,
    width: spec.output.width,
    height: spec.output.height,
    fps,
    bpm: spec.bpm,
    beatOffsetSec: spec.beatOffsetSec,
    durationInFrames: totalFrames,
    beatFrames: beatFramesList,
    scenes,
    actions: allActions,
    captions,
    audio,
    sources: spec.sources,
    assets: spec.assets,
    narration: spec.narration,
    music: spec.music,
    captionPosition: spec.captions.position,
    captionMaxLines: spec.captions.maxLines,
    captionStyle: spec.captions.style,
    stats: {
      sceneCount: scenes.length,
      elementCount: scenes.reduce((sum, scene) => sum + scene.elements.length, 0),
      actionCount: allActions.length,
      captionCount: captions.length,
      audioEventCount: audio.length,
      beatCount: beatFramesList.length,
      totalFrames,
      durationSec: totalFrames / fps,
    },
  };
}

/**
 * Pure entry point: no network, no React, no file I/O, no randomness.
 * Parses an unknown JSON value, validates it and compiles the frame timeline.
 */
export function compileSpec(raw: unknown): CompileResult {
  const parsed = parseSpec(raw);
  if ("diagnostics" in parsed) return { ok: false, diagnostics: parsed.diagnostics };
  const bindingResolution = resolveBindings(parsed.spec);
  const spec = bindingResolution.spec;

  const rangesResult = computeSceneRanges(spec.scenes);
  const diagnostics: Diagnostic[] = [...rangesResult.diagnostics, ...bindingResolution.diagnostics];
  diagnostics.push(...validateSpec(spec, rangesResult.ranges, rangesResult.totalFrames));

  if (hasErrors(diagnostics)) return { ok: false, diagnostics };

  const timeline = buildTimeline(spec, rangesResult.ranges, rangesResult.totalFrames);
  return { ok: true, timeline, diagnostics };
}

