import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import { actionHasDuration, actionLabel, actionTargetId, formatJsonForEditor, TEMPLATES } from "../model";
import { pick } from "../i18n";
import { THEME_IDS, type BezierPoints, type ThemeId } from "../../../src/schema/common";
import { useStudioSelector, useStudioStore } from "../useStudio";
import type { ElementType, SceneElement } from "../../../src/schema/elements";
import type { Action } from "../../../src/schema/actions";
import type { SvgNode } from "../../../src/schema/svg";
import type { Diagnostic } from "../../../src/schema/diagnostics";
import type { RightTab } from "../store";
import { toSrt } from "../../../src/prepare/srt";
import { easeBezier } from "../../../src/compiler/bezier";
import { bindingGraph } from "../../../src/compiler/bindings";
import type { ParameterBinding } from "../../../src/schema/bindings";
import { CheckboxField, Field, JsonField, NumberField, SelectField, TextField } from "./fields";
import { SvgInspector } from "./SvgInspector";

const TONES = ["neutral", "accent", "success", "error", "warning", "muted"] as const;
const LANGUAGE_LABELS: Record<string, string> = { zh: "中文", en: "English" };

function svgNodeOptions(nodes: SvgNode[]): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [];
  const visit = (items: SvgNode[], depth: number) => {
    for (const node of items) {
      options.push({ value: node.id, label: `${"— ".repeat(depth)}${node.id} (${node.type})` });
      if (node.children.length > 0) visit(node.children, depth + 1);
    }
  };
  visit(nodes, 0);
  return options;
}

function FollowZoomStagesEditor({
  stages,
  onChange,
}: {
  stages: { atFrame: number; zoom: number; easing?: "linear" | "easeInOut" | "easeOut" }[];
  onChange: (next: { atFrame: number; zoom: number; easing?: "linear" | "easeInOut" | "easeOut" }[]) => void;
}) {
  return (
    <div className="stack follow-stages">
      {stages.map((stage, index) => (
        <div className="field-grid follow-stage-row" key={`stage-${index}`}>
          <NumberField label="stage frame" value={stage.atFrame} min={0} max={100000} onCommit={(v) => onChange(stages.map((item, i) => (i === index ? { ...item, atFrame: Math.round(v) } : item)))} />
          <NumberField label="stage zoom" value={stage.zoom} min={1} max={3} step={0.05} onCommit={(v) => onChange(stages.map((item, i) => (i === index ? { ...item, zoom: Math.round(v * 100) / 100 } : item)))} />
          <SelectField
            label="stage easing"
            value={stage.easing ?? "easeInOut"}
            options={[
              { value: "easeInOut", label: "easeInOut" },
              { value: "easeOut", label: "easeOut" },
              { value: "linear", label: "linear" },
            ]}
            onCommit={(v) => onChange(stages.map((item, i) => (i === index ? { ...item, easing: v as "linear" | "easeInOut" | "easeOut" } : item)))}
          />
          <button type="button" className="btn btn-tiny" onClick={() => onChange(stages.filter((_item, i) => i !== index))}>remove</button>
        </div>
      ))}
      {stages.length < 8 ? (
        <button type="button" className="btn btn-small" onClick={() => onChange([...stages, { atFrame: 0, zoom: 1.5, easing: "easeInOut" }])}>
          + zoom stage
        </button>
      ) : null}
    </div>
  );
}

export function Inspector() {
  const store = useStudioStore();
  const s = useStudioSelector((state) => ({
    lang: state.lang,
    rightTab: state.rightTab,
    spec: state.spec,
    timeline: state.timeline,
    selection: state.selection,
    assets: state.assets,
    compileDiagnostics: state.compileDiagnostics,
    schemaDiagnostics: state.schemaDiagnostics,
    lint: state.lint,
    missingAssets: state.missingAssets,
    projectPath: state.projectPath,
    editorLocked: state.editorLocked,
    lastSavedAt: state.lastSavedAt,
  }));
  const lang = s.lang;
  const tabs: { id: RightTab; zh: string; en: string }[] = [
    { id: "props", zh: "属性", en: "Props" },
    { id: "json", zh: "JSON", en: "JSON" },
    { id: "bindings", zh: "绑定", en: "Bindings" },
    { id: "diagnostics", zh: "诊断", en: "Diagnostics" },
  ];
  const diagnosticCount =
    s.compileDiagnostics.length + s.lint.diagnostics.length + s.schemaDiagnostics.length + s.missingAssets.length;
  return (
    <aside className="panel right-panel" aria-label={pick(lang, "属性检查器", "Inspector")}>
      <nav className="panel-tabs" role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={s.rightTab === tab.id}
            className={`panel-tab ${s.rightTab === tab.id ? "is-active" : ""}`}
            onClick={() => store.setRightTab(tab.id)}
          >
            {pick(lang, tab.zh, tab.en)}
            {tab.id === "diagnostics" && diagnosticCount > 0 ? <span className="count-pill">{diagnosticCount}</span> : null}
          </button>
        ))}
      </nav>
      <div className="panel-body">
        {!s.spec ? (
          <div className="empty">{pick(lang, "打开项目后在这里编辑属性。", "Open a project to edit properties here.")}</div>
        ) : s.rightTab === "props" ? (
          <PropsTab />
        ) : s.rightTab === "json" ? (
          <JsonTab />
        ) : s.rightTab === "bindings" ? (
          <BindingsTab />
        ) : (
          <DiagnosticsTab />
        )}
      </div>
    </aside>
  );
}

