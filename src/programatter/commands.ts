import { z } from "zod";
import type { EditorCommand } from "../../studio/src/commands";
import type { SceneElement } from "../schema/elements";
import type { Action } from "../schema/actions";
import type { Asset } from "../schema/scene";
import type { SvgKeyframe, SvgNode, SvgTrack } from "../schema/svg";
import { AssetSchema } from "../schema/scene";
import { BindingSchema } from "../schema/bindings";
import type { MusicPolicy } from "../compiler/musicPolicy";
import type { PermissionTier } from "./policy";

export type CommandCategory = "scene" | "element" | "action" | "audio" | "svg" | "binding" | "timeline" | "transaction";

export interface ResourceField {
  path: string;
  types: string[];
  multiple?: boolean;
}

export interface CommandDefinition {
  type: EditorCommand["type"];
  category: CommandCategory;
  title: string;
  description: string;
  inputSchema: z.ZodTypeAny;
  example: EditorCommand;
  exampleProject?: string;
  resourceFields: ResourceField[];
  baseTier: PermissionTier;
  riskEvaluator: (command: EditorCommand, context?: { before?: unknown }) => PermissionTier;
  mutates: true;
  undoable: true;
  supportedResources: string[];
  preconditions: string[];
  validation: string[];
  effects: string[];
  availability: string;
  version: string;
}

const elementPatchSchema = z
  .object({
    layer: z.number().int().min(0).max(99).optional(),
    rect: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional(),
    rotation: z.number().min(-180).max(180).optional(),
    label: z.string().optional(),
    bleed: z.boolean().optional(),
    role: z.string().optional(),
    content: z.string().optional(),
    align: z.enum(["left", "center", "right"]).optional(),
    tone: z.string().optional(),
    animation: z.enum(["fade", "kinetic", "none"]).optional(),
    maxLines: z.number().int().min(1).max(8).optional(),
    title: z.string().optional(),
    subtitle: z.string().optional(),
    badge: z.string().optional(),
    variant: z.string().optional(),
    filename: z.string().optional(),
    language: z.string().optional(),
    lines: z.array(z.unknown()).optional(),
    output: z.array(z.unknown()).optional(),
    executionMode: z.enum(["none", "simulated", "verified"]).optional(),
    variables: z.array(z.unknown()).optional(),
    unit: z.string().optional(),
    scaleMax: z.number().positive().optional(),
    optionA: z.unknown().optional(),
    optionB: z.unknown().optional(),
    verdict: z.string().optional(),
    synthetic: z.boolean().optional(),
    url: z.string().optional(),
    rows: z.array(z.unknown()).optional(),
    initialState: z.string().optional(),
    states: z.array(z.string()).optional(),
    cursorLabel: z.string().optional(),
    chartType: z.enum(["bar", "line"]).optional(),
    categories: z.array(z.unknown()).optional(),
    axisMax: z.number().positive().optional(),
    sourceNote: z.string().optional(),
    shape: z.enum(["rect", "circle", "line", "arrow"]).optional(),
    fill: z.boolean().optional(),
    direction: z.enum(["right", "down", "left", "up"]).optional(),
    edges: z.array(z.unknown()).optional(),
    targetId: z.string().optional(),
    assetId: z.string().optional(),
    fit: z.enum(["cover", "contain"]).optional(),
    radius: z.number().min(0).max(200).optional(),
    border: z.boolean().optional(),
    alt: z.string().optional(),
    group: z.string().optional(),
    viewBox: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional(),
    preserveAspectRatio: z.string().optional(),
    nodes: z.array(z.unknown()).optional(),
    tracks: z.array(z.unknown()).optional(),
    links: z.array(z.unknown()).optional(),
    defs: z.unknown().optional(),
  })
  .strict();

