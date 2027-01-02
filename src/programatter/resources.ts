import type { SceneElement } from "../schema/elements";
import type { VideoSpec } from "../schema/spec";
import type { SceneSpec } from "../schema/scene";
import type { SvgElement } from "../schema/elements";
import type { SvgNode, SvgTrack } from "../schema/svg";
import { ProgramatterError } from "./errors";

export const PM_AUTHORITY = "techshort";
export const PM_PREFIX = `pm://${PM_AUTHORITY}/`;

export const RESOURCE_TYPES = [
  "workspace",
  "project",
  "draft",
  "scene",
  "element",
  "action",
  "narration",
  "music",
  "binding",
  "svg-node",
  "svg-link",
  "svg-track",
  "svg-keyframe",
  "project-asset",
  "asset",
  "job",
  "file",
  "ui",
  "command",
  "commands",
  "snapshot",
  "revision",
  "transaction",
  "plan",
  "report",
  "preview",
  "session",
] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export interface ParsedProjectRef {
  mode: "current" | "uid" | "path";
  uid?: string;
  path?: string;
}

export interface ParsedResource {
  raw: string;
  kind: ResourceType;
  project?: ParsedProjectRef;
  sceneId?: string;
  elementId?: string;
  actionId?: string;
  narrationId?: string;
  bindingId?: string;
  svgNodeId?: string;
  svgLinkId?: string;
  svgTrackId?: string;
  keyframeFrame?: number;
  assetId?: string;
  assetPath?: string;
  jobId?: string;
  filePath?: string;
  uiTarget?: string;
  commandType?: string;
  recordId?: string;
  snapshotProjectId?: string;
  snapshotFile?: string;
  alias?: "current-project" | "active-scene" | "selected-element" | "selected-action";
}

export interface ResourceDescriptor {
  uri: string;
  canonical: string;
  type: ResourceType;
  label: string;
  parent?: string;
  childrenCount?: number;
  revision?: number;
  exists: boolean;
  data?: Record<string, unknown>;
  limits?: string[];
  diagnostics?: unknown[];
  revisionScoped?: boolean;
}

export interface ListResourceOptions {
  kind?: ResourceType | "all";
  depth?: number;
  limit?: number;
  includeData?: boolean;
  cursor?: string;
}

function invalid(message: string, details: Record<string, unknown> = {}): never {
  throw new ProgramatterError("RESOURCE_INVALID", message, { details });
}

function decodeSegment(segment: string, original: string): string {
  if (!segment) invalid("资源 URI 包含空路径段", { uri: original });
  if (segment === "." || segment === "..") invalid("资源 URI 不允许 . 或 ..", { uri: original, segment });
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    invalid("资源 URI 百分号编码非法", { uri: original, segment });
  }
  if (decoded.includes("/") || decoded.includes("\\") || decoded.includes("\0") || [...decoded].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)) {
    invalid("资源 URI 包含非法字符", { uri: original, segment });
  }
  if (decoded === "." || decoded === "..") invalid("资源 URI 不允许 . 或 ..", { uri: original, segment });
  return decoded;
}

export function encodeUriSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/%2E/gi, ".").replace(/%2D/gi, "-").replace(/%5F/gi, "_").replace(/%7E/gi, "~");
}

export function buildPmUri(segments: readonly string[]): string {
  return `${PM_PREFIX}${segments.map(encodeUriSegment).join("/")}`;
}

export function buildProjectUri(project: { uid?: string; path?: string }, rest: readonly string[] = []): string {
  if (project.uid) return buildPmUri(["projects", project.uid, ...rest]);
  if (project.path) return buildPmUri(["projects", ...project.path.split("/").filter(Boolean), ...rest]);
  return buildPmUri(["projects", "@current", ...rest]);
}

const PROJECT_CHILD_MARKERS = new Set([
  "scenes",
  "narration",
  "music",
  "bindings",
  "assets",
  "revisions",
  "snapshots",
]);

