import type { SceneElement, VideoSpec } from "../schema";
import type { SceneSpec } from "../schema/scene";
import type { Rect } from "../schema/common";
import { aspectClass, captionRect, contentScale, coverSafeRect } from "../theme/layout";
import { getTheme } from "../theme/themes";
import { estimateTextHeight } from "./textMetrics";

export interface RelayoutOptions {
  width: number;
  height: number;
  /** Distribute leftover vertical space between rows (or to a single row). */
  spread?: boolean;
  /** Override scene.layout.columns for every scene (1..3). */
  columns?: 1 | 2 | 3;
  /** Override scene.layout.density for every scene. */
  density?: "compact" | "normal" | "roomy";
}

const DENSITY_FACTOR: Record<"compact" | "normal" | "roomy", number> = {
  compact: 0.7,
  normal: 1,
  roomy: 1.4,
};

export function densityFactor(density: "compact" | "normal" | "roomy"): number {
  return DENSITY_FACTOR[density];
}

/**
 * Places an annotation label box beside its target on the requested side,
 * clamped inside the safe rect. Returns the rect; the caller may flip sides.
 */
export function placeAnnotationBox(params: {
  target: Rect;
  w: number;
  h: number;
  side: "top" | "right" | "bottom" | "left";
  safe: Rect;
  gap: number;
}): Rect {
  const { target, w, h, side, safe, gap } = params;
  const width = Math.min(w, safe.w);
  const height = Math.min(h, safe.h);
  let x: number;
  let y: number;
  if (side === "right") {
    x = target.x + target.w + gap;
    y = target.y + (target.h - height) / 2;
  } else if (side === "left") {
    x = target.x - width - gap;
    y = target.y + (target.h - height) / 2;
  } else if (side === "top") {
    x = target.x + (target.w - width) / 2;
    y = target.y - height - gap;
  } else {
    x = target.x + (target.w - width) / 2;
    y = target.y + target.h + gap;
  }
  const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), Math.max(min, max));
  return {
    x: clamp(x, safe.x, safe.x + safe.w - width),
    y: clamp(y, safe.y, safe.y + safe.h - height),
    w: width,
    h: height,
  };
}

export function rectOverlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

const OPPOSITE_SIDE = {
  left: "right",
  right: "left",
  top: "bottom",
  bottom: "top",
} as const;

const PERPENDICULAR_SIDES = {
  left: ["top", "bottom"],
  right: ["top", "bottom"],
  top: ["left", "right"],
  bottom: ["left", "right"],
} as const;

const TEXT_ROLES_IN_HEADER = new Set(["title", "headline", "label", "caption"]);

function isHeaderElement(element: SceneElement): boolean {
  return element.type === "text" && TEXT_ROLES_IN_HEADER.has(element.role);
}

function naturalHeight(
  element: SceneElement,
  columnWidth: number,
  scale: number,
  specThemeId: VideoSpec["themeId"],
): number {
  const theme = getTheme(specThemeId);
  if (element.type === "text") {
    const token = theme.typography.roles[element.role];
    const measured = estimateTextHeight(
      element.content,
      token.size * scale,
      token.lineHeight,
      columnWidth,
    );
    return Math.max(measured.height, token.size * scale);
  }
  if (element.type === "shape") {
    return Math.max(24 * scale, columnWidth * (element.rect.h / element.rect.w));
  }
  if (element.type === "node") {
    const ratio = element.rect.h / element.rect.w;
    return Math.min(Math.max(columnWidth * ratio, 110 * scale), 260 * scale);
  }
  if (element.type === "image") {
    const ratio = element.rect.h / element.rect.w;
    return Math.min(Math.max(columnWidth * ratio, 80 * scale), 260 * scale);
  }
  const ratio = element.rect.h / element.rect.w;
  return Math.max(120 * scale, columnWidth * ratio);
}

