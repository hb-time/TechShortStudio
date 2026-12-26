import type { Action, SceneElement, VideoSpec } from "../schema";
import type { Diagnostic } from "../schema/diagnostics";
import type { SceneSpec } from "../schema/scene";
import { aspectClass, captionRect, contentScale, coverSafeRect, isRectInside, rectsIntersect, safeAreaRect } from "../theme/layout";
import { getTheme } from "../theme/themes";
import { cameraZoom, viewportForTarget } from "./camera";
import { beatFrames } from "./beats";
import { compileFocus } from "./focus";
import { estimateTextHeight, estimateTextWidth } from "./textMetrics";
import { parseTemplateProps, validateTemplateScene } from "./templateRules";
import { validateSvgElement } from "./validateSvg";
import { parsePathData } from "../svg/path";
import type { FrameRange } from "./timeline";
import { effectiveRange, rangesOverlap } from "./timeline";

export interface SceneRangeResult {
  ranges: FrameRange[];
  totalFrames: number;
  diagnostics: Diagnostic[];
}

/**
 * Scene ranges are sequential except where `transitionIn.durationFrames`
 * explicitly declares an overlap with the previous scene.
 */
export function computeSceneRanges(scenes: SceneSpec[]): SceneRangeResult {
  const diagnostics: Diagnostic[] = [];
  const ranges: FrameRange[] = [];
  let end = 0;

  scenes.forEach((scene, index) => {
    const overlap = index === 0 ? 0 : scene.transitionIn.durationFrames;
    if (index === 0 && (scene.transitionIn.type !== "cut" || overlap !== 0)) {
      diagnostics.push({
        severity: "error",
        code: "FIRST_TRANSITION",
        message: "第一个场景不能有转场（没有上一个场景）",
        sceneId: scene.id,
        path: `scenes[0].transitionIn`,
      });
    }
    if (index > 0) {
      const previous = scenes[index - 1] as SceneSpec;
      if (overlap > 0) {
        if (scene.transitionIn.type === "cut") {
          diagnostics.push({
            severity: "error",
            code: "CUT_WITH_DURATION",
            message: "cut 转场的 durationFrames 必须为 0",
            sceneId: scene.id,
          });
        }
        if (overlap >= previous.durationFrames) {
          diagnostics.push({
            severity: "error",
            code: "TRANSITION_TOO_LONG",
            message: `转场重叠 ${overlap} 帧必须小于上一场景时长 ${previous.durationFrames} 帧`,
            sceneId: scene.id,
          });
        }
        if (overlap >= scene.durationFrames) {
          diagnostics.push({
            severity: "error",
            code: "TRANSITION_TOO_LONG",
            message: `转场重叠 ${overlap} 帧必须小于本场景时长 ${scene.durationFrames} 帧`,
            sceneId: scene.id,
          });
        }
        if (overlap > 30) {
          diagnostics.push({
            severity: "warning",
            code: "LONG_TRANSITION",
            message: `转场重叠 ${overlap} 帧较长，检查是否影响叙事节奏`,
            sceneId: scene.id,
          });
        }
      }
    }
    const start = index === 0 ? 0 : end - overlap;
    const range = { start, end: start + scene.durationFrames };
    ranges.push(range);
    end = range.end;
  });

  if (end <= 0) {
    diagnostics.push({
      severity: "error",
      code: "EMPTY_TIMELINE",
      message: "编译后的时间轴没有任何帧",
    });
  }
  return { ranges, totalFrames: end, diagnostics };
}

const TARGET_TYPE: Partial<Record<Action["kind"], SceneElement["type"][]>> = {
  flow: ["flow"],
  highlight: ["code"],
  output: ["code"],
  variable: ["code"],
  type: ["ui"],
  click: ["ui"],
  scroll: ["ui"],
  chart: ["chart"],
};

const OVERLAP_CHECKED_KINDS = new Set<Action["kind"]>([
  "move",
  "flow",
  "highlight",
  "output",
  "type",
  "click",
  "scroll",
  "chart",
  "camera",
]);

const TEXT_BEARING_TYPES = new Set<SceneElement["type"]>([
  "text",
  "code",
  "chart",
  "ui",
  "compare",
  "node",
  "annotation",
]);

function textBearingElement(element: SceneElement): boolean {
  return TEXT_BEARING_TYPES.has(element.type);
}

function isSafeLocalPath(path: string): boolean {  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(path)) return false;
  if (path.startsWith("/") || path.startsWith("\\")) return false;
  if (/^[a-zA-Z]:/.test(path)) return false;
  if (path.includes("..")) return false;
  if (path.includes("\\")) return false;
  return true;
}