function parseProjectChild(segments: readonly string[], base: ParsedResource): ParsedResource {
  if (segments.length === 0) {
    base.kind = base.project?.mode === "current" && base.alias ? base.kind : "project";
    return base;
  }
  const first = segments[0];
  const second = segments[1];
  if (first === "scenes") {
    if (!second) invalid("场景 URI 缺少 sceneId", { uri: base.raw });
    base.kind = "scene";
    base.sceneId = second;
    const rest = segments.slice(2);
    return parseSceneChild(rest, base);
  }
  if (first === "narration") {
    if (!second) invalid("旁白 URI 缺少 narrationId", { uri: base.raw });
    if (segments.length !== 2) invalid("旁白 URI 路径长度非法", { uri: base.raw });
    base.kind = "narration";
    base.narrationId = second;
    return base;
  }
  if (first === "music") {
    if (segments.length !== 1) invalid("music URI 路径长度非法", { uri: base.raw });
    base.kind = "music";
    return base;
  }
  if (first === "bindings") {
    if (!second || segments.length !== 2) invalid("binding URI 必须为 bindings/<id>", { uri: base.raw });
    base.kind = "binding";
    base.bindingId = second;
    return base;
  }
  if (first === "assets") {
    if (!second || segments.length !== 2) invalid("project-asset URI 必须为 assets/<assetId>", { uri: base.raw });
    base.kind = "project-asset";
    base.assetId = second;
    return base;
  }
  if (first === "revisions") {
    if (!second || segments.length !== 2) invalid("revision URI 必须为 revisions/<id>", { uri: base.raw });
    base.kind = "revision";
    base.recordId = second;
    return base;
  }
  if (first === "snapshots") {
    if (!second || segments.length < 2) invalid("snapshot URI 必须为 snapshots/<project>/<file>", { uri: base.raw });
    base.kind = "snapshot";
    base.snapshotProjectId = second;
    base.snapshotFile = segments.slice(2).join("/");
    return base;
  }
  invalid(`未知项目子资源路径: ${first}`, { uri: base.raw });
}

function parseSceneChild(segments: readonly string[], base: ParsedResource): ParsedResource {
  if (segments.length === 0) return base;
  const first = segments[0];
  const second = segments[1];
  if (first === "elements") {
    if (!second) invalid("元素 URI 缺少 elementId", { uri: base.raw });
    base.kind = "element";
    base.elementId = second;
    const rest = segments.slice(2);
    if (rest.length === 0) return base;
    if (rest[0] === "svg-nodes") {
      const nodeId = rest[1];
      if (!nodeId) invalid("svg-node URI 缺少 nodeId", { uri: base.raw });
      base.kind = "svg-node";
      base.svgNodeId = nodeId;
      if (rest.length > 2) invalid("svg-node URI 路径过长", { uri: base.raw });
      return base;
    }
    if (rest[0] === "svg-links") {
      const linkId = rest[1];
      if (!linkId || rest.length !== 2) invalid("svg-link URI 必须为 svg-links/<id>", { uri: base.raw });
      base.kind = "svg-link";
      base.svgLinkId = linkId;
      return base;
    }
    if (rest[0] === "tracks") {
      const trackId = rest[1];
      if (!trackId) invalid("svg-track URI 缺少 trackId", { uri: base.raw });
      if (rest.length === 2) {
        base.kind = "svg-track";
        base.svgTrackId = trackId;
        return base;
      }
      if (rest.length === 4 && rest[2] === "keyframes") {
        const frameRaw = rest[3] as string;
        if (!/^\d+$/.test(frameRaw)) invalid("keyframe 帧号必须是非负整数", { uri: base.raw, frame: frameRaw });
        base.kind = "svg-keyframe";
        base.svgTrackId = trackId;
        base.keyframeFrame = Number(frameRaw);
        return base;
      }
      invalid("svg-track URI 路径非法", { uri: base.raw });
    }
    if (rest[0] === "actions") invalid("动作 URI 应直接位于场景下: actions/<id>", { uri: base.raw });
    invalid(`未知元素子资源路径: ${rest[0]}`, { uri: base.raw });
  }
  if (first === "actions") {
    if (!second || segments.length !== 2) invalid("action URI 必须为 actions/<id>", { uri: base.raw });
    base.kind = "action";
    base.actionId = second;
    return base;
  }
  invalid(`未知场景子资源路径: ${first}`, { uri: base.raw });
}