function PropsTab() {
  const store = useStudioStore();
  const lang = useStudioSelector((state) => state.lang);
  const spec = useStudioSelector((state) => state.spec);
  const timeline = useStudioSelector((state) => state.timeline);
  const selection = useStudioSelector((state) => state.selection);
  const specScene = spec?.scenes.find((sc) => sc.id === selection.sceneId) ?? null;
  const element = specScene?.elements.find((e) => e.id === selection.elementId) ?? null;
  const action = selection.actionId ? specScene?.actions.find((a) => a.id === selection.actionId) ?? null : null;
  const narration = spec && selection.narrationId ? spec.narration.find((item) => item.id === selection.narrationId) ?? null : null;
  const music = spec?.music && selection.musicSelected ? spec.music : null;
  if (!spec) return null;

  const updateSpec = (recipe: (draft: import("../../../src/schema/spec").VideoSpec) => void) => store.updateSpec(recipe);
  const updateScene = (recipe: (scene: import("../../../src/schema/scene").SceneSpec) => void) => {
    const sceneId = selection.sceneId;
    const current = store.state.spec?.scenes.find((sc) => sc.id === sceneId);
    if (!sceneId || !current) return;
    const draft = structuredClone(current) as import("../../../src/schema/scene").SceneSpec;
    const before = JSON.stringify(draft);
    recipe(draft);
    if (JSON.stringify(draft) === before) return;
    const patch: Record<string, unknown> = { ...(draft as unknown as Record<string, unknown>) };
    delete patch.id;
    store.executeCommand({ type: "updateScene", sceneId, patch });
  };
  const updateElement = (recipe: (el: SceneElement) => void) => {
    if (!selection.elementId) return;
    if (store.state.trackLocks.objects) {
      store.toast("warn", pick(lang, "元素轨道已锁定，属性编辑被阻止。", "Objects track is locked; property edits are blocked."));
      return;
    }
    if (store.state.editorLocked.includes(selection.elementId)) {
      store.toast("warn", pick(lang, "元素已锁定，解锁后才能编辑。", "Element is locked; unlock it before editing."));
      return;
    }
    const sceneId = selection.sceneId;
    const current = store.state.spec?.scenes.find((sc) => sc.id === sceneId)?.elements.find((el) => el.id === selection.elementId);
    if (!sceneId || !current) return;
    const draft = structuredClone(current) as SceneElement;
    const before = JSON.stringify(draft);
    recipe(draft);
    if (JSON.stringify(draft) === before) return;
    const patch: Record<string, unknown> = { ...(draft as unknown as Record<string, unknown>) };
    delete patch.id;
    delete patch.type;
    store.executeCommand({ type: "updateElement", sceneId, elementId: current.id, patch });
  };
  const updateAction = (actionId: string, recipe: (a: Action) => void) => {
    const sceneId = selection.sceneId;
    const currentScene = store.state.spec?.scenes.find((sc) => sc.id === sceneId);
    const target = currentScene?.actions.find((item) => item.id === actionId);
    if (!sceneId || !currentScene || !target) return;
    const track = target.kind === "camera" ? "camera" : target.kind === "caption" ? "captions" : target.kind === "audio" ? "audio" : "actions";
    if (store.state.trackLocks.actions || store.state.trackLocks[track]) {
      store.toast("warn", pick(lang, `轨道 ${track} 已锁定，动作编辑被阻止。`, `Track ${track} is locked; action edits are blocked.`));
      return;
    }
    const draft = structuredClone(target) as Action;
    const before = JSON.stringify(draft);
    recipe(draft);
    if (JSON.stringify(draft) === before) return;
    const patch: Record<string, unknown> = { ...(draft as unknown as Record<string, unknown>) };
    delete patch.id;
    delete patch.kind;
    store.executeCommand({ type: "updateAction", sceneId, actionId, patch });
  };

  return (
    <div className="stack inspector">
      {narration ? (
        <div className="inspector-head">
          <div>
            <div className="eyebrow">{pick(lang, "旁白 / 字幕条目", "Narration entry")}</div>
            <strong>{narration.id}</strong>
            <span className="type-chip">{pick(lang, "narration", "narration")}</span>
          </div>
          <button type="button" className="btn btn-tiny" onClick={() => store.clearSelection()}>
            {pick(lang, "取消", "Clear")}
          </button>
        </div>
      ) : null}
      {narration ? (
        <div className="field-grid">
          <NumberField
            label={pick(lang, "起点 (ms)", "Start (ms)")}
            value={Math.round(narration.startMs)}
            min={0}
            step={1}
            onCommit={(v) => store.updateNarration(narration.id, { startMs: v })}
          />
          <NumberField
            label={pick(lang, "终点 (ms)", "End (ms)")}
            value={Math.round(narration.endMs)}
            min={1}
            step={1}
            onCommit={(v) => store.updateNarration(narration.id, { endMs: v })}
          />
          <TextField
            label={pick(lang, "旁白文本（字幕同步）", "Narration text (caption syncs)")}
            value={narration.text}
            multiline
            hint={pick(lang, "提交后字幕、旁白音频与 JSON 同步", "Caption, voice timing and JSON stay in sync")}
            onCommit={(v) => store.updateNarration(narration.id, { text: v })}
          />
          {narration.audioAssetId ? (
            <NumberField
              label={pick(lang, "源入点 (帧)", "Source in (frames)")}
              value={narration.sourceInFrame ?? 0}
              min={0}
              max={999999}
              hint={pick(lang, "左裁剪同步推进源入点，不修改音频文件", "Left trim advances the source in-point; the asset is untouched")}
              onCommit={(v) => store.updateNarration(narration.id, { sourceInFrame: Math.round(v) })}
            />
          ) : null}
        </div>
      ) : null}
      {music ? (
        <div className="inspector-head">
          <div>
            <div className="eyebrow">{pick(lang, "背景音乐", "Background music")}</div>
            <strong>{music.assetId}</strong>
            <span className="type-chip">{pick(lang, "music", "music")}</span>
          </div>
          <button type="button" className="btn btn-tiny" onClick={() => store.clearSelection()}>
            {pick(lang, "取消", "Clear")}
          </button>
        </div>
      ) : null}
      {music ? (
        <div className="field-grid">
          <NumberField
            label={pick(lang, "音乐起点 (帧)", "Music start (frames)")}
            value={music.startFrame ?? 0}
            min={0}
            max={Math.max(0, (timeline?.durationInFrames ?? 1) - 1)}
            onCommit={(v) => store.updateMusic({ startFrame: Math.round(v) })}
          />
          <NumberField
            label={pick(lang, "音乐时长 (帧)", "Music duration (frames)")}
            value={music.durationFrames ?? (timeline?.durationInFrames ?? 1) - (music.startFrame ?? 0)}
            min={1}
            max={timeline?.durationInFrames ?? 1}
            onCommit={(v) => store.updateMusic({ durationFrames: Math.round(v) })}
          />
          <NumberField
            label={pick(lang, "源入点 (帧)", "Source in (frames)")}
            value={music.sourceInFrame ?? 0}
            min={0}
            max={999999}
            hint={pick(lang, "左裁剪同步推进源入点，不修改音乐文件", "Left trim advances the source in-point; the asset is untouched")}
            onCommit={(v) => store.updateMusic({ sourceInFrame: Math.round(v) })}
          />
          <NumberField
            label="Volume"
            value={music.volume}
            min={0}
            max={1}
            step={0.05}
            onCommit={(v) => store.updateMusic({ volume: v })}
          />
          <NumberField
            label="Duck to"
            value={music.duckTo}
            min={0}
            max={1}
            step={0.05}
            onCommit={(v) => store.updateMusic({ duckTo: v })}
          />
        </div>
      ) : null}
      {action ? (
        <ActionEditor
          key={action.id}
          action={action}
          scene={specScene}
          onChange={(recipe) => updateAction(action.id, recipe)}
          onRemove={() => store.removeAction(action.id)}
          onClose={() => store.selectAction(null)}
          lang={lang}
        />
      ) : null}

      {element ? (
        <>
          <div className="inspector-head">
            <div>
              <div className="eyebrow">{pick(lang, "选中元素", "Selected element")}</div>
              <strong>{element.id}</strong>
              <span className="type-chip">{element.type}</span>
            </div>
            <div className="row gap">
              <button
                type="button"
                className={`btn btn-small ${store.state.editorLocked.includes(element.id) ? "btn-warn" : ""}`}
                onClick={() => store.toggleLock(element.id)}
                title={pick(lang, "锁定后画布拖拽/删除被禁用", "Lock disables canvas drag/delete")}
              >
                {store.state.editorLocked.includes(element.id) ? pick(lang, "已锁定", "Locked") : pick(lang, "锁定", "Lock")}
              </button>
              <button
                type="button"
                className="btn btn-small"
                disabled={store.state.editorLocked.includes(element.id)}
                onClick={() => store.duplicateElement(element.id)}
              >
                {pick(lang, "复制", "Duplicate")}
              </button>
              <button
                type="button"
                className="btn btn-small btn-danger"
                disabled={store.state.editorLocked.includes(element.id)}
                onClick={() => store.removeElement(element.id)}
              >
                {pick(lang, "删除", "Delete")}
              </button>
            </div>
          </div>
          <div className="field-grid">
            <NumberField
              label={pick(lang, "X", "X")}
              value={Math.round(element.rect.x)}
              min={0}
              max={spec.output.width}
              suffix="px"
              onCommit={(v) => updateElement((el) => { el.rect.x = v; })}
            />
            <NumberField
              label="Y"
              value={Math.round(element.rect.y)}
              min={0}
              max={spec.output.height}
              suffix="px"
              onCommit={(v) => updateElement((el) => { el.rect.y = v; })}
            />
            <NumberField
              label={pick(lang, "宽", "W")}
              value={Math.round(element.rect.w)}
              min={16}
              max={spec.output.width}
              suffix="px"
              onCommit={(v) => updateElement((el) => { el.rect.w = v; })}
            />
            <NumberField
              label={pick(lang, "高", "H")}
              value={Math.round(element.rect.h)}
              min={16}
              max={spec.output.height}
              suffix="px"
              onCommit={(v) => updateElement((el) => { el.rect.h = v; })}
            />
          </div>
          <div className="field-grid">
            <NumberField label="Layer" value={element.layer} min={0} max={99} onCommit={(v) => updateElement((el) => { el.layer = Math.round(v); })} />
            <NumberField
              label={pick(lang, "旋转 (°)", "Rotation (°)")}
              value={element.rotation ?? 0}
              min={-180}
              max={180}
              step={1}
              hint={pick(lang, "围绕矩形中心旋转，画布与最终渲染一致", "Rotates around the rect center in editor and render")}
              onCommit={(v) => updateElement((el) => { el.rotation = v === 0 ? undefined : Math.round(v * 10) / 10; })}
            />
            <TextField label="Label" value={element.label ?? ""} onCommit={(v) => updateElement((el) => { el.label = v || undefined; })} hint="可选：仅用于说明/诊断" />
          </div>
          <ElementFields element={element} update={updateElement} lang={lang} specAssets={spec.assets.map((a) => ({ id: a.id, type: a.type }))} scene={specScene} />

          <div className="divider" />
          <div className="row between">
            <strong className="section-title">
              {pick(lang, "该元素的动作", "Actions on this element")} ({specScene?.actions.filter((a) => actionTargetId(a) === element.id).length ?? 0})
            </strong>
            <AddActionMenu
              elementType={element.type}
              onAdd={(kind) => store.addAction(kind)}
              lang={lang}
            />
          </div>
          <div className="action-list">
            {(specScene?.actions ?? [])
              .filter((a) => actionTargetId(a) === element.id)
              .map((a) => (
                <div
                  key={a.id}
                  className={`action-row ${store.state.selection.actionId === a.id ? "is-selected" : ""}`}
                  onClick={() => store.selectAction(a.id, selection.sceneId)}
                >
                  <span className={`action-dot kind-${a.kind}`} />
                  <span className="action-name">{actionLabel(a)}</span>
                  <span className="mono muted">{a.id}</span>
                  <span className="mono">{a.atFrame}f{a.durationFrames > 0 ? ` +${a.durationFrames}f` : ""}</span>
                  <button
                    type="button"
                    className="mini-btn"
                    title={pick(lang, "删除动作", "Delete action")}
                    onClick={(e) => {
                      e.stopPropagation();
                      store.removeAction(a.id);
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            {(specScene?.actions ?? []).filter((a) => actionTargetId(a) === element.id).length === 0 ? (
              <div className="hint-text">{pick(lang, "还没有针对该元素的动作。用右侧「+ 添加」添加进场、聚焦等。", "No actions on this element yet. Use Add.")}</div>
            ) : null}
          </div>
        </>
      ) : null}

      {!element && specScene ? (
        <>
          <div className="inspector-head">
            <div>
              <div className="eyebrow">{pick(lang, "选中场景", "Selected scene")}</div>
              <strong>{specScene.id}</strong>
              <span className="type-chip">{specScene.kind}</span>
            </div>
          </div>
          <TextField label={pick(lang, "目的", "Purpose")} value={specScene.purpose} onCommit={(v) => updateScene((sc) => { sc.purpose = v || "场景"; })} multiline />
          <div className="field-grid">
            <NumberField
              label={pick(lang, "时长 (帧)", "Duration (frames)")}
              value={specScene.durationFrames}
              min={1}
              onCommit={(v) => store.setSceneDuration(specScene.id, v)}
            />
            <NumberField
              label={pick(lang, "转场重叠 (帧)", "Transition overlap")}
              value={specScene.transitionIn.durationFrames}
              min={0}
              max={30}
              onCommit={(v) => updateScene((sc) => {
                const index = spec.scenes.findIndex((x) => x.id === specScene.id);
                const prev = spec.scenes[index - 1];
                const maxOverlap = prev ? Math.min(prev.durationFrames - 1, sc.durationFrames - 1) : 0;
                const d = index === 0 ? 0 : Math.max(0, Math.min(v, maxOverlap));
                sc.transitionIn = { type: d === 0 ? "cut" : sc.transitionIn.type === "cut" ? "fade" : sc.transitionIn.type, durationFrames: d };
              })}
            />
            <SelectField
              label={pick(lang, "转场类型", "Transition")}
              value={specScene.transitionIn.type}
              options={[
                { value: "cut", label: "cut" },
                { value: "fade", label: "fade" },
                { value: "slide", label: "slide" },
                { value: "wipe", label: "wipe" },
                { value: "zoom", label: "zoom" },
              ]}
              onCommit={(v) => updateScene((sc) => {
                if (v === "cut") sc.transitionIn = { type: "cut", durationFrames: 0 };
                else sc.transitionIn = { type: v, durationFrames: Math.max(1, sc.transitionIn.durationFrames || 6) };
              })}
            />
            <SelectField
              label={pick(lang, "布局列数", "Layout columns")}
              value={specScene.layout?.columns ? String(specScene.layout.columns) : "auto"}
              options={[
                { value: "auto", label: "auto" },
                { value: "1", label: "1" },
                { value: "2", label: "2" },
                { value: "3", label: "3" },
              ]}
              onCommit={(v) => updateScene((sc) => {
                sc.layout = { ...sc.layout, columns: v === "auto" ? undefined : (Number(v) as 1 | 2 | 3) };
                if (sc.layout && sc.layout.columns === undefined && sc.layout.density === undefined) delete sc.layout;
              })}
            />
            <SelectField
              label={pick(lang, "布局密度", "Layout density")}
              value={specScene.layout?.density ?? "auto"}
              options={[
                { value: "auto", label: "auto" },
                { value: "compact", label: "compact" },
                { value: "normal", label: "normal" },
                { value: "roomy", label: "roomy" },
              ]}
              onCommit={(v) => updateScene((sc) => {
                sc.layout = { ...sc.layout, density: v === "auto" ? undefined : (v as "compact" | "normal" | "roomy") };
                if (sc.layout && sc.layout.columns === undefined && sc.layout.density === undefined) delete sc.layout;
              })}
            />
          </div>
          <SceneFlagPicker
            label={pick(lang, "初始焦点 focusIds（最多 2）", "Initial focusIds (max 2)")}
            ids={specScene.focusIds}
            elementIds={specScene.elements.map((e) => e.id)}
            onChange={(ids) => updateScene((sc) => { sc.focusIds = ids.slice(0, 2); })}
          />
          <SceneFlagPicker
            label={pick(lang, "上下文 contextIds", "Context contextIds")}
            ids={specScene.contextIds}
            elementIds={specScene.elements.filter((e) => !specScene.focusIds.includes(e.id)).map((e) => e.id)}
            onChange={(ids) => updateScene((sc) => { sc.contextIds = ids; })}
          />
          <JsonField label="props (模板专属)" value={specScene.props} onApply={(parsed) => updateScene((sc) => { sc.props = parsed as Record<string, unknown>; })} rows={3} />
          <div className="row gap wrap">
            <button type="button" className="btn btn-small" onClick={() => store.addAction("focus")}>+ {pick(lang, "焦点动作", "Focus")}</button>
            <button type="button" className="btn btn-small" onClick={() => store.addAction("camera")}>+ {pick(lang, "镜头动作", "Camera")}</button>
            <button type="button" className="btn btn-small" onClick={() => store.addAction("caption")}>+ {pick(lang, "字幕动作", "Caption")}</button>
            <button type="button" className="btn btn-small" onClick={() => store.addAction("audio")}>+ {pick(lang, "音效动作", "Audio")}</button>
          </div>
          <div className="action-list">
            {specScene.actions.map((a) => (
              <div
                key={a.id}
                className={`action-row ${store.state.selection.actionId === a.id ? "is-selected" : ""}`}
                onClick={() => store.selectAction(a.id, specScene.id)}
              >
                <span className={`action-dot kind-${a.kind}`} />
                <span className="action-name">{actionLabel(a)}</span>
                <span className="mono muted">{a.id}</span>
                <span className="mono">{a.atFrame}f{a.durationFrames > 0 ? ` +${a.durationFrames}f` : ""}</span>
                <button type="button" className="mini-btn" title={pick(lang, "删除动作", "Delete")} onClick={(e) => { e.stopPropagation(); store.removeAction(a.id); }}>✕</button>
              </div>
            ))}
          </div>
        </>
      ) : null}

      <div className="divider" />
      <ProjectSettings
        spec={spec}
        update={updateSpec}
        lang={lang}
        onRelayout={() => store.applyRelayout()}
      />
    </div>
  );
}

function BezierCurveEditor({ points, onCommit }: { points: BezierPoints; onCommit: (points: BezierPoints) => void }) {
  const lang = useStudioSelector((state) => state.lang);
  const [local, setLocal] = useState<BezierPoints>(points);
  const latest = useRef<BezierPoints>(points);
  const svgRef = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    setLocal(points);
    latest.current = points;
  }, [points]);
  const width = 140;
  const height = 150;
  const left = 14;
  const top = 8;
  const plotW = 112;
  const plotH = 124;
  const xOf = (x: number) => left + x * plotW;
  const yOf = (y: number) => top + ((2 - y) / 3) * plotH;
  const sample = Array.from({ length: 65 }, (_, index) => {
    const t = index / 64;
    const value = easeBezier(t, local);
    return `${xOf(t)},${yOf(Math.max(-1, Math.min(2, value)))}`;
  });
  const startDrag = (index: 1 | 2) => (event: React.PointerEvent<SVGCircleElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const move = (e: PointerEvent) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, ((e.clientX - rect.left) / rect.width * width - left) / plotW));
      const y = Math.max(-2, Math.min(3, 2 - (((e.clientY - rect.top) / rect.height * height - top) / plotH) * 3));
      const next: BezierPoints = [
        index === 1 ? Math.round(x * 100) / 100 : local[0],
        index === 1 ? Math.round(y * 100) / 100 : local[1],
        index === 2 ? Math.round(x * 100) / 100 : local[2],
        index === 2 ? Math.round(y * 100) / 100 : local[3],
      ];
      latest.current = next;
      setLocal(next);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      onCommit(latest.current);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <div className="bezier-editor">
      <span className="field-label">
        {pick(lang, "曲线预览（拖动控制柄，释放时一次提交；y 可越界制造回弹）", "Curve preview (drag handles; one commit on release; y may overshoot)")}
      </span>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="bezier-svg"
        data-testid="bezier-curve"
        aria-label={pick(lang, "贝塞尔曲线编辑器", "Cubic-bezier editor")}
      >
        <line x1={xOf(0)} y1={yOf(0)} x2={xOf(1)} y2={yOf(1)} className="bezier-guide" />
        <line x1={xOf(0)} y1={yOf(0)} x2={xOf(local[0])} y2={yOf(local[1])} className="bezier-handle-line" />
        <line x1={xOf(1)} y1={yOf(1)} x2={xOf(local[2])} y2={yOf(local[3])} className="bezier-handle-line" />
        <polyline points={sample.join(" ")} className="bezier-curve" />
        <circle cx={xOf(local[0])} cy={yOf(local[1])} r={5} className="bezier-handle" data-testid="bezier-control-1" onPointerDown={startDrag(1)} />
        <circle cx={xOf(local[2])} cy={yOf(local[3])} r={5} className="bezier-handle" data-testid="bezier-control-2" onPointerDown={startDrag(2)} />
        <text x={xOf(local[0]) + 8} y={yOf(local[1]) - 6} className="bezier-label">P1 {local[0].toFixed(2)}, {local[1].toFixed(2)}</text>
        <text x={xOf(local[2]) - 54} y={yOf(local[3]) - 6} className="bezier-label">P2 {local[2].toFixed(2)}, {local[3].toFixed(2)}</text>
      </svg>
    </div>
  );
}

function ProjectSettings({
  spec,
  update,
  lang,
  onRelayout,
}: {
  spec: import("../../../src/schema/spec").VideoSpec;
  update: (recipe: (draft: import("../../../src/schema/spec").VideoSpec) => void) => void;
  lang: "zh" | "en";
  onRelayout: () => void;
}) {
  const preset = (w: number, h: number) => {
    update((draft) => {
      draft.output.width = w;
      draft.output.height = h;
    });
  };
  return (
    <details className="spec-settings" open>
      <summary>{pick(lang, "项目设置（Spec）", "Project settings (Spec)")}</summary>
      <div className="field-grid">
        <SelectField
          label={pick(lang, "主模板", "Template")}
          value={spec.template}
          options={TEMPLATES.map((t) => ({ value: t, label: t }))}
          onCommit={(v) => update((draft) => { draft.template = v; })}
        />
        <SelectField
          label={pick(lang, "主题", "Theme")}
          value={spec.themeId}
          options={THEME_IDS.map((t) => ({ value: t, label: t }))}
          onCommit={(v) => update((draft) => { draft.themeId = v as ThemeId; })}
        />
        <SelectField
          label={pick(lang, "语言", "Language")}
          value={spec.language === "en" ? "en" : "zh"}
          options={[
            { value: "zh", label: LANGUAGE_LABELS.zh! },
            { value: "en", label: LANGUAGE_LABELS.en! },
          ]}
          onCommit={(v) => update((draft) => { draft.language = v; })}
        />
        <NumberField label="FPS" value={spec.output.fps} min={24} max={60} step={1} onCommit={(v) => {
          const fps = ([24, 30, 60] as number[]).includes(Math.round(v)) ? (Math.round(v) as 24 | 30 | 60) : 30;
          update((draft) => { draft.output.fps = fps; });
        }} hint="24 / 30 / 60" />
        <NumberField label={pick(lang, "目标时长 (秒, 参考)", "Target duration (s)")} value={spec.targetDurationSec} min={1} max={600} onCommit={(v) => update((draft) => { draft.targetDurationSec = v; })} />
        <NumberField label="BPM" value={spec.bpm} min={40} max={240} onCommit={(v) => update((draft) => { draft.bpm = v; })} />
        <NumberField label="Beat offset (s)" value={spec.beatOffsetSec} min={0} max={10} step={0.01} onCommit={(v) => update((draft) => { draft.beatOffsetSec = v; })} />
      </div>
      <div className="row gap wrap">
        <span className="muted">{pick(lang, "画布预设", "Canvas preset")}:</span>
        <button type="button" className="btn btn-small" onClick={() => preset(1080, 1920)}>9:16 · 1080×1920</button>
        <button type="button" className="btn btn-small" onClick={() => preset(1920, 1080)}>16:9 · 1920×1080</button>
        <button type="button" className="btn btn-small" onClick={() => preset(1080, 1080)}>1:1 · 1080×1080</button>
        <button type="button" className="btn btn-small btn-primary" onClick={onRelayout} title={pick(lang, "按当前画布与 cover-safe 安全区重排全部场景", "Relayout scenes for the current canvas")}>
          {pick(lang, "重排元素", "Relayout")}
        </button>
      </div>
      <div className="field-grid">
        <NumberField label={pick(lang, "宽", "Width")} value={spec.output.width} min={320} max={3840} step={2} onCommit={(v) => update((draft) => { draft.output.width = Math.round(v); })} />
        <NumberField label={pick(lang, "高", "Height")} value={spec.output.height} min={320} max={3840} step={2} onCommit={(v) => update((draft) => { draft.output.height = Math.round(v); })} />
      </div>
      <TextField label={pick(lang, "主题 / Topic", "Topic")} value={spec.topic} onCommit={(v) => update((draft) => { draft.topic = v || "未命名"; })} />
      <TextField label={pick(lang, "受众", "Audience")} value={spec.audience} onCommit={(v) => update((draft) => { draft.audience = v || "-"; })} />
      <TextField label={pick(lang, "核心问题", "Key question")} value={spec.keyQuestion} onCommit={(v) => update((draft) => { draft.keyQuestion = v || "-"; })} multiline />
      <TextField label={pick(lang, "结论", "Takeaway")} value={spec.takeaway} onCommit={(v) => update((draft) => { draft.takeaway = v || "-"; })} multiline />

      <div className="section-sub">{pick(lang, "字幕", "Captions")}</div>
      <CheckboxField label={pick(lang, "启用字幕", "Captions enabled")} checked={spec.captions.enabled} onCommit={(v) => update((draft) => { draft.captions.enabled = v; })} />
      <div className="field-grid">
        <SelectField
          label={pick(lang, "位置", "Position")}
          value={spec.captions.position}
          options={[
            { value: "bottom", label: pick(lang, "底部", "Bottom") },
            { value: "top", label: pick(lang, "顶部", "Top") },
          ]}
          onCommit={(v) => update((draft) => { draft.captions.position = v; })}
        />
        <SelectField
          label={pick(lang, "样式", "Style")}
          value={spec.captions.style}
          options={[
            { value: "boxed", label: "boxed" },
            { value: "plain", label: "plain" },
          ]}
          onCommit={(v) => update((draft) => { draft.captions.style = v; })}
        />
        <SelectField
          label={pick(lang, "最大行数", "Max lines")}
          value={String(spec.captions.maxLines)}
          options={[
            { value: "1", label: "1" },
            { value: "2", label: "2" },
          ]}
          onCommit={(v) => update((draft) => { draft.captions.maxLines = Number(v) === 1 ? 1 : 2; })}
        />
      </div>
      <JsonField
        label={pick(lang, "背景音乐 music（可选）", "Music (optional)")}
        value={spec.music ?? null}
        rows={3}
        onApply={(parsed) =>
          update((draft) => {
            if (parsed === null) delete draft.music;
            else draft.music = parsed as NonNullable<typeof draft.music>;
          })
        }
      />
      <JsonField
        label={pick(lang, "旁白 narration", "Narration")}
        value={spec.narration}
        rows={5}
        onApply={(parsed) =>
          update((draft) => {
            if (Array.isArray(parsed)) draft.narration = parsed as typeof draft.narration;
          })
        }
      />
      <JsonField
        label={pick(lang, "素材 assets", "Assets")}
        value={spec.assets}
        rows={4}
        onApply={(parsed) =>
          update((draft) => {
            if (Array.isArray(parsed)) draft.assets = parsed as typeof draft.assets;
          })
        }
      />
    </details>
  );
}

function SceneFlagPicker({
  label,
  ids,
  elementIds,
  onChange,
}: {
  label: string;
  ids: string[];
  elementIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const lang = useStudioSelector((state) => state.lang);
  return (
    <Field label={label}>
      <span className="chip-list">
        {elementIds.map((id) => {
          const active = ids.includes(id);
          return (
            <button
              key={id}
              type="button"
              className={`chip ${active ? "is-on" : ""}`}
              aria-pressed={active}
              onClick={() => onChange(active ? ids.filter((x) => x !== id) : [...ids, id])}
              title={pick(lang, "点击切换", "Toggle")}
            >
              {id}
            </button>
          );
        })}
      </span>
    </Field>
  );
}

function AddActionMenu({ elementType, onAdd, lang }: { elementType: ElementType; onAdd: (kind: Action["kind"]) => void; lang: "zh" | "en" }) {
  const base: Action["kind"][] = ["enter", "exit", "move", "state", "focus", "camera"];
  const extra: Partial<Record<ElementType, Action["kind"][]>> = {
    flow: ["flow"],
    code: ["highlight", "output", "variable"],
    ui: ["type", "click", "scroll"],
    chart: ["chart"],
  };
  const kinds: Action["kind"][] = [...base, ...(extra[elementType] ?? [])];
  return (
    <select
      className="input select narrow"
      aria-label={pick(lang, "添加动作", "Add action")}
      value=""
      onChange={(e) => {
        if (e.target.value) onAdd(e.target.value as Action["kind"]);
      }}
    >
      <option value="">+ {pick(lang, "添加动作", "Add action")}</option>
      {kinds.map((kind) => (
        <option key={kind} value={kind}>
          {actionLabel({ kind } as Action)}
        </option>
      ))}
    </select>
  );
}

function ActionEditor({
  action,
  scene,
  onChange,
  onRemove,
  onClose,
  lang,
}: {
  action: Action;
  scene: import("../../../src/schema/scene").SceneSpec | null;
  onChange: (recipe: (a: Action) => void) => void;
  onRemove: () => void;
  onClose: () => void;
  lang: "zh" | "en";
}) {
  const nodes = (scene?.elements ?? []).filter((e) => e.type === "node");
  const [stepIndex, setStepIndex] = useState(0);
  const follow = action.kind === "camera" ? action.payload.follow : undefined;
  const followTargetId = action.kind === "camera" ? follow?.targetId ?? action.payload.targetId : undefined;
  const followSvg = followTargetId ? scene?.elements.find((element) => element.id === followTargetId && element.type === "svg") : undefined;
  const followNodeOptions = followSvg && followSvg.type === "svg" ? svgNodeOptions(followSvg.nodes) : [];
  const defaultFollowSvg = (scene?.elements ?? []).find((element) => element.type === "svg");
  const defaultFollowNode = defaultFollowSvg && defaultFollowSvg.type === "svg"
    ? (defaultFollowSvg.nodes.find((node) => node.id === "pulse")?.id ?? defaultFollowSvg.nodes[0]?.id ?? "")
    : "";
  const cameraPath = action.kind === "camera" ? action.payload.path : undefined;
  const safeStepIndex = cameraPath ? Math.min(stepIndex, cameraPath.length - 1) : 0;
  const stepOverride = action.kind === "camera" ? action.payload.pathEasing?.[safeStepIndex] : undefined;
  const stepBezier = stepOverride?.bezier;
  const stepEasing = stepBezier ? "custom" : (stepOverride?.easing ?? action.easing);
  return (
    <div className="action-editor">
      <div className="inspector-head">
        <div>
          <div className="eyebrow">{pick(lang, "选中动作", "Selected action")}</div>
          <strong>{actionLabel(action)}</strong>
          <span className="type-chip">{action.kind}</span>
        </div>
        <div className="row gap">
          <button type="button" className="btn btn-small" onClick={onClose}>{pick(lang, "关闭", "Close")}</button>
          <button type="button" className="btn btn-small btn-danger" onClick={onRemove}>{pick(lang, "删除", "Delete")}</button>
        </div>
      </div>
      <div className="mono muted">{action.id}</div>
      <div className="field-grid">
        <NumberField
          label={pick(lang, "起始 (场景帧)", "atFrame")}
          value={action.atFrame}
          min={0}
          max={Math.max(0, (scene?.durationFrames ?? 1) - 1)}
          onCommit={(v) => onChange((a) => { a.atFrame = Math.round(v); })}
        />
        {actionHasDuration(action.kind) ? (
          <NumberField
            label={pick(lang, "时长 (帧)", "durationFrames")}
            value={action.durationFrames}
            min={0}
            max={scene?.durationFrames ?? 10000}
            onCommit={(v) => onChange((a) => { a.durationFrames = Math.max(0, Math.round(v)); })}
          />
        ) : null}
        <SelectField
          label={pick(lang, "缓动", "Easing")}
          value={action.easingBezier ? "custom" : action.easing}
          options={[
            { value: "easeInOut", label: "easeInOut" },
            { value: "easeOut", label: "easeOut" },
            { value: "linear", label: "linear" },
            { value: "custom", label: pick(lang, "自定义贝塞尔", "Custom Bézier") },
          ]}
          onCommit={(v) => {
            onChange((a) => {
              if (v === "custom") {
                a.easingBezier = [0.42, 0, 0.58, 1];
                a.easing = "easeInOut";
              } else {
                delete a.easingBezier;
                a.easing = v as import("../../../src/schema/common").Easing;
              }
            });
          }}
        />
      </div>
      {action.easingBezier ? (
        <>
          <div className="field-grid">
            <NumberField label="bezier x1" value={action.easingBezier[0]} min={0} max={1} step={0.01} onCommit={(v) => onChange((a) => { if ("easingBezier" in a && a.easingBezier) a.easingBezier = [v, a.easingBezier[1], a.easingBezier[2], a.easingBezier[3]]; })} />
            <NumberField label="bezier y1" value={action.easingBezier[1]} min={-2} max={3} step={0.01} onCommit={(v) => onChange((a) => { if ("easingBezier" in a && a.easingBezier) a.easingBezier = [a.easingBezier[0], v, a.easingBezier[2], a.easingBezier[3]]; })} />
            <NumberField label="bezier x2" value={action.easingBezier[2]} min={0} max={1} step={0.01} onCommit={(v) => onChange((a) => { if ("easingBezier" in a && a.easingBezier) a.easingBezier = [a.easingBezier[0], a.easingBezier[1], v, a.easingBezier[3]]; })} />
            <NumberField label="bezier y2" value={action.easingBezier[3]} min={-2} max={3} step={0.01} onCommit={(v) => onChange((a) => { if ("easingBezier" in a && a.easingBezier) a.easingBezier = [a.easingBezier[0], a.easingBezier[1], a.easingBezier[2], v]; })} />
          </div>
          <BezierCurveEditor
            points={action.easingBezier}
            onCommit={(points) => onChange((a) => { a.easingBezier = points; })}
          />
        </>
      ) : null}
      {action.kind === "state" ? (
        <div className="field-grid">
          <TextField label="from" value={action.payload.from} onCommit={(v) => onChange((a) => { if (a.kind === "state") a.payload.from = v; })} />
          <TextField label="to" value={action.payload.to} onCommit={(v) => onChange((a) => { if (a.kind === "state") a.payload.to = v; })} />
        </div>
      ) : null}
      {action.kind === "focus" ? (
        <div className="field-grid">
          <SelectField
            label={pick(lang, "目标（主）", "Target (primary)")}
            value={action.payload.ids[0] ?? ""}
            options={[
              ...(action.payload.ids[0] ? [] : [{ value: "", label: pick(lang, "（无）", "(none)") }]),
              ...(scene?.elements ?? []).map((e) => ({ value: e.id, label: `${e.id} (${e.type})` })),
            ]}
            onCommit={(v) => onChange((a) => { if (a.kind === "focus" && v) a.payload.ids = [v, ...(a.payload.ids.slice(1).filter((x) => x !== v))].slice(0, 2); })}
          />
          <SelectField
            label={pick(lang, "模式", "Mode")}
            value={action.payload.mode}
            options={[
              { value: "active", label: "active" },
              { value: "context", label: "context" },
              { value: "resolved", label: "resolved" },
              { value: "hidden", label: "hidden" },
            ]}
            onCommit={(v) => onChange((a) => { if (a.kind === "focus") a.payload.mode = v; })}
          />
        </div>
      ) : null}
      {action.kind === "flow" ? (
        <div className="field-grid">
          <SelectField
            label="fromNodeId"
            value={action.payload.fromNodeId}
            options={nodes.map((n) => ({ value: n.id, label: n.id }))}
            onCommit={(v) => onChange((a) => { if (a.kind === "flow") a.payload.fromNodeId = v; })}
          />
          <SelectField
            label="toNodeId"
            value={action.payload.toNodeId}
            options={nodes.map((n) => ({ value: n.id, label: n.id }))}
            onCommit={(v) => onChange((a) => { if (a.kind === "flow") a.payload.toNodeId = v; })}
          />
        </div>
      ) : null}
      {action.kind === "camera" ? (
        <>
          <div className="field-grid">
          <SelectField
            label="targetId"
            value={action.payload.targetId ?? ""}
            options={[{ value: "", label: pick(lang, "（画布中心）", "(canvas)") }, ...(scene?.elements ?? []).filter((e) => !e.bleed && e.type !== "flow").map((e) => ({ value: e.id, label: e.id }))]}
            onCommit={(v) => {
              onChange((a) => {
                if (a.kind !== "camera") return;
                if (v) a.payload.targetId = v;
                else delete a.payload.targetId;
              });
            }}
          />
          <SelectField
            label="preset"
            value={action.payload.preset ?? "detail"}
            options={[
              { value: "overview", label: "overview" },
              { value: "detail", label: "detail" },
              { value: "close", label: "close" },
            ]}
            onCommit={(v) => onChange((a) => { if (a.kind === "camera") a.payload.preset = v; })}
          />
          <NumberField
            label={pick(lang, "zoom（覆盖 preset）", "zoom (overrides preset)")}
            value={action.payload.zoom ?? 1.5}
            min={1}
            max={3}
            step={0.1}
            onCommit={(v) => onChange((a) => { if (a.kind === "camera") a.payload.zoom = Math.round(v * 100) / 100; })}
          />
        </div>
        {action.payload.zoom !== undefined ? (
          <button
            type="button"
            className="btn btn-small"
            onClick={() => onChange((a) => { if (a.kind === "camera") delete a.payload.zoom; })}
          >
            {pick(lang, "清除自定义 zoom（回到 preset）", "Clear custom zoom")}
          </button>
        ) : null}
        </>
      ) : null}
      {action.kind === "camera" ? (
        <div className="stack follow-editor" data-testid="camera-follow-editor">
          <CheckboxField
            label={pick(lang, "连续跟拍（逐帧屏幕锚定）", "Continuous follow (per-frame screen anchor)")}
            checked={Boolean(follow)}
            onCommit={(checked) => onChange((a) => {
              if (a.kind !== "camera") return;
              if (!checked) {
                delete a.payload.follow;
                return;
              }
              const targetId = a.payload.follow?.targetId ?? a.payload.targetId ?? defaultFollowSvg?.id;
              const nodeId = a.payload.follow?.nodeId ?? a.payload.nodeId ?? defaultFollowNode;
              a.payload.follow = {
                targetId,
                nodeId,
                mode: "exact",
                anchorX: 0.3333,
                anchorY: 0.5,
                offsetX: 0,
                offsetY: 0,
                zoom: 1.6,
                smoothingFrames: 6,
                zoomStages: [],
              };
              if (targetId) a.payload.targetId = targetId;
              if (nodeId) a.payload.nodeId = nodeId;
            })}
          />
          {follow ? (
            <>
              <div className="field-grid">
                <SelectField
                  label={pick(lang, "跟拍 SVG 元素", "Follow SVG element")}
                  value={follow.targetId ?? action.payload.targetId ?? ""}
                  options={(scene?.elements ?? []).filter((element) => element.type === "svg").map((element) => ({ value: element.id, label: element.id }))}
                  onCommit={(value) => onChange((a) => {
                    if (a.kind !== "camera" || !a.payload.follow) return;
                    a.payload.follow.targetId = value;
                    a.payload.targetId = value;
                  })}
                />
                <SelectField
                  label={pick(lang, "跟拍节点", "Follow node")}
                  value={follow.nodeId}
                  options={followNodeOptions}
                  testId="follow-node"
                  onCommit={(value) => onChange((a) => {
                    if (a.kind !== "camera" || !a.payload.follow) return;
                    a.payload.follow.nodeId = value;
                  })}
                />
                <SelectField
                  label={pick(lang, "模式", "Mode")}
                  value={follow.mode}
                  options={[
                    { value: "exact", label: pick(lang, "精确锁定 ≤1px", "exact lock ≤1px") },
                    { value: "smooth", label: pick(lang, "平滑跟拍", "smooth follow") },
                  ]}
                  testId="follow-mode"
                  onCommit={(value) => onChange((a) => {
                    if (a.kind !== "camera" || !a.payload.follow) return;
                    a.payload.follow.mode = value as "exact" | "smooth";
                  })}
                />
                <NumberField label={pick(lang, "锚点 X (0–1)", "anchor X (0–1)")} value={follow.anchorX} min={0} max={1} step={0.01} testId="follow-anchor-x" onCommit={(value) => onChange((a) => { if (a.kind === "camera" && a.payload.follow) a.payload.follow.anchorX = Math.round(value * 10000) / 10000; })} />
                <NumberField label={pick(lang, "锚点 Y (0–1)", "anchor Y (0–1)")} value={follow.anchorY} min={0} max={1} step={0.01} testId="follow-anchor-y" onCommit={(value) => onChange((a) => { if (a.kind === "camera" && a.payload.follow) a.payload.follow.anchorY = Math.round(value * 10000) / 10000; })} />
                <NumberField label={pick(lang, "世界偏移 X", "world offset X")} value={follow.offsetX} step={1} testId="follow-offset-x" onCommit={(value) => onChange((a) => { if (a.kind === "camera" && a.payload.follow) a.payload.follow.offsetX = Math.round(value * 100) / 100; })} />
                <NumberField label={pick(lang, "世界偏移 Y", "world offset Y")} value={follow.offsetY} step={1} testId="follow-offset-y" onCommit={(value) => onChange((a) => { if (a.kind === "camera" && a.payload.follow) a.payload.follow.offsetY = Math.round(value * 100) / 100; })} />
                <NumberField label={pick(lang, "跟拍 zoom", "follow zoom")} value={follow.zoom} min={1} max={3} step={0.05} testId="follow-zoom" onCommit={(value) => onChange((a) => { if (a.kind === "camera" && a.payload.follow) a.payload.follow.zoom = Math.round(value * 100) / 100; })} />
                <NumberField label={pick(lang, "平滑窗口 (帧)", "smoothing frames")} value={follow.smoothingFrames} min={0} max={120} testId="follow-smoothing" onCommit={(value) => onChange((a) => { if (a.kind === "camera" && a.payload.follow) a.payload.follow.smoothingFrames = Math.round(value); })} />
              </div>
              <FollowZoomStagesEditor
                stages={(follow.zoomStages ?? []).map((stage) => ({ atFrame: stage.atFrame, zoom: stage.zoom, easing: stage.easing }))}
                onChange={(next) => onChange((a) => {
                  if (a.kind !== "camera" || !a.payload.follow) return;
                  a.payload.follow.zoomStages = next;
                })}
              />
              <p className="hint-text">
                {pick(lang, "exact 每帧求值目标中心并锁定锚点；smooth 使用确定性回看滤波，因此随机 seek/反向播放在离线渲染中一致。", "exact evaluates the node centre every frame; smooth uses a deterministic look-back filter, so seek/reverse/offline agree.")}
              </p>
            </>
          ) : null}
        </div>
      ) : null}
      {action.kind === "caption" ? (
        <TextField label="text" value={action.payload.text} onCommit={(v) => onChange((a) => { if (a.kind === "caption") a.payload.text = v || "字幕"; })} multiline />
      ) : null}
      {action.kind === "audio" ? (
        <>
          <div className="field-grid">
            <TextField label="assetId" value={action.payload.assetId} onCommit={(v) => onChange((a) => { if (a.kind === "audio") a.payload.assetId = v; })} />
            <NumberField label="volume" value={action.payload.volume} min={0} max={1} step={0.05} onCommit={(v) => onChange((a) => { if (a.kind === "audio") a.payload.volume = v; })} />
            <NumberField
              label={pick(lang, "源入点 (帧)", "sourceInFrame")}
              value={action.payload.sourceInFrame ?? 0}
              min={0}
              max={999999}
              onCommit={(v) =>
                onChange((a) => {
                  if (a.kind !== "audio") return;
                  a.payload.sourceInFrame = Math.round(v);
                  a.payload.sourceOutFrame = a.payload.sourceInFrame + a.durationFrames;
                })
              }
              hint={pick(lang, "只裁剪素材播放窗口，不修改原始文件", "Trims the source window only; never edits the file")}
            />
            <NumberField
              label={pick(lang, "源出点 (帧)", "sourceOutFrame")}
              value={action.payload.sourceOutFrame ?? (action.payload.sourceInFrame ?? 0) + action.durationFrames}
              min={1}
              max={999999}
              onCommit={(v) =>
                onChange((a) => {
                  if (a.kind !== "audio") return;
                  const sourceIn = a.payload.sourceInFrame ?? 0;
                  const sourceOut = Math.round(v);
                  if (sourceOut <= sourceIn) return;
                  a.payload.sourceOutFrame = sourceOut;
                  a.durationFrames = sourceOut - sourceIn;
                })
              }
            />
            <NumberField label={pick(lang, "淡入 (帧)", "fadeInFrames")} value={action.payload.fadeInFrames ?? 0} min={0} max={600} onCommit={(v) => onChange((a) => { if (a.kind === "audio") a.payload.fadeInFrames = Math.round(v); })} />
            <NumberField label={pick(lang, "淡出 (帧)", "fadeOutFrames")} value={action.payload.fadeOutFrames ?? 0} min={0} max={600} onCommit={(v) => onChange((a) => { if (a.kind === "audio") a.payload.fadeOutFrames = Math.round(v); })} />
          </div>
          <p className="hint-text">
            {pick(
              lang,
              "时间轴位置与源窗口分离：拖动片段只改 timelineStart；左右手柄会同步调整 sourceIn/sourceOut；音量/淡入淡出由帧驱动，素材文件不变。",
              "Timeline position and source window are separate: moving changes timelineStart only; trim handles adjust sourceIn/sourceOut; volume/fades are frame-driven and never modify the asset.",
            )}
          </p>
        </>
      ) : null}
      {cameraPath ? (
        <div className="stack">
          <div className="field-grid">
            <SelectField
              label={pick(lang, "编辑路径 step", "Edit path step")}
              value={String(safeStepIndex)}
              options={cameraPath.map((step, index) => ({ value: String(index), label: `${index + 1} · ${step.targetId}` }))}
              onCommit={(value) => setStepIndex(Number(value))}
            />
            <SelectField
              label={pick(lang, "该 step 缓动", "Step easing")}
              value={stepEasing}
              options={[
                { value: "easeInOut", label: "easeInOut" },
                { value: "easeOut", label: "easeOut" },
                { value: "linear", label: "linear" },
                { value: "custom", label: pick(lang, "自定义贝塞尔", "Custom Bézier") },
              ]}
              onCommit={(value) => {
                onChange((a) => {
                  if (a.kind !== "camera" || !a.payload.path) return;
                  const length = a.payload.path.length;
                  const entries = Array.from({ length }, (_, index) => ({ ...(a.payload.pathEasing?.[index] ?? {}) }));
                  const entry = entries[safeStepIndex] as { easing?: import("../../../src/schema/common").Easing; bezier?: BezierPoints };
                  if (value === "custom") {
                    entry.easing = a.easing;
                    entry.bezier = entry.bezier ?? [0.42, 0, 0.58, 1];
                  } else {
                    delete entry.bezier;
                    entry.easing = value as import("../../../src/schema/common").Easing;
                  }
                  a.payload.pathEasing = entries;
                });
              }}
              hint={pick(lang, "每个 step 可独立预设或用曲线覆盖；无覆盖时沿用 action 缓动", "Each step can use its own preset/curve; otherwise the action easing applies")}
            />
          </div>
          {stepBezier ? (
            <BezierCurveEditor
              points={stepBezier}
              onCommit={(points) =>
                onChange((a) => {
                  if (a.kind !== "camera" || !a.payload.path) return;
                  const length = a.payload.path.length;
                  const entries = Array.from({ length }, (_, index) => ({ ...(a.payload.pathEasing?.[index] ?? {}) }));
                  (entries[safeStepIndex] as { bezier?: BezierPoints }).bezier = points;
                  a.payload.pathEasing = entries;
                })
              }
            />
          ) : null}
        </div>
      ) : null}
      <JsonField
        label="payload"
        value={"payload" in action ? action.payload : {}}
        rows={4}
        onApply={(parsed) => onChange((a) => { if ("payload" in a) (a as { payload: unknown }).payload = parsed; })}
      />
    </div>
  );
}

function ElementFields({
  element,
  update,
  lang,
  specAssets,
  scene,
}: {
  element: SceneElement;
  update: (recipe: (el: SceneElement) => void) => void;
  lang: "zh" | "en";
  specAssets: { id: string; type: string }[];
  scene: import("../../../src/schema/scene").SceneSpec | null;
}) {
  const toneOptions = TONES.map((tone) => ({ value: tone, label: tone }));
  switch (element.type) {
    case "text":
      return (
        <>
          <TextField label={pick(lang, "内容", "Content")} value={element.content} onCommit={(v) => update((el) => { if (el.type === "text") el.content = v || "文本"; })} multiline />
          <div className="field-grid">
            <SelectField label="role" value={element.role} options={["title", "headline", "body", "label", "caption", "mono", "metric"].map((v) => ({ value: v as typeof element.role, label: v }))} onCommit={(v) => update((el) => { if (el.type === "text") el.role = v; })} />
            <SelectField label="tone" value={element.tone} options={toneOptions} onCommit={(v) => update((el) => { if (el.type === "text") el.tone = v; })} />
            <SelectField label="align" value={element.align} options={[{ value: "left", label: "left" }, { value: "center", label: "center" }, { value: "right", label: "right" }]} onCommit={(v) => update((el) => { if (el.type === "text") el.align = v; })} />
            <SelectField label="animation" value={element.animation} options={[{ value: "fade", label: "fade" }, { value: "kinetic", label: "kinetic" }, { value: "none", label: "none" }]} onCommit={(v) => update((el) => { if (el.type === "text") el.animation = v; })} />
          </div>
        </>
      );
    case "node":
      return (
        <>
          <div className="field-grid">
            <TextField label="title" value={element.title} onCommit={(v) => update((el) => { if (el.type === "node") el.title = v || "节点"; })} />
            <TextField label="subtitle" value={element.subtitle ?? ""} onCommit={(v) => update((el) => { if (el.type === "node") el.subtitle = v; })} />
            <TextField label="badge" value={element.badge ?? ""} onCommit={(v) => update((el) => { if (el.type === "node") el.badge = v || undefined; })} />
            <SelectField label="tone" value={element.tone} options={toneOptions} onCommit={(v) => update((el) => { if (el.type === "node") el.tone = v; })} />
            <SelectField label="variant" value={element.variant} options={[{ value: "card", label: "card" }, { value: "pill", label: "pill" }, { value: "plain", label: "plain" }]} onCommit={(v) => update((el) => { if (el.type === "node") el.variant = v; })} />
          </div>
        </>
      );
    case "panel":
      return (
        <>
          <TextField label="title" value={element.title ?? ""} onCommit={(v) => update((el) => { if (el.type === "panel") el.title = v; })} />
          <TextField label="subtitle" value={element.subtitle ?? ""} onCommit={(v) => update((el) => { if (el.type === "panel") el.subtitle = v; })} />
          <SelectField label="variant" value={element.variant} options={[{ value: "plain", label: "plain" }, { value: "outline", label: "outline" }, { value: "solid", label: "solid" }]} onCommit={(v) => update((el) => { if (el.type === "panel") el.variant = v; })} />
        </>
      );
    case "code":
      return (
        <>
          <div className="field-grid">
            <TextField label="filename" value={element.filename ?? ""} onCommit={(v) => update((el) => { if (el.type === "code") el.filename = v || undefined; })} />
            <TextField label="language" value={element.language} onCommit={(v) => update((el) => { if (el.type === "code") el.language = v || "ts"; })} />
            <SelectField label="executionMode" value={element.executionMode} options={[{ value: "none", label: "none" }, { value: "simulated", label: "simulated" }, { value: "verified", label: "verified" }]} onCommit={(v) => update((el) => { if (el.type === "code") el.executionMode = v; })} />
          </div>
          <JsonField label="lines" value={element.lines} rows={6} onApply={(p) => { if (Array.isArray(p)) update((el) => { if (el.type === "code") el.lines = p as typeof el.lines; }); }} />
          <JsonField label="output" value={element.output} rows={3} onApply={(p) => { if (Array.isArray(p)) update((el) => { if (el.type === "code") el.output = p as typeof el.output; }); }} />
          <JsonField label="variables" value={element.variables} rows={3} onApply={(p) => { if (Array.isArray(p)) update((el) => { if (el.type === "code") el.variables = p as typeof el.variables; }); }} />
        </>
      );
    case "compare":
      return (
        <>
          <div className="field-grid">
            <TextField label="unit" value={element.unit} onCommit={(v) => update((el) => { if (el.type === "compare") el.unit = v || "ms"; })} />
            <NumberField label="scaleMax" value={element.scaleMax ?? 100} min={1} onCommit={(v) => update((el) => { if (el.type === "compare") el.scaleMax = v; })} />
          </div>
          <JsonField label="optionA" value={element.optionA} rows={4} onApply={(p) => update((el) => { if (el.type === "compare") el.optionA = p as typeof el.optionA; })} />
          <JsonField label="optionB" value={element.optionB} rows={4} onApply={(p) => update((el) => { if (el.type === "compare") el.optionB = p as typeof el.optionB; })} />
          <TextField label="verdict" value={element.verdict ?? ""} onCommit={(v) => update((el) => { if (el.type === "compare") el.verdict = v || undefined; })} />
          <CheckboxField label={pick(lang, "演示数据标注 (synthetic)", "Synthetic label")} checked={element.synthetic} onCommit={(v) => update((el) => { if (el.type === "compare") el.synthetic = v; })} />
        </>
      );
    case "ui":
      return (
        <>
          <div className="field-grid">
            <SelectField label="variant" value={element.variant} options={[{ value: "browser", label: "browser" }, { value: "terminal", label: "terminal" }, { value: "app", label: "app" }]} onCommit={(v) => update((el) => { if (el.type === "ui") el.variant = v; })} />
            <TextField label="title" value={element.title} onCommit={(v) => update((el) => { if (el.type === "ui") el.title = v || "界面"; })} />
            <TextField label="url" value={element.url ?? ""} onCommit={(v) => update((el) => { if (el.type === "ui") el.url = v || undefined; })} />
            <TextField label="initialState" value={element.initialState} onCommit={(v) => update((el) => { if (el.type === "ui") el.initialState = v || "idle"; })} />
            <TextField label="cursorLabel" value={element.cursorLabel ?? ""} onCommit={(v) => update((el) => { if (el.type === "ui") el.cursorLabel = v || undefined; })} />
          </div>
          <JsonField label="states" value={element.states} rows={2} onApply={(p) => { if (Array.isArray(p)) update((el) => { if (el.type === "ui") el.states = p as string[]; }); }} />
          <JsonField label="rows" value={element.rows} rows={8} onApply={(p) => { if (Array.isArray(p)) update((el) => { if (el.type === "ui") el.rows = p as typeof el.rows; }); }} />
          <CheckboxField label={pick(lang, "演示界面标注 (synthetic)", "Synthetic label")} checked={element.synthetic} onCommit={(v) => update((el) => { if (el.type === "ui") el.synthetic = v; })} />
        </>
      );
    case "chart":
      return (
        <>
          <div className="field-grid">
            <SelectField label="chartType" value={element.chartType} options={[{ value: "bar", label: "bar" }, { value: "line", label: "line" }]} onCommit={(v) => update((el) => { if (el.type === "chart") el.chartType = v; })} />
            <TextField label="unit" value={element.unit} onCommit={(v) => update((el) => { if (el.type === "chart") el.unit = v || "单位"; })} />
            <NumberField label="axisMax" value={element.axisMax ?? 100} min={1} onCommit={(v) => update((el) => { if (el.type === "chart") el.axisMax = v; })} />
          </div>
          <TextField label="sourceNote" value={element.sourceNote} onCommit={(v) => update((el) => { if (el.type === "chart") el.sourceNote = v || "演示数据"; })} />
          <JsonField label="categories" value={element.categories} rows={5} onApply={(p) => { if (Array.isArray(p)) update((el) => { if (el.type === "chart") el.categories = p as typeof el.categories; }); }} />
          <CheckboxField label={pick(lang, "演示数据标注 (synthetic)", "Synthetic label")} checked={element.synthetic} onCommit={(v) => update((el) => { if (el.type === "chart") el.synthetic = v; })} />
        </>
      );
    case "shape":
      return (
        <div className="field-grid">
          <SelectField label="shape" value={element.shape} options={[{ value: "rect", label: "rect" }, { value: "circle", label: "circle" }, { value: "line", label: "line" }, { value: "arrow", label: "arrow" }]} onCommit={(v) => update((el) => { if (el.type === "shape") el.shape = v; })} />
          <SelectField label="tone" value={element.tone} options={toneOptions} onCommit={(v) => update((el) => { if (el.type === "shape") el.tone = v; })} />
          <SelectField label="direction" value={element.direction} options={[{ value: "right", label: "right" }, { value: "left", label: "left" }, { value: "down", label: "down" }, { value: "up", label: "up" }]} onCommit={(v) => update((el) => { if (el.type === "shape") el.direction = v; })} />
          <CheckboxField label="fill" checked={element.fill} onCommit={(v) => update((el) => { if (el.type === "shape") el.fill = v; })} />
        </div>
      );
    case "flow":
      return (
        <>
          <SelectField label="tone" value={element.tone} options={toneOptions} onCommit={(v) => update((el) => { if (el.type === "flow") el.tone = v; })} />
          <JsonField label="edges" value={element.edges} rows={5} onApply={(p) => { if (Array.isArray(p)) update((el) => { if (el.type === "flow") el.edges = p as typeof el.edges; }); }} />
        </>
      );
    case "annotation": {
      const candidates = (scene?.elements ?? []).filter((e) => e.id !== element.id && e.type !== "annotation" && !e.bleed);
      return (
        <>
          <div className="field-grid">
            <SelectField
              label="targetId"
              value={element.targetId}
              options={candidates.map((e) => ({ value: e.id, label: `${e.id} (${e.type})` }))}
              onCommit={(v) => update((el) => { if (el.type === "annotation") el.targetId = v; })}
            />
            <SelectField label="side" value={element.side} options={[{ value: "right", label: "right" }, { value: "left", label: "left" }, { value: "top", label: "top" }, { value: "bottom", label: "bottom" }]} onCommit={(v) => update((el) => { if (el.type === "annotation") el.side = v; })} />
            <SelectField label="tone" value={element.tone} options={toneOptions} onCommit={(v) => update((el) => { if (el.type === "annotation") el.tone = v; })} />
          </div>
          <TextField label="label" value={element.label} onCommit={(v) => update((el) => { if (el.type === "annotation") el.label = v || "标注"; })} multiline />
        </>
      );
    }
    case "image": {
      const images = specAssets.filter((a) => a.type === "image");
      return (
        <>
          <div className="field-grid">
            <SelectField label="assetId" value={element.assetId} options={[...(images.length ? [] : [{ value: element.assetId, label: element.assetId }]), ...images.map((a) => ({ value: a.id, label: a.id }))]} onCommit={(v) => update((el) => { if (el.type === "image") el.assetId = v; })} />
            <SelectField label="fit" value={element.fit} options={[{ value: "cover", label: "cover" }, { value: "contain", label: "contain" }]} onCommit={(v) => update((el) => { if (el.type === "image") el.fit = v; })} />
            <NumberField label="radius" value={element.radius} min={0} max={200} onCommit={(v) => update((el) => { if (el.type === "image") el.radius = v; })} />
            <CheckboxField label="border" checked={element.border} onCommit={(v) => update((el) => { if (el.type === "image") el.border = v; })} />
          </div>
          <TextField label="alt" value={element.alt ?? ""} onCommit={(v) => update((el) => { if (el.type === "image") el.alt = v || undefined; })} />
        </>
      );
    }
    case "svg":
      return scene ? <SvgInspector element={element} scene={scene} /> : null;
  }
}

function LazyDetails({ summary, render }: { summary: ReactNode; render: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details open={open} onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}>
      <summary>{summary}</summary>
      {open ? render() : null}
    </details>
  );
}

function JsonTab() {
  const store = useStudioStore();
  const s = useStudioSelector((state) => ({
    lang: state.lang,
    spec: state.spec,
    timeline: state.timeline,
    projectPath: state.projectPath,
    playhead: state.playhead,
    compileDiagnostics: state.compileDiagnostics,
  }));
  const lang = s.lang;
  const [draft, setDraft] = useState(s.spec ? formatJsonForEditor(s.spec) : "");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const serialized = useMemo(() => (s.spec ? formatJsonForEditor(s.spec) : ""), [s.spec]);
  useEffect(() => {
    setDraft(serialized);
    setError(null);
  }, [serialized]);
  if (!s.spec) return null;
  const dirty = draft !== serialized;
  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(pick(lang, `已复制${label}`, `Copied ${label}`));
      window.setTimeout(() => setNotice(null), 1800);
    } catch {
      setNotice(pick(lang, "剪贴板不可用，请手动选择复制", "Clipboard unavailable; copy manually"));
    }
  };
  const specPath = s.projectPath ?? `examples/${s.spec.id}.json`;
  const cli = [
    `npm run validate -- ${specPath}`,
    `npm run lint:design -- ${specPath}`,
    `npm run storyboard -- --spec ${specPath} --out out/storyboards/${s.spec.id}.md`,
    `npm run still -- --spec ${specPath} --frame ${s.playhead} --out out/${s.spec.id}-f${s.playhead}.png`,
    `npm run render -- --spec ${specPath} --out out/${s.spec.id}.mp4`,
  ].join("\n");
  return (
    <div className="stack">
      <div className="row between">
        <strong className="section-title">{pick(lang, "VideoSpec JSON", "VideoSpec JSON")}</strong>
        <div className="row gap">
          <button
            type="button"
            className="btn btn-small"
            disabled={!dirty}
            onClick={() => {
              try {
                setDraft(formatJsonForEditor(JSON.parse(draft) as unknown));
                setError(null);
              } catch (e) {
                setError(`JSON 解析失败: ${(e as Error).message}`);
              }
            }}
            title={pick(lang, "格式化", "Format")}
          >
            {pick(lang, "格式化", "Format")}
          </button>
          <button type="button" className="btn btn-small btn-primary" disabled={!dirty} data-testid="json-apply" onClick={() => {
            try {
              const parsed = JSON.parse(draft) as unknown;
              const check = (parsed as { schemaVersion?: string }).schemaVersion;
              if (check !== "0.1" && check !== "0.2") throw new Error("schemaVersion 必须是 0.1 或 0.2");
              const applied = store.commitSpec(parsed as import("../../../src/schema/spec").VideoSpec, "json-edit");
              if (applied) {
                setError(null);
                setNotice(pick(lang, "已应用到项目（可撤销）", "Applied (undoable)"));
              } else {
                setNotice(null);
                setError(pick(lang, "JSON 未通过 schema 校验，未应用（详见右下角错误提示）。", "JSON failed schema validation and was not applied (see toast)."));
              }
            } catch (e) {
              setError(`JSON 错误: ${(e as Error).message}`);
            }
          }}>
            {pick(lang, "应用", "Apply")}
          </button>
        </div>
      </div>
      <textarea
        className={`input code-input json-editor ${error ? "input-error" : ""}`}
        data-testid="json-editor"
        value={draft}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
      />
      {error ? <div className="error-text">{error}</div> : null}
      {notice ? <div className="notice-text">{notice}</div> : null}
      {s.compileDiagnostics.length > 0 ? (
        <div className="warn-box">
          {s.compileDiagnostics.slice(0, 4).map((d, index) => (
            <div key={index}>{`${d.code}${d.sceneId ? ` @${d.sceneId}` : ""}: ${d.message}`}</div>
          ))}
        </div>
      ) : (
        <div className="ok-text">{pick(lang, "当前 spec 编译通过。", "Spec compiles.")}</div>
      )}

      <div className="divider" />
      <div className="section-sub">{pick(lang, "可复制的 CLI 命令", "Copyable CLI commands")}</div>
      <pre className="code-block">{cli}</pre>
      <div className="row gap wrap">
        <button type="button" className="btn btn-small" onClick={() => void copy(cli, "CLI 命令")}>{pick(lang, "复制命令", "Copy commands")}</button>
        <button type="button" className="btn btn-small" onClick={() => void copy(JSON.stringify(s.spec, null, 2), "spec JSON")}>{pick(lang, "复制 spec", "Copy spec")}</button>
        <button
          type="button"
          className="btn btn-small"
          onClick={() => {
            const blob = new Blob([toSrt(store.state.timeline?.captions ?? [], s.spec?.output.fps ?? 30)], { type: "application/x-subrip" });
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = `${s.spec?.id ?? "captions"}.srt`;
            a.click();
            URL.revokeObjectURL(a.href);
          }}
          disabled={!s.timeline || s.timeline.captions.length === 0}
        >
          {pick(lang, "导出 SRT", "Export SRT")}
        </button>
      </div>
      <LazyDetails
        summary={pick(lang, "inputProps 导出（Player / CLI 渲染入参）", "inputProps export")}
        render={() => (
          <>
            <pre className="code-block scroll">{formatJsonForEditor({ spec: s.spec })}</pre>
            <button type="button" className="btn btn-small" onClick={() => void copy(JSON.stringify({ spec: s.spec }), "inputProps")}>{pick(lang, "复制 inputProps", "Copy inputProps")}</button>
          </>
        )}
      />
      <LazyDetails
        summary={pick(lang, "只读编译结果 Timeline", "Compiled Timeline (read-only)")}
        render={() =>
          s.timeline ? (
            <pre className="code-block scroll">{formatJsonForEditor(s.timeline)}</pre>
          ) : (
            <div className="muted">{pick(lang, "当前无法编译。", "Not compiling.")}</div>
          )
        }
      />
    </div>
  );
}

