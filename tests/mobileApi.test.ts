import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { setMobileCatalog, type MobileCatalogAsset } from "../studio/src/mobile/catalog";
import { api, mediaUrl, resetMobileStoreForTests } from "../studio/src/mobile/api";
import { handleNativeRenderEvent, setRenderAssetBytesLoader } from "../studio/src/mobile/renderQueue";
import { sha256Hex } from "../studio/src/mobile/sha256";
import { MAX_OUTPUT_DIMENSION, exceedsOutputLimit, scaledOutputDimensions } from "../src/compiler/renderLimits";
import type { VideoSpec } from "../src/schema/spec";

const restApi = JSON.parse(readFileSync("examples/rest-api.json", "utf8")) as VideoSpec;

function assetsFor(spec: VideoSpec): MobileCatalogAsset[] {
  return spec.assets.map((asset) => ({
    path: asset.localPath,
    name: asset.id,
    kind: asset.localPath.endsWith(".mp3") ? "audio" : asset.localPath.endsWith(".svg") ? "image" : "other",
    bytes: 1024,
    mtimeMs: 0,
    mime: asset.localPath.endsWith(".mp3") ? "audio/mpeg" : "image/svg+xml",
    meta: {},
  }));
}

function silentSpec(): VideoSpec {
  const spec = structuredClone(restApi);
  delete spec.music;
  for (const item of spec.narration) {
    delete item.audioAssetId;
    delete item.sourceInFrame;
  }
  for (const scene of spec.scenes) {
    scene.actions = scene.actions.filter((action) => action.kind !== "audio");
  }
  const used = new Set<string>();
  for (const scene of spec.scenes) {
    for (const element of scene.elements) {
      const assetId = (element as { assetId?: unknown }).assetId;
      if (typeof assetId === "string") used.add(assetId);
    }
  }
  for (const item of spec.narration) if (item.audioAssetId) used.add(item.audioAssetId);
  const music = (spec as VideoSpec).music;
  if (music) used.add(music.assetId);
  spec.assets = spec.assets.filter((asset) => used.has(asset.id));
  return spec;
}

function withImageAsset(spec: VideoSpec, assetId: string, localPath: string): VideoSpec {
  const next = structuredClone(spec);
  next.assets.push({ id: assetId, localPath, type: "image", license: "CC0-1.0", attribution: "test", synthetic: true });
  next.scenes[0]?.elements.push({
    id: `${assetId}-el`,
    type: "image",
    layer: 2,
    rect: { x: 200, y: 200, w: 120, h: 120 },
    assetId,
    fit: "contain",
  } as never);
  return next;
}

interface FakeNative {
  files: Map<string, Uint8Array>;
  requests: any[];
  renders: number;
  holdRender: boolean;
  cancelled: string[];
  saveDownload?: (name: string, base64: string, mime: string) => string;
}