export function validateSpec(
  spec: VideoSpec,
  ranges: FrameRange[],
  totalFrames: number,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const push = (diagnostic: Diagnostic) => diagnostics.push(diagnostic);
  const error = (
    code: string,
    message: string,
    extra: Partial<Diagnostic> = {},
  ) => push({ severity: "error", code, message, ...extra });
  const warn = (
    code: string,
    message: string,
    extra: Partial<Diagnostic> = {},
  ) => push({ severity: "warning", code, message, ...extra });

  const { width, height, fps } = spec.output;
  const theme = getTheme(spec.themeId);
  const scale = contentScale(width, height);
  const safe = safeAreaRect(theme, width, height);
  const caption = captionRect(theme, width, height);
  // Only portrait (sides) and landscape (top/bottom) get the cover-safe rule;
  // a square clip cannot survive a 20:9 cover crop with any margin.
  const coverSafe =
    aspectClass(width, height) === "square"
      ? null
      : coverSafeRect(theme, width, height);
  const durationMs = (totalFrames / fps) * 1000;

  if (width % 2 !== 0 || height % 2 !== 0) {
    error("ODD_DIMENSIONS", `H.264 yuv420p 需要偶数宽高，当前 ${width}x${height}`);
  }

  const durationSec = totalFrames / fps;
  if (Math.abs(durationSec - spec.targetDurationSec) > 1) {
    warn(
      "TARGET_DURATION",
      `目标时长 ${spec.targetDurationSec}s 与实际编译时长 ${durationSec.toFixed(2)}s 相差超过 1s`,
    );
  }

  const beats = beatFrames(totalFrames, {
    bpm: spec.bpm,
    beatOffsetSec: spec.beatOffsetSec,
    fps,
  });
  if (beats.length < 2) {
    warn("TOO_SHORT_FOR_BEATS", "视频短于两拍，节拍相关动画没有足够空间");
  }

  // ---------- unique ids ----------
  function checkUnique(items: { id: string }[], label: string, path: string) {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      if (seen.has(item.id)) {
        error("DUPLICATE_ID", `${label} id 重复: ${item.id}`, { path: `${path}[${index}].id` });
      } else {
        seen.add(item.id);
      }
    });
  }
  checkUnique(spec.sources, "source", "sources");
  checkUnique(spec.assets, "asset", "assets");
  checkUnique(spec.narration, "narration", "narration");
  checkUnique(spec.scenes, "scene", "scenes");

  const sourceIds = new Set(spec.sources.map((s) => s.id));
  const assetById = new Map(spec.assets.map((a) => [a.id, a]));
  const narrationById = new Map(spec.narration.map((n) => [n.id, n]));
  const usedSourceIds = new Set<string>();
  const usedAssetIds = new Set<string>();
  const narrationUsage = new Map<string, string[]>();
  const globalActionIds = new Set<string>();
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
  const captionActions: { id: string; frame: number; durationFrames: number; text: string }[] = [];
  const sceneKinds = new Set<string>();

  // ---------- per scene ----------
  spec.scenes.forEach((scene, sceneIndex) => {
    const range = ranges[sceneIndex] as FrameRange;
    sceneKinds.add(scene.kind);
    const elementsById = new Map<string, SceneElement>();

    scene.elements.forEach((element, elementIndex) => {
      if (elementsById.has(element.id)) {
        error("DUPLICATE_ID", `场景内元素 id 重复: ${element.id}`, {
          sceneId: scene.id,
          elementId: element.id,
          path: `scenes[${sceneIndex}].elements[${elementIndex}].id`,
        });
        return;
      }
      elementsById.set(element.id, element);

      const rect = element.rect;
      if (
        rect.x < 0 ||
        rect.y < 0 ||
        rect.x + rect.w > width + 0.5 ||
        rect.y + rect.h > height + 0.5
      ) {
        error(
          "ELEMENT_OUT_OF_CANVAS",
          `元素 ${element.id} 的矩形超出画布 ${width}x${height}`,
          { sceneId: scene.id, elementId: element.id },
        );
      }
      if (!element.bleed && !isRectInside(rect, safe)) {
        error(
          "ELEMENT_OUT_OF_SAFE_AREA",
          `元素 ${element.id} 越过安全区（left ${safe.x}, top ${safe.y}, right ${safe.x + safe.w}, bottom ${safe.y + safe.h}）`,
          { sceneId: scene.id, elementId: element.id },
        );
      }
      // Text-bearing content must also survive cover-mode playback (side crop).
      if (coverSafe && textBearingElement(element) && !element.bleed && !isRectInside(rect, coverSafe)) {
        error(
          "ELEMENT_OUT_OF_COVER_SAFE",
          `元素 ${element.id} 在 cover（铺满屏幕）播放时会被裁切：允许 x=${coverSafe.x}–${coverSafe.x + coverSafe.w}、y=${coverSafe.y}–${coverSafe.y + coverSafe.h}，元素 x=${Math.round(rect.x)}–${Math.round(rect.x + rect.w)}、y=${Math.round(rect.y)}–${Math.round(rect.y + rect.h)}`,
          { sceneId: scene.id, elementId: element.id },
        );
      }
      const textBearing = ["text", "code", "chart", "ui", "compare", "node"].includes(
        element.type,
      );
      if (
        spec.captions.enabled &&
        textBearing &&
        !element.bleed &&
        rectsIntersect(rect, caption)
      ) {
        warn(
          "CAPTION_ZONE",
          `元素 ${element.id} 与字幕区域重叠，可能被字幕遮挡`,
          { sceneId: scene.id, elementId: element.id },
        );
      }

      // Text overflow heuristics (real collision checks still need keyframes).
      if (element.type === "text") {
        const token = theme.typography.roles[element.role];
        const fontSize = token.size * scale;
        const measured = estimateTextHeight(
          element.content,
          fontSize,
          token.lineHeight,
          rect.w,
        );
        const capacity =
          element.maxLines ?? Math.max(1, Math.floor(rect.h / (fontSize * token.lineHeight)));
        if (measured.lines.length > capacity) {
          warn(
            "TEXT_OVERFLOW",
            `文本 ${element.id} 预计 ${measured.lines.length} 行，超过可显示 ${capacity} 行`,
            { sceneId: scene.id, elementId: element.id },
          );
        }
      }
      if (element.type === "code") {
        const fontSize = theme.typography.roles.code.size * scale;
        element.lines.forEach((line, lineIndex) => {
          if (estimateTextWidth(line.text, fontSize, true) > rect.w - 56 * scale) {
            warn(
              "CODE_OVERFLOW",
              `代码 ${element.id} 第 ${lineIndex + 1} 行预计超出代码面板宽度`,
              { sceneId: scene.id, elementId: element.id },
            );
          }
        });
      }
      if (element.type === "node") {
        const titleSize = theme.typography.roles.nodeTitle.size * scale;
        if (estimateTextWidth(element.title, titleSize) > rect.w - 40 * scale) {
          warn("NODE_TITLE_OVERFLOW", `节点 ${element.id} 标题可能溢出`, {
            sceneId: scene.id,
            elementId: element.id,
          });
        }
      }

      // Element specific consistency.
      if (element.type === "ui") {
        const states = new Set(element.states);
        if (!states.has(element.initialState)) {
          error("UI_STATE", `ui ${element.id} 的 initialState ${element.initialState} 不在 states 中`, {
            sceneId: scene.id,
            elementId: element.id,
          });
        }
        element.rows.forEach((row, rowIndex) => {
          for (const stateName of [row.appearAtState, row.disappearAtState]) {
            if (stateName && !states.has(stateName)) {
              error(
                "UI_STATE",
                `ui ${element.id} 第 ${rowIndex} 行引用了未声明状态 ${stateName}`,
                { sceneId: scene.id, elementId: element.id },
              );
            }
          }
        });
      }
      if (element.type === "chart") {
        const maxValue = Math.max(...element.categories.map((c) => c.value), 0);
        if (element.chartType === "bar" && element.categories.some((c) => c.value < 0)) {
          error("CHART_NEGATIVE", `柱状图 ${element.id} 不支持负值（v0.1）`, {
            sceneId: scene.id,
            elementId: element.id,
          });
        }
        if (element.axisMax !== undefined && element.axisMax < maxValue) {
          error(
            "CHART_AXIS",
            `chart ${element.id} 的 axisMax ${element.axisMax} 小于最大值 ${maxValue}`,
            { sceneId: scene.id, elementId: element.id },
          );
        }
        if (!element.sourceNote.trim()) {
          error("CHART_SOURCE", `chart ${element.id} 必须有来源/演示说明`, {
            sceneId: scene.id,
            elementId: element.id,
          });
        }
      }
      if (element.type === "compare") {
        const maxValue = Math.max(element.optionA.value, element.optionB.value, 0);
        if (element.optionA.value < 0 || element.optionB.value < 0) {
          error("COMPARE_NEGATIVE", `compare ${element.id} 不支持负值（v0.1）`, {
            sceneId: scene.id,
            elementId: element.id,
          });
        }
        if (element.scaleMax !== undefined && element.scaleMax < maxValue) {
          error(
            "COMPARE_SCALE",
            `compare ${element.id} 的 scaleMax ${element.scaleMax} 小于最大值 ${maxValue}`,
            { sceneId: scene.id, elementId: element.id },
          );
        }
      }
      if (element.type === "code") {
        if (element.output.length > 0 && element.executionMode === "none") {
          warn(
            "CODE_EXECUTION_MODE",
            `code ${element.id} 有输出但未标注执行方式（simulated/verified）`,
            { sceneId: scene.id, elementId: element.id },
          );
        }
        if (element.executionMode === "verified" && element.output.length === 0) {
          warn("CODE_EXECUTION_MODE", `code ${element.id} 声称 verified 但没有输出行`, {
            sceneId: scene.id,
            elementId: element.id,
          });
        }
      }
      if (element.type === "image") {
        usedAssetIds.add(element.assetId);
        const asset = assetById.get(element.assetId);
        if (!asset) {
          error("ASSET_REF", `image ${element.id} 引用了不存在的 asset ${element.assetId}`, {
            sceneId: scene.id,
            elementId: element.id,
          });
        } else if (asset.type !== "image") {
          error("ASSET_TYPE", `image ${element.id} 引用的 asset 不是图片素材`, {
            sceneId: scene.id,
            elementId: element.id,
          });
        }
      }
      if (element.type === "svg") {
        if (element.assetId) {
          usedAssetIds.add(element.assetId);
          const asset = assetById.get(element.assetId);
          if (!asset) {
            error("ASSET_REF", `svg ${element.id} 引用了不存在的 asset ${element.assetId}`, { sceneId: scene.id, elementId: element.id });
          } else if (asset.type !== "image") {
            error("ASSET_TYPE", `svg ${element.id} 引用的 asset 不是图片素材`, { sceneId: scene.id, elementId: element.id });
          }
        }
        validateSvgElement(element, scene.durationFrames, {
          error: (code, message) => error(code, message, { sceneId: scene.id, elementId: element.id }),
          warn: (code, message) => warn(code, message, { sceneId: scene.id, elementId: element.id }),
        });
      }
    });

    // Annotation targets can only be checked once every element is known.
    for (const element of scene.elements) {
      if (element.type !== "annotation") continue;
      const target = elementsById.get(element.targetId);
      if (!target) {
        error(
          "ANNOTATION_TARGET",
          `annotation ${element.id} 指向不存在的元素 ${element.targetId}`,
          { sceneId: scene.id, elementId: element.id },
        );
      } else if (target.type === "annotation") {
        error(
          "ANNOTATION_TARGET",
          `annotation ${element.id} 不能指向另一个 annotation`,
          { sceneId: scene.id, elementId: element.id },
        );
      } else if (target.bleed) {
        error(
          "ANNOTATION_TARGET",
          `annotation ${element.id} 不能指向 bleed 元素 ${target.id}`,
          { sceneId: scene.id, elementId: element.id },
        );
      }
    }

    // Flow endpoints can only be checked once every element of the scene is known.
    for (const element of scene.elements) {
      if (element.type !== "flow") continue;
      for (const edge of element.edges) {
        if (edge.d) {
          try {
            parsePathData(edge.d);
          } catch (pathError) {
            error("FLOW_PATH_DATA", `flow ${element.id} 的边 ${edge.fromId}→${edge.toId} 路径无效: ${pathError instanceof Error ? pathError.message : String(pathError)}`, { sceneId: scene.id, elementId: element.id });
          }
        }
        for (const endpoint of [edge.fromId, edge.toId]) {
          const target = elementsById.get(endpoint);
          if (!target) {
            error(
              "FLOW_ENDPOINT",
              `flow ${element.id} 的边引用了不存在的元素 ${endpoint}`,
              { sceneId: scene.id, elementId: element.id },
            );
          } else if (target.type !== "node") {
            error(
              "FLOW_ENDPOINT",
              `flow ${element.id} 的边端点 ${endpoint} 必须是 node 元素`,
              { sceneId: scene.id, elementId: element.id },
            );
          }
        }
      }
    }

    // Focus references.
    const allIds = new Set(elementsById.keys());
    for (const id of scene.focusIds) {
      if (!allIds.has(id)) {
        error("FOCUS_TARGET", `focusIds 引用了不存在的元素 ${id}`, {
          sceneId: scene.id,
          elementId: id,
        });
      }
    }
    for (const id of scene.contextIds) {
      if (!allIds.has(id)) {
        error("FOCUS_TARGET", `contextIds 引用了不存在的元素 ${id}`, {
          sceneId: scene.id,
          elementId: id,
        });
      }
      if (scene.focusIds.includes(id)) {
        error("FOCUS_TARGET", `元素 ${id} 同时出现在 focusIds 和 contextIds`, {
          sceneId: scene.id,
          elementId: id,
        });
      }
    }
    if (new Set(scene.focusIds).size !== scene.focusIds.length) {
      error("FOCUS_TARGET", "focusIds 含重复元素", { sceneId: scene.id });
    }
    if (scene.visibleLayers) {
      const layers = new Set(scene.elements.map((e) => e.layer));
      scene.visibleLayers.forEach((layer) => {
        if (!layers.has(layer)) {
          warn("VISIBLE_LAYERS", `visibleLayers 中的 ${layer} 在场景元素中不存在`, {
            sceneId: scene.id,
          });
        }
      });
      for (const id of scene.focusIds) {
        const element = elementsById.get(id);
        if (element && !scene.visibleLayers.includes(element.layer)) {
          error(
            "VISIBLE_LAYERS",
            `焦点元素 ${id} 位于不可见图层 ${element.layer}`,
            { sceneId: scene.id, elementId: id },
          );
        }
      }
    }

    // Template props and structural rules.
    const templateProps = parseTemplateProps(scene, `scenes[${sceneIndex}]`);
    diagnostics.push(...templateProps.diagnostics);
    validateTemplateScene({ scene, elementsById, push });

    // Source references.
    scene.sourceIds.forEach((id) => {
      if (!sourceIds.has(id)) {
        error("SOURCE_REF", `场景 ${scene.id} 引用了不存在的 source ${id}`, {
          sceneId: scene.id,
        });
      } else {
        usedSourceIds.add(id);
      }
    });

    // Narration references.
    const seenNarration = new Set<string>();
    scene.narrationIds.forEach((id) => {
      const narration = narrationById.get(id);
      if (!narration) {
        error("NARRATION_REF", `场景 ${scene.id} 引用了不存在的 narration ${id}`, {
          sceneId: scene.id,
        });
        return;
      }
      if (seenNarration.has(id)) {
        warn("NARRATION_REF", `场景 ${scene.id} 重复引用 narration ${id}`, {
          sceneId: scene.id,
        });
      }
      seenNarration.add(id);
      const list = narrationUsage.get(id) ?? [];
      list.push(scene.id);
      narrationUsage.set(id, list);
      const narrationRange = {
        start: Math.round((narration.startMs / 1000) * fps),
        end: Math.round((narration.endMs / 1000) * fps),
      };
      if (narrationRange.end <= range.start || narrationRange.start >= range.end) {
        warn(
          "NARRATION_OUTSIDE_SCENE",
          `narration ${id} 的时间范围与场景 ${scene.id} 不重叠`,
          { sceneId: scene.id },
        );
      }
    });

    // ---------- actions ----------
    const stateByTarget = new Map<string, string>();
    const initialStates = new Map<string, string>();
    const overlapByKey = new Map<string, { range: FrameRange; actionId: string; kind: Action["kind"]; atFrame: number }[]>();
    const actionIdsInScene = new Set<string>();

    for (const element of scene.elements) {
      if (element.type === "ui") initialStates.set(element.id, element.initialState);
      else if (element.type === "node") initialStates.set(element.id, element.badge ?? "idle");
      else initialStates.set(element.id, "idle");
    }

    scene.actions.forEach((action, actionIndex) => {
      const actionPath = `scenes[${sceneIndex}].actions[${actionIndex}]`;
      if (globalActionIds.has(action.id) || actionIdsInScene.has(action.id)) {
        error("DUPLICATE_ID", `action id 重复: ${action.id}`, {
          sceneId: scene.id,
          actionId: action.id,
          path: `${actionPath}.id`,
        });
      }
      globalActionIds.add(action.id);
      actionIdsInScene.add(action.id);

      if (action.atFrame >= scene.durationFrames) {
        error(
          "ACTION_FRAME",
          `action ${action.id} 的 atFrame ${action.atFrame} 超出场景时长 ${scene.durationFrames}（区间为 [0, duration)）`,
          { sceneId: scene.id, actionId: action.id },
        );
      }
      if (action.atFrame + action.durationFrames > scene.durationFrames) {
        error(
          "ACTION_FRAME",
          `action ${action.id} 结束帧 ${action.atFrame + action.durationFrames} 超出场景时长 ${scene.durationFrames}`,
          { sceneId: scene.id, actionId: action.id },
        );
      }

      const target = "targetId" in action ? elementsById.get(action.targetId) : undefined;
      if ("targetId" in action && !target) {
        error(
          "ACTION_TARGET",
          `action ${action.id} 的目标元素 ${action.targetId} 不存在`,
          { sceneId: scene.id, actionId: action.id },
        );
      }
      if (target) {
        const allowed = TARGET_TYPE[action.kind];
        if (allowed && !allowed.includes(target.type)) {
          error(
            "ACTION_TARGET_TYPE",
            `action ${action.id}（${action.kind}）不能作用于 ${target.type} 元素 ${target.id}`,
            { sceneId: scene.id, actionId: action.id },
          );
        }
        if (scene.visibleLayers && !scene.visibleLayers.includes(target.layer)) {
          warn(
            "ACTION_TARGET_HIDDEN",
            `action ${action.id} 的目标 ${target.id} 位于不可见图层`,
            { sceneId: scene.id, actionId: action.id },
          );
        }
      }

      switch (action.kind) {
        case "state": {
          const current = stateByTarget.get(action.targetId) ?? initialStates.get(action.targetId) ?? "idle";
          if (action.payload.from !== current) {
            error(
              "STATE_CHAIN",
              `action ${action.id} 期望从状态 "${action.payload.from}" 开始，但当前状态是 "${current}"`,
              { sceneId: scene.id, actionId: action.id },
            );
          }
          if (target?.type === "ui" && !target.states.includes(action.payload.to)) {
            error(
              "UI_STATE",
              `action ${action.id} 切换到未声明的 ui 状态 ${action.payload.to}`,
              { sceneId: scene.id, actionId: action.id },
            );
          }
          stateByTarget.set(action.targetId, action.payload.to);
          break;
        }
        case "focus": {
          for (const id of action.payload.ids) {
            if (!allIds.has(id)) {
              error("FOCUS_TARGET", `focus action ${action.id} 引用了不存在的元素 ${id}`, {
                sceneId: scene.id,
                actionId: action.id,
              });
            }
          }
          break;
        }
        case "flow": {
          if (target?.type === "flow") {
            const from = elementsById.get(action.payload.fromNodeId);
            const to = elementsById.get(action.payload.toNodeId);
            if (!from || from.type !== "node") {
              error("FLOW_NODE", `flow action ${action.id} 的起点 ${action.payload.fromNodeId} 不是节点`, {
                sceneId: scene.id,
                actionId: action.id,
              });
            }
            if (!to || to.type !== "node") {
              error("FLOW_NODE", `flow action ${action.id} 的终点 ${action.payload.toNodeId} 不是节点`, {
                sceneId: scene.id,
                actionId: action.id,
              });
            }
            if (from && to && !hasPath(target.edges, action.payload.fromNodeId, action.payload.toNodeId)) {
              error(
                "FLOW_PATH",
                `flow action ${action.id}：${action.payload.fromNodeId} 到 ${action.payload.toNodeId} 之间没有连通路径`,
                { sceneId: scene.id, actionId: action.id },
              );
            }
            const arrival = action.atFrame + action.durationFrames;
            for (const other of scene.actions) {
              if (
                other.kind === "state" &&
                other.targetId === action.payload.toNodeId &&
                other.atFrame < arrival
              ) {
                error(
                  "FLOW_ORDER",
                  `action ${other.id} 在 flow ${action.id} 到达前（${other.atFrame} < ${arrival}）改变了目标节点状态`,
                  { sceneId: scene.id, actionId: other.id },
                );
              }
            }
          }
          break;
        }
        case "highlight": {
          if (target?.type === "code" && action.payload.line >= target.lines.length) {
            error(
              "HIGHLIGHT_LINE",
              `highlight ${action.id} 的行号 ${action.payload.line} 超出代码行数 ${target.lines.length}`,
              { sceneId: scene.id, actionId: action.id },
            );
          }
          break;
        }
        case "output": {
          if (target?.type === "code" && action.payload.count > target.output.length) {
            error(
              "OUTPUT_COUNT",
              `output ${action.id} 显示 ${action.payload.count} 行，但只有 ${target.output.length} 行输出`,
              { sceneId: scene.id, actionId: action.id },
            );
          }
          break;
        }
        case "variable": {
          if (
            target?.type === "code" &&
            !target.variables.some((v) => v.name === action.payload.name)
          ) {
            error(
              "VARIABLE_NAME",
              `variable ${action.id} 引用了未声明的变量 ${action.payload.name}`,
              { sceneId: scene.id, actionId: action.id },
            );
          }
          break;
        }
        case "type": {
          if (target?.type === "ui") {
            const row = target.rows[action.payload.rowIndex];
            if (!row) {
              error("UI_ROW", `type ${action.id} 的行号 ${action.payload.rowIndex} 不存在`, {
                sceneId: scene.id,
                actionId: action.id,
              });
            } else if (row.kind !== "input") {
              error("UI_ROW", `type ${action.id} 必须作用于 input 行，当前是 ${row.kind}`, {
                sceneId: scene.id,
                actionId: action.id,
              });
            }
          }
          break;
        }
        case "click": {
          if (target?.type === "ui") {
            const row = target.rows[action.payload.rowIndex];
            if (!row) {
              error("UI_ROW", `click ${action.id} 的行号 ${action.payload.rowIndex} 不存在`, {
                sceneId: scene.id,
                actionId: action.id,
              });
            } else if (row.kind !== "button" && row.kind !== "item") {
              warn("UI_ROW", `click ${action.id} 作用在 ${row.kind} 行，确认这是可点击元素`, {
                sceneId: scene.id,
                actionId: action.id,
              });
            }
          }
          break;
        }
        case "chart": {
          if (target?.type === "chart") {
            if (
              action.payload.highlightIndex !== undefined &&
              action.payload.highlightIndex >= target.categories.length
            ) {
              error(
                "CHART_INDEX",
                `chart action ${action.id} 的 highlightIndex 越界`,
                { sceneId: scene.id, actionId: action.id },
              );
            }
            if (
              action.payload.reveal !== undefined &&
              action.payload.reveal > target.categories.length
            ) {
              error("CHART_INDEX", `chart action ${action.id} 的 reveal 越界`, {
                sceneId: scene.id,
                actionId: action.id,
              });
            }
          }
          break;
        }
        case "camera": {
          const checkShot = (targetId: string | undefined, zoom: number, nodeId?: string) => {
            if (!targetId) {
              if (nodeId) {
                error("CAMERA_NODE", `camera ${action.id} 指定了 nodeId 但没有 targetId`, { sceneId: scene.id, actionId: action.id });
              }
              return;
            }
            const cameraTarget = elementsById.get(targetId);
            if (!cameraTarget) {
              error(
                "CAMERA_TARGET",
                `camera ${action.id} 的目标元素 ${targetId} 不存在`,
                { sceneId: scene.id, actionId: action.id },
              );
              return;
            }
            if (nodeId) {
              if (cameraTarget.type !== "svg") {
                error("CAMERA_NODE", `camera ${action.id} 的 nodeId 只能用于 svg 元素 ${targetId}`, { sceneId: scene.id, actionId: action.id });
              } else {
                const collect = (nodes: typeof cameraTarget.nodes): boolean => {
                  for (const node of nodes) {
                    if (node.id === nodeId) return true;
                    if (collect(node.children)) return true;
                  }
                  return false;
                };
                if (!collect(cameraTarget.nodes)) {
                  error("CAMERA_NODE", `camera ${action.id} 的 SVG 节点 ${nodeId} 不存在`, { sceneId: scene.id, actionId: action.id });
                }
              }
            }
            const result = viewportForTarget(width, height, cameraTarget.rect, zoom);
            if (result.clamped) {
              warn(
                "CAMERA_CLAMPED",
                `camera ${action.id} 的目标靠近画布边缘，视口会被边界钳制`,
                { sceneId: scene.id, actionId: action.id },
              );
            }
          };
          if (action.payload.follow) {
            const follow = action.payload.follow;
            const targetId = follow.targetId ?? action.payload.targetId;
            checkShot(targetId, follow.zoom, follow.nodeId);
            if (action.payload.path) {
              error("CAMERA_FOLLOW_PATH", `camera ${action.id} 的 follow 与 path 互斥`, { sceneId: scene.id, actionId: action.id });
            }
            for (const stage of follow.zoomStages) {
              if (stage.atFrame > action.durationFrames) {
                error(
                  "CAMERA_FOLLOW_ZOOM",
                  `camera ${action.id} 的 follow zoom stage ${stage.atFrame} 超出 durationFrames ${action.durationFrames}`,
                  { sceneId: scene.id, actionId: action.id },
                );
              }
            }
            const sorted = [...follow.zoomStages].sort((a, b) => a.atFrame - b.atFrame);
            if (sorted.some((stage, index) => index > 0 && stage.atFrame === sorted[index - 1]!.atFrame)) {
              error("CAMERA_FOLLOW_ZOOM", `camera ${action.id} 的 follow zoom stages 不能有重复帧`, { sceneId: scene.id, actionId: action.id });
            }
          } else if (action.payload.path) {
            if (action.payload.pathStepFrames) {
              if (action.payload.pathStepFrames.length !== action.payload.path.length) {
                error("CAMERA_STEPS", `camera ${action.id} 的 pathStepFrames 长度必须等于路径步数`, { sceneId: scene.id, actionId: action.id });
              } else {
                const stepTotal = action.payload.pathStepFrames.reduce((sum, value) => sum + value, 0);
                if (stepTotal !== action.durationFrames) {
                  error(
                    "CAMERA_STEPS",
                    `camera ${action.id} 的 pathStepFrames 合计 ${stepTotal} 必须等于 durationFrames ${action.durationFrames}`,
                    { sceneId: scene.id, actionId: action.id },
                  );
                }
              }
            }
            if (action.payload.pathEasing && action.payload.pathEasing.length > action.payload.path.length) {
              error("CAMERA_STEPS", `camera ${action.id} 的 pathEasing 长度不能超过路径步数`, { sceneId: scene.id, actionId: action.id });
            }
            if (action.payload.targetId) {
              error(
                "CAMERA_PAYLOAD",
                `camera ${action.id} 不能同时指定 targetId 与 path`,
                { sceneId: scene.id, actionId: action.id },
              );
            }
            if (action.durationFrames < action.payload.path.length) {
              error(
                "CAMERA_DURATION",
                `camera ${action.id} 的 durationFrames ${action.durationFrames} 小于路径步数 ${action.payload.path.length}`,
                { sceneId: scene.id, actionId: action.id },
              );
            }
            for (const step of action.payload.path) {
              checkShot(
                step.targetId,
                cameraZoom({
                  zoom: step.zoom ?? action.payload.zoom,
                  preset: step.preset ?? action.payload.preset,
                }),
                step.nodeId ?? action.payload.nodeId,
              );
            }
          } else {
            checkShot(action.payload.targetId, cameraZoom(action.payload), action.payload.nodeId);
          }
          break;
        }
        case "audio": {
          const sourceIn = action.payload.sourceInFrame ?? 0;
          const sourceOut = action.payload.sourceOutFrame;
          if (sourceOut !== undefined && sourceOut <= sourceIn) {
            error("AUDIO_TRIM", `audio action ${action.id} 的 sourceOutFrame ${sourceOut} 必须大于 sourceInFrame ${sourceIn}`, {
              sceneId: scene.id,
              actionId: action.id,
            });
          }
          if (sourceOut !== undefined && sourceOut - sourceIn !== action.durationFrames) {
            error("AUDIO_TRIM", `audio action ${action.id} 的 source 窗口 ${sourceOut - sourceIn} 帧与 timeline durationFrames ${action.durationFrames} 不一致`, {
              sceneId: scene.id,
              actionId: action.id,
            });
          }
          audioActions.push({
            id: action.id,
            frame: range.start + action.atFrame,
            durationFrames: action.durationFrames,
            assetId: action.payload.assetId,
            volume: action.payload.volume,
            sourceInFrame: sourceIn,
            sourceOutFrame: sourceOut,
            fadeInFrames: action.payload.fadeInFrames,
            fadeOutFrames: action.payload.fadeOutFrames,
          });
          usedAssetIds.add(action.payload.assetId);
          if (action.durationFrames <= 0) {
            error("AUDIO_DURATION", `audio action ${action.id} 必须有大于 0 的 durationFrames`, {
              sceneId: scene.id,
              actionId: action.id,
            });
          }
          const asset = assetById.get(action.payload.assetId);
          if (!asset) {
            error("ASSET_REF", `audio action ${action.id} 引用了不存在的 asset ${action.payload.assetId}`, {
              sceneId: scene.id,
              actionId: action.id,
            });
          } else if (asset.type !== "audio") {
            error("ASSET_TYPE", `audio action ${action.id} 引用的 asset 不是音频`, {
              sceneId: scene.id,
              actionId: action.id,
            });
          }
          break;
        }
        case "caption": {
          captionActions.push({
            id: action.id,
            frame: range.start + action.atFrame,
            durationFrames: action.durationFrames,
            text: action.payload.text,
          });
          if (action.durationFrames <= 0) {
            error("CAPTION_DURATION", `caption action ${action.id} 必须有大于 0 的 durationFrames`, {
              sceneId: scene.id,
              actionId: action.id,
            });
          }
          break;
        }
        case "move": {
          if (target) {
            const moved = { ...target.rect, x: action.payload.to.x, y: action.payload.to.y };
            if (
              moved.x < 0 ||
              moved.y < 0 ||
              moved.x + moved.w > width ||
              moved.y + moved.h > height
            ) {
              error("MOVE_OUT_OF_CANVAS", `move ${action.id} 的目标位置超出画布`, {
                sceneId: scene.id,
                actionId: action.id,
              });
            } else if (!target.bleed && !isRectInside(moved, safe)) {
              warn("MOVE_OUT_OF_SAFE_AREA", `move ${action.id} 的目标位置越过安全区`, {
                sceneId: scene.id,
                actionId: action.id,
              });
            }
          }
          break;
        }
        default:
          break;
      }

      if (OVERLAP_CHECKED_KINDS.has(action.kind)) {
        const key =
          action.kind === "camera"
            ? "camera"
            : `${"targetId" in action ? action.targetId : "global"}:${action.kind}`;
        const list = overlapByKey.get(key) ?? [];
        const current = effectiveRange({
          start: range.start + action.atFrame,
          end: range.start + action.atFrame + action.durationFrames,
        });
        for (const other of list) {
          if (action.kind === "flow" && other.kind === "flow" && action.atFrame === other.atFrame) continue;
          if (rangesOverlap(other.range, current)) {
            error(
              "ACTION_OVERLAP",
              `action ${action.id} 与 ${other.actionId} 在同一目标的 ${action.kind} 时间上重叠（未声明）`,
              { sceneId: scene.id, actionId: action.id },
            );
          }
        }
        list.push({ range: current, actionId: action.id, kind: action.kind, atFrame: action.atFrame });
        overlapByKey.set(key, list);
      }
    });

    // Focus simulation: at most two active elements at any moment.
    const focusSimulation = compileFocus({
      start: range.start,
      end: range.end,
      focusIds: scene.focusIds,
      contextIds: scene.contextIds,
      elementIds: scene.elements.map((element) => element.id),
      events: scene.actions
        .filter((action) => action.kind === "focus")
        .map((action) => {
          if (action.kind !== "focus") throw new Error("unreachable");
          return {
            frame: range.start + action.atFrame,
            ids: action.payload.ids,
            mode: action.payload.mode,
            actionId: action.id,
          };
        }),
    });
    for (const violation of focusSimulation.violations) {
      error(
        "FOCUS_COUNT",
        `第 ${violation.frame} 帧同时有 ${violation.ids.length} 个焦点元素（最多 2 个）: ${violation.ids.join(", ")}`,
        { sceneId: scene.id },
      );
    }
  });

  if (!sceneKinds.has(spec.template)) {
    warn(
      "MAIN_TEMPLATE_UNUSED",
      `spec.template = ${spec.template}，但没有任何场景使用该模板`,
    );
  }

  // ---------- narration ----------
  const sortedNarration = [...spec.narration].sort((a, b) => a.startMs - b.startMs);
  sortedNarration.forEach((item, index) => {
    if (item.endMs <= item.startMs) {
      error("NARRATION_RANGE", `narration ${item.id} 的 endMs 必须大于 startMs`, {
        path: `narration[${index}]`,
      });
    }
    if (item.endMs > durationMs + 1000 / fps) {
      error(
        "NARRATION_RANGE",
        `narration ${item.id} 结束于 ${item.endMs}ms，超出视频时长 ${durationMs.toFixed(0)}ms`,
        { path: `narration[${index}]` },
      );
    }
    const previous = sortedNarration[index - 1];
    if (previous && item.startMs < previous.endMs) {
      error(
        "NARRATION_OVERLAP",
        `narration ${item.id} 与 ${previous.id} 时间重叠，字幕会互相遮挡`,
        { path: `narration[${index}]` },
      );
    }
    if (item.audioAssetId) {
      usedAssetIds.add(item.audioAssetId);
      const asset = assetById.get(item.audioAssetId);
      if (!asset) {
        error("ASSET_REF", `narration ${item.id} 引用了不存在的 asset ${item.audioAssetId}`);
      } else if (asset.type !== "audio") {
        error("ASSET_TYPE", `narration ${item.id} 的 audioAssetId 不是音频资产`);
      }
    } else if (!spec.captions.enabled) {
      warn(
        "NARRATION_INVISIBLE",
        `narration ${item.id} 没有音频且字幕已关闭，观众看不到也听不到`,
      );
    }
    if (!narrationUsage.has(item.id)) {
      warn("NARRATION_UNUSED", `narration ${item.id} 未被任何场景引用（字幕仍会显示）`);
    }
  });

  if (spec.music) {
    usedAssetIds.add(spec.music.assetId);
    const asset = assetById.get(spec.music.assetId);
    if (!asset) {
      error("ASSET_REF", `music 引用了不存在的 asset ${spec.music.assetId}`);
    } else if (asset.type !== "audio") {
      error("ASSET_TYPE", "music 的 asset 必须是音频");
    }
    if (spec.music.duckTo > spec.music.volume) {
      warn("MUSIC_DUCK", "music.duckTo 高于 music.volume，旁白出现时反而更响");
    }
    const musicStart = spec.music.startFrame ?? 0;
    const musicDuration = spec.music.durationFrames ?? totalFrames - musicStart;
    if (!Number.isInteger(musicStart) || musicStart < 0 || musicStart >= totalFrames) {
      error("MUSIC_FRAME", `music.startFrame ${musicStart} 必须位于 [0, ${totalFrames})`);
    } else if (!Number.isInteger(musicDuration) || musicDuration < 1 || musicStart + musicDuration > totalFrames) {
      error("MUSIC_FRAME", `music 窗口 [${musicStart}, ${musicStart + musicDuration}) 必须位于 [0, ${totalFrames}]`);
    }
  }

  // ---------- sources & assets ----------
  spec.sources.forEach((source) => {
    if (!usedSourceIds.has(source.id)) {
      error("SOURCE_UNUSED", `source ${source.id} 未被任何场景引用`);
    }
  });

  spec.assets.forEach((asset, index) => {
    if (!isSafeLocalPath(asset.localPath)) {
      error(
        "ASSET_PATH",
        `asset ${asset.id} 的 localPath 必须是 public/ 下的相对路径（不允许网络地址、绝对路径或 ..）: ${asset.localPath}`,
        { path: `assets[${index}].localPath` },
      );
    }
    if (!usedAssetIds.has(asset.id)) {
      error("ASSET_UNUSED", `asset ${asset.id} 未被任何 narration/music/audio action 引用`);
    }
  });

  return diagnostics;
}

function hasPath(
  edges: { fromId: string; toId: string }[],
  from: string,
  to: string,
): boolean {
  if (from === to) return true;
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const list = adjacency.get(edge.fromId) ?? [];
    list.push(edge.toId);
    adjacency.set(edge.fromId, list);
  }
  const queue = [from];
  const seen = new Set([from]);
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const next of adjacency.get(current) ?? []) {
      if (next === to) return true;
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}