function BindingRow({
  binding,
  targetText,
  value,
  deps,
  dependents,
  lang,
}: {
  binding: ParameterBinding;
  targetText: string;
  value: number | null | undefined;
  deps: string[];
  dependents: string[];
  lang: "zh" | "en";
}) {
  const store = useStudioStore();
  const [draft, setDraft] = useState(binding.expression ?? "");
  useEffect(() => {
    setDraft(binding.expression ?? "");
  }, [binding.expression]);
  const commit = () => {
    const value = draft.trim();
    const next = value ? value : undefined;
    if ((binding.expression ?? undefined) === next) return;
    store.setBinding({ ...binding, ...(next ? { expression: next } : { expression: undefined }) });
  };
  return (
    <div className="panel-block" data-testid={`binding-row-${binding.id}`} style={{ padding: 8 }}>
      <div className="row gap wrap">
        <strong className="mono">{binding.id}</strong>
        <span className="muted">{targetText}</span>
        <span className="tag">= {value ?? "?"}</span>
      </div>
      <div className="row gap wrap">
        <input
          className="input mono"
          data-testid={`binding-expr-${binding.id}`}
          placeholder={pick(lang, "表达式（留空=根参数）", "Expression (empty = root parameter)")}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
        <button type="button" className="btn btn-tiny" onClick={() => store.setBinding({ ...binding, enabled: binding.enabled === false })}>
          {binding.enabled === false ? pick(lang, "启用", "Enable") : pick(lang, "禁用", "Disable")}
        </button>
        <button type="button" className="btn btn-tiny btn-danger" data-testid={`binding-remove-${binding.id}`} onClick={() => store.removeBinding(binding.id)}>
          {pick(lang, "解除绑定", "Unbind")}
        </button>
      </div>
      <div className="muted mono" style={{ fontSize: 12 }}>
        {deps.length > 0 ? `← ${deps.join(", ")}` : pick(lang, "根参数（无依赖）", "root (no dependencies)")}
        {dependents.length > 0 ? ` → ${dependents.join(", ")}` : ""}
      </div>
    </div>
  );
}