function layoutScene(
  scene: SceneSpec,
  options: RelayoutOptions,
  spec: VideoSpec,
): SceneSpec {
  const theme = getTheme(spec.themeId);
  const { width, height } = options;
  const scale = contentScale(width, height);
  const safe = coverSafeRect(theme, width, height);
  const caption = captionRect(theme, width, height);
  const density = options.density ?? scene.layout?.density ?? "normal";
  const gap = 20 * scale * densityFactor(density);
  const columns = options.columns ?? scene.layout?.columns ?? (aspectClass(width, height) === "landscape" ? 2 : 1);
  const columnWidth = (safe.w - gap * (columns - 1)) / columns;

  const nextRects = new Map<string, Rect>();
  for (const element of scene.elements) {
    if (element.bleed) nextRects.set(element.id, { x: 0, y: 0, w: width, h: height });
  }

  // Annotations are overlays anchored to their target, not grid items.
  const ordered = scene.elements
    .filter((element) => !element.bleed && element.type !== "annotation")
    .sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);

  const header = ordered.filter((element) => isHeaderElement(element));
  const main = ordered.filter((element) => !isHeaderElement(element));

  // Header: full-width stack of titles and labels. Text keeps its natural
  // height whenever possible; the grid only shrinks the header down to a floor.
  let cursorY = safe.y;
  const headerHeights = header.map((element) =>
    naturalHeight(element, safe.w, scale, spec.themeId),
  );
  const headerGaps = gap * Math.max(0, header.length - 1);
  const headerTotal = headerHeights.reduce((sum, value) => sum + value, 0) + headerGaps;
  const gridMin = 160 * scale;
  const headerBudget = Math.max(gridMin, safe.h - gridMin - gap);
  const headerFactor =
    headerTotal > headerBudget && headerTotal - headerGaps > 0
      ? (headerBudget - headerGaps) / (headerTotal - headerGaps)
      : 1;
  header.forEach((element, index) => {
    const h = (headerHeights[index] as number) * Math.max(0.4, headerFactor);
    nextRects.set(element.id, { x: safe.x, y: cursorY, w: safe.w, h });
    cursorY += h + gap;
  });

  // Main grid: reading order rows, portrait = one column, landscape = two.
  const gridTop = cursorY + (header.length > 0 ? gap : 0);
  const gridBottom = Math.min(safe.y + safe.h, caption.y - gap);
  const available = Math.max(120 * scale, gridBottom - gridTop);

  const heights = main.map((element) =>
    naturalHeight(element, columnWidth, scale, spec.themeId),
  );
  const rows: number[] = [];
  for (let i = 0; i < main.length; i += columns) {
    rows.push(Math.max(...heights.slice(i, i + columns), 0));
  }
  const naturalTotal = rows.reduce((sum, value) => sum + value, 0) +
    gap * Math.max(0, rows.length - 1);
  const factor = naturalTotal > available && naturalTotal > 0
    ? (available - gap * Math.max(0, rows.length - 1)) /
      Math.max(1, naturalTotal - gap * Math.max(0, rows.length - 1))
    : 1;

  const rowHeights = rows.map((height) => height * factor);
  const usedHeights =
    rowHeights.reduce((sum, value) => sum + value, 0) +
    gap * Math.max(0, rows.length - 1);
  let extraGap = 0;
  let singleRowExtra = 0;
  if (options.spread && rowHeights.length > 0) {
    const leftover = Math.max(0, available - usedHeights);
    if (rowHeights.length > 1) {
      extraGap = Math.min(leftover / (rowHeights.length - 1), 40 * scale);
    } else {
      singleRowExtra = leftover;
    }
  }

  let rowY = gridTop;
  let index = 0;
  for (const rowHeight of rowHeights) {
    for (let column = 0; column < columns && index < main.length; column += 1) {
      const element = main[index] as SceneElement;
      nextRects.set(element.id, {
        x: safe.x + column * (columnWidth + gap),
        y: rowY,
        w: columnWidth,
        h: Math.max(40 * scale, (heights[index] as number) * factor + singleRowExtra),
      });
      index += 1;
    }
    rowY += rowHeight + singleRowExtra + gap + extraGap;
  }

  // Place annotations relative to their (possibly moved) target.
  for (const element of scene.elements) {
    if (element.type !== "annotation" || element.bleed) continue;
    const oldTarget = scene.elements.find((item) => item.id === element.targetId);
    const target = nextRects.get(element.targetId) ?? oldTarget?.rect;
    if (!target) continue;
    const annotationGap = 24 * scale;
    const candidates: ("top" | "right" | "bottom" | "left")[] = [
      element.side,
      OPPOSITE_SIDE[element.side],
      ...PERPENDICULAR_SIDES[element.side],
    ];
    let chosen: Rect | null = null;
    for (const side of candidates) {
      const box = placeAnnotationBox({
        target,
        w: element.rect.w,
        h: element.rect.h,
        side,
        safe,
        gap: annotationGap,
      });
      if (rectOverlapArea(box, target) === 0) {
        chosen = box;
        break;
      }
    }
    nextRects.set(
      element.id,
      chosen ??
        placeAnnotationBox({
          target,
          w: element.rect.w,
          h: element.rect.h,
          side: element.side,
          safe,
          gap: annotationGap,
        }),
    );
  }

  const elements = scene.elements.map((element) => {
    const rect = nextRects.get(element.id);
    return rect ? { ...element, rect } : element;
  }) as SceneElement[];

  // Translate move actions by the element's displacement so animations stay attached.
  const oldById = new Map(scene.elements.map((element) => [element.id, element]));
  const actions = scene.actions.map((action) => {
    if (action.kind !== "move") return action;
    const before = oldById.get(action.targetId);
    const after = nextRects.get(action.targetId);
    if (!before || !after) return action;
    return {
      ...action,
      payload: {
        ...action.payload,
        to: {
          x: after.x + (action.payload.to.x - before.rect.x),
          y: after.y + (action.payload.to.y - before.rect.y),
        },
      },
    };
  });

  return { ...scene, elements, actions };
}

/**
 * Semantic re-layout for a different canvas: same scenes, narration, sources
 * and actions, but every element is re-flowed into the target safe area
 * (single column for portrait/square, two columns for landscape) instead of
 * being cropped or scaled.
 */
export function relayoutSpec(spec: VideoSpec, options: RelayoutOptions): VideoSpec {
  const next = structuredClone(spec) as VideoSpec;
  next.output = { ...next.output, width: options.width, height: options.height };
  next.scenes = spec.scenes.map((scene) => layoutScene(scene, options, spec));
  return next;
}
