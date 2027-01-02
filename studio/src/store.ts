import type { PlayerRef } from "@remotion/player";
import { api, ApiError, mediaUrl } from "./api";
import { applyEditorCommand, selectionAfterCommand, type EditorCommand } from "./commands";
import { analyze, assertSpec, clampSceneDuration, defaultAction, runDesignLint, sceneAtFrame } from "./model";
import { createScene, duplicateScene, uniqueId } from "./model";
import { analyze as recompute } from "./model";
import { relayoutSpec } from "../../src/compiler/relayout";
import { safeAreaRect } from "../../src/theme/layout";
import { getTheme } from "../../src/theme/themes";
import { migrateSpec } from "../../src/schema/migrate";
import { VideoSpecSchema, type VideoSpec } from "../../src/schema/spec";
import type { SceneSpec } from "../../src/schema/scene";
import type { AssetRecord, MissingAsset, OpenProjectResult, ProjectSummary, RenderJob, RenderRequest, SnapshotInfo } from "./types";
import type { DesignLintResult } from "../../src/compiler/designLint";
import type { Timeline } from "../../src/compiler/timeline";
import type { Diagnostic } from "../../src/schema/diagnostics";
import type { SvgElement } from "../../src/schema/elements";
import type { SvgKeyframe, SvgProperty, SvgNode, SvgTrack } from "../../src/schema/svg";
import { SvgKeyframeSchema } from "../../src/schema/svg";
import { SvgElementSchema } from "../../src/schema/elements";
import { buildStaggerTracks, type StaggerEasing, type StaggerOrder, type StaggerProperty } from "../../src/motion/stagger";
import { MOTION_PRESET_PROFILES, buildMotionPresetTracks, type MotionPresetKind, type MotionPresetOptions } from "../../src/motion/presetParams";
import { resolveBindings } from "../../src/compiler/bindings";
import { pick, type Lang } from "./i18n";

export type { MotionPresetKind };
export { MOTION_PRESET_PROFILES };

export type ViewName = "workspace" | "storyboard" | "timeline" | "render";
export type RightTab = "props" | "json" | "diagnostics" | "bindings";
export type LeftTab = "projects" | "scenes" | "assets" | "presets";
export type UiTheme = "dark" | "light";

export interface Toast {
  id: number;
  kind: "info" | "ok" | "warn" | "error";
  message: string;
}

export interface Selection {
  sceneId: string | null;
  elementId: string | null;
  /** Multi-selection of elements; elementId is the primary (Inspector) element. */
  elementIds?: string[];
  actionId: string | null;
  /** Multi-selection of actions/keyframes. */
  actionIds?: string[];
  /** Selected narration entry (caption/voice lane). */
  narrationId?: string | null;
  /** Selected background music track. */
  musicSelected?: boolean;
  /** Selected node inside the selected SVG element. */
  svgNodeId?: string | null;
  /** Multi-selection of SVG nodes inside the current element. */
  svgNodeIds?: string[];
  /** Selected SVG property track. */
  svgTrackId?: string | null;
  /** Primary selected SVG keyframe frame. */
  svgKeyframeFrame?: number | null;
}

export interface StudioState {
  booted: boolean;
  bootError: string | null;
  lang: Lang;
  view: ViewName;
  leftTab: LeftTab;
  rightTab: RightTab;
  uiTheme: UiTheme;
  focusMode: boolean;
  leftWidth: number;
  rightWidth: number;
  timelineHeight: number;
  projects: ProjectSummary[];
  assets: AssetRecord[];
  references: Record<string, string[]>;
  projectPath: string | null;
  spec: VideoSpec | null;
  /** Non-destructive preview overlay (stagger / preset live preview). */
  previewSpec: VideoSpec | null;
  previewTimeline: Timeline | null;
  previewLabel: string | null;
  originalSchemaVersion: string | null;
  needsMigration: boolean;
  savedJson: string | null;
  dirty: boolean;
  timeline: Timeline | null;
  compileDiagnostics: Diagnostic[];
  schemaDiagnostics: Diagnostic[];
  lint: DesignLintResult;
  errorCount: number;
  warningCount: number;
  missingAssets: MissingAsset[];
  undoCount: number;
  redoCount: number;
  selection: Selection;
  playhead: number;
  playing: boolean;
  rate: number;
  muted: boolean;
  snapEnabled: boolean;
  showSafe: boolean;
  showGrid: boolean;
  showCover: boolean;
  showBoxes: boolean;
  inFrame: number | null;
  outFrame: number | null;
  loop: boolean;
  canvasZoom: number;
  pxPerFrame: number;
  followPlayhead: boolean;
  editorHidden: Record<string, string[]>;
  editorSolo: Record<string, string>;
  editorLocked: string[];
  expandedScenes: Record<string, boolean>;
  waveforms: Record<string, number[]>;
  jobs: RenderJob[];
  jobPolling: boolean;
  snapshots: SnapshotInfo[];
  thumbnails: Record<string, string>;
  toasts: Toast[];
  pendingRecovery: { path: string; savedAt: string; spec: unknown } | null;
  lastSavedAt: string | null;
  busyAction: string | null;
  recent: string[];
  /** Track-level editor locks (never serialized). */
  trackLocks: Record<string, boolean>;
  /** Track-level preview-only visibility (never serialized). */
  trackHidden: Record<string, boolean>;
  /** Multi-selected SVG keyframes (track id + scene-relative frame). */
  selectedSvgKeys: { trackId: string; frame: number }[];
  /** Expanded SVG tree nodes (editor-only). */
  expandedSvgNodes: Record<string, boolean>;
}

export type TrackKey = "objects" | "actions" | "camera" | "captions" | "audio";

const PREFS_KEY = "techshort-studio-prefs-v1";

interface Prefs {
  lang: Lang;
  uiTheme: UiTheme;
  leftWidth: number;
  rightWidth: number;
  timelineHeight: number;
  view: ViewName;
  leftTab: LeftTab;
  showSafe: boolean;
  showGrid: boolean;
  showBoxes: boolean;
  snapEnabled: boolean;
  followPlayhead: boolean;
  pxPerFrame: number;
}

function defaultPrefs(): Prefs {
  return {
    lang: "zh",
    uiTheme: "dark",
    leftWidth: 252,
    rightWidth: 340,
    timelineHeight: 240,
    view: "workspace",
    leftTab: "projects",
    showSafe: true,
    showGrid: false,
    showBoxes: true,
    snapEnabled: true,
    followPlayhead: true,
    pxPerFrame: 2,
  };
}

function loadPrefs(): Prefs {
  const base = defaultPrefs();
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return {
      ...base,
      ...parsed,
      leftWidth: clampNumber(parsed.leftWidth, 190, 460, base.leftWidth),
      rightWidth: clampNumber(parsed.rightWidth, 260, 520, base.rightWidth),
      timelineHeight: clampNumber(parsed.timelineHeight, 120, 680, base.timelineHeight),
      pxPerFrame: clampNumber(parsed.pxPerFrame, 0.1, 24, base.pxPerFrame),
    };
  } catch {
    return base;
  }
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

// Editor-only side tables (never serialized into the spec).
const editorOnlyKeys = new WeakSet<object>();

function findSvgNode(nodes: SvgNode[], id: string): SvgNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findSvgNode(node.children, id);
    if (nested) return nested;
  }
  return null;
}

export class StudioStore {
  state: StudioState;
  private listeners = new Set<() => void>();
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private playerRef: PlayerRef | null = null;
  private recoveryTimer: number | null = null;
  private lintTimer: number | null = null;
  private lintSeq = 0;
  private jobTimer: number | null = null;
  private jobEventSource: EventSource | null = null;
  private toastSeq = 0;
  private prefs: Prefs;

  constructor() {
    this.prefs = loadPrefs();
    this.state = {
      booted: false,
      bootError: null,
      lang: this.prefs.lang,
      view: this.prefs.view,
      leftTab: this.prefs.leftTab,
      rightTab: "props",
      uiTheme: this.prefs.uiTheme,
      focusMode: false,
      leftWidth: this.prefs.leftWidth,
      rightWidth: this.prefs.rightWidth,
      timelineHeight: this.prefs.timelineHeight,
      projects: [],
      assets: [],
      references: {},
      projectPath: null,
      spec: null,
      previewSpec: null,
      previewTimeline: null,
      previewLabel: null,
      originalSchemaVersion: null,
      needsMigration: false,
      savedJson: null,
      dirty: false,
      timeline: null,
      compileDiagnostics: [],
      schemaDiagnostics: [],
      lint: { ok: true, diagnostics: [], contrast: [], checked: { scenes: 0, elements: 0, captions: 0 } },
      errorCount: 0,
      warningCount: 0,
      missingAssets: [],
      undoCount: 0,
      redoCount: 0,
      selection: { sceneId: null, elementId: null, actionId: null },
      playhead: 0,
      playing: false,
      rate: 1,
      muted: false,
      snapEnabled: this.prefs.snapEnabled,
      showSafe: this.prefs.showSafe,
      showGrid: this.prefs.showGrid,
      showCover: true,
      showBoxes: this.prefs.showBoxes,
      inFrame: null,
      outFrame: null,
      loop: false,
      canvasZoom: 1,
      pxPerFrame: this.prefs.pxPerFrame,
      followPlayhead: this.prefs.followPlayhead,
      editorHidden: {},
      editorSolo: {},
      editorLocked: [],
      expandedScenes: {},
      waveforms: {},
      jobs: [],
      jobPolling: false,
      snapshots: [],
      thumbnails: {},
      toasts: [],
      pendingRecovery: null,
      lastSavedAt: null,
      busyAction: null,
      recent: [],
      trackLocks: {},
      trackHidden: {},
      selectedSvgKeys: [],
      expandedSvgNodes: {},
    };
    void editorOnlyKeys;
  }