export function parsePmUri(input: string): ParsedResource {
  if (typeof input !== "string" || input.length === 0 || input.length > 4096) {
    invalid("资源 URI 长度非法", { uri: input });
  }
  if (!input.startsWith(PM_PREFIX)) {
    invalid(`资源 URI 必须以 ${PM_PREFIX} 开头`, { uri: input });
  }
  if (input.includes("?") || input.includes("#")) {
    invalid("资源 URI 第一版不支持 query 或 fragment", { uri: input });
  }
  const tail = input.slice(PM_PREFIX.length);
  if (!tail) invalid("资源 URI 缺少资源类型", { uri: input });
  const rawSegments = tail.split("/");
  const segments = rawSegments.map((segment) => decodeSegment(segment, input));
  const type = segments[0] as string;
  const base: ParsedResource = { raw: input, kind: "workspace" };

  if (type === "workspace") {
    if (segments.length !== 1) invalid("workspace URI 不接受子路径", { uri: input });
    base.kind = "workspace";
    return base;
  }
  if (type === "projects") {
    const rest = segments.slice(1);
    if (rest.length === 0) {
      base.kind = "workspace";
      return base;
    }
    const first = rest[0] as string;
    if (first === "@current") {
      base.project = { mode: "current" };
      const child = rest.slice(1);
      if (child.length === 0) {
        base.kind = "project";
        base.alias = "current-project";
        return base;
      }
      if (child[0] === "scenes" && child[1] === "@active") {
        base.alias = child[2] === "elements" && child[3] === "@selected" ? "selected-element" : child[2] === "actions" && child[3] === "@selected" ? "selected-action" : "active-scene";
        base.kind = base.alias === "selected-element" ? "element" : base.alias === "selected-action" ? "action" : "scene";
        if (base.alias === "active-scene" && child.length !== 2) {
          // allow resolving deeper concrete child under @active
          base.alias = undefined;
          base.kind = "scene";
          base.sceneId = "@active";
          base.project = { mode: "current" };
          return parseSceneChild(child.slice(2), base);
        }
        return base;
      }
      return parseProjectChild(child, base);
    }
    if (/^proj_[A-Za-z0-9_-]+$/.test(first)) {
      base.project = { mode: "uid", uid: first };
      const child = rest.slice(1);
      if (child.length === 0) {
        base.kind = "project";
        return base;
      }
      return parseProjectChild(child, base);
    }
    const jsonIndex = rest.findIndex((segment) => segment.endsWith(".json"));
    let pathSegments: string[];
    let childSegments: string[];
    if (jsonIndex >= 0) {
      pathSegments = rest.slice(0, jsonIndex + 1);
      childSegments = rest.slice(jsonIndex + 1);
    } else {
      const markerIndex = rest.findIndex((segment) => PROJECT_CHILD_MARKERS.has(segment));
      if (markerIndex >= 0) {
        pathSegments = rest.slice(0, markerIndex);
        childSegments = rest.slice(markerIndex);
      } else {
        pathSegments = rest.slice(0, 1);
        childSegments = rest.slice(1);
      }
    }
    if (pathSegments.length === 0 || pathSegments.some((s) => !s)) invalid("项目路径为空", { uri: input });
    const path = pathSegments.join("/");
    if (!path.startsWith("examples/") && !path.startsWith("studio/projects/") && !path.startsWith("studio/exports/previews/")) {
      throw new ProgramatterError("RESOURCE_PATH_FORBIDDEN", `项目资源路径不在允许范围: ${path}`, {
        details: { uri: input, path, allowed: ["examples/", "studio/projects/", "studio/exports/previews/"] },
      });
    }
    base.project = { mode: "path", path };
    return parseProjectChild(childSegments, base);
  }
  if (type === "assets") {
    if (segments.length < 2) invalid("asset URI 缺少文件路径", { uri: input });
    base.kind = "asset";
    base.assetPath = segments.slice(1).join("/");
    return base;
  }
  if (type === "jobs") {
    if (!segments[1] || segments.length !== 2) invalid("job URI 必须为 jobs/<jobId>", { uri: input });
    base.kind = "job";
    base.jobId = segments[1] as string;
    return base;
  }
  if (type === "files") {
    if (segments.length < 2) invalid("file URI 缺少相对路径", { uri: input });
    base.kind = "file";
    base.filePath = segments.slice(1).join("/");
    return base;
  }
  if (type === "ui") {
    if (!segments[1] || segments.length < 2) invalid("ui URI 缺少目标名称", { uri: input });
    base.kind = "ui";
    base.uiTarget = segments.slice(1).join("/");
    return base;
  }
  if (type === "commands") {
    if (segments.length === 1) {
      base.kind = "commands";
      return base;
    }
    if (segments.length !== 2 || !segments[1]) invalid("command URI 必须为 commands/<type>", { uri: input });
    base.kind = "command";
    base.commandType = segments[1] as string;
    return base;
  }
  if (type === "snapshots") {
    if (segments.length < 3) invalid("snapshot URI 必须为 snapshots/<project>/<file>", { uri: input });
    base.kind = "snapshot";
    base.snapshotProjectId = segments[1] as string;
    base.snapshotFile = segments.slice(2).join("/");
    return base;
  }
  const pluralRecords: Record<string, ResourceType> = {
    drafts: "draft",
    transactions: "transaction",
    plans: "plan",
    reports: "report",
    previews: "preview",
    sessions: "session",
    revisions: "revision",
  };
  if (pluralRecords[type]) {
    if (!segments[1] || segments.length !== 2) invalid(`${type} URI 必须为 ${type}/<id>`, { uri: input });
    base.kind = pluralRecords[type] as ResourceType;
    base.recordId = segments[1] as string;
    return base;
  }
  if (type === "draft" || type === "transaction" || type === "plan" || type === "report" || type === "preview" || type === "session" || type === "revision") {
    if (!segments[1] || segments.length !== 2) invalid(`${type} URI 必须为 ${type}/<id>`, { uri: input });
    base.kind = type;
    base.recordId = segments[1] as string;
    return base;
  }
  if (type === "project") {
    if (!segments[1] || segments.length !== 2) invalid("project URI 必须为 project/<id>", { uri: input });
    base.kind = "project";
    base.project = { mode: "uid", uid: segments[1] as string };
    return base;
  }
  invalid(`未知资源类型: ${type}`, { uri: input });
}

