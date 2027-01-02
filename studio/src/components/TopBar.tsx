import { pick } from "../i18n";
import { PmBridgeBadge } from "../pmNode/PmBridgeUi";
import type { ViewName } from "../store";
import { shallowEqual, useStudioSelector, useStudioStore } from "../useStudio";

export type DialogKind = "open" | "new" | "saveAs" | "snapshots" | "shortcuts" | null;

export function TopBar({
  onDialog,
  onPalette,
  onSave,
}: {
  onDialog: (kind: DialogKind) => void;
  onPalette: () => void;
  onSave: () => void;
}) {
  const store = useStudioStore();
  const s = useStudioSelector(
    (state) => ({
      lang: state.lang,
      view: state.view,
      dirty: state.dirty,
      projectPath: state.projectPath,
      specId: state.spec?.id ?? null,
      undoCount: state.undoCount,
      redoCount: state.redoCount,
      errorCount: state.errorCount,
      warningCount: state.warningCount,
      missingCount: state.missingAssets.length,
      focusMode: state.focusMode,
      uiTheme: state.uiTheme,
      busy: state.busyAction,
      jobPolling: state.jobPolling,
    }),
    shallowEqual,
  );
  const lang = s.lang;
  const views: { id: ViewName; zh: string; en: string }[] = [
    { id: "workspace", zh: "工作区", en: "Workspace" },
    { id: "storyboard", zh: "分镜", en: "Storyboard" },
    { id: "timeline", zh: "时间轴", en: "Timeline" },
    { id: "render", zh: "渲染", en: "Render" },
  ];
  return (
    <header className="topbar" role="banner">
      <div className="brand" title="TechShort Studio">
        <span className="brand-mark" aria-hidden="true">
          ▶
        </span>
        <span className="brand-name">TechShort Studio</span>
      </div>
      <div className="topbar-group">
        <button type="button" className="btn" onClick={() => onDialog("new")} title={pick(lang, "新建项目", "New project")} disabled={s.focusMode}>
          ＋ {pick(lang, "新建", "New")}
        </button>
        <button type="button" className="btn" onClick={() => onDialog("open")} title={pick(lang, "打开项目", "Open project")} disabled={s.focusMode}>
          {pick(lang, "打开", "Open")}
        </button>
        <button type="button" className="btn btn-primary" onClick={onSave} disabled={!s.specId || s.busy === "save"} title="Ctrl+S">
          {s.busy === "save" ? pick(lang, "保存中…", "Saving…") : pick(lang, "保存", "Save")}
        </button>
        <button type="button" className="btn" onClick={() => onDialog("saveAs")} disabled={!s.specId} title={pick(lang, "另存为 / 导出项目包", "Save as / export project")}>
          {pick(lang, "另存为", "Save as")}
        </button>
        <button type="button" className="btn" onClick={() => onDialog("snapshots")} disabled={!s.specId} title={pick(lang, "快照与回滚", "Snapshots")}>
          {pick(lang, "快照", "Snapshots")}
        </button>
      </div>
      <div className="topbar-project" title={s.projectPath ?? ""}>
        {s.specId ? (
          <>
            <span className={`dirty-dot ${s.dirty ? "is-dirty" : "is-clean"}`} aria-hidden="true" />
            <span className="project-name">{s.specId}</span>
            <span className="project-path">{s.projectPath}</span>
            <span className="save-state" data-testid="save-state">{s.dirty ? pick(lang, "未保存", "Unsaved") : pick(lang, "已保存", "Saved")}</span>
          </>
        ) : (
          <span className="muted">{pick(lang, "未打开项目", "No project open")}</span>
        )}
      </div>
      <div className="topbar-group">
        <button type="button" className="icon-btn" aria-label={pick(lang, "撤销", "Undo")} title={pick(lang, `撤销 (Ctrl+Z) · ${s.undoCount}`, `Undo (Ctrl+Z) · ${s.undoCount}`)} disabled={s.undoCount === 0} onClick={() => store.undo()}>
          ↶
        </button>
        <button type="button" className="icon-btn" aria-label={pick(lang, "重做", "Redo")} title={pick(lang, `重做 (Ctrl+Shift+Z) · ${s.redoCount}`, `Redo (Ctrl+Shift+Z) · ${s.redoCount}`)} disabled={s.redoCount === 0} onClick={() => store.redo()}>
          ↷
        </button>
      </div>
      <nav className="view-tabs" role="tablist" aria-label={pick(lang, "工作视图", "Work views")}>
        {views.map((view) => (
          <button
            key={view.id}
            type="button"
            role="tab"
            aria-selected={s.view === view.id}
            className={`view-tab ${s.view === view.id ? "is-active" : ""}`}
            onClick={() => store.setView(view.id)}
          >
            {pick(lang, view.zh, view.en)}
          </button>
        ))}
      </nav>
      <div className="topbar-spacer" />
      <button type="button" className="btn" onClick={onPalette} title={pick(lang, "命令面板 (Ctrl+K)", "Command palette (Ctrl+K)")}>
        ⌘ {pick(lang, "命令", "Commands")}
      </button>
      <PmBridgeBadge />
      <button
        type="button"
        className={`btn diag-badge ${s.errorCount + s.missingCount > 0 ? "is-error" : s.warningCount > 0 ? "is-warn" : "is-ok"}`}
        title={pick(lang, "诊断", "Diagnostics")}
        onClick={() => {
          store.setRightTab("diagnostics");
          if (s.focusMode) store.toggleFocusMode();
        }}
      >
        {s.errorCount + s.missingCount} ✕ · {s.warningCount} !
      </button>
      <button
        type="button"
        className={`btn ${s.jobPolling ? "is-live" : ""}`}
        onClick={() => store.setView("render")}
        title={pick(lang, "渲染中心", "Render center")}
      >
        ● {pick(lang, "渲染", "Render")}
      </button>
      <button type="button" className="btn" onClick={() => store.setLang(lang === "zh" ? "en" : "zh")} title={pick(lang, "切换界面语言", "Switch UI language")} aria-label="Language">
        {lang === "zh" ? "中 / EN" : "EN / 中"}
      </button>
      <button type="button" className="btn" onClick={() => store.setUiTheme(s.uiTheme === "dark" ? "light" : "dark")} title={pick(lang, "切换界面主题", "Toggle UI theme")} aria-label="UI theme">
        {s.uiTheme === "dark" ? "☾" : "☀"}
      </button>
      <button type="button" className="btn" onClick={() => store.toggleFocusMode()} title={pick(lang, "专注预览 (Esc 退出)", "Focus mode (Esc to exit)")} aria-pressed={s.focusMode}>
        {s.focusMode ? "⤢" : "⛶"}
      </button>
      <button type="button" className="btn" onClick={() => onDialog("shortcuts")} title={pick(lang, "快捷键", "Shortcuts")} aria-label="Shortcuts">
        ?
      </button>
    </header>
  );
}
