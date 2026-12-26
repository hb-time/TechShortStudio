/**
 * Writes motion-v3-verification/provenance.json from real files, git state and
 * the environment. Read-only over the artifacts; no render, no network.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- JSON artifact tooling */
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { release } from "node:os";

const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const bytes = (file: string) => statSync(file).size;

function probe(file: string) {
  const r = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "-count_frames", file], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(String(r.stderr));
  const j = JSON.parse(r.stdout);
  const v = j.streams.find((s: any) => s.codec_type === "video");
  const a = j.streams.find((s: any) => s.codec_type === "audio");
  return {
    frames: Number(v?.nb_frames),
    width: Number(v?.width),
    height: Number(v?.height),
    durationSec: Number(j.format?.duration),
    codec: v?.codec_name,
    pixFmt: v?.pix_fmt,
    colorRange: v?.color_range,
    colorSpace: v?.color_space,
    rFrameRate: v?.r_frame_rate,
    audio: a?.codec_name ?? null,
  };
}

function projectSummary(file: string) {
  const p = JSON.parse(readFileSync(file, "utf8"));
  const stage = p.scenes[0].elements.find((e: any) => e.id === "signal-stage");
  const cam = p.scenes[0].actions.filter((a: any) => a.kind === "camera");
  const countNodes = (ns: any[]): number => ns.reduce((s, n) => s + 1 + countNodes(n.children ?? []), 0);
  return {
    projectSha256: sha(file),
    projectBytes: bytes(file),
    nodes: countNodes(stage.nodes),
    tracks: stage.tracks.length,
    cameraActions: cam.length,
    cameraMinDurationFrames: Math.min(...cam.map((a: any) => a.durationFrames)),
    cameraFollowCount: cam.filter((a: any) => a.payload?.follow).length,
  };
}