export function isPmUri(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(PM_PREFIX);
}

export function formatProjectPath(project: { path: string; uid?: string }): string {
  return project.path.replace(/\\/g, "/");
}

export function canonicalProjectResource(project: { uid?: string; path?: string }, rest: readonly string[] = []): string {
  return buildProjectUri(project, rest);
}

export function specSummary(spec: VideoSpec): Record<string, unknown> {
  return {
    id: spec.id,
    topic: spec.topic,
    template: spec.template,
    themeId: spec.themeId,
    schemaVersion: spec.schemaVersion,
    language: spec.language,
    output: spec.output,
    durationFrames: spec.scenes.reduce((sum, scene) => sum + scene.durationFrames, 0),
    sceneCount: spec.scenes.length,
    elementCount: spec.scenes.reduce((sum, scene) => sum + scene.elements.length, 0),
    actionCount: spec.scenes.reduce((sum, scene) => sum + scene.actions.length, 0),
    captionCount: spec.scenes.reduce((sum, scene) => sum + scene.actions.filter((action) => action.kind === "caption").length, 0),
    narrationCount: spec.narration.length,
    assetCount: spec.assets.length,
    bindingCount: spec.bindings?.length ?? 0,
  };
}

export function findSvgNodeById(nodes: SvgNode[], id: string): SvgNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findSvgNodeById(node.children ?? [], id);
    if (nested) return nested;
  }
  return null;
}

export function countNodes(nodes: SvgNode[]): number {
  let count = 0;
  for (const node of nodes) {
    count += 1;
    count += countNodes(node.children ?? []);
  }
  return count;
}

export function getScene(spec: VideoSpec, sceneId: string): SceneSpec {
  const scene = spec.scenes.find((item) => item.id === sceneId);
  if (!scene) throw new ProgramatterError("RESOURCE_NOT_FOUND", `场景 ${sceneId} 不存在`, { details: { sceneId } });
  return scene;
}

export function getElement(scene: SceneSpec, elementId: string): SceneElement {
  const element = scene.elements.find((item) => item.id === elementId);
  if (!element) throw new ProgramatterError("RESOURCE_NOT_FOUND", `元素 ${elementId} 不存在`, { details: { sceneId: scene.id, elementId } });
  return element;
}

export function getSvgElement(scene: SceneSpec, elementId: string): SvgElement {
  const element = getElement(scene, elementId);
  if (element.type !== "svg") {
    throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", `元素 ${elementId} 不是 SVG 元素`, { details: { elementId, actualType: element.type } });
  }
  return element;
}