function BindingsTab() {
  const store = useStudioStore();
  const lang = useStudioSelector((state) => state.lang);
  const spec = useStudioSelector((state) => state.spec);
  const selection = useStudioSelector((state) => state.selection);
  const [bindingId, setBindingId] = useState("");
  const [targetKind, setTargetKind] = useState<"svgKeyframe" | "svgNodeProperty" | "elementRect">("svgKeyframe");
  const [sceneId, setSceneId] = useState(selection.sceneId ?? "");
  const [elementId, setElementId] = useState(selection.elementId ?? "");
  const [trackId, setTrackId] = useState("");
  const [frame, setFrame] = useState(0);
  const [nodeId, setNodeId] = useState(selection.svgNodeId ?? "");
  const [nodeProperty, setNodeProperty] = useState<"x" | "y" | "scaleX" | "scaleY" | "rotation" | "anchorX" | "anchorY">("x");
  const [rectProperty, setRectProperty] = useState<"x" | "y" | "w" | "h">("x");
  const [expression, setExpression] = useState("");
  useEffect(() => {
    if (selection.sceneId) setSceneId(selection.sceneId);
    if (selection.elementId) setElementId(selection.elementId);
    if (selection.svgNodeId) setNodeId(selection.svgNodeId);
  }, [selection.sceneId, selection.elementId, selection.svgNodeId]);
  if (!spec) return null;
  const graph = bindingGraph(spec);
  const bindings = spec.bindings ?? [];
  const addBinding = () => {
    const id = bindingId.trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(id)) {
      store.toast("warn", pick(lang, "绑定 id 需以字母/下划线开头，仅含字母数字下划线（表达式变量名）。", "Binding id must be an identifier (letters/digits/underscore)."));
      return;
    }
    const target: ParameterBinding["target"] =
      targetKind === "svgKeyframe"
        ? { kind: "svgKeyframe", sceneId: sceneId.trim(), elementId: elementId.trim(), trackId: trackId.trim(), frame: Math.max(0, Math.round(frame)) }
        : targetKind === "svgNodeProperty"
          ? { kind: "svgNodeProperty", sceneId: sceneId.trim(), elementId: elementId.trim(), nodeId: nodeId.trim(), property: nodeProperty }
          : { kind: "elementRect", sceneId: sceneId.trim(), elementId: elementId.trim(), property: rectProperty };
    const binding: ParameterBinding = {
      id,
      label: id,
      target,
      ...(expression.trim() ? { expression: expression.trim() } : {}),
      enabled: true,
    };
    if (store.setBinding(binding)) {
      setBindingId("");
      setExpression("");
    }
  };
  const targetText = (binding: ParameterBinding): string => {
    const t = binding.target;
    if (t.kind === "svgKeyframe") return `${t.sceneId}/${t.elementId}/${t.trackId}@f${t.frame}`;
    if (t.kind === "svgNodeProperty") return `${t.sceneId}/${t.elementId}/${t.nodeId}.${t.property}`;
    return `${t.sceneId}/${t.elementId}.rect.${t.property}`;
  };
  return (
    <div className="stack" data-testid="bindings-panel">
      <div className="section-title">{pick(lang, "数值参数绑定与依赖视图", "Numeric parameter bindings & dependency view")}</div>
      <p className="hint-text">
        {pick(lang, "根绑定（表达式留空）暴露目标当前值；派生绑定用受限算术表达式引用其它绑定 id，例如 1 - penX / 250。支持 + - * / % ^、比较、三元、min/max/clamp/round/sin/cos。", "Root bindings (empty expression) expose the target value; derived bindings use restricted arithmetic over other binding ids, e.g. 1 - penX / 250.")}
      </p>
      {graph.diagnostics.length > 0 ? (
        <div className="error-box" data-testid="binding-diagnostics">
          {graph.diagnostics.map((item, index) => (
            <div key={`${item.code}-${index}`}><strong>{item.code}</strong> · {item.message}</div>
          ))}
        </div>
      ) : null}
      {bindings.length === 0 ? <div className="empty">{pick(lang, "还没有参数绑定。", "No parameter bindings yet.")}</div> : null}
      {bindings.map((binding) => {
        const node = graph.nodes.find((item) => item.id === binding.id);
        const deps = graph.edges.filter((edge) => edge.to === binding.id).map((edge) => edge.from);
        const dependents = graph.edges.filter((edge) => edge.from === binding.id).map((edge) => edge.to);
        return (
          <BindingRow
            key={binding.id}
            binding={binding}
            targetText={targetText(binding)}
            value={node?.value}
            deps={deps}
            dependents={dependents}
            lang={lang}
          />
        );
      })}
      {graph.edges.length > 0 ? (
        <div className="panel-block" data-testid="binding-graph" style={{ padding: 8 }}>
          <strong>{pick(lang, "依赖边", "Dependency edges")}</strong>
          <ul>
            {graph.edges.map((edge, index) => (
              <li key={`${edge.from}-${edge.to}-${index}`} className="mono">{edge.from} → {edge.to}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="divider" />
      <div className="section-title">{pick(lang, "新增绑定", "Add binding")}</div>
      <div className="field-grid">
        <label className="field">
          <span className="field-label">{pick(lang, "绑定 id", "Binding id")}</span>
          <input className="input mono" data-testid="binding-new-id" value={bindingId} onChange={(e) => setBindingId(e.target.value)} placeholder="penX" />
        </label>
        <label className="field">
          <span className="field-label">{pick(lang, "目标类型", "Target kind")}</span>
          <select className="input select" data-testid="binding-new-kind" value={targetKind} onChange={(e) => setTargetKind(e.target.value as typeof targetKind)}>
            <option value="svgKeyframe">svgKeyframe</option>
            <option value="svgNodeProperty">svgNodeProperty</option>
            <option value="elementRect">elementRect</option>
          </select>
        </label>
        <label className="field">
          <span className="field-label">sceneId</span>
          <input className="input mono" value={sceneId} onChange={(e) => setSceneId(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">elementId</span>
          <input className="input mono" value={elementId} onChange={(e) => setElementId(e.target.value)} />
        </label>
        {targetKind === "svgKeyframe" ? (
          <>
            <label className="field">
              <span className="field-label">trackId</span>
              <input className="input mono" data-testid="binding-new-track" value={trackId} onChange={(e) => setTrackId(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">frame</span>
              <input className="input" type="number" min={0} value={frame} onChange={(e) => setFrame(Math.max(0, Number(e.target.value) || 0))} />
            </label>
          </>
        ) : null}
        {targetKind === "svgNodeProperty" ? (
          <>
            <label className="field">
              <span className="field-label">nodeId</span>
              <input className="input mono" value={nodeId} onChange={(e) => setNodeId(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">property</span>
              <select className="input select" value={nodeProperty} onChange={(e) => setNodeProperty(e.target.value as typeof nodeProperty)}>
                {["x", "y", "scaleX", "scaleY", "rotation", "anchorX", "anchorY"].map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
          </>
        ) : null}
        {targetKind === "elementRect" ? (
          <label className="field">
            <span className="field-label">rect property</span>
            <select className="input select" value={rectProperty} onChange={(e) => setRectProperty(e.target.value as typeof rectProperty)}>
              {["x", "y", "w", "h"].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
        ) : null}
      </div>
      <label className="field">
        <span className="field-label">{pick(lang, "表达式（留空 = 根参数）", "Expression (empty = root parameter)")}</span>
        <input className="input mono" data-testid="binding-new-expression" value={expression} onChange={(e) => setExpression(e.target.value)} placeholder="1 - penX / 250" />
      </label>
      <button type="button" className="btn btn-small btn-primary" data-testid="binding-add" onClick={addBinding}>
        ＋ {pick(lang, "添加绑定", "Add binding")}
      </button>
    </div>
  );
}

function DiagnosticsTab() {
  const store = useStudioStore();
  const s = useStudioSelector((state) => ({
    lang: state.lang,
    spec: state.spec,
    compileDiagnostics: state.compileDiagnostics,
    schemaDiagnostics: state.schemaDiagnostics,
    lint: state.lint,
    missingAssets: state.missingAssets,
    errorCount: state.errorCount,
    warningCount: state.warningCount,
  }));
  const lang = s.lang;
  const [filter, setFilter] = useState<"all" | "error" | "warning">("all");
  const [serverCheck, setServerCheck] = useState<string | null>(null);
  const items: { key: string; severity: Diagnostic["severity"] | "missing"; source: string; diagnostic: Diagnostic; missing?: { assetId: string; localPath: string } }[] = [
    ...s.schemaDiagnostics.map((d, i) => ({ key: `schema-${i}`, severity: d.severity, source: "schema", diagnostic: d })),
    ...s.compileDiagnostics.map((d, i) => ({ key: `compile-${i}`, severity: d.severity, source: "compiler", diagnostic: d })),
    ...s.lint.diagnostics.map((d, i) => ({ key: `lint-${i}`, severity: d.severity, source: "design-lint", diagnostic: d })),
    ...s.missingAssets.map((m, i) => ({
      key: `missing-${i}`,
      severity: "error" as const,
      source: "assets",
      diagnostic: { severity: "error" as const, code: "ASSET_MISSING", message: `素材 ${m.assetId} 文件缺失: public/${m.localPath}` },
      missing: { assetId: m.assetId, localPath: m.localPath },
    })),
  ].filter((item) => (filter === "all" ? true : item.severity === filter));

  const jump = (item: (typeof items)[number]) => {
    const d = item.diagnostic;
    if (d.sceneId) {
      store.selectScene(d.sceneId, false);
      if (d.actionId) store.selectAction(d.actionId, d.sceneId);
      else if (d.elementId) store.selectElement(d.elementId);
      store.setView("workspace");
      return;
    }
    if (item.missing) {
      store.setLeftTab("assets");
      store.toast("info", pick(lang, `检查素材 ${item.missing.localPath}`, `Check asset ${item.missing.localPath}`));
      return;
    }
    if (d.message.includes("TRANSITION") || d.message.includes("转场")) {
      store.setView("workspace");
    }
  };

  return (
    <div className="stack">
      <div className="row between">
        <strong className="section-title">{pick(lang, "诊断与质检", "Diagnostics & QA")}</strong>
        <button
          type="button"
          className="btn btn-small"
          onClick={async () => {
            try {
              const result = await api.validate(s.spec);
              setServerCheck(
                pick(
                  lang,
                  `服务端复核：编译诊断 ${result.compileDiagnostics.length} 条 · 设计审查 ${result.lint.diagnostics.length} 条 · 缺失素材 ${result.missingAssets.length} 个`,
                  `Server check: ${result.compileDiagnostics.length} compile · ${result.lint.diagnostics.length} lint · ${result.missingAssets.length} missing`,
                ),
              );
            } catch (error) {
              setServerCheck((error as Error).message);
            }
          }}
        >
          {pick(lang, "运行诊断", "Run diagnostics")}
        </button>
      </div>
      <div className="row gap wrap">
        {(["all", "error", "warning"] as const).map((value) => (
          <button key={value} type="button" className={`chip ${filter === value ? "is-on" : ""}`} onClick={() => setFilter(value)}>
            {value === "all" ? pick(lang, "全部", "All") : value === "error" ? pick(lang, "错误", "Errors") : pick(lang, "警告", "Warnings")}
          </button>
        ))}
        <span className="muted">{pick(lang, `共 ${items.length} 条`, `${items.length} items`)}</span>
      </div>
      {serverCheck ? <div className="notice-text">{serverCheck}</div> : null}
      {s.errorCount > 0 ? <div className="error-text">{pick(lang, "存在错误：渲染会被阻止，直到修复。", "Errors block rendering until fixed.")}</div> : null}
      {s.warningCount > 0 && s.errorCount === 0 ? <div className="warn-text">{pick(lang, "仅有警告：渲染前需在渲染中心确认。", "Warnings only: confirm in Render center before rendering.")}</div> : null}
      <div className="diag-list">
        {items.length === 0 ? <div className="ok-box">{pick(lang, "没有诊断问题。", "No diagnostics.")}</div> : null}
        {items.map((item) => (
          <button key={item.key} type="button" className={`diag-row sev-${item.severity}`} onClick={() => jump(item)} title={pick(lang, "点击定位", "Click to locate")}>
            <span className="diag-sev">{item.severity === "error" ? "✕" : item.severity === "warning" ? "!" : item.severity === "missing" ? "?" : "i"}</span>
            <span className="diag-body">
              <span className="diag-code">
                {item.source} · {item.diagnostic.code}
                {item.diagnostic.sceneId ? ` · ${item.diagnostic.sceneId}` : ""}
                {item.diagnostic.actionId ? ` / ${item.diagnostic.actionId}` : ""}
                {item.diagnostic.elementId ? ` / ${item.diagnostic.elementId}` : ""}
              </span>
              <span className="diag-msg">{item.diagnostic.message}</span>
            </span>
          </button>
        ))}
      </div>
      <details>
        <summary>{pick(lang, "对比度审查（WCAG，当前主题）", "Contrast audit (current theme)")}</summary>
        <div className="contrast-list">
          {s.lint.contrast.map((entry) => (
            <div key={entry.name} className="contrast-row">
              <span className={`contrast-level lvl-${entry.level}`}>{entry.level}</span>
              <span>{entry.name}</span>
              <span className="mono">{entry.ratio.toFixed(2)}:1</span>
            </div>
          ))}
        </div>
      </details>
      <p className="hint-text">
        {pick(lang, "错误来自 schema、编译器与素材检查；警告来自设计审查（对比度、重叠、字幕长度、可见时长、小字）。没有虚构评分。", "Errors come from schema, compiler and asset checks; warnings from design lint. No fabricated scores.")}
      </p>
    </div>
  );
}
