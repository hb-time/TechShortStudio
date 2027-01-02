/**
 * Derive a standalone preview VideoSpec without mutating the source project.
 *
 * Supported options: duration (frames), target resolution (relayout), mute
 * (drop voice/music/SFX and their assets), hideCaptions, and an independent
 * preview id. All truncation stays on integer frames and produces a spec that
 * passes the normal compiler validation.
 */
import type { VideoSpec } from "../schema/spec";
import type { SceneSpec } from "../schema/scene";
import { compileSpec } from "./compile";
import { relayoutSpec } from "./relayout";
import { expressionReferences, readBindingTarget } from "./bindings";
import { VideoSpecSchema } from "../schema/spec";

export interface PreviewOptions {
  durationFrames?: number;
  width?: number;
  height?: number;
  mute?: boolean;
  hideCaptions?: boolean;
  idSuffix?: string;
}

export type PreviewResult =
  | { ok: true; spec: VideoSpec; notes: string[]; durationFrames: number }
  | { ok: false; code: string; error: string };

function truncateScenes(scenes: SceneSpec[], targetFrames: number): SceneSpec[] {
  const kept: SceneSpec[] = [];
  let end = 0;
  for (let index = 0; index < scenes.length; index += 1) {
    const source = scenes[index] as SceneSpec;
    const scene = structuredClone(source);
    if (index === 0) {
      if (scene.transitionIn.durationFrames !== 0 || scene.transitionIn.type !== "cut") {
        scene.transitionIn = { type: "cut", durationFrames: 0 };
      }
    }
    const overlap = index === 0 ? 0 : scene.transitionIn.durationFrames;
    let start = index === 0 ? 0 : end - overlap;
    if (start >= targetFrames) break;
    const available = targetFrames - start;
    if (scene.durationFrames <= available) {
      kept.push(scene);
      end = start + scene.durationFrames;
      continue;
    }
    let newDuration = available;
    if (index > 0 && scene.transitionIn.durationFrames >= newDuration) {
      scene.transitionIn = { type: "cut", durationFrames: 0 };
      start = end;
      newDuration = targetFrames - start;
      if (newDuration <= 0) break;
    }
    scene.durationFrames = newDuration;
    kept.push(scene);
    break;
  }
  return kept;
}

function pruneSceneContent(scene: SceneSpec): void {
  const limit = scene.durationFrames;
  scene.actions = scene.actions.flatMap((action) => {
    if (action.atFrame >= limit) return [];
    if (action.atFrame + action.durationFrames > limit) {
      const clipped = limit - action.atFrame;
      if (action.kind === "audio" && clipped <= 0) return [];
      action.durationFrames = Math.max(0, clipped);
      if (action.kind === "audio") {
        const sourceIn = action.payload.sourceInFrame ?? 0;
        action.payload.sourceOutFrame = sourceIn + Math.max(1, action.durationFrames);
        if (action.payload.fadeInFrames !== undefined) action.payload.fadeInFrames = Math.min(action.payload.fadeInFrames, action.durationFrames);
        if (action.payload.fadeOutFrames !== undefined) action.payload.fadeOutFrames = Math.min(action.payload.fadeOutFrames, action.durationFrames);
      }
      if (action.kind === "camera") {
        // A clipped camera path no longer matches its step sum; drop the
        // optional step partition rather than leaving an invalid action.
        delete action.payload.pathStepFrames;
        if (action.payload.follow) {
          action.payload.follow.zoomStages = action.payload.follow.zoomStages.filter((stage) => stage.atFrame <= action.durationFrames);
        }
      }
    }
    return [action];
  });
  for (const element of scene.elements) {
    if (element.type !== "svg") continue;
    for (const track of element.tracks) {
      track.keyframes = track.keyframes.filter((key) => key.frame < limit);
    }
    element.tracks = element.tracks.filter((track) => track.keyframes.length > 0);
    for (const link of element.links ?? []) {
      link.events = link.events.filter((event) => event.frame < limit);
    }
  }
}

