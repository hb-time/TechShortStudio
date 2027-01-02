export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const TOKEN = "techshort-studio";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        "x-techshort-studio": TOKEN,
        ...(init.body && !(init.body instanceof Blob) && !(init.body instanceof ArrayBuffer)
          ? { "content-type": "application/json" }
          : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch (error) {
    throw new ApiError("NETWORK", `无法连接本地 Studio 服务: ${(error as Error).message}`, 0);
  }
  const text = await response.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(err?.code ?? "HTTP_ERROR", err?.message ?? `HTTP ${response.status}`, response.status);
  }
  return data as T;
}

export const api = {
  health: () => request<{ ok: true; name: string; version: string; root: string; staticReady: boolean }>("/api/health"),
  projects: () => request<{ projects: import("./types").ProjectSummary[] }>("/api/projects"),
  open: (path: string) => request<import("./types").OpenProjectResult>("/api/projects/open", { method: "POST", body: JSON.stringify({ path }) }),
  save: (path: string, spec: unknown, confirmOverwriteExamples = false) =>
    request<import("./types").SaveResult>("/api/projects/save", {
      method: "POST",
      body: JSON.stringify({ path, spec, confirmOverwriteExamples }),
    }),
  create: (params: { id: string; template: string; topic?: string; themeId?: string }) =>
    request<import("./types").SaveResult & { projects: import("./types").ProjectSummary[] }>("/api/projects/create", {
      method: "POST",
      body: JSON.stringify(params),
    }),
  duplicate: (from: string, newId: string) =>
    request<import("./types").SaveResult & { projects: import("./types").ProjectSummary[] }>("/api/projects/duplicate", {
      method: "POST",
      body: JSON.stringify({ from, newId }),
    }),
  snapshots: (id: string) => request<{ snapshots: import("./types").SnapshotInfo[] }>(`/api/projects/snapshots?id=${encodeURIComponent(id)}`),
  snapshot: (id: string, spec: unknown) =>
    request<{ snapshot: import("./types").SnapshotInfo | null; snapshots: import("./types").SnapshotInfo[] }>("/api/projects/snapshot", {
      method: "POST",
      body: JSON.stringify({ id, spec }),
    }),
  restore: (id: string, file: string) =>
    request<{ path: string; opened: import("./types").OpenProjectResult }>("/api/projects/restore", {
      method: "POST",
      body: JSON.stringify({ id, file }),
    }),
  writeRecovery: (id: string, spec: unknown) => request<{ savedAt: string }>("/api/recovery", { method: "POST", body: JSON.stringify({ id, spec }) }),
  clearRecovery: (id: string) => request<{ ok: true }>(`/api/recovery?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
  validate: (spec: unknown) =>
    request<import("./types").ValidateResult>("/api/validate", { method: "POST", body: JSON.stringify({ spec }) }),
  assets: () => request<{ assets: import("./types").AssetRecord[]; references: Record<string, string[]> }>("/api/assets"),
  uploadAsset: (name: string, file: File, overwrite = false) =>
    request<{ asset: import("./types").AssetRecord; svgImport?: import("./types").SvgImportPayload | null; assets: import("./types").AssetRecord[]; references: Record<string, string[]> }>(
      `/api/assets/upload?name=${encodeURIComponent(name)}&overwrite=${overwrite ? "1" : "0"}`,
      { method: "POST", body: file, headers: { "content-type": "application/octet-stream" } },
    ),
  waveform: (path: string, bins = 320) =>
    request<{ peaks: number[] }>(`/api/audio/waveform?path=${encodeURIComponent(path)}&bins=${bins}`),
  submitJob: (spec: unknown, renderRequest: import("./types").RenderRequest) =>
    request<{ job: import("./types").RenderJob }>("/api/render/jobs", { method: "POST", body: JSON.stringify({ spec, request: renderRequest }) }),
  renderPreflight: (spec?: unknown) =>
    request<{
      preflight: {
        ok: boolean;
        status: "READY" | "NEEDS_SETUP" | "BLOCKED";
        node: string;
        browserExecutable: string | null;
        checks: { id: string; ok: boolean; state: string; detail: string; source: string }[];
      };
    }>("/api/render/preflight", spec === undefined ? {} : { method: "POST", body: JSON.stringify({ spec }) }),
  jobs: () => request<{ jobs: import("./types").RenderJob[] }>("/api/render/jobs"),
  renderCache: () =>
    request<{
      assets: {
        referencedVersions: string[];
        lastGc: { removedVersions: string[]; removedBytes: number; keptBytes: number; overCapBytes: number } | null;
      };
    }>("/api/render/cache"),
  reclaimCache: (pruneHistory = false) =>
    request<{
      removedJobs: number;
      gc: { removedVersions: string[]; removedBytes: number; keptBytes: number; overCapBytes: number } | null;
      jobs: import("./types").RenderJob[];
    }>("/api/render/cache/reclaim", { method: "POST", body: JSON.stringify({ pruneHistory }) }),
  renderEventsUrl: () => `/api/render/events?token=${encodeURIComponent(TOKEN)}`,
  cancelJob: (id: string) => request<{ job: import("./types").RenderJob }>(`/api/render/jobs/${id}/cancel`, { method: "POST", body: "{}" }),
  retryJob: (id: string) => request<{ job: import("./types").RenderJob }>(`/api/render/jobs/${id}/retry`, { method: "POST", body: "{}" }),
  verifyJob: (id: string) =>
    request<{ report: import("./types").VideoVerificationReport }>(`/api/render/jobs/${id}/verify`, { method: "POST", body: "{}" }),
  submitPreview: (spec: unknown, options: { durationFrames?: number; width?: number; height?: number; mute?: boolean; hideCaptions?: boolean }, outputPath?: string) =>
    request<{
      preview: { spec: unknown; notes: string[]; durationFrames: number; projectPath: string; outputPath: string };
      job: import("./types").RenderJob;
    }>("/api/render/preview", { method: "POST", body: JSON.stringify({ spec, options, outputPath }) }),
  pmBridgeConfig: () =>
    request<{ enabled: boolean; url: string; token: string; siteId: string; pollWaitMs: number }>("/api/pm-bridge/config"),
  pgEnsureProject: (path: string) =>
    request<{ identity: { uid: string; path: string; revision: number; savedRevision: number; diskHash: string | null; createdAt: string; updatedAt: string } }>(
      "/api/pg/projects/ensure",
      { method: "POST", body: JSON.stringify({ path }) },
    ),
  pgUpdateProject: (input: { uid: string; path?: string; revision?: number; savedRevision?: number; diskHash?: string; recomputeHash?: boolean }) =>
    request<{ identity: { uid: string; path: string; revision: number; savedRevision: number; diskHash: string | null; createdAt: string; updatedAt: string } }>(
      "/api/pg/projects/update",
      { method: "POST", body: JSON.stringify(input) },
    ),
  pgCheckProjectDisk: (uid: string) =>
    request<{ identity: { uid: string; path: string; revision: number; savedRevision: number; diskHash: string | null }; exists: boolean; currentHash: string | null }>(
      "/api/pg/projects/check",
      { method: "POST", body: JSON.stringify({ uid }) },
    ),
  pgLookupProject: (input: { uid?: string; path?: string }) =>
    request<{ identity: { uid: string; path: string; revision: number; savedRevision: number; diskHash: string | null; createdAt: string; updatedAt: string } | null }>(
      "/api/pg/projects/lookup",
      { method: "POST", body: JSON.stringify(input) },
    ),
  pgGetRecord: (collection: string, id: string) =>
    request<{ record: { value: unknown; updatedAtMs: number; expiresAtMs?: number } | null }>("/api/pg/records/get", {
      method: "POST",
      body: JSON.stringify({ collection, id }),
    }),
  pgPutRecord: (collection: string, id: string, value: unknown, ttlMs?: number) =>
    request<{ ok: true }>("/api/pg/records/put", { method: "POST", body: JSON.stringify({ collection, id, value, ttlMs }) }),
  pgDeleteRecord: (collection: string, id: string) =>
    request<{ ok: true }>("/api/pg/records/delete", { method: "POST", body: JSON.stringify({ collection, id }) }),
  pgListRecords: (collection: string) =>
    request<{ records: { id: string; value: unknown; updatedAtMs: number; expiresAtMs?: number }[] }>("/api/pg/records/list", {
      method: "POST",
      body: JSON.stringify({ collection }),
    }),
  thumbnails: (spec: unknown, frames: number[]) =>
    request<{ thumbs: { frame: number; path: string; url: string }[] }>("/api/thumbnails", { method: "POST", body: JSON.stringify({ spec, frames }) }),
};

export function mediaUrl(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/^\/+/, "");
  // Asset library records use paths relative to public/, which are already served statically.
  if (normalized.startsWith("assets/")) {
    return `/${normalized.split("/").map(encodeURIComponent).join("/")}`;
  }
  return `/api/media/file?path=${encodeURIComponent(normalized)}&token=${TOKEN}`;
}
