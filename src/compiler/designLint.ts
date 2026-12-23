import type { Diagnostic } from "../schema/diagnostics";
import type { SceneElement } from "../schema";
import type { Theme } from "../theme/tokens";
import { captionRect, contentScale, rectsIntersect } from "../theme/layout";
import { getTheme } from "../theme/themes";
import { compileSpec } from "./compile";
import { contrastRatio } from "./contrast";
import { estimateTextHeight } from "./textMetrics";
import type { Timeline } from "./timeline";

export type ContrastLevel = "pass" | "warn" | "fail";

export interface ContrastEntry {
  name: string;
  foreground: string;
  background: string;
  ratio: number;
  level: ContrastLevel;
}

export interface DesignLintResult {
  /** False when there is at least one error-level diagnostic. */
  ok: boolean;
  diagnostics: Diagnostic[];
  contrast: ContrastEntry[];
  checked: {
    scenes: number;
    elements: number;
    captions: number;
  };
}

const TEXT_TYPES = new Set<SceneElement["type"]>([
  "text",
  "code",
  "chart",
  "ui",
  "compare",
  "node",
]);

const FAIL_RATIO = 3.0;
const WARN_RATIO = 4.5;
const MIN_VISIBLE_FRAMES = 12;
const MIN_FONT_PX = 30;

function levelFor(ratio: number): ContrastLevel {
  if (ratio < FAIL_RATIO) return "fail";
  if (ratio < WARN_RATIO) return "warn";
  return "pass";
}

/** Contrast audit over theme tokens (text on page background and box text). */
export function contrastAudit(theme: Theme): ContrastEntry[] {
  const entries: ContrastEntry[] = [];
  const add = (name: string, fg: string, bg: string) => {
    const ratio = contrastRatio(fg, bg);
    if (ratio === null) return;
    entries.push({
      name,
      foreground: fg,
      background: bg,
      ratio: Math.round(ratio * 100) / 100,
      level: levelFor(ratio),
    });
  };
  for (const tone of ["neutral", "accent", "success", "error", "warning", "muted"] as const) {
    add(`${tone}.fg on page bg`, theme.tones[tone].fg, theme.colors.bg);
    if (theme.tones[tone].bg !== theme.colors.bg) {
      add(`${tone}.fg on ${tone}.bg`, theme.tones[tone].fg, theme.tones[tone].bg);
    }
  }
  add("text on surface", theme.colors.text, theme.colors.surface);
  add("textMuted on page bg", theme.colors.textMuted, theme.colors.bg);
  add("caption text on caption bg", theme.colors.captionText, theme.colors.captionBg);
  return entries;
}

function estimateCaptionLines(text: string, theme: Theme, timeline: Timeline, scale: number): number {
  const rect = captionRect(theme, timeline.width, timeline.height);
  const plain = timeline.captionStyle === "plain";
  const padding = (plain ? 10 : 24) * scale * 2;
  const token = theme.typography.roles.caption;
  const measured = estimateTextHeight(text, token.size * scale, token.lineHeight, rect.w - padding);
  return measured.lines.length;
}

/**
 * Design lint: runs after compilation and reports design-quality problems that
 * the compiler's structural validation does not cover. Pure and deterministic.
 */
export function lintDesign(raw: unknown): DesignLintResult {
  const compiled = compileSpec(raw);
  if (!compiled.ok) {
    return {
      ok: false,
      diagnostics: compiled.diagnostics,
      contrast: [],
      checked: { scenes: 0, elements: 0, captions: 0 },
    };
  }
  const timeline = compiled.timeline;
  const theme = getTheme(timeline.themeId);
  const scale = contentScale(timeline.width, timeline.height);
  const diagnostics: Diagnostic[] = [];

  // 1. Contrast audit.
  const contrast = contrastAudit(theme);
  for (const entry of contrast) {
    if (entry.level === "pass") continue;
    diagnostics.push({
      severity: entry.level === "fail" ? "error" : "warning",
      code: "COLOR_CONTRAST",
      message: `${entry.name} 对比度 ${entry.ratio}:1（${entry.foreground} on ${entry.background}）低于 ${entry.level === "fail" ? FAIL_RATIO : WARN_RATIO}:1`,
    });
  }

  let elementCount = 0;
  for (const scene of timeline.scenes) {
    elementCount += scene.elements.length;

    // 2. Text overlap between text-bearing elements.
    const textElements = scene.elements.filter(
      (element) => TEXT_TYPES.has(element.type) && !element.bleed,
    );
    for (let i = 0; i < textElements.length; i += 1) {
      for (let j = i + 1; j < textElements.length; j += 1) {
        const a = textElements[i] as SceneElement;
        const b = textElements[j] as SceneElement;
        if (rectsIntersect(a.rect, b.rect)) {
          diagnostics.push({
            severity: "error",
            code: "TEXT_OVERLAP",
            message: `元素 ${a.id} 与 ${b.id} 的矩形重叠（文本区域不应相互遮挡）`,
            sceneId: scene.id,
            elementId: a.id,
          });
        }
      }
    }

    // 3. Small text.
    for (const element of scene.elements) {
      if (element.type !== "text") continue;
      const size = theme.typography.roles[element.role].size * scale;
      if (size < MIN_FONT_PX) {
        diagnostics.push({
          severity: "warning",
          code: "SMALL_TEXT",
          message: `文本 ${element.id}（${element.role}）字号 ${size.toFixed(0)}px 小于 ${MIN_FONT_PX}px`,
          sceneId: scene.id,
          elementId: element.id,
        });
      }
    }

    // 4. Short visibility.
    for (const element of scene.elements) {
      const visibleFrames = scene.focusRanges
        .filter((entry) => entry.elementId === element.id && entry.state !== "hidden")
        .reduce((sum, entry) => sum + (entry.range.end - entry.range.start), 0);
      if (visibleFrames === 0) {
        diagnostics.push({
          severity: "warning",
          code: "NEVER_VISIBLE",
          message: `元素 ${element.id} 在场景中从未进入可见状态（不会被渲染）`,
          sceneId: scene.id,
          elementId: element.id,
        });
      } else if (visibleFrames < MIN_VISIBLE_FRAMES) {
        diagnostics.push({
          severity: "warning",
          code: "SHORT_VISIBILITY",
          message: `元素 ${element.id} 仅可见 ${visibleFrames} 帧（< ${MIN_VISIBLE_FRAMES} 帧）`,
          sceneId: scene.id,
          elementId: element.id,
        });
      }
    }
  }

  // 5. Caption length vs maxLines.
  for (const caption of timeline.captions) {
    const lines = estimateCaptionLines(caption.text, theme, timeline, scale);
    if (lines > timeline.captionMaxLines) {
      diagnostics.push({
        severity: "warning",
        code: "CAPTION_TOO_LONG",
        message: `字幕 ${caption.id} 预计 ${lines} 行，超过 maxLines=${timeline.captionMaxLines}（会被截断）`,
      });
    }
  }

  const ok = !diagnostics.some((item) => item.severity === "error");
  return {
    ok,
    diagnostics,
    contrast,
    checked: { scenes: timeline.scenes.length, elements: elementCount, captions: timeline.captions.length },
  };
}
