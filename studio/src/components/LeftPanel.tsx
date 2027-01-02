import { useEffect, useMemo, useRef, useState } from "react";
import { pick } from "../i18n";
import { formatBytes } from "../model";
import { mediaUrl } from "../api";
import type { LeftTab } from "../store";
import { MOTION_PRESET_PROFILES } from "../store";
import { shallowEqual, useStudioSelector, useStudioStore } from "../useStudio";
import { ActionButton } from "./ActionButton";

export function LeftPanel() {
  const store = useStudioStore();
  const s = useStudioSelector(
    (state) => ({
      lang: state.lang,
      tab: state.leftTab,
      projects: state.projects,
      recent: state.recent,
      projectPath: state.projectPath,
      spec: state.spec,
      timeline: state.timeline,
      selection: state.selection,
      assets: state.assets,
      references: state.references,
      editorHidden: state.editorHidden,
      editorSolo: state.editorSolo,
      editorLocked: state.editorLocked,
    }),
    shallowEqual,
  );
  const lang = s.lang;
  const tabs: { id: LeftTab; zh: string; en: string; icon: string }[] = [
    { id: "projects", zh: "项目", en: "Projects", icon: "▤" },
    { id: "scenes", zh: "场景 / 图层", en: "Scenes / Layers", icon: "◈" },
    { id: "assets", zh: "素材", en: "Assets", icon: "◫" },
    { id: "presets", zh: "预设", en: "Presets", icon: "✦" },
  ];
  return (
    <aside className="panel left-panel" aria-label={pick(lang, "项目与资源", "Project & resources")}>
      <nav className="panel-tabs" role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={s.tab === tab.id}
            className={`panel-tab ${s.tab === tab.id ? "is-active" : ""}`}
            onClick={() => store.setLeftTab(tab.id)}
            title={pick(lang, tab.zh, tab.en)}
          >
            <span aria-hidden="true">{tab.icon}</span>
            <span>{pick(lang, tab.zh, tab.en)}</span>
          </button>
        ))}
      </nav>
      <div className="panel-body">
        {s.tab === "projects" && <ProjectsTab />}
        {s.tab === "scenes" && <ScenesTab />}
        {s.tab === "assets" && <AssetsTab />}
        {s.tab === "presets" && <PresetsTab />}
      </div>
    </aside>
  );
}

function ProjectsTab() {
  const store = useStudioStore();
  const lang = useStudioSelector((state) => state.lang);
  const projects = useStudioSelector((state) => state.projects);
  const recent = useStudioSelector((state) => state.recent);
  const currentPath = useStudioSelector((state) => state.projectPath);
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...projects].sort((a, b) => {
      const ra = recent.indexOf(a.path);
      const rb = recent.indexOf(b.path);
      if (ra !== rb) return (ra < 0 ? 999 : ra) - (rb < 0 ? 999 : rb);
      return a.path.localeCompare(b.path);
    });
    if (!q) return sorted;
    return sorted.filter((p) => `${p.id} ${p.path} ${p.topic} ${p.template}`.toLowerCase().includes(q));
  }, [projects, recent, query]);
  return (
    <div className="stack">
      <div className="row gap">
        <input
          className="input"
          placeholder={pick(lang, "搜索项目 id / 路径 / 模板…", "Search projects…")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={pick(lang, "搜索项目", "Search projects")}
        />
        <button type="button" className="btn btn-small" onClick={() => void store.refreshProjects()} title={pick(lang, "刷新项目列表", "Refresh project list")}>
          ⟳
        </button>
      </div>
      <div className="list">
        {filtered.map((project) => (
          <div
            key={project.path}
            className={`project-card ${currentPath === project.path ? "is-selected" : ""}`}
            data-testid="project-card"
            data-project-path={project.path}
            role="button"
            tabIndex={0}
            onClick={() => void store.openProject(project.path)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void store.openProject(project.path);
            }}
            title={project.path}
          >
            <div className="card-title-row">
              <span className="tag">{project.source === "example" ? pick(lang, "示例", "Example") : "Studio"}</span>
              <strong>{project.id}</strong>
              <span className="muted push-right">{project.template}</span>
            </div>
            <div className="card-sub">{project.topic}</div>
            <div className="card-meta">
              {project.width}×{project.height} · {project.fps}fps · {project.durationSec.toFixed(1)}s · {project.sceneCount} {pick(lang, "场景", "scenes")}
            </div>
            <div className="card-actions">
              <button
                type="button"
                className="btn btn-tiny"
                onClick={(e) => {
                  e.stopPropagation();
                  const newId = window.prompt(pick(lang, "新项目 id", "New project id"), `${project.id}-copy`);
                  if (newId) void store.duplicateProject(project.path, newId);
                }}
              >
                {pick(lang, "复制", "Duplicate")}
              </button>
            </div>
          </div>
        ))}
        {filtered.length === 0 ? <div className="empty">{pick(lang, "没有匹配的项目。", "No matching projects.")}</div> : null}
      </div>
    </div>
  );
}