export function getTrack(element: SvgElement, trackId: string): SvgTrack {
  const track = element.tracks.find((item) => item.id === trackId);
  if (!track) throw new ProgramatterError("RESOURCE_NOT_FOUND", `SVG 轨道 ${trackId} 不存在`, { details: { elementId: element.id, trackId } });
  return track;
}

/**
 * Resolve a project-scoped resource (project or any descendant) against a
 * concrete VideoSpec. The caller has already resolved project path/uid.
 */
export function describeSpecResource(
  spec: VideoSpec,
  resource: ParsedResource,
  project: { uid?: string; path?: string },
  revision: number,
): ResourceDescriptor {
  const base = canonicalProjectResource(project);
  const uriFor = (rest: string[]) => canonicalProjectResource(project, rest);
  const projectDescriptor = (): ResourceDescriptor => ({
    uri: base,
    canonical: base,
    type: "project",
    label: `${spec.id} · ${spec.topic}`,
    revision,
    exists: true,
    data: specSummary(spec),
    limits: ["project.json max 20MB", "examples read-only", "write requires L1/L2 approval"],
  });
  if (!resource.sceneId && resource.kind === "project") return projectDescriptor();
  if (resource.kind === "narration") {
    const item = spec.narration.find((entry) => entry.id === resource.narrationId);
    if (!item) throw new ProgramatterError("RESOURCE_NOT_FOUND", `旁白 ${resource.narrationId} 不存在`, { details: { uri: resource.raw } });
    return {
      uri: uriFor(["narration", item.id]),
      canonical: uriFor(["narration", item.id]),
      type: "narration",
      label: item.text.slice(0, 60),
      parent: base,
      revision,
      exists: true,
      data: { id: item.id, startMs: item.startMs, endMs: item.endMs, textLength: item.text.length },
    };
  }
  if (resource.kind === "music") {
    if (!spec.music) throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前工程没有背景音乐", { details: { uri: resource.raw } });
    return {
      uri: uriFor(["music"]),
      canonical: uriFor(["music"]),
      type: "music",
      label: `music · ${spec.music.assetId}`,
      parent: base,
      revision,
      exists: true,
      data: { ...spec.music },
    };
  }
  if (resource.kind === "binding") {
    const binding = (spec.bindings ?? []).find((item) => item.id === resource.bindingId);
    if (!binding) throw new ProgramatterError("RESOURCE_NOT_FOUND", `绑定 ${resource.bindingId} 不存在`, { details: { uri: resource.raw } });
    return {
      uri: uriFor(["bindings", binding.id]),
      canonical: uriFor(["bindings", binding.id]),
      type: "binding",
      label: binding.label ?? binding.id,
      parent: base,
      revision,
      exists: true,
      data: { ...binding },
    };
  }
  if (resource.kind === "project-asset") {
    const asset = spec.assets.find((item) => item.id === resource.assetId);
    if (!asset) throw new ProgramatterError("RESOURCE_NOT_FOUND", `工程素材 ${resource.assetId} 不存在`, { details: { uri: resource.raw } });
    return {
      uri: uriFor(["assets", asset.id]),
      canonical: uriFor(["assets", asset.id]),
      type: "project-asset",
      label: asset.id,
      parent: base,
      revision,
      exists: true,
      data: { ...asset },
    };
  }
  if (!resource.sceneId) throw new ProgramatterError("RESOURCE_NOT_FOUND", "资源不存在", { details: { uri: resource.raw } });
  const scene = getScene(spec, resource.sceneId);
  const sceneUri = uriFor(["scenes", scene.id]);
  if (resource.kind === "scene") {
    const start = spec.scenes.slice(0, spec.scenes.findIndex((item) => item.id === scene.id)).reduce((sum, item) => sum + item.durationFrames, 0);
    return {
      uri: sceneUri,
      canonical: sceneUri,
      type: "scene",
      label: `${scene.id} · ${scene.purpose}`,
      parent: base,
      childrenCount: scene.elements.length + scene.actions.length,
      revision,
      exists: true,
      data: {
        id: scene.id,
        kind: scene.kind,
        durationFrames: scene.durationFrames,
        startFrame: start,
        endFrame: start + scene.durationFrames - 1,
        elementIds: scene.elements.map((e) => e.id),
        actionIds: scene.actions.map((a) => a.id),
        transitionIn: scene.transitionIn,
      },
    };
  }
  if (!resource.elementId && !resource.actionId) throw new ProgramatterError("RESOURCE_NOT_FOUND", "资源不存在", { details: { uri: resource.raw } });
  if (resource.kind === "action" || (resource.actionId && resource.elementId)) {
    const action = scene.actions.find((item) => item.id === resource.actionId);
    if (!action) throw new ProgramatterError("RESOURCE_NOT_FOUND", `动作 ${resource.actionId} 不存在`, { details: { uri: resource.raw, sceneId: scene.id } });
    const actionUri = uriFor(["scenes", scene.id, "actions", action.id]);
    return {
      uri: actionUri,
      canonical: actionUri,
      type: "action",
      label: `${action.kind} · ${action.id}`,
      parent: sceneUri,
      revision,
      exists: true,
      data: {
        id: action.id,
        kind: action.kind,
        atFrame: action.atFrame,
        durationFrames: action.durationFrames,
        payload: "payload" in action ? action.payload : undefined,
      },
    };
  }
  if (!resource.elementId) throw new ProgramatterError("RESOURCE_NOT_FOUND", "资源不存在", { details: { uri: resource.raw } });
  const element = getElement(scene, resource.elementId);
  const elementUri = uriFor(["scenes", scene.id, "elements", element.id]);
  if (resource.kind === "element") {
    return {
      uri: elementUri,
      canonical: elementUri,
      type: "element",
      label: `${element.type} · ${element.id}`,
      parent: sceneUri,
      revision,
      exists: true,
      data: {
        id: element.id,
        type: element.type,
        layer: element.layer,
        rect: element.rect,
        rotation: element.rotation ?? 0,
        label: element.label ?? null,
      },
    };
  }
  if (element.type !== "svg") {
    throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", `元素 ${element.id} 不是 SVG，不能定位 SVG 子资源`, { details: { elementId: element.id, type: element.type } });
  }
  if (resource.kind === "svg-node" || resource.svgNodeId) {
    if (!resource.svgNodeId) throw new ProgramatterError("RESOURCE_INVALID", "svg-node URI 缺少节点 ID", { details: { uri: resource.raw } });
    const node = findSvgNodeById(element.nodes, resource.svgNodeId);
    if (!node) throw new ProgramatterError("RESOURCE_NOT_FOUND", `SVG 节点 ${resource.svgNodeId} 不存在`, { details: { uri: resource.raw } });
    const nodeUri = uriFor(["scenes", scene.id, "elements", element.id, "svg-nodes", node.id]);
    return {
      uri: nodeUri,
      canonical: nodeUri,
      type: "svg-node",
      label: node.name ?? node.id,
      parent: elementUri,
      revision,
      exists: true,
      data: { id: node.id, type: node.type, hidden: node.hidden, childCount: node.children?.length ?? 0 },
    };
  }
  if (resource.kind === "svg-link" || resource.svgLinkId) {
    const link = (element.links ?? []).find((item) => item.id === resource.svgLinkId);
    if (!link) throw new ProgramatterError("RESOURCE_NOT_FOUND", `SVG 联动 ${resource.svgLinkId} 不存在`, { details: { uri: resource.raw } });
    const linkUri = uriFor(["scenes", scene.id, "elements", element.id, "svg-links", link.id]);
    return {
      uri: linkUri,
      canonical: linkUri,
      type: "svg-link",
      label: link.id,
      parent: elementUri,
      revision,
      exists: true,
      data: { ...link },
    };
  }
  if (resource.kind === "svg-track" || resource.svgTrackId) {
    if (!resource.svgTrackId) throw new ProgramatterError("RESOURCE_INVALID", "svg-track URI 缺少轨道 ID", { details: { uri: resource.raw } });
    const track = getTrack(element, resource.svgTrackId);
    const trackUri = uriFor(["scenes", scene.id, "elements", element.id, "tracks", track.id]);
    if (resource.kind === "svg-keyframe") {
      if (resource.keyframeFrame === undefined) throw new ProgramatterError("RESOURCE_INVALID", "svg-keyframe URI 缺少帧号", { details: { uri: resource.raw } });
      const key = track.keyframes.find((item) => item.frame === resource.keyframeFrame);
      if (!key) {
        const stale = track.keyframes.length > 0;
        throw new ProgramatterError(stale ? "RESOURCE_STALE" : "RESOURCE_NOT_FOUND", `关键帧 f${resource.keyframeFrame} 在轨道 ${track.id} 中不存在（关键帧使用 revision 作用域帧号寻址）`, {
          details: { uri: resource.raw, trackId: track.id, frame: resource.keyframeFrame, revisionScoped: true, availableFrames: track.keyframes.map((k) => k.frame) },
        });
      }
      const keyUri = uriFor(["scenes", scene.id, "elements", element.id, "tracks", track.id, "keyframes", String(key.frame)]);
      return {
        uri: keyUri,
        canonical: keyUri,
        type: "svg-keyframe",
        label: `${track.id} @f${key.frame}`,
        parent: trackUri,
        revision,
        exists: true,
        revisionScoped: true,
        data: { ...key, trackId: track.id, targetId: track.targetId, property: track.property },
      };
    }
    return {
      uri: trackUri,
      canonical: trackUri,
      type: "svg-track",
      label: `${track.targetId}.${track.property}`,
      parent: elementUri,
      revision,
      exists: true,
      data: {
        id: track.id,
        targetId: track.targetId,
        property: track.property,
        stopIndex: track.stopIndex,
        keyframeCount: track.keyframes.length,
        keyframes: track.keyframes.map((k) => ({ frame: k.frame, value: k.value })),
      },
    };
  }
  throw new ProgramatterError("RESOURCE_NOT_FOUND", "资源不存在", { details: { uri: resource.raw } });
}

