import { useEffect, useMemo, useRef, useState } from "react";
import { pick } from "../i18n";
import { TEMPLATES } from "../model";
import { useStudioSelector, useStudioStore } from "../useStudio";
import type { DialogKind } from "./TopBar";

export function Modal({ title, children, onClose, width = 560 }: { title: string; children: React.ReactNode; onClose: () => void; width?: number }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth: width }}>
        <header className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="mini-btn" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function OpenDialog({ onClose }: { onClose: () => void }) {
  const store = useStudioStore();
  const lang = useStudioSelector((state) => state.lang);
  const projects = useStudioSelector((state) => state.projects);
  const recent = useStudioSelector((state) => state.recent);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => inputRef.current?.focus(), []);
  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...projects]
      .filter((p) => !q || `${p.id} ${p.path} ${p.topic} ${p.template}`.toLowerCase().includes(q))
      .sort((a, b) => {
        const ra = recent.indexOf(a.path);
        const rb = recent.indexOf(b.path);
        if ((ra >= 0) !== (rb >= 0)) return ra >= 0 ? -1 : 1;
        if (ra >= 0 && rb >= 0) return ra - rb;
        return a.path.localeCompare(b.path);
      });
  }, [projects, query, recent]);
  return (
    <Modal title={pick(lang, "打开项目", "Open project")} onClose={onClose} width={640}>
      <input ref={inputRef} className="input" placeholder={pick(lang, "搜索 id / 路径 / 模板…", "Search id / path / template…")} value={query} onChange={(e) => setQuery(e.target.value)} />
      {recent.length > 0 ? (
        <div className="recent-row">
          <span className="muted">{pick(lang, "最近", "Recent")}:</span>
          {recent.slice(0, 5).map((path) => (
            <button key={path} type="button" className="chip" onClick={() => { void store.openProject(path); onClose(); }} title={path}>
              {path.split("/").pop()}
            </button>
          ))}
        </div>
      ) : null}
      <div className="list modal-list">
        {sorted.map((project) => (
          <button
            key={project.path}
            type="button"
            className="modal-row"
            onClick={async () => {
              const ok = await store.openProject(project.path);
              if (ok) onClose();
            }}
          >
            <span className="tag">{project.source === "example" ? pick(lang, "示例", "Example") : "Studio"}</span>
            <span className="modal-row-main">
              <strong>{project.id}</strong>
              <span className="muted">{project.topic}</span>
            </span>
            <span className="muted mono">{project.path}</span>
            <span className="muted">{project.template} · {project.width}×{project.height} · {project.durationSec.toFixed(1)}s</span>
          </button>
        ))}
        {sorted.length === 0 ? <div className="empty">{pick(lang, "没有匹配的项目", "No matching projects")}</div> : null}
      </div>
    </Modal>
  );
}

export function NewDialog({ onClose }: { onClose: () => void }) {
  const store = useStudioStore();
  const lang = useStudioSelector((state) => state.lang);
  const [id, setId] = useState("my-video");
  const [template, setTemplate] = useState("mechanism");
  const [topic, setTopic] = useState("我的技术主题");
  const [themeId, setThemeId] = useState("clean-light");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const validId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id);
  return (
    <Modal title={pick(lang, "新建项目", "New project")} onClose={onClose}>
      <label className="field">
        <span className="field-label">{pick(lang, "项目 id（也作为文件名）", "Project id (file name)")}</span>
        <input className="input" value={id} onChange={(e) => setId(e.target.value)} placeholder="my-video" data-testid="new-project-id" />
        {!validId ? <span className="error-text">{pick(lang, "只能是字母、数字、点、下划线、短横线，以字母或数字开头", "Letters, digits, . _ - only; must start alphanumeric")}</span> : null}
      </label>
      <div className="field-grid">
        <label className="field">
          <span className="field-label">{pick(lang, "模板", "Template")}</span>
          <select className="input select" value={template} onChange={(e) => setTemplate(e.target.value)} data-testid="new-project-template">
            {TEMPLATES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{pick(lang, "主题", "Theme")}</span>
          <select className="input select" value={themeId} onChange={(e) => setThemeId(e.target.value)}>
            <option value="clean-light">clean-light</option>
            <option value="clean-dark">clean-dark</option>
            <option value="warm-paper">warm-paper</option>
          </select>
        </label>
      </div>
      <label className="field">
        <span className="field-label">{pick(lang, "主题内容 (topic)", "Topic")}</span>
        <input className="input" value={topic} onChange={(e) => setTopic(e.target.value)} />
      </label>
      <p className="muted">{pick(lang, "将写入 studio/projects/<id>.json，不会覆盖已有文件；生成后可继续用检查器或 JSON 修改。", "Writes studio/projects/<id>.json without overwriting existing files.")}</p>
      {error ? <div className="error-box">{error}</div> : null}
      <div className="row gap end">
        <button type="button" className="btn" onClick={onClose}>{pick(lang, "取消", "Cancel")}</button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!validId || busy}
          data-testid="new-project-create"
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const ok = await store.createProject({ id, template, topic, themeId });
              if (ok) onClose();
              else setError(pick(lang, "创建失败，请查看右下角错误提示（可能 id 已存在）。", "Create failed; see toast (id may exist)."));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? pick(lang, "创建中…", "Creating…") : pick(lang, "创建项目", "Create project")}
        </button>
      </div>
    </Modal>
  );
}