function ScenesTab() {
  const store = useStudioStore();
  const lang = useStudioSelector((state) => state.lang);
  const spec = useStudioSelector((state) => state.spec);
  const timeline = useStudioSelector((state) => state.timeline);
  const selection = useStudioSelector((state) => state.selection);
  const editorHidden = useStudioSelector((state) => state.editorHidden);
  const editorSolo = useStudioSelector((state) => state.editorSolo);
  const editorLocked = useStudioSelector((state) => state.editorLocked);
  const specScene = spec?.scenes.find((sc) => sc.id === selection.sceneId) ?? null;
  const compiled = timeline?.scenes.find((sc) => sc.id === selection.sceneId) ?? null;
  if (!spec) return <div className="empty">{pick(lang, "请先打开一个项目。", "Open a project first.")}</div>;
  const locked = selection.elementId ? editorLocked.includes(selection.elementId) : false;
  const hiddenSet = new Set(editorHidden[selection.sceneId ?? ""] ?? []);
  const soloId = editorSolo[selection.sceneId ?? ""] ?? null;

  return (
    <div className="stack">
      <div className="row gap wrap">
        <button type="button" className="btn btn-small btn-primary" onClick={() => store.addScene()}>
          ＋ {pick(lang, "添加场景", "Add scene")}
        </button>
        <button type="button" className="btn btn-small" disabled={!selection.sceneId} onClick={() => selection.sceneId && store.duplicateScene(selection.sceneId)}>
          {pick(lang, "复制", "Duplicate")}
        </button>
        <button type="button" className="btn btn-small" disabled={!selection.sceneId} onClick={() => selection.sceneId && store.moveScene(selection.sceneId, -1)} title={pick(lang, "上移", "Move up")}>
          ↑
        </button>
        <button type="button" className="btn btn-small" disabled={!selection.sceneId} onClick={() => selection.sceneId && store.moveScene(selection.sceneId, 1)} title={pick(lang, "下移", "Move down")}>
          ↓
        </button>
        <button type="button" className="btn btn-small btn-danger" disabled={!selection.sceneId || spec.scenes.length <= 1} onClick={() => selection.sceneId && store.removeScene(selection.sceneId)}>
          {pick(lang, "删除", "Delete")}
        </button>
      </div>
      <div className="scene-list" role="list">
        {spec.scenes.map((scene, index) => {
          const range = timeline?.scenes.find((cs) => cs.id === scene.id)?.range;
          return (
            <div
              key={scene.id}
              role="listitem"
              className={`scene-row ${selection.sceneId === scene.id ? "is-selected" : ""}`}
              data-scene-id={scene.id}
              onClick={() => store.selectScene(scene.id, true)}
              title={`${scene.id} · ${scene.kind}`}
            >
              <span className="scene-index">{index + 1}</span>
              <span className="scene-info">
                <strong>{scene.id}</strong>
                <span className="muted">{scene.purpose}</span>
                <span className="muted mono">
                  {scene.durationFrames}f{range ? ` · [${range.start},${range.end})` : ""} · {scene.kind}
                </span>
              </span>
            </div>
          );
        })}
      </div>
      <div className="divider" />
      <div className="row between">
        <strong className="section-title">{pick(lang, "图层 / 对象", "Layers / Objects")}</strong>
        <span className="muted">{specScene ? `${specScene.elements.length}` : "—"}</span>
      </div>
      {specScene ? (
        <>
          <div className="row gap wrap">
            <ActionButton small kind="text" />
            <ActionButton small kind="node" />
            <ActionButton small kind="shape" />
            <ActionButton small kind="annotation" />
            <ActionButton small kind="image" />
          </div>
          <div className="layer-tree" role="tree" aria-label={pick(lang, "图层树", "Layer tree")}>
            {[...specScene.elements]
              .sort((a, b) => b.layer - a.layer)
              .map((element) => {
                const visibleInCompiled = compiled?.focusRanges.some((r) => r.elementId === element.id);
                const title = elementDisplayName(element);
                const isSelected = selection.elementId === element.id;
                return (
                  <div
                    key={element.id}
                    role="treeitem"
                    aria-selected={isSelected}
                    className={`layer-row ${isSelected ? "is-selected" : ""} ${hiddenSet.has(element.id) ? "is-hidden-editor" : ""}`}
                    data-element-id={element.id}
                    onClick={() => store.selectElement(element.id)}
                    title={`${element.id} · ${element.type} · layer ${element.layer}${visibleInCompiled ? "" : " · (成品中始终隐藏)"}`}
                  >
                    <span className={`layer-icons ${isSelected ? "show" : ""}`}>
                      <button
                        type="button"
                        className={`mini-btn ${hiddenSet.has(element.id) ? "is-on" : ""}`}
                        title={pick(lang, "编辑预览隐藏（不影响成品）", "Hide in editor preview (not in render)")}
                        aria-label="toggle editor visibility"
                        onClick={(e) => {
                          e.stopPropagation();
                          store.toggleEditorHidden(element.id);
                        }}
                      >
                        {hiddenSet.has(element.id) ? "◌" : "◉"}
                      </button>
                      <button
                        type="button"
                        className={`mini-btn ${soloId === element.id ? "is-on" : ""}`}
                        title={pick(lang, "Solo：只预览该元素", "Solo preview")}
                        aria-label="solo"
                        onClick={(e) => {
                          e.stopPropagation();
                          store.toggleSolo(element.id);
                        }}
                      >
                        ◎
                      </button>
                      <button
                        type="button"
                        className={`mini-btn ${editorLocked.includes(element.id) ? "is-on" : ""}`}
                        title={pick(lang, "锁定编辑", "Lock editing")}
                        aria-label="lock"
                        onClick={(e) => {
                          e.stopPropagation();
                          store.toggleLock(element.id);
                        }}
                      >
                        {editorLocked.includes(element.id) ? "🔒" : "🔓"}
                      </button>
                    </span>
                    <span className="layer-type" aria-hidden="true">
                      {element.type[0]?.toUpperCase()}
                    </span>
                    <span className="layer-main">
                      <span className="layer-name">{title}</span>
                      <span className="layer-id">
                        {element.id} · L{element.layer}
                        {element.bleed ? " · bleed" : ""}
                      </span>
                    </span>
                  </div>
                );
              })}
          </div>
          {selection.elementId ? (
            <div className="row gap wrap">
              <button type="button" className="btn btn-small" onClick={() => store.moveElementLayer(selection.elementId as string, 1)} title={pick(lang, "上移一层", "Layer up")}>
                ↑ {pick(lang, "层", "Layer")}
              </button>
              <button type="button" className="btn btn-small" onClick={() => store.moveElementLayer(selection.elementId as string, -1)} title={pick(lang, "下移一层", "Layer down")}>
                ↓ {pick(lang, "层", "Layer")}
              </button>
              <button type="button" className="btn btn-small" disabled={locked} onClick={() => store.duplicateElement(selection.elementId as string)}>
                {pick(lang, "复制", "Duplicate")}
              </button>
              <button type="button" className="btn btn-small btn-danger" disabled={locked} onClick={() => store.removeElement(selection.elementId as string)}>
                {pick(lang, "删除", "Delete")}
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="empty">{pick(lang, "选择或添加一个场景。", "Select or add a scene.")}</div>
      )}
    </div>
  );
}

function AssetsTab() {
  const store = useStudioStore();
  const lang = useStudioSelector((state) => state.lang);
  const assets = useStudioSelector((state) => state.assets);
  const references = useStudioSelector((state) => state.references);
  const spec = useStudioSelector((state) => state.spec);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<string>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const replaceRef = useRef<HTMLInputElement | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<string | null>(null);
  const filtered = assets.filter((asset) => {
    if (kind !== "all" && asset.kind !== kind) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${asset.name} ${asset.path} ${asset.kind}`.toLowerCase().includes(q);
  });
  const current = assets.find((asset) => asset.path === selected) ?? null;
  const declaredPaths = new Set((spec?.assets ?? []).map((a) => a.localPath));
  return (
    <div className="stack">
      <div className="row gap">
        <input
          className="input"
          placeholder={pick(lang, "搜索素材…", "Search assets…")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={pick(lang, "搜索素材", "Search assets")}
        />
        <select className="input select narrow" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Asset kind">
          <option value="all">{pick(lang, "全部", "All")}</option>
          <option value="image">{pick(lang, "图片", "Image")}</option>
          <option value="audio">{pick(lang, "音频", "Audio")}</option>
          <option value="video">Video</option>
          <option value="font">Font</option>
          <option value="data">Data</option>
          <option value="caption">Caption</option>
        </select>
        <button type="button" className="btn btn-small btn-primary" onClick={() => fileRef.current?.click()} title={pick(lang, "导入本地素材到 public/assets/uploads", "Import local asset to public/assets/uploads")}>
          ⭱
        </button>
        <input
          ref={fileRef}
          type="file"
          hidden
          accept=".png,.jpg,.jpeg,.svg,.webp,.gif,.mp3,.wav,.m4a,.ogg,.mp4,.webm,.json,.srt,.vtt"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (file.name.toLowerCase().endsWith(".svg")) {
              const ok = await store.importSvgAsset(file);
              if (ok) setSelected("");
              return;
            }
            const record = await store.uploadAsset(file);
            if (record) setSelected(record.path);
          }}
        />
      </div>
      <div className="asset-list">
        {filtered.map((asset) => {
          const refs = references[asset.path] ?? [];
          return (
            <button
              key={asset.path}
              type="button"
              className={`asset-row ${selected === asset.path ? "is-selected" : ""}`}
              onClick={() => setSelected(asset.path)}
              title={`${asset.path} · ${pick(lang, "可拖到画布（图片）或时间轴（音频）", "Drag to canvas (image) or timeline (audio)")}`}
              draggable
              onDragStart={(e) => {
                setSelected(asset.path);
                e.dataTransfer.setData("application/x-techshort-asset", asset.path);
                e.dataTransfer.setData("text/plain", asset.path);
                e.dataTransfer.effectAllowed = "copy";
              }}
            >
              <span className={`asset-kind asset-kind-${asset.kind}`}>{asset.kind.slice(0, 2).toUpperCase()}</span>
              <span className="asset-info">
                <span className="asset-name">{asset.name}</span>
                <span className="muted">
                  {formatBytes(asset.bytes)}
                  {typeof asset.meta.durationSec === "number" && asset.meta.durationSec ? ` · ${Number(asset.meta.durationSec).toFixed(2)}s` : ""}
                  {typeof asset.meta.width === "number" && asset.meta.width ? ` · ${asset.meta.width}×${asset.meta.height}` : ""}
                  {refs.length > 0 ? ` · ${refs.length} 项目引用` : ""}
                </span>
              </span>
            </button>
          );
        })}
        {filtered.length === 0 ? <div className="empty">{pick(lang, "没有匹配的素材。", "No assets match.")}</div> : null}
      </div>
      {current ? (
        <div className="asset-detail">
          <div className="asset-preview">
            {current.kind === "image" ? <img src={mediaUrl(current.path)} alt={current.name} /> : null}
            {current.kind === "audio" ? <audio controls src={mediaUrl(current.path)} /> : null}
            {current.kind === "video" ? <video controls src={mediaUrl(current.path)} /> : null}
            {current.kind !== "image" && current.kind !== "audio" && current.kind !== "video" ? (
              <div className="muted mono asset-path">{current.path}</div>
            ) : null}
          </div>
          <div className="asset-meta">
            <div className="mono break">{current.path}</div>
            <div className="muted">{current.mime} · {formatBytes(current.bytes)}</div>
            <div className="muted">
              {pick(lang, "引用项目", "Referenced by")}: {(references[current.path] ?? []).join(", ") || pick(lang, "（未引用）", "(none)")}
            </div>
          </div>
          <div className="row gap wrap">
            {current.kind === "image" ? (
              <button type="button" className="btn btn-small" disabled={!spec} onClick={() => store.addElement("image")}>
                {pick(lang, "插入为图片元素", "Insert as image")}
              </button>
            ) : null}
            {current.kind === "audio" ? (
              <>
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={!spec}
                  onClick={() => {
                    if (!spec) return;
                    store.updateSpec((draft) => {
                      draft.music = { assetId: (draft.assets.find((a) => a.localPath === current.path)?.id ?? ""), volume: 0.4, duckTo: 0.12 };
                    });
                    if (!spec.assets.some((a) => a.localPath === current.path)) {
                      store.addAssetToProject(current);
                    }
                  }}
                >
                  {pick(lang, "设为背景音乐", "Use as music")}
                </button>
                <button type="button" className="btn btn-small" disabled={!spec} onClick={() => store.addAction("audio")}>
                  {pick(lang, "加音效（当前帧）", "Add SFX at playhead")}
                </button>
              </>
            ) : null}
            <button
              type="button"
              className="btn btn-small"
              disabled={!spec || declaredPaths.has(current.path)}
              onClick={() => store.addAssetToProject(current)}
            >
              {pick(lang, "登记到项目 assets", "Register in project assets")}
            </button>
            <button
              type="button"
              className="btn btn-small"
              onClick={() => {
                setReplaceTarget(current.path);
                replaceRef.current?.click();
              }}
            >
              {pick(lang, "替换文件…", "Replace file…")}
            </button>
            <input
              ref={replaceRef}
              type="file"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file || !replaceTarget) return;
                const ok = window.confirm(pick(lang, `将用 ${file.name} 覆盖 ${replaceTarget}？同名的其他引用也会使用新文件。`, `Overwrite ${replaceTarget} with ${file.name}?`));
                if (!ok) return;
                await store.uploadAsset(file, true);
                void replaceTarget;
              }}
            />
          </div>
        </div>
      ) : null}
      <p className="hint-text">
        {pick(lang, "素材只新增或显式替换，不提供物理删除；引用关系来自 examples/ 与 studio/projects/ 的 assets 声明。", "Assets are only added or explicitly replaced; references come from assets declared in examples/ and studio/projects/.")}
      </p>
    </div>
  );
}

function PresetsTab() {
  const store = useStudioStore();
  const lang = useStudioSelector((state) => state.lang);
  const selection = useStudioSelector((state) => state.selection);
  const spec = useStudioSelector((state) => state.spec);
  const previewLabel = useStudioSelector((state) => state.previewLabel);
  const [presetKind, setPresetKind] = useState<"rise" | "overshoot" | "exit">("rise");
  const [presetDuration, setPresetDuration] = useState(26);
  const [presetDelay, setPresetDelay] = useState(0);
  const [presetFrom, setPresetFrom] = useState(0);
  const [presetTo, setPresetTo] = useState(1);
  const [presetEasing, setPresetEasing] = useState<"linear" | "easeInOut" | "easeOut">("easeInOut");
  const [presetBezier, setPresetBezier] = useState("");
  const [presetOvershoot, setPresetOvershoot] = useState(0.12);
  useEffect(() => {
    const profile = MOTION_PRESET_PROFILES[presetKind];
    setPresetDuration(profile.durationFrames);
    setPresetDelay(profile.delayFrames);
    setPresetFrom(profile.tracks[0]?.from ?? 0);
    setPresetTo(profile.tracks[0]?.to ?? 1);
    setPresetEasing("easeInOut");
    setPresetBezier("");
    setPresetOvershoot(0.12);
  }, [presetKind]);
  const presetOverrides = () => {
    let bezier: [number, number, number, number] | undefined;
    if (presetBezier.trim()) {
      const parts = presetBezier.split(/[,\s]+/).map(Number);
      if (parts.length === 4 && parts.every(Number.isFinite) && parts[0]! >= 0 && parts[0]! <= 1 && parts[2]! >= 0 && parts[2]! <= 1) {
        bezier = [parts[0]!, parts[1]!, parts[2]!, parts[3]!];
      }
    }
    return {
      durationFrames: Math.max(2, Math.round(presetDuration)),
      delayFrames: Math.max(0, Math.round(presetDelay)),
      from: presetFrom,
      to: presetTo,
      easing: presetEasing,
      overshoot: presetOvershoot,
      ...(bezier ? { bezier } : {}),
    };
  };
  useEffect(() => {
    if (!motionNodeId || previewLabel?.startsWith("preset:") !== true) return;
    store.previewMotionPreset(presetKind, motionNodeId, presetOverrides());
  }, [presetDuration, presetDelay, presetFrom, presetTo, presetEasing, presetBezier, presetOvershoot, presetKind, previewLabel]);
  const motionNodeId = (() => {
    const nodeId = selection.svgNodeId;
    if (!nodeId) return null;
    const element = spec?.scenes
      .find((scene) => scene.id === selection.sceneId)
      ?.elements.find((item) => item.id === selection.elementId);
    return element?.type === "svg" ? nodeId : null;
  })();
  const langPick = (zh: string, en: string) => pick(lang, zh, en);
  const animationPresets: { kind: import("../../../src/schema/actions").Action["kind"]; zh: string; en: string; descZh: string; descEn: string }[] = [
    { kind: "enter", zh: "淡入", en: "Enter (fade in)", descZh: "10 帧淡入", descEn: "10-frame fade in" },
    { kind: "exit", zh: "淡出", en: "Exit (fade out)", descZh: "10 帧淡出", descEn: "10-frame fade out" },
    { kind: "focus", zh: "聚焦", en: "Focus", descZh: "把焦点切到该元素（active）", descEn: "Move active focus to this element" },
    { kind: "state", zh: "状态切换", en: "State change", descZh: "node/ui 状态从当前值切到「更新」", descEn: "Switch node/ui state to 更新" },
    { kind: "move", zh: "位移", en: "Move", descZh: "向下移动 40px（24 帧）", descEn: "Move down 40px over 24 frames" },
    { kind: "camera", zh: "镜头推进", en: "Camera push-in", descZh: "24 帧推近目标（detail）", descEn: "24-frame detail shot on selection" },
  ];
  return (
    <div className="stack">
      <div className="section-title">{langPick("动画预设（作用于选中元素）", "Animation presets (selected element)")}</div>
      {!selection.elementId ? <div className="hint-text">{langPick("先在画布、图层或时间轴里选中一个元素。", "Select an element on the canvas, layers or timeline first.")}</div> : null}
      <div className="preset-grid">
        {animationPresets.map((preset) => (
          <button
            key={preset.kind}
            type="button"
            className="preset-card"
            disabled={preset.kind !== "camera" && preset.kind !== "focus" && !selection.elementId}
            onClick={() => store.addAction(preset.kind)}
            title={langPick(preset.descZh, preset.descEn)}
          >
            <strong>{langPick(preset.zh, preset.en)}</strong>
            <span>{langPick(preset.descZh, preset.descEn)}</span>
          </button>
        ))}
      </div>
      <div className="divider" />
      <div className="section-title">{langPick("运动预设（作用于选中 SVG 节点）", "Motion presets (selected SVG node)")}</div>
      {!motionNodeId ? <div className="hint-text">{langPick("先选中一个 SVG 元素，并在画布或时间轴里选中它的节点。", "Select an SVG element and one of its nodes on the canvas or timeline.")}</div> : null}
      <div className="preset-grid">
        {(["rise", "overshoot", "exit"] as const).map((kind) => {
          const profile = MOTION_PRESET_PROFILES[kind];
          return (
            <button
              key={kind}
              type="button"
              className="preset-card"
              data-testid={`motion-preset-${kind}`}
              disabled={!motionNodeId}
              onClick={() => {
                if (motionNodeId) store.applyMotionPreset(kind, motionNodeId);
              }}
              title={langPick(
                `${profile.durationFrames} 帧；应用后生成可编辑关键帧（${profile.tracks.map((track) => track.property).join(" / ")}）`,
                `${profile.durationFrames} frames; emits editable keyframes (${profile.tracks.map((track) => track.property).join(" / ")})`,
              )}
            >
              <strong>{langPick(profile.nameZh, profile.nameEn)}</strong>
              <span>{profile.durationFrames}f · {profile.tracks.map((track) => track.property).join(" / ")}</span>
            </button>
          );
        })}
      </div>
      <div className="stack" data-testid="motion-preset-params" style={{ marginTop: 8 }}>
        <div className="section-title">{langPick("运动预设参数（可编辑 / 实时预览）", "Motion preset parameters (editable / live preview)")}</div>
        <label className="field">
          <span className="field-label">{langPick("预设", "Preset")}</span>
          <select className="input select" data-testid="motion-preset-kind" value={presetKind} onChange={(e) => setPresetKind(e.target.value as "rise" | "overshoot" | "exit")}>
            <option value="rise">{langPick("入场跃起", "Rise in")}</option>
            <option value="overshoot">{langPick("强调回弹", "Impact overshoot")}</option>
            <option value="exit">{langPick("退场收束", "Exit")}</option>
          </select>
        </label>
        <div className="field-grid">
          <label className="field">
            <span className="field-label">{langPick("时长 (帧)", "Duration (f)")}</span>
            <input className="input" data-testid="motion-preset-duration" type="number" min={2} max={180} value={presetDuration} onChange={(e) => setPresetDuration(Number(e.target.value) || 2)} />
          </label>
          <label className="field">
            <span className="field-label">{langPick("延迟 (帧)", "Delay (f)")}</span>
            <input className="input" data-testid="motion-preset-delay" type="number" min={0} max={180} value={presetDelay} onChange={(e) => setPresetDelay(Math.max(0, Number(e.target.value) || 0))} />
          </label>
          <label className="field">
            <span className="field-label">{langPick("起始值", "From")}</span>
            <input className="input" data-testid="motion-preset-from" type="number" step={0.01} value={presetFrom} onChange={(e) => setPresetFrom(Number(e.target.value) || 0)} />
          </label>
          <label className="field">
            <span className="field-label">{langPick("结束值", "To")}</span>
            <input className="input" data-testid="motion-preset-to" type="number" step={0.01} value={presetTo} onChange={(e) => setPresetTo(Number(e.target.value) || 0)} />
          </label>
          <label className="field">
            <span className="field-label">{langPick("缓动", "Easing")}</span>
            <select className="input select" data-testid="motion-preset-easing" value={presetEasing} onChange={(e) => setPresetEasing(e.target.value as "linear" | "easeInOut" | "easeOut")}>
              <option value="easeInOut">easeInOut</option>
              <option value="easeOut">easeOut</option>
              <option value="linear">linear</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">{langPick("回弹量", "Overshoot")}</span>
            <input className="input" data-testid="motion-preset-overshoot-value" type="number" step={0.01} value={presetOvershoot} onChange={(e) => setPresetOvershoot(Number(e.target.value) || 0)} />
          </label>
        </div>
        <label className="field">
          <span className="field-label">{langPick("自定义贝塞尔 (x1,y1,x2,y2，可空)", "Custom bezier (x1,y1,x2,y2, optional)")}</span>
          <input className="input mono" data-testid="motion-preset-bezier" value={presetBezier} placeholder="0.16, 1, 0.3, 1" onChange={(e) => setPresetBezier(e.target.value)} />
        </label>
        <div className="row gap wrap">
          <button
            type="button"
            className="btn btn-small"
            data-testid="motion-preset-preview"
            disabled={!motionNodeId}
            onClick={() => {
              if (motionNodeId) store.previewMotionPreset(presetKind, motionNodeId, presetOverrides());
            }}
          >
            👁 {langPick("实时预览", "Live preview")}
          </button>
          <button
            type="button"
            className="btn btn-small btn-primary"
            data-testid="motion-preset-apply-params"
            disabled={!motionNodeId}
            onClick={() => {
              if (motionNodeId) store.applyMotionPreset(presetKind, motionNodeId, presetOverrides());
            }}
          >
            ✦ {langPick("应用参数", "Apply parameters")}
          </button>
        </div>
      </div>
      <div className="divider" />
      <div className="section-title">{langPick("添加场景（模板）", "Add scene (templates)")}</div>
      <div className="preset-grid">
        {(["mechanism", "comparison", "code", "product", "data"] as const).map((kind) => {
          const names: Record<string, [string, string]> = {
            mechanism: ["机制型", "Mechanism"],
            comparison: ["对比型", "Comparison"],
            code: ["代码型", "Code"],
            product: ["产品型", "Product"],
            data: ["数据型", "Data"],
          };
          return (
            <button
              key={kind}
              type="button"
              className="preset-card"
              disabled={!store.state.spec}
              onClick={() => {
                store.updateSpec((draft) => {
                  const scene = createSceneFor(kind, draft.scenes.map((s) => s.id), draft.scenes.length);
                  draft.scenes.push(scene);
                });
              }}
              title={langPick(`向当前项目追加一个 ${kind} 场景（可用「添加场景」体验；模板结构由 templateRules 校验）`, `Append a ${kind} scene`)}
            >
              <strong>{langPick(names[kind]![0], names[kind]![1])}</strong>
              <span>{kind}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

import { createScene as createSceneFor } from "../model";
import type { SceneElement } from "../../../src/schema/elements";

function elementDisplayName(element: SceneElement): string {
  switch (element.type) {
    case "text":
      return element.content.slice(0, 20) || element.id;
    case "node":
    case "ui":
    case "panel":
      return element.title || element.id;
    case "chart":
      return `${element.unit} 图表`;
    case "image":
      return element.alt || element.assetId || element.id;
    case "annotation":
      return `${element.label} → ${element.targetId}`;
    case "shape":
      return element.shape;
    case "flow":
      return `${element.edges.length} 条边`;
    case "code":
      return element.filename || element.id;
    case "compare":
      return `${element.optionA.label} vs ${element.optionB.label}`;
    default:
      return (element as { id: string }).id;
  }
}