export function derivePreviewSpec(spec: VideoSpec, options: PreviewOptions = {}): PreviewResult {
  const parsed = VideoSpecSchema.safeParse(spec);
  if (!parsed.success) {
    return { ok: false, code: "SCHEMA_INVALID", error: parsed.error.issues.map((issue) => issue.message).join("; ") };
  }
  const baseCompiled = compileSpec(parsed.data);
  if (!baseCompiled.ok) {
    return { ok: false, code: "COMPILE_INVALID", error: baseCompiled.diagnostics.map((item) => item.message).join("; ") };
  }
  const originalFrames = baseCompiled.timeline.durationInFrames;
  let targetFrames = options.durationFrames === undefined ? originalFrames : Math.round(options.durationFrames);
  if (!Number.isInteger(targetFrames) || targetFrames < 1) {
    return { ok: false, code: "BAD_DURATION", error: "预览时长必须是正整数帧" };
  }
  if (targetFrames > originalFrames) targetFrames = originalFrames;

  let next = structuredClone(parsed.data) as VideoSpec;
  const notes: string[] = [];
  if (options.width !== undefined || options.height !== undefined) {
    const width = options.width ?? next.output.width;
    const height = options.height ?? next.output.height;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 320 || width > 3840 || height < 320 || height > 3840) {
      return { ok: false, code: "BAD_RESOLUTION", error: "预览分辨率必须在 320–3840 之间" };
    }
    if (width !== next.output.width || height !== next.output.height) {
      next = relayoutSpec(next, { width, height });
      notes.push(`relayout ${next.output.width}×${next.output.height}`);
    }
  }

  // Recompile after optional relayout so scene ranges are authoritative.
  const afterLayout = compileSpec(next);
  if (!afterLayout.ok) return { ok: false, code: "COMPILE_INVALID", error: afterLayout.diagnostics.map((item) => item.message).join("; ") };
  const layoutFrames = afterLayout.timeline.durationInFrames;
  if (targetFrames > layoutFrames) targetFrames = layoutFrames;

  next.scenes = truncateScenes(next.scenes, targetFrames);
  if (next.scenes.length === 0) return { ok: false, code: "EMPTY_PREVIEW", error: "预览截断后没有场景" };
  for (const scene of next.scenes) pruneSceneContent(scene);

  const targetMs = (targetFrames / next.output.fps) * 1000;
  next.narration = next.narration
    .filter((item) => item.startMs < targetMs)
    .map((item) => ({ ...item, endMs: Math.min(item.endMs, targetMs) }))
    .filter((item) => item.endMs > item.startMs);
  const narrationIds = new Set(next.narration.map((item) => item.id));
  for (const scene of next.scenes) {
    scene.narrationIds = scene.narrationIds.filter((id) => narrationIds.has(id));
  }
  next.targetDurationSec = Number((targetFrames / next.output.fps).toFixed(3));
  notes.push(`truncate to ${targetFrames}f`);

  if (next.music) {
    const start = Math.max(0, Math.min(targetFrames - 1, next.music.startFrame ?? 0));
    const end = Math.min(targetFrames, start + (next.music.durationFrames ?? targetFrames - start));
    next.music.startFrame = start;
    next.music.durationFrames = Math.max(1, end - start);
  }

  if (options.hideCaptions) {
    next.captions = { ...next.captions, enabled: false };
    notes.push("captions disabled");
  }
  if (options.mute) {
    delete next.music;
    next.narration = next.narration.map((item) => {
      const rest = { ...item };
      delete rest.audioAssetId;
      delete rest.sourceInFrame;
      return rest;
    });
    for (const scene of next.scenes) {
      scene.actions = scene.actions.filter((action) => action.kind !== "audio");
    }
    notes.push("muted (voice/music/sfx removed)");
  }

  // Prune sources/assets that are no longer referenced after truncation/mute.
  const usedSources = new Set(next.scenes.flatMap((scene) => scene.sourceIds));
  next.sources = next.sources.filter((source) => usedSources.has(source.id));
  for (const scene of next.scenes) scene.sourceIds = scene.sourceIds.filter((id) => usedSources.has(id));
  const usedAssets = new Set<string>();
  for (const scene of next.scenes) {
    for (const element of scene.elements) {
      if ((element.type === "image" || element.type === "svg") && element.assetId) usedAssets.add(element.assetId);
    }
    for (const action of scene.actions) {
      if (action.kind === "audio") usedAssets.add(action.payload.assetId);
    }
  }
  for (const item of next.narration) if (item.audioAssetId) usedAssets.add(item.audioAssetId);
  if (next.music) usedAssets.add(next.music.assetId);
  next.assets = next.assets.filter((asset) => usedAssets.has(asset.id));

  // Bindings may target keyframes that were truncated away; drop invalid
  // targets and then any binding whose expression references a removed id.
  if (next.bindings && next.bindings.length > 0) {
    let keptBindings = next.bindings.filter((binding) => readBindingTarget(next, binding.target) !== null);
    let changed = true;
    while (changed) {
      changed = false;
      const ids = new Set(keptBindings.map((binding) => binding.id));
      const filtered = keptBindings.filter((binding) => {
        if (!binding.expression?.trim()) return true;
        try {
          return expressionReferences(binding.expression).every((ref) => ids.has(ref));
        } catch {
          return false;
        }
      });
      if (filtered.length !== keptBindings.length) changed = true;
      keptBindings = filtered;
    }
    if (keptBindings.length > 0) next.bindings = keptBindings;
    else delete next.bindings;
  }

  const suffix = options.idSuffix ?? "preview";
  const previewId = `${next.id}-${suffix}`.slice(0, 64).replace(/[^A-Za-z0-9._-]/g, "-");
  next.id = previewId;

  const check = compileSpec(next);
  if (!check.ok) {
    return { ok: false, code: "COMPILE_INVALID", error: check.diagnostics.map((item) => item.message).join("; ") };
  }
  return { ok: true, spec: next, notes, durationFrames: check.timeline.durationInFrames };
}
