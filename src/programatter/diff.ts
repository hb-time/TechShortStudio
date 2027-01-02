import type { VideoSpec } from "../schema/spec";

export interface DiffChange {
  resource: string;
  kind: "added" | "removed" | "modified";
  fields: string[];
  before?: unknown;
  after?: unknown;
}

export interface SpecDiff {
  changes: DiffChange[];
  affectedResources: string[];
  deletedResources: string[];
  durationChanges: Array<{ sceneId: string; beforeFrames: number; afterFrames: number; deltaFrames: number }>;
  beforeSummary: Record<string, unknown>;
  afterSummary: Record<string, unknown>;
  counts: { added: number; removed: number; modified: number };
}

function projectBase(project: { uid?: string; path?: string }): string {
  if (project.uid) return `pm://techshort/projects/${project.uid}`;
  if (project.path) return `pm://techshort/projects/${project.path.split("/").map(encodeURIComponent).join("/")}`;
  return "pm://techshort/projects/@current";
}

function summary(spec: VideoSpec): Record<string, unknown> {
  return {
    id: spec.id,
    topic: spec.topic,
    template: spec.template,
    durationFrames: spec.scenes.reduce((sum, scene) => sum + scene.durationFrames, 0),
    sceneCount: spec.scenes.length,
    elementCount: spec.scenes.reduce((sum, scene) => sum + scene.elements.length, 0),
    actionCount: spec.scenes.reduce((sum, scene) => sum + scene.actions.length, 0),
    narrationCount: spec.narration.length,
    bindingCount: spec.bindings?.length ?? 0,
    assetCount: spec.assets.length,
    music: spec.music ? { ...spec.music } : null,
  };
}

