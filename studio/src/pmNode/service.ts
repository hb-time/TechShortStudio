import { applyEditorCommand, type EditorCommand } from "../commands";
import { api } from "../api";
import type { StudioStore } from "../store";
import type { RenderJob, RenderRequest, VideoVerificationReport } from "../types";
import { isMobileHostMode } from "../mobile/mode";
import { compileSpec } from "../../../src/compiler/compile";
import { lintDesign } from "../../../src/compiler/designLint";
import { formatDiagnostics } from "../../../src/schema/diagnostics";
import { APP_VERSION } from "../../../src/version";
import { VideoSpecSchema, type VideoSpec } from "../../../src/schema/spec";
import { ProgramatterError, failureResult, successResult } from "../../../src/programatter/errors";
import {
  buildPmUri,
  buildProjectUri,
  describeSpecResource,
  isPmUri,
  listProjectResources,
  parsePmUri,
  specSummary,
  UI_TARGETS,
  type ParsedResource,
  type ResourceDescriptor,
} from "../../../src/programatter/resources";
import {
  COMMAND_REGISTRY,
  commandResourceFields,
  evaluateCommandRisk,
  getCommandDefinition,
  listCommandDefinitions,
  toJsonSchema,
  validateCommandShape,
  type CommandDefinition,
} from "../../../src/programatter/commands";
import {
  approvalBindings,
  approvalStillValid,
  higherTier,
  mayUseSessionGrant,
  type PermissionTier,
  type SessionGrant,
} from "../../../src/programatter/policy";
import { diffSpecs, type SpecDiff } from "../../../src/programatter/diff";
import { APP_ACTION_NAMES, MATTERS, matterForAction, type MatterMeta } from "../../../src/programatter/matters";
import {
  MOBILE_BRIDGE_ACTION_NAMES,
  mobileCapabilityMatters,
  resolveHostMatterForAction,
} from "../../../src/programatter/mobileMatters";
import { cancelAllApprovals, requestUiApproval, type ApprovalDecision, type ApprovalPresentation } from "./approval";
import { updateBridgeStatus } from "./bridgeStatus";
import { PmWebOverlay } from "./vendor/overlay.js";
import type { PmWebBridge } from "./vendor/bridge.js";

const PACK_VERSION = "1.0.0";
const PLAN_TTL_MS = 10 * 60 * 1000;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const EVENT_TTL_MS = 15 * 60 * 1000;
const MAX_BATCH_COMMANDS = 50;
const MAX_BATCH_DEPTH = 4;

function nowMs(): number {
  return Date.now();
}

function randomId(prefix: string): string {
  const value = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "") : `${Math.random()}`.replace(/\D/g, "");
  return `${prefix}_${value.slice(0, 12)}`;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(obj[key])}`).join(",")}}`;
}

function hashString(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + code + index, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ensureObject(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ProgramatterError("INVALID_ARGUMENT", `${name} 必须是对象`);
  }
  return value as Record<string, unknown>;
}

function optionalString(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new ProgramatterError("INVALID_ARGUMENT", `${name} 必须是字符串`);
  return value;
}

function requireString(value: unknown, name: string): string {
  const result = optionalString(value, name);
  if (!result) throw new ProgramatterError("INVALID_ARGUMENT", `缺少参数 ${name}`);
  return result;
}

function optionalInt(value: unknown, name: string, min?: number, max?: number): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) throw new ProgramatterError("INVALID_ARGUMENT", `${name} 必须是整数`);
  if (min !== undefined && value < min) throw new ProgramatterError("INVALID_ARGUMENT", `${name} 不能小于 ${min}`);
  if (max !== undefined && value > max) throw new ProgramatterError("INVALID_ARGUMENT", `${name} 不能大于 ${max}`);
  return value;
}

interface IdentityState {
  uid: string;
  path: string;
  revision: number;
  savedRevision: number;
  diskHash: string | null;
}

interface EventRecord {
  seq: number;
  type: string;
  atMs: number;
  timestamp: string;
  project?: string;
  revision?: number;
  data: Record<string, unknown>;
}

interface TransactionRecord {
  transactionId: string;
  resource: string;
  project: string;
  projectUid: string;
  matter: string;
  kind: "apply" | "undo" | "redo" | "replaceSpec" | "restoreSnapshot" | "save" | "open";
  baseRevision: number;
  revision: number;
  beforeRevision: number;
  afterRevision: number;
  commands: EditorCommand[];
  affectedResources: string[];
  riskTier: PermissionTier;
  changes: SpecDiff | null;
  createdAtMs: number;
  transactionIdempotencyKey?: string;
}

interface PlanRecord {
  planId: string;
  resource: string;
  project: string;
  projectUid: string;
  baseRevision: number;
  normalizedCommands: EditorCommand[];
  affectedResources: string[];
  riskTier: PermissionTier;
  changes: SpecDiff;
  deletedResources: string[];
  durationChanges: SpecDiff["durationChanges"];
  warnings: string[];
  diagnostics: unknown[];
  validationPassed: true;
  createdAtMs: number;
  expiresAt: number;
  beforeSpec: VideoSpec;
  afterSpec: VideoSpec;
  commandRisks: Array<{ index: number; type: string; tier: PermissionTier }>;
}

interface CommandExecutionResult {
  ok: true;
  spec: VideoSpec;
  resolvedCommands: EditorCommand[];
  createdMap: Record<string, { elements: string[]; actions: string[] }>;
  diagnostics: unknown[];
  warnings: string[];
}

type TargetRect = { selector?: string; label: string; x: number; y: number; w: number; h: number; element?: Element };

const UI_SELECTORS: Record<string, string> = {
  workspace: ".app",
  topbar: ".topbar",
  "project-list": ".left-panel",
  "left-panel": ".left-panel",
  canvas: ".canvas-area",
  player: '[data-testid="player-frame"]',
  timeline: ".timeline-panel",
  inspector: ".right-panel",
  diagnostics: ".right-panel",
  bindings: '[data-testid="bindings-panel"]',
  "svg-tree": '[data-testid="svg-tree"]',
  "render-center": ".render-view",
  "render-submit": '[data-testid="submit-render"]',
  "preview-export": '[data-testid="preview-export"]',
  "job-list": ".job-card",
  "verify-report": '[data-testid="job-verify-report"]',
  "scroll-action": ".canvas-area",
  stagger: '[data-testid="svg-stagger"]',
  retime: '[data-testid="svg-retime-apply"]',
  statusbar: '[data-testid="statusbar"]',
  "view-tabs": ".view-tabs",
};

/**
 * Browser-side TechShort Programatter implementation.
 *
 * All State transitions use StudioStore or the existing Studio API so the UI
 * stays in sync. Persistence for identities, plans, transactions, reports and
 * idempotency records uses the local Studio server API.
 */
export class ProgramatterService {
  readonly overlay: PmWebOverlay;
  bridge: PmWebBridge | null = null;
  private identity: IdentityState | null = null;
  private identityPromise: Promise<IdentityState | null> | null = null;
  private lastPath: string | null = null;
  private lastSpecJson: string | null = null;
  private savedSpec: VideoSpec | null = null;
  private savedSpecJson: string | null = null;
  private revision = 0;
  private savedRevision = 0;
  private uiRevision = 0;
  private lastSelectionJson = "";
  private lastJobsJson = "";
  private jobFingerprints = new Map<string, string>();
  private events: EventRecord[] = [];
  private eventSeq = 0;
  private sessionGrants: SessionGrant[] = [];
  private userTrackingEnabled = true;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribe: (() => void) | null = null;
  private disposed = false;
  private approvalFreeze = new Map<string, { projectUid: string; revision: number; argsHash: string; resolved?: unknown }>();
  private pendingActionPromises = new Map<string, Promise<unknown>>();
  private suppressPathReset = false;
  private bridgeUrl: string | null = null;
  private bridgeToken = "";

  constructor(private readonly store: StudioStore) {
    this.overlay = new PmWebOverlay({ document, window });
    this.attachStore();
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe?.();
    this.overlay.destroy();
    if (this.focusTimer) clearTimeout(this.focusTimer);
    void this.bridge?.disconnect();
  }

  private attachStore(): void {
    const state = this.store.getState();
    this.lastPath = state.projectPath;
    this.lastSpecJson = state.spec ? JSON.stringify(state.spec) : null;
    if (state.spec) {
      this.savedSpec = structuredClone(state.spec);
      this.savedSpecJson = this.lastSpecJson;
    }
    this.lastSelectionJson = stableStringify(state.selection);
    this.lastJobsJson = this.jobsFingerprint(state.jobs);
    for (const job of state.jobs) this.jobFingerprints.set(job.id, `${job.status}:${job.stage}:${Math.round((job.progress ?? 0) * 20)}:${job.metadata?.nbFrames ?? ""}:${job.error ?? ""}`);
    if (state.projectPath && state.spec) void this.loadIdentityForPath(state.projectPath, { resetRevision: true });
    this.unsubscribe = this.store.subscribe(() => this.onStoreChange());
  }

  private jobsFingerprint(jobs: RenderJob[]): string {
    return jobs
      .map((job) => `${job.id}:${job.status}:${Math.round((job.progress ?? 0) * 100)}:${job.metadata?.nbFrames ?? ""}:${job.error ?? ""}`)
      .join("|");
  }

  private emitEvent(type: string, data: Record<string, unknown> = {}): EventRecord {
    const atMs = nowMs();
    const event: EventRecord = {
      seq: ++this.eventSeq,
      type,
      atMs,
      timestamp: new Date(atMs).toISOString(),
      project: this.identity ? buildProjectUri({ uid: this.identity.uid }, []) : undefined,
      revision: this.identity?.revision,
      data,
    };
    this.events.push(event);
    this.events = this.events.filter((item) => atMs - item.atMs <= EVENT_TTL_MS).slice(-1000);
    return event;
  }

  private onStoreChange(): void {
    if (this.disposed) return;
    const state = this.store.getState();
    const path = state.projectPath;
    const spec = state.spec;
    const specJson = spec ? JSON.stringify(spec) : null;

    if (path !== this.lastPath) {
      this.lastPath = path;
      this.lastSpecJson = specJson;
      if (this.suppressPathReset) {
        // saveAs manages the new project identity explicitly after store.saveTo resolves.
      } else {
        this.savedSpec = spec ? structuredClone(spec) : null;
        this.savedSpecJson = specJson;
        this.revision = 0;
        this.savedRevision = 0;
        this.identity = null;
        if (path && spec) {
          void this.loadIdentityForPath(path, { resetRevision: true });
          this.emitEvent("project.opened", { path, project: buildProjectUri({ path }) });
        }
      }
    } else if (specJson !== this.lastSpecJson) {
      this.lastSpecJson = specJson;
      if (path && spec && this.identity && this.identity.path === path) {
        if (this.lastSpecJson !== this.savedSpecJson && specJson) {
          // Real content change (AI transaction, user edit, undo/redo, restore).
        }
        this.revision += 1;
        this.identity.revision = this.revision;
        this.emitEvent("revision.changed", { revision: this.revision, dirty: state.dirty });
        this.emitEvent("project.changed", { revision: this.revision, dirty: state.dirty });
        this.emitEvent("diagnostics.changed", { errors: state.errorCount, warnings: state.warningCount });
        void api.pgUpdateProject({ uid: this.identity.uid, revision: this.revision }).catch(() => undefined);
      }
    }

    const selectionJson = stableStringify({ selection: state.selection, playhead: state.playhead, view: state.view, rightTab: state.rightTab });
    if (selectionJson !== this.lastSelectionJson) {
      this.lastSelectionJson = selectionJson;
      this.uiRevision += 1;
      this.emitEvent("selection.changed", {
        selection: state.selection,
        playhead: state.playhead,
        view: state.view,
        uiRevision: this.uiRevision,
      });
    }

    const jobsJson = this.jobsFingerprint(state.jobs);
    if (jobsJson !== this.lastJobsJson) {
      this.lastJobsJson = jobsJson;
      for (const job of state.jobs) {
        const fingerprint = `${job.status}:${job.stage}:${Math.round((job.progress ?? 0) * 20)}:${job.metadata?.nbFrames ?? ""}:${job.error ?? ""}`;
        const previous = this.jobFingerprints.get(job.id);
        if (previous === fingerprint) continue;
        this.jobFingerprints.set(job.id, fingerprint);
        const resource = buildPmUri(["jobs", job.id]);
        if (job.status === "queued" && previous === undefined) this.emitEvent("render.queued", { job: resource, status: job.status });
        else if (job.status === "running" && (!previous || !previous.startsWith("running"))) this.emitEvent("render.progress", { job: resource, status: job.status, progress: job.progress, stage: job.stage });
        else if (job.status === "running") this.emitEvent("render.progress", { job: resource, status: job.status, progress: job.progress, stage: job.stage });
        else if (job.status === "done" && (!previous || !previous.startsWith("done"))) this.emitEvent("render.completed", { job: resource, status: job.status, output: job.request?.outputPath });
        else if (job.status === "failed" && (!previous || !previous.startsWith("failed"))) this.emitEvent("render.failed", { job: resource, status: job.status, error: job.error });
        else if (job.status === "cancelled" && (!previous || !previous.startsWith("cancelled"))) this.emitEvent("render.cancelled", { job: resource, status: job.status });
      }
      // Drop stale job fingerprints that are no longer in the loaded history.
      const ids = new Set(state.jobs.map((job) => job.id));
      for (const key of this.jobFingerprints.keys()) if (!ids.has(key)) this.jobFingerprints.delete(key);
    }
  }

  private async loadIdentityForPath(path: string, options: { resetRevision?: boolean } = {}): Promise<IdentityState | null> {
    if (this.identity && this.identity.path === path && !options.resetRevision) return this.identity;
    if (this.identityPromise) {
      const current = await this.identityPromise.catch(() => null);
      if (current && current.path === path) return current;
    }
    const promise = api.pgEnsureProject(path).then(({ identity }) => {
      const state = this.store.getState();
      const isCurrent = state.projectPath === path;
      if (!isCurrent) return identity as IdentityState;
      this.identity = {
        uid: identity.uid,
        path: identity.path,
        revision: options.resetRevision ? identity.revision : Math.max(identity.revision, this.revision),
        savedRevision: options.resetRevision ? identity.savedRevision : Math.max(identity.savedRevision, this.savedRevision),
        diskHash: identity.diskHash,
      };
      this.revision = this.identity.revision;
      this.savedRevision = this.identity.savedRevision;
      if (state.spec) {
        this.savedSpec = structuredClone(state.spec);
        this.savedSpecJson = JSON.stringify(state.spec);
        this.lastSpecJson = this.savedSpecJson;
      }
      return this.identity;
    });
    this.identityPromise = promise;
    try {
      return await promise;
    } finally {
      if (this.identityPromise === promise) this.identityPromise = null;
    }
  }

  private async requireIdentity(): Promise<IdentityState> {
    const state = this.store.getState();
    if (!state.spec || !state.projectPath) {
      throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前没有打开工程", { suggestedActions: ["studio.openProject"] });
    }
    if (this.identity && this.identity.path === state.projectPath) return this.identity;
    const loaded = await this.loadIdentityForPath(state.projectPath, { resetRevision: true });
    if (!loaded) throw new ProgramatterError("STUDIO_NOT_CONNECTED", "无法解析当前工程身份");
    return loaded;
  }

  private projectResource(identity = this.identity): string {
    if (!identity) return buildPmUri(["projects", "@current"]);
    return buildProjectUri({ uid: identity.uid }, []);
  }