export function listProjectResources(
  project: { uid?: string; path?: string },
  spec: VideoSpec,
  options: ListResourceOptions = {},
): { resources: ResourceDescriptor[]; nextCursor: string | null } {
  const depth = Math.max(0, Math.min(4, Math.floor(options.depth ?? 2)));
  const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 200)));
  const cursor = options.cursor ? Number(options.cursor) : 0;
  const start = Number.isFinite(cursor) && cursor >= 0 ? Math.floor(cursor) : 0;
  const kind = options.kind ?? "all";
  const includeData = options.includeData === true;
  const items: ResourceDescriptor[] = [];
  const base = canonicalProjectResource(project);
  const push = (item: ResourceDescriptor) => {
    if (kind !== "all" && item.type !== kind) return;
    if (!includeData) {
      const { data: _data, ...rest } = item;
      void _data;
      items.push(rest);
    } else items.push(item);
  };
  push({
    uri: base,
    canonical: base,
    type: "project",
    label: `${spec.id} · ${spec.topic}`,
    exists: true,
    childrenCount: spec.scenes.length,
  });
  if (depth >= 1) {
    for (const [index, scene] of spec.scenes.entries()) {
      const startFrame = spec.scenes.slice(0, index).reduce((sum, item) => sum + item.durationFrames, 0);
      const sceneUri = canonicalProjectResource(project, ["scenes", scene.id]);
      push({
        uri: sceneUri,
        canonical: sceneUri,
        type: "scene",
        label: `${scene.id} · ${scene.purpose}`,
        parent: base,
        exists: true,
        childrenCount: scene.elements.length + scene.actions.length,
        ...(includeData ? { data: { id: scene.id, durationFrames: scene.durationFrames, startFrame, endFrame: startFrame + scene.durationFrames - 1, kind: scene.kind } } : {}),
      });
      if (depth >= 2) {
        for (const element of scene.elements) {
          const elementUri = canonicalProjectResource(project, ["scenes", scene.id, "elements", element.id]);
          push({
            uri: elementUri,
            canonical: elementUri,
            type: "element",
            label: `${element.type} · ${element.id}`,
            parent: sceneUri,
            exists: true,
            childrenCount: element.type === "svg" ? countNodes(element.nodes) + element.tracks.length : 0,
            ...(includeData ? { data: { id: element.id, type: element.type, layer: element.layer, rect: element.rect } } : {}),
          });
          if (depth >= 3 && element.type === "svg") {
            for (const node of element.nodes) {
              const nodeUri = canonicalProjectResource(project, ["scenes", scene.id, "elements", element.id, "svg-nodes", node.id]);
              push({
                uri: nodeUri,
                canonical: nodeUri,
                type: "svg-node",
                label: node.name ?? node.id,
                parent: elementUri,
                exists: true,
                childrenCount: (node.children?.length ?? 0),
                ...(includeData ? { data: { id: node.id, type: node.type, hidden: node.hidden } } : {}),
              });
              if (depth >= 4) {
                const walkNested = (children: SvgNode[]) => {
                  for (const child of children) {
                    const childUri = canonicalProjectResource(project, ["scenes", scene.id, "elements", element.id, "svg-nodes", child.id]);
                    push({ uri: childUri, canonical: childUri, type: "svg-node", label: child.name ?? child.id, parent: nodeUri, exists: true, childrenCount: child.children?.length ?? 0 });
                    walkNested(child.children ?? []);
                  }
                };
                walkNested(node.children ?? []);
              }
            }
            for (const link of element.links ?? []) {
              const linkUri = canonicalProjectResource(project, ["scenes", scene.id, "elements", element.id, "svg-links", link.id]);
              push({ uri: linkUri, canonical: linkUri, type: "svg-link", label: link.id, parent: elementUri, exists: true });
            }
            for (const track of element.tracks) {
              const trackUri = canonicalProjectResource(project, ["scenes", scene.id, "elements", element.id, "tracks", track.id]);
              push({
                uri: trackUri,
                canonical: trackUri,
                type: "svg-track",
                label: `${track.targetId}.${track.property}`,
                parent: elementUri,
                exists: true,
                childrenCount: track.keyframes.length,
                ...(includeData ? { data: { id: track.id, targetId: track.targetId, property: track.property, keyframeCount: track.keyframes.length } } : {}),
              });
              if (depth >= 4) {
                for (const key of track.keyframes) {
                  const keyUri = canonicalProjectResource(project, ["scenes", scene.id, "elements", element.id, "tracks", track.id, "keyframes", String(key.frame)]);
                  push({ uri: keyUri, canonical: keyUri, type: "svg-keyframe", label: `${track.id} @f${key.frame}`, parent: trackUri, exists: true, revisionScoped: true });
                }
              }
            }
          }
        }
        for (const action of scene.actions) {
          const actionUri = canonicalProjectResource(project, ["scenes", scene.id, "actions", action.id]);
          push({
            uri: actionUri,
            canonical: actionUri,
            type: "action",
            label: `${action.kind} · ${action.id}`,
            parent: sceneUri,
            exists: true,
            ...(includeData ? { data: { id: action.id, kind: action.kind, atFrame: action.atFrame, durationFrames: action.durationFrames } } : {}),
          });
        }
      }
    }
    for (const narration of spec.narration) {
      const uri = canonicalProjectResource(project, ["narration", narration.id]);
      push({ uri, canonical: uri, type: "narration", label: narration.text.slice(0, 50), parent: base, exists: true, ...(includeData ? { data: { id: narration.id, startMs: narration.startMs, endMs: narration.endMs } } : {}) });
    }
    if (spec.music) {
      const uri = canonicalProjectResource(project, ["music"]);
      push({ uri, canonical: uri, type: "music", label: `music · ${spec.music.assetId}`, parent: base, exists: true, ...(includeData ? { data: { ...spec.music } } : {}) });
    }
    for (const binding of spec.bindings ?? []) {
      const uri = canonicalProjectResource(project, ["bindings", binding.id]);
      push({ uri, canonical: uri, type: "binding", label: binding.label ?? binding.id, parent: base, exists: true, ...(includeData ? { data: { ...binding } } : {}) });
    }
    for (const asset of spec.assets) {
      const uri = canonicalProjectResource(project, ["assets", asset.id]);
      push({ uri, canonical: uri, type: "project-asset", label: asset.id, parent: base, exists: true, ...(includeData ? { data: { ...asset } } : {}) });
    }
  }
  const slice = items.slice(start, start + limit);
  const next = start + limit < items.length ? String(start + limit) : null;
  return { resources: slice, nextCursor: next };
}

export const UI_TARGETS = [
  "workspace",
  "topbar",
  "project-list",
  "canvas",
  "player",
  "timeline",
  "inspector",
  "left-panel",
  "diagnostics",
  "bindings",
  "svg-tree",
  "render-center",
  "render-submit",
  "preview-export",
  "job-list",
  "verify-report",
  "scroll-action",
  "stagger",
  "retime",
  "statusbar",
  "view-tabs",
] as const;
export type UiTargetName = (typeof UI_TARGETS)[number];

export function isUiTarget(name: string): name is UiTargetName {
  return (UI_TARGETS as readonly string[]).includes(name);
}
