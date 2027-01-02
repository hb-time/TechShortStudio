export interface ProjectSummary {
  path: string;
  id: string;
  source: "example" | "studio";
  topic: string;
  template: string;
  themeId: string;
  width: number;
  height: number;
  fps: number;
  sceneCount: number;
  durationFrames: number;
  durationSec: number;
  mtimeMs: number;
}

export interface MissingAsset {
  assetId: string;
  localPath: string;
  usedBy: string[];
}

export interface OpenProjectResult {
  ok: boolean;
  path: string;
  source: "example" | "studio";
  raw: unknown;
  spec: import("../../src/schema/spec").VideoSpec | null;
  schemaDiagnostics: import("../../src/schema/diagnostics").Diagnostic[];
  diagnostics: import("../../src/schema/diagnostics").Diagnostic[];
  lint: import("../../src/compiler/designLint").DesignLintResult;
  timeline: import("../../src/compiler/timeline").Timeline | null;
  missingAssets: MissingAsset[];
  recovery: { spec: unknown; savedAt: string } | null;
  originalSchemaVersion?: string;
  needsMigration?: boolean;
}

export interface SaveResult {
  path: string;
  bytes: number;
  snapshot: string | null;
  normalizedSpec: import("../../src/schema/spec").VideoSpec;
  diagnostics: import("../../src/schema/diagnostics").Diagnostic[];
  snapshots?: SnapshotInfo[];
}

export interface SnapshotInfo {
  file: string;
  savedAt: string;
  bytes: number;
  id: string;
}

export interface AssetRecord {
  path: string;
  name: string;
  kind: "image" | "audio" | "video" | "font" | "data" | "caption" | "other";
  bytes: number;
  mtimeMs: number;
  mime: string;
  meta: Record<string, unknown>;
}

export interface SvgImportPayload {
  viewBox: { x: number; y: number; w: number; h: number };
  preserveAspectRatio: string;
  nodes: import("../../src/schema/svg").SvgNode[];
  tracks: import("../../src/schema/svg").SvgTrack[];
  defs: import("../../src/schema/svg").SvgDefs;
}

export interface ValidateResult {
  schemaDiagnostics: import("../../src/schema/diagnostics").Diagnostic[];
  compileDiagnostics: import("../../src/schema/diagnostics").Diagnostic[];
  lint: import("../../src/compiler/designLint").DesignLintResult;
  timeline: { durationInFrames: number; fps: number; width: number; height: number; scenes: number; captions: number; audio: number } | null;
  missingAssets: MissingAsset[];
}

export interface RenderRequest {
  mode: "video" | "still";
  outputPath: string;
  from?: number;
  to?: number;
  frame?: number;
  crf?: number;
  concurrency?: number;
  scale?: number;
  loudnorm?: boolean;
}

export interface RenderJob {
  id: string;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  stage: string;
  progress: number;
  request: RenderRequest;
  specId: string;
  specHash: string;
  assetVersion?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  logs: string[];
  outputExists?: boolean;
  metadata?: {
    file: string;
    bytes: number;
    width: number | null;
    height: number | null;
    fps: number | null;
    durationSec: number | null;
    nbFrames: number | null;
    videoCodec: string | null;
    audioCodec: string | null;
    sampleRate: number | null;
    loudness?: { integrated: number; truePeak: number } | null;
    kind: "video" | "still";
  };
}

export interface VideoVerificationCheck {
  id: string;
  ok: boolean;
  detail: string;
}

export interface VideoVerificationReport {
  generatedAt: string;
  file: string;
  bytes: number;
  sha256: string;
  ok: boolean;
  timeline: { width: number; height: number; fps: number; durationInFrames: number; durationSec: number; audioEvents: number; syncEvents: number };
  expectedOutput?: { width: number; height: number; scale: number };
  loudness: { integrated: number; truePeak: number } | null;
  checks: VideoVerificationCheck[];
  sync: { events: { id: string; kind: string; expectedFrame: number; detectedFrame: number | null; offsetFrames: number | null; ok: boolean }[]; anomalies: { id: string; expectedFrame: number; offsetFrames: number | null }[]; ok: boolean } | null;
}