  private projectEnvelope(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      ...(this.identity ? { project: this.projectResource(), projectPath: this.identity.path, revision: this.identity.revision } : {}),
      ...extra,
    };
  }

  private emitApprovalFreeze(jobId: string | undefined, value: { projectUid: string; revision: number; argsHash: string; resolved?: unknown }): void {
    if (jobId) this.approvalFreeze.set(jobId, value);
  }

  private takeApprovalFreeze(jobId: string | undefined): { projectUid: string; revision: number; argsHash: string; resolved?: unknown } | null {
    if (!jobId) return null;
    const value = this.approvalFreeze.get(jobId) ?? null;
    if (value) this.approvalFreeze.delete(jobId);
    return value;
  }

  // ---------------------------------------------------------------------------
  // Resource resolution
  // ---------------------------------------------------------------------------
  private async loadProjectSpec(ref: { uid?: string; path?: string }): Promise<{ identity: IdentityState; spec: VideoSpec; isCurrent: boolean }> {
    const state = this.store.getState();
    if (ref.uid && this.identity?.uid === ref.uid && state.spec) {
      return { identity: { ...this.identity, revision: this.revision }, spec: state.spec, isCurrent: true };
    }
    if (ref.path && state.projectPath === ref.path && state.spec) {
      const identity = await this.requireIdentity();
      return { identity, spec: state.spec, isCurrent: true };
    }
    const found = await api.pgLookupProject({ uid: ref.uid, path: ref.path });
    let identity = found.identity as IdentityState | null;
    if (!identity) {
      if (ref.path) {
        const ensured = await api.pgEnsureProject(ref.path);
        identity = ensured.identity as IdentityState;
      } else {
        throw new ProgramatterError("RESOURCE_NOT_FOUND", `找不到项目 ${ref.uid ?? ref.path ?? ""}`);
      }
    }
    const opened = await api.open(identity.path);
    if (!opened.spec) {
      throw new ProgramatterError("VALIDATION_FAILED", `项目 ${identity.path} 无法打开`, { details: { path: identity.path } });
    }
    return { identity, spec: opened.spec, isCurrent: false };
  }

  private async resolveProjectRefFromResource(resource: ParsedResource, options: { allowOther?: boolean } = {}): Promise<{ identity: IdentityState; spec: VideoSpec; isCurrent: boolean }> {
    if (!resource.project) throw new ProgramatterError("RESOURCE_INVALID", "资源不属于任何工程");
    if (resource.project.mode === "current") {
      const identity = await this.requireIdentity();
      const state = this.store.getState();
      if (!state.spec) throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前没有打开工程");
      return { identity: { ...identity, revision: this.revision }, spec: state.spec, isCurrent: true };
    }
    if (!options.allowOther) {
      const state = this.store.getState();
      if (resource.project.mode === "uid" && this.identity && resource.project.uid !== this.identity.uid) {
        throw new ProgramatterError("RESOURCE_PROJECT_MISMATCH", "该操作只允许当前打开工程资源", {
          details: { resource: resource.raw, current: this.projectResource() },
        });
      }
      if (resource.project.mode === "path" && state.projectPath && resource.project.path !== state.projectPath) {
        throw new ProgramatterError("RESOURCE_PROJECT_MISMATCH", "该操作只允许当前打开工程资源", {
          details: { resource: resource.raw, current: this.projectResource() },
        });
      }
    }
    return await this.loadProjectSpec({ uid: resource.project.uid, path: resource.project.path });
  }

  private async loadRecord<T>(collection: string, id: string): Promise<T | null> {
    const res = await api.pgGetRecord(collection, id).catch(() => ({ record: null }));
    return (res.record?.value as T | undefined) ?? null;
  }

  private async saveRecord(collection: string, id: string, value: unknown, ttlMs?: number): Promise<void> {
    await api.pgPutRecord(collection, id, value, ttlMs);
  }

  private async resolveResourceDescriptor(resourceUri: string, options: { allowOther?: boolean; revealAlias?: boolean } = {}): Promise<{ descriptor: ResourceDescriptor; parsed: ParsedResource; spec: VideoSpec | null; identity: IdentityState | null }> {
    const parsed = isPmUri(resourceUri)
      ? parsePmUri(resourceUri)
      : parsePmUri(this.normalizeBareResource(resourceUri));
    if (parsed.kind === "workspace") {
      return {
        descriptor: {
          uri: buildPmUri(["workspace"]),
          canonical: buildPmUri(["workspace"]),
          type: "workspace",
          label: "TechShort Studio workspace",
          exists: true,
          childrenCount: 5,
          data: { collections: ["projects", "jobs", "ui", "commands", "assets"] },
        },
        parsed,
        spec: null,
        identity: null,
      };
    }
    if (parsed.kind === "ui") {
      const target = parsed.uiTarget ?? "";
      if (!(UI_TARGETS as readonly string[]).includes(target) && !UI_SELECTORS[target]) {
        throw new ProgramatterError("RESOURCE_NOT_FOUND", `未知 UI target: ${target}`, { details: { available: UI_TARGETS } });
      }
      return {
        descriptor: {
          uri: buildPmUri(["ui", target]),
          canonical: buildPmUri(["ui", target]),
          type: "ui",
          label: `UI · ${target}`,
          parent: buildPmUri(["workspace"]),
          exists: true,
          data: { target, selector: UI_SELECTORS[target] ?? null },
        },
        parsed,
        spec: null,
        identity: null,
      };
    }
    if (parsed.kind === "commands") {
      return {
        descriptor: {
          uri: buildPmUri(["commands"]),
          canonical: buildPmUri(["commands"]),
          type: "commands",
          label: "TechShort EditorCommand catalog",
          parent: buildPmUri(["workspace"]),
          exists: true,
          childrenCount: Object.keys(COMMAND_REGISTRY).length,
          data: { count: Object.keys(COMMAND_REGISTRY).length },
        },
        parsed,
        spec: null,
        identity: null,
      };
    }
    if (parsed.kind === "command") {
      const def = parsed.commandType ? getCommandDefinition(parsed.commandType) : null;
      if (!def) {
        throw new ProgramatterError("RESOURCE_NOT_FOUND", `未知命令资源: ${parsed.commandType ?? ""}`, {
          details: { available: Object.keys(COMMAND_REGISTRY) },
        });
      }
      return {
        descriptor: {
          uri: buildPmUri(["commands", def.type]),
          canonical: buildPmUri(["commands", def.type]),
          type: "command",
          label: `${def.type} · ${def.title}`,
          parent: buildPmUri(["commands"]),
          exists: true,
          data: commandDescriptor(def, true),
        },
        parsed,
        spec: null,
        identity: null,
      };
    }
    if (parsed.kind === "asset") {
      const assetPath = parsed.assetPath ?? "";
      if (!assetPath || assetPath.includes("..")) throw new ProgramatterError("RESOURCE_PATH_FORBIDDEN", "素材路径非法");
      return {
        descriptor: {
          uri: buildPmUri(["assets", ...assetPath.split("/")]),
          canonical: buildPmUri(["assets", ...assetPath.split("/")]),
          type: "asset",
          label: assetPath,
          parent: buildPmUri(["workspace"]),
          exists: true,
          data: { localPath: `assets/${assetPath}` },
        },
        parsed,
        spec: null,
        identity: null,
      };
    }
    if (parsed.kind === "job") {
      const job = await this.findJob(parsed.jobId ?? "");
      if (!job) throw new ProgramatterError("RESOURCE_NOT_FOUND", `任务 ${parsed.jobId} 不存在`, { details: { resource: parsed.raw } });
      return {
        descriptor: jobDescriptor(job),
        parsed,
        spec: null,
        identity: null,
      };
    }
    if (parsed.kind === "file") {
      const filePath = parsed.filePath ?? "";
      if (!/^(out|studio\/exports)\//.test(filePath) || filePath.includes("..")) {
        throw new ProgramatterError("RESOURCE_PATH_FORBIDDEN", `文件资源不在允许输出目录: ${filePath}`);
      }
      const url = `/api/media/file?path=${encodeURIComponent(filePath)}&token=techshort-studio`;
      let exists: boolean;
      try {
        const res = await fetch(url, { method: "GET", headers: { "x-techshort-studio": "techshort-studio", Range: "bytes=0-0" } });
        exists = res.ok;
      } catch {
        exists = false;
      }
      if (!exists) throw new ProgramatterError("RESOURCE_NOT_FOUND", `文件资源不存在: ${filePath}`, { details: { resource: parsed.raw } });
      return {
        descriptor: {
          uri: buildPmUri(["files", ...filePath.split("/")]),
          canonical: buildPmUri(["files", ...filePath.split("/")]),
          type: "file",
          label: filePath,
          parent: buildPmUri(["workspace"]),
          exists: true,
          data: { path: filePath, mediaUrl: url },
        },
        parsed,
        spec: null,
        identity: null,
      };
    }
    if (parsed.kind === "plan" || parsed.kind === "transaction" || parsed.kind === "report" || parsed.kind === "preview" || parsed.kind === "session" || parsed.kind === "draft" || parsed.kind === "revision" || parsed.kind === "snapshot") {
      const collection = parsed.kind === "revision" ? "revision" : parsed.kind;
      const recordId = parsed.kind === "snapshot" ? `${parsed.snapshotProjectId ?? ""}/${parsed.snapshotFile ?? ""}` : (parsed.recordId ?? "");
      const value = await this.loadRecord<Record<string, unknown>>(collection, recordId);
      if (!value) throw new ProgramatterError("RESOURCE_NOT_FOUND", `${parsed.kind} 资源不存在: ${recordId}`, { details: { resource: parsed.raw } });
      return {
        descriptor: {
          uri: parsed.raw,
          canonical: parsed.raw,
          type: parsed.kind,
          label: `${parsed.kind} · ${recordId}`,
          exists: true,
          data: value,
        },
        parsed,
        spec: null,
        identity: null,
      };
    }
    if (parsed.kind === "project" || parsed.project) {
      // Resolve aliases for active/selected scene/element/action.
      if (parsed.project?.mode === "current" && parsed.alias) {
        const current = this.resolveCurrentAlias(parsed);
        if (!current) throw new ProgramatterError("RESOURCE_ALIAS_UNRESOLVED", `无法解析别名: ${parsed.raw}`, { details: { uri: parsed.raw } });
        if (options.revealAlias) {
          return await this.resolveResourceDescriptor(current, options);
        }
        const nextParsed = parsePmUri(current);
        const resolved = await this.resolveResourceDescriptor(current, { ...options, revealAlias: true });
        return { ...resolved, parsed: nextParsed };
      }
      const loaded = await this.resolveProjectRefFromResource(parsed, { allowOther: options.allowOther ?? true });
      const descriptor = describeSpecResource(loaded.spec, parsed, { uid: loaded.identity.uid, path: loaded.identity.path }, loaded.isCurrent ? this.revision : loaded.identity.revision);
      const availableCommands = Object.values(COMMAND_REGISTRY)
        .filter((def) => def.supportedResources.includes(descriptor.type) || def.supportedResources.includes("any"))
        .map((def) => def.type);
      const availableMatters = this.hostMatters().filter((matter) => !matter.mutates || descriptor.type !== "job").map((matter) => matter.id);
      descriptor.data = {
        ...(descriptor.data ?? {}),
        availableMatters,
        allowedCommands: availableCommands,
        schema: commandSchemaSummary(descriptor.type),
      };
      return { descriptor, parsed, spec: loaded.spec, identity: loaded.identity };
    }
    throw new ProgramatterError("RESOURCE_INVALID", `无法解析资源: ${resourceUri}`, { details: { resource: resourceUri } });
  }

  private normalizeBareResource(value: string): string {
    if (value.startsWith("pm://")) return value;
    if (value.startsWith("examples/") || value.startsWith("studio/projects/") || value.startsWith("studio/exports/previews/")) {
      return buildProjectUri({ path: value });
    }
    if (value.startsWith("out/") || value.startsWith("studio/exports/")) return buildPmUri(["files", ...value.split("/")]);
    if (value.startsWith("assets/")) return buildPmUri(["assets", ...value.split("/")]);
    return value;
  }

  private resolveCurrentAlias(parsed: ParsedResource): string | null {
    const state = this.store.getState();
    if (!state.spec || !state.projectPath) return null;
    const base = this.identity ? buildProjectUri({ uid: this.identity.uid }) : buildProjectUri({ path: state.projectPath });
    if (parsed.alias === "current-project" || parsed.kind === "project") return base;
    if (parsed.alias === "active-scene" || parsed.sceneId === "@active") {
      const sceneId = state.selection.sceneId ?? state.spec.scenes[0]?.id;
      if (!sceneId) return null;
      if (parsed.elementId && parsed.elementId !== "@selected") return `${base}/scenes/${sceneId}/elements/${parsed.elementId}`;
      if (parsed.actionId && parsed.actionId !== "@selected") return `${base}/scenes/${sceneId}/actions/${parsed.actionId}`;
      return `${base}/scenes/${sceneId}`;
    }
    if (parsed.alias === "selected-element" || parsed.elementId === "@selected") {
      const sceneId = state.selection.sceneId;
      const elementId = state.selection.elementId;
      if (!sceneId || !elementId) return null;
      return `${base}/scenes/${sceneId}/elements/${elementId}`;
    }
    if (parsed.alias === "selected-action" || parsed.actionId === "@selected") {
      const sceneId = state.selection.sceneId;
      const actionId = state.selection.actionId;
      if (!sceneId || !actionId) return null;
      return `${base}/scenes/${sceneId}/actions/${actionId}`;
    }
    return null;
  }

  private async normalizeCommandResources(commands: EditorCommand[], project: { uid: string; path: string; spec: VideoSpec }, options: { allowAliases: boolean } = { allowAliases: true }): Promise<{ commands: EditorCommand[]; resources: string[] }> {
    const resources = new Set<string>();
    const idFieldTypes: Record<string, string> = {
      sceneId: "scene",
      elementId: "element",
      actionId: "action",
      narrationId: "narration",
      bindingId: "binding",
      nodeId: "svg-node",
      sourceNodeId: "svg-node",
      guideNodeId: "svg-node",
      trackId: "svg-track",
      linkId: "svg-link",
    };
    const pluralTypes: Record<string, string> = {
      elementIds: "element",
      actionIds: "action",
      nodeIds: "svg-node",
      bindingIds: "binding",
    };
    const state = this.store.getState();
    const resolveTarget = async (raw: string, expected: string): Promise<string> => {
      if (!raw.startsWith("pm://")) return raw;
      let parsed = parsePmUri(raw);
      if (parsed.project?.mode === "current" && parsed.alias) {
        if (!options.allowAliases) throw new ProgramatterError("RESOURCE_ALIAS_UNRESOLVED", "该上下文禁止使用未冻结的动态别名");
        const aliasTarget = this.resolveCurrentAlias(parsed);
        if (!aliasTarget) throw new ProgramatterError("RESOURCE_ALIAS_UNRESOLVED", `无法解析别名: ${raw}`, { details: { uri: raw, expected } });
        parsed = parsePmUri(aliasTarget);
      }
      if (!parsed.project) {
        if (parsed.kind === "svg-track" || parsed.kind === "svg-keyframe" || parsed.kind === "svg-node") throw new ProgramatterError("RESOURCE_PROJECT_MISMATCH", `资源 ${raw} 缺少工程上下文`);
        throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", `资源 ${raw} 不属于工程`);
      }
      const projectMatches =
        parsed.project.mode === "uid" ? parsed.project.uid === project.uid : parsed.project.mode === "path" ? parsed.project.path === project.path : false;
      if (!projectMatches) throw new ProgramatterError("RESOURCE_PROJECT_MISMATCH", `资源 ${raw} 属于其他工程`, { details: { resource: raw, project: buildProjectUri({ uid: project.uid }) } });
      const descriptor = describeSpecResource(project.spec, parsed, { uid: project.uid, path: project.path }, this.revision);
      const actualKind =
        descriptor.type === "project-asset"
          ? "project-asset"
          : descriptor.type === "svg-keyframe"
            ? "svg-keyframe"
            : descriptor.type;
      if (actualKind !== expected) {
        // Allow svg-keyframe where svg-track context is expected only never; strict.
        throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", `资源 ${raw} 类型 ${actualKind} 与字段要求的 ${expected} 不匹配`, {
          details: { resource: raw, expected, actual: actualKind },
        });
      }
      resources.add(descriptor.canonical);
      if (descriptor.type === "scene") return parsed.sceneId as string;
      if (descriptor.type === "element") return parsed.elementId as string;
      if (descriptor.type === "action") return parsed.actionId as string;
      if (descriptor.type === "narration") return parsed.narrationId as string;
      if (descriptor.type === "binding") return parsed.bindingId as string;
      if (descriptor.type === "svg-node") return parsed.svgNodeId as string;
      if (descriptor.type === "svg-link") return parsed.svgLinkId as string;
      if (descriptor.type === "svg-track" || descriptor.type === "svg-keyframe") return parsed.svgTrackId as string;
      if (descriptor.type === "project-asset") return parsed.assetId as string;
      return raw;
    };
    const walk = async (value: unknown, keyHint?: string): Promise<unknown> => {
      if (typeof value === "string") {
        if (keyHint && idFieldTypes[keyHint]) return await resolveTarget(value, idFieldTypes[keyHint] as string);
        if (keyHint === "asset" || keyHint === "assetId") {
          if (!value.startsWith("pm://")) return value;
          const resolved = await resolveTarget(value, "project-asset");
          const assetId = resolved;
          if (keyHint === "assetId") return assetId;
          const asset = project.spec.assets.find((item) => item.id === assetId);
          if (!asset) throw new ProgramatterError("RESOURCE_NOT_FOUND", `工程素材 ${assetId} 不存在`);
          return structuredClone(asset);
        }
        if (value.startsWith("pm://")) {
          throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", `字段 ${keyHint ?? "(root)"} 不支持资源引用 ${value}`);
        }
        return value;
      }
      if (Array.isArray(value)) {
        if (keyHint && pluralTypes[keyHint]) {
          const targetType = pluralTypes[keyHint] as string;
          return await Promise.all(value.map((item) => (typeof item === "string" ? resolveTarget(item, targetType) : walk(item))));
        }
        return await Promise.all(value.map((item) => walk(item)));
      }
      if (value && typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
          out[key] = await walk(item, key);
        }
        return out;
      }
      return value;
    };
    const normalized: EditorCommand[] = [];
    for (const command of commands) {
      const walked = (await walk(command)) as EditorCommand;
      // The recursive walker sees asset IDs on command fields; binding target
      // fields are also normalized through the same key map.
      normalized.push(walked);
    }
    // Ensure top-level project/selection alias freezing for commands using
    // sceneId etc. works; the caller has already frozen project identity.
    void state;
    return { commands: normalized, resources: [...resources] };
  }

  // ---------------------------------------------------------------------------
  // Command draft simulation
  // ---------------------------------------------------------------------------
  private resolvePlaceholders(value: unknown, created: Record<string, { elements: string[]; actions: string[] }>): unknown {
    if (typeof value === "string") {
      const match = /^\$cmd\[(\d+)\]\.created(Element|Action)Ids\[(\d+)\]$/.exec(value);
      if (!match) return value;
      const index = Number(match[1]);
      const kind = match[2] === "Element" ? "elements" : "actions";
      const id = created[String(index)]?.[kind]?.[Number(match[3])];
      if (!id) throw new ProgramatterError("VALIDATION_FAILED", `无法解析前序命令创建的临时资源引用: ${value}`);
      return id;
    }
    if (Array.isArray(value)) return value.map((item) => this.resolvePlaceholders(item, created));
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) out[key] = this.resolvePlaceholders(item, created);
      return out;
    }
    return value;
  }

  private validateCommandNesting(commands: EditorCommand[], depth = 1): void {
    if (commands.length > MAX_BATCH_COMMANDS) throw new ProgramatterError("VALIDATION_FAILED", `批量命令超过 ${MAX_BATCH_COMMANDS} 条上限`);
    if (depth > MAX_BATCH_DEPTH) throw new ProgramatterError("VALIDATION_FAILED", `batch 嵌套超过 ${MAX_BATCH_DEPTH} 层`);
    for (const command of commands) {
      if (command.type === "batch") this.validateCommandNesting(command.commands, depth + 1);
    }
  }

  private executeCommandsOnDraft(spec: VideoSpec, commands: EditorCommand[]): CommandExecutionResult {
    this.validateCommandNesting(commands);
    let draft = structuredClone(spec);
    const created: Record<string, { elements: string[]; actions: string[] }> = {};
    const resolvedCommands: EditorCommand[] = [];
    for (const [index, rawCommand] of commands.entries()) {
      const resolved = this.resolvePlaceholders(rawCommand, created) as EditorCommand;
      const shape = validateCommandShape(resolved);
      if (!shape.ok) {
        throw new ProgramatterError("VALIDATION_FAILED", `命令 #${index} (${shape.type ?? "?"}): ${shape.message}`, {
          details: { commandIndex: index, commandType: shape.type ?? null, diagnostics: [shape.message] },
        });
      }
      const result = applyEditorCommand(draft, resolved as EditorCommand, {});
      if (!result.ok) {
        throw new ProgramatterError("TRANSACTION_FAILED", `命令 #${index} (${resolved.type}) 失败 [${result.code}]: ${result.error}`, {
          details: { commandIndex: index, commandType: resolved.type, code: result.code, diagnostics: [result.error] },
          suggestedActions: ["studio.planCommands", "studio.listCommands"],
        });
      }
      if (result.createdElementIds?.length || result.createdActionIds?.length) {
        created[String(index)] = { elements: result.createdElementIds ?? [], actions: result.createdActionIds ?? [] };
      }
      draft = result.spec;
      resolvedCommands.push(resolved);
    }
    const compiled = compileSpec(draft);
    const diagnostics = compiled.ok ? compiled.diagnostics : compiled.diagnostics;
    if (!compiled.ok) {
      throw new ProgramatterError("VALIDATION_FAILED", "命令执行后的工程无法通过编译", { details: { diagnostics } });
    }
    return {
      ok: true,
      spec: draft,
      resolvedCommands,
      createdMap: created,
      diagnostics,
      warnings: compiled.diagnostics.filter((item) => item.severity === "warning").map((item) => item.message),
    };
  }

  private async resolveCurrentProjectForMutation(projectUri: unknown, expectedRevision?: number): Promise<{ identity: IdentityState; spec: VideoSpec }> {
    const identity = await this.requireIdentity();
    if (projectUri !== undefined && projectUri !== null && projectUri !== "") {
      const uri = requireString(projectUri, "project");
      const parsed = isPmUri(uri) ? parsePmUri(uri) : parsePmUri(this.normalizeBareResource(uri));
      if (parsed.kind !== "project") throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", "project 参数必须是 project 资源 URI");
      const matchesUid = parsed.project?.mode === "uid" && parsed.project.uid === identity.uid;
      const matchesPath = parsed.project?.mode === "path" && parsed.project.path === identity.path;
      const matchesCurrent = parsed.project?.mode === "current";
      if (!matchesUid && !matchesPath && !matchesCurrent) {
        throw new ProgramatterError("RESOURCE_PROJECT_MISMATCH", "目标工程不是当前 Studio 工程", {
          details: { requested: uri, current: this.projectResource(identity) },
        });
      }
    }
    if (expectedRevision !== undefined && expectedRevision !== this.revision) {
      throw new ProgramatterError("REVISION_CONFLICT", "工程 revision 已变化", {
        retryable: true,
        details: { expectedRevision, currentRevision: this.revision, project: this.projectResource(identity) },
        suggestedActions: ["studio.state", "studio.planCommands"],
      });
    }
    const state = this.store.getState();
    if (!state.spec) throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前没有打开工程");
    return { identity: { ...identity, revision: this.revision }, spec: state.spec };
  }

  private async createPlanInternal(args: Record<string, unknown>, options: { allowL2: boolean }): Promise<PlanRecord> {
    const expectedRevision = optionalInt(args.expectedRevision, "expectedRevision", 0);
    const { identity, spec } = await this.resolveCurrentProjectForMutation(args.project, expectedRevision);
    const rawCommands = args.commands;
    if (!Array.isArray(rawCommands) || rawCommands.length === 0) throw new ProgramatterError("INVALID_ARGUMENT", "commands 必须是非空数组");
    const typedCommands = rawCommands as EditorCommand[];
    const normalized = await this.normalizeCommandResources(typedCommands, { uid: identity.uid, path: identity.path, spec });
    const executed = this.executeCommandsOnDraft(spec, normalized.commands);
    const commandRisks = normalized.commands.map((command, index) => ({ index, type: command.type, tier: evaluateCommandRisk(command) }));
    const maxTier = commandRisks.reduce<PermissionTier>((max, item) => higherTier(max, item.tier), "L0");
    const riskTier: PermissionTier = options.allowL2 ? higherTier("L2", maxTier) : higherTier("L1", maxTier);
    if (!options.allowL2 && maxTier === "L2") {
      throw new ProgramatterError("COMMAND_NOT_SUPPORTED", "计划包含 L2 高风险命令；请使用 studio.applyHighRiskCommands", {
        details: { commandRisks: commandRisks.filter((item) => item.tier === "L2"), riskTier: maxTier },
        suggestedActions: ["studio.planCommands", "studio.applyHighRiskCommands"],
      });
    }
    const diff = diffSpecs(spec, executed.spec, { uid: identity.uid, path: identity.path });
    const planId = randomId("plan");
    const createdAtMs = nowMs();
    const plan: PlanRecord = {
      planId,
      resource: buildPmUri(["plans", planId]),
      project: this.projectResource(identity),
      projectUid: identity.uid,
      baseRevision: this.revision,
      normalizedCommands: executed.resolvedCommands,
      affectedResources: [...new Set([...normalized.resources, ...diff.affectedResources])],
      riskTier,
      changes: diff,
      deletedResources: diff.deletedResources,
      durationChanges: diff.durationChanges,
      warnings: executed.warnings,
      diagnostics: executed.diagnostics,
      validationPassed: true,
      createdAtMs,
      expiresAt: createdAtMs + PLAN_TTL_MS,
      beforeSpec: spec,
      afterSpec: executed.spec,
      commandRisks,
    };
    await this.saveRecord("plan", planId, plan, PLAN_TTL_MS);
    return plan;
  }

  private async commitCommands(args: Record<string, unknown>, options: { allowL2: boolean }, ctx?: { job?: { job_id?: string } }): Promise<Record<string, unknown>> {
    const matter = options.allowL2 ? "studio.applyHighRiskCommands" : "studio.applyCommands";
    const expectedRevision = optionalInt(args.expectedRevision, "expectedRevision", 0);
    const planId = optionalString(args.planId, "planId");
    const freeze = this.takeApprovalFreeze(ctx?.job?.job_id);
    let plan: PlanRecord | null = null;
    if (planId) {
      plan = await this.loadRecord<PlanRecord>("plan", planId);
      if (!plan) throw new ProgramatterError("PLAN_EXPIRED", `计划 ${planId} 不存在或已过期`, { retryable: true, suggestedActions: ["studio.planCommands"] });
      if (plan.expiresAt < nowMs()) throw new ProgramatterError("PLAN_EXPIRED", `计划 ${planId} 已过期`, { retryable: true, suggestedActions: ["studio.planCommands"] });
    }
    const identity = await this.requireIdentity();
    if (plan) {
      if (plan.projectUid !== identity.uid) throw new ProgramatterError("RESOURCE_PROJECT_MISMATCH", "计划属于另一个工程", { details: { planProject: plan.project, current: this.projectResource(identity) } });
      if (freeze && freeze.argsHash !== hashString(stableStringify(this.stripMeta(args)))) {
        throw new ProgramatterError("APPROVAL_EXPIRED", "审批后参数发生变化，原审批失效", { retryable: true, suggestedActions: ["studio.planCommands"] });
      }
      if (expectedRevision !== undefined && expectedRevision !== plan.baseRevision) {
        throw new ProgramatterError("REVISION_CONFLICT", "expectedRevision 与计划基准不一致", { retryable: true, details: { expectedRevision, planBaseRevision: plan.baseRevision } });
      }
      if (this.revision !== plan.baseRevision) {
        throw new ProgramatterError("REVISION_CONFLICT", "工程在计划生成后已发生变化，旧计划不能提交", {
          retryable: true,
          details: { planBaseRevision: plan.baseRevision, currentRevision: this.revision },
          suggestedActions: ["studio.diff", "studio.planCommands"],
        });
      }
      if (!options.allowL2 && plan.riskTier === "L2") {
        throw new ProgramatterError("APPROVAL_REQUIRED", "该计划需要 L2 高风险审批", { details: { riskTier: plan.riskTier }, suggestedActions: ["studio.applyHighRiskCommands"] });
      }
    }
    const current = await this.resolveCurrentProjectForMutation(args.project, expectedRevision !== undefined ? expectedRevision : plan ? plan.baseRevision : undefined);
    const state = this.store.getState();
    if (!state.spec) throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前没有打开工程");
    let normalizedCommands: EditorCommand[];
    let affectedResources: string[];
    let riskTier: PermissionTier;
    const beforeSpec = state.spec;
    let afterSpec: VideoSpec;
    let warnings: string[];
    let changes: SpecDiff;
    if (plan) {
      normalizedCommands = plan.normalizedCommands;
      affectedResources = plan.affectedResources;
      riskTier = plan.riskTier;
      afterSpec = plan.afterSpec;
      warnings = plan.warnings;
      changes = plan.changes;
    } else {
      const rawCommands = args.commands;
      if (!Array.isArray(rawCommands) || rawCommands.length === 0) throw new ProgramatterError("INVALID_ARGUMENT", "需要 planId 或非空 commands");
      const typed = rawCommands as EditorCommand[];
      if (freeze?.resolved) {
        const frozen = freeze.resolved as { commands: EditorCommand[]; resources: string[]; riskTier: PermissionTier; afterSpec: VideoSpec; warnings: string[]; changes: SpecDiff };
        normalizedCommands = frozen.commands;
        affectedResources = frozen.resources;
        riskTier = frozen.riskTier;
        afterSpec = frozen.afterSpec;
        warnings = frozen.warnings;
        changes = frozen.changes;
      } else {
        const normalized = await this.normalizeCommandResources(typed, { uid: current.identity.uid, path: current.identity.path, spec: beforeSpec });
        const executed = this.executeCommandsOnDraft(beforeSpec, normalized.commands);
        const maxTier = normalized.commands.reduce<PermissionTier>((max, command) => higherTier(max, evaluateCommandRisk(command)), "L0");
        riskTier = options.allowL2 ? higherTier("L2", maxTier) : higherTier("L1", maxTier);
        if (!options.allowL2 && maxTier === "L2") {
          throw new ProgramatterError("COMMAND_NOT_SUPPORTED", "包含 L2 高风险命令，请使用 studio.applyHighRiskCommands", {
            details: { commands: normalized.commands.map((c, i) => ({ index: i, type: c.type, tier: evaluateCommandRisk(c) })).filter((x) => x.tier === "L2") },
          });
        }
        normalizedCommands = executed.resolvedCommands;
        affectedResources = [...new Set([...normalized.resources, ...diffSpecs(beforeSpec, executed.spec, { uid: identity.uid, path: identity.path }).affectedResources])];
        afterSpec = executed.spec;
        warnings = executed.warnings;
        changes = diffSpecs(beforeSpec, executed.spec, { uid: identity.uid, path: identity.path });
      }
    }
    // Revalidate before commit.
    if (expectedRevision !== undefined && expectedRevision !== this.revision) {
      throw new ProgramatterError("REVISION_CONFLICT", "审批/提交前工程 revision 已变化", {
        retryable: true,
        details: { expectedRevision, currentRevision: this.revision },
        suggestedActions: ["studio.state", "studio.planCommands"],
      });
    }
    const replay = this.executeCommandsOnDraft(beforeSpec, normalizedCommands);
    if (JSON.stringify(replay.spec) !== JSON.stringify(afterSpec)) {
      throw new ProgramatterError("PLAN_EXPIRED", "计划重放结果与规划不一致", { retryable: true, suggestedActions: ["studio.planCommands"] });
    }
    const previousRevision = this.revision;
    const ok = this.store.executeBatch(normalizedCommands, planId ? `AI plan ${planId}` : matter);
    if (!ok) {
      this.emitEvent("transaction.failed", { matter });
      throw new ProgramatterError("TRANSACTION_FAILED", "Studio 拒绝了命令事务（可能因锁定或校验失败）", {
        details: { previousRevision, commandCount: normalizedCommands.length, diagnostics: this.store.getState().compileDiagnostics },
      });
    }
    const newRevision = this.revision;
    const transactionId = randomId("tx");
    const tx: TransactionRecord = {
      transactionId,
      resource: buildPmUri(["transactions", transactionId]),
      project: this.projectResource(identity),
      projectUid: identity.uid,
      matter,
      kind: "apply",
      baseRevision: previousRevision,
      revision: newRevision,
      beforeRevision: previousRevision,
      afterRevision: newRevision,
      commands: normalizedCommands,
      affectedResources,
      riskTier,
      changes,
      createdAtMs: nowMs(),
    };
    await this.saveRecord("transaction", transactionId, tx, 24 * 60 * 60 * 1000);
    this.emitEvent("transaction.committed", { transaction: tx.resource, revision: newRevision, affectedResources });
    return successResult(optionalString(args.requestId, "requestId"), {
      project: this.projectResource(identity),
      revision: newRevision,
      previousRevision,
      transaction: tx.resource,
      affectedResources: tx.affectedResources,
      warnings,
      data: { changes, transactionId, commandCount: normalizedCommands.length, riskTier },
    });
  }

  private stripMeta(args: Record<string, unknown>): Record<string, unknown> {
    const copy = { ...args };
    delete copy.requestId;
    delete copy.idempotencyKey;
    delete copy.expectedRevision;
    return copy;
  }

  // ---------------------------------------------------------------------------
  // Idempotency wrapper
  // ---------------------------------------------------------------------------
  private async withIdempotency<T extends Record<string, unknown>>(
    matter: MatterMeta,
    args: Record<string, unknown>,
    handler: () => Promise<T>,
  ): Promise<Record<string, unknown>> {
    const requestId = optionalString(args.requestId, "requestId");
    const idempotencyKey = optionalString(args.idempotencyKey, "idempotencyKey");
    if (!matter.idempotent || (!requestId && !idempotencyKey)) {
      return await handler();
    }
    const key = `${matter.id}:${idempotencyKey ?? requestId}`;
    const argsHash = hashString(stableStringify({ args: this.stripMeta(args), project: this.identity?.uid ?? null }));
    const existing = await this.loadRecord<{ status: "in_progress" | "completed"; argsHash: string; result?: unknown; createdAtMs: number }>("idempotency", key);
    if (existing) {
      if (existing.argsHash !== argsHash) {
        throw new ProgramatterError("IDEMPOTENCY_CONFLICT", "相同 idempotencyKey/requestId 对应了不同参数", {
          details: { key, existingArgsHash: existing.argsHash, newArgsHash: argsHash },
        });
      }
      if (existing.status === "in_progress") {
        throw new ProgramatterError("IDEMPOTENCY_CONFLICT", "相同幂等键的请求正在进行中", {
          retryable: true,
          details: { key, status: "in_progress", createdAtMs: existing.createdAtMs },
        });
      }
      return { ...(existing.result as Record<string, unknown>), idempotentReplay: true };
    }
    await this.saveRecord("idempotency", key, { status: "in_progress", argsHash, createdAtMs: nowMs() }, IDEMPOTENCY_TTL_MS);
    try {
      const result = await handler();
      await this.saveRecord("idempotency", key, { status: "completed", argsHash, result, createdAtMs: nowMs() }, IDEMPOTENCY_TTL_MS);
      return result;
    } catch (error) {
      await api.pgDeleteRecord("idempotency", key).catch(() => undefined);
      throw error;
    }
  }

  // ---------------------------------------------------------------------------
  // Bridge connection and approval
  // ---------------------------------------------------------------------------
  async connectFromConfig(explicit?: { url?: string; token?: string; siteId?: string; pollWaitMs?: number }): Promise<void> {
    updateBridgeStatus({ state: "connecting" });
    let config = explicit;
    if (!config?.url) {
      try {
        const remote = await api.pmBridgeConfig();
        if (remote.enabled && remote.url) config = { url: remote.url, token: remote.token, siteId: remote.siteId, pollWaitMs: remote.pollWaitMs };
      } catch {
        // ignore config endpoint errors; bridge remains disabled
      }
    }
    if (!config?.url) {
      updateBridgeStatus({ state: "disabled", message: "PM_NODE_BRIDGE_URL 未配置" });
      return;
    }
    if (this.bridge) {
      await this.bridge.disconnect().catch(() => undefined);
      this.bridge = null;
    }
    this.bridgeUrl = config.url.replace(/\/+$/, "");
    this.bridgeToken = config.token ?? "";
    const { PmWebBridge } = await import("./vendor/bridge.js");
    let lastState = "disabled";
    const bridge = new PmWebBridge({
      url: config.url,
      token: config.token ?? "",
      siteId: config.siteId ?? "techshort-studio",
      pollWaitMs: config.pollWaitMs ?? 15000,
      onState: (state: string, detail: any) => {
        const normalized = state === "connected" || state === "reconnected" ? "connected" : state === "reconnecting" ? "reconnecting" : state === "stopped" || state === "disconnected" ? "disabled" : "error";
        updateBridgeStatus({
          state: normalized,
          sessionId: detail?.session_id ?? this.bridge?.info?.().session_id ?? null,
          nodeId: detail?.node_id ?? this.bridge?.info?.().node_id ?? null,
          pack: detail?.pack ?? null,
          ...(normalized === "connected" ? { error: undefined, message: undefined } : {}),
        });
        if (state === "reconnecting" || state === "disconnected" || state === "stopped") {
          cancelAllApprovals(`bridge_${state}`);
        }
        if ((state === "connected" || state === "reconnected") && lastState !== "connected") {
          this.emitEvent("studio.connected", { sessionId: detail?.session_id ?? null, reconnected: state === "reconnected" });
        }
        if (state === "reconnecting" && lastState === "connected") {
          this.emitEvent("studio.disconnected", { reason: "reconnecting" });
        }
        if ((state === "disconnected" || state === "stopped") && lastState !== "disabled") {
          this.emitEvent("studio.disconnected", { reason: state });
        }
        lastState = normalized;
      },
      onError: (error: any) => {
        updateBridgeStatus({ state: "error", error: error?.message ?? String(error) });
      },
    });
    const registeredActionNames = [...APP_ACTION_NAMES, ...(isMobileHostMode() ? MOBILE_BRIDGE_ACTION_NAMES : [])];
    for (const actionName of registeredActionNames) {
      bridge.registerAction(actionName, async (args: unknown, ctx?: { job?: { job_id?: string } }) => {
        const matter = this.hostMatterForAction(actionName);
        if (!matter) return failureResult(new ProgramatterError("COMMAND_NOT_SUPPORTED", `未注册的 app action: ${actionName}`), undefined);
        return await this.handleAction(matter, ensureObject(args ?? {}, "args"), ctx);
      });
    }
    bridge.registerApprovalHandler(async (action: string, rawArgs: unknown, ctx?: { job?: { job_id?: string } }) => {
      return await this.handleApproval(action, ensureObject(rawArgs ?? {}, "args"), ctx);
    });
    this.bridge = bridge as unknown as PmWebBridge;
    try {
      await bridge.connect();
      const info = bridge.info();
      updateBridgeStatus({
        state: "connected",
        sessionId: info.session_id,
        nodeId: info.node_id,
        pack: info.pack,
        actions: info.actions,
      });
    } catch (error) {
      updateBridgeStatus({ state: "error", error: (error as Error).message });
      this.emitEvent("studio.disconnected", { error: (error as Error).message });
    }
  }

  /**
   * The vendored web bridge awaits the approval handler inside its long-poll
   * loop, so a dead PM Node cannot emit a disconnect state until the modal is
   * resolved. Probe /v1/health while a modal is pending and fail closed if the
   * node disappears, preventing an orphaned mutation.
   */
  private startApprovalHealthWatch(): () => void {
    const url = this.bridgeUrl;
    if (!url || typeof fetch !== "function") return () => undefined;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async (): Promise<void> => {
      if (stopped) return;
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 1200);
        try {
          const response = await fetch(`${url}/v1/health`, {
            method: "GET",
            headers: this.bridgeToken ? { Authorization: `Bearer ${this.bridgeToken}` } : {},
            signal: controller.signal,
          });
          if (!response.ok) throw new Error(`health HTTP ${response.status}`);
        } finally {
          clearTimeout(timeout);
        }
        if (!stopped) timer = setTimeout(() => void tick(), 400);
      } catch {
        if (!stopped) cancelAllApprovals("bridge_unreachable");
      }
    };
    timer = setTimeout(() => void tick(), 400);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }

  private approvalArgumentSummary(matter: MatterMeta, args: Record<string, unknown>): string {
    const parts: string[] = [];
    for (const key of ["project", "resource", "projectResource", "videoResource", "specResource", "planId", "path", "frame", "request", "commands", "options"]) {
      if (args[key] !== undefined) {
        const value = args[key];
        const text = typeof value === "string" ? value : JSON.stringify(value);
        parts.push(`${key}: ${text.length > 140 ? `${text.slice(0, 140)}…` : text}`);
      }
    }
    return parts.join(" · ") || "无额外参数";
  }

  private hostMatters(): MatterMeta[] {
    return isMobileHostMode() ? mobileCapabilityMatters(MATTERS) : MATTERS;
  }

  private hostMatterForAction(action: string): MatterMeta | null {
    return resolveHostMatterForAction(action, matterForAction, isMobileHostMode());
  }

  private async handleApproval(action: string, args: Record<string, unknown>, ctx?: { job?: { job_id?: string } }): Promise<boolean> {
    const matter = this.hostMatterForAction(action);
    if (!matter) return false;
    const tier = matter.tier;
    const state = this.store.getState();
    const projectUid = this.identity?.uid;
    const argsHash = hashString(stableStringify({ args: this.stripMeta(args), project: projectUid ?? null }));
    if (tier !== "L2" && mayUseSessionGrant(matter.id, tier, action, projectUid, this.sessionGrants, nowMs(), argsHash)) {
      return true;
    }
    let resolved: unknown;
    let preview: SpecDiff | null = null;
    try {
      const identity = state.spec && state.projectPath ? await this.requireIdentity().catch(() => this.identity) : this.identity;
      if (identity && (matter.id === "studio.applyCommands" || matter.id === "studio.applyHighRiskCommands")) {
        const planId = optionalString(args.planId, "planId");
        if (planId) {
          const plan = await this.loadRecord<PlanRecord>("plan", planId);
          if (plan) preview = plan.changes;
        } else if (Array.isArray(args.commands)) {
          const prepared = await this.createPlanInternal({ ...args, project: args.project ?? this.projectResource(identity) }, { allowL2: matter.id === "studio.applyHighRiskCommands" });
          resolved = {
            commands: prepared.normalizedCommands,
            resources: prepared.affectedResources,
            riskTier: prepared.riskTier,
            afterSpec: prepared.afterSpec,
            warnings: prepared.warnings,
            changes: prepared.changes,
          };
          preview = prepared.changes;
        }
      }
      this.emitApprovalFreeze(ctx?.job?.job_id, { projectUid: identity?.uid ?? "", revision: this.revision, argsHash, resolved });
    } catch (error) {
      this.emitEvent("approval.requested", { matter: matter.id, tier, preparationWarning: (error as Error).message });
      preview = null;
    }
    const resources = diffResourceList(args);
    const pickPath = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value : undefined);
    const requestArg = args.request && typeof args.request === "object" && !Array.isArray(args.request) ? (args.request as Record<string, unknown>) : null;
    const optionsArg = args.options && typeof args.options === "object" && !Array.isArray(args.options) ? (args.options as Record<string, unknown>) : null;
    const explicitOutput = pickPath(args.path) ?? pickPath(requestArg?.outputPath) ?? pickPath(optionsArg?.outputPath);
    const outputPath =
      explicitOutput ??
      (matter.id === "studio.preview"
        ? "studio/exports/previews/<auto>.json → out/previews/<auto>.mp4"
        : matter.id === "studio.render" || matter.id === "studio.captureFrame" || matter.id === "studio.verifyJob"
          ? "未指定（由 Studio 生成）"
          : this.identity?.path ?? "—（仅修改当前 Studio 内存工程，不写文件）");
    const undoability =
      matter.id === "studio.replaceSpec" || matter.id === "studio.restoreSnapshot" || matter.id === "studio.reclaimCache"
        ? "高风险，不承诺一键撤销"
        : matter.id === "studio.saveProject" || matter.id === "studio.render" || matter.id === "studio.preview" || matter.id === "studio.cancelJob" || matter.id === "studio.openProject" || matter.id === "studio.createProject" || matter.id === "studio.createSnapshot"
          ? "不进入 Undo 堆栈；文件/渲染结果需手动处理"
          : "通过 Studio 事务/Undo 可撤销";
    const risk =
      tier === "L2"
        ? "L2 高风险：破坏性/覆盖性修改；逐次审批，不允许本会话记忆。"
        : "L1 写入/渲染：修改当前 Studio 工程或产生输出文件；可选记住相同工程与参数的 L1 请求。";
    const expiresAtMs = nowMs() + 5 * 60 * 1000;
    const bindings = approvalBindings({
      sessionId: this.bridge?.info?.().session_id ?? undefined,
      matter: matter.id,
      action,
      projectUid: this.identity?.uid,
      revision: this.revision,
      resources,
      argsHash,
      planId: optionalString(args.planId, "planId"),
      tier,
      expiresAtMs,
    });
    const presentation: ApprovalPresentation = {
      id: randomId("approval"),
      matter: matter.id,
      action,
      tier,
      title: matter.title,
      description: matter.description,
      source: "PM Node → Studio Web Bridge",
      resources,
      argumentSummary: this.approvalArgumentSummary(matter, args),
      argsHash,
      revision: this.revision,
      project: this.projectResource(),
      outputPath,
      undoability,
      risk,
      canRememberSession: tier === "L1",
      expiresAtMs,
      changes: preview ?? undefined,
      bindings,
    };
    this.emitEvent("approval.requested", { matter: matter.id, tier, argsHash, resources, revision: this.revision, outputPath });
    const stopHealthWatch = this.startApprovalHealthWatch();
    let decision: ApprovalDecision;
    try {
      decision = await requestUiApproval(presentation);
    } finally {
      stopHealthWatch();
    }
    const currentBindings = approvalBindings({
      sessionId: this.bridge?.info?.().session_id ?? undefined,
      matter: matter.id,
      action,
      projectUid: this.identity?.uid,
      revision: this.revision,
      resources,
      argsHash,
      planId: optionalString(args.planId, "planId"),
      tier,
      expiresAtMs,
    });
    const validity = approvalStillValid(bindings, currentBindings);
    if (!decision.allowed) {
      this.emitEvent("approval.resolved", { matter: matter.id, allowed: false, remember: Boolean(decision.remember), argsHash, reason: decision.reason ?? "denied" });
      return false;
    }
    if (!validity.ok) {
      this.emitEvent("approval.resolved", { matter: matter.id, allowed: false, remember: Boolean(decision.remember), argsHash, reason: "binding_changed", detail: validity.reason });
      return false;
    }
    if (tier === "L1" && decision.remember) {
      this.sessionGrants = this.sessionGrants.filter(
        (grant) => !(grant.action === action && grant.matter === matter.id && grant.projectUid === projectUid && grant.argsHash === argsHash),
      );
      this.sessionGrants.push({
        action,
        projectUid,
        matter: matter.id,
        scope: "action",
        argsHash,
        createdAtMs: nowMs(),
      });
    }
    this.emitEvent("approval.resolved", { matter: matter.id, allowed: true, remember: Boolean(decision.remember), argsHash });
    return true;
  }

  // ---------------------------------------------------------------------------
  // Handler dispatcher
  // ---------------------------------------------------------------------------
  private async handleAction(matter: MatterMeta, args: Record<string, unknown>, ctx?: { job?: { job_id?: string } }): Promise<Record<string, unknown>> {
    const requestId = optionalString(args.requestId, "requestId");
    try {
      const result = await this.withIdempotency(matter, args, async () => await this.dispatch(matter, args, ctx));
      if (result && result.ok === false) return result;
      return result;
    } catch (error) {
      return failureResult(error, requestId, this.identity ? { project: this.projectResource(), revision: this.revision } : {});
    }
  }

  private async dispatch(matter: MatterMeta, args: Record<string, unknown>, ctx?: { job?: { job_id?: string } }): Promise<Record<string, unknown>> {
    const requestId = optionalString(args.requestId, "requestId") ?? randomId("req");
    switch (matter.id) {
      case "studio.capabilities":
        return await this.capabilities(args, requestId);
      case "studio.state":
        return await this.state(requestId);
      case "studio.getDiagnostics":
        return await this.diagnostics(requestId);
      case "studio.inspectTimeline":
        return await this.inspectTimeline(requestId);
      case "studio.listTransactions":
        return await this.listTransactions(requestId);
      case "studio.listSnapshots":
        return await this.listSnapshots(requestId);
      case "studio.diff":
        return await this.diff(args, requestId);
      case "studio.listResources":
        return await this.listResources(args, requestId);
      case "studio.describeResource":
        return await this.describeResource(args, requestId);
      case "studio.openProject":
        return await this.openProject(args, requestId);
      case "studio.createProject":
        return await this.createProject(args, requestId);
      case "studio.saveProject":
        return await this.saveProject(args, requestId);
      case "studio.createSnapshot":
        return await this.createSnapshot(args, requestId);
      case "studio.planCommands":
        return await this.planCommands(args, requestId);
      case "studio.applyCommands":
        return await this.commitCommands(args, { allowL2: false }, ctx);
      case "studio.applyHighRiskCommands":
        return await this.commitCommands(args, { allowL2: true }, ctx);
      case "studio.undo":
        return await this.undoRedo(args, "undo", requestId);
      case "studio.redo":
        return await this.undoRedo(args, "redo", requestId);
      case "studio.seek":
        return await this.seek(args, requestId);
      case "studio.select":
        return await this.select(args, requestId);
      case "studio.captureFrame":
        return await this.captureFrame(args, requestId);
      case "studio.getEvents":
        return await this.getEvents(args, requestId);
      case "studio.render":
        return await this.render(args, requestId);
      case "studio.preview":
        return await this.preview(args, requestId);
      case "studio.jobStatus":
        return await this.jobStatus(args, requestId);
      case "studio.waitForJob":
        return await this.waitForJob(args, requestId);
      case "studio.cancelJob":
        return await this.cancelJob(args, requestId);
      case "studio.verifyJob":
        return await this.verifyJob(args, requestId);
      case "studio.replaceSpec":
        return await this.replaceSpec(args, requestId);
      case "studio.restoreSnapshot":
        return await this.restoreSnapshot(args, requestId);
      case "studio.reclaimCache":
        return await this.reclaimCache(args, requestId);
      case "ai.focus":
        return await this.aiFocus(args, requestId);
      case "ai.annotate":
        return await this.aiAnnotate(args, requestId);
      case "ai.tracking":
        return await this.aiTracking(args, requestId);
      case "ai.trackingState":
        return await this.aiTrackingState(requestId);
      case "ai.clear":
        return await this.aiClear(requestId);
      case "video.preflight":
        return await this.mobileVideoPreflight(args, requestId);
      case "video.validate":
        return await this.mobileVideoValidate(args, requestId);
      case "video.designLint":
        return await this.mobileVideoDesignLint(args, requestId);
      case "video.avReport":
        return await this.mobileVideoAvReport(args, requestId);
      case "studio.listCommands":
        return await this.mobileListCommands(args, requestId);
      default:
        throw new ProgramatterError("COMMAND_NOT_SUPPORTED", `未实现的 Matter: ${matter.id}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Discovery / read-only handlers
  // ---------------------------------------------------------------------------
  private async capabilities(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const state = this.store.getState();
    let preflight: unknown;
    try {
      preflight = (await api.renderPreflight(state.spec ?? undefined)).preflight;
    } catch (error) {
      preflight = { ok: false, status: "BLOCKED", error: (error as Error).message };
    }
    const mobile = isMobileHostMode();
    const features = [
      { id: "commands", available: true },
      { id: "resources", available: true },
      { id: "transactions", available: true },
      { id: "permissions", available: true },
      { id: "aiAttention", available: true },
      { id: "events", available: true },
      { id: "captureFrame", available: true, note: mobile ? "Android WebView Thumbnail + PixelCopy real still PNG" : "render-still via RenderQueue; DOM player-only capture is declared unavailable" },
      { id: "playerDomCapture", available: false, reason: "No browser screenshots library; use captureMode=render for exact PNG frames." },
      { id: "androidNativeRender", available: mobile, note: mobile ? "WebView Thumbnail + PixelCopy + MediaCodec H.264/AAC + WebAudio mix + MediaExtractor/MediaCodec verification" : "Desktop host uses Remotion/Chromium/FFmpeg." },
      { id: "manualHumanReview", available: false, reason: "Subjective 1x continuous review requires a human; automation cannot claim it." },
      { id: "realDeviceSafari", available: false, reason: "No Safari/iOS device in this environment." },
    ];
    const connected = Boolean(this.bridge?.info?.().connected);
    const info = this.bridge?.info?.() ?? null;
    const hostMatters = this.hostMatters();
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: {
        pack: { name: "techshort-engine", version: PACK_VERSION },
        studio: { version: APP_VERSION, connected, sessionId: info?.session_id ?? null, nodeId: info?.node_id ?? null, actions: info?.actions ?? [] },
        protocol: { programatter: "pm.exec/v1", matterSchema: "matter/v1", resourceScheme: "pm://techshort/" },
        commandCount: Object.keys(COMMAND_REGISTRY).length,
        commandsResource: buildPmUri(["commands"]),
        matters: hostMatters.map((item) => ({ id: item.id, kind: item.kind, tier: item.tier, requiresApproval: item.requiresApproval, title: item.title, available: item.kind === "shell" || connected })),
        matterCount: hostMatters.length,
        resourceTypes: ["workspace", "project", "draft", "scene", "element", "action", "narration", "music", "binding", "svg-node", "svg-link", "svg-track", "svg-keyframe", "project-asset", "asset", "job", "file", "ui", "command", "commands", "snapshot", "revision", "transaction", "plan", "report", "preview", "session"],
        approvalPolicy: {
          L0: "read-only / observation / AI attention",
          L1: "write/render with Studio approval modal; optional session grant for identical action/project/args",
          L2: "per-request high-risk approval; never remembered",
          trustedEnforcement: "browser-side ProgramatterService computes dynamic risk; caller-declared risk ignored",
        },
        features,
        limitations: [
          mobile
            ? "Android host renders offline via render WebView Thumbnail + PixelCopy + MediaCodec H.264/AAC; shell matters are served by the Studio Web Bridge."
            : "studio.render/preview require Studio Bridge connected; shell matters remain available without Studio.",
          mobile
            ? "captureFrame renders a real still PNG; player DOM screenshot mode remains unavailable."
            : "captureFrame uses real RenderQueue still; player DOM screenshot mode unavailable.",
          "Manual 1x audio-visual review and Safari/iOS real-device verification remain BLOCKED.",
        ],
        renderEnvironment: preflight,
        overlay: this.overlay.state(),
        eventsLatestSeq: this.eventSeq,
      },
    });
  }

  private async loadMobileMatterProject(rawResource: unknown, argName = "resource"): Promise<{ path: string; projectUri: string; raw: unknown }> {
    const resource = requireString(rawResource, argName);
    const parsed = parsePmUri(isPmUri(resource) ? resource : this.normalizeBareResource(resource));
    if (parsed.kind !== "project") throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", "需要 project 资源 URI");
    if (parsed.project?.mode === "current" || parsed.alias === "current-project") {
      throw new ProgramatterError("RESOURCE_ALIAS_UNRESOLVED", "Shell adapter 无法解析 @current；请传入具体 project 资源 URI", {
        suggestedActions: ["使用 pm://techshort/projects/examples/... 或 studio/projects/..."],
      });
    }
    let targetPath: string;
    if (parsed.project?.mode === "uid" && parsed.project.uid) {
      const found = await api.pgLookupProject({ uid: parsed.project.uid });
      if (!found.identity) throw new ProgramatterError("RESOURCE_NOT_FOUND", `找不到项目身份 ${parsed.project.uid}`);
      targetPath = found.identity.path;
    } else if (parsed.project?.path) {
      targetPath = parsed.project.path;
    } else {
      throw new ProgramatterError("RESOURCE_INVALID", `无效 project URI: ${resource}`);
    }
    const opened = await api.open(targetPath);
    return { path: targetPath, projectUri: buildPmUri(["projects", ...targetPath.split("/")]), raw: opened.raw };
  }

  private async mobileVideoPreflight(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const resource = optionalString(args.resource, "resource");
    let spec: unknown = undefined;
    if (resource) {
      const loaded = await this.loadMobileMatterProject(resource);
      spec = loaded.raw;
    }
    const preflight = (await api.renderPreflight(spec)).preflight;
    return successResult(requestId, { ok: true, status: preflight.status, preflight, data: preflight });
  }

  private async mobileVideoValidate(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const loaded = await this.loadMobileMatterProject(args.resource);
    const compiled = compileSpec(loaded.raw);
    if (!compiled.ok) {
      throw new ProgramatterError("VALIDATION_FAILED", formatDiagnostics(compiled.diagnostics), {
        details: { resource: loaded.projectUri, diagnostics: compiled.diagnostics },
      });
    }
    const parsedSpec = VideoSpecSchema.parse(loaded.raw) as VideoSpec;
    const validation = await api.validate(parsedSpec);
    if (validation.missingAssets.length > 0) {
      throw new ProgramatterError(
        "VALIDATION_FAILED",
        `缺少素材: ${validation.missingAssets.map((item) => `${item.assetId}: ${item.localPath}`).join("; ")}`,
        { details: { missingAssets: validation.missingAssets, diagnostics: compiled.diagnostics } },
      );
    }
    const timeline = compiled.timeline;
    return successResult(requestId, {
      ok: true,
      project: loaded.projectUri,
      data: {
        specId: timeline.specId,
        template: timeline.template,
        width: timeline.width,
        height: timeline.height,
        fps: timeline.fps,
        durationInFrames: timeline.durationInFrames,
        durationSec: timeline.durationInFrames / timeline.fps,
        stats: timeline.stats,
        diagnostics: compiled.diagnostics,
        warnings: compiled.diagnostics.filter((item) => item.severity === "warning").map((item) => item.message),
        validationPassed: true,
      },
    });
  }

  private async mobileVideoDesignLint(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const loaded = await this.loadMobileMatterProject(args.resource);
    const maxWarnings = optionalInt(args.maxWarnings, "maxWarnings") ?? -1;
    const result = lintDesign(loaded.raw);
    const errors = result.diagnostics.filter((item) => item.severity === "error").length;
    const warnings = result.diagnostics.filter((item) => item.severity === "warning").length;
    if (errors > 0 || (maxWarnings >= 0 && warnings > maxWarnings)) {
      throw new ProgramatterError("VALIDATION_FAILED", `设计检查未通过：${errors} errors / ${warnings} warnings`, {
        details: { errors, warnings, maxWarnings, diagnostics: result.diagnostics, contrast: result.contrast },
      });
    }
    return successResult(requestId, {
      ok: true,
      project: loaded.projectUri,
      data: { ...result, errors, warnings, maxWarnings },
    });
  }

  private async mobileVideoAvReport(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const videoResource = requireString(args.videoResource, "videoResource");
    const specLoaded = await this.loadMobileMatterProject(args.specResource, "specResource");
    let outputPath: string | null;
    let jobId: string | null = null;
    let range: { from: number; to: number } | undefined;
    const normalized = isPmUri(videoResource) ? videoResource : this.normalizeBareResource(videoResource);
    const parsed = parsePmUri(normalized);
    if (parsed.kind === "job" && parsed.jobId) {
      jobId = parsed.jobId;
      const job = await this.findJob(jobId);
      if (!job) throw new ProgramatterError("JOB_NOT_FOUND", `任务 ${jobId} 不存在`);
      if (job.status !== "done") {
        throw new ProgramatterError("JOB_NOT_FOUND", `任务 ${jobId} 状态为 ${job.status}，未完成`, { details: { status: job.status } });
      }
      outputPath = job.request.outputPath;
      const jobFrom = job.request.from ?? 0;
      const jobTo = job.request.to;
      range = typeof jobTo === "number" && jobTo > jobFrom ? { from: jobFrom, to: jobTo } : undefined;
    } else if (parsed.kind === "file" && parsed.filePath) {
      outputPath = parsed.filePath;
    } else if (!isPmUri(videoResource) && /^(out|studio\/exports)\//.test(videoResource)) {
      outputPath = videoResource;
    } else {
      throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", "需要 job 或 file 资源 URI");
    }
    if (!outputPath || (!/^(out|studio\/exports)\//.test(outputPath) && !outputPath.startsWith("out/")) || outputPath.includes("..")) {
      throw new ProgramatterError("RESOURCE_PATH_FORBIDDEN", `视频文件不在允许输出目录: ${outputPath ?? ""}`);
    }
    const mobileApi = api as typeof api & {
      verifyFile?: (path: string, spec: unknown, range?: { from: number; to: number }) => Promise<{ report: VideoVerificationReport }>;
    };
    let report: VideoVerificationReport;
    if (mobileApi.verifyFile) {
      report = (await mobileApi.verifyFile(outputPath, specLoaded.raw, range)).report;
    } else if (jobId) {
      report = (await api.verifyJob(jobId)).report;
    } else {
      throw new ProgramatterError("CAPABILITY_UNAVAILABLE", "当前宿主不支持按文件路径生成验证报告");
    }
    const reportResource = buildPmUri(["files", ...outputPath.split("/")]);
    return successResult(requestId, {
      ok: report.ok,
      data: {
        report,
        reportResource,
        videoResource,
        checks: report.checks,
        loudness: report.loudness,
        sync: report.sync,
      },
    });
  }

  private async mobileListCommands(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const category = optionalString(args.category, "category");
    const tier = optionalString(args.tier, "tier");
    const type = optionalString(args.type, "type");
    const query = optionalString(args.query, "query");
    const availability = optionalString(args.availability, "availability");
    const boolValue = (value: unknown, fallback: boolean): boolean => {
      if (typeof value === "boolean") return value;
      if (typeof value === "string") {
        if (value === "true" || value === "1" || value === "yes") return true;
        if (value === "false" || value === "0" || value === "no") return false;
      }
      return fallback;
    };
    const includeSchema = boolValue(args.includeSchema, true);
    const includeExamples = boolValue(args.includeExamples, true);
    const numeric = (value: unknown, fallback: number): number => (typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback);
    const limit = Math.max(1, Math.min(500, numeric(args.limit, 100)));
    const cursor = Math.max(0, numeric(args.cursor, 0));
    const all = listCommandDefinitions({
      category: category && category !== "all" ? category : undefined,
      tier: tier && tier !== "all" ? tier : undefined,
      type: type || undefined,
      query: query || undefined,
      availability: availability && availability !== "all" ? availability : undefined,
    });
    const slice = all.slice(cursor, cursor + limit);
    const categories: Record<string, number> = {};
    const tiers: Record<string, number> = { L1: 0, L2: 0 };
    for (const item of all) {
      categories[item.category] = (categories[item.category] ?? 0) + 1;
      const tierValue = item.riskEvaluator(item.example);
      tiers[tierValue] = (tiers[tierValue] ?? 0) + 1;
    }
    const commands = slice.map((def) => {
      const entry = commandDescriptor(def, includeExamples);
      if (!includeSchema) delete entry.inputSchema;
      else entry.riskSchemaVersion = 1;
      return entry;
    });
    return successResult(requestId, {
      ok: true,
      data: {
        version: "1",
        catalogResource: buildPmUri(["commands"]),
        total: all.length,
        count: slice.length,
        commands,
        categories,
        tiers,
        nextCursor: cursor + limit < all.length ? String(cursor + limit) : null,
      },
    });
  }

  private selectionResources(): Record<string, string | null> {
    const state = this.store.getState();
    const base = this.identity ? buildProjectUri({ uid: this.identity.uid }) : null;
    if (!base) return { project: null, scene: null, element: null, action: null };
    return {
      project: base,
      scene: state.selection.sceneId ? `${base}/scenes/${state.selection.sceneId}` : null,
      element: state.selection.sceneId && state.selection.elementId ? `${base}/scenes/${state.selection.sceneId}/elements/${state.selection.elementId}` : null,
      action: state.selection.sceneId && state.selection.actionId ? `${base}/scenes/${state.selection.sceneId}/actions/${state.selection.actionId}` : null,
    };
  }

  private async state(requestId: string): Promise<Record<string, unknown>> {
    const state = this.store.getState();
    let identity: IdentityState | null = this.identity;
    if (state.spec && state.projectPath && !identity) identity = await this.requireIdentity();
    const project = identity ? this.projectResource(identity) : null;
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: {
        studioVersion: APP_VERSION,
        packVersion: PACK_VERSION,
        booted: state.booted,
        project,
        projectPath: state.projectPath,
        specId: state.spec?.id ?? null,
        revision: this.revision,
        savedRevision: this.savedRevision,
        dirty: state.dirty,
        uiRevision: this.uiRevision,
        view: state.view,
        playhead: state.playhead,
        playing: state.playing,
        selection: state.selection,
        selectionResources: this.selectionResources(),
        diagnostics: {
          schema: state.schemaDiagnostics,
          compile: state.compileDiagnostics,
          lint: state.lint.diagnostics,
          missingAssets: state.missingAssets,
          errorCount: state.errorCount,
          warningCount: state.warningCount,
        },
        timeline: state.timeline
          ? {
              durationInFrames: state.timeline.durationInFrames,
              fps: state.timeline.fps,
              width: state.timeline.width,
              height: state.timeline.height,
              scenes: state.timeline.scenes.map((scene) => ({ id: scene.id, range: scene.range })),
              stats: state.timeline.stats,
            }
          : null,
        jobs: state.jobs.slice(0, 20).map((job) => ({
          id: job.id,
          resource: buildPmUri(["jobs", job.id]),
          status: job.status,
          stage: job.stage,
          progress: job.progress,
          outputPath: job.request?.outputPath,
          revision: (job as any).revision ?? null,
        })),
        snapshots: state.snapshots.length,
        undoCount: state.undoCount,
        redoCount: state.redoCount,
        sessionApprovals: this.sessionGrants.map((grant) => ({ action: grant.action, matter: grant.matter, scope: grant.scope, createdAtMs: grant.createdAtMs })),
        overlay: this.overlay.state(),
        trackingEnabled: this.userTrackingEnabled,
        capabilityResource: buildProjectUri({ uid: identity?.uid ?? "unknown" }, []),
        commands: buildPmUri(["commands"]),
        uiTargets: UI_TARGETS.map((target) => buildPmUri(["ui", target])),
      },
    });
  }

  private async diagnostics(requestId: string): Promise<Record<string, unknown>> {
    const state = this.store.getState();
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: {
        schemaDiagnostics: state.schemaDiagnostics,
        compileDiagnostics: state.compileDiagnostics,
        designLint: state.lint,
        missingAssets: state.missingAssets,
        errorCount: state.errorCount,
        warningCount: state.warningCount,
        ok: state.errorCount === 0 && state.missingAssets.length === 0,
      },
    });
  }

  private async inspectTimeline(requestId: string): Promise<Record<string, unknown>> {
    await this.requireIdentity();
    const state = this.store.getState();
    if (!state.spec || !state.timeline) throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前没有可检查的工程时间轴");
    const base = this.projectResource();
    const scenes = state.spec.scenes.map((scene, index) => {
      const timelineScene = state.timeline?.scenes[index];
      return {
        resource: `${base}/scenes/${scene.id}`,
        id: scene.id,
        kind: scene.kind,
        durationFrames: scene.durationFrames,
        range: timelineScene?.range ?? null,
        elementIds: scene.elements.map((e) => e.id),
        actions: scene.actions.map((action) => ({
          id: action.id,
          resource: `${base}/scenes/${scene.id}/actions/${action.id}`,
          kind: action.kind,
          atFrame: action.atFrame,
          durationFrames: action.durationFrames,
          targetId: "targetId" in action ? action.targetId : undefined,
        })),
      };
    });
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: {
        specId: state.spec.id,
        width: state.timeline.width,
        height: state.timeline.height,
        fps: state.timeline.fps,
        durationInFrames: state.timeline.durationInFrames,
        durationSec: state.timeline.durationInFrames / state.timeline.fps,
        stats: state.timeline.stats,
        captions: state.timeline.captions.length,
        audioEvents: state.timeline.audio.length,
        scenes,
        resources: {
          timeline: buildPmUri(["ui", "timeline"]),
          player: buildPmUri(["ui", "player"]),
          canvas: buildPmUri(["ui", "canvas"]),
        },
      },
    });
  }

  private async listTransactions(requestId: string): Promise<Record<string, unknown>> {
    const identity = this.identity;
    const all = (await api.pgListRecords("transaction").catch(() => ({ records: [] }))).records;
    const filtered = all
      .map((record) => record.value as TransactionRecord)
      .filter((item) => !identity || item.projectUid === identity.uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 100);
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: {
        transactions: filtered,
        undoCount: this.store.getState().undoCount,
        redoCount: this.store.getState().redoCount,
      },
    });
  }

  private async listSnapshots(requestId: string): Promise<Record<string, unknown>> {
    const identity = await this.requireIdentity();
    const state = this.store.getState();
    const id = state.spec?.id ?? identity.path;
    const res = await api.snapshots(id).catch(() => ({ snapshots: state.snapshots }));
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: {
        snapshots: res.snapshots.map((snap) => ({
          ...snap,
          resource: buildPmUri(["snapshots", id, snap.file]),
        })),
      },
    });
  }

  private async diff(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const identity = await this.requireIdentity();
    const state = this.store.getState();
    if (!state.spec) throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前没有打开工程");
    let before: VideoSpec | null = this.savedSpec;
    let after: VideoSpec | null = state.spec;
    const project = { uid: identity.uid, path: identity.path };
    const transactionUri = optionalString(args.transaction, "transaction");
    const planId = optionalString(args.planId, "planId");
    if (transactionUri) {
      const parsed = isPmUri(transactionUri) ? parsePmUri(transactionUri) : null;
      if (!parsed || parsed.kind !== "transaction" || !parsed.recordId) throw new ProgramatterError("RESOURCE_INVALID", "transaction 必须是 transaction 资源 URI");
      const tx = await this.loadRecord<TransactionRecord>("transaction", parsed.recordId);
      if (!tx || !tx.changes) throw new ProgramatterError("RESOURCE_NOT_FOUND", `事务 ${parsed.recordId} 不存在或没有 diff`);
      return successResult(requestId, {
        ...this.projectEnvelope(),
        data: { transaction: tx.resource, diff: tx.changes },
      });
    }
    if (planId) {
      const plan = await this.loadRecord<PlanRecord>("plan", planId);
      if (!plan) throw new ProgramatterError("RESOURCE_NOT_FOUND", `计划 ${planId} 不存在`);
      return successResult(requestId, {
        ...this.projectEnvelope(),
        data: { plan: plan.resource, diff: plan.changes, riskTier: plan.riskTier, expiresAt: plan.expiresAt },
      });
    }
    if (args.before && typeof args.before === "object") before = VideoSpecSchema.parse(args.before) as VideoSpec;
    if (args.after && typeof args.after === "object") after = VideoSpecSchema.parse(args.after) as VideoSpec;
    const diff = diffSpecs(before, after, project);
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: { diff, before: before ? specSummary(before) : null, after: after ? specSummary(after) : null },
    });
  }

  private async listResources(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const rootArg = optionalString(args.root, "root") ?? buildPmUri(["workspace"]);
    const kind = optionalString(args.kind, "kind") ?? "all";
    const depth = optionalInt(args.depth, "depth", 0, 4) ?? 2;
    const limit = optionalInt(args.limit, "limit", 1, 500) ?? 200;
    const includeData = args.includeData === true;
    const cursor = optionalString(args.cursor, "cursor");
    const parsed = parsePmUri(isPmUri(rootArg) ? rootArg : this.normalizeBareResource(rootArg));
    const offset = cursor !== undefined ? Number(cursor) : 0;
    if (cursor !== undefined && (!Number.isInteger(offset) || offset < 0)) {
      throw new ProgramatterError("INVALID_ARGUMENT", "cursor 必须是非负整数偏移");
    }
    let resources: ResourceDescriptor[] = [];
    let nextCursor: string | null;
    if (parsed.kind === "workspace" || (parsed.kind === "project" && parsed.project?.mode === "current" && !parsed.sceneId && !parsed.alias)) {
      if (kind === "project" || kind === "all") {
        const state = this.store.getState();
        const list = new Map<string, ResourceDescriptor>();
        if (state.spec && state.projectPath) {
          const identity = await this.requireIdentity();
          const base = this.projectResource(identity);
          list.set(base, {
            uri: base,
            canonical: base,
            type: "project",
            label: `${state.spec.id} · ${state.spec.topic}`,
            revision: this.revision,
            exists: true,
            data: { path: identity.path, current: true, dirty: state.dirty },
          });
        }
        for (const project of state.projects) {
          const uri = buildProjectUri({ path: project.path });
          if (!list.has(uri)) {
            list.set(uri, {
              uri,
              canonical: uri,
              type: "project",
              label: `${project.id} · ${project.topic}`,
              exists: true,
              data: { path: project.path, source: project.source, template: project.template, width: project.width, height: project.height, fps: project.fps, durationFrames: project.durationFrames },
            });
          }
        }
        resources.push(...list.values());
      }
      if (kind === "ui" || kind === "all") {
        resources.push(
          ...UI_TARGETS.map((target) => ({
            uri: buildPmUri(["ui", target]),
            canonical: buildPmUri(["ui", target]),
            type: "ui" as const,
            label: `UI · ${target}`,
            parent: buildPmUri(["workspace"]),
            exists: true,
          })),
        );
      }
      if (kind === "job" || kind === "all") {
        const jobsRes = await api.jobs().catch(() => ({ jobs: this.store.getState().jobs }));
        resources.push(...jobsRes.jobs.slice(0, 50).map((job) => jobDescriptor(job)));
      }
      if (kind === "command" || kind === "commands" || kind === "all") {
        resources.push({
          uri: buildPmUri(["commands"]),
          canonical: buildPmUri(["commands"]),
          type: "commands",
          label: "EditorCommand catalog",
          parent: buildPmUri(["workspace"]),
          exists: true,
          childrenCount: Object.keys(COMMAND_REGISTRY).length,
        });
      }
      const slice = resources.slice(offset, offset + limit);
      nextCursor = offset + limit < resources.length ? String(offset + limit) : null;
      resources = slice;
    } else if (parsed.kind === "project" || parsed.project) {
      const loaded = await this.resolveProjectRefFromResource(parsed, { allowOther: true });
      const result = listProjectResources({ uid: loaded.identity.uid, path: loaded.identity.path }, loaded.spec, {
        kind: kind === "all" ? "all" : (kind as ResourceDescriptor["type"]),
        depth,
        limit,
        includeData,
        cursor: cursor ?? undefined,
      });
      resources = result.resources;
      nextCursor = result.nextCursor;
    } else if (parsed.kind === "commands") {
      const defs = listCommandDefinitions({
        category: optionalString(args.category, "category"),
        query: optionalString(args.query, "query"),
      });
      const slice = defs.slice(offset, offset + limit);
      resources = slice.map((def) => ({
        uri: buildPmUri(["commands", def.type]),
        canonical: buildPmUri(["commands", def.type]),
        type: "command" as const,
        label: `${def.type} · ${def.title}`,
        parent: buildPmUri(["commands"]),
        exists: true,
        data: includeData ? commandDescriptor(def, true) : undefined,
      }));
      nextCursor = offset + limit < defs.length ? String(offset + limit) : null;
    } else {
      throw new ProgramatterError("RESOURCE_INVALID", `该 root 不支持资源枚举: ${rootArg}`);
    }
    // Byte budget for large projects: trim if serialized output exceeds 240 KB.
    let truncated = false;
    while (JSON.stringify(resources).length > 240_000 && resources.length > 1) {
      resources = resources.slice(0, Math.floor(resources.length * 0.75));
      truncated = true;
    }
    if (truncated) nextCursor = String(offset + resources.length);
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: {
        root: parsed.raw,
        resources,
        nextCursor,
        truncated,
        byteBudget: 240_000,
        count: resources.length,
      },
    });
  }

  private async describeResource(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const resource = requireString(args.resource, "resource");
    const resolved = await this.resolveResourceDescriptor(resource, { allowOther: true });
    const descriptor = resolved.descriptor;
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: {
        resource: descriptor,
        canonical: descriptor.canonical,
        uri: descriptor.uri,
        type: descriptor.type,
        exists: descriptor.exists,
        revision: descriptor.revision ?? null,
        parent: descriptor.parent ?? null,
        limits: descriptor.limits ?? [],
        diagnostics: descriptor.diagnostics ?? [],
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Project lifecycle
  // ---------------------------------------------------------------------------
  private async openProject(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const resource = requireString(args.resource ?? args.project, "resource");
    const parsed = parsePmUri(isPmUri(resource) ? resource : this.normalizeBareResource(resource));
    if (parsed.kind !== "project") throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", "studio.openProject 需要 project 资源 URI");
    let targetPath: string;
    if (parsed.project?.mode === "current") {
      throw new ProgramatterError("INVALID_ARGUMENT", "openProject 不能使用 @current；请指定具体 project URI");
    } else if (parsed.project?.mode === "uid") {
      const found = await api.pgLookupProject({ uid: parsed.project.uid });
      if (!found.identity) throw new ProgramatterError("RESOURCE_NOT_FOUND", `项目 ${parsed.project.uid} 不存在`);
      targetPath = found.identity.path;
    } else if (parsed.project?.path) {
      targetPath = parsed.project.path;
    } else {
      throw new ProgramatterError("RESOURCE_INVALID", `无效 project URI: ${resource}`);
    }
    const state = this.store.getState();
    if (state.dirty) {
      throw new ProgramatterError("REVISION_CONFLICT", "当前工程有未保存修改；请先保存或撤销后再切换工程", {
        retryable: true,
        details: { currentProject: state.projectPath, dirty: true },
        suggestedActions: ["studio.saveProject"],
      });
    }
    const opened = await this.store.openProject(targetPath, { skipDirtyCheck: true });
    if (!opened) throw new ProgramatterError("VALIDATION_FAILED", `无法打开工程 ${targetPath}`);
    const identity = await this.loadIdentityForPath(targetPath, { resetRevision: true });
    if (!identity) throw new ProgramatterError("UNKNOWN_ERROR", "打开后未能建立工程身份");
    this.savedSpec = this.store.getState().spec ? structuredClone(this.store.getState().spec as VideoSpec) : null;
    this.savedSpecJson = this.savedSpec ? JSON.stringify(this.savedSpec) : null;
    this.lastSpecJson = this.savedSpecJson;
    this.revision = identity.revision;
    this.savedRevision = identity.savedRevision;
    this.emitEvent("project.opened", { project: this.projectResource(identity), path: identity.path });
    const openTxId = randomId("tx");
    await this.saveRecord("transaction", openTxId, { transactionId: openTxId, resource: buildPmUri(["transactions", openTxId]), project: this.projectResource(identity), projectUid: identity.uid, matter: "studio.openProject", kind: "open", baseRevision: this.revision, revision: this.revision, beforeRevision: this.revision, afterRevision: this.revision, commands: [], affectedResources: [this.projectResource(identity)], riskTier: "L1", changes: null, createdAtMs: nowMs() }, 24 * 60 * 60 * 1000);
    return successResult(requestId, {
      ...this.projectEnvelope({ project: this.projectResource(identity), revision: this.revision }),
      transaction: buildPmUri(["transactions", openTxId]),
      affectedResources: [this.projectResource(identity)],
      warnings: [],
      data: { projectPath: targetPath, specSummary: this.store.getState().spec ? specSummary(this.store.getState().spec as VideoSpec) : null },
    });
  }

  private async createProject(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const id = requireString(args.id, "id");
    const template = requireString(args.template, "template");
    const ok = await this.store.createProject({
      id,
      template,
      topic: optionalString(args.topic, "topic"),
      themeId: optionalString(args.themeId, "themeId"),
    });
    if (!ok) throw new ProgramatterError("TRANSACTION_FAILED", "创建工程失败");
    const state = this.store.getState();
    const path = state.projectPath ?? `studio/projects/${id}.json`;
    const identity = await this.loadIdentityForPath(path, { resetRevision: true });
    if (!identity) throw new ProgramatterError("UNKNOWN_ERROR", "创建后无法建立工程身份");
    this.savedSpec = state.spec ? structuredClone(state.spec) : null;
    this.savedSpecJson = this.savedSpec ? JSON.stringify(this.savedSpec) : null;
    this.lastSpecJson = this.savedSpecJson;
    this.revision = identity.revision;
    this.savedRevision = identity.savedRevision;
    this.emitEvent("project.opened", { project: this.projectResource(identity), path });
    const createTxId = randomId("tx");
    await this.saveRecord("transaction", createTxId, { transactionId: createTxId, resource: buildPmUri(["transactions", createTxId]), project: this.projectResource(identity), projectUid: identity.uid, matter: "studio.createProject", kind: "open", baseRevision: this.revision, revision: this.revision, beforeRevision: this.revision, afterRevision: this.revision, commands: [], affectedResources: [this.projectResource(identity)], riskTier: "L1", changes: null, createdAtMs: nowMs() }, 24 * 60 * 60 * 1000);
    return successResult(requestId, {
      ...this.projectEnvelope({ project: this.projectResource(identity), revision: this.revision }),
      transaction: buildPmUri(["transactions", createTxId]),
      affectedResources: [this.projectResource(identity)],
      warnings: [],
      data: { path, specId: state.spec?.id ?? id },
    });
  }

  private async saveProject(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const identity = await this.requireIdentity();
    const expectedRevision = optionalInt(args.expectedRevision, "expectedRevision", 0);
    if (expectedRevision !== undefined && expectedRevision !== this.revision) {
      throw new ProgramatterError("REVISION_CONFLICT", "保存前 revision 已变化", {
        retryable: true,
        details: { expectedRevision, currentRevision: this.revision },
        suggestedActions: ["studio.state"],
      });
    }
    const state = this.store.getState();
    const currentPath = state.projectPath ?? identity.path;
    const targetRaw = optionalString(args.path, "path");
    const targetPath = targetRaw ?? currentPath;
    if (!targetPath.startsWith("studio/projects/") || !targetPath.endsWith(".json")) {
      throw new ProgramatterError("RESOURCE_PATH_FORBIDDEN", "保存路径必须是 studio/projects/<id>.json", {
        details: { targetPath },
        suggestedActions: ["保存到 studio/projects/ 下的新路径（另存为）"],
      });
    }
    const disk = await api.pgCheckProjectDisk(identity.uid);
    if (disk.currentHash !== identity.diskHash) {
      throw new ProgramatterError("DISK_VERSION_CONFLICT", "工程文件在磁盘上已被外部修改，拒绝覆盖", {
        retryable: false,
        details: { path: identity.path, expectedHash: identity.diskHash, actualHash: disk.currentHash },
        suggestedActions: ["重新打开工程", "另存为新路径"],
      });
    }
    const changesPath = targetPath !== currentPath;
    if (changesPath) this.suppressPathReset = true;
    let ok: boolean;
    try {
      ok = await this.store.saveTo(targetPath, false);
    } finally {
      if (changesPath) this.suppressPathReset = false;
    }
    if (!ok) throw new ProgramatterError("TRANSACTION_FAILED", "Studio 保存失败");
    let nextIdentity: IdentityState;
    if (targetPath !== currentPath) {
      // Save As creates a new project identity and links the workspace to it.
      const ensured = await api.pgEnsureProject(targetPath);
      nextIdentity = {
        uid: ensured.identity.uid,
        path: ensured.identity.path,
        revision: this.revision,
        savedRevision: this.revision,
        diskHash: ensured.identity.diskHash,
      };
      this.identity = nextIdentity;
    } else {
      this.identity = { ...identity, savedRevision: this.revision };
      nextIdentity = this.identity;
    }
    const updated = await api.pgUpdateProject({
      uid: nextIdentity.uid,
      path: nextIdentity.path,
      revision: this.revision,
      savedRevision: this.revision,
      recomputeHash: true,
    });
    this.identity = {
      uid: updated.identity.uid,
      path: updated.identity.path,
      revision: this.revision,
      savedRevision: this.revision,
      diskHash: updated.identity.diskHash,
    };
    this.savedSpec = state.spec ? structuredClone(state.spec) : null;
    this.savedSpecJson = this.savedSpec ? JSON.stringify(this.savedSpec) : null;
    this.savedRevision = this.revision;
    this.emitEvent("project.saved", { project: this.projectResource(this.identity), path: targetPath, revision: this.revision });
    return successResult(requestId, {
      ...this.projectEnvelope({ project: this.projectResource(this.identity), revision: this.revision }),
      transaction: randomId("tx"),
      affectedResources: [this.projectResource(this.identity), buildPmUri(["files", ...targetPath.split("/")])],
      warnings: [],
      data: { path: targetPath, savedRevision: this.savedRevision, diskHash: this.identity.diskHash },
    });
  }

  private async createSnapshot(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    await this.requireIdentity();
    await this.store.createSnapshot();
    const id = this.store.getState().spec?.id;
    if (!id) throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前没有打开工程");
    const snaps = await api.snapshots(id);
    const latest = snaps.snapshots[0];
    if (!latest) throw new ProgramatterError("TRANSACTION_FAILED", "快照创建失败");
    const resource = buildPmUri(["snapshots", id, latest.file]);
    await this.saveRecord("snapshot", `${id}/${latest.file}`, { ...latest, resource });
    return successResult(requestId, {
      ...this.projectEnvelope(),
      transaction: randomId("tx"),
      affectedResources: [resource],
      warnings: [],
      data: { snapshot: { ...latest, resource } },
    });
  }

  private async planCommands(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const plan = await this.createPlanInternal(args, { allowL2: args.allowHighRisk === true });
    void plan.beforeSpec;
    void plan.afterSpec;
    this.emitEvent("plan.created", { plan: plan.resource, riskTier: plan.riskTier, baseRevision: plan.baseRevision });
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: {
        planId: plan.planId,
        planResource: plan.resource,
        project: plan.project,
        baseRevision: plan.baseRevision,
        revision: this.revision,
        normalizedCommands: plan.normalizedCommands,
        affectedResources: plan.affectedResources,
        riskTier: plan.riskTier,
        changes: plan.changes.changes,
        deletedResources: plan.deletedResources,
        before: plan.changes.beforeSummary,
        after: plan.changes.afterSummary,
        durationChanges: plan.durationChanges,
        warnings: plan.warnings,
        diagnostics: plan.diagnostics,
        validationPassed: true,
        expiresAt: plan.expiresAt,
        commandRisks: plan.commandRisks,
      },
    });
  }

  private async undoRedo(args: Record<string, unknown>, mode: "undo" | "redo", requestId: string): Promise<Record<string, unknown>> {
    const identity = await this.requireIdentity();
    const expectedRevision = optionalInt(args.expectedRevision, "expectedRevision", 0);
    if (expectedRevision !== undefined && expectedRevision !== this.revision) {
      throw new ProgramatterError("REVISION_CONFLICT", `${mode} 前 revision 已变化`, {
        retryable: true,
        details: { expectedRevision, currentRevision: this.revision },
        suggestedActions: ["studio.state"],
      });
    }
    const state = this.store.getState();
    if (mode === "undo" && state.undoCount === 0) throw new ProgramatterError("TRANSACTION_FAILED", "没有可撤销的事务");
    if (mode === "redo" && state.redoCount === 0) throw new ProgramatterError("TRANSACTION_FAILED", "没有可重做的事务");
    const transactionUri = optionalString(args.transaction, "transaction");
    if (mode === "undo" && transactionUri) {
      const parsed = isPmUri(transactionUri) ? parsePmUri(transactionUri) : null;
      if (!parsed || parsed.kind !== "transaction" || !parsed.recordId) throw new ProgramatterError("RESOURCE_INVALID", "transaction 必须是 transaction 资源 URI");
      const tx = await this.loadRecord<TransactionRecord>("transaction", parsed.recordId);
      if (!tx) throw new ProgramatterError("RESOURCE_NOT_FOUND", `事务 ${parsed.recordId} 不存在`);
      if (tx.projectUid !== identity.uid) throw new ProgramatterError("RESOURCE_PROJECT_MISMATCH", "事务属于另一个工程");
      if (tx.afterRevision !== this.revision) {
        throw new ProgramatterError("REVISION_CONFLICT", "该事务之后已有新的编辑，不能定向撤销", {
          retryable: true,
          details: { transactionRevision: tx.afterRevision, currentRevision: this.revision },
          suggestedActions: ["studio.listTransactions", "studio.state"],
        });
      }
    }
    const beforeRevision = this.revision;
    if (mode === "undo") this.store.undo();
    else this.store.redo();
    const newRevision = this.revision;
    const transactionId = randomId("tx");
    const tx: TransactionRecord = {
      transactionId,
      resource: buildPmUri(["transactions", transactionId]),
      project: this.projectResource(identity),
      projectUid: identity.uid,
      matter: mode === "undo" ? "studio.undo" : "studio.redo",
      kind: mode,
      baseRevision: beforeRevision,
      revision: newRevision,
      beforeRevision,
      afterRevision: newRevision,
      commands: [],
      affectedResources: [this.projectResource(identity)],
      riskTier: "L1",
      changes: null,
      createdAtMs: nowMs(),
      ...(transactionUri ? { transactionIdempotencyKey: transactionUri } : {}),
    };
    await this.saveRecord("transaction", transactionId, tx, 24 * 60 * 60 * 1000);
    this.emitEvent("transaction.committed", { transaction: tx.resource, revision: newRevision, kind: mode });
    return successResult(requestId, {
      ...this.projectEnvelope({ revision: newRevision }),
      transaction: tx.resource,
      affectedResources: [this.projectResource(identity)],
      warnings: [],
      data: { previousRevision: beforeRevision, revision: newRevision, undoCount: this.store.getState().undoCount, redoCount: this.store.getState().redoCount },
    });
  }

  // ---------------------------------------------------------------------------
  // UI observation & selection
  // ---------------------------------------------------------------------------
  private async seek(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const state = this.store.getState();
    const frame = optionalInt(args.frame, "frame", 0);
    if (frame === undefined) throw new ProgramatterError("INVALID_ARGUMENT", "缺少参数 frame");
    const duration = state.timeline?.durationInFrames ?? 0;
    if (duration > 0 && frame >= duration) throw new ProgramatterError("INVALID_ARGUMENT", `frame ${frame} 超出时间轴范围 0..${duration - 1}`, { details: { frame, durationInFrames: duration } });
    const view = optionalString(args.view, "view");
    if (view && !["workspace", "storyboard", "timeline", "render"].includes(view)) {
      throw new ProgramatterError("INVALID_ARGUMENT", `未知视图: ${view}`);
    }
    if (view) this.store.setView(view as "workspace" | "storyboard" | "timeline" | "render");
    this.store.seekTo(frame);
    return successResult(requestId, {
      ...this.projectEnvelope(),
      affectedResources: [buildPmUri(["ui", "timeline"]), buildPmUri(["ui", "player"])],
      warnings: [],
      data: { frame: this.store.getState().playhead, view: this.store.getState().view, uiRevision: this.uiRevision },
    });
  }

  private parseResourceFromArgs(args: Record<string, unknown>): string | undefined {
    return optionalString(args.resource, "resource") ?? optionalString(args.target, "target");
  }

  private async select(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const state = this.store.getState();
    if (!state.spec) throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前没有打开工程");
    let descriptor: ResourceDescriptor | null = null;
    const resourceArg = this.parseResourceFromArgs(args);
    if (resourceArg) {
      const resolved = await this.resolveResourceDescriptor(resourceArg);
      descriptor = resolved.descriptor;
      const parsed = resolved.parsed;
      const sceneId = parsed.sceneId && parsed.sceneId !== "@active" ? parsed.sceneId : this.store.getState().selection.sceneId ?? this.store.getState().spec?.scenes[0]?.id ?? null;
      if (descriptor.type === "scene" && sceneId) {
        this.store.selectScene(sceneId, false);
        if (args.seek === true) {
          const range = this.store.getState().timeline?.scenes.find((item) => item.id === sceneId)?.range;
          if (range) this.store.seekTo(range.start);
        }
      } else if (descriptor.type === "element" && sceneId && parsed.elementId) {
        this.store.selectScene(sceneId, false);
        this.store.selectElement(parsed.elementId);
        this.store.setLeftTab("scenes");
        this.store.setRightTab("props");
      } else if (descriptor.type === "action" && sceneId && parsed.actionId) {
        this.store.selectAction(parsed.actionId, sceneId, false);
        this.store.setView("workspace");
      } else if (descriptor.type === "svg-node" && sceneId && parsed.elementId && parsed.svgNodeId) {
        this.store.selectScene(sceneId, false);
        this.store.selectElement(parsed.elementId);
        this.store.selectSvgNode(parsed.svgNodeId);
        this.store.setLeftTab("scenes");
        this.store.setRightTab("props");
      } else if (descriptor.type === "svg-track" && sceneId && parsed.elementId && parsed.svgTrackId) {
        this.store.selectScene(sceneId, false);
        this.store.selectElement(parsed.elementId);
        this.store.selectSvgTrack(parsed.svgTrackId);
        this.store.setLeftTab("scenes");
        this.store.setRightTab("props");
      } else if (descriptor.type === "svg-keyframe" && sceneId && parsed.elementId && parsed.svgTrackId && parsed.keyframeFrame !== undefined) {
        this.store.selectScene(sceneId, false);
        this.store.selectElement(parsed.elementId);
        this.store.selectSvgKeys([{ trackId: parsed.svgTrackId, frame: parsed.keyframeFrame }]);
        this.store.setLeftTab("scenes");
        this.store.setRightTab("props");
      } else if (descriptor.type === "binding") {
        this.store.setView("workspace");
        this.store.setRightTab("bindings");
      } else if (descriptor.type === "narration" && parsed.narrationId) {
        this.store.selectNarration(parsed.narrationId);
        this.store.setView("workspace");
      } else if (descriptor.type === "music") {
        this.store.selectMusic();
        this.store.setView("workspace");
      } else if (descriptor.type === "job" && parsed.jobId) {
        this.store.setView("render");
      } else if (descriptor.type === "project") {
        this.store.setView("workspace");
      } else {
        throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", `资源类型 ${descriptor.type} 不支持 studio.select`, { details: { resource: resourceArg } });
      }
    } else {
      const sceneId = optionalString(args.sceneId, "sceneId");
      const elementId = optionalString(args.elementId, "elementId");
      const actionId = optionalString(args.actionId, "actionId");
      if (sceneId) this.store.selectScene(sceneId, false);
      if (elementId) this.store.selectElement(elementId);
      if (actionId) this.store.selectAction(actionId, sceneId ?? null, false);
      if (!sceneId && !elementId && !actionId && args.svgNodeId === undefined) {
        throw new ProgramatterError("INVALID_ARGUMENT", "studio.select 需要 resource 或 sceneId/elementId/actionId");
      }
      if (typeof args.svgNodeId === "string") this.store.selectSvgNode(args.svgNodeId);
    }
    const view = optionalString(args.view, "view");
    if (view && ["workspace", "storyboard", "timeline", "render"].includes(view)) this.store.setView(view as "workspace" | "storyboard" | "timeline" | "render");
    const rightTab = optionalString(args.rightTab, "rightTab");
    if (rightTab && ["props", "json", "diagnostics", "bindings"].includes(rightTab)) this.store.setRightTab(rightTab as "props" | "json" | "diagnostics" | "bindings");
    const leftTab = optionalString(args.leftTab, "leftTab");
    if (leftTab && ["projects", "scenes", "assets", "presets"].includes(leftTab)) this.store.setLeftTab(leftTab as "projects" | "scenes" | "assets" | "presets");
    return successResult(requestId, {
      ...this.projectEnvelope(),
      affectedResources: descriptor ? [descriptor.canonical] : [],
      warnings: [],
      data: {
        selection: this.store.getState().selection,
        selectionResources: this.selectionResources(),
        view: this.store.getState().view,
        uiRevision: this.uiRevision,
      },
    });
  }

  private async captureFrame(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const mode = optionalString(args.mode, "mode") ?? "render";
    if (mode === "player" || mode === "player-dom") {
      throw new ProgramatterError("CAPABILITY_UNAVAILABLE", "Player DOM 截图模式在当前版本不可用；请使用 mode=render（真实 RenderQueue 静帧）", {
        details: { requestedMode: mode, availableModes: ["render"] },
        suggestedActions: ["studio.captureFrame{mode:'render'}"],
      });
    }
    const identity = await this.requireIdentity();
    const state = this.store.getState();
    if (!state.spec || !state.timeline) throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前没有打开工程");
    const expectedRevision = optionalInt(args.revision, "revision", 0);
    if (expectedRevision !== undefined && expectedRevision !== this.revision) {
      throw new ProgramatterError("REVISION_CONFLICT", "captureFrame 请求的 revision 与当前工程不一致", {
        retryable: true,
        details: { requestedRevision: expectedRevision, currentRevision: this.revision },
        suggestedActions: ["studio.state"],
      });
    }
    let frame = optionalInt(args.frame, "frame", 0, state.timeline.durationInFrames - 1);
    if (frame === undefined) {
      if (typeof args.scene === "string") {
        const sceneParsed = isPmUri(args.scene) ? parsePmUri(args.scene) : null;
        const sceneId = sceneParsed?.sceneId ?? args.scene;
        const range = state.timeline.scenes.find((item) => item.id === sceneId)?.range;
        if (!range) throw new ProgramatterError("RESOURCE_NOT_FOUND", `场景 ${String(args.scene)} 不存在`);
        frame = range.start;
      } else {
        frame = state.playhead;
      }
    }
    if (frame < 0 || frame >= state.timeline.durationInFrames) {
      throw new ProgramatterError("INVALID_ARGUMENT", `frame ${frame} 超出范围 0..${state.timeline.durationInFrames - 1}`);
    }
    const requestedWidth = optionalInt(args.width, "width", 160, 3840);
    const scaleArg = typeof args.scale === "number" ? args.scale : undefined;
    const scale = scaleArg ?? (requestedWidth ? Math.max(0.1, Math.min(4, requestedWidth / state.timeline.width)) : 1);
    const stamp = randomId("cap").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 12);
    const outputPath = `out/pg-captures/${state.spec.id}-r${this.revision}-f${frame}-${stamp}.png`;
    const job = await this.store.submitRender({ mode: "still", outputPath, frame, scale });
    if (!job) throw new ProgramatterError("RENDER_FAILED", "captureFrame 无法提交渲染任务");
    const done = await this.waitJobTerminal(job.id, Number(args.timeoutMs ?? 120000));
    if (done.status !== "done") {
      throw new ProgramatterError("RENDER_FAILED", `captureFrame 渲染失败: ${done.error ?? done.status}`, { details: { job: buildPmUri(["jobs", done.id]), status: done.status } });
    }
    const outputResource = buildPmUri(["files", ...outputPath.split("/")]);
    return successResult(requestId, {
      ...this.projectEnvelope(),
      affectedResources: [buildPmUri(["jobs", done.id]), outputResource],
      warnings: args.showAnnotations === true ? ["AI annotations are rendered by the DOM overlay only and never included in RenderQueue stills."] : [],
      data: {
        captureMode: "render-still",
        image: outputResource,
        outputPath,
        job: buildPmUri(["jobs", done.id]),
        project: this.projectResource(identity),
        revision: this.revision,
        frame,
        width: done.metadata?.width ?? Math.round(state.timeline.width * scale),
        height: done.metadata?.height ?? Math.round(state.timeline.height * scale),
        scale,
        metadata: done.metadata,
        diagnostics: {
          errorCount: state.errorCount,
          warningCount: state.warningCount,
          diagnostics: [...state.compileDiagnostics, ...state.schemaDiagnostics, ...state.lint.diagnostics],
        },
        annotationsIncluded: false,
        playerDomCapture: false,
      },
    });
  }

  private async getEvents(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const sinceSeq = optionalInt(args.sinceSeq, "sinceSeq", 0) ?? 0;
    const limit = optionalInt(args.limit, "limit", 1, 500) ?? 100;
    const cursor = optionalString(args.cursor, "cursor");
    const offset = cursor ? Number(cursor) : 0;
    const typesArg = args.types;
    const types = Array.isArray(typesArg) ? typesArg.filter((item): item is string => typeof item === "string") : typeof typesArg === "string" ? [typesArg] : null;
    const cutoff = nowMs() - EVENT_TTL_MS;
    const expiredCount = this.events.filter((item) => item.atMs < cutoff).length;
    const live = this.events.filter((item) => item.atMs >= cutoff && item.seq > sinceSeq && (!types || types.includes(item.type)));
    const slice = live.slice(Number.isFinite(offset) && offset >= 0 ? offset : 0, (Number.isFinite(offset) && offset >= 0 ? offset : 0) + limit);
    const nextIndex = (Number.isFinite(offset) && offset >= 0 ? offset : 0) + limit;
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: {
        events: slice,
        nextCursor: nextIndex < live.length ? String(nextIndex) : null,
        latestSeq: this.eventSeq,
        ttlMs: EVENT_TTL_MS,
        expiredCount,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Render queue
  // ---------------------------------------------------------------------------
  private async findJob(jobId: string): Promise<RenderJob | null> {
    const state = this.store.getState();
    const fromStore = state.jobs.find((job) => job.id === jobId);
    if (fromStore) return fromStore;
    const res = await api.jobs().catch(() => ({ jobs: state.jobs }));
    return res.jobs.find((job) => job.id === jobId) ?? null;
  }

  private async jobIdFromArgs(args: Record<string, unknown>): Promise<string> {
    const resourceArg = optionalString(args.resource, "resource");
    if (resourceArg) {
      const parsed = parsePmUri(isPmUri(resourceArg) ? resourceArg : this.normalizeBareResource(resourceArg));
      if (parsed.kind !== "job" || !parsed.jobId) throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", "resource 必须是 pm://techshort/jobs/<jobId>");
      return parsed.jobId;
    }
    return requireString(args.jobId, "jobId");
  }

  private async waitJobTerminal(jobId: string, timeoutMs: number): Promise<RenderJob> {
    const started = nowMs();
    let last: RenderJob | null = null;
    while (nowMs() - started <= timeoutMs) {
      last = await this.findJob(jobId);
      if (!last) throw new ProgramatterError("JOB_NOT_FOUND", `任务 ${jobId} 不存在`, { details: { job: buildPmUri(["jobs", jobId]) } });
      if (["done", "failed", "cancelled"].includes(last.status)) return last;
      await sleep(300);
    }
    throw new ProgramatterError("JOB_TIMEOUT", `等待任务 ${jobId} 超时（${timeoutMs}ms）`, {
      retryable: true,
      details: { job: buildPmUri(["jobs", jobId]), status: last?.status ?? "unknown", timeoutMs },
      suggestedActions: ["studio.jobStatus", "studio.waitForJob"],
    });
  }

  private async render(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const identity = await this.requireIdentity();
    const expectedRevision = optionalInt(args.expectedRevision, "expectedRevision", 0);
    if (expectedRevision !== undefined && expectedRevision !== this.revision) {
      throw new ProgramatterError("REVISION_CONFLICT", "渲染提交前 revision 已变化", { retryable: true, details: { expectedRevision, currentRevision: this.revision } });
    }
    const request = ensureObject(args.request, "request") as unknown as RenderRequest;
    if (request.mode !== "still" && request.mode !== "video") throw new ProgramatterError("INVALID_ARGUMENT", "request.mode 必须是 still 或 video");
    if (typeof request.outputPath !== "string" || !request.outputPath) throw new ProgramatterError("INVALID_ARGUMENT", "request.outputPath 必填");
    if (!request.outputPath.startsWith("out/") && !request.outputPath.startsWith("studio/exports/")) {
      throw new ProgramatterError("RESOURCE_PATH_FORBIDDEN", "输出路径必须在 out/ 或 studio/exports/ 下", { details: { outputPath: request.outputPath } });
    }
    const state = this.store.getState();
    if (!state.spec || !state.timeline) throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前没有打开工程");
    if (state.errorCount > 0 || state.missingAssets.length > 0) {
      throw new ProgramatterError("VALIDATION_FAILED", "工程存在编译/素材错误，无法渲染", { details: { errorCount: state.errorCount, missingAssets: state.missingAssets, diagnostics: state.compileDiagnostics } });
    }
    const job = await this.store.submitRender(request);
    if (!job) throw new ProgramatterError("RENDER_FAILED", "渲染任务提交失败");
    this.store.setView("render");
    const jobResource = buildPmUri(["jobs", job.id]);
    const outputResource = buildPmUri(["files", ...request.outputPath.split("/")]);
    this.emitEvent("render.queued", { job: jobResource, project: this.projectResource(identity), revision: this.revision, output: outputResource });
    return successResult(requestId, {
      ...this.projectEnvelope(),
      transaction: randomId("tx"),
      affectedResources: [jobResource, outputResource],
      warnings: state.warningCount > 0 ? [`工程存在 ${state.warningCount} 条 warning，渲染仍已提交`] : [],
      data: {
        job: jobResource,
        jobId: job.id,
        project: this.projectResource(identity),
        revision: this.revision,
        queuePosition: Math.max(0, this.store.getState().jobs.filter((item) => item.status === "queued" || item.status === "running").findIndex((item) => item.id === job.id)),
        status: job.status,
        progress: job.progress,
        output: outputResource,
        report: null,
        request,
        specHash: job.specHash,
      },
    });
  }

  private async preview(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const identity = await this.requireIdentity();
    const expectedRevision = optionalInt(args.expectedRevision, "expectedRevision", 0);
    if (expectedRevision !== undefined && expectedRevision !== this.revision) {
      throw new ProgramatterError("REVISION_CONFLICT", "预览提交前 revision 已变化", { retryable: true, details: { expectedRevision, currentRevision: this.revision } });
    }
    const options = ensureObject(args.options ?? {}, "options");
    const result = await this.store.submitPreview({
      durationFrames: typeof options.durationFrames === "number" ? options.durationFrames : undefined,
      width: typeof options.width === "number" ? options.width : undefined,
      height: typeof options.height === "number" ? options.height : undefined,
      mute: options.mute === true,
      hideCaptions: options.hideCaptions === true,
    });
    if (!result) throw new ProgramatterError("RENDER_FAILED", "预览任务提交失败");
    this.store.setView("render");
    const jobResource = buildPmUri(["jobs", result.jobId]);
    const projectResource = buildProjectUri({ path: result.projectPath });
    const outputResource = buildPmUri(["files", ...result.outputPath.split("/")]);
    return successResult(requestId, {
      ...this.projectEnvelope(),
      transaction: randomId("tx"),
      affectedResources: [jobResource, projectResource, outputResource],
      warnings: [],
      data: {
        job: jobResource,
        jobId: result.jobId,
        previewProject: projectResource,
        previewProjectPath: result.projectPath,
        output: outputResource,
        outputPath: result.outputPath,
        project: this.projectResource(identity),
        revision: this.revision,
        status: "queued",
      },
    });
  }

  private async jobStatus(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const jobId = await this.jobIdFromArgs(args);
    const job = await this.findJob(jobId);
    if (!job) throw new ProgramatterError("JOB_NOT_FOUND", `任务 ${jobId} 不存在`, { details: { job: buildPmUri(["jobs", jobId]) }, suggestedActions: ["studio.listResources{root:'pm://techshort/workspace',kind:'job'}"] });
    const descriptor = jobDescriptor(job);
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: {
        job: descriptor.canonical,
        status: job.status,
        stage: job.stage,
        progress: job.progress,
        request: job.request,
        metadata: job.metadata,
        error: job.error ?? null,
        logs: job.logs?.slice(-20) ?? [],
        output: job.status === "done" ? buildPmUri(["files", ...job.request.outputPath.split("/")]) : null,
        report: null,
        specHash: job.specHash,
        revision: (job as any).revision ?? null,
      },
    });
  }

  private async waitForJob(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const jobId = await this.jobIdFromArgs(args);
    const timeoutMs = optionalInt(args.timeoutMs, "timeoutMs", 1, 180000) ?? 30000;
    const job = await this.waitJobTerminal(jobId, timeoutMs);
    const descriptor = jobDescriptor(job);
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: {
        job: descriptor.canonical,
        status: job.status,
        stage: job.stage,
        progress: job.progress,
        metadata: job.metadata,
        error: job.error ?? null,
        output: job.status === "done" ? buildPmUri(["files", ...job.request.outputPath.split("/")]) : null,
        report: null,
        specHash: job.specHash,
        revision: (job as any).revision ?? null,
      },
    });
  }

  private async cancelJob(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const jobId = await this.jobIdFromArgs(args);
    const job = await this.findJob(jobId);
    if (!job) throw new ProgramatterError("JOB_NOT_FOUND", `任务 ${jobId} 不存在`);
    await this.store.cancelJob(jobId);
    const updated = (await this.findJob(jobId)) ?? job;
    return successResult(requestId, {
      ...this.projectEnvelope(),
      affectedResources: [buildPmUri(["jobs", jobId])],
      warnings: [],
      data: { job: buildPmUri(["jobs", jobId]), status: updated.status, stage: updated.stage },
    });
  }

  private async verifyJob(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const identity = await this.requireIdentity();
    const jobId = await this.jobIdFromArgs(args);
    const job = await this.findJob(jobId);
    if (!job) throw new ProgramatterError("JOB_NOT_FOUND", `任务 ${jobId} 不存在`);
    if (job.status !== "done" || job.request.mode !== "video") {
      throw new ProgramatterError("VERIFICATION_FAILED", "只有已完成的视频任务可以生成验证报告", { details: { job: buildPmUri(["jobs", jobId]), status: job.status, mode: job.request.mode } });
    }
    const res = await api.verifyJob(jobId);
    const reportId = randomId("rpt");
    const reportResource = buildPmUri(["reports", reportId]);
    const report = res.report;
    await this.saveRecord("report", reportId, { reportId, resource: reportResource, job: buildPmUri(["jobs", jobId]), project: this.projectResource(identity), revision: this.revision, createdAtMs: nowMs(), report }, 24 * 60 * 60 * 1000);
    this.store.setView("render");
    this.store.toast(report.ok ? "ok" : "warn", report.ok ? `AI 成片验证通过：${buildPmUri(["reports", reportId])}` : `AI 成片验证发现问题：${report.checks.filter((c) => !c.ok).length} 项失败`);
    return successResult(requestId, {
      ...this.projectEnvelope(),
      affectedResources: [reportResource, buildPmUri(["jobs", jobId])],
      warnings: report.ok ? [] : report.checks.filter((c) => !c.ok).map((c) => `${c.id}: ${c.detail}`),
      data: {
        job: buildPmUri(["jobs", jobId]),
        reportResource,
        reportId,
        ok: report.ok,
        report,
        checks: report.checks,
        loudness: report.loudness,
        sync: report.sync,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // L2 project operations
  // ---------------------------------------------------------------------------
  private async replaceSpec(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const identity = await this.requireIdentity();
    const expectedRevision = optionalInt(args.expectedRevision, "expectedRevision", 0);
    if (expectedRevision !== undefined && expectedRevision !== this.revision) {
      throw new ProgramatterError("REVISION_CONFLICT", "替换 Spec 前 revision 已变化", { retryable: true, details: { expectedRevision, currentRevision: this.revision } });
    }
    const state = this.store.getState();
    if (!state.spec) throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前没有打开工程");
    const parsed = VideoSpecSchema.safeParse(args.spec);
    if (!parsed.success) {
      throw new ProgramatterError("VALIDATION_FAILED", "VideoSpec 校验失败", { details: { issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) } });
    }
    if (!state.dirty && state.projectPath) {
      // no-op if identical
    }
    const before = state.spec;
    const beforeRevision = this.revision;
    const ok = this.store.commitSpec(parsed.data as VideoSpec, "programatter replaceSpec");
    if (!ok) throw new ProgramatterError("TRANSACTION_FAILED", "Studio 拒绝替换 Spec（校验/编译失败）", { details: { diagnostics: this.store.getState().compileDiagnostics } });
    const newRevision = this.revision;
    const changes = diffSpecs(before, parsed.data as VideoSpec, { uid: identity.uid, path: identity.path });
    const transactionId = randomId("tx");
    const tx: TransactionRecord = {
      transactionId,
      resource: buildPmUri(["transactions", transactionId]),
      project: this.projectResource(identity),
      projectUid: identity.uid,
      matter: "studio.replaceSpec",
      kind: "replaceSpec",
      baseRevision: beforeRevision,
      revision: newRevision,
      beforeRevision,
      afterRevision: newRevision,
      commands: [],
      affectedResources: changes.affectedResources,
      riskTier: "L2",
      changes,
      createdAtMs: nowMs(),
    };
    await this.saveRecord("transaction", transactionId, tx, 24 * 60 * 60 * 1000);
    this.emitEvent("transaction.committed", { transaction: tx.resource, revision: newRevision });
    return successResult(requestId, {
      ...this.projectEnvelope({ revision: newRevision }),
      transaction: tx.resource,
      affectedResources: changes.affectedResources,
      warnings: [],
      data: { changes, previousRevision: beforeRevision },
    });
  }

  private async restoreSnapshot(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const identity = await this.requireIdentity();
    const expectedRevision = optionalInt(args.expectedRevision, "expectedRevision", 0);
    if (expectedRevision !== undefined && expectedRevision !== this.revision) {
      throw new ProgramatterError("REVISION_CONFLICT", "恢复快照前 revision 已变化", { retryable: true, details: { expectedRevision, currentRevision: this.revision } });
    }
    const state = this.store.getState();
    if (!state.spec) throw new ProgramatterError("RESOURCE_NOT_FOUND", "当前没有打开工程");
    const resourceArg = optionalString(args.resource, "resource");
    let file = optionalString(args.file, "file");
    if (resourceArg) {
      const parsed = parsePmUri(isPmUri(resourceArg) ? resourceArg : this.normalizeBareResource(resourceArg));
      if (parsed.kind !== "snapshot" || !parsed.snapshotFile) throw new ProgramatterError("RESOURCE_TYPE_MISMATCH", "resource 必须是 snapshot 资源");
      if (parsed.snapshotProjectId && parsed.snapshotProjectId !== state.spec.id) throw new ProgramatterError("RESOURCE_PROJECT_MISMATCH", "快照属于另一个工程");
      file = parsed.snapshotFile;
    }
    if (!file) throw new ProgramatterError("INVALID_ARGUMENT", "需要 snapshot resource 或 file");
    const before = state.spec;
    const beforeRevision = this.revision;
    await this.store.restoreSnapshot(file);
    const after = this.store.getState().spec;
    const newRevision = this.revision;
    if (!after) throw new ProgramatterError("TRANSACTION_FAILED", "恢复快照失败");
    const changes = diffSpecs(before, after, { uid: identity.uid, path: identity.path });
    const transactionId = randomId("tx");
    const tx: TransactionRecord = {
      transactionId,
      resource: buildPmUri(["transactions", transactionId]),
      project: this.projectResource(identity),
      projectUid: identity.uid,
      matter: "studio.restoreSnapshot",
      kind: "restoreSnapshot",
      baseRevision: beforeRevision,
      revision: newRevision,
      beforeRevision,
      afterRevision: newRevision,
      commands: [],
      affectedResources: changes.affectedResources,
      riskTier: "L2",
      changes,
      createdAtMs: nowMs(),
    };
    await this.saveRecord("transaction", transactionId, tx, 24 * 60 * 60 * 1000);
    await api.pgUpdateProject({ uid: identity.uid, revision: this.revision, recomputeHash: true }).catch(() => undefined);
    return successResult(requestId, {
      ...this.projectEnvelope({ revision: newRevision }),
      transaction: tx.resource,
      affectedResources: changes.affectedResources,
      warnings: [],
      data: { file, changes, previousRevision: beforeRevision },
    });
  }

  private async reclaimCache(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    await this.requireIdentity();
    const pruneHistory = args.pruneHistory === true;
    await this.store.reclaimRenderCache(pruneHistory);
    const jobs = (await api.jobs().catch(() => ({ jobs: this.store.getState().jobs }))).jobs;
    return successResult(requestId, {
      ...this.projectEnvelope(),
      affectedResources: [buildPmUri(["workspace"])],
      warnings: [],
      data: { pruneHistory, jobCount: jobs.length, jobs: jobs.slice(0, 20).map((job) => ({ id: job.id, status: job.status, resource: buildPmUri(["jobs", job.id]) })) },
    });
  }

  // ---------------------------------------------------------------------------
  // AI Attention
  // ---------------------------------------------------------------------------
  private async resolveAttentionRect(args: { resource?: string; selector?: string; target?: string; reveal?: boolean; label?: string }): Promise<TargetRect> {
    const state = this.store.getState();
    if (state.focusMode && (args.target === "inspector" || args.target === "left-panel")) {
      // Hidden panels are handled by reveal below rather than reporting 0x0.
    }
    let selector = args.selector;
    let label = args.label ?? "";
    let resourceUri: string | undefined;
    if (args.resource) {
      const resolved = await this.resolveResourceDescriptor(args.resource);
      const descriptor = resolved.descriptor;
      resourceUri = descriptor.canonical;
      label = descriptor.label;
      const parsed = resolved.parsed;
      if (descriptor.type === "project") selector = ".topbar-project, .topbar";
      else if (descriptor.type === "scene") {
        selector = `.clip-scene[data-scene-id="${cssEscape(parsed.sceneId ?? "")}"], .scene-row[data-scene-id="${cssEscape(parsed.sceneId ?? "")}"]`;
      } else if (descriptor.type === "element") {
        selector = `.el-box[data-element-id="${cssEscape(parsed.elementId ?? "")}"]`;
        if (!document.querySelector(selector) && parsed.sceneId) selector = `.clip-scene[data-scene-id="${cssEscape(parsed.sceneId)}"]`;
      } else if (descriptor.type === "action") {
        selector = `.tl-clip[data-action-id="${cssEscape(parsed.actionId ?? "")}"]`;
      } else if (descriptor.type === "svg-node") {
        selector = `[data-testid="svg-tree"] [data-svg-node-id="${cssEscape(parsed.svgNodeId ?? "")}"]`;
        if (!document.querySelector(selector) && parsed.elementId) selector = `.el-box[data-element-id="${cssEscape(parsed.elementId)}"]`;
      } else if (descriptor.type === "svg-track") {
        selector = `[data-testid="svg-tree"]`;
      } else if (descriptor.type === "svg-keyframe") {
        selector = `.timeline-panel`;
      } else if (descriptor.type === "binding") {
        selector = `[data-testid="binding-row-${cssEscape(parsed.bindingId ?? "")}"]`;
        if (!document.querySelector(selector)) selector = `[data-testid="bindings-panel"]`;
      } else if (descriptor.type === "job") {
        selector = `.job-card[data-job-id="${cssEscape(parsed.jobId ?? "")}"]`;
      } else if (descriptor.type === "file" || descriptor.type === "project-asset" || descriptor.type === "asset") {
        selector = ".left-panel, .render-view, .topbar";
      } else if (descriptor.type === "ui") {
        selector = UI_SELECTORS[parsed.uiTarget ?? ""] ?? ".app";
      } else if (descriptor.type === "commands" || descriptor.type === "command") {
        selector = ".topbar";
      } else {
        selector = ".canvas-area";
      }
    } else if (args.target) {
      const targetName = args.target;
      if (isPmUri(targetName)) {
        return await this.resolveAttentionRect({ ...args, resource: targetName });
      }
      selector = UI_SELECTORS[targetName] ?? targetName;
      label = `UI · ${targetName}`;
    }
    if (!selector) throw new ProgramatterError("INVALID_ARGUMENT", "ai target 需要 resource、selector 或 target");
    if (args.reveal) await this.revealSelector(selector, args.target);
    let element: Element | null = document.querySelector(selector);
    if (!element && args.reveal) {
      await this.revealSelector(selector, args.target, true);
      element = document.querySelector(selector);
    }
    if (!element) {
      // Wait briefly for React render after a reveal/view switch.
      for (let attempt = 0; attempt < 8 && !element; attempt += 1) {
        await sleep(50);
        element = document.querySelector(selector);
      }
    }
    if (!element) {
      throw new ProgramatterError("RESOURCE_NOT_FOUND", `AI 目标当前不可见或不存在: ${resourceUri ?? selector}`, {
        details: { selector, resource: resourceUri ?? null, visible: false },
        suggestedActions: ["ai.tracking{enabled:true}", "studio.select", "ai.focus{reveal:true}"],
      });
    }
    const rect = element.getBoundingClientRect();
    const width = window.innerWidth || document.documentElement.clientWidth || 0;
    const height = window.innerHeight || document.documentElement.clientHeight || 0;
    const style = window.getComputedStyle(element);
    const visible = rect.width > 1 && rect.height > 1 && style.display !== "none" && style.visibility !== "hidden" && width > 0 && height > 0;
    if (!visible) {
      throw new ProgramatterError("RESOURCE_STALE", `AI 目标当前不可见: ${resourceUri ?? selector}`, {
        details: { selector, resource: resourceUri ?? null, rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height } },
        suggestedActions: ["ai.focus{reveal:true}"],
      });
    }
    return {
      selector,
      label: label || args.label || selector,
      x: Math.max(0, Math.min(1, rect.left / width)),
      y: Math.max(0, Math.min(1, rect.top / height)),
      w: Math.max(0.001, Math.min(1, rect.width / width)),
      h: Math.max(0.001, Math.min(1, rect.height / height)),
      element,
    };
  }

  private async revealSelector(selector: string, targetName?: string, forceView = false): Promise<void> {
    const state = this.store.getState();
    const target = targetName ?? "";
    if (["render-center", "render-submit", "preview-export", "job-list", "verify-report"].includes(target) || selector.includes("render") || selector.includes("job-card") || selector.includes("submit-render") || selector.includes("preview-export") || selector.includes("job-verify")) {
      if (state.view !== "render") this.store.setView("render");
    } else if (selector.includes("binding")) {
      if (state.view === "render") this.store.setView("workspace");
      this.store.setRightTab("bindings");
    } else if (selector.includes("diag-badge") || target === "diagnostics") {
      if (state.view === "render") this.store.setView("workspace");
      this.store.setRightTab("diagnostics");
    } else if (target === "svg-tree" || target === "stagger" || target === "retime" || selector.includes("svg-")) {
      if (state.view === "render") this.store.setView("workspace");
      this.store.setLeftTab("scenes");
      this.store.setRightTab("props");
    } else if (forceView && ["workspace", "canvas", "player", "timeline", "inspector", "left-panel"].includes(target)) {
      if (state.view === "render" || state.view === "storyboard") this.store.setView("workspace");
    }
    if (target === "inspector" || target === "canvas" || target === "player") {
      if (state.focusMode) this.store.toggleFocusMode();
    }
    await sleep(40);
    const element = document.querySelector(selector);
    if (element && typeof (element as HTMLElement).scrollIntoView === "function") {
      (element as HTMLElement).scrollIntoView({ block: "center", inline: "center", behavior: "instant" as ScrollBehavior });
    }
  }

  private assertAiTrackingEnabled(): void {
    if (!this.userTrackingEnabled) {
      throw new ProgramatterError("CAPABILITY_UNAVAILABLE", "AI 跟随/标注已被用户关闭", {
        retryable: false,
        details: { trackingEnabled: false },
        suggestedActions: ["让用户在 Studio TopBar 重新开启 AI 跟踪，或调用 ai.tracking{enabled:true} 需用户确认"],
      });
    }
  }

  private async aiFocus(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    this.assertAiTrackingEnabled();
    const resource = optionalString(args.resource, "resource");
    const selector = optionalString(args.selector, "selector");
    const target = optionalString(args.target, "target");
    if (!resource && !selector && !target) throw new ProgramatterError("INVALID_ARGUMENT", "ai.focus 需要 resource、selector 或 target");
    this.overlay.setTrackingMode(true);
    const rect = await this.resolveAttentionRect({ resource, selector, target, reveal: args.reveal !== false, label: optionalString(args.label, "label") ?? undefined });
    const focus = this.overlay.trackFocus({
      label: optionalString(args.label, "label") ?? rect.label,
      detail: optionalString(args.detail, "detail") ?? "",
      resource: resource ?? selector ?? target ?? "",
      source: "techshort-resource",
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
    });
    if (this.focusTimer) clearTimeout(this.focusTimer);
    const ttlMs = optionalInt(args.ttlMs, "ttlMs", 100, 600000);
    if (ttlMs !== undefined) {
      this.focusTimer = setTimeout(() => {
        if (!this.disposed) {
          this.overlay.clearFocus();
          this.focusTimer = null;
        }
      }, ttlMs);
    }
    this.emitEvent("ai.focus", { resource: resource ?? selector ?? target, bounds: { x: rect.x, y: rect.y, w: rect.w, h: rect.h } });
    return successResult(requestId, {
      ...this.projectEnvelope(),
      affectedResources: resource ? [resource] : [],
      warnings: [],
      data: {
        focus,
        target: resource ?? selector ?? target,
        bounds: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
        uiRevision: this.uiRevision,
        overlay: this.overlay.state(),
      },
    });
  }

  private async aiAnnotate(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    this.assertAiTrackingEnabled();
    const annotations: Record<string, unknown>[] = [];
    const resources: string[] = [];
    const rawAnnotations = Array.isArray(args.annotations) ? args.annotations : args.annotation ? [args.annotation] : [];
    for (const [index, raw] of rawAnnotations.entries()) {
      if (!raw || typeof raw !== "object") continue;
      const annotation = { ...(raw as Record<string, unknown>) };
      if (typeof annotation.resource === "string") {
        const rect = await this.resolveAttentionRect({ resource: annotation.resource, reveal: args.reveal !== false });
        resources.push(annotation.resource);
        annotations.push({
          id: annotation.id ?? `ann_${index}`,
          kind: annotation.kind ?? annotation.style ?? "highlight",
          ...(annotation.label ?? annotation.text ? { label: annotation.label ?? annotation.text } : {}),
          ...(annotation.color ? { color: annotation.color } : {}),
          x: rect.x,
          y: rect.y,
          w: rect.w,
          h: rect.h,
        });
      } else {
        annotations.push(annotation);
      }
    }
    const targets = Array.isArray(args.targets) ? args.targets : args.resource || args.selector || args.target ? [{ resource: args.resource, selector: args.selector, target: args.target, label: args.label, detail: args.detail }] : [];
    for (const [index, item] of targets.entries()) {
      if (!item || typeof item !== "object") continue;
      const target = item as Record<string, unknown>;
      const rect = await this.resolveAttentionRect({
        resource: optionalString(target.resource, "target.resource"),
        selector: optionalString(target.selector, "target.selector"),
        target: optionalString(target.target, "target.target"),
        reveal: args.reveal !== false,
      });
      const kindRaw = optionalString(target.kind, "target.kind") ?? "highlight";
      const kind = kindRaw === "step" ? "marker" : kindRaw;
      annotations.push({
        id: optionalString(target.id, "target.id") ?? `ann_${rawAnnotations.length + index}`,
        kind,
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
        ...(kind === "marker" ? { text: optionalString(target.label, "target.label") ?? String(index + 1) } : { label: optionalString(target.label, "target.label") ?? rect.label }),
        ...(optionalString(target.color, "target.color") ? { color: target.color } : {}),
        ...(optionalString(target.detail, "target.detail") ? { detail: target.detail } : {}),
      });
      if (typeof target.resource === "string") resources.push(target.resource);
    }
    const state = this.overlay.applyRemote({
      ...(annotations.length > 0 ? { annotations } : {}),
      ...(args.status !== undefined ? { status: String(args.status) } : {}),
      ...(args.subtitle !== undefined ? { subtitle: String(args.subtitle) } : {}),
      ...(args.mode !== undefined ? { mode: args.mode } : {}),
      ...(args.clear === true ? { clear: true } : {}),
      ...(optionalInt(args.ttlMs, "ttlMs", 100, 600000) !== undefined ? { durationMs: args.ttlMs } : {}),
      ...(args.takeover !== undefined ? { takeover: Boolean(args.takeover) } : {}),
      ...(args.hint !== undefined ? { hint: String(args.hint) } : {}),
    });
    this.emitEvent("ai.annotate", { annotations: annotations.length, resources });
    return successResult(requestId, {
      ...this.projectEnvelope(),
      affectedResources: resources,
      warnings: [],
      data: { annotationCount: annotations.length, annotations, overlay: state, uiRevision: this.uiRevision },
    });
  }

  private async aiTracking(args: Record<string, unknown>, requestId: string): Promise<Record<string, unknown>> {
    const enabled = args.enabled !== false;
    this.userTrackingEnabled = enabled;
    const state = this.overlay.applyTracking({
      enabled,
      clearFocus: args.clearFocus === true,
      ...(typeof args.dwellMs === "number" ? { dwellMs: args.dwellMs } : {}),
      ...(typeof args.transitionMs === "number" ? { transitionMs: args.transitionMs } : {}),
      ...(typeof args.pulseMs === "number" ? { pulseMs: args.pulseMs } : {}),
      ...(typeof args.maxQueue === "number" ? { maxQueue: args.maxQueue } : {}),
    });
    if (!enabled) this.overlay.clearFocus();
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: { trackingEnabled: this.userTrackingEnabled, overlay: state, uiRevision: this.uiRevision },
    });
  }

  private async aiTrackingState(requestId: string): Promise<Record<string, unknown>> {
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: { trackingEnabled: this.userTrackingEnabled, overlay: this.overlay.state(), uiRevision: this.uiRevision },
    });
  }

  private async aiClear(requestId: string): Promise<Record<string, unknown>> {
    if (this.focusTimer) {
      clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    this.overlay.clearAll();
    return successResult(requestId, {
      ...this.projectEnvelope(),
      data: { trackingEnabled: this.userTrackingEnabled, overlay: this.overlay.state(), uiRevision: this.uiRevision },
    });
  }

  // Expose methods for UI controls.
  pauseAiTracking(): void {
    this.userTrackingEnabled = false;
    this.overlay.setTrackingMode(false);
    this.overlay.clearFocus();
  }

  resumeAiTracking(): void {
    this.userTrackingEnabled = true;
    this.overlay.setTrackingMode(true);
  }

  clearAttention(): void {
    this.overlay.clearAll();
    if (this.focusTimer) {
      clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
  }
}

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
  return value.replace(/["\\]/g, "\\$&");
}

function jobDescriptor(job: RenderJob): ResourceDescriptor {
  const jobUri = buildPmUri(["jobs", job.id]);
  return {
    uri: jobUri,
    canonical: jobUri,
    type: "job",
    label: `${job.request.mode} · ${job.id} · ${job.status}`,
    exists: true,
    data: {
      id: job.id,
      status: job.status,
      stage: job.stage,
      progress: job.progress,
      request: job.request,
      metadata: job.metadata,
      error: job.error ?? null,
      specHash: job.specHash,
      revision: (job as any).revision ?? null,
      output: job.status === "done" ? buildPmUri(["files", ...job.request.outputPath.split("/")]) : null,
      report: null,
    },
  };
}

function diffResourceList(args: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const key of ["resource", "project", "videoResource", "specResource", "planId"]) {
    const value = args[key];
    if (typeof value === "string" && value) out.push(value.startsWith("pm://") ? value : `pm://techshort/${key}/${value}`);
  }
  if (Array.isArray(args.commands)) {
    for (const command of args.commands as Array<Record<string, unknown>>) {
      for (const key of ["sceneId", "elementId", "actionId", "nodeId", "trackId", "bindingId", "narrationId"]) {
        const value = command?.[key];
        if (typeof value === "string" && value.startsWith("pm://")) out.push(value);
      }
    }
  }
  return [...new Set(out)];
}

function commandDescriptor(def: CommandDefinition, includeExample = false): Record<string, unknown> {
  return {
    type: def.type,
    resource: buildPmUri(["commands", def.type]),
    category: def.category,
    title: def.title,
    description: def.description,
    tier: def.baseTier,
    baseTier: def.baseTier,
    requiresApproval: true,
    mutates: def.mutates,
    undoable: def.undoable,
    resourceFields: def.resourceFields,
    supportedResources: def.supportedResources,
    preconditions: def.preconditions,
    validation: def.validation,
    effects: def.effects,
    availability: def.availability,
    version: def.version,
    inputSchema: toJsonSchema(def.inputSchema),
    ...(includeExample ? { example: def.example, exampleProject: def.exampleProject ?? null } : {}),
  };
}

function commandSchemaSummary(resourceType: string): Record<string, unknown> {
  return { resourceType, note: "Use studio.listCommands for full EditorCommand inputSchema and executable examples" };
}

export { commandResourceFields };