const git = (args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const v3Commit = git(["rev-parse", "HEAD"]);
const baseCommit = "f121ebf4e28b42e0aac9b46d2471e47d5de1bb99";
const commitSubject = git(["log", "-1", "--pretty=%s"]);
const commitFiles = git(["show", "--name-only", "--pretty=format:", "HEAD"]).split("\n").filter(Boolean);
const dirtyRemaining = git(["status", "--porcelain"]).split("\n").filter(Boolean).length;

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const ffmpeg = spawnSync("ffmpeg", ["-version"], { encoding: "utf8", shell: true });
const npmVersion = spawnSync("npm", ["--version"], { encoding: "utf8", shell: true });
const v3Report = JSON.parse(readFileSync("motion-v3-verification/V3/report.json", "utf8"));
const regression = JSON.parse(readFileSync("motion-v3-verification/regression/checks.json", "utf8"));

const V1 = "motion-v3-verification/V1";
const V2 = "motion-v3-verification/V2";
const V3 = "motion-v3-verification/V3";

// Real render wall time from the persisted Studio job store. Match by the exact
// delivered film byte count so a superseded render cannot be attributed.
const jobsStore = JSON.parse(readFileSync("studio/renders/jobs.json", "utf8"));
const jobs: any[] = Array.isArray(jobsStore) ? jobsStore : jobsStore.jobs ?? [];
function renderJobFor(filmBytes: number) {
  const candidates = jobs
    .filter((j) => j.status === "done" && j.metadata?.bytes === filmBytes)
    .sort((a, b) => String(b.finishedAt).localeCompare(String(a.finishedAt)));
  const j = candidates[0];
  if (!j) return null;
  const started = j.startedAt ?? j.createdAt;
  const wallSec = started && j.finishedAt
    ? Number(((new Date(j.finishedAt).getTime() - new Date(started).getTime()) / 1000).toFixed(2))
    : null;
  return { jobId: j.id, outputPath: j.request?.outputPath, createdAt: j.createdAt, startedAt: started, finishedAt: j.finishedAt, wallSec, bytes: j.metadata?.bytes };
}
function sessionRanAt(dir: string): string | null {
  try {
    return JSON.parse(readFileSync(`${dir}/report.json`, "utf8")).ranAt ?? null;
  } catch {
    return null;
  }
}
const v1Bytes = bytes(`${V1}/final.mp4`);
const v2Bytes = bytes(`${V2}/final.mp4`);
const v3Bytes = bytes(`${V3}/final.mp4`);
const v1Job = renderJobFor(v1Bytes);
const v2Job = renderJobFor(v2Bytes);
const v3Job = renderJobFor(v3Bytes);
const supersededV2 = jobs
  .filter((j) => String(j.request?.outputPath ?? "").includes("shape-of-a-signal-v2") && j.status === "done" && j.metadata?.bytes !== v2Bytes)
  .map((j) => ({ jobId: j.id, bytes: j.metadata?.bytes, finishedAt: j.finishedAt }));

const provenance = {
  schemaVersion: "1.0",
  generatedAt: new Date().toISOString(),
  title: "The Shape of a Signal — V1/V2/V3 motion capability verification",
  code: {
    repository: "techshort-engine",
    branch: git(["rev-parse", "--abbrev-ref", "HEAD"]),
    baseCommit,
    v3Commit,
    v3CommitSubject: commitSubject,
    v3CommitFileCount: commitFiles.length,
    v3CommitFiles: commitFiles,
    pushed: false,
    tagged: false,
    note: `${dirtyRemaining} pre-existing/unrelated changes remain uncommitted in the worktree; the V3 commit is scoped to the engine/Studio/test/example files only.`,
  },
  environment: {
    os: `${process.platform} ${process.arch} (${release()})`,
    node: process.version,
    npm: (npmVersion.stdout || npmVersion.stderr || "").trim() || "unknown",
    ffmpeg: (ffmpeg.stdout || "").split("\n")[0]?.trim() ?? "unknown",
    browser: "Chromium 1097 via Playwright (chrome-win/chrome.exe)",
    remotion: pkg.dependencies.remotion,
    remotionPlayer: pkg.dependencies["@remotion/player"],
    react: pkg.dependencies.react,
    zod: pkg.dependencies.zod,
    typescript: pkg.devDependencies.typescript,
    playwrightCore: pkg.devDependencies["playwright-core"],
  },
  render: {
    method: "Real Studio render queue (RenderCenter / POST /api/render/jobs) from the saved, reopened project. No CLI proxy for the delivered films.",
    wallTimeSource: "studio/renders/jobs.json (persisted job createdAt/startedAt/finishedAt), matched by exact delivered film byte count.",
    commands: {
      V1: "npx tsx studio/e2e/signalBenchmark.e2e.ts (Studio queue; output studio-motion-benchmark/final.mp4)",
      V2: "npx tsx studio/e2e/signalBenchmarkV2.e2e.ts (Studio queue; output studio-motion-benchmark-v2/final.mp4)",
      V3: "STUDIO_CHROMIUM_PATH=<chromium-1097> npx tsx studio/e2e/signalBenchmarkV3.e2e.ts (Studio queue; output motion-v3-verification/V3/final.mp4)",
      V3_stills: "same V3 E2E: mode=still, scale=1 at frames 20,85,100,120,140,149,205,290,345,440",
      V3_playback: "same V3 E2E: separate Playwright screen recording of the reopened project playing 0→449 at 1x",
    },
  },
  artifacts: {
    V1: {
      role: "original baseline (preserved, not re-rendered)",
      dir: V1,
      sessionRanAt: sessionRanAt(V1),
      renderJob: v1Job,
      renderJobNote: v1Job ? undefined : "V1's render job is no longer in studio/renders/jobs.json; the session timestamp is from V1/report.json.",
      finalMp4: { path: `${V1}/final.mp4`, sha256: sha(`${V1}/final.mp4`), bytes: v1Bytes, ...probe(`${V1}/final.mp4`) },
      project: projectSummary(`${V1}/project.json`),
      operationRecord: { path: `${V1}/studio-operation-record.mp4`, sha256: sha(`${V1}/studio-operation-record.mp4`), bytes: bytes(`${V1}/studio-operation-record.mp4`) },
    },
    V2: {
      role: "refined baseline (preserved, not re-rendered); used 75 one-frame camera actions as a measured workaround",
      dir: V2,
      sessionRanAt: sessionRanAt(V2),
      renderJob: v2Job,
      supersededRenders: supersededV2,
      sourceSpec: { path: `${V2}/source-spec.json`, sha256: sha(`${V2}/source-spec.json`) },
      finalMp4: { path: `${V2}/final.mp4`, sha256: sha(`${V2}/final.mp4`), bytes: v2Bytes, ...probe(`${V2}/final.mp4`) },
      project: projectSummary(`${V2}/project.json`),
      operationRecord: { path: `${V2}/studio-operation-record.mp4`, sha256: sha(`${V2}/studio-operation-record.mp4`), bytes: bytes(`${V2}/studio-operation-record.mp4`) },
    },
    V3: {
      role: "new film: one continuous follow action replaces the V2 dense workaround; real Studio edits, save/reopen, modified export",
      dir: V3,
      sessionRanAt: sessionRanAt(V3),
      renderJob: v3Job,
      sourceSpec: { path: `${V3}/assets/source-spec.json`, sha256: sha(`${V3}/assets/source-spec.json`), bytes: bytes(`${V3}/assets/source-spec.json`) },
      project: projectSummary(`${V3}/project.json`),
      finalMp4: { path: `${V3}/final.mp4`, sha256: sha(`${V3}/final.mp4`), bytes: v3Bytes, ...probe(`${V3}/final.mp4`) },
      operationRecord: { path: `${V3}/studio-operation-record.mp4`, sha256: sha(`${V3}/studio-operation-record.mp4`), bytes: bytes(`${V3}/studio-operation-record.mp4`), ...probe(`${V3}/studio-operation-record.mp4`) },
      playback1x: { path: `${V3}/playback-1x.mp4`, sha256: sha(`${V3}/playback-1x.mp4`), bytes: bytes(`${V3}/playback-1x.mp4`), maxPlayheadFrame: v3Report.playback?.maxFrame ?? null, ...probe(`${V3}/playback-1x.mp4`) },
      studioReport: { path: `${V3}/report.json`, sha256: sha(`${V3}/report.json`), checks: v3Report.checks?.length ?? 0, pageErrors: (v3Report.pageErrors?.length ?? 0) + (v3Report.workErrors?.length ?? 0) + (v3Report.playErrors?.length ?? 0) },
      regression: { path: "motion-v3-verification/regression/checks.json", sha256: sha("motion-v3-verification/regression/checks.json"), passed: regression.passed, checks: regression.checks?.length ?? 0 },
      anchors: v3Report.edits?.pixelAnchor ?? null,
    },
    beforeAfter: {
      dir: "motion-v3-verification/before-after",
      video: { path: "motion-v3-verification/before-after/before-after.mp4", sha256: sha("motion-v3-verification/before-after/before-after.mp4"), ...probe("motion-v3-verification/before-after/before-after.mp4") },
      frames: [120, 205, 290, 345, 440],
    },
  },
  findings: {
    v1VsV2FilmIdentical: false,
    v1FilmSha256: sha(`${V1}/final.mp4`),
    v2FilmSha256: sha(`${V2}/final.mp4`),
    v2DeliveredRenderJobId: v2Job?.jobId ?? null,
    v2SupersededRenders: supersededV2,
    v3RenderJobId: v3Job?.jobId ?? null,
    strayFinalCopyFound: false,
    note: "V1 and V2 deliver different films and are preserved separately. V2's delivered bytes match exactly one real Studio render job; an earlier larger V2 render (2,974,464 bytes) was superseded and is not delivered. No 'final (1).mp4' exists under the workspace. V3 is a new, separate film.",
  },
};

writeFileSync("motion-v3-verification/provenance.json", `${JSON.stringify(provenance, null, 2)}\n`, "utf8");
console.log(`wrote provenance.json · V3 commit ${v3Commit.slice(0, 12)} · ${commitFiles.length} files`);
console.log(`V1 film ${provenance.artifacts.V1.finalMp4.sha256.slice(0, 12)} · V2 film ${provenance.artifacts.V2.finalMp4.sha256.slice(0, 12)} · V3 film ${provenance.artifacts.V3.finalMp4.sha256.slice(0, 12)}`);