const actionPatchSchema = z
  .object({
    atFrame: z.number().int().min(0).optional(),
    durationFrames: z.number().int().min(0).optional(),
    easing: z.enum(["linear", "easeIn", "easeOut", "easeInOut"]).optional(),
    easingBezier: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
    targetId: z.string().optional(),
    payload: z
      .object({
        to: z.unknown().optional(),
        from: z.unknown().optional(),
        ids: z.array(z.string()).optional(),
        mode: z.string().optional(),
        fromNodeId: z.string().optional(),
        toNodeId: z.string().optional(),
        line: z.number().int().min(0).optional(),
        count: z.number().int().min(0).optional(),
        rowIndex: z.number().int().min(0).optional(),
        text: z.string().optional(),
        offset: z.number().optional(),
        assetId: z.string().optional(),
        volume: z.number().min(0).max(1).optional(),
        sourceInFrame: z.number().int().min(0).optional(),
        sourceOutFrame: z.number().int().min(1).optional(),
        fadeInFrames: z.number().int().min(0).max(600).optional(),
        fadeOutFrames: z.number().int().min(0).max(600).optional(),
        preset: z.string().optional(),
        zoom: z.number().min(1).max(3).optional(),
        follow: z.unknown().optional(),
        path: z.array(z.unknown()).optional(),
        nodeId: z.string().optional(),
        lock: z.string().optional(),
        pathStepFrames: z.array(z.number().int().min(1)).optional(),
        pathEasing: z.array(z.unknown()).optional(),
        reveal: z.number().int().min(0).optional(),
        highlightIndex: z.number().int().min(0).optional(),
        name: z.string().optional(),
        value: z.string().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const scenePatchSchema = z
  .object({
    purpose: z.string().min(1).optional(),
    durationFrames: z.number().int().positive().optional(),
    transitionIn: z.unknown().optional(),
    focusIds: z.array(z.string()).optional(),
    contextIds: z.array(z.string()).optional(),
    visibleLayers: z.array(z.number().int()).optional(),
    hideElements: z.boolean().optional(),
    layout: z.unknown().optional(),
    elements: z.array(z.unknown()).optional(),
    actions: z.array(z.unknown()).optional(),
    narrationIds: z.array(z.string()).optional(),
    sourceIds: z.array(z.string()).optional(),
    props: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const narrationPatchSchema = z
  .object({
    text: z.string().min(1).optional(),
    startMs: z.number().min(0).optional(),
    endMs: z.number().positive().optional(),
    audioAssetId: z.string().min(1).optional(),
    sourceInFrame: z.number().int().min(0).optional(),
  })
  .strict();

const musicPatchSchema = z
  .object({
    assetId: z.string().min(1).optional(),
    volume: z.number().min(0).max(1).optional(),
    duckTo: z.number().min(0).max(1).optional(),
    startFrame: z.number().int().min(0).optional(),
    durationFrames: z.number().int().min(1).optional(),
    sourceInFrame: z.number().int().min(0).optional(),
  })
  .strict();

const svgNodePatchSchema = z
  .object({
    name: z.string().optional(),
    hidden: z.boolean().optional(),
    transform: z.record(z.string(), z.unknown()).optional(),
    style: z.record(z.string(), z.unknown()).optional(),
    geometry: z.record(z.string(), z.unknown()).optional(),
    repeat: z.record(z.string(), z.unknown()).optional(),
    pathMotion: z.unknown().optional(),
    morph: z.unknown().optional(),
  })
  .strict();

const svgTrackPatchSchema = z
  .object({
    targetId: z.string().optional(),
    property: z.string().optional(),
    stopIndex: z.number().int().min(0).max(31).optional(),
    keyframes: z.array(z.unknown()).min(1).max(600).optional(),
  })
  .strict();

const svgKeyframePatchSchema = z
  .object({
    frame: z.number().int().min(0).optional(),
    value: z.union([z.number().finite(), z.string()]).optional(),
    easing: z.enum(["linear", "easeIn", "easeOut", "easeInOut"]).optional(),
    easingBezier: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
    spring: z
      .object({
        stiffness: z.number().min(1).max(1000),
        damping: z.number().min(1).max(200),
        mass: z.number().min(0.1).max(20),
      })
      .optional(),
  })
  .strict();

const svgKeyframeItemSchema = z.object({ trackId: z.string(), frame: z.number().int().min(0) }).strict();
const svgKeyframeUpdateSchema = z
  .object({ trackId: z.string(), frame: z.number().int().min(0), patch: svgKeyframePatchSchema })
  .strict();

const motionPresetOptionsSchema = z
  .object({
    startFrame: z.number().int().min(0).optional(),
    durationFrames: z.number().int().min(2).optional(),
    delayFrames: z.number().int().min(0).optional(),
    from: z.number().finite().optional(),
    to: z.number().finite().optional(),
    easing: z.enum(["linear", "easeIn", "easeOut", "easeInOut"]).optional(),
    bezier: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
    overshoot: z.number().finite().optional(),
  })
  .strict();

const staggerOptionsSchema = z
  .object({
    property: z.enum(["opacity", "x", "y", "scaleX", "scaleY", "rotation"]),
    order: z.enum(["forward", "reverse", "center", "outside", "custom"]),
    durationFrames: z.number().int().min(1),
    staggerFrames: z.number().int().min(0),
    easing: z.enum(["glide", "snap", "press", "linear"]).optional(),
    startFrame: z.number().int().min(0).optional(),
    from: z.number().finite().optional(),
    to: z.number().finite().optional(),
    idPrefix: z.string().optional(),
  })
  .strict();

const baseSchema = (shape: Record<string, z.ZodTypeAny>) => z.object(shape).strict();

const elementIds = z.array(z.string().min(1)).min(1);
const actionIds = z.array(z.string().min(1)).min(1);
const assetRefSchema = z.union([AssetSchema, z.string().regex(/^pm:\/\//)]);

const schemas: Record<EditorCommand["type"], z.ZodTypeAny> = {
  addElement: baseSchema({ type: z.literal("addElement"), sceneId: z.string(), element: z.unknown(), asset: assetRefSchema.optional() }),
  updateElement: baseSchema({ type: z.literal("updateElement"), sceneId: z.string(), elementId: z.string(), patch: elementPatchSchema }),
  moveElements: baseSchema({ type: z.literal("moveElements"), sceneId: z.string(), elementIds, dx: z.number().finite(), dy: z.number().finite() }),
  deleteElements: baseSchema({ type: z.literal("deleteElements"), sceneId: z.string(), elementIds }),
  duplicateElements: baseSchema({
    type: z.literal("duplicateElements"),
    sceneId: z.string(),
    elementIds,
    offset: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
  }),
  alignElements: baseSchema({
    type: z.literal("alignElements"),
    sceneId: z.string(),
    elementIds,
    mode: z.enum(["left", "hcenter", "right", "top", "vcenter", "bottom"]),
  }),
  distributeElements: baseSchema({ type: z.literal("distributeElements"), sceneId: z.string(), elementIds, axis: z.enum(["x", "y"]) }),
  addAction: baseSchema({ type: z.literal("addAction"), sceneId: z.string(), action: z.unknown(), asset: assetRefSchema.optional() }),
  updateAction: baseSchema({ type: z.literal("updateAction"), sceneId: z.string(), actionId: z.string(), patch: actionPatchSchema }),
  moveAction: baseSchema({
    type: z.literal("moveAction"),
    sceneId: z.string(),
    actionId: z.string(),
    atFrame: z.number().int().min(0).optional(),
    durationFrames: z.number().int().min(0).optional(),
  }),
  moveActions: baseSchema({ type: z.literal("moveActions"), actionIds, frameDelta: z.number().int() }),
  scaleActions: baseSchema({ type: z.literal("scaleActions"), actionIds, factor: z.number().positive() }),
  trimAudioClip: baseSchema({
    type: z.literal("trimAudioClip"),
    sceneId: z.string(),
    actionId: z.string(),
    edge: z.enum(["left", "right"]),
    deltaFrames: z.number().int(),
  }),
  splitCaption: baseSchema({ type: z.literal("splitCaption"), sceneId: z.string(), actionId: z.string(), splitAtFrame: z.number().int().min(0) }),
  deleteActions: baseSchema({ type: z.literal("deleteActions"), actionIds }),
  duplicateActions: baseSchema({ type: z.literal("duplicateActions"), actionIds }),
  updateNarration: baseSchema({ type: z.literal("updateNarration"), narrationId: z.string(), patch: narrationPatchSchema }),
  updateMusic: baseSchema({ type: z.literal("updateMusic"), patch: musicPatchSchema }),
  updateScene: baseSchema({ type: z.literal("updateScene"), sceneId: z.string(), patch: scenePatchSchema }),
  updateSvgNode: baseSchema({
    type: z.literal("updateSvgNode"),
    sceneId: z.string(),
    elementId: z.string(),
    nodeId: z.string(),
    patch: svgNodePatchSchema,
  }),
  addSvgTrack: baseSchema({ type: z.literal("addSvgTrack"), sceneId: z.string(), elementId: z.string(), track: z.unknown() }),
  addSvgTracks: baseSchema({ type: z.literal("addSvgTracks"), sceneId: z.string(), elementId: z.string(), tracks: z.array(z.unknown()).min(1) }),
  updateSvgTrack: baseSchema({
    type: z.literal("updateSvgTrack"),
    sceneId: z.string(),
    elementId: z.string(),
    trackId: z.string(),
    patch: svgTrackPatchSchema,
  }),
  addSvgKeyframe: baseSchema({
    type: z.literal("addSvgKeyframe"),
    sceneId: z.string(),
    elementId: z.string(),
    trackId: z.string(),
    keyframe: z.unknown(),
  }),
  updateSvgKeyframe: baseSchema({
    type: z.literal("updateSvgKeyframe"),
    sceneId: z.string(),
    elementId: z.string(),
    trackId: z.string(),
    frame: z.number().int().min(0),
    patch: svgKeyframePatchSchema,
  }),
  updateSvgKeyframes: baseSchema({
    type: z.literal("updateSvgKeyframes"),
    sceneId: z.string(),
    elementId: z.string(),
    updates: z.array(svgKeyframeUpdateSchema).min(1),
  }),
  setSvgLinkEnabled: baseSchema({
    type: z.literal("setSvgLinkEnabled"),
    sceneId: z.string(),
    elementId: z.string(),
    linkId: z.string(),
    enabled: z.boolean(),
  }),
  deleteSvgKeyframes: baseSchema({
    type: z.literal("deleteSvgKeyframes"),
    sceneId: z.string(),
    elementId: z.string(),
    items: z.array(svgKeyframeItemSchema).min(1),
  }),
  moveSvgKeyframes: baseSchema({
    type: z.literal("moveSvgKeyframes"),
    sceneId: z.string(),
    elementId: z.string(),
    items: z.array(svgKeyframeItemSchema).min(1),
    deltaFrames: z.number().int(),
  }),
  retimeSegment: baseSchema({
    type: z.literal("retimeSegment"),
    sceneId: z.string(),
    elementId: z.string(),
    startFrame: z.number().int().min(0),
    endFrame: z.number().int().min(1),
    newEndFrame: z.number().int().min(1),
    scope: z.enum(["element", "scene"]).optional(),
    durationMode: z.enum(["keep", "sync", "trim"]).optional(),
    musicPolicy: z.enum(["keep", "follow", "trim", "fit"]).optional(),
  }),
  setBinding: baseSchema({ type: z.literal("setBinding"), binding: BindingSchema }),
  removeBinding: baseSchema({ type: z.literal("removeBinding"), bindingId: z.string() }),
  rebakeFollowGuide: baseSchema({
    type: z.literal("rebakeFollowGuide"),
    sceneId: z.string(),
    elementId: z.string(),
    actionId: z.string(),
    sourceNodeId: z.string(),
    guideNodeId: z.string().optional(),
    offsetX: z.number().finite().optional(),
    offsetY: z.number().finite().optional(),
    noClamp: z.boolean().optional(),
  }),
  batch: z.lazy(() =>
    baseSchema({
      type: z.literal("batch"),
      commands: z.array(z.lazy(() => anyCommandSchema)).min(1).max(50),
      label: z.string().max(120).optional(),
    }),
  ),
  duplicateSvgKeyframes: baseSchema({
    type: z.literal("duplicateSvgKeyframes"),
    sceneId: z.string(),
    elementId: z.string(),
    items: z.array(svgKeyframeItemSchema).min(1),
    offsetFrames: z.number().int().min(1).optional(),
  }),
  groupSvgNodes: baseSchema({
    type: z.literal("groupSvgNodes"),
    sceneId: z.string(),
    elementId: z.string(),
    nodeIds: z.array(z.string()).min(2),
  }),
  ungroupSvgNode: baseSchema({ type: z.literal("ungroupSvgNode"), sceneId: z.string(), elementId: z.string(), nodeId: z.string() }),
  replaceSvgSource: baseSchema({
    type: z.literal("replaceSvgSource"),
    sceneId: z.string(),
    elementId: z.string(),
    asset: AssetSchema,
    viewBox: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).strict(),
    nodes: z.array(z.unknown()).min(1),
    defs: z.unknown(),
  }),
  applyMotionPreset: baseSchema({
    type: z.literal("applyMotionPreset"),
    sceneId: z.string(),
    elementId: z.string(),
    kind: z.enum(["rise", "overshoot", "exit"]),
    nodeId: z.string(),
    options: motionPresetOptionsSchema.optional(),
  }),
  applyStagger: baseSchema({
    type: z.literal("applyStagger"),
    sceneId: z.string(),
    elementId: z.string(),
    nodeIds: z.array(z.string()).min(1),
    options: staggerOptionsSchema,
  }),
};

export const anyCommandSchema = z.union([
  schemas.addElement,
  schemas.updateElement,
  schemas.moveElements,
  schemas.deleteElements,
  schemas.duplicateElements,
  schemas.alignElements,
  schemas.distributeElements,
  schemas.addAction,
  schemas.updateAction,
  schemas.moveAction,
  schemas.moveActions,
  schemas.scaleActions,
  schemas.trimAudioClip,
  schemas.splitCaption,
  schemas.deleteActions,
  schemas.duplicateActions,
  schemas.updateNarration,
  schemas.updateMusic,
  schemas.updateScene,
  schemas.updateSvgNode,
  schemas.addSvgTrack,
  schemas.addSvgTracks,
  schemas.updateSvgTrack,
  schemas.addSvgKeyframe,
  schemas.updateSvgKeyframe,
  schemas.updateSvgKeyframes,
  schemas.setSvgLinkEnabled,
  schemas.deleteSvgKeyframes,
  schemas.moveSvgKeyframes,
  schemas.retimeSegment,
  schemas.setBinding,
  schemas.removeBinding,
  schemas.rebakeFollowGuide,
  schemas.batch,
  schemas.duplicateSvgKeyframes,
  schemas.groupSvgNodes,
  schemas.ungroupSvgNode,
  schemas.replaceSvgSource,
  schemas.applyMotionPreset,
  schemas.applyStagger,
]);

const defaultRisk = (baseTier: PermissionTier) => (command: EditorCommand): PermissionTier => {
  if (command.type === "batch") {
    return command.commands.some((item) => evaluateCommandRisk(item) === "L2") ? "L2" : baseTier;
  }
  if (command.type === "updateScene" && command.patch) {
    const patch = command.patch as Record<string, unknown>;
    if (["durationFrames", "transitionIn", "elements", "actions", "visibleLayers", "hideElements", "props"].some((key) => key in patch)) return "L2";
  }
  if (command.type === "updateElement" && command.patch) {
    const patch = command.patch as Record<string, unknown>;
    if (["type", "id", "nodes", "tracks", "links", "defs", "viewBox", "assetId"].some((key) => key in patch)) return "L2";
  }
  if (command.type === "updateSvgTrack" && command.patch && "keyframes" in (command.patch as Record<string, unknown>)) return "L2";
  if (command.type === "updateAction" && command.patch) {
    const patch = command.patch as Record<string, unknown>;
    if ("targetId" in patch || "kind" in patch) return "L2";
  }
  if (command.type === "updateSvgNode" && command.patch) {
    const patch = command.patch as Record<string, unknown>;
    if ("morph" in patch || "pathMotion" in patch) return "L1";
  }
  return baseTier;
};

const def = (
  type: EditorCommand["type"],
  meta: Omit<CommandDefinition, "type" | "inputSchema" | "riskEvaluator" | "mutates" | "undoable" | "version" | "availability"> & {
    baseTier: PermissionTier;
    riskEvaluator?: CommandDefinition["riskEvaluator"];
    availability?: string;
  },
): CommandDefinition => ({
  type,
  ...meta,
  inputSchema: schemas[type],
  riskEvaluator: meta.riskEvaluator ?? defaultRisk(meta.baseTier),
  mutates: true,
  undoable: true,
  version: "1",
  availability: meta.availability ?? "available",
});

const SCENE_FIELD: ResourceField = { path: "sceneId", types: ["scene"] };
const ELEMENT_FIELD: ResourceField = { path: "elementId", types: ["element"] };
const ACTION_FIELD: ResourceField = { path: "actionId", types: ["action"] };
const KEYFRAME_FIELDS: ResourceField[] = [
  { path: "items[].trackId", types: ["svg-track"] },
  { path: "updates[].trackId", types: ["svg-track"] },
];

export const COMMAND_REGISTRY = {
  addElement: def("addElement", {
    category: "element",
    title: "新增元素",
    description: "在指定场景新增一个 SceneElement，可选同时导入 Asset。",
    example: { type: "addElement", sceneId: "hook", element: { id: "note-demo", type: "text", layer: 4, rect: { x: 132, y: 300, w: 780, h: 120 }, content: "新增说明", role: "body", align: "left", tone: "neutral", animation: "fade", bleed: false } },
    exampleProject: "examples/rest-api.json",
    resourceFields: [SCENE_FIELD, { path: "asset", types: ["project-asset", "asset"] }],
    baseTier: "L1",
    supportedResources: ["scene", "project-asset", "asset"],
    preconditions: ["scene exists", "unique element id", "layer locked check"],
    validation: ["runtime schema", "VideoSpec schema + compile"],
    effects: ["scene.elements push", "revision +1", "undo entry"],
  }),
  updateElement: def("updateElement", {
    category: "element",
    title: "更新元素",
    description: "按严格字段白名单更新元素属性；不能修改 id/type，结构性 SVG 字段会升级 L2。",
    example: { type: "updateElement", sceneId: "hook", elementId: "title", patch: { content: "一次 HTTPS 请求" } },
    exampleProject: "examples/rest-api.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD],
    baseTier: "L1",
    supportedResources: ["scene", "element"],
    preconditions: ["scene/element exists", "element not locked"],
    validation: ["strict field whitelist", "immutable id/type", "VideoSpec schema + compile"],
    effects: ["element fields update", "revision +1"],
  }),
  moveElements: def("moveElements", {
    category: "element",
    title: "移动多个元素",
    description: "按固定帧/像素位移移动多个元素。",
    example: { type: "moveElements", sceneId: "hook", elementIds: ["title"], dx: 0, dy: 10 },
    exampleProject: "examples/rest-api.json",
    resourceFields: [SCENE_FIELD, { path: "elementIds[]", types: ["element"], multiple: true }],
    baseTier: "L1",
    supportedResources: ["scene", "element"],
    preconditions: ["all elements exist", "none locked"],
    validation: ["finite delta", "rect bounds checked by schema/compiler"],
    effects: ["rect x/y updates", "revision +1"],
  }),
  deleteElements: def("deleteElements", {
    category: "element",
    title: "删除元素",
    description: "L2：删除一个或多个元素及其相关引用。",
    example: { type: "deleteElements", sceneId: "hook", elementIds: ["note"] },
    exampleProject: "examples/rest-api.json",
    resourceFields: [SCENE_FIELD, { path: "elementIds[]", types: ["element"], multiple: true }],
    baseTier: "L2",
    supportedResources: ["scene", "element"],
    preconditions: ["elements exist", "not referenced by other elements/actions? compiler checks"],
    validation: ["cannot delete last element"],
    effects: ["elements removed", "actions referencing removed targets cascade/rejected", "revision +1"],
  }),
  duplicateElements: def("duplicateElements", {
    category: "element",
    title: "复制元素",
    description: "复制元素并返回 createdElementIds 供后续命令引用。",
    example: { type: "duplicateElements", sceneId: "hook", elementIds: ["title"], offset: { x: 10, y: 10 } },
    exampleProject: "examples/rest-api.json",
    resourceFields: [SCENE_FIELD, { path: "elementIds[]", types: ["element"], multiple: true }],
    baseTier: "L1",
    supportedResources: ["scene", "element"],
    preconditions: ["elements exist", "not locked"],
    validation: ["offset finite"],
    effects: ["new element ids", "revision +1"],
  }),
  alignElements: def("alignElements", {
    category: "element",
    title: "对齐元素",
    description: "对多个元素执行左/中/右/顶/中/底对齐。",
    example: { type: "alignElements", sceneId: "hook", elementIds: ["title", "note"], mode: "left" },
    exampleProject: "examples/rest-api.json",
    resourceFields: [SCENE_FIELD, { path: "elementIds[]", types: ["element"], multiple: true }],
    baseTier: "L1",
    supportedResources: ["scene", "element"],
    preconditions: ["at least 2 elements"],
    validation: ["recompute min/max rects"],
    effects: ["rect updates", "revision +1"],
  }),
  distributeElements: def("distributeElements", {
    category: "element",
    title: "分布元素",
    description: "沿 x/y 轴均匀分布多个元素。",
    example: { type: "distributeElements", sceneId: "problem", elementIds: ["client", "server", "page"], axis: "y" },
    exampleProject: "examples/rest-api.json",
    resourceFields: [SCENE_FIELD, { path: "elementIds[]", types: ["element"], multiple: true }],
    baseTier: "L1",
    supportedResources: ["scene", "element"],
    preconditions: ["at least 3 elements"],
    validation: ["outer anchors fixed"],
    effects: ["rect updates", "revision +1"],
  }),
  addAction: def("addAction", {
    category: "action",
    title: "新增动作",
    description: "在场景中新增 action（移动/状态/焦点/流程/字幕/音频/相机等）。",
    example: { type: "addAction", sceneId: "hook", action: { id: "hook-caption", kind: "caption", atFrame: 10, durationFrames: 20, easing: "easeInOut", payload: { text: "示例字幕" } } },
    exampleProject: "examples/rest-api.json",
    resourceFields: [SCENE_FIELD, { path: "action.targetId", types: ["element"] }, { path: "action.payload.assetId", types: ["project-asset"] }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "project-asset"],
    preconditions: ["unique action id", "frames within scene", "no overlap with same target"],
    validation: ["ActionSchema", "compile"],
    effects: ["scene.actions push", "revision +1"],
  }),
  updateAction: def("updateAction", {
    category: "action",
    title: "更新动作",
    description: "按严格字段白名单更新动作；修改 payload 会合并对象字段。",
    example: { type: "updateAction", sceneId: "trammel", actionId: "cap-slide", patch: { payload: { text: "一条连杆，画出圆与椭圆" } } },
    exampleProject: "examples/trammel-18s-2026.json",
    resourceFields: [SCENE_FIELD, ACTION_FIELD],
    baseTier: "L1",
    supportedResources: ["scene", "action"],
    preconditions: ["action exists", "not locked"],
    validation: ["strict patch whitelist", "immutable id/kind", "frame/overlap validation"],
    effects: ["action update", "revision +1"],
  }),
  moveAction: def("moveAction", {
    category: "action",
    title: "移动/改长动作",
    description: "调整单个动作的 atFrame / durationFrames。",
    example: { type: "moveAction", sceneId: "hook", actionId: "hook-click", atFrame: 20 },
    exampleProject: "examples/rest-api.json",
    resourceFields: [SCENE_FIELD, ACTION_FIELD],
    baseTier: "L1",
    supportedResources: ["scene", "action"],
    preconditions: ["action exists", "not locked"],
    validation: ["frame bounds", "no overlap"],
    effects: ["action frame update", "revision +1"],
  }),
  moveActions: def("moveActions", {
    category: "action",
    title: "批量移动动作",
    description: "按统一帧偏移移动多个动作。",
    example: { type: "moveActions", actionIds: ["problem-click"], frameDelta: 1 },
    exampleProject: "examples/rest-api.json",
    resourceFields: [{ path: "actionIds[]", types: ["action"], multiple: true }],
    baseTier: "L1",
    supportedResources: ["action"],
    preconditions: ["all actions exist", "not locked"],
    validation: ["frame bounds", "no overlap"],
    effects: ["action frames update", "revision +1"],
  }),
  scaleActions: def("scaleActions", {
    category: "action",
    title: "缩放动作时长",
    description: "按比例缩放多个动作的起止帧。",
    example: { type: "scaleActions", actionIds: ["problem-click"], factor: 1.1 },
    exampleProject: "examples/rest-api.json",
    resourceFields: [{ path: "actionIds[]", types: ["action"], multiple: true }],
    baseTier: "L1",
    supportedResources: ["action"],
    preconditions: ["factor > 0", "actions exist"],
    validation: ["integer frames", "no overlap"],
    effects: ["action frames scaled", "revision +1"],
  }),
  trimAudioClip: def("trimAudioClip", {
    category: "audio",
    title: "裁剪音频片段",
    description: "左右裁剪音频 action，同步 timelineStart 与 sourceIn/Out。",
    example: { type: "trimAudioClip", sceneId: "trammel", actionId: "sfx-final", edge: "left", deltaFrames: 1 },
    exampleProject: "examples/trammel-18s-2026.json",
    resourceFields: [SCENE_FIELD, ACTION_FIELD],
    baseTier: "L1",
    supportedResources: ["scene", "action"],
    preconditions: ["audio action", "not locked"],
    validation: ["minimum 1 frame", "source bounds"],
    effects: ["timeline/source trim", "revision +1"],
  }),
  splitCaption: def("splitCaption", {
    category: "action",
    title: "切分字幕",
    description: "在指定帧把 caption 切成两段稳定 id。",
    example: { type: "splitCaption", sceneId: "trammel", actionId: "cap-slide", splitAtFrame: 31 },
    exampleProject: "examples/trammel-18s-2026.json",
    resourceFields: [SCENE_FIELD, ACTION_FIELD],
    baseTier: "L1",
    supportedResources: ["scene", "action"],
    preconditions: ["caption action", "split point inside action"],
    validation: ["both halves >= 1 frame"],
    effects: ["caption split", "revision +1"],
  }),
  deleteActions: def("deleteActions", {
    category: "action",
    title: "删除动作",
    description: "L2：删除一个或多个动作。",
    example: { type: "deleteActions", actionIds: ["concl-success-sfx"] },
    exampleProject: "examples/rest-api.json",
    resourceFields: [{ path: "actionIds[]", types: ["action"], multiple: true }],
    baseTier: "L2",
    supportedResources: ["action"],
    preconditions: ["actions exist", "not locked"],
    validation: ["cascade link/audio references checked"],
    effects: ["actions removed", "revision +1"],
  }),
  duplicateActions: def("duplicateActions", {
    category: "action",
    title: "复制动作",
    description: "复制动作并返回 createdActionIds。",
    example: { type: "duplicateActions", actionIds: ["cap-slide"] },
    exampleProject: "examples/trammel-18s-2026.json",
    resourceFields: [{ path: "actionIds[]", types: ["action"], multiple: true }],
    baseTier: "L1",
    supportedResources: ["action"],
    preconditions: ["actions exist"],
    validation: ["generated id uniqueness"],
    effects: ["new actions", "revision +1"],
  }),
  updateNarration: def("updateNarration", {
    category: "audio",
    title: "更新旁白",
    description: "更新旁白文本/时间/音频素材绑定。",
    example: { type: "updateNarration", narrationId: "n1", patch: { text: "一次请求，如何安全抵达？" } },
    exampleProject: "examples/rest-api.json",
    resourceFields: [{ path: "narrationId", types: ["narration"] }, { path: "patch.audioAssetId", types: ["project-asset"] }],
    baseTier: "L1",
    supportedResources: ["narration", "project-asset"],
    preconditions: ["narration exists"],
    validation: ["strict patch whitelist", "time range within timeline"],
    effects: ["narration update", "revision +1"],
  }),
  updateMusic: def("updateMusic", {
    category: "audio",
    title: "更新音乐床",
    description: "更新音乐素材、音量、ducking、窗位与源入点。",
    example: { type: "updateMusic", patch: { volume: 0.18 } },
    exampleProject: "examples/rest-api.json",
    resourceFields: [{ path: "patch.assetId", types: ["project-asset"] }],
    baseTier: "L1",
    supportedResources: ["music", "project-asset"],
    preconditions: ["spec.music exists"],
    validation: ["strict patch whitelist", "duration/range within timeline"],
    effects: ["music update", "revision +1"],
  }),
  updateScene: def("updateScene", {
    category: "scene",
    title: "更新场景",
    description: "更新场景元数据；修改 duration/transition/elements/actions 等结构字段会升级为 L2。",
    example: { type: "updateScene", sceneId: "hook", patch: { purpose: "提出核心问题" } },
    exampleProject: "examples/rest-api.json",
    resourceFields: [SCENE_FIELD],
    baseTier: "L1",
    supportedResources: ["scene"],
    preconditions: ["scene exists", "id immutable"],
    validation: ["strict patch whitelist", "duration positive", "VideoSpec schema + compile"],
    effects: ["scene update", "revision +1"],
  }),
  updateSvgNode: def("updateSvgNode", {
    category: "svg",
    title: "更新 SVG 节点",
    description: "更新节点名称、可见性、transform/style/geometry/repeat/pathMotion/morph。",
    example: { type: "updateSvgNode", sceneId: "logo-build", elementId: "icon-stage", nodeId: "icon", patch: { hidden: true } },
    exampleProject: "examples/svg-demo-a-icon.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "nodeId", types: ["svg-node"] }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-node"],
    preconditions: ["SVG element/node exists", "not locked"],
    validation: ["strict patch whitelist", "SvgNodeSchema"],
    effects: ["SVG node update", "revision +1"],
  }),
  addSvgTrack: def("addSvgTrack", {
    category: "svg",
    title: "新增 SVG 轨道",
    description: "为 SVG 元素新增属性轨道。",
    example: {
      type: "addSvgTrack",
      sceneId: "logo-build",
      elementId: "icon-stage",
      track: { id: "icon-opacity", targetId: "icon", property: "opacity", keyframes: [{ frame: 0, value: 0, easing: "easeOut" }, { frame: 20, value: 1, easing: "easeOut" }] },
    },
    exampleProject: "examples/svg-demo-a-icon.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "track.targetId", types: ["svg-node", "svg-track"] }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-node"],
    preconditions: ["unique track id/slot"],
    validation: ["SvgTrackSchema", "keyframes within scene"],
    effects: ["track added", "revision +1"],
  }),
  addSvgTracks: def("addSvgTracks", {
    category: "svg",
    title: "批量新增 SVG 轨道",
    description: "原子新增多条 SVG 属性轨道（Preset/Stagger 底层命令）。",
    example: {
      type: "addSvgTracks",
      sceneId: "logo-build",
      elementId: "icon-stage",
      tracks: [{ id: "icon-y", targetId: "icon", property: "y", keyframes: [{ frame: 0, value: 0, easing: "easeOut" }, { frame: 10, value: 5, easing: "easeOut" }] }],
    },
    exampleProject: "examples/svg-demo-a-icon.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "tracks[].targetId", types: ["svg-node", "svg-track"] }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-node"],
    preconditions: ["unique ids/slots"],
    validation: ["SvgTrackSchema"],
    effects: ["tracks added", "revision +1"],
  }),
  updateSvgTrack: def("updateSvgTrack", {
    category: "svg",
    title: "更新 SVG 轨道",
    description: "更新轨道属性/关键帧；替换 keyframes 数组升级为 L2。",
    example: { type: "updateSvgTrack", sceneId: "logo-build", elementId: "icon-stage", trackId: "icon-in", patch: { property: "scaleX" } },
    exampleProject: "examples/svg-demo-a-icon.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "trackId", types: ["svg-track"] }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-track"],
    preconditions: ["track exists", "id immutable"],
    validation: ["strict patch whitelist", "SvgTrackSchema"],
    effects: ["track update", "revision +1"],
  }),
  addSvgKeyframe: def("addSvgKeyframe", {
    category: "svg",
    title: "新增 SVG 关键帧",
    description: "向 SVG 轨道新增关键帧，frame 唯一。",
    example: { type: "addSvgKeyframe", sceneId: "logo-build", elementId: "icon-stage", trackId: "icon-in", keyframe: { frame: 90, value: 1, easing: "easeOut" } },
    exampleProject: "examples/svg-demo-a-icon.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "trackId", types: ["svg-track"] }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-track"],
    preconditions: ["frame unique", "within scene"],
    validation: ["SvgKeyframeSchema"],
    effects: ["keyframe added", "revision +1"],
  }),
  updateSvgKeyframe: def("updateSvgKeyframe", {
    category: "svg",
    title: "更新 SVG 关键帧",
    description: "更新单条关键帧的值/缓动/spring/帧号。",
    example: { type: "updateSvgKeyframe", sceneId: "logo-build", elementId: "icon-stage", trackId: "icon-in", frame: 0, patch: { value: 0.2 } },
    exampleProject: "examples/svg-demo-a-icon.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "trackId", types: ["svg-track"] }, { path: "frame", types: ["svg-keyframe"] }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-track", "svg-keyframe"],
    preconditions: ["keyframe exists"],
    validation: ["strict patch whitelist", "frame uniqueness/bounds"],
    effects: ["keyframe update", "revision +1"],
  }),
  updateSvgKeyframes: def("updateSvgKeyframes", {
    category: "svg",
    title: "批量更新 SVG 关键帧",
    description: "在一个事务中更新多条关键帧（Stroke link 联动语义由命令内核处理）。",
    example: { type: "updateSvgKeyframes", sceneId: "logo-build", elementId: "icon-stage", updates: [{ trackId: "icon-in", frame: 0, patch: { value: 0.3 } }] },
    exampleProject: "examples/svg-demo-a-icon.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "updates[].trackId", types: ["svg-track"] }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-track", "svg-keyframe"],
    preconditions: ["all target keyframes exist"],
    validation: ["strict patches", "batch conflict checks"],
    effects: ["keyframes update", "revision +1"],
  }),
  setSvgLinkEnabled: def("setSvgLinkEnabled", {
    category: "svg",
    title: "开关 SVG 笔画联动",
    description: "启用/停用 path trim 与 pen progress 的联动。",
    example: { type: "setSvgLinkEnabled", sceneId: "logo-build", elementId: "icon-stage", linkId: "icon-link", enabled: false },
    exampleProject: "examples/programatter-fixture.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "linkId", types: ["svg-link"] }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-link"],
    preconditions: ["link exists"],
    validation: ["link schema"],
    effects: ["link.enabled update", "revision +1"],
  }),
  deleteSvgKeyframes: def("deleteSvgKeyframes", {
    category: "svg",
    title: "删除 SVG 关键帧",
    description: "L2：删除一个或多个 SVG 关键帧；每轨至少保留 1 个关键帧。",
    example: { type: "deleteSvgKeyframes", sceneId: "logo-build", elementId: "icon-stage", items: [{ trackId: "icon-in", frame: 30 }] },
    exampleProject: "examples/svg-demo-a-icon.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, ...KEYFRAME_FIELDS],
    baseTier: "L2",
    supportedResources: ["scene", "element", "svg-track", "svg-keyframe"],
    preconditions: ["keyframe exists", "track keeps >=1 key"],
    validation: ["bounds"],
    effects: ["keyframes removed", "revision +1"],
  }),
  moveSvgKeyframes: def("moveSvgKeyframes", {
    category: "svg",
    title: "移动 SVG 关键帧",
    description: "批量平移 SVG 关键帧帧号。",
    example: { type: "moveSvgKeyframes", sceneId: "logo-build", elementId: "icon-stage", items: [{ trackId: "icon-in", frame: 0 }], deltaFrames: 1 },
    exampleProject: "examples/svg-demo-a-icon.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, ...KEYFRAME_FIELDS],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-track", "svg-keyframe"],
    preconditions: ["keyframes exist", "target frames free"],
    validation: ["bounds", "no collisions"],
    effects: ["keyframe frames moved", "revision +1"],
  }),
  retimeSegment: def("retimeSegment", {
    category: "timeline",
    title: "场景区间 Retime",
    description: "L2：按 keep/sync/trim 策略重定时场景区间，联动 SVG 关键帧/镜头/字幕/音频/音乐/绑定与后续场景。",
    example: { type: "retimeSegment", sceneId: "trammel", elementId: "trammel-stage", startFrame: 276, endFrame: 414, newEndFrame: 394, scope: "scene", durationMode: "keep", musicPolicy: "follow" },
    exampleProject: "examples/trammel-18s-2026.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD],
    baseTier: "L2",
    supportedResources: ["scene", "element", "svg-keyframe", "action", "binding", "music"],
    preconditions: ["valid frame interval", "newEnd >= start+1"],
    validation: ["music policy", "all linked resources shifted within bounds"],
    effects: ["scene retime", "revision +1"],
    availability: "available (durationMode also exposes explicit alias presets preserveDuration / rippleDuration / trimToContent in policy docs)",
  }),
  setBinding: def("setBinding", {
    category: "binding",
    title: "设置参数绑定",
    description: "新增或更新数值绑定；表达式使用受限递归下降求值器，禁止任意 JS。",
    example: { type: "setBinding", binding: { id: "titleX", label: "title x", target: { kind: "elementRect", sceneId: "hook", elementId: "title", property: "x" }, enabled: true } },
    exampleProject: "examples/rest-api.json",
    resourceFields: [
      { path: "binding.target.sceneId", types: ["scene"] },
      { path: "binding.target.elementId", types: ["element"] },
      { path: "binding.target.trackId", types: ["svg-track"] },
      { path: "binding.target.nodeId", types: ["svg-node"] },
    ],
    baseTier: "L1",
    supportedResources: ["binding", "scene", "element", "svg-track", "svg-node"],
    preconditions: ["binding id unique/update", "target exists", "expression safe"],
    validation: ["BindingSchema", "cycle/unknown reference diagnostics"],
    effects: ["bindings update", "resolved targets update", "revision +1"],
  }),
  removeBinding: def("removeBinding", {
    category: "binding",
    title: "解除参数绑定",
    description: "L2：移除绑定并级联清理依赖它的派生绑定。",
    example: { type: "removeBinding", bindingId: "penX" },
    exampleProject: "examples/trammel-18s-2026.json",
    resourceFields: [{ path: "bindingId", types: ["binding"] }],
    baseTier: "L2",
    supportedResources: ["binding"],
    preconditions: ["binding exists"],
    validation: ["dependent closure recompute"],
    effects: ["binding removed", "derived bindings removed", "revision +1"],
  }),
  rebakeFollowGuide: def("rebakeFollowGuide", {
    category: "svg",
    title: "重烘焙相机跟随引导",
    description: "按求值后的源节点位置重建 follow 相机 guide x/y 关键帧，可覆盖预览。",
    example: { type: "rebakeFollowGuide", sceneId: "trammel", elementId: "trammel-stage", actionId: "cam-ellipse", sourceNodeId: "pen" },
    exampleProject: "examples/trammel-18s-2026.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, ACTION_FIELD, { path: "sourceNodeId", types: ["svg-node"] }, { path: "guideNodeId", types: ["svg-node"] }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "action", "svg-node", "svg-track"],
    preconditions: ["camera follow action exists", "source node exists"],
    validation: ["samples within scene", "clamped to viewport"],
    effects: ["guide tracks rewritten", "revision +1"],
  }),
  batch: def("batch", {
    category: "transaction",
    title: "原子批量命令",
    description: "在单一事务中依次执行多条命令；任意子命令失败时整批回滚。",
    example: { type: "batch", label: "hook move", commands: [{ type: "moveElements", sceneId: "hook", elementIds: ["title"], dx: 0, dy: 5 }, { type: "updateScene", sceneId: "hook", patch: { purpose: "问题引入" } }] },
    exampleProject: "examples/rest-api.json",
    resourceFields: [],
    baseTier: "L1",
    supportedResources: ["any"],
    preconditions: ["1..50 commands", "nest depth <= 4"],
    validation: ["per-command schema", "transaction atomicity", "risk inherits max child tier"],
    effects: ["one history entry", "one revision bump", "revision +1"],
  }),
  duplicateSvgKeyframes: def("duplicateSvgKeyframes", {
    category: "svg",
    title: "复制 SVG 关键帧",
    description: "在轨道上复制关键帧到偏移帧号，并返回新关键帧位置。",
    example: { type: "duplicateSvgKeyframes", sceneId: "logo-build", elementId: "icon-stage", items: [{ trackId: "icon-in", frame: 0 }], offsetFrames: 50 },
    exampleProject: "examples/svg-demo-a-icon.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, ...KEYFRAME_FIELDS],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-track", "svg-keyframe"],
    preconditions: ["source keys exist", "target frames free"],
    validation: ["bounds", "max 600 keys"],
    effects: ["new keyframes", "revision +1"],
  }),
  groupSvgNodes: def("groupSvgNodes", {
    category: "svg",
    title: "分组 SVG 节点",
    description: "把多个 SVG 节点归入新组，保持变换与 ID 稳定。",
    example: { type: "groupSvgNodes", sceneId: "logo-build", elementId: "icon-stage", nodeIds: ["bg", "glow"] },
    exampleProject: "examples/svg-demo-a-icon.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "nodeIds[]", types: ["svg-node"], multiple: true }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-node"],
    preconditions: ["nodes exist", "same parent?"],
    validation: [">=2 unique nodes"],
    effects: ["new group node", "revision +1"],
  }),
  ungroupSvgNode: def("ungroupSvgNode", {
    category: "svg",
    title: "解组 SVG 节点",
    description: "解组一个组节点，子节点回到父级并保留外观。",
    example: { type: "ungroupSvgNode", sceneId: "logo-build", elementId: "blank-stage", nodeId: "group-demo" },
    exampleProject: "examples/programatter-fixture.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "nodeId", types: ["svg-node"] }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-node"],
    preconditions: ["node exists", "node has children"],
    validation: ["id collisions"],
    effects: ["node replaced by children", "revision +1"],
  }),
  replaceSvgSource: def("replaceSvgSource", {
    category: "svg",
    title: "替换 SVG 源",
    description: "L2：用新 SVG asset/nodes/defs 完整替换元素几何（可保留或重建轨道）。",
    example: {
      type: "replaceSvgSource",
      sceneId: "logo-build",
      elementId: "blank-stage",
      asset: { id: "demo-icon-replaced", localPath: "assets/svg/demo-icon.svg", type: "image", license: "CC0-1.0", attribution: "demo", synthetic: false },
      viewBox: { x: 0, y: 0, w: 960, h: 540 },
      nodes: [{ id: "mark", type: "path", name: "Mark", hidden: false, transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0, anchorY: 0 }, style: { opacity: 1, fill: "#f8fafc", stroke: "none", strokeWidth: 0, visible: true }, geometry: { d: "M 0 0 H 10 V 10 Z" }, repeat: { count: 1, offsetX: 0, offsetY: 0, delayFrames: 0 }, children: [] }],
      defs: { gradients: [], masks: [] },
    },
    exampleProject: "examples/programatter-fixture.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "asset", types: ["project-asset", "asset"] }],
    baseTier: "L2",
    supportedResources: ["scene", "element", "project-asset", "asset"],
    preconditions: ["element is SVG"],
    validation: ["nodes schema", "defs schema"],
    effects: ["SVG nodes/defs replaced", "tracks referencing removed nodes handled", "revision +1"],
  }),
  applyMotionPreset: def("applyMotionPreset", {
    category: "svg",
    title: "应用 Motion Preset",
    description: "将 rise/overshoot/exit 预设参数化应用到 SVG 节点，生成普通可编辑 SvgTrack；单事务/单次撤销。",
    example: { type: "applyMotionPreset", sceneId: "logo-build", elementId: "icon-stage", kind: "rise", nodeId: "mark", options: { startFrame: 0, durationFrames: 20, delayFrames: 0, from: 0, to: 1, easing: "easeOut" } },
    exampleProject: "examples/svg-demo-a-icon.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "nodeId", types: ["svg-node"] }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-node"],
    preconditions: ["SVG node exists", "no conflicting property track", "range within scene"],
    validation: ["strict options whitelist", "MOTION_PRESET_PROFILES", "SvgTrackSchema + compile"],
    effects: ["preset tracks added", "revision +1", "single undo"],
  }),
  applyStagger: def("applyStagger", {
    category: "svg",
    title: "应用 Stagger",
    description: "对任意多个 SVG 节点按 forward/reverse/center/outside/custom 生成 stagger 轨道；冲突/越界整批拒绝。",
    example: { type: "applyStagger", sceneId: "logo-build", elementId: "blank-stage", nodeIds: ["group-demo", "child-demo"], options: { property: "opacity", order: "forward", durationFrames: 10, staggerFrames: 2, easing: "glide", startFrame: 0 } },
    exampleProject: "examples/programatter-fixture.json",
    resourceFields: [SCENE_FIELD, ELEMENT_FIELD, { path: "nodeIds[]", types: ["svg-node"], multiple: true }],
    baseTier: "L1",
    supportedResources: ["scene", "element", "svg-node"],
    preconditions: ["at least one node", "no duplicate ids/conflicts", "range within scene"],
    validation: ["strict options whitelist", "buildStaggerTracks", "SvgTrackSchema + compile"],
    effects: ["stagger tracks added", "revision +1", "single undo"],
  }),
} satisfies Record<EditorCommand["type"], CommandDefinition>;

