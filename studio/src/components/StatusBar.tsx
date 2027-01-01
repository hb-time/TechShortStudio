import { formatFrameTime } from "../model";
import { pick } from "../i18n";
import { APP_VERSION } from "../version";
import { useStudioSelector, useStudioStore } from "../useStudio";

export function StatusBar() {
  const store = useStudioStore();
  const s = useStudioSelector((state) => ({
    lang: state.lang,
    timeline: state.timeline ? { durationInFrames: state.timeline.durationInFrames, width: state.timeline.width, height: state.timeline.height, fps: state.timeline.fps, specId: state.timeline.specId } : null,
    playhead: state.playhead,
    dirty: state.dirty,
    errorCount: state.errorCount,
    warningCount: state.warningCount,
    jobs: state.jobs.filter((j) => j.status === "running" || j.status === "queued").length,
    lastSavedAt: state.lastSavedAt,
    projectPath: state.projectPath,
    activeScene: state.selection.sceneId,
    originalSchemaVersion: state.originalSchemaVersion,
    needsMigration: state.needsMigration,
  }), (a, b) => JSON.stringify(a) === JSON.stringify(b));
  const lang = s.lang;
  return (
    <footer className="statusbar" role="status" data-testid="statusbar" data-playhead={s.playhead} data-dirty={String(s.dirty)}>
      <span className="status-item">
        {s.timeline
          ? `${s.timeline.width}×${s.timeline.height} @ ${s.timeline.fps}fps`
          : pick(lang, "无时间轴", "No timeline")}
      </span>
      <span className="status-item">
        {pick(lang, "帧", "Frame")} {String(s.playhead).padStart(4, "0")}
        {s.timeline ? ` / ${s.timeline.durationInFrames}` : ""}
      </span>
      <span className="status-item">
        {s.timeline ? formatFrameTime(s.playhead, s.timeline.fps) : "--:--"} ·{" "}
        {s.timeline ? `${(s.timeline.durationInFrames / s.timeline.fps).toFixed(2)}s` : "-"}
      </span>
      <span className="status-item">{pick(lang, "场景", "Scene")}: {s.activeScene ?? "-"}</span>
      <span className="status-spacer" />
      {s.needsMigration ? (
        <button
          type="button"
          className="status-item status-link text-warn"
          onClick={() => store.setRightTab("diagnostics")}
          title={pick(lang, `当前项目为旧版 Schema (${s.originalSchemaVersion ?? "legacy"})，保存时将自动升级为最新格式`, `Legacy schema (${s.originalSchemaVersion ?? "legacy"}); saving upgrades to the latest schema`)}
        >
          ⚠ Schema {s.originalSchemaVersion ?? "legacy"}
        </button>
      ) : null}
      <button
        type="button"
        className={`status-item status-link ${s.dirty ? "is-dirty" : "is-clean"}`}
        onClick={() => (s.dirty ? store.setRightTab("diagnostics") : undefined)}
        title={s.projectPath ?? ""}
      >
        {s.dirty ? pick(lang, "● 未保存", "● Unsaved") : pick(lang, "✓ 已保存", "✓ Saved")}
        {s.lastSavedAt ? ` ${new Date(s.lastSavedAt).toLocaleTimeString()}` : ""}
      </button>
      <span className={`status-item ${s.errorCount > 0 ? "text-error" : ""}`}>
        {pick(lang, "错误", "Errors")} {s.errorCount}
      </span>
      <span className={`status-item ${s.warningCount > 0 ? "text-warn" : ""}`}>
        {pick(lang, "警告", "Warnings")} {s.warningCount}
      </span>
      <button type="button" className="status-item status-link" onClick={() => store.setView("render")} title={pick(lang, "打开渲染中心", "Open render center")}>
        {s.jobs > 0 ? pick(lang, `⟳ 渲染中 ${s.jobs}`, `⟳ Rendering ${s.jobs}`) : pick(lang, "渲染队列空闲", "Render queue idle")}
      </button>
      <span className="status-item">v{APP_VERSION}</span>
    </footer>
  );
}