export function SaveAsDialog({ onClose, onOpenSnapshots }: { onClose: () => void; onOpenSnapshots: () => void }) {
  const store = useStudioStore();
  const lang = useStudioSelector((state) => state.lang);
  const spec = useStudioSelector((state) => state.spec);
  const projectPath = useStudioSelector((state) => state.projectPath);
  const [path, setPath] = useState(
    projectPath?.startsWith("studio/projects/") ? projectPath : `studio/projects/${spec?.id ?? "project"}.json`,
  );
  const [confirmExamples, setConfirmExamples] = useState(false);
  const [busy, setBusy] = useState(false);
  const targetIsExample = path.startsWith("examples/");
  const valid = /^(studio\/projects\/[A-Za-z0-9][A-Za-z0-9._-]*\.json|examples\/[A-Za-z0-9][A-Za-z0-9._/-]*\.json)$/.test(path);
  return (
    <Modal title={pick(lang, "另存为 / 导出项目包", "Save as / export project")} onClose={onClose}>
      <label className="field">
        <span className="field-label">{pick(lang, "目标路径（相对项目根）", "Target path (relative)")}</span>
        <input className="input mono" value={path} onChange={(e) => setPath(e.target.value)} data-testid="saveas-path" />
        {!valid ? <span className="error-text">{pick(lang, "只能保存到 studio/projects/*.json 或 examples/*.json", "Only studio/projects/*.json or examples/*.json")}</span> : null}
      </label>
      <div className="row gap wrap">
        <button type="button" className="btn btn-small" onClick={() => setPath(`studio/projects/${spec?.id ?? "project"}.json`)}>{pick(lang, "Studio 项目副本", "Studio copy")}</button>
        <button type="button" className="btn btn-small" onClick={() => setPath(`studio/exports/${spec?.id ?? "project"}-${Date.now()}.json`)}>{pick(lang, "项目包（exports）", "Project package")}</button>
      </div>
      {targetIsExample ? (
        <label className="warn-box check-line">
          <input type="checkbox" checked={confirmExamples} onChange={(e) => setConfirmExamples(e.target.checked)} />
          <span>{pick(lang, "我明确要覆盖 examples/ 下的示例源文件（会先保存快照）。", "I explicitly want to overwrite the example under examples/ (a snapshot is taken first).")}</span>
        </label>
      ) : null}
      <p className="muted">
        {pick(lang, `当前项目: ${projectPath ?? "未保存"}。项目数据即合法 VideoSpec JSON（Project = VideoSpec + UI 状态，UI 状态不写入文件）。`, `Current: ${projectPath ?? "unsaved"}. The file is a valid VideoSpec JSON; UI state is never persisted.`)}
      </p>
      <div className="row gap end">
        <button type="button" className="btn" onClick={onOpenSnapshots}>{pick(lang, "查看快照", "Snapshots")}</button>
        <button type="button" className="btn" onClick={onClose}>{pick(lang, "取消", "Cancel")}</button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!valid || busy || (targetIsExample && !confirmExamples)}
          data-testid="saveas-confirm"
          onClick={async () => {
            setBusy(true);
            const ok = await store.saveTo(path, targetIsExample ? confirmExamples : false);
            setBusy(false);
            if (ok) onClose();
          }}
        >
          {busy ? pick(lang, "保存中…", "Saving…") : pick(lang, "保存", "Save")}
        </button>
      </div>
    </Modal>
  );
}