export function getCommandDefinition(type: string): CommandDefinition | null {
  return (COMMAND_REGISTRY as Record<string, CommandDefinition>)[type] ?? null;
}

export function listCommandDefinitions(filters: {
  category?: string;
  tier?: string;
  type?: string;
  query?: string;
  availability?: string;
} = {}): CommandDefinition[] {
  return Object.values(COMMAND_REGISTRY).filter((item) => {
    if (filters.category && filters.category !== "all" && item.category !== filters.category) return false;
    if (filters.tier && filters.tier !== "all") {
      const tier = item.riskEvaluator(item.example);
      if (tier !== filters.tier && item.baseTier !== filters.tier) return false;
    }
    if (filters.type && item.type !== filters.type) return false;
    if (filters.availability && filters.availability !== "all" && item.availability !== filters.availability) return false;
    if (filters.query) {
      const needle = filters.query.toLowerCase();
      const hay = `${item.type} ${item.title} ${item.description} ${item.category}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

export function validateCommandShape(command: unknown): { ok: true; command: EditorCommand; definition: CommandDefinition } | { ok: false; message: string; type?: string } {
  if (!command || typeof command !== "object") return { ok: false, message: "命令必须是对象" };
  const type = (command as { type?: unknown }).type;
  if (typeof type !== "string") return { ok: false, message: "命令缺少 type" };
  const definition = getCommandDefinition(type);
  if (!definition) return { ok: false, message: `不支持的 EditorCommand: ${type}`, type };
  const parsed = definition.inputSchema.safeParse(command);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, message: `${type}: ${issue?.path.join(".") ?? "(root)"} ${issue?.message ?? "schema 校验失败"}`, type };
  }
  return { ok: true, command: parsed.data as EditorCommand, definition };
}

export function evaluateCommandRisk(command: EditorCommand): PermissionTier {
  const definition = getCommandDefinition(command.type);
  if (!definition) return "L2";
  return definition.riskEvaluator(command);
}

export function commandResourceFields(command: EditorCommand): ResourceField[] {
  const definition = getCommandDefinition(command.type);
  const own = definition?.resourceFields ?? [];
  if (command.type !== "batch") return own;
  const nested = command.commands.flatMap((item) => commandResourceFields(item));
  const unique = new Map<string, ResourceField>();
  for (const field of [...own, ...nested]) unique.set(field.path, field);
  return [...unique.values()];
}

export function toJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  return z.toJSONSchema(schema, { io: "input" }) as Record<string, unknown>;
}

export function getTerminalCommandTypes(): EditorCommand["type"][] {
  return Object.keys(COMMAND_REGISTRY) as EditorCommand["type"][];
}

export type { SceneElement, Action, SvgKeyframe, SvgNode, SvgTrack, Asset, MusicPolicy };