function changedTopFields(a: unknown, b: unknown, limit = 20): string[] {
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return a === b ? [] : ["value"];
  const aa = a as Record<string, unknown>;
  const bb = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(aa), ...Object.keys(bb)]);
  const out: string[] = [];
  for (const key of keys) {
    if (JSON.stringify(aa[key]) !== JSON.stringify(bb[key])) out.push(key);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Structured diff of two VideoSpecs using the same pm:// resource URIs the
 * tools operate on.
 */
export function diffSpecs(before: VideoSpec | null, after: VideoSpec | null, project: { uid?: string; path?: string }): SpecDiff {
  const base = projectBase(project);
  const changes: DiffChange[] = [];
  const beforeSummary = before ? summary(before) : {};
  const afterSummary = after ? summary(after) : {};
  const durationChanges: Array<{ sceneId: string; beforeFrames: number; afterFrames: number; deltaFrames: number }> = [];
  if (!before && after) {
    changes.push({ resource: base, kind: "added", fields: Object.keys(afterSummary), after: afterSummary });
  } else if (before && !after) {
    changes.push({ resource: base, kind: "removed", fields: Object.keys(beforeSummary), before: beforeSummary });
  } else if (before && after) {
    if (before.id !== after.id) changes.push({ resource: base, kind: "modified", fields: ["id"], before: before.id, after: after.id });
    if (before.topic !== after.topic) changes.push({ resource: base, kind: "modified", fields: ["topic"], before: before.topic, after: after.topic });
    if (before.themeId !== after.themeId) changes.push({ resource: base, kind: "modified", fields: ["themeId"], before: before.themeId, after: after.themeId });
    if (before.template !== after.template) changes.push({ resource: base, kind: "modified", fields: ["template"], before: before.template, after: after.template });
    if (JSON.stringify(before.output) !== JSON.stringify(after.output)) changes.push({ resource: base, kind: "modified", fields: ["output"], before: before.output, after: after.output });
    if (JSON.stringify(before.music ?? null) !== JSON.stringify(after.music ?? null)) changes.push({ resource: `${base}/music`, kind: before.music && after.music ? "modified" : after.music ? "added" : "removed", fields: changedTopFields(before.music, after.music), before: before.music ?? null, after: after.music ?? null });

    const beforeNarr = new Map(before.narration.map((item) => [item.id, item]));
    const afterNarr = new Map(after.narration.map((item) => [item.id, item]));
    for (const [id, item] of afterNarr) {
      const old = beforeNarr.get(id);
      const uri = `${base}/narration/${id}`;
      if (!old) changes.push({ resource: uri, kind: "added", fields: Object.keys(item), after: item });
      else {
        const fields = changedTopFields(old, item);
        if (fields.length) changes.push({ resource: uri, kind: "modified", fields, before: old, after: item });
      }
    }
    for (const [id, item] of beforeNarr) if (!afterNarr.has(id)) changes.push({ resource: `${base}/narration/${id}`, kind: "removed", fields: Object.keys(item), before: item });

    const beforeBind = new Map((before.bindings ?? []).map((item) => [item.id, item]));
    const afterBind = new Map((after.bindings ?? []).map((item) => [item.id, item]));
    for (const [id, item] of afterBind) {
      const old = beforeBind.get(id);
      const uri = `${base}/bindings/${id}`;
      if (!old) changes.push({ resource: uri, kind: "added", fields: Object.keys(item), after: item });
      else {
        const fields = changedTopFields(old, item);
        if (fields.length) changes.push({ resource: uri, kind: "modified", fields, before: old, after: item });
      }
    }
    for (const [id, item] of beforeBind) if (!afterBind.has(id)) changes.push({ resource: `${base}/bindings/${id}`, kind: "removed", fields: Object.keys(item), before: item });

    const beforeAssets = new Map(before.assets.map((item) => [item.id, item]));
    const afterAssets = new Map(after.assets.map((item) => [item.id, item]));
    for (const [id, item] of afterAssets) {
      const old = beforeAssets.get(id);
      const uri = `${base}/assets/${id}`;
      if (!old) changes.push({ resource: uri, kind: "added", fields: Object.keys(item), after: item });
      else if (JSON.stringify(old) !== JSON.stringify(item)) changes.push({ resource: uri, kind: "modified", fields: changedTopFields(old, item), before: old, after: item });
    }
    for (const [id, item] of beforeAssets) if (!afterAssets.has(id)) changes.push({ resource: `${base}/assets/${id}`, kind: "removed", fields: Object.keys(item), before: item });

    const beforeScenes = new Map(before.scenes.map((item) => [item.id, item]));
    const afterScenes = new Map(after.scenes.map((item) => [item.id, item]));
    for (const scene of after.scenes) {
      const oldScene = beforeScenes.get(scene.id);
      const sceneUri = `${base}/scenes/${scene.id}`;
      if (!oldScene) {
        changes.push({ resource: sceneUri, kind: "added", fields: ["elements", "actions"], after: { id: scene.id, durationFrames: scene.durationFrames } });
        continue;
      }
      if (oldScene.durationFrames !== scene.durationFrames) {
        durationChanges.push({
          sceneId: scene.id,
          beforeFrames: oldScene.durationFrames,
          afterFrames: scene.durationFrames,
          deltaFrames: scene.durationFrames - oldScene.durationFrames,
        });
        changes.push({ resource: sceneUri, kind: "modified", fields: ["durationFrames"], before: oldScene.durationFrames, after: scene.durationFrames });
      }
      const sceneFields = changedTopFields(
        Object.fromEntries(Object.entries(oldScene).filter(([key]) => !["elements", "actions"].includes(key))),
        Object.fromEntries(Object.entries(scene).filter(([key]) => !["elements", "actions"].includes(key))),
      );
      if (sceneFields.length) changes.push({ resource: sceneUri, kind: "modified", fields: sceneFields, before: oldScene.durationFrames, after: scene.durationFrames });

      const oldElements = new Map(oldScene.elements.map((item) => [item.id, item]));
      const newElements = new Map(scene.elements.map((item) => [item.id, item]));
      for (const [id, item] of newElements) {
        const old = oldElements.get(id);
        const uri = `${sceneUri}/elements/${id}`;
        if (!old) changes.push({ resource: uri, kind: "added", fields: Object.keys(item), after: { id: item.id, type: item.type, rect: item.rect } });
        else {
          const fields = changedTopFields(old, item);
          if (fields.length) changes.push({ resource: uri, kind: "modified", fields, before: old, after: item });
        }
      }
      for (const [id, item] of oldElements) if (!newElements.has(id)) changes.push({ resource: `${sceneUri}/elements/${id}`, kind: "removed", fields: Object.keys(item), before: { id: item.id, type: item.type } });

      const oldActions = new Map(oldScene.actions.map((item) => [item.id, item]));
      const newActions = new Map(scene.actions.map((item) => [item.id, item]));
      for (const [id, item] of newActions) {
        const old = oldActions.get(id);
        const uri = `${sceneUri}/actions/${id}`;
        if (!old) changes.push({ resource: uri, kind: "added", fields: Object.keys(item), after: { id: item.id, kind: item.kind, atFrame: item.atFrame, durationFrames: item.durationFrames } });
        else {
          const fields = changedTopFields(old, item);
          if (fields.length) changes.push({ resource: uri, kind: "modified", fields, before: old, after: item });
        }
      }
      for (const [id, item] of oldActions) if (!newActions.has(id)) changes.push({ resource: `${sceneUri}/actions/${id}`, kind: "removed", fields: Object.keys(item), before: { id: item.id, kind: item.kind } });
    }
    for (const scene of before.scenes) if (!afterScenes.has(scene.id)) changes.push({ resource: `${base}/scenes/${scene.id}`, kind: "removed", fields: ["scenes"], before: { id: scene.id, durationFrames: scene.durationFrames } });
  }
  const affected = [...new Set(changes.map((change) => change.resource))];
  const deleted = changes.filter((change) => change.kind === "removed").map((change) => change.resource);
  return {
    changes,
    affectedResources: affected,
    deletedResources: deleted,
    durationChanges,
    beforeSummary,
    afterSummary,
    counts: {
      added: changes.filter((change) => change.kind === "added").length,
      removed: changes.filter((change) => change.kind === "removed").length,
      modified: changes.filter((change) => change.kind === "modified").length,
    },
  };
}