export function SnapshotsDialog({ onClose }: { onClose: () => void }) {
  const store = useStudioStore();
  const lang = useStudioSelector((state) => state.lang);
  const spec = useStudioSelector((state) => state.spec);
  const snapshots = useStudioSelector((state) => state.snapshots);
  useEffect(() => {
    if (spec) void store.loadSnapshots(spec.id);
  }, [spec, store]);
  if (!spec) return null;
  return (
    <Modal title={pick(lang, "快照与回滚", "Snapshots & rollback")} onClose={onClose} width={620}>
      <div className="row between">
        <span className="muted">
          {pick(lang, `项目 ${spec.id} 的快照保存在 studio/snapshots/${spec.id}/`, `Snapshots live in studio/snapshots/${spec.id}/`)}
        </span>
        <button
          type="button"
          className="btn btn-small"
          onClick={() => void store.createSnapshot()}
          title={pick(lang, "立即为当前项目内容创建一份快照（不修改项目文件）", "Create a snapshot of the current project content (does not modify the project file)")}
          data-testid="create-snapshot"
        >
          {pick(lang, "创建快照", "Create snapshot")}
        </button>
      </div>
      <div className="list modal-list">
        {snapshots.length === 0 ? <div className="empty">{pick(lang, "还没有快照。每次覆盖保存或恢复前都会自动生成一份。", "No snapshots yet. One is created on every overwrite save or restore.")}</div> : null}
        {snapshots.map((snap) => (
          <div key={snap.file} className="modal-row">
            <span className="mono">{snap.file}</span>
            <span className="muted">{new Date(snap.savedAt).toLocaleString()} · {Math.round(snap.bytes / 1024)} KB</span>
            <button
              type="button"
              className="btn btn-small push-right"
              onClick={async () => {
                const ok = window.confirm(pick(lang, `用快照 ${snap.file} 覆盖 studio/projects/${spec.id}.json 并重新打开？当前文件会先另存一份快照。`, `Restore ${snap.file} over studio/projects/${spec.id}.json?`));
                if (ok) {
                  await store.restoreSnapshot(snap.file);
                  onClose();
                }
              }}
            >
              {pick(lang, "恢复", "Restore")}
            </button>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const lang = useStudioSelector((state) => state.lang);
  const rows: [string, string, string][] = [
    ["Space", "播放 / 暂停", "Play / pause"],
    ["← / →", "逐帧（Shift: 10 帧）", "Step frame (Shift: 10)"],
    ["Home / End", "首帧 / 末帧", "First / last frame"],
    ["Ctrl/Cmd + Z", "撤销", "Undo"],
    ["Ctrl/Cmd + Shift + Z", "重做", "Redo"],
    ["Ctrl/Cmd + S", "保存", "Save"],
    ["Ctrl/Cmd + K", "命令面板", "Command palette"],
    ["Ctrl/Cmd + C / V", "复制 / 粘贴选中元素", "Copy / paste element"],
    ["Ctrl/Cmd + D", "复制选中元素", "Duplicate element"],
    ["Delete / Backspace", "删除选中动作或元素", "Delete action or element"],
    ["Alt + 方向键", "微调选中元素 1px（+Shift: 10px）", "Nudge element 1px (+Shift: 10)"],
    ["Esc", "关闭弹窗 / 退出专注预览", "Close dialog / exit focus mode"],
  ];
  return (
    <Modal title={pick(lang, "快捷键", "Keyboard shortcuts")} onClose={onClose} width={520}>
      <table className="shortcut-table">
        <tbody>
          {rows.map(([key, zh, en]) => (
            <tr key={key}>
              <td><kbd>{key}</kbd></td>
              <td>{pick(lang, zh, en)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">{pick(lang, "在输入框 / 文本域中编辑文字时，全局快捷键自动让位。", "Global shortcuts yield while typing in inputs.")}</p>
    </Modal>
  );
}

export function Dialogs({
  dialog,
  setDialog,
}: {
  dialog: DialogKind;
  setDialog: (kind: DialogKind) => void;
}) {
  if (!dialog) return null;
  const close = () => setDialog(null);
  if (dialog === "open") return <OpenDialog onClose={close} />;
  if (dialog === "new") return <NewDialog onClose={close} />;
  if (dialog === "saveAs") return <SaveAsDialog onClose={close} onOpenSnapshots={() => setDialog("snapshots")} />;
  if (dialog === "snapshots") return <SnapshotsDialog onClose={close} />;
  if (dialog === "shortcuts") return <ShortcutsDialog onClose={close} />;
  return null;
}
