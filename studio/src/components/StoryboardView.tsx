import { useMemo, useState } from "react";
import { renderStoryboard } from "../../../src/prepare/storyboard";
import { toSrt } from "../../../src/prepare/srt";
import { pick } from "../i18n";
import { formatFrameTime } from "../model";
import { useStudioSelector, useStudioStore } from "../useStudio";

export function StoryboardView() {
  const store = useStudioStore();
  const s = useStudioSelector((state) => ({
    lang: state.lang,
    spec: state.spec,
    timeline: state.timeline,
    thumbnails: state.thumbnails,
    selection: state.selection,
    busy: state.busyAction,
  }));
  const lang = s.lang;
  const [mode, setMode] = useState<"cards" | "markdown">("cards");
  const [copied, setCopied] = useState(false);
  const markdown = useMemo(() => {
    if (!s.spec || !s.timeline) return "";
    try {
      return renderStoryboard(s.spec, s.timeline);
    } catch {
      return "";
    }
  }, [s.spec, s.timeline]);

  const download = (name: string, text: string, type: string) => {
    const blob = new Blob([text], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (!s.spec || !s.timeline) {
    return <div className="view-panel empty">{pick(lang, "打开一个可编译的项目后查看分镜。", "Open a project that compiles to see the storyboard.")}</div>;
  }
  const timeline = s.timeline;
  const spec = s.spec;
  const narrationById = new Map(spec.narration.map((n) => [n.id, n]));
  const assetsByPath = new Map(spec.assets.map((a) => [a.id, a]));

  return (
    <div className="view-panel storyboard-view">
      <div className="view-header">
        <div>
          <h2 className="view-title">{pick(lang, "分镜 Storyboard", "Storyboard")}</h2>
          <p className="muted">
            {spec.topic} · {spec.template} · {timeline.durationInFrames} 帧 / {timeline.stats.durationSec.toFixed(2)}s · {timeline.scenes.length} {pick(lang, "场景", "scenes")}
          </p>
        </div>
        <div className="row gap wrap">
          <div className="segmented small" role="group">
            <button type="button" className={mode === "cards" ? "is-active" : ""} onClick={() => setMode("cards")}>{pick(lang, "卡片", "Cards")}</button>
            <button type="button" className={mode === "markdown" ? "is-active" : ""} onClick={() => setMode("markdown")}>Markdown</button>
          </div>
          <button
            type="button"
            className="btn btn-small"
            disabled={s.busy === "thumbnails"}
            onClick={() => void store.generateThumbnails()}
            title={pick(lang, "用 renderStill 为每个场景中点帧生成真实缩略图", "Generate real thumbnails with renderStill")}
          >
            {s.busy === "thumbnails" ? pick(lang, "生成缩略图中…", "Rendering thumbs…") : pick(lang, "生成场景缩略图", "Generate thumbnails")}
          </button>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              void navigator.clipboard?.writeText(markdown).catch(() => undefined);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? pick(lang, "已复制", "Copied") : pick(lang, "复制 Markdown", "Copy Markdown")}
          </button>
          <button type="button" className="btn btn-small" onClick={() => download(`${spec?.id ?? "storyboard"}.md`, markdown, "text/markdown")}>
            {pick(lang, "下载 .md", "Download .md")}
          </button>
          <button
            type="button"
            className="btn btn-small"
            disabled={timeline.captions.length === 0}
            onClick={() => download(`${spec?.id ?? "captions"}.srt`, toSrt(timeline.captions, timeline.fps), "application/x-subrip")}
          >
            {pick(lang, "导出 SRT", "Export SRT")}
          </button>
        </div>
      </div>

      {mode === "markdown" ? (
        <pre className="markdown-preview">{markdown}</pre>
      ) : (
        <div className="scene-cards">
          {timeline.scenes.map((scene, index) => {
            const specScene = spec?.scenes[index];
            const thumb = s.thumbnails[scene.id];
            const selected = s.selection.sceneId === scene.id;
            return (
              <article
                key={scene.id}
                className={`scene-card ${selected ? "is-selected" : ""}`}
                onClick={() => store.selectScene(scene.id, true)}
              >
                <header className="scene-card-head">
                  <span className="scene-index">{index + 1}</span>
                  <strong>{scene.id}</strong>
                  <span className="type-chip">{scene.kind}</span>
                  <span className="mono muted push-right">
                    [{scene.range.start}, {scene.range.end}) · {(scene.range.end - scene.range.start)}f · {formatFrameTime(scene.range.start, timeline.fps)}–{formatFrameTime(scene.range.end, timeline.fps)}
                  </span>
                </header>
                <div className={`scene-thumb ratio-${timeline.width > timeline.height ? "wide" : "tall"}`}>
                  {thumb ? <img src={thumb} alt={`${scene.id} thumbnail`} /> : <span className="muted">{pick(lang, "尚无缩略图（点击上方按钮生成）", "No thumbnail yet")}</span>}
                </div>
                <p className="scene-purpose">{scene.purpose}</p>
                <dl className="scene-meta">
                  <dt>{pick(lang, "焦点", "Focus")}</dt>
                  <dd>{specScene?.focusIds.join(", ") || "—"}</dd>
                  <dt>{pick(lang, "动作", "Actions")}</dt>
                  <dd>{scene.actions.map((a) => `${a.action.kind}@${a.action.atFrame}`).join(", ") || "—"}</dd>
                  <dt>{pick(lang, "旁白", "Narration")}</dt>
                  <dd>
                    {(scene.narrationIds.map((id) => narrationById.get(id)?.text).filter(Boolean).join(" / ")) || "—"}
                    {scene.narrationIds.some((id) => narrationById.get(id)?.audioAssetId) ? "（含音频）" : ""}
                  </dd>
                  <dt>{pick(lang, "素材 / 来源", "Assets / sources")}</dt>
                  <dd>
                    {[...specScene?.elements.map((e) => e.type) ?? []].filter((v, i, arr) => arr.indexOf(v) === i).join(", ")}
                    {scene.sourceIds.length ? ` · ${scene.sourceIds.join(", ")}` : ""}
                  </dd>
                </dl>
                <footer className="scene-card-foot">
                  <button
                    type="button"
                    className="btn btn-small btn-primary"
                    onClick={(e) => {
                      e.stopPropagation();
                      store.selectScene(scene.id, true);
                      store.setView("workspace");
                    }}
                  >
                    {pick(lang, "定位并编辑", "Go to & edit")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={(e) => {
                      e.stopPropagation();
                      store.seekTo(scene.range.start);
                    }}
                  >
                    {pick(lang, "跳到起始帧", "Jump to start")}
                  </button>
                </footer>
              </article>
            );
          })}
        </div>
      )}
      {spec.sources.length > 0 ? (
        <details className="sources-box" open>
          <summary>{pick(lang, "证据来源", "Sources")} ({spec.sources.length})</summary>
          <ul>
            {spec.sources.map((source) => (
              <li key={source.id}>
                <strong>{source.id}</strong> · {source.title} · <a href={source.url} target="_blank" rel="noreferrer">{source.url}</a> · {pick(lang, "核验", "checked")} {source.checkedAt} — {source.claimNote}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <p className="hint-text">
        {pick(lang, `素材: ${spec.assets.map((a) => a.id).join(", ") || "无"} · 旁白条目 ${spec.narration.length} · 以上均来自当前项目数据与编译后的 Timeline。`, `Assets: ${spec.assets.map((a) => a.id).join(", ") || "none"} · narration ${spec.narration.length}`)}
        {" "}
        {[...assetsByPath.keys()].length > 0 ? "" : ""}
      </p>
    </div>
  );
}