function makeFakeNative(): { fake: FakeNative; bridge: Record<string, unknown> } {
  const fake: FakeNative = {
    files: new Map(),
    requests: [],
    renders: 0,
    holdRender: false,
    cancelled: [],
  };
  const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
  const bytesOf = (value: string) => new Uint8Array(Buffer.from(value, "base64"));
  const finish: (request: any) => void = (request) => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    fake.files.set(request.outputPath, bytes);
    if (request.kind === "still") {
      setTimeout(() => {
        handleNativeRenderEvent({
          type: "done",
          jobId: request.jobId,
          kind: "still",
          file: request.outputPath,
          bytes: bytes.length,
          width: request.width,
          height: request.height,
          elapsedMs: 1,
        });
      }, 0);
    } else {
      setTimeout(() => {
        handleNativeRenderEvent({
          type: "done",
          jobId: request.jobId,
          kind: "video",
          file: request.outputPath,
          bytes: bytes.length,
          width: request.width,
          height: request.height,
          fps: request.fps,
          nbFrames: request.to - request.from,
          durationSec: (request.to - request.from) / request.fps,
          videoCodec: "h264",
          audioCodec: request.audio ? "aac" : null,
          sampleRate: request.audio ? request.audio.sampleRate : null,
          elapsedMs: 1,
        });
      }, 0);
    }
  };
  const bridge: Record<string, unknown> = {
    platformInfo: () =>
      JSON.stringify({
        manufacturer: "Test",
        model: "FakePhone",
        sdkInt: 35,
        renderEngine: "android-webview-mediacodec",
        freeStorageBytes: 2 * 1024 * 1024 * 1024,
        webPort: 1,
        nodePort: 2,
      }),
    writeFileBase64: (path: string, b64: string) => {
      fake.files.set(path, bytesOf(b64));
      return true;
    },
    appendFileBase64: (path: string, b64: string) => {
      const previous = fake.files.get(path) ?? new Uint8Array();
      const chunk = bytesOf(b64);
      const merged = new Uint8Array(previous.length + chunk.length);
      merged.set(previous, 0);
      merged.set(chunk, previous.length);
      fake.files.set(path, merged);
      return true;
    },
    deleteFile: (path: string) => fake.files.delete(path),
    fileExists: (path: string) => fake.files.has(path),
    fileSize: (path: string) => fake.files.get(path)?.length ?? 0,
    readFileBase64: (path: string) => {
      const bytes = fake.files.get(path);
      return bytes ? Buffer.from(bytes).toString("base64") : null;
    },
    listFiles: (dir: string) => JSON.stringify([...fake.files.keys()].filter((path) => path.startsWith(dir))),
    startRender: (requestJson: string) => {
      const request = JSON.parse(requestJson) as any;
      fake.requests.push(request);
      fake.renders += 1;
      if (fake.holdRender) {
        return;
      }
      finish(request);
    },
    cancelRender: (jobId: string) => {
      fake.cancelled.push(jobId);
      setTimeout(() => handleNativeRenderEvent({ type: "cancelled", jobId }), 0);
    },
    probeMedia: () => JSON.stringify({ error: "not used in unit tests" }),
    decodeAudioToPcm: () => JSON.stringify({ error: "not used in unit tests" }),
    saveDownload: (name: string, b64: string, mime: string) => {
      fake.files.set(`downloads/${name}`, bytesOf(b64));
      return JSON.stringify({ ok: true, path: `Download/TechShortStudio/${name}`, bytes: bytesOf(b64).length, mime });
    },
  };
  void base64;
  return { fake, bridge };
}