  // ---------- subscription ----------
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): StudioState => this.state;

  private set(patch: Partial<StudioState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private persistPrefs(patch: Partial<Prefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch {
      // storage may be unavailable; prefs stay in memory
    }
  }

  // ---------- toasts ----------
  toast(kind: Toast["kind"], message: string): void {
    const id = ++this.toastSeq;
    this.set({ toasts: [...this.state.toasts, { id, kind, message }] });
    window.setTimeout(() => this.dismissToast(id), kind === "error" ? 7000 : 4000);
  }

  dismissToast(id: number): void {
    this.set({ toasts: this.state.toasts.filter((t) => t.id !== id) });
  }

  private fail(error: unknown): void {
    if (error instanceof ApiError) this.toast("error", `${error.code}: ${error.message}`);
    else this.toast("error", (error as Error).message);
  }

  // ---------- boot ----------
  async boot(): Promise<void> {
    try {
      const [projectsRes, assetsRes, jobsRes] = await Promise.all([
        api.projects(),
        api.assets(),
        api.jobs().catch(() => ({ jobs: [] as RenderJob[] })),
      ]);
      const recent = this.loadRecent();
      this.set({
        booted: true,
        projects: projectsRes.projects,
        assets: assetsRes.assets,
        references: assetsRes.references,
        jobs: jobsRes.jobs,
        recent,
      });
      const active = jobsRes.jobs.some((j) => j.status === "queued" || j.status === "running");
      this.set({ jobPolling: active });
      this.connectRenderEvents();
      if (active && !this.jobEventSource) this.startJobPolling();
    } catch (error) {
      this.set({ booted: true, bootError: (error as Error).message });
    }
  }

  private loadRecent(): string[] {
    try {
      const raw = JSON.parse(localStorage.getItem("techshort-studio-recent") ?? "[]") as unknown;
      return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
    } catch {
      return [];
    }
  }

  private pushRecent(path: string): string[] {
    const recent = [path, ...this.state.recent.filter((p) => p !== path)].slice(0, 12);
    try {
      localStorage.setItem("techshort-studio-recent", JSON.stringify(recent));
    } catch {
      // ignore
    }
    return recent;
  }

  async refreshProjects(): Promise<void> {
    try {
      const res = await api.projects();
      this.set({ projects: res.projects });
    } catch (error) {
      this.fail(error);
    }
  }

  async refreshAssets(): Promise<void> {
    try {
      const res = await api.assets();
      this.set({ assets: res.assets, references: res.references });
      this.recomputeMissing();
    } catch (error) {
      this.fail(error);
    }
  }

  setBusy(action: string | null): void {
    this.set({ busyAction: action });
  }

  // ---------- project open/close ----------
  private missingFor(spec: VideoSpec, assets: AssetRecord[], references: Record<string, string[]>): MissingAsset[] {
    const present = new Set(assets.map((a) => a.path));
    void references;
    return spec.assets
      .filter((asset) => !present.has(asset.localPath))
      .map((asset) => ({ assetId: asset.id, localPath: asset.localPath, usedBy: [] }));
  }

  private recomputeMissing(): void {
    const spec = this.state.spec;
    if (!spec) return;
    this.set({ missingAssets: this.missingFor(spec, this.state.assets, this.state.references) });
  }

  private applyOpened(opened: OpenProjectResult, keepRecovery = false): void {
    if (!opened.spec) {
      const diagnostics = [...opened.schemaDiagnostics, ...opened.diagnostics];
      const first = diagnostics[0];
      this.toast(
        "error",
        pick(
          this.state.lang,
          `无法打开 ${opened.path}：${first ? `${first.message}${first.path ? ` @${first.path}` : ""}` : "spec 无效"}`,
          `Cannot open ${opened.path}: ${first ? `${first.message}${first.path ? ` @${first.path}` : ""}` : "invalid spec"}`,
        ),
      );
      return;
    }
    const spec = opened.spec;
    const diagnostics = [...opened.schemaDiagnostics, ...opened.diagnostics, ...opened.lint.diagnostics];
    const errorCount = diagnostics.filter((item) => item.severity === "error").length;
    const warningCount = diagnostics.filter((item) => item.severity === "warning").length;
    const initialTimeline = opened.timeline;
    this.cancelLintTimer();
    this.undoStack = [];
    this.redoStack = [];
    const savedJson = JSON.stringify(spec);
    this.set({
      projectPath: opened.path,
      spec,
      previewSpec: null,
      previewTimeline: null,
      previewLabel: null,
      originalSchemaVersion: opened.originalSchemaVersion ?? spec.schemaVersion,
      needsMigration: Boolean(opened.needsMigration),
      savedJson,
      dirty: false,
      timeline: initialTimeline,
      compileDiagnostics: opened.diagnostics,
      schemaDiagnostics: opened.schemaDiagnostics,
      lint: opened.lint,
      errorCount,
      warningCount,
      missingAssets: opened.missingAssets,
      undoCount: 0,
      redoCount: 0,
      selection: {
        sceneId: opened.timeline?.scenes[0]?.id ?? spec.scenes[0]?.id ?? null,
        elementId: null,
        actionId: null,
      },
      playhead: 0,
      playing: false,
      inFrame: null,
      outFrame: null,
      loop: false,
      thumbnails: {},
      snapshots: [],
      pendingRecovery:
        !keepRecovery && opened.recovery && JSON.stringify(opened.recovery.spec) !== savedJson
          ? { path: opened.path, savedAt: opened.recovery.savedAt, spec: opened.recovery.spec }
          : null,
      recent: this.pushRecent(opened.path),
      editorHidden: {},
      editorSolo: {},
      editorLocked: [],
      trackLocks: {},
      trackHidden: {},
      selectedSvgKeys: [],
      expandedSvgNodes: {},
      lastSavedAt: null,
    } as Partial<StudioState>);
    this.set({ dirty: false });
    if (initialTimeline && initialTimeline.durationInFrames > 0) {
      window.setTimeout(() => this.seekTo(0), 0);
    }
    void this.loadSnapshots(spec.id);
  }

  async openProject(path: string, opts: { skipDirtyCheck?: boolean } = {}): Promise<boolean> {
    if (!opts.skipDirtyCheck && this.state.dirty) {
      const ok = window.confirm(
        pick(this.state.lang, "当前项目有未保存修改，仍要打开其他项目吗？未保存的修改会保留在恢复草稿中。", "The current project has unsaved changes. Open another project anyway? Your draft stays in crash recovery."),
      );
      if (!ok) return false;
    }
    try {
      this.set({ busyAction: "open" });
      const opened = await api.open(path);
      this.applyOpened(opened);
      if (opened.spec) this.toast("ok", pick(this.state.lang, `已打开 ${path}`, `Opened ${path}`));
      return Boolean(opened.spec);
    } catch (error) {
      this.fail(error);
      return false;
    } finally {
      this.set({ busyAction: null });
    }
  }

  async acceptRecovery(): Promise<void> {
    const recovery = this.state.pendingRecovery;
    if (!recovery) return;
    const migrated = migrateSpec(recovery.spec).raw;
    const parsed = VideoSpecSchema.safeParse(migrated);
    if (!parsed.success) {
      this.toast("error", pick(this.state.lang, "恢复草稿未通过 schema 校验，已忽略。", "The recovery draft failed schema validation and was ignored."));
      this.set({ pendingRecovery: null });
      return;
    }
    const analysis = recompute(parsed.data);
    this.undoStack.push(this.state.savedJson ?? JSON.stringify(parsed.data));
    this.redoStack = [];
    this.set({
      spec: parsed.data,
      timeline: analysis.timeline ?? this.state.timeline,
      compileDiagnostics: analysis.compileDiagnostics,
      schemaDiagnostics: analysis.schemaDiagnostics,
      lint: analysis.lint,
      errorCount: analysis.errorCount,
      warningCount: analysis.warningCount,
      dirty: JSON.stringify(parsed.data) !== this.state.savedJson,
      undoCount: this.undoStack.length,
      redoCount: 0,
      pendingRecovery: null,
    });
    this.toast("ok", pick(this.state.lang, "已恢复未保存的草稿（撤销可回到磁盘版本前的编辑）。", "Recovered the unsaved draft."));
    void api.clearRecovery(parsed.data.id).catch(() => undefined);
  }

  dismissRecovery(): void {
    this.set({ pendingRecovery: null });
  }

  async createProject(params: { id: string; template: string; topic?: string; themeId?: string }): Promise<boolean> {
    try {
      this.set({ busyAction: "create" });
      const res = await api.create(params);
      await this.refreshProjects();
      await this.openProject(res.path, { skipDirtyCheck: true });
      this.toast("ok", pick(this.state.lang, `已创建 studio/projects/${params.id}.json`, `Created studio/projects/${params.id}.json`));
      return true;
    } catch (error) {
      this.fail(error);
      return false;
    } finally {
      this.set({ busyAction: null });
    }
  }

  async duplicateProject(from: string, newId: string): Promise<boolean> {
    try {
      const res = await api.duplicate(from, newId);
      await this.refreshProjects();
      await this.openProject(res.path, { skipDirtyCheck: true });
      return true;
    } catch (error) {
      this.fail(error);
      return false;
    }
  }

  async saveTo(path: string, confirmOverwriteExamples = false): Promise<boolean> {
    const spec = this.state.spec;
    if (!spec) return false;
    try {
      this.set({ busyAction: "save" });
      const res = await api.save(path, spec, confirmOverwriteExamples);
      const normalized = res.normalizedSpec;
      const analysis = analyze(normalized);
      this.set({
        projectPath: res.path,
        spec: normalized,
        originalSchemaVersion: normalized.schemaVersion,
        needsMigration: false,
        savedJson: JSON.stringify(normalized),
        dirty: false,
        timeline: analysis.timeline ?? this.state.timeline,
        compileDiagnostics: analysis.compileDiagnostics,
        schemaDiagnostics: analysis.schemaDiagnostics,
        lint: analysis.lint,
        errorCount: analysis.errorCount,
        warningCount: analysis.warningCount,
        missingAssets: this.missingFor(normalized, this.state.assets, this.state.references),
        lastSavedAt: new Date().toISOString(),
        snapshots: res.snapshots ?? this.state.snapshots,
        recent: this.pushRecent(res.path),
      });
      this.toast("ok", pick(this.state.lang, `已保存 ${res.path}${res.snapshot ? ` · 已建快照` : ""}`, `Saved ${res.path}${res.snapshot ? " · snapshot created" : ""}`));
      await this.refreshProjects();
      return true;
    } catch (error) {
      this.fail(error);
      return false;
    } finally {
      this.set({ busyAction: null });
    }
  }

  async loadSnapshots(id: string): Promise<void> {
    try {
      const res = await api.snapshots(id);
      if (this.state.spec?.id === id) this.set({ snapshots: res.snapshots });
    } catch {
      // snapshots are optional
    }
  }

  async createSnapshot(): Promise<void> {
    const spec = this.state.spec;
    if (!spec) return;
    try {
      const res = await api.snapshot(spec.id, spec);
      if (this.state.spec?.id === spec.id) this.set({ snapshots: res.snapshots });
      this.toast("ok", pick(this.state.lang, `已创建快照 ${res.snapshot?.file ?? ""}`, `Snapshot ${res.snapshot?.file ?? ""} created`));
    } catch (error) {
      this.fail(error);
    }
  }

  async restoreSnapshot(file: string): Promise<void> {
    const spec = this.state.spec;
    if (!spec) return;
    try {
      const res = await api.restore(spec.id, file);
      await this.refreshProjects();
      const analysis = analyze(res.opened.spec);
      const firstScene = analysis.timeline?.scenes[0]?.id ?? res.opened.spec?.scenes[0]?.id ?? null;
      this.set({
        spec: res.opened.spec,
        projectPath: res.opened.spec ? res.opened.path : this.state.projectPath,
        savedJson: res.opened.spec ? JSON.stringify(res.opened.spec) : this.state.savedJson,
        dirty: false,
        timeline: analysis.timeline ?? this.state.timeline,
        compileDiagnostics: analysis.compileDiagnostics,
        schemaDiagnostics: analysis.schemaDiagnostics,
        lint: analysis.lint,
        errorCount: analysis.errorCount,
        warningCount: analysis.warningCount,
        selection: { sceneId: firstScene, elementId: null, actionId: null },
        playhead: 0,
      });
      this.undoStack = [];
      this.redoStack = [];
      this.set({ undoCount: 0, redoCount: 0 });
      this.toast("ok", pick(this.state.lang, `已从快照 ${file} 恢复`, `Restored snapshot ${file}`));
      await this.loadSnapshots(spec.id);
    } catch (error) {
      this.fail(error);
    }
  }

  // ---------- spec editing + history ----------
  private cancelRecoveryTimer(): void {
    if (this.recoveryTimer !== null) {
      window.clearTimeout(this.recoveryTimer);
      this.recoveryTimer = null;
    }
  }

  private cancelLintTimer(): void {
    this.lintSeq += 1;
    if (this.lintTimer !== null) {
      window.clearTimeout(this.lintTimer);
      this.lintTimer = null;
    }
  }

  private scheduleLint(spec: VideoSpec): void {
    this.cancelLintTimer();
    const seq = this.lintSeq;
    this.lintTimer = window.setTimeout(() => {
      this.lintTimer = null;
      if (seq !== this.lintSeq || this.state.spec !== spec) return;
      const lint = runDesignLint(spec);
      const all = [...this.state.schemaDiagnostics, ...this.state.compileDiagnostics, ...lint.diagnostics];
      this.set({
        lint,
        errorCount: all.filter((d) => d.severity === "error").length,
        warningCount: all.filter((d) => d.severity === "warning").length,
      });
    }, 180);
  }

  /** Once the spec is back in sync with the saved file, stale crash-recovery drafts must go away. */
  private clearRecoveryWhenClean(spec: VideoSpec): void {
    if (this.state.dirty) return;
    this.cancelRecoveryTimer();
    const ids = new Set<string>([spec.id]);
    if (this.state.savedJson) {
      try {
        const savedId = (JSON.parse(this.state.savedJson) as { id?: unknown }).id;
        if (typeof savedId === "string") ids.add(savedId);
      } catch {
        // ignore malformed saved snapshot
      }
    }
    for (const id of ids) void api.clearRecovery(id).catch(() => undefined);
  }

  private scheduleRecovery(spec: VideoSpec): void {
    this.cancelRecoveryTimer();
    this.recoveryTimer = window.setTimeout(() => {
      this.recoveryTimer = null;
      if (this.state.spec?.id === spec.id && this.state.dirty) {
        void api.writeRecovery(spec.id, spec).catch(() => undefined);
      }
    }, 900);
  }

  private setSpecWithHistory(next: VideoSpec, pushHistory: boolean, label?: string): boolean {
    if (this.state.playing) this.pause();
    const parsed = VideoSpecSchema.safeParse(next);
    if (!parsed.success) {
      this.toast(
        "error",
        pick(this.state.lang, `修改未通过 schema 校验：${parsed.error.issues[0]?.message ?? ""}`, `Change failed schema validation: ${parsed.error.issues[0]?.message ?? ""}`),
      );
      return false;
    }
    const resolved = resolveBindings(parsed.data);
    const spec = resolved.ok ? resolved.spec : parsed.data;
    const prev = this.state.spec ? JSON.stringify(this.state.spec) : "";
    if (pushHistory && prev) {
      this.undoStack.push(prev);
      if (this.undoStack.length > 80) this.undoStack.shift();
      this.redoStack = [];
    }
    const analysis = analyze(spec, { skipLint: true, fallbackLint: this.state.lint });
    const nextTimeline = analysis.timeline ?? this.state.timeline;
    const missing = this.missingFor(spec, this.state.assets, this.state.references);
    const savedJson = this.state.savedJson;
    const selection = this.state.selection;
    const stillExists = spec.scenes.some((s) => s.id === selection.sceneId);
    const activeSceneId = stillExists ? selection.sceneId : spec.scenes[0]?.id ?? null;
    const scene = spec.scenes.find((s) => s.id === activeSceneId);
    const elementId = scene?.elements.some((e) => e.id === selection.elementId) ? selection.elementId : null;
    const elementIds = (selection.elementIds ?? []).filter((id) => scene?.elements.some((e) => e.id === id));
    const actionId = scene?.actions.some((a) => a.id === selection.actionId) ? selection.actionId : null;
    const actionIds = (selection.actionIds ?? []).filter((id) => scene?.actions.some((a) => a.id === id));
    const narrationId = spec.narration.some((item) => item.id === selection.narrationId) ? selection.narrationId : null;
    const musicSelected = Boolean(spec.music) && Boolean(selection.musicSelected);
    this.set({
      spec,
      previewSpec: null,
      previewTimeline: null,
      previewLabel: null,
      dirty: savedJson === null ? true : JSON.stringify(spec) !== savedJson,
      timeline: nextTimeline,
      compileDiagnostics: analysis.compileDiagnostics,
      schemaDiagnostics: analysis.schemaDiagnostics,
      lint: analysis.lint,
      errorCount: analysis.errorCount,
      warningCount: analysis.warningCount,
      missingAssets: missing,
      undoCount: this.undoStack.length,
      redoCount: this.redoStack.length,
      selection: { sceneId: activeSceneId, elementId, elementIds, actionId, actionIds, narrationId, musicSelected },
    });
    this.scheduleLint(spec);
    void label;
    this.clearRecoveryWhenClean(spec);
    if (this.state.dirty) this.scheduleRecovery(spec);
    return true;
  }

  /** Applies an immutable edit to the current spec (undoable). */
  updateSpec(recipe: (draft: VideoSpec) => void, label?: string): void {
    const current = this.state.spec;
    if (!current) return;
    const draft = structuredClone(current) as VideoSpec;
    recipe(draft);
    this.setSpecWithHistory(draft, true, label);
  }

  /** Non-undoable variant for continuous drags (used only when committing final state). */
  commitSpec(next: VideoSpec, label?: string): boolean {
    return this.setSpecWithHistory(next, true, label);
  }

  /** Show a non-destructive candidate spec in the Player (no dirty/undo change). */
  beginPreview(nextSpec: VideoSpec, label: string): boolean {
    const parsed = VideoSpecSchema.safeParse(nextSpec);
    if (!parsed.success) {
      this.toast("error", pick(this.state.lang, `预览未通过 schema 校验：${parsed.error.issues[0]?.message ?? ""}`, `Preview failed schema validation: ${parsed.error.issues[0]?.message ?? ""}`));
      return false;
    }
    const resolved = resolveBindings(parsed.data);
    if (!resolved.ok) {
      this.toast("warn", pick(this.state.lang, "预览未应用：绑定校验失败。", "Preview not applied: binding validation failed."));
      return false;
    }
    const analysis = analyze(resolved.spec, { skipLint: true, fallbackLint: this.state.lint });
    if (!analysis.timeline) {
      const first = analysis.compileDiagnostics.find((item) => item.severity === "error");
      this.toast("warn", pick(this.state.lang, `预览未应用：${first?.message ?? "编译失败"}`, `Preview not applied: ${first?.message ?? "compile failed"}`));
      return false;
    }
    if (this.state.playing) this.pause();
    this.set({ previewSpec: resolved.spec, previewTimeline: analysis.timeline, previewLabel: label });
    return true;
  }

  /** Cancel a live preview and restore the committed spec view. */
  cancelPreview(): void {
    if (!this.state.previewSpec) return;
    this.set({ previewSpec: null, previewTimeline: null, previewLabel: null });
  }

  /** Commit the current preview as one undoable edit. */
  applyPreview(): boolean {
    const spec = this.state.previewSpec;
    if (!spec) return false;
    const label = this.state.previewLabel ?? "preview";
    this.set({ previewSpec: null, previewTimeline: null, previewLabel: null });
    const ok = this.setSpecWithHistory(spec, true, label);
    if (ok) this.toast("ok", pick(this.state.lang, "已应用预览（一次撤销可回退）。", "Preview applied (one undo reverts it)."));
    return ok;
  }

  /** Execute several commands as one atomic transaction/undo entry. */
  executeBatch(commands: EditorCommand[], label = "batch"): boolean {
    if (commands.length === 0) return false;
    return this.executeCommand({ type: "batch", commands, label }, { silent: false });
  }

  setBinding(binding: import("../../src/schema/bindings").ParameterBinding): boolean {
    return this.executeCommand({ type: "setBinding", binding }, { silent: false });
  }

  removeBinding(bindingId: string): boolean {
    return this.executeCommand({ type: "removeBinding", bindingId }, { silent: false });
  }

  /**
   * Unified editor transaction: one validated command → at most one history
   * entry. Drag/gesture code calls this once on release; preview stays local.
   */
  executeCommand(command: EditorCommand, opts: { silent?: boolean } = {}): boolean {
    const current = this.state.spec;
    if (!current) return false;
    const trackLocks = this.state.trackLocks;
    const elementCommands = new Set(["addElement", "updateElement", "moveElements", "deleteElements", "duplicateElements", "alignElements", "distributeElements"]);
    if (trackLocks.objects && elementCommands.has(command.type)) {
      if (!opts.silent) this.toast("warn", pick(this.state.lang, "元素轨道已锁定，无法编辑元素。", "Objects track is locked; element editing is blocked."));
      return false;
    }
    if (command.type === "addAction") {
      const kind = command.action.kind;
      const track = kind === "camera" ? "camera" : kind === "caption" ? "captions" : kind === "audio" ? "audio" : "actions";
      if (trackLocks.actions || trackLocks[track]) {
        if (!opts.silent) this.toast("warn", pick(this.state.lang, `轨道 ${track} 已锁定，无法添加动作。`, `Track ${track} is locked; cannot add actions.`));
        return false;
      }
    }
    if ((command.type === "updateNarration" || command.type === "updateMusic") && trackLocks.audio) {
      if (!opts.silent) this.toast("warn", pick(this.state.lang, "音频轨道已锁定，无法编辑旁白/音乐。", "Audio track is locked; narration/music edits are blocked."));
      return false;
    }
    const allElementIds = trackLocks.objects ? current.scenes.flatMap((scene) => scene.elements.map((element) => element.id)) : this.state.editorLocked;
    const actionIds: string[] = [];
    if (trackLocks.actions) actionIds.push(...current.scenes.flatMap((scene) => scene.actions.map((action) => action.id)));
    if (trackLocks.camera) actionIds.push(...current.scenes.flatMap((scene) => scene.actions.filter((action) => action.kind === "camera").map((action) => action.id)));
    if (trackLocks.captions) actionIds.push(...current.scenes.flatMap((scene) => scene.actions.filter((action) => action.kind === "caption").map((action) => action.id)));
    if (trackLocks.audio) actionIds.push(...current.scenes.flatMap((scene) => scene.actions.filter((action) => action.kind === "audio").map((action) => action.id)));
    const result = applyEditorCommand(current, command, {
      lockedElementIds: allElementIds,
      lockedActionIds: actionIds,
    });
    if (!result.ok) {
      if (!opts.silent) this.toast("warn", pick(this.state.lang, `未应用：${result.error}`, `Not applied: ${result.error}`));
      return false;
    }
    const applied = this.setSpecWithHistory(result.spec, true, command.type);
    if (!applied) return false;
    const selection = selectionAfterCommand(command, result);
    if (selection) {
      this.set({
        selection: {
          sceneId: selection.sceneId ?? this.state.selection.sceneId,
          elementId: selection.elementId,
          elementIds: selection.elementIds,
          actionId: selection.actionId,
          actionIds: selection.actionIds,
        },
      });
    }
    if (result.message && !opts.silent && command.type !== "updateElement" && command.type !== "updateAction" && command.type !== "moveAction") {
      this.toast("ok", result.message);
    }
    return true;
  }

  undo(): void {
    const snapshot = this.undoStack.pop();
    if (!snapshot || !this.state.spec) return;
    this.redoStack.push(JSON.stringify(this.state.spec));
    const spec = JSON.parse(snapshot) as VideoSpec;
    const analysis = analyze(spec);
    this.set({
      spec,
      previewSpec: null,
      previewTimeline: null,
      previewLabel: null,
      dirty: this.state.savedJson === null ? true : JSON.stringify(spec) !== this.state.savedJson,
      timeline: analysis.timeline ?? this.state.timeline,
      compileDiagnostics: analysis.compileDiagnostics,
      schemaDiagnostics: analysis.schemaDiagnostics,
      lint: analysis.lint,
      errorCount: analysis.errorCount,
      warningCount: analysis.warningCount,
      missingAssets: this.missingFor(spec, this.state.assets, this.state.references),
      undoCount: this.undoStack.length,
      redoCount: this.redoStack.length,
    });
    this.clearRecoveryWhenClean(spec);
    if (this.state.dirty) this.scheduleRecovery(spec);
  }

  redo(): void {
    const snapshot = this.redoStack.pop();
    if (!snapshot || !this.state.spec) return;
    this.undoStack.push(JSON.stringify(this.state.spec));
    const spec = JSON.parse(snapshot) as VideoSpec;
    const analysis = analyze(spec);
    this.set({
      spec,
      previewSpec: null,
      previewTimeline: null,
      previewLabel: null,
      dirty: this.state.savedJson === null ? true : JSON.stringify(spec) !== this.state.savedJson,
      timeline: analysis.timeline ?? this.state.timeline,
      compileDiagnostics: analysis.compileDiagnostics,
      schemaDiagnostics: analysis.schemaDiagnostics,
      lint: analysis.lint,
      errorCount: analysis.errorCount,
      warningCount: analysis.warningCount,
      missingAssets: this.missingFor(spec, this.state.assets, this.state.references),
      undoCount: this.undoStack.length,
      redoCount: this.redoStack.length,
    });
    this.clearRecoveryWhenClean(spec);
    if (this.state.dirty) this.scheduleRecovery(spec);
  }

  // ---------- selection / playhead / player ----------
  attachPlayer(ref: PlayerRef | null): void {
    if (this.playerRef === ref) return;
    if (this.playerRef) {
      try {
        this.playerRef.removeEventListener("frameupdate", this.onPlayerFrame as never);
        this.playerRef.removeEventListener("play", this.onPlayerPlay as never);
        this.playerRef.removeEventListener("pause", this.onPlayerPause as never);
        this.playerRef.removeEventListener("ended", this.onPlayerPause as never);
      } catch {
        // ignore detach errors
      }
    }
    this.playerRef = ref;
    if (ref) {
      ref.addEventListener("frameupdate", this.onPlayerFrame as never);
      ref.addEventListener("play", this.onPlayerPlay as never);
      ref.addEventListener("pause", this.onPlayerPause as never);
      ref.addEventListener("ended", this.onPlayerPause as never);
    }
  }

  private onPlayerFrame = (event: { detail: { frame: number } }): void => {
    const frame = event.detail.frame;
    if (frame === this.state.playhead) return;
    this.syncPlayhead(frame);
  };

  private onPlayerPlay = (): void => {
    this.set({ playing: true });
  };

  private onPlayerPause = (): void => {
    this.set({ playing: false });
  };

  /** Keeps the active scene in sync while the playhead moves. */
  private syncPlayhead(frame: number): void {
    const timeline = this.state.timeline;
    if (!timeline) return;
    const clamped = Math.max(0, Math.min(timeline.durationInFrames - 1, Math.round(frame)));
    const selectedScene = timeline.scenes.find((scene) => scene.id === this.state.selection.sceneId);
    const selectedContainsFrame = selectedScene && clamped >= selectedScene.range.start && clamped < selectedScene.range.end;
    const sceneId = selectedContainsFrame
      ? (selectedScene as (typeof timeline.scenes)[number]).id
      : (timeline.scenes.find((s) => clamped >= s.range.start && clamped < s.range.end)?.id ?? null);
    const spec = this.state.spec;
    const selection = this.state.selection;
    let nextSelection = selection;
    if (sceneId !== selection.sceneId) {
      const scene = spec?.scenes.find((s) => s.id === sceneId);
      nextSelection = {
        ...selection,
        sceneId,
        elementId: scene?.elements.some((e) => e.id === selection.elementId) ? selection.elementId : null,
        elementIds: (selection.elementIds ?? []).filter((id) => scene?.elements.some((e) => e.id === id)),
        actionId: scene?.actions.some((a) => a.id === selection.actionId) ? selection.actionId : null,
        actionIds: (selection.actionIds ?? []).filter((id) => scene?.actions.some((a) => a.id === id)),
      };
    }
    this.set({ playhead: clamped, selection: nextSelection });
  }

  seekTo(frame: number): void {
    const timeline = this.state.timeline;
    const max = timeline ? timeline.durationInFrames - 1 : 0;
    const target = Math.max(0, Math.min(max, Math.round(frame)));
    this.syncPlayhead(target);
    try {
      this.playerRef?.seekTo(target);
    } catch {
      // player may not be ready yet
    }
  }

  nudgePlayhead(delta: number): void {
    this.seekTo(this.state.playhead + delta);
  }

  togglePlay(): void {
    if (!this.playerRef || !this.state.timeline) return;
    if (this.state.playing) this.playerRef.pause();
    else this.playerRef.play();
  }

  pause(): void {
    this.playerRef?.pause();
  }

  setRate(rate: number): void {
    this.set({ rate });
  }

  async setMuted(muted: boolean): Promise<void> {
    this.set({ muted });
    if (muted) this.playerRef?.mute();
    else this.playerRef?.unmute();
  }

  selectScene(sceneId: string, seek = false): void {
    const spec = this.state.spec;
    const timeline = this.state.timeline;
    if (!spec) return;
    const scene = spec.scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    const selection = { sceneId, elementId: null, elementIds: [], actionId: null, actionIds: [], svgNodeId: null, svgTrackId: null, svgKeyframeFrame: null };
    if (seek) {
      const range = timeline?.scenes.find((s) => s.id === sceneId)?.range;
      this.seekTo(range ? range.start : 0);
    }
    // Keep explicit scene selection even when the target frame sits in the
    // previous scene's transition overlap (playhead sync would otherwise
    // select the earlier scene).
    this.set({ selection });
  }

  selectElement(elementId: string | null, additive = false): void {
    const selection = this.state.selection;
    if (!elementId) {
      this.set({ selection: { ...selection, elementId: null, elementIds: [], svgNodeId: null, svgTrackId: null, svgKeyframeFrame: null } });
      return;
    }
    if (!additive) {
      this.set({ selection: { ...selection, elementId, elementIds: [elementId], actionId: null, actionIds: [], narrationId: null, musicSelected: false, svgNodeId: null, svgTrackId: null, svgKeyframeFrame: null }, selectedSvgKeys: [] });
      return;
    }
    const current = selection.elementIds ?? (selection.elementId ? [selection.elementId] : []);
    const next = current.includes(elementId) ? current.filter((id) => id !== elementId) : [...current, elementId];
    this.set({
      selection: {
        ...selection,
        elementId: next.includes(elementId) ? elementId : (next[next.length - 1] ?? null),
        elementIds: next,
        actionId: null,
        actionIds: [],
        narrationId: null,
        musicSelected: false,
        svgNodeId: null,
        svgTrackId: null,
        svgKeyframeFrame: null,
      },
      selectedSvgKeys: [],
    });
  }

  selectAction(actionId: string | null, sceneId: string | null = null, additive = false): void {    const spec = this.state.spec;
    if (!actionId || !spec) {
      this.set({ selection: { ...this.state.selection, actionId: null, actionIds: [] } });
      return;
    }
    for (const scene of spec.scenes) {
      if (sceneId && scene.id !== sceneId) continue;
      const action = scene.actions.find((a) => a.id === actionId);
      if (action) {
        const targetId = "targetId" in action ? action.targetId : null;
        const exists = targetId && scene.elements.some((e) => e.id === targetId);
        const current = this.state.selection.actionIds ?? (this.state.selection.actionId ? [this.state.selection.actionId] : []);
        const actionIds = additive
          ? current.includes(actionId)
            ? current.filter((id) => id !== actionId)
            : [...current, actionId]
          : [actionId];
        this.set({
          selection: {
            sceneId: scene.id,
            elementId: exists && targetId ? targetId : this.state.selection.elementId,
            elementIds: exists && targetId ? [targetId] : this.state.selection.elementIds ?? [],
            actionId: actionIds.includes(actionId) ? actionId : (actionIds[actionIds.length - 1] ?? null),
            actionIds,
            narrationId: null,
            musicSelected: false,
          },
        });
        return;
      }
    }
  }

  clearSelection(): void {
    this.set({ selection: { ...this.state.selection, elementId: null, elementIds: [], actionId: null, actionIds: [], narrationId: null, musicSelected: false, svgNodeId: null, svgNodeIds: [], svgTrackId: null, svgKeyframeFrame: null }, selectedSvgKeys: [] });
  }

  selectActions(actionIds: string[], sceneId: string | null = null, additive = false): void {
    const selection = this.state.selection;
    const current = selection.actionIds ?? (selection.actionId ? [selection.actionId] : []);
    const next = additive ? [...new Set([...current, ...actionIds])] : actionIds;
    this.set({
      selection: {
        ...selection,
        sceneId: sceneId ?? selection.sceneId,
        actionId: next[next.length - 1] ?? null,
        actionIds: next,
        elementId: null,
        elementIds: [],
        narrationId: null,
        musicSelected: false,
      },
    });
  }

  selectElements(elementIds: string[], sceneId: string | null = null, additive = false): void {
    const selection = this.state.selection;
    const next = additive
      ? [...new Set([...(selection.elementIds ?? (selection.elementId ? [selection.elementId] : [])), ...elementIds])]
      : elementIds;
    this.set({
      selection: {
        ...selection,
        sceneId: sceneId ?? selection.sceneId,
        elementId: next[next.length - 1] ?? null,
        elementIds: next,
        actionId: null,
        actionIds: [],
        narrationId: null,
        musicSelected: false,
        svgNodeId: null,
        svgTrackId: null,
        svgKeyframeFrame: null,
      },
      selectedSvgKeys: [],
    });
  }

  /** Selected SVG element in the active scene, if any. */
  private currentSvg(): { sceneId: string; element: SvgElement } | null {
    const spec = this.state.spec;
    const sceneId = this.state.selection.sceneId;
    if (!spec || !sceneId) return null;
    const scene = spec.scenes.find((item) => item.id === sceneId);
    const element = scene?.elements.find((item) => item.id === this.state.selection.elementId);
    return element?.type === "svg" ? { sceneId, element } : null;
  }

  selectSvgNode(nodeId: string | null, additive = false): void {
    const selection = this.state.selection;
    if (!nodeId) {
      this.set({ selection: { ...selection, svgNodeId: null, svgNodeIds: [], svgTrackId: null, svgKeyframeFrame: null }, selectedSvgKeys: [] });
      return;
    }
    const current = selection.svgNodeIds ?? (selection.svgNodeId ? [selection.svgNodeId] : []);
    const next = additive ? (current.includes(nodeId) ? current.filter((id) => id !== nodeId) : [...current, nodeId]) : [nodeId];
    this.set({
      selection: {
        ...selection,
        svgNodeId: next.includes(nodeId) ? nodeId : (next[next.length - 1] ?? null),
        svgNodeIds: next,
        svgTrackId: null,
        svgKeyframeFrame: null,
      },
      selectedSvgKeys: [],
    });
  }

  selectSvgTrack(trackId: string | null): void {
    const selection = this.state.selection;
    this.set({ selection: { ...selection, svgTrackId: trackId, svgKeyframeFrame: null }, selectedSvgKeys: [] });
  }

  selectSvgKeys(items: { trackId: string; frame: number }[], additive = false): void {
    const selection = this.state.selection;
    const merged = additive
      ? [...this.state.selectedSvgKeys.filter((item) => !items.some((next) => next.trackId === item.trackId && next.frame === item.frame)), ...items]
      : items;
    const primary = items[items.length - 1] ?? null;
    this.set({
      selectedSvgKeys: merged,
      selection: {
        ...selection,
        svgTrackId: primary?.trackId ?? selection.svgTrackId ?? null,
        svgKeyframeFrame: primary?.frame ?? null,
      },
    });
  }

  /** Replace an existing editable SVG's source asset while preserving its element/track ids. */
  async replaceSvgAsset(elementId: string, file: File): Promise<boolean> {
    const current = this.currentSvg();
    if (!current || current.element.id !== elementId) return false;
    try {
      const res = await api.uploadAsset(file.name, file, true);
      this.set({ assets: res.assets, references: res.references });
      if (!res.svgImport) {
        this.toast("error", pick(this.state.lang, "该文件不是可解析的 SVG", "Not an editable SVG"));
        return false;
      }
      const spec = this.state.spec;
      if (!spec) return false;
      const base = res.asset.name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9._-]/g, "-") || "svg";
      const assetId = uniqueId(base, new Set(spec.assets.map((asset) => asset.id)));
      const ok = this.executeCommand({
        type: "replaceSvgSource",
        sceneId: current.sceneId,
        elementId,
        asset: { id: assetId, localPath: res.asset.path, type: "image", license: "CC0-1.0", attribution: `Studio SVG 替换 ${res.asset.name}`, synthetic: true },
        viewBox: res.svgImport.viewBox,
        nodes: res.svgImport.nodes,
        defs: res.svgImport.defs,
      });
      if (ok) this.toast("ok", pick(this.state.lang, `已替换 SVG 素材并保留 ${res.svgImport.nodes.length} 个顶层节点`, `Replaced SVG asset (${res.svgImport.nodes.length} top-level nodes)`));
      return ok;
    } catch (error) {
      this.fail(error);
      return false;
    }
  }

  updateSvgNode(nodeId: string, patch: {
    name?: string;
    hidden?: boolean;
    transform?: Partial<SvgElement["nodes"][number]["transform"]>;
    style?: Partial<SvgElement["nodes"][number]["style"]>;
    geometry?: Partial<SvgElement["nodes"][number]["geometry"]>;
    repeat?: Partial<SvgElement["nodes"][number]["repeat"]>;
    pathMotion?: SvgElement["nodes"][number]["pathMotion"];
    morph?: SvgElement["nodes"][number]["morph"] | null;
  }): void {
    const current = this.currentSvg();
    if (!current) return;
    this.executeCommand({ type: "updateSvgNode", sceneId: current.sceneId, elementId: current.element.id, nodeId, patch }, { silent: true });
  }

  /** Adds or updates a node keyframe at the playhead. */
  setSvgNodeKeyframe(nodeId: string, property: SvgProperty, value: number | string, stopIndex?: number): void {
    const spec = this.state.spec;
    const current = this.currentSvg();
    const timeline = this.state.timeline;
    if (!spec || !current) return;
    const scene = spec.scenes.find((item) => item.id === current.sceneId);
    if (!scene) return;
    const range = timeline?.scenes.find((item) => item.id === scene.id)?.range;
    const localFrame = Math.max(0, Math.min(scene.durationFrames - 1, this.state.playhead - (range?.start ?? 0)));
    const existing = current.element.tracks.find((track) => track.targetId === nodeId && track.property === property && track.stopIndex === stopIndex);
    const keyframe = SvgKeyframeSchema.parse({ frame: localFrame, value });
    if (existing) {
      const same = existing.keyframes.find((item) => item.frame === localFrame);
      if (same) {
        this.executeCommand({
          type: "updateSvgKeyframe",
          sceneId: current.sceneId,
          elementId: current.element.id,
          trackId: existing.id,
          frame: localFrame,
          patch: { value },
        }, { silent: true });
      } else {
        this.executeCommand({ type: "addSvgKeyframe", sceneId: current.sceneId, elementId: current.element.id, trackId: existing.id, keyframe }, { silent: true });
      }
      this.selectSvgKeys([{ trackId: existing.id, frame: localFrame }]);
      return;
    }
    const used = new Set(current.element.tracks.map((track) => track.id));
    let trackId = `${nodeId}-${property}${stopIndex === undefined ? "" : `-s${stopIndex}`}`.replace(/[^A-Za-z0-9._-]/g, "-");
    let suffix = 1;
    while (used.has(trackId)) {
      trackId = `${nodeId}-${property}${stopIndex === undefined ? "" : `-s${stopIndex}`}-${suffix}`;
      suffix += 1;
    }
    const track: SvgTrack = { id: trackId, targetId: nodeId, property, stopIndex, keyframes: [keyframe] };
    this.executeCommand({ type: "addSvgTrack", sceneId: current.sceneId, elementId: current.element.id, track }, { silent: true });
    this.selectSvgKeys([{ trackId, frame: localFrame }]);
  }

  private localPlayheadFrame(scene: SceneSpec, sceneId: string): number {
    const timeline = this.state.timeline;
    const range = timeline?.scenes.find((item) => item.id === sceneId)?.range;
    return Math.max(0, Math.min(scene.durationFrames - 1, this.state.playhead - (range?.start ?? 0)));
  }

  private buildPresetTracksFor(
    current: { sceneId: string; element: SvgElement },
    scene: SceneSpec,
    kind: MotionPresetKind,
    nodeId: string,
    options: Omit<MotionPresetOptions, "sceneDurationFrames">,
  ): { ok: true; tracks: SvgTrack[] } | { ok: false; error: string } {
    const profile = MOTION_PRESET_PROFILES[kind];
    const blocked = profile.tracks.find((entry) =>
      current.element.tracks.some((track) => track.targetId === nodeId && track.property === entry.property && track.stopIndex === undefined),
    );
    if (blocked) return { ok: false, error: `${nodeId} 已有 ${blocked.property} 轨道，请直接编辑该轨道的关键帧与曲线。` };
    const used = new Set(current.element.tracks.map((track) => track.id));
    const result = buildMotionPresetTracks(kind, nodeId, { ...options, sceneDurationFrames: scene.durationFrames }, used);
    if (!result.ok) return { ok: false, error: result.error };
    return { ok: true, tracks: result.tracks };
  }

  /**
   * Applies a reusable motion preset to one SVG node at the playhead.
   * Supports editable delay/duration/from/to/easing parameters and still emits
   * plain editable SvgTrack keyframes; one command/undo covers all tracks.
   */
  applyMotionPreset(kind: MotionPresetKind, nodeId: string, overrides: Partial<Omit<MotionPresetOptions, "startFrame" | "sceneDurationFrames">> & { startFrame?: number } = {}): void {
    const spec = this.state.spec;
    const current = this.currentSvg();
    if (!spec || !current) return;
    const scene = spec.scenes.find((item) => item.id === current.sceneId);
    if (!scene) return;
    const localFrame = this.localPlayheadFrame(scene, current.sceneId);
    const profile = MOTION_PRESET_PROFILES[kind];
    const remaining = scene.durationFrames - 1 - localFrame;
    if (remaining < 2) {
      this.toast("warn", pick(this.state.lang, "播放头太靠后，无法容纳一个运动预设。", "The playhead is too late for a motion preset."));
      return;
    }
    const requestedDuration = overrides.durationFrames ?? profile.durationFrames;
    const built = this.buildPresetTracksFor(current, scene, kind, nodeId, {
      ...overrides,
      startFrame: overrides.startFrame ?? localFrame,
      durationFrames: Math.min(requestedDuration, remaining - (overrides.delayFrames ?? 0)),
    });
    if (!built.ok) {
      this.toast("warn", pick(this.state.lang, `未应用：${built.error}`, `Not applied: ${built.error}`));
      return;
    }
    const tracks = built.tracks;
    this.executeCommand({ type: "addSvgTracks", sceneId: current.sceneId, elementId: current.element.id, tracks }, { silent: true });
    const first = tracks[0];
    if (first) this.selectSvgKeys(first.keyframes.slice(0, 1).map((keyframe) => ({ trackId: first.id, frame: keyframe.frame })));
    const start = overrides.startFrame ?? localFrame;
    const frames = `f${start}–f${start + (overrides.durationFrames ?? profile.durationFrames)}`;
    this.toast(
      "ok",
      pick(
        this.state.lang,
        `已应用「${profile.nameZh}」预设（${tracks.length} 条轨道，${frames}），可直接改关键帧与曲线。`,
        `Applied ${profile.nameEn} (${tracks.length} track(s), ${frames}); edit the keys and curves as usual.`,
      ),
    );
  }

  /** Live preview a motion preset without committing history. */
  previewMotionPreset(kind: MotionPresetKind, nodeId: string, overrides: Partial<Omit<MotionPresetOptions, "startFrame" | "sceneDurationFrames">> & { startFrame?: number } = {}): boolean {
    const spec = this.state.spec;
    const current = this.currentSvg();
    if (!spec || !current) return false;
    const scene = spec.scenes.find((item) => item.id === current.sceneId);
    if (!scene) return false;
    const localFrame = this.localPlayheadFrame(scene, current.sceneId);
    const profile = MOTION_PRESET_PROFILES[kind];
    const built = this.buildPresetTracksFor(current, scene, kind, nodeId, {
      ...overrides,
      startFrame: overrides.startFrame ?? localFrame,
      durationFrames: overrides.durationFrames ?? profile.durationFrames,
    });
    if (!built.ok) {
      this.toast("warn", pick(this.state.lang, `预览失败：${built.error}`, `Preview failed: ${built.error}`));
      return false;
    }
    const draft = structuredClone(spec) as VideoSpec;
    const draftScene = draft.scenes.find((item) => item.id === current.sceneId);
    const draftElement = draftScene?.elements.find((item) => item.id === current.element.id);
    if (!draftElement || draftElement.type !== "svg") return false;
    draftElement.tracks.push(...structuredClone(built.tracks));
    return this.beginPreview(draft, `preset:${kind}`);
  }

  /**
   * Applies a stagger to arbitrary selected SVG nodes (cross-group supported).
   * A string argument keeps the legacy group behaviour (all direct children).
   */
  applyStagger(
    targetOrGroup: string | string[],
    options: {
      property: StaggerProperty;
      order: StaggerOrder;
      durationFrames: number;
      staggerFrames: number;
      easing?: StaggerEasing;
      startFrame?: number;
      from?: number;
      to?: number;
    },
  ): void {
    const current = this.currentSvg();
    const spec = this.state.spec;
    if (!current || !spec) return;
    const scene = spec.scenes.find((item) => item.id === current.sceneId);
    if (!scene) return;
    let targetIds: string[];
    let idPrefix = "selection";
    if (typeof targetOrGroup === "string") {
      const node = findSvgNode(current.element.nodes, targetOrGroup);
      if (node && node.type === "g" && node.children.length >= 1) {
        targetIds = node.children.map((child) => child.id);
        idPrefix = targetOrGroup;
      } else {
        targetIds = [targetOrGroup];
      }
    } else {
      targetIds = [...targetOrGroup];
    }
    if (targetIds.length === 0) {
      this.toast("warn", pick(this.state.lang, "请先选择至少一个 SVG 节点。", "Select at least one SVG node."));
      return;
    }
    const start = options.startFrame ?? this.localPlayheadFrame(scene, current.sceneId);
    const built = buildStaggerTracks(current.element, targetIds, {
      ...options,
      startFrame: start,
      sceneDurationFrames: scene.durationFrames,
      idPrefix,
    });
    if (!built.ok) {
      this.toast("warn", pick(this.state.lang, `未应用：${built.error}`, `Not applied: ${built.error}`));
      return;
    }
    this.executeCommand({ type: "addSvgTracks", sceneId: current.sceneId, elementId: current.element.id, tracks: built.tracks }, { silent: true });
    this.selectSvgKeys(built.tracks.slice(0, 1).map((track) => ({ trackId: track.id, frame: start })));
    this.toast(
      "ok",
      pick(
        this.state.lang,
        `已对 ${built.tracks.length} 个子节点应用 stagger（${options.property}，${options.order}），一次撤销可回退。`,
        `Applied stagger to ${built.tracks.length} nodes (${options.property}, ${options.order}); one undo reverts it.`,
      ),
    );
  }

  /** Live preview a stagger over arbitrary selected nodes without committing. */
  previewStagger(
    targetIds: string[],
    options: {
      property: StaggerProperty;
      order: StaggerOrder;
      durationFrames: number;
      staggerFrames: number;
      easing?: StaggerEasing;
      startFrame?: number;
      idPrefix?: string;
    },
  ): boolean {
    const current = this.currentSvg();
    const spec = this.state.spec;
    if (!current || !spec) return false;
    const scene = spec.scenes.find((item) => item.id === current.sceneId);
    if (!scene) return false;
    const start = options.startFrame ?? this.localPlayheadFrame(scene, current.sceneId);
    const built = buildStaggerTracks(current.element, targetIds, {
      ...options,
      startFrame: start,
      sceneDurationFrames: scene.durationFrames,
    });
    if (!built.ok) {
      this.toast("warn", pick(this.state.lang, `预览失败：${built.error}`, `Preview failed: ${built.error}`));
      return false;
    }
    const draft = structuredClone(spec) as VideoSpec;
    const draftScene = draft.scenes.find((item) => item.id === current.sceneId);
    const draftElement = draftScene?.elements.find((item) => item.id === current.element.id);
    if (!draftElement || draftElement.type !== "svg") return false;
    draftElement.tracks.push(...structuredClone(built.tracks));
    return this.beginPreview(draft, `stagger:${options.property}`);
  }

  updateSvgKeyframe(trackId: string, frame: number, patch: Partial<SvgKeyframe>): void {
    const current = this.currentSvg();
    if (!current) return;
    this.executeCommand({ type: "updateSvgKeyframe", sceneId: current.sceneId, elementId: current.element.id, trackId, frame, patch }, { silent: true });
  }

  /** 可选笔画联动：开启后 trimEnd / pathProgress 成对提交，派生事件一起重算。 */
  setSvgLinkEnabled(linkId: string, enabled: boolean): void {
    const current = this.currentSvg();
    if (!current) return;
    this.executeCommand({ type: "setSvgLinkEnabled", sceneId: current.sceneId, elementId: current.element.id, linkId, enabled }, { silent: false });
  }

  /** One transaction/undo for edits applied to several selected keyframes. */
  updateSvgKeyframes(updates: { trackId: string; frame: number; patch: Partial<SvgKeyframe> }[]): void {
    if (updates.length === 0) return;
    const current = this.currentSvg();
    if (!current) return;
    this.executeCommand({ type: "updateSvgKeyframes", sceneId: current.sceneId, elementId: current.element.id, updates }, { silent: true });
  }

  updateSvgDefs(defs: import("../../src/schema/svg").SvgDefs): void {
    const current = this.currentSvg();
    if (!current) return;
    this.executeCommand({ type: "updateElement", sceneId: current.sceneId, elementId: current.element.id, patch: { defs } }, { silent: true });
  }

  deleteSelectedSvgKeys(): void {
    const current = this.currentSvg();
    if (!current || this.state.selectedSvgKeys.length === 0) return;
    this.executeCommand({ type: "deleteSvgKeyframes", sceneId: current.sceneId, elementId: current.element.id, items: this.state.selectedSvgKeys }, { silent: true });
    this.set({ selectedSvgKeys: [], selection: { ...this.state.selection, svgKeyframeFrame: null } });
  }

  moveSelectedSvgKeys(deltaFrames: number): void {
    const current = this.currentSvg();
    if (!current || this.state.selectedSvgKeys.length === 0 || deltaFrames === 0) return;
    this.executeCommand({ type: "moveSvgKeyframes", sceneId: current.sceneId, elementId: current.element.id, items: this.state.selectedSvgKeys, deltaFrames }, { silent: true });
  }

  duplicateSelectedSvgKeys(offsetFrames = 5): void {
    const current = this.currentSvg();
    if (!current || this.state.selectedSvgKeys.length === 0) return;
    this.executeCommand({ type: "duplicateSvgKeyframes", sceneId: current.sceneId, elementId: current.element.id, items: this.state.selectedSvgKeys, offsetFrames }, { silent: true });
  }

  groupSelectedSvgNodes(): void {
    const current = this.currentSvg();
    const ids = this.state.selection.svgNodeIds ?? (this.state.selection.svgNodeId ? [this.state.selection.svgNodeId] : []);
    if (!current || ids.length < 2) {
      this.toast("warn", pick(this.state.lang, "编组需要同一层级的两个节点（Shift 点选多个节点）", "Grouping needs two selected sibling nodes (Shift-click)"));
      return;
    }
    this.executeCommand({ type: "groupSvgNodes", sceneId: current.sceneId, elementId: current.element.id, nodeIds: ids }, { silent: true });
  }

  ungroupSvgNode(nodeId: string): void {
    const current = this.currentSvg();
    if (!current) return;
    this.executeCommand({ type: "ungroupSvgNode", sceneId: current.sceneId, elementId: current.element.id, nodeId }, { silent: true });
  }

  toggleSvgNodeExpanded(nodeId: string): void {
    this.set({ expandedSvgNodes: { ...this.state.expandedSvgNodes, [nodeId]: !this.state.expandedSvgNodes[nodeId] } });
  }

  /** Upload a local SVG and insert it as an editable SVG element. */
  async importSvgAsset(file: File): Promise<boolean> {
    try {
      const res = await api.uploadAsset(file.name, file, false);
      this.set({ assets: res.assets, references: res.references });
      if (!res.svgImport) {
        this.toast("error", pick(this.state.lang, "该文件不是可解析的 SVG，已作为普通素材上传", "Not an editable SVG; uploaded as a normal asset"));
        return false;
      }
      const spec = this.state.spec;
      const sceneId = this.state.selection.sceneId ?? spec?.scenes[0]?.id;
      if (!spec || !sceneId) return false;
      const scene = spec.scenes.find((item) => item.id === sceneId);
      if (!scene) return false;
      const base = res.asset.name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9._-]/g, "-") || "svg";
      const assetId = uniqueId(base, new Set(spec.assets.map((asset) => asset.id)));
      const elementId = uniqueId(`${base}-motion`, new Set(scene.elements.map((element) => element.id)));
      const svg = SvgElementSchema.parse({
        id: elementId,
        type: "svg",
        layer: 2,
        rect: { x: 0, y: 0, w: spec.output.width, h: spec.output.height },
        bleed: true,
        assetId,
        viewBox: res.svgImport.viewBox,
        preserveAspectRatio: res.svgImport.preserveAspectRatio,
        nodes: res.svgImport.nodes,
        tracks: res.svgImport.tracks,
        defs: res.svgImport.defs,
      });
      const ok = this.executeCommand({
        type: "addElement",
        sceneId,
        element: svg,
        asset: {
          id: assetId,
          localPath: res.asset.path,
          type: "image",
          license: "CC0-1.0",
          attribution: `Studio SVG 导入 ${res.asset.name}`,
          synthetic: true,
        },
      });
      if (ok) {
        this.selectElement(elementId);
        this.toast("ok", `SVG 已解析为 ${res.svgImport.nodes.length} 个顶层可编辑节点`);
      }
      return ok;
    } catch (error) {
      this.fail(error);
      return false;
    }
  }

  selectNarration(narrationId: string | null): void {
    const selection = this.state.selection;
    this.set({
      selection: {
        ...selection,
        narrationId,
        musicSelected: false,
        elementId: null,
        elementIds: [],
        actionId: null,
        actionIds: [],
      },
    });
  }

  selectMusic(): void {
    const selection = this.state.selection;
    this.set({
      selection: {
        ...selection,
        narrationId: null,
        musicSelected: true,
        elementId: null,
        elementIds: [],
        actionId: null,
        actionIds: [],
      },
    });
  }

  addImageAssetAt(assetPath: string, at: { x: number; y: number }): boolean {
    const spec = this.state.spec;
    const sceneId = this.state.selection.sceneId;
    if (!spec || !sceneId) return false;
    const scene = spec.scenes.find((item) => item.id === sceneId);
    const record = this.state.assets.find((asset) => asset.path === assetPath);
    if (!scene || !record || record.kind !== "image") {
      this.toast("warn", pick(this.state.lang, "拖入的不是可用图片素材。", "The dropped file is not an available image asset."));
      return false;
    }
    const declared = spec.assets.find((asset) => asset.type === "image" && asset.localPath === assetPath);
    const elementId = uniqueId("image", new Set(scene.elements.map((element) => element.id)));
    const metaWidth = Number(record.meta.width);
    const metaHeight = Number(record.meta.height);
    const aspect = Number.isFinite(metaWidth) && Number.isFinite(metaHeight) && metaHeight > 0 ? metaWidth / metaHeight : 1;
    let w = Math.min(520, Math.round(spec.output.width * 0.42));
    let h = Math.round(w / Math.max(0.05, aspect));
    if (h > spec.output.height * 0.55) {
      h = Math.round(spec.output.height * 0.55);
      w = Math.round(h * aspect);
    }
    const rect = {
      x: Math.max(0, Math.min(spec.output.width - w, Math.round(at.x - w / 2))),
      y: Math.max(0, Math.min(spec.output.height - h, Math.round(at.y - h / 2))),
      w,
      h,
    };
    const safe = safeAreaRect(getTheme(spec.themeId), spec.output.width, spec.output.height);
    if (w <= safe.w && h <= safe.h) {
      rect.x = Math.max(safe.x, Math.min(safe.x + safe.w - w, rect.x));
      rect.y = Math.max(safe.y, Math.min(safe.y + safe.h - h, rect.y));
    }
    if (declared) {
      return this.executeCommand({
        type: "addElement",
        sceneId,
        element: { id: elementId, type: "image", layer: 5, bleed: false, rect, assetId: declared.id, fit: "contain", radius: 12, border: false },
      });
    }
    const assetId = uniqueId(record.name.replace(/\.[^.]+$/, ""), new Set(spec.assets.map((asset) => asset.id)));
    return this.executeCommand({
      type: "addElement",
      sceneId,
      element: { id: elementId, type: "image", layer: 5, bleed: false, rect, assetId, fit: "contain", radius: 12, border: false },
      asset: {
        id: assetId,
        localPath: record.path,
        type: "image",
        license: "CC0-1.0",
        attribution: `Studio 拖入 ${record.name}`,
        synthetic: true,
      },
    });
  }

  addAudioAssetAt(assetPath: string, globalFrame: number): boolean {
    const spec = this.state.spec;
    const timeline = this.state.timeline;
    const sceneId = this.state.selection.sceneId;
    if (!spec || !timeline || !sceneId) return false;
    const scene = spec.scenes.find((item) => item.id === sceneId);
    const range = timeline.scenes.find((item) => item.id === sceneId)?.range;
    const record = this.state.assets.find((asset) => asset.path === assetPath);
    if (!scene || !range || !record || record.kind !== "audio") {
      this.toast("warn", pick(this.state.lang, "拖入时间轴的不是可用音频素材。", "The dropped file is not an available audio asset."));
      return false;
    }
    const localFrame = Math.max(0, Math.min(scene.durationFrames - 1, Math.round(globalFrame) - range.start));
    const metaDuration = Number(record.meta.durationSec);
    const fallbackFrames = Math.max(1, Math.min(90, scene.durationFrames - localFrame));
    const requestedFrames = Number.isFinite(metaDuration) && metaDuration > 0 ? Math.round(metaDuration * spec.output.fps) : fallbackFrames;
    const durationFrames = Math.max(1, Math.min(requestedFrames, scene.durationFrames - localFrame));
    const declared = spec.assets.find((asset) => asset.type === "audio" && asset.localPath === assetPath);
    const actionId = uniqueId("audio-clip", new Set(spec.scenes.flatMap((item) => item.actions.map((action) => action.id))));
    let asset: import("../../src/schema/scene").Asset | undefined;
    let assetId: string;
    if (declared) {
      assetId = declared.id;
    } else {
      assetId = uniqueId(record.name.replace(/\.[^.]+$/, ""), new Set(spec.assets.map((item) => item.id)));
      asset = {
        id: assetId,
        localPath: record.path,
        type: "audio",
        license: "CC0-1.0",
        attribution: `Studio 拖入 ${record.name}`,
        synthetic: true,
      };
    }
    return this.executeCommand({
      type: "addAction",
      sceneId,
      asset,
      action: {
        id: actionId,
        kind: "audio",
        atFrame: localFrame,
        durationFrames,
        easing: "easeInOut",
        payload: { assetId, volume: 0.7, sourceInFrame: 0, sourceOutFrame: durationFrames, fadeInFrames: 0, fadeOutFrames: 0 },
      },
    });
  }

  // ---------- scene/element/action structural operations ----------
  addScene(): void {
    this.updateSpec((draft) => {
      const ids = draft.scenes.map((s) => s.id);
      const scene = createScene(draft.template, ids, draft.scenes.length);
      draft.scenes.push(scene);
    }, "add-scene");
    const scenes = this.state.spec?.scenes ?? [];
    const last = scenes[scenes.length - 1];
    if (last) this.selectScene(last.id, true);
  }

  duplicateScene(sceneId: string): void {
    let newId: string | null = null;
    this.updateSpec((draft) => {
      const index = draft.scenes.findIndex((s) => s.id === sceneId);
      if (index < 0) return;
      const scene = draft.scenes[index] as SceneSpec;
      const copy = duplicateScene(scene, draft.scenes.map((s) => s.id));
      newId = copy.id;
      draft.scenes.splice(index + 1, 0, copy);
    }, "duplicate-scene");
    if (newId) this.selectScene(newId, true);
  }

  removeScene(sceneId: string): void {
    const spec = this.state.spec;
    if (!spec || spec.scenes.length <= 1) {
      this.toast("warn", pick(this.state.lang, "至少保留一个场景。", "At least one scene is required."));
      return;
    }
    this.updateSpec((draft) => {
      const index = draft.scenes.findIndex((s) => s.id === sceneId);
      if (index < 0) return;
      draft.scenes.splice(index, 1);
      const next = draft.scenes[index];
      if (next && next.transitionIn.durationFrames > 0) {
        const prev = draft.scenes[index - 1];
        if (!prev || next.transitionIn.durationFrames >= prev.durationFrames) {
          next.transitionIn = { type: "cut", durationFrames: 0 };
        }
      }
    }, "remove-scene");
  }

  moveScene(sceneId: string, delta: -1 | 1): void {
    let target: string | null = null;
    this.updateSpec((draft) => {
      const index = draft.scenes.findIndex((s) => s.id === sceneId);
      const swap = index + delta;
      if (index < 0 || swap < 0 || swap >= draft.scenes.length) return;
      const a = draft.scenes[index] as SceneSpec;
      const b = draft.scenes[swap] as SceneSpec;
      draft.scenes[index] = b;
      draft.scenes[swap] = a;
      target = sceneId;
    }, "move-scene");
    if (target) this.selectScene(target, true);
  }

  setSceneDuration(sceneId: string, requested: number): void {
    const spec = this.state.spec;
    if (!spec) return;
    const index = spec.scenes.findIndex((scene) => scene.id === sceneId);
    if (index < 0) return;
    const durationFrames = clampSceneDuration(spec, index, requested);
    this.executeCommand({ type: "updateScene", sceneId, patch: { durationFrames } }, { silent: true });
  }

  addElement(kind: "text" | "node" | "annotation" | "image" | "shape"): void {
    const spec = this.state.spec;
    const selection = this.state.selection;
    if (!spec) return;
    const scene = spec.scenes.find((s) => s.id === selection.sceneId) ?? spec.scenes[0];
    if (!scene) return;
    const id = uniqueId(kind, new Set(scene.elements.map((e) => e.id)));
    const index = scene.elements.length;
    const y = 160 + (index % 8) * 70;
    const base = { id, layer: 5, bleed: false, rect: { x: 160, y, w: 520, h: 100 } };
    let element: import("../../src/schema/elements").SceneElement;
    let asset: import("../../src/schema/scene").Asset | undefined;
    if (kind === "text") {
      element = { ...base, type: "text", role: "body", content: "新文本", tone: "neutral", align: "left", animation: "fade" };
    } else if (kind === "node") {
      element = { ...base, type: "node", title: "新节点", subtitle: "说明", tone: "neutral", variant: "card" };
    } else if (kind === "shape") {
      element = { ...base, type: "shape", shape: "rect", tone: "accent", fill: false, direction: "right" };
    } else if (kind === "annotation") {
      const targetEl = scene.elements.find((e) => e.type !== "flow" && e.type !== "annotation" && !e.bleed);
      if (!targetEl) {
        this.toast("warn", pick(this.state.lang, "当前场景没有可指向的元素。", "No element to point at."));
        return;
      }
      element = { ...base, type: "annotation", targetId: targetEl.id, label: "标注", tone: "accent", side: "right" };
    } else {
      // image element: reuse a declared image asset or register one from the local asset library.
      const declared = spec.assets.find((a) => a.type === "image" && this.state.assets.some((record) => record.path === a.localPath));
      if (declared) {
        element = { ...base, type: "image", assetId: declared.id, fit: "contain", radius: 12, border: false };
      } else {
        const library = this.state.assets.find((a) => a.kind === "image");
        if (!library) {
          this.toast("warn", pick(this.state.lang, "还没有图片素材，请先在素材库上传。", "No image asset yet; upload one in the asset library first."));
          return;
        }
        const baseName = library.name.replace(/\.[^.]+$/, "");
        const assetId = uniqueId(baseName, new Set(spec.assets.map((a) => a.id)));
        asset = {
          id: assetId,
          localPath: library.path,
          type: "image",
          license: "CC0-1.0",
          attribution: `Studio 导入 ${library.name}`,
          synthetic: true,
        };
        element = { ...base, type: "image", assetId, fit: "contain", radius: 12, border: false };
      }
    }
    this.executeCommand({ type: "addElement", sceneId: scene.id, element, asset });
  }

  duplicateElement(elementId: string): void {
    const sceneId = this.state.selection.sceneId;
    if (!sceneId) return;
    this.executeCommand({ type: "duplicateElements", sceneId, elementIds: [elementId] });
  }

  pasteElement(source: import("../../src/schema/elements").SceneElement): void {
    const sceneId = this.state.selection.sceneId;
    const spec = this.state.spec;
    if (!sceneId || !spec) return;
    const scene = spec.scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    const copy = structuredClone(source) as typeof source;
    copy.id = uniqueId(copy.id, new Set(scene.elements.map((element) => element.id)));
    copy.rect = { ...copy.rect, x: Math.min(spec.output.width - copy.rect.w, copy.rect.x + 24), y: Math.min(spec.output.height - copy.rect.h, copy.rect.y + 24) };
    this.executeCommand({ type: "addElement", sceneId, element: copy });
  }

  removeElement(elementId: string): void {
    const sceneId = this.state.selection.sceneId;
    if (!sceneId) return;
    this.executeCommand({ type: "deleteElements", sceneId, elementIds: [elementId] });
  }

  moveElementLayer(elementId: string, delta: 1 | -1): void {
    const spec = this.state.spec;
    const scene = spec?.scenes.find((s) => s.id === this.state.selection.sceneId);
    const element = scene?.elements.find((e) => e.id === elementId);
    if (!scene || !element) return;
    this.executeCommand({
      type: "updateElement",
      sceneId: scene.id,
      elementId,
      patch: { layer: Math.max(0, Math.min(99, element.layer + delta)) },
    });
  }

  addAction(kind: import("../../src/schema/actions").Action["kind"]): void {
    const spec = this.state.spec;
    const sceneId = this.state.selection.sceneId;
    const elementId = this.state.selection.elementId;
    if (!spec || !sceneId) return;
    const scene = spec.scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    const localFrame = Math.max(
      0,
      Math.min(scene.durationFrames - 1, this.state.playhead - (this.state.timeline?.scenes.find((s) => s.id === sceneId)?.range.start ?? 0)),
    );
    const existingIds = new Set(spec.scenes.flatMap((s) => s.actions.map((a) => a.id)));
    let action: import("../../src/schema/actions").Action;

    if (kind === "focus") {
      const ids = elementId
        ? [elementId]
        : scene.focusIds.length > 0
          ? [scene.focusIds[0] as string]
          : scene.contextIds.length > 0
            ? [scene.contextIds[0] as string]
            : [];
      if (ids.length === 0) {
        this.toast("warn", pick(this.state.lang, "当前场景没有可聚焦的元素。", "No focusable element in this scene."));
        return;
      }
      action = {
        id: uniqueId("focus", existingIds),
        kind: "focus",
        atFrame: localFrame,
        durationFrames: 0,
        easing: "easeInOut",
        payload: { ids, mode: "active" },
      };
    } else if (kind === "camera") {
      action = {
        id: uniqueId("camera", existingIds),
        kind: "camera",
        atFrame: localFrame,
        durationFrames: Math.max(1, Math.min(24, scene.durationFrames - localFrame)),
        easing: "easeInOut",
        payload: elementId ? { targetId: elementId, preset: "detail" } : { preset: "overview" },
      };
    } else if (kind === "caption") {
      action = {
        id: uniqueId("caption", existingIds),
        kind: "caption",
        atFrame: localFrame,
        durationFrames: Math.max(1, Math.min(60, scene.durationFrames - localFrame)),
        easing: "easeInOut",
        payload: { text: "字幕文本" },
      };
    } else if (kind === "audio") {
      const audioAsset = spec.assets.find((a) => a.type === "audio");
      if (!audioAsset) {
        this.toast("warn", pick(this.state.lang, "还没有音频素材，请先在素材库上传或使用示例音频。", "No audio asset yet; upload one in the asset library first."));
        return;
      }
      action = {
        id: uniqueId("audio", existingIds),
        kind: "audio",
        atFrame: localFrame,
        durationFrames: Math.max(1, Math.min(60, scene.durationFrames - localFrame)),
        easing: "easeInOut",
        payload: { assetId: audioAsset.id, volume: 0.35 },
      };
    } else {
      const element = scene.elements.find((e) => e.id === elementId);
      if (!element) {
        this.toast("warn", pick(this.state.lang, "请先在画布或图层中选中一个元素，再添加该动作。", "Select an element on the canvas or layer list first."));
        return;
      }
      const generated = defaultAction(kind, element.id, localFrame, element);
      if (!generated) {
        this.toast("warn", pick(this.state.lang, `当前元素类型（${element.type}）不支持动作 ${kind}。`, `Element type ${element.type} does not support action ${kind}.`));
        return;
      }
      action = generated;
      action.id = uniqueId(`${element.id}-${kind}`, existingIds);
      if (action.kind === "move") action.payload = { to: { x: element.rect.x, y: element.rect.y + 40 } };
      if (action.atFrame + action.durationFrames > scene.durationFrames) {
        action.atFrame = Math.max(0, scene.durationFrames - action.durationFrames);
      }
    }
    this.executeCommand({ type: "addAction", sceneId, action });
  }

  removeAction(actionId: string): void {
    this.executeCommand({ type: "deleteActions", actionIds: [actionId] });
  }

  selectedElementIds(): string[] {
    const selection = this.state.selection;
    return selection.elementIds && selection.elementIds.length > 0
      ? selection.elementIds
      : selection.elementId
        ? [selection.elementId]
        : [];
  }

  selectedActionIds(): string[] {
    const selection = this.state.selection;
    return selection.actionIds && selection.actionIds.length > 0
      ? selection.actionIds
      : selection.actionId
        ? [selection.actionId]
        : [];
  }

  deleteSelectedElements(): void {
    const sceneId = this.state.selection.sceneId;
    const elementIds = this.selectedElementIds();
    if (!sceneId || elementIds.length === 0) return;
    this.executeCommand({ type: "deleteElements", sceneId, elementIds });
  }

  duplicateSelectedElements(): void {
    const sceneId = this.state.selection.sceneId;
    const elementIds = this.selectedElementIds();
    if (!sceneId || elementIds.length === 0) return;
    this.executeCommand({ type: "duplicateElements", sceneId, elementIds });
  }

  moveSelectedElements(dx: number, dy: number): void {
    const sceneId = this.state.selection.sceneId;
    const elementIds = this.selectedElementIds();
    if (!sceneId || elementIds.length === 0) return;
    this.executeCommand({ type: "moveElements", sceneId, elementIds, dx, dy });
  }

  alignSelectedElements(mode: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom"): void {
    const sceneId = this.state.selection.sceneId;
    const elementIds = this.selectedElementIds();
    if (!sceneId || elementIds.length < 2) return;
    this.executeCommand({ type: "alignElements", sceneId, elementIds, mode });
  }

  distributeSelectedElements(axis: "x" | "y"): void {
    const sceneId = this.state.selection.sceneId;
    const elementIds = this.selectedElementIds();
    if (!sceneId || elementIds.length < 3) return;
    this.executeCommand({ type: "distributeElements", sceneId, elementIds, axis });
  }

  deleteSelectedActions(): void {
    const actionIds = this.selectedActionIds();
    if (actionIds.length === 0) return;
    this.executeCommand({ type: "deleteActions", actionIds });
  }

  duplicateSelectedActions(): void {
    const actionIds = this.selectedActionIds();
    if (actionIds.length === 0) return;
    this.executeCommand({ type: "duplicateActions", actionIds });
  }

  moveSelectedActions(frameDelta: number): void {
    const actionIds = this.selectedActionIds();
    if (actionIds.length === 0) return;
    this.executeCommand({ type: "moveActions", actionIds, frameDelta });
  }

  scaleSelectedActions(factor: number): void {
    const actionIds = this.selectedActionIds();
    if (actionIds.length === 0) return;
    this.executeCommand({ type: "scaleActions", actionIds, factor });
  }

  updateNarration(narrationId: string, patch: Record<string, unknown>): boolean {
    return this.executeCommand({ type: "updateNarration", narrationId, patch });
  }

  updateMusic(patch: Record<string, unknown>): boolean {
    return this.executeCommand({ type: "updateMusic", patch });
  }

  splitSelectedCaptionAtPlayhead(): void {
    const spec = this.state.spec;
    const timeline = this.state.timeline;
    const actionId = this.state.selection.actionId;
    if (!spec || !timeline || !actionId) return;
    for (const scene of spec.scenes) {
      const action = scene.actions.find((item) => item.id === actionId);
      if (!action || action.kind !== "caption") continue;
      const range = timeline.scenes.find((item) => item.id === scene.id)?.range;
      if (!range) return;
      const splitAtFrame = this.state.playhead - range.start - action.atFrame;
      this.executeCommand({ type: "splitCaption", sceneId: scene.id, actionId, splitAtFrame });
      return;
    }
  }

  addCameraKeyframeAtGlobalFrame(globalFrame: number): void {
    const spec = this.state.spec;
    const timeline = this.state.timeline;
    const sceneId = this.state.selection.sceneId;
    if (!spec || !timeline || !sceneId) return;
    const scene = spec.scenes.find((item) => item.id === sceneId);
    const range = timeline.scenes.find((item) => item.id === sceneId)?.range;
    if (!scene || !range) return;
    const localFrame = Math.max(0, Math.min(scene.durationFrames - 1, Math.round(globalFrame) - range.start));
    const remaining = scene.durationFrames - localFrame;
    const durationFrames = Math.max(1, Math.min(24, remaining));
    const targetId = this.state.selection.elementId;
    const existingIds = new Set(spec.scenes.flatMap((item) => item.actions.map((action) => action.id)));
    const action: import("../../src/schema/actions").Action = {
      id: uniqueId("camera", existingIds),
      kind: "camera",
      atFrame: localFrame,
      durationFrames,
      easing: "easeInOut",
      payload: targetId ? { targetId, preset: "detail" } : { preset: "overview" },
    };
    this.executeCommand({ type: "addAction", sceneId, action });
  }

  addCameraKeyframeAtPlayhead(): void {
    this.addCameraKeyframeAtGlobalFrame(this.state.playhead);
  }

  applyRelayout(): void {
    const spec = this.state.spec;
    if (!spec) return;
    this.updateSpec((draft) => {
      const relaid = relayoutSpec(draft, { width: draft.output.width, height: draft.output.height });
      draft.scenes = relaid.scenes;
    }, "relayout");
    this.toast("ok", pick(this.state.lang, "已按当前画布与 cover-safe 安全区重排元素（可撤销）。", "Relayout applied to the current canvas (undoable)."));
  }

  // ---------- UI setters ----------
  setView(view: ViewName): void {
    this.set({ view });
    this.persistPrefs({ view });
  }

  setLang(lang: Lang): void {
    this.set({ lang });
    this.persistPrefs({ lang });
  }

  setUiTheme(uiTheme: UiTheme): void {
    this.set({ uiTheme });
    this.persistPrefs({ uiTheme });
  }

  setLeftTab(leftTab: LeftTab): void {
    this.set({ leftTab });
    this.persistPrefs({ leftTab });
  }

  setRightTab(rightTab: RightTab): void {
    this.set({ rightTab });
  }

  toggleFocusMode(): void {
    this.set({ focusMode: !this.state.focusMode });
  }

  setPanelSize(kind: "left" | "right" | "timeline", size: number): void {
    if (kind === "left") {
      const leftWidth = clampNumber(size, 190, 460, 252);
      this.set({ leftWidth });
      this.persistPrefs({ leftWidth });
    } else if (kind === "right") {
      const rightWidth = clampNumber(size, 260, 520, 340);
      this.set({ rightWidth });
      this.persistPrefs({ rightWidth });
    } else {
      const timelineHeight = clampNumber(size, 120, 680, 240);
      this.set({ timelineHeight });
      this.persistPrefs({ timelineHeight });
    }
  }

  resetLayout(): void {
    const d = defaultPrefs();
    this.set({ leftWidth: d.leftWidth, rightWidth: d.rightWidth, timelineHeight: d.timelineHeight, focusMode: false });
    this.persistPrefs({ leftWidth: d.leftWidth, rightWidth: d.rightWidth, timelineHeight: d.timelineHeight });
    this.toast("info", pick(this.state.lang, "已恢复默认布局。", "Layout reset."));
  }

  setFlag(
    key: "snapEnabled" | "showSafe" | "showGrid" | "showBoxes" | "followPlayhead" | "showCover",
    value: boolean,
  ): void {
    this.set({ [key]: value } as Partial<StudioState>);
    if (key !== "showCover") this.persistPrefs({ [key]: value } as Partial<Prefs>);
  }

  setTrackLock(track: TrackKey, locked: boolean): void {
    this.set({ trackLocks: { ...this.state.trackLocks, [track]: locked } });
  }

  setTrackHidden(track: TrackKey, hidden: boolean): void {
    this.set({ trackHidden: { ...this.state.trackHidden, [track]: hidden } });
  }

  setElementsOutputHidden(hidden: boolean): void {
    const sceneId = this.state.selection.sceneId;
    if (!sceneId) return;
    this.executeCommand({ type: "updateScene", sceneId, patch: { hideElements: hidden } });
  }

  setCaptionsOutputHidden(hidden: boolean): void {
    this.updateSpec((draft) => {
      draft.captions.enabled = !hidden;
    }, "captions-output");
  }

  setPxPerFrame(pxPerFrame: number): void {
    const value = clampNumber(pxPerFrame, 0.1, 24, 2);
    this.set({ pxPerFrame: value });
    this.persistPrefs({ pxPerFrame: value });
  }

  setCanvasZoom(canvasZoom: number): void {
    this.set({ canvasZoom: clampNumber(canvasZoom, 0.25, 3, 1) });
  }

  setInFrame(frame: number | null): void {
    this.set({ inFrame: frame });
  }

  setOutFrame(frame: number | null): void {
    this.set({ outFrame: frame });
  }

  toggleLoop(): void {
    this.set({ loop: !this.state.loop });
  }

  // ---------- editor-only visibility / lock ----------
  toggleEditorHidden(elementId: string): void {
    const sceneId = this.state.selection.sceneId;
    if (!sceneId) return;
    const current = new Set(this.state.editorHidden[sceneId] ?? []);
    if (current.has(elementId)) current.delete(elementId);
    else current.add(elementId);
    this.set({ editorHidden: { ...this.state.editorHidden, [sceneId]: [...current] } });
  }

  toggleSolo(elementId: string): void {
    const sceneId = this.state.selection.sceneId;
    if (!sceneId) return;
    const current = this.state.editorSolo[sceneId];
    const next = { ...this.state.editorSolo };
    if (current === elementId) delete next[sceneId];
    else next[sceneId] = elementId;
    this.set({ editorSolo: next });
  }

  toggleLock(elementId: string): void {
    const locked = this.state.editorLocked.includes(elementId)
      ? this.state.editorLocked.filter((id) => id !== elementId)
      : [...this.state.editorLocked, elementId];
    this.set({ editorLocked: locked });
  }

  // ---------- assets / waveforms ----------
  async uploadAsset(file: File, overwrite = false): Promise<AssetRecord | null> {
    try {
      const res = await api.uploadAsset(file.name, file, overwrite);
      this.set({ assets: res.assets, references: res.references, missingAssets: this.state.spec ? this.missingFor(this.state.spec, res.assets, res.references) : this.state.missingAssets });
      this.toast("ok", pick(this.state.lang, `已导入素材 ${res.asset.path}（${res.asset.kind}）`, `Imported asset ${res.asset.path} (${res.asset.kind})`));
      return res.asset;
    } catch (error) {
      this.fail(error);
      return null;
    }
  }

  async ensureWaveforms(paths: string[]): Promise<void> {
    const missing = [...new Set(paths)].filter((p) => !(p in this.state.waveforms));
    if (missing.length === 0) return;
    for (const path of missing) {
      try {
        const res = await api.waveform(path, 320);
        this.set({ waveforms: { ...this.state.waveforms, [path]: res.peaks } });
      } catch {
        this.set({ waveforms: { ...this.state.waveforms, [path]: [] } });
      }
    }
  }

  addAssetToProject(asset: AssetRecord): void {
    const spec = this.state.spec;
    if (!spec) return;
    this.updateSpec((draft) => {
      if (draft.assets.some((a) => a.localPath === asset.path)) return;
      const baseId = asset.name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9._-]/g, "-") || "asset";
      const id = uniqueId(baseId, new Set(draft.assets.map((a) => a.id)));
      draft.assets.push({
        id,
        localPath: asset.path,
        type: asset.kind === "image" ? "image" : asset.kind === "audio" ? "audio" : asset.kind === "video" ? "video" : "data",
        license: "CC0-1.0",
        attribution: `Studio 导入 ${asset.name}`,
        synthetic: true,
      });
    }, "add-asset");
    this.toast("ok", pick(this.state.lang, `已加入素材 ${asset.path}`, `Added asset ${asset.path}`));
  }

  // ---------- thumbnails ----------
  async generateThumbnails(): Promise<void> {
    const spec = this.state.spec;
    const timeline = this.state.timeline;
    if (!spec || !timeline) return;
    try {
      this.set({ busyAction: "thumbnails" });
      const frames = timeline.scenes.slice(0, 12).map((scene) => Math.floor((scene.range.start + scene.range.end) / 2));
      const res = await api.thumbnails(spec, frames);
      const map: Record<string, string> = { ...this.state.thumbnails };
      timeline.scenes.slice(0, 12).forEach((scene, index) => {
        const thumb = res.thumbs[index];
        if (thumb) map[scene.id] = thumb.url;
      });
      this.set({ thumbnails: map });
      this.toast("ok", pick(this.state.lang, `已生成 ${res.thumbs.length} 张场景缩略图`, `Generated ${res.thumbs.length} scene thumbnails`));
    } catch (error) {
      this.fail(error);
    } finally {
      this.set({ busyAction: null });
    }
  }

  // ---------- render jobs ----------
  private stopJobPolling(): void {
    if (this.jobTimer !== null) {
      window.clearInterval(this.jobTimer);
      this.jobTimer = null;
    }
  }

  private connectRenderEvents(): void {
    if (typeof EventSource === "undefined" || this.jobEventSource) return;
    const eventsUrl = api.renderEventsUrl();
    if (!eventsUrl) return;
    try {
      const es = new EventSource(eventsUrl);
      es.addEventListener("jobs", (event) => {
        try {
          const payload = JSON.parse((event as MessageEvent).data as string) as { jobs?: RenderJob[] };
          if (!Array.isArray(payload.jobs)) return;
          const active = payload.jobs.some((j) => j.status === "queued" || j.status === "running");
          this.stopJobPolling();
          this.set({ jobs: payload.jobs, jobPolling: active });
        } catch {
          // ignore malformed SSE payloads
        }
      });
      es.onerror = () => {
        es.close();
        if (this.jobEventSource === es) this.jobEventSource = null;
        const active = this.state.jobs.some((j) => j.status === "queued" || j.status === "running");
        if (active) this.startJobPolling();
      };
      this.jobEventSource = es;
    } catch {
      this.jobEventSource = null;
    }
  }

  async refreshJobs(): Promise<void> {
    try {
      const res = await api.jobs();
      this.set({ jobs: res.jobs });
      const active = res.jobs.some((j) => j.status === "queued" || j.status === "running");
      if (active) {
        this.connectRenderEvents();
        if (!this.jobEventSource) this.startJobPolling();
      }
    } catch {
      // polling failures shouldn't spam toasts
    }
  }

  private startJobPolling(): void {
    if (this.jobTimer !== null) return;
    this.set({ jobPolling: true });
    this.jobTimer = window.setInterval(() => {
      void api
        .jobs()
        .then((res) => {
          const active = res.jobs.some((j) => j.status === "queued" || j.status === "running");
          this.set({ jobs: res.jobs });
          if (!active && this.jobTimer !== null) {
            this.stopJobPolling();
            this.set({ jobPolling: false });
          }
        })
        .catch(() => undefined);
    }, 600);
  }

  async submitRender(request: RenderRequest): Promise<RenderJob | null> {
    const spec = this.state.spec;
    if (!spec) return null;
    try {
      const res = await api.submitJob(spec, request);
      this.connectRenderEvents();
      await this.refreshJobs();
      if (!this.jobEventSource) this.startJobPolling();
      this.toast("ok", pick(this.state.lang, `渲染任务已排队：${res.job.id}`, `Render job queued: ${res.job.id}`));
      return res.job;
    } catch (error) {
      this.fail(error);
      return null;
    }
  }

  async submitPreview(
    options: { durationFrames?: number; width?: number; height?: number; mute?: boolean; hideCaptions?: boolean },
  ): Promise<{ projectPath: string; outputPath: string; jobId: string } | null> {
    const spec = this.state.spec;
    if (!spec) return null;
    try {
      const res = await api.submitPreview(spec, options);
      this.connectRenderEvents();
      await this.refreshJobs();
      if (!this.jobEventSource) this.startJobPolling();
      this.toast(
        "ok",
        pick(
          this.state.lang,
          `已创建独立预览工程 ${res.preview.projectPath} 并排队 ${res.job.id}`,
          `Created standalone preview project ${res.preview.projectPath} and queued ${res.job.id}`,
        ),
      );
      return { projectPath: res.preview.projectPath, outputPath: res.preview.outputPath, jobId: res.job.id };
    } catch (error) {
      this.fail(error);
      return null;
    }
  }

  async cancelJob(id: string): Promise<void> {
    try {
      await api.cancelJob(id);
      await this.refreshJobs();
    } catch (error) {
      this.fail(error);
    }
  }

  async retryJob(id: string): Promise<void> {
    try {
      await api.retryJob(id);
      this.connectRenderEvents();
      await this.refreshJobs();
      if (!this.jobEventSource) this.startJobPolling();
    } catch (error) {
      this.fail(error);
    }
  }

  async reclaimRenderCache(pruneHistory = false): Promise<void> {
    try {
      const res = await api.reclaimCache(pruneHistory);
      this.set({ jobs: res.jobs });
      const freedMb = ((res.gc?.removedBytes ?? 0) / 1024 / 1024).toFixed(1);
      this.toast(
        "ok",
        pick(
          this.state.lang,
          `已清理 ${res.removedJobs} 条历史任务，回收 ${freedMb} MB 快照缓存`,
          `Cleared ${res.removedJobs} finished jobs and reclaimed ${freedMb} MB snapshot cache`,
        ),
      );
    } catch (error) {
      this.fail(error);
    }
  }
}

export function sceneOfSpec(spec: VideoSpec | null, sceneId: string | null): SceneSpec | null {
  return spec?.scenes.find((s) => s.id === sceneId) ?? null;
}

export function exportFrameStart(timeline: Timeline | null, sceneId: string | null): number {
  return timeline?.scenes.find((s) => s.id === sceneId)?.range.start ?? 0;
}

export { assertSpec, recompute, sceneAtFrame, mediaUrl };
void assertSpec;
