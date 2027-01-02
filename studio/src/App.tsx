import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SceneElement } from "../../src/schema/elements";
import { CanvasArea } from "./components/CanvasArea";
import { CommandPalette, type PaletteAction } from "./components/CommandPalette";
import { RecoveryBanner, Toasts } from "./components/Feedback";
import { Inspector } from "./components/Inspector";
import { LeftPanel } from "./components/LeftPanel";
import { Dialogs } from "./components/Modals";
import { RenderCenter } from "./components/RenderCenter";
import { StatusBar } from "./components/StatusBar";
import { StoryboardView } from "./components/StoryboardView";
import { TimelineView } from "./components/TimelineView";
import { TopBar, type DialogKind } from "./components/TopBar";
import { PmBridgeLayer } from "./pmNode/PmBridgeUi";
import { setPmService } from "./pmNode/instance";
import { ProgramatterService } from "./pmNode/service";
import { isTypingTarget, pick } from "./i18n";
import { StudioStore } from "./store";
import { shallowEqual, StudioProvider, useStudioSelector, useStudioStore } from "./useStudio";

export function App() {
  const storeRef = useRef<StudioStore | null>(null);
  const serviceRef = useRef<ProgramatterService | null>(null);
  if (!storeRef.current) storeRef.current = new StudioStore();
  const store = storeRef.current;
  if (!serviceRef.current) {
    serviceRef.current = new ProgramatterService(store);
    setPmService(serviceRef.current);
  }
  useEffect(() => {
    const service = serviceRef.current;
    if (!service) return;
    const params = new URLSearchParams(window.location.search);
    const explicitUrl = params.get("pmNode") ?? undefined;
    void service.connectFromConfig(
      explicitUrl
        ? {
            url: explicitUrl,
            token: params.get("pmToken") ?? undefined,
            siteId: params.get("pmSiteId") ?? "techshort-studio",
            pollWaitMs: Number(params.get("pmPollWaitMs") ?? 15000),
          }
        : undefined,
    );
    return () => {
      setPmService(null);
      service.dispose();
    };
  }, []);
  return (
    <StudioProvider store={store}>
      <Shell />
      <PmBridgeLayer />
    </StudioProvider>
  );
}