async function waitForJob(id: string, timeoutMs = 3000): Promise<any> {
  const started = performance.now();
  for (;;) {
    const job = (await api.jobs()).jobs.find((item) => item.id === id);
    if (job && ["done", "failed", "cancelled"].includes(job.status)) return job;
    if (performance.now() - started > timeoutMs) throw new Error(`job ${id} did not finish`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

let originalWindow: unknown;

beforeEach(() => {
  resetMobileStoreForTests();
  originalWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = undefined;
  setMobileCatalog({ examples: { "examples/rest-api.json": restApi }, assets: assetsFor(restApi) });
});

afterEach(() => {
  (globalThis as Record<string, unknown>).window = originalWindow;
  resetMobileStoreForTests();
});

describe("mobile Studio offline API", () => {
  it("computes scaled output dimensions and enforces the shared resolution cap", () => {
    expect(scaledOutputDimensions(1080, 1920, 2)).toEqual({ width: 2160, height: 3840 });
    expect(scaledOutputDimensions(1081, 1919, 1, true)).toEqual({ width: 1080, height: 1918 });
    expect(exceedsOutputLimit(scaledOutputDimensions(1080, 1920, 2))).toBe(false);
    expect(exceedsOutputLimit(scaledOutputDimensions(2160, 3840, 2))).toBe(true);
    expect(MAX_OUTPUT_DIMENSION).toBe(3840);
  });

  it("lists, opens and validates bundled projects without network", async () => {
    const projects = await api.projects();
    expect(projects.projects).toHaveLength(1);
    expect(projects.projects[0]).toMatchObject({ path: "examples/rest-api.json", id: "rest-api", source: "example", width: 1080, height: 1920, fps: 30 });
    const opened = await api.open("examples/rest-api.json");
    expect(opened.ok).toBe(true);
    expect(opened.spec?.id).toBe("rest-api");
    expect(opened.timeline?.durationInFrames).toBe(1080);
    expect(opened.schemaDiagnostics).toEqual([]);
    expect(opened.diagnostics).toEqual([]);
    expect(opened.missingAssets).toEqual([]);
    const validated = await api.validate(opened.spec);
    expect(validated.schemaDiagnostics).toEqual([]);
    expect(validated.timeline?.durationInFrames).toBe(1080);
    const health = await api.health();
    expect(health.ok).toBe(true);
    expect(mediaUrl("assets/audio/click.mp3")).toBe("/assets/audio/click.mp3");
    expect(sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("supports save/create/duplicate/snapshot/restore/recovery locally", async () => {
    const opened = await api.open("examples/rest-api.json");
    const spec = structuredClone(opened.spec as VideoSpec);
    await expect(api.save("examples/rest-api.json", spec, false)).rejects.toMatchObject({ code: "CONFIRM_OVERWRITE", status: 409 });
    const saved = await api.save("studio/projects/mine.json", spec, false);
    expect(saved.path).toBe("studio/projects/mine.json");
    expect(saved.normalizedSpec.id).toBe("rest-api");
    const created = await api.create({ id: "mobile-new", template: "mechanism", topic: "Mobile project" });
    expect(created.path).toBe("studio/projects/mobile-new.json");
    expect(created.projects.some((project) => project.path === "studio/projects/mobile-new.json")).toBe(true);
    const duplicated = await api.duplicate("studio/projects/mobile-new.json", "mobile-copy");
    expect(duplicated.normalizedSpec.id).toBe("mobile-copy");
    const snap = await api.snapshot("rest-api", spec);
    expect(snap.snapshot?.file).toMatch(/\.json$/);
    expect(snap.snapshots.length).toBe(1);
    const modified = { ...spec, topic: "Changed topic" };
    await api.save("studio/projects/mine.json", modified, false);
    const restored = await api.restore("rest-api", snap.snapshot!.file);
    expect(restored.opened.spec?.topic).toBe(spec.topic);
    const recovered = await api.writeRecovery("rest-api", spec);
    expect(recovered.savedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const reopened = await api.open("studio/projects/rest-api.json");
    expect(reopened.recovery?.spec).toBeTruthy();
    await api.clearRecovery("rest-api");
    expect((await api.open("studio/projects/rest-api.json")).recovery).toBeNull();
  });

  it("reports honest non-Android status when no native render bridge exists", async () => {
    const preflight = await api.renderPreflight(restApi);
    expect(preflight.preflight.status).toBe("BLOCKED");
    expect(preflight.preflight.ok).toBe(false);
    await expect(api.submitJob(restApi, { mode: "still", outputPath: "out/x.png" })).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE", status: 501 });
    await expect(api.submitPreview(restApi, { durationFrames: 30 })).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE", status: 501 });
    await expect(api.thumbnails(restApi, [0])).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE", status: 501 });
    await expect(api.verifyJob("missing")).rejects.toMatchObject({ code: "JOB_NOT_FOUND", status: 404 });
    expect((await api.jobs()).jobs).toEqual([]);
    expect(api.renderEventsUrl()).toBe("");
    expect((await api.reclaimCache(false)).removedJobs).toBe(0);
  });

  it("persists uploaded assets, parses SVG imports, enforces safety and computes references", async () => {
    const { fake, bridge } = makeFakeNative();
    (globalThis as Record<string, unknown>).window = { TechShortNative: bridge };
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120" viewBox="0 0 200 120"><rect x="10" y="10" width="80" height="60" fill="#112233"/><text x="20" y="100" font-size="16">hi</text></svg>';
    const file = new File([svg], "badge.svg", { type: "image/svg+xml" });
    const uploaded = await api.uploadAsset("badge.svg", file, false);
    expect(uploaded.asset).toMatchObject({ path: "assets/uploads/badge.svg", name: "badge.svg", kind: "image", mime: "image/svg+xml", bytes: svg.length });
    expect(uploaded.svgImport).toBeTruthy();
    expect(uploaded.svgImport?.nodes.length).toBeGreaterThanOrEqual(2);
    expect(uploaded.svgImport?.viewBox).toMatchObject({ x: 0, y: 0, w: 200, h: 120 });
    expect(fake.files.has("public/assets/uploads/badge.svg")).toBe(true);
    expect(mediaUrl("assets/uploads/badge.svg")).toBe("/assets/uploads/badge.svg");
    expect((await api.assets()).assets.some((asset) => asset.path === "assets/uploads/badge.svg")).toBe(true);
    await expect(api.uploadAsset("badge.svg", file, false)).rejects.toMatchObject({ code: "ASSET_EXISTS", status: 409 });
    const overwritten = await api.uploadAsset("badge.svg", new File([svg], "badge.svg", { type: "image/svg+xml" }), true);
    expect(overwritten.asset.path).toBe("assets/uploads/badge.svg");
    await expect(api.uploadAsset("bad.svg", new File(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], "bad.svg"), false)).rejects.toMatchObject({ code: "SVG_UNSAFE", status: 400 });
    await expect(api.uploadAsset("evil.exe", new File(["MZ"], "evil.exe"), false)).rejects.toMatchObject({ code: "ASSET_NAME", status: 400 });
    const spec = withImageAsset(silentSpec(), "badge", "assets/uploads/badge.svg");
    const saved = await api.save("studio/projects/with-badge.json", spec, false);
    expect(saved.diagnostics).toEqual([]);
    const assets = await api.assets();
    expect(assets.references["assets/uploads/badge.svg"]).toContain("studio/projects/with-badge.json");
    const missing = await api.validate(withImageAsset(silentSpec(), "gone", "assets/uploads/gone.png"));
    expect(missing.missingAssets.map((item) => item.assetId)).toEqual(["gone"]);
  });

  it("runs still/video/preview/thumbnail jobs and cancel/retry/cache through the native bridge", async () => {
    const originalOffline = (globalThis as Record<string, unknown>).OfflineAudioContext;
    (globalThis as Record<string, unknown>).OfflineAudioContext = class FakeOfflineAudioContext {
      constructor(public channels: number, public length: number, public sampleRate: number) {}
    };
    try {
      const { fake, bridge } = makeFakeNative();
      (globalThis as Record<string, unknown>).window = { TechShortNative: bridge };
      const spec = silentSpec();
      const preflight = await api.renderPreflight(spec);
      expect(preflight.preflight.status).toBe("READY");
      expect(preflight.preflight.checks.every((check) => check.ok)).toBe(true);

      // Still job
      const still = await api.submitJob(spec, { mode: "still", outputPath: "out/still.png", frame: 0, scale: 0.5 });
      expect(["queued", "running"]).toContain(still.job.status);
      const stillDone = await waitForJob(still.job.id);
      expect(stillDone).toMatchObject({ status: "done", metadata: { width: 540, height: 960, kind: "still" }, outputExists: true });
      expect(fake.files.has("out/still.png")).toBe(true);
      expect(fake.files.has(`studio/renders/specs/${still.job.id}.json`)).toBe(true);
      const jobs = await api.jobs();
      expect(jobs.jobs[0]?.id).toBe(still.job.id);
      expect((await api.renderCache()).assets.referencedVersions).toContain(stillDone.assetVersion);

      // Video job (silent -> no audio bridge section)
      const video = await api.submitJob(spec, { mode: "video", outputPath: "out/clip.mp4", from: 0, to: 15, crf: 23, scale: 1, loudnorm: true });
      const videoDone = await waitForJob(video.job.id);
      expect(videoDone).toMatchObject({ status: "done", metadata: { width: 1080, height: 1920, fps: 30, nbFrames: 15, videoCodec: "h264", audioCodec: null, kind: "video" } });
      expect(fake.requests.some((request) => request.kind === "video" && request.outputPath === "out/clip.mp4" && request.width === 1080 && request.height === 1920)).toBe(true);

      // Preview derives and saves an independent project
      const preview = await api.submitPreview(spec, { durationFrames: 6, width: 360, height: 640, mute: true, hideCaptions: true });
      expect(preview.preview.projectPath).toMatch(/^studio\/exports\/previews\/rest-api-preview-.*\.json$/);
      expect(preview.preview.durationFrames).toBe(6);
      expect((await api.projects()).projects.some((project) => project.path === preview.preview.projectPath)).toBe(true);
      const previewDone = await waitForJob(preview.job.id);
      expect(previewDone.metadata).toMatchObject({ width: 360, height: 640, nbFrames: 6, audioCodec: null });

      // Thumbnails: first call renders, second uses cache
      const rendersBefore = fake.renders;
      const thumbs = await api.thumbnails(spec, [0, 15]);
      expect(thumbs.thumbs).toHaveLength(2);
      expect(thumbs.thumbs[0]?.url).toMatch(/^\/mobile-files\/studio\/cache\/thumbs\//);
      expect(fake.renders).toBe(rendersBefore + 2);
      await api.thumbnails(spec, [0, 15]);
      expect(fake.renders).toBe(rendersBefore + 2);

      // Cancel queued + running, then retry from persisted spec snapshot
      const holdSpec = silentSpec();
      fake.holdRender = true;
      const longJob = await api.submitJob(holdSpec, { mode: "video", outputPath: "out/long.mp4", from: 0, to: 30, scale: 1 });
      const queuedJob = await api.submitJob(holdSpec, { mode: "still", outputPath: "out/queued.png", frame: 1 });
      const cancelledQueued = await api.cancelJob(queuedJob.job.id);
      expect(cancelledQueued.job.status).toBe("cancelled");
      const cancelRunning = await api.cancelJob(longJob.job.id);
      expect(cancelRunning.job.status).toBe("running");
      const cancelledRun = await waitForJob(longJob.job.id);
      expect(cancelledRun.status).toBe("cancelled");
      expect(fake.cancelled).toContain(longJob.job.id);
      expect(fake.files.has("out/long.mp4")).toBe(false);

      fake.holdRender = false;
      const retried = await api.retryJob(longJob.job.id);
      expect(retried.job.id).not.toBe(longJob.job.id);
      expect(retried.job.request.outputPath).toBe("out/long.mp4");
      const retriedDone = await waitForJob(retried.job.id);
      expect(retriedDone.status).toBe("done");

      // Cancel a retried still job after it completed? Request retry of queued still also works from stored snapshot.
      const retryStill = await api.retryJob(queuedJob.job.id);
      expect(retryStill.job.request.outputPath).toBe("out/queued.png");
      expect((await waitForJob(retryStill.job.id)).status).toBe("done");

      // Reclaim cache prunes finished history and deletes thumbnails
      const reclaimed = await api.reclaimCache(true);
      expect(reclaimed.jobs).toEqual([]);
      expect(reclaimed.gc.removedBytes).toBeGreaterThan(0);
      expect([...fake.files.keys()].some((path) => path.startsWith("studio/cache/thumbs/"))).toBe(false);
    } finally {
      (globalThis as Record<string, unknown>).OfflineAudioContext = originalOffline;
      delete (globalThis as Record<string, unknown>).TechShortNative;
    }
  });

  it("freezes asset snapshots for retries, validates output limits and reclaims snapshots", async () => {
    const { fake, bridge } = makeFakeNative();
    (globalThis as Record<string, unknown>).window = { TechShortNative: bridge };
    setRenderAssetBytesLoader(async (localPath) => fake.files.get(`public/${localPath}`) ?? null);
    try {
      const svgA =
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120" viewBox="0 0 200 120"><rect x="10" y="10" width="80" height="60" fill="#112233"/></svg>';
      await api.uploadAsset("snap.svg", new File([svgA], "snap.svg", { type: "image/svg+xml" }), false);
      const spec = withImageAsset(silentSpec(), "snap-img", "assets/uploads/snap.svg");
      const first = await api.submitJob(spec, { mode: "still", outputPath: "out/snap-a.png", frame: 0, scale: 1 });
      const firstDone = await waitForJob(first.job.id);
      expect(firstDone.status).toBe("done");
      expect(firstDone.assetVersion).toMatch(/^[a-f0-9]{16}$/);
      const snapshotPath = `studio/renders/assets/${firstDone.assetVersion}/public/assets/uploads/snap.svg`;
      expect(new TextDecoder().decode(fake.files.get(snapshotPath))).toBe(svgA);
      expect(fake.files.has(`studio/renders/assets/${firstDone.assetVersion}/.snapshot-ok`)).toBe(true);
      const firstRequest = fake.requests.find((request) => request.outputPath === "out/snap-a.png");
      expect(firstRequest.assetBaseUrl).toBe(`/mobile-files/studio/renders/assets/${firstDone.assetVersion}/public`);

      const svgB =
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120" viewBox="0 0 200 120"><rect x="10" y="10" width="80" height="60" fill="#cc0000"/></svg>';
      await api.uploadAsset("snap.svg", new File([svgB], "snap.svg", { type: "image/svg+xml" }), true);
      const retryOld = await api.retryJob(first.job.id);
      const retryDone = await waitForJob(retryOld.job.id);
      expect(retryDone.status).toBe("done");
      expect(retryDone.assetVersion).toBe(firstDone.assetVersion);
      expect(new TextDecoder().decode(fake.files.get(snapshotPath))).toBe(svgA);
      const second = await api.submitJob(spec, { mode: "still", outputPath: "out/snap-b.png", frame: 0, scale: 1 });
      const secondDone = await waitForJob(second.job.id);
      expect(secondDone.assetVersion).not.toBe(firstDone.assetVersion);
      expect(
        new TextDecoder().decode(fake.files.get(`studio/renders/assets/${secondDone.assetVersion}/public/assets/uploads/snap.svg`)),
      ).toBe(svgB);

      fake.files.set(snapshotPath, new TextEncoder().encode("corrupted"));
      await expect(api.retryJob(first.job.id)).rejects.toMatchObject({ code: "ASSET_SNAPSHOT_MISSING", status: 410 });

      const cache = await api.renderCache();
      expect(cache.assets.referencedVersions).toEqual(expect.arrayContaining([firstDone.assetVersion, secondDone.assetVersion]));
      const reclaimed = await api.reclaimCache(true);
      expect(reclaimed.jobs).toEqual([]);
      expect(reclaimed.gc.removedVersions).toEqual(expect.arrayContaining([firstDone.assetVersion, secondDone.assetVersion]));
      expect(reclaimed.gc.removedBytes).toBeGreaterThan(0);
      expect([...fake.files.keys()].some((path) => path.startsWith("studio/renders/assets/"))).toBe(false);
    } finally {
      setRenderAssetBytesLoader(null);
      (globalThis as Record<string, unknown>).window = undefined;
    }
  });

  it("persists Programatter project identities, records and disk hashes", async () => {
    const opened = await api.open("examples/rest-api.json");
    const first = await api.pgEnsureProject("examples/rest-api.json");
    const second = await api.pgEnsureProject("examples/rest-api.json");
    expect(first.identity.uid).toMatch(/^proj_/);
    expect(second.identity.uid).toBe(first.identity.uid);
    expect(first.identity.diskHash).toBeTruthy();
    const updated = await api.pgUpdateProject({ uid: first.identity.uid, revision: 3, savedRevision: 2 });
    expect(updated.identity.revision).toBe(3);
    expect(updated.identity.savedRevision).toBe(2);
    const lookup = await api.pgLookupProject({ uid: first.identity.uid });
    expect(lookup.identity?.path).toBe("examples/rest-api.json");
    await api.pgPutRecord("plan", "plan_1", { planId: "plan_1", baseRevision: 0 }, 60000);
    expect((await api.pgGetRecord("plan", "plan_1")).record?.value).toMatchObject({ planId: "plan_1" });
    expect((await api.pgListRecords("plan")).records).toHaveLength(1);
    await api.pgDeleteRecord("plan", "plan_1");
    expect((await api.pgGetRecord("plan", "plan_1")).record).toBeNull();
    await expect(api.pgPutRecord("plan", "../bad", {})).rejects.toMatchObject({ code: "VALIDATION" });
    const disk = await api.pgCheckProjectDisk(first.identity.uid);
    expect(disk.exists).toBe(true);
    expect(disk.currentHash).toBe(openHash(opened.raw));
  });
});

function openHash(raw: unknown): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const input = JSON.stringify(raw);
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + code + index, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}
