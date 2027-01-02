import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { setMobileCatalog, type MobileCatalogAsset } from "../studio/src/mobile/catalog";
import { api, mediaUrl, resetMobileStoreForTests } from "../studio/src/mobile/api";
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

beforeEach(() => {
  resetMobileStoreForTests();
  setMobileCatalog({ examples: { "examples/rest-api.json": restApi }, assets: assetsFor(restApi) });
});

describe("mobile Studio offline API", () => {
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

  it("reports honest render unavailability instead of faking output", async () => {
    const preflight = await api.renderPreflight(restApi);
    expect(preflight.preflight.status).toBe("NEEDS_SETUP");
    expect(preflight.preflight.ok).toBe(false);
    await expect(api.submitJob(restApi, { mode: "video", outputPath: "out/x.mp4" })).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE", status: 501 });
    await expect(api.submitPreview(restApi, { durationFrames: 30 })).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" });
    await expect(api.thumbnails(restApi, [0])).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" });
    expect((await api.jobs()).jobs).toEqual([]);
    expect(api.renderEventsUrl()).toBe("");
    expect((await api.reclaimCache(false)).removedJobs).toBe(0);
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