function Shell() {
  const store = useStudioStore();
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const clipboardRef = useRef<SceneElement | null>(null);
  const layout = useStudioSelector(
    (state) => ({
      uiTheme: state.uiTheme,
      focusMode: state.focusMode,
      view: state.view,
      leftWidth: state.leftWidth,
      rightWidth: state.rightWidth,
      timelineHeight: state.timelineHeight,
    }),
    shallowEqual,
  );

  useEffect(() => {
    void store.boot();
  }, [store]);

  // beforeunload warning for unsaved changes.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (store.getState().dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [store]);

  const handleSave = useCallback(async () => {
    const st = store.getState();
    if (!st.spec) return;
    if (st.projectPath && st.projectPath.startsWith("studio/projects/")) {
      await store.saveTo(st.projectPath);
    } else {
      setDialog("saveAs");
    }
  }, [store]);

  const submitQuickRender = useCallback(
    async (mode: "still" | "video", seconds?: number) => {
      const st = store.getState();
      if (!st.spec || !st.timeline) return;
      if (st.errorCount > 0) {
        store.toast("error", pick(st.lang, "存在编译/schema 错误，无法渲染。", "Compile/schema errors block rendering."));
        return;
      }
      const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(6, 12);
      if (mode === "still") {
        await store.submitRender({
          mode: "still",
          outputPath: `out/${st.spec.id}-f${st.playhead}-${stamp}.png`,
          frame: Math.min(st.timeline.durationInFrames - 1, st.playhead),
          scale: 1,
        });
      } else {
        const from = seconds ? Math.min(st.timeline.durationInFrames - 1, st.playhead) : 0;
        const to = seconds ? Math.min(st.timeline.durationInFrames, from + Math.round(seconds * st.timeline.fps)) : st.timeline.durationInFrames;
        await store.submitRender({ mode: "video", outputPath: `out/${st.spec.id}-${seconds ? `${seconds}s-` : "full-"}${stamp}.mp4`, from, to, crf: 19, concurrency: 2, scale: 1, loudnorm: true });
      }
      store.setView("render");
    },
    [store],
  );

  const nudgeSelected = useCallback(
    (dx: number, dy: number) => {
      const st = store.getState();
      const elId = st.selection.elementId;
      const sceneId = st.selection.sceneId;
      if (!elId || !sceneId || !st.spec) return;
      if (st.editorLocked.includes(elId)) {
        store.toast("warn", pick(st.lang, "元素已锁定，无法微调。", "Element is locked."));
        return;
      }
      store.updateSpec((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        const el = scene?.elements.find((e) => e.id === elId);
        if (!el) return;
        el.rect.x = Math.max(0, Math.min(draft.output.width - el.rect.w, el.rect.x + dx));
        el.rect.y = Math.max(0, Math.min(draft.output.height - el.rect.h, el.rect.y + dy));
      }, "nudge-element");
    },
    [store],
  );

  // Global shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = store.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (key === "escape") {
        if (paletteOpen || dialog) return; // dialogs handle their own Escape
        if (st.focusMode) {
          store.toggleFocusMode();
          return;
        }
        if ((st.selection.elementIds ?? []).length > 0 || (st.selection.actionIds ?? []).length > 0) {
          store.clearSelection();
          return;
        }
      }
      if (mod && key === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
        setDialog(null);
        return;
      }
      if (paletteOpen) return;
      if (isTypingTarget(e.target)) return;
      if (mod && key === "s") {
        e.preventDefault();
        void handleSave();
        return;
      }
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if (mod && key === "y") {
        e.preventDefault();
        store.redo();
        return;
      }
      if (mod && key === "d") {
        e.preventDefault();
        if (st.selection.actionId) store.duplicateSelectedActions();
        else if (st.selection.elementId) store.duplicateSelectedElements();
        return;
      }
      if (mod && key === "c") {
        const scene = st.spec?.scenes.find((s) => s.id === st.selection.sceneId);
        const el = scene?.elements.find((item) => item.id === st.selection.elementId);
        if (el) {
          clipboardRef.current = structuredClone(el) as SceneElement;
          store.toast("info", pick(st.lang, `已复制元素 ${el.id}（Ctrl+V 粘贴）`, `Copied ${el.id} (Ctrl+V to paste)`));
        }
        return;
      }
      if (mod && key === "v") {
        if (clipboardRef.current) store.pasteElement(clipboardRef.current);
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        store.togglePlay();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (st.selection.actionId) {
          e.preventDefault();
          store.deleteSelectedActions();
        } else if (st.selection.elementId) {
          e.preventDefault();
          store.deleteSelectedElements();
        }
        return;
      }
      if (e.key === "Home") {
        e.preventDefault();
        store.seekTo(0);
        return;
      }
      if (e.key === "End") {
        e.preventDefault();
        if (st.timeline) store.seekTo(st.timeline.durationInFrames - 1);
        return;
      }
      if (e.altKey && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        nudgeSelected(dx, dy);
        return;
      }
      if (st.selection.actionId && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        store.moveSelectedActions(e.key === "ArrowLeft" ? -step : step);
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        store.nudgePlayhead(e.shiftKey ? -10 : -1);
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        store.nudgePlayhead(e.shiftKey ? 10 : 1);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        store.nudgePlayhead(e.shiftKey ? -10 : -1);
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        store.nudgePlayhead(e.shiftKey ? 10 : 1);
        return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store, dialog, paletteOpen, handleSave, nudgeSelected]);

  const paletteActions: PaletteAction[] = useMemo(() => {
    if (!paletteOpen) return [];
    const st = store.getState();
    const lang = st.lang;
    const hasSpec = Boolean(st.spec);
    const sel = st.selection;
    const actions: PaletteAction[] = [
      { id: "view-workspace", group: pick(lang, "视图", "View"), label: pick(lang, "工作区 Workspace", "Workspace"), run: () => store.setView("workspace") },
      { id: "view-storyboard", group: pick(lang, "视图", "View"), label: pick(lang, "分镜 Storyboard", "Storyboard"), run: () => store.setView("storyboard") },
      { id: "view-timeline", group: pick(lang, "视图", "View"), label: pick(lang, "时间轴 Timeline", "Timeline"), run: () => store.setView("timeline") },
      { id: "view-render", group: pick(lang, "视图", "View"), label: pick(lang, "渲染中心 Render", "Render center"), run: () => store.setView("render") },
      { id: "save", group: pick(lang, "项目", "Project"), label: pick(lang, "保存", "Save"), hint: "Ctrl+S", run: () => void handleSave() },
      { id: "save-as", group: pick(lang, "项目", "Project"), label: pick(lang, "另存为 / 导出项目包", "Save as / export"), run: () => setDialog("saveAs") },
      { id: "open", group: pick(lang, "项目", "Project"), label: pick(lang, "打开项目…", "Open project…"), run: () => setDialog("open") },
      { id: "new", group: pick(lang, "项目", "Project"), label: pick(lang, "新建项目…", "New project…"), run: () => setDialog("new") },
      { id: "snapshots", group: pick(lang, "项目", "Project"), label: pick(lang, "快照与回滚…", "Snapshots…"), run: () => setDialog("snapshots") },
      { id: "undo", group: pick(lang, "编辑", "Edit"), label: pick(lang, "撤销", "Undo"), hint: "Ctrl+Z", run: () => store.undo() },
      { id: "redo", group: pick(lang, "编辑", "Edit"), label: pick(lang, "重做", "Redo"), hint: "Ctrl+Shift+Z", run: () => store.redo() },
      { id: "play", group: pick(lang, "播放", "Playback"), label: pick(lang, "播放 / 暂停", "Play / pause"), hint: "Space", run: () => store.togglePlay() },
      { id: "loop", group: pick(lang, "播放", "Playback"), label: pick(lang, "切换循环（配合 In/Out）", "Toggle loop (In/Out)"), run: () => store.toggleLoop() },
      { id: "in", group: pick(lang, "播放", "Playback"), label: pick(lang, "将入点设在播放头", "Set In at playhead"), run: () => store.setInFrame(st.playhead) },
      { id: "out", group: pick(lang, "播放", "Playback"), label: pick(lang, "将出点设在播放头", "Set Out at playhead"), run: () => store.setOutFrame(st.playhead) },
      { id: "diag", group: pick(lang, "质检", "QA"), label: pick(lang, "查看诊断", "Show diagnostics"), run: () => { store.setView("workspace"); store.setRightTab("diagnostics"); } },
      { id: "json", group: pick(lang, "质检", "QA"), label: pick(lang, "打开 JSON 编辑", "Open JSON editor"), run: () => { store.setView("workspace"); store.setRightTab("json"); } },
      { id: "thumbs", group: pick(lang, "分镜", "Storyboard"), label: pick(lang, "生成场景缩略图", "Generate scene thumbnails"), run: () => void store.generateThumbnails() },
      { id: "safe", group: pick(lang, "画布", "Canvas"), label: pick(lang, "切换安全区参考线", "Toggle safe-area guides"), run: () => store.setFlag("showSafe", !st.showSafe) },
      { id: "grid", group: pick(lang, "画布", "Canvas"), label: pick(lang, "切换网格", "Toggle grid"), run: () => store.setFlag("showGrid", !st.showGrid) },
      { id: "cover", group: pick(lang, "画布", "Canvas"), label: pick(lang, "切换 cover-safe 边距", "Toggle cover-safe margins"), run: () => store.setFlag("showCover", !st.showCover) },
      { id: "boxes", group: pick(lang, "画布", "Canvas"), label: pick(lang, "切换元素选择框", "Toggle element boxes"), run: () => store.setFlag("showBoxes", !st.showBoxes) },
      { id: "fit", group: pick(lang, "画布", "Canvas"), label: pick(lang, "画布适配 100%", "Reset canvas zoom"), run: () => store.setCanvasZoom(1) },
      { id: "focus", group: pick(lang, "画布", "Canvas"), label: pick(lang, "专注预览（隐藏面板）", "Focus preview (hide panels)"), run: () => store.toggleFocusMode() },
      { id: "lang", group: pick(lang, "界面", "UI"), label: pick(lang, "切换语言 中文 / English", "Switch language 中文 / English"), run: () => store.setLang(lang === "zh" ? "en" : "zh") },
      { id: "theme", group: pick(lang, "界面", "UI"), label: pick(lang, "切换界面主题", "Toggle UI theme"), run: () => store.setUiTheme(st.uiTheme === "dark" ? "light" : "dark") },
      { id: "reset-layout", group: pick(lang, "界面", "UI"), label: pick(lang, "恢复默认布局", "Reset layout"), run: () => store.resetLayout() },
      { id: "shortcuts", group: pick(lang, "界面", "UI"), label: pick(lang, "查看快捷键", "Show shortcuts"), run: () => setDialog("shortcuts") },
    ];
    if (hasSpec) {
      actions.push(
        { id: "relayout", group: pick(lang, "编辑", "Edit"), label: pick(lang, "按当前画布重排元素", "Relayout for current canvas"), run: () => store.applyRelayout() },
        { id: "still", group: pick(lang, "渲染", "Render"), label: pick(lang, "渲染当前帧 PNG", "Render current frame PNG"), run: () => void submitQuickRender("still") },
        { id: "video-full", group: pick(lang, "渲染", "Render"), label: pick(lang, "渲染全片 MP4", "Render full MP4"), run: () => void submitQuickRender("video") },
        { id: "video-6s", group: pick(lang, "渲染", "Render"), label: pick(lang, "从播放头渲染 6 秒 MP4", "Render 6s MP4 from playhead"), run: () => void submitQuickRender("video", 6) },
      );
    }
    if (sel.elementId) {
      actions.push(
        { id: "dup-el", group: pick(lang, "选中元素", "Element"), label: pick(lang, `复制元素 ${sel.elementId}`, `Duplicate ${sel.elementId}`), run: () => sel.elementId && store.duplicateElement(sel.elementId) },
        { id: "del-el", group: pick(lang, "选中元素", "Element"), label: pick(lang, `删除元素 ${sel.elementId}`, `Delete ${sel.elementId}`), run: () => sel.elementId && store.removeElement(sel.elementId) },
        { id: "add-focus", group: pick(lang, "选中元素", "Element"), label: pick(lang, "添加聚焦动作（active）", "Add focus action (active)"), run: () => store.addAction("focus") },
        { id: "add-enter", group: pick(lang, "选中元素", "Element"), label: pick(lang, "添加入场预设", "Add enter preset"), run: () => store.addAction("enter") },
        { id: "add-exit", group: pick(lang, "选中元素", "Element"), label: pick(lang, "添加退场预设", "Add exit preset"), run: () => store.addAction("exit") },
        { id: "add-camera", group: pick(lang, "选中元素", "Element"), label: pick(lang, "添加镜头推进", "Add camera push-in"), run: () => store.addAction("camera") },
      );
    }
    return actions;
  }, [paletteOpen, store, handleSave, submitQuickRender]);

  const startResize = (kind: "left" | "right" | "timeline") => (ev: React.PointerEvent) => {
    ev.preventDefault();
    const move = (e: PointerEvent) => {
      if (kind === "left") store.setPanelSize("left", e.clientX);
      else if (kind === "right") store.setPanelSize("right", window.innerWidth - e.clientX);
      else store.setPanelSize("timeline", window.innerHeight - e.clientY - 28);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("is-resizing");
    };
    document.body.classList.add("is-resizing");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const hideInspector = layout.focusMode || layout.view === "render" || layout.view === "storyboard";
  const showLeft = !layout.focusMode && layout.view !== "render";
  const showTimeline = !layout.focusMode && layout.view !== "render";

  return (
    <div
      className={`app ${layout.focusMode ? "is-focus" : ""}`}
      data-ui-theme={layout.uiTheme}
      data-view={layout.view}
      style={{
        ["--left-w" as string]: `${layout.leftWidth}px`,
        ["--right-w" as string]: `${layout.rightWidth}px`,
        ["--tl-h" as string]: `${layout.timelineHeight}px`,
      }}
    >
      <TopBar onDialog={setDialog} onPalette={() => setPaletteOpen(true)} onSave={() => void handleSave()} />
      <RecoveryBanner onAccept={() => void store.acceptRecovery()} onDismiss={() => store.dismissRecovery()} />
      <div className="main-row">
        {showLeft ? <LeftPanel /> : null}
        {showLeft ? <div className="splitter splitter-v splitter-left" role="separator" aria-orientation="vertical" aria-label={pick(store.getState().lang, "调整左面板宽度", "Resize left panel")} onPointerDown={startResize("left")} onDoubleClick={() => store.setPanelSize("left", 252)} /> : null}
        <main className="center-column">
          {layout.view === "render" ? (
            <RenderCenter />
          ) : layout.view === "storyboard" ? (
            <StoryboardView />
          ) : (
            <CanvasArea onDialog={setDialog} />
          )}
        </main>
        {!hideInspector ? (
          <>
            <div className="splitter splitter-v splitter-right" role="separator" aria-orientation="vertical" aria-label={pick(store.getState().lang, "调整右面板宽度", "Resize right panel")} onPointerDown={startResize("right")} onDoubleClick={() => store.setPanelSize("right", 340)} />
            <Inspector />
          </>
        ) : null}
      </div>
      {showTimeline ? (
        <>
          <div className="splitter splitter-h" role="separator" aria-orientation="horizontal" aria-label={pick(store.getState().lang, "调整时间轴高度", "Resize timeline")} onPointerDown={startResize("timeline")} onDoubleClick={() => store.setPanelSize("timeline", 240)} />
          <TimelineView />
        </>
      ) : null}
      <StatusBar />
      <Dialogs dialog={dialog} setDialog={setDialog} />
      {paletteOpen ? <CommandPalette actions={paletteActions} onClose={() => setPaletteOpen(false)} /> : null}
      <Toasts />
    </div>
  );
}
