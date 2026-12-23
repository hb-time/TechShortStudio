import type { VideoSpec } from "../schema/spec";
import type { Timeline } from "../compiler/timeline";

function cell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
}

function seconds(frames: number, fps: number): string {
  return (frames / fps).toFixed(2);
}

/**
 * Human-reviewable storyboard (Markdown) derived from a compiled timeline.
 * Mirrors what AGENTS.md §10 asks a director to review: per-scene purpose,
 * frame range, focus, actions, narration and sources.
 */
export function renderStoryboard(spec: VideoSpec, timeline: Timeline): string {
  const fps = timeline.fps;
  const lines: string[] = [];
  const narrationById = new Map(spec.narration.map((item) => [item.id, item]));

  lines.push(`# ${spec.topic} — 分镜`);
  lines.push("");
  lines.push(`- id: \`${spec.id}\` · schema ${spec.schemaVersion} · 模板 **${spec.template}** · 主题 ${spec.themeId}`);
  lines.push(
    `- 画布 ${timeline.width}×${timeline.height} @ ${fps}fps · ${timeline.durationInFrames} 帧 / ${timeline.stats.durationSec.toFixed(2)}s · ${timeline.bpm} BPM · ${timeline.stats.beatCount} 拍`,
  );
  lines.push(`- 受众: ${spec.audience}`);
  lines.push(`- 核心问题: ${spec.keyQuestion}`);
  lines.push(`- 结论: ${spec.takeaway}`);
  lines.push("");

  lines.push("## 场景时间轴");
  lines.push("");
  lines.push("| # | 场景 | 模板 | 帧区间 | 时长 | 目的 | 焦点(初始) | 动作 | 旁白 | 来源 |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|");
  timeline.scenes.forEach((scene, index) => {
    const source = spec.scenes[index];
    const narration = (scene.narrationIds ?? [])
      .map((id) => narrationById.get(id)?.text ?? id)
      .join(" / ");
    const actions = scene.actions.map((entry) => `${entry.action.kind}@${entry.action.atFrame}`).join(", ");
    lines.push(
      `| ${index + 1} | ${cell(scene.id)} | ${scene.kind} | [${scene.range.start}, ${scene.range.end}) | ${seconds(scene.range.end - scene.range.start, fps)}s | ${cell(scene.purpose)} | ${cell((source?.focusIds ?? []).join(", "))} | ${cell(actions || "—")} | ${cell(narration || "—")} | ${cell(scene.sourceIds.join(", ") || "—")} |`,
    );
  });
  lines.push("");

  lines.push("## 旁白");
  lines.push("");
  if (spec.narration.length === 0) {
    lines.push("（无旁白）");
  } else {
    lines.push("| id | 起 (ms) | 止 (ms) | 文本 | 音频 |");
    lines.push("|---|---|---|---|---|");
    for (const item of spec.narration) {
      lines.push(
        `| ${item.id} | ${item.startMs} | ${item.endMs} | ${cell(item.text)} | ${item.audioAssetId ?? "—"} |`,
      );
    }
  }
  lines.push("");

  lines.push("## 来源");
  lines.push("");
  if (spec.sources.length === 0) {
    lines.push("（无外部来源）");
  } else {
    for (const source of spec.sources) {
      lines.push(`- **${source.id}** ${source.title} — ${source.url}（核验 ${source.checkedAt}）：${source.claimNote}`);
    }
  }
  lines.push("");

  lines.push("## 素材与许可");
  lines.push("");
  if (spec.assets.length === 0) {
    lines.push("（无音频/图片素材：静音，无旁白）");
  } else {
    lines.push("| id | 本地路径 | 类型 | 许可 | 说明 | 合成/自制 |");
    lines.push("|---|---|---|---|---|---|");
    for (const asset of spec.assets) {
      lines.push(
        `| ${asset.id} | \`${asset.localPath}\` | ${asset.type} | ${cell(asset.license)} | ${cell(asset.attribution)} | ${asset.synthetic ? "是" : "否"} |`,
      );
    }
  }
  lines.push("");

  lines.push("## 统计");
  lines.push("");
  lines.push(
    `- 场景 ${timeline.stats.sceneCount} · 元素 ${timeline.stats.elementCount} · 动作 ${timeline.stats.actionCount} · 字幕 ${timeline.stats.captionCount} · 音频事件 ${timeline.stats.audioEventCount}`,
  );
  lines.push(`- 转场重叠: ${timeline.scenes
    .filter((scene) => scene.transitionIn.range)
    .map((scene) => `${scene.id}:${scene.transitionIn.type}×${scene.transitionIn.durationFrames}`)
    .join(", ") || "无"}`);
  lines.push("");
  return lines.join("\n");
}
