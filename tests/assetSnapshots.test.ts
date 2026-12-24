import { describe, expect, it } from "vitest";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { RenderQueue } from "../studio/server/renderQueue";
import { AssetSnapshotStore } from "../studio/server/assetSnapshots";
import { VideoSpecSchema } from "../src/schema/spec";
import demoA from "../examples/svg-demo-a-icon.json";

const DEMO_ASSET = "assets/svg/demo-icon.svg";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "studio-snapshots-"));
  const publicDir = join(root, "public");
  mkdirSync(join(publicDir, "assets", "svg"), { recursive: true });
  copyFileSync(resolve("public", DEMO_ASSET), join(publicDir, DEMO_ASSET));
  const spec = VideoSpecSchema.parse(structuredClone(demoA));
  return { root, publicDir, spec };
}

describe("render asset snapshots", () => {
  it("freezes assets eagerly so later live edits/deletes cannot change the submitted job", () => {
    const { root, publicDir, spec } = setup();
    try {
      const queue = new RenderQueue(root, { publicDir, autoStart: false });
      const job1 = queue.submit(spec, { mode: "video", outputPath: "out/first.mp4" });
      const version1 = job1.assetVersion!;
      expect(version1).toMatch(/^[0-9a-f]{12}$/);
      const frozenFile = join(root, "studio", "renders", "assets", version1, "public", DEMO_ASSET);
      expect(existsSync(frozenFile)).toBe(true);
      const frozenBytes = readFileSync(frozenFile, "utf8");

      // Live assets change while the first job is still queued.
      const liveFile = join(publicDir, DEMO_ASSET);
      writeFileSync(liveFile, frozenBytes.replace(/<svg/, "<!-- edited --><svg"), "utf8");
      const job2 = queue.submit(spec, { mode: "video", outputPath: "out/second.mp4" });
      expect(job2.assetVersion).not.toBe(version1);
      expect(readFileSync(join(root, "studio", "renders", "assets", version1!, "public", DEMO_ASSET), "utf8")).toBe(frozenBytes);
      expect(readFileSync(join(root, "studio", "renders", "assets", job2.assetVersion!, "public", DEMO_ASSET), "utf8")).not.toBe(frozenBytes);

      // The live source file is authoritative and is never overwritten by snapshotting.
      const edited = readFileSync(liveFile, "utf8");
      expect(edited).toContain("<!-- edited -->");

      // Deleting the live asset must not break a retry of the original submitted job.
      rmSync(liveFile);
      expect(queue.assetFingerprint()).not.toBe(version1);
      const retried = queue.retry(job1.id);
      expect(retried.assetVersion).toBe(version1);
      expect(readFileSync(join(root, "studio", "renders", "assets", version1!, "public", DEMO_ASSET), "utf8")).toBe(frozenBytes);

      // A brand-new submit without the live asset is still rejected.
      expect(() => queue.submit(spec, { mode: "video", outputPath: "out/third.mp4" })).toThrow(/public\/assets\/svg/);

      const refcounts = JSON.parse(readFileSync(join(root, "studio", "renders", "assets", "refcounts.json"), "utf8")) as {
        versions: Record<string, { count: number }>;
      };
      expect(refcounts.versions[version1!]?.count).toBe(2);
      expect(refcounts.versions[job2.assetVersion!]?.count).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reclaims unreferenced snapshots but never a version still referenced by a retained job", () => {
    const { root, publicDir, spec } = setup();
    try {
      const queue = new RenderQueue(root, { publicDir, autoStart: false });
      const job = queue.submit(spec, { mode: "still", outputPath: "out/frame.png", frame: 0 });
      const referenced = job.assetVersion!;

      // Create an orphan snapshot from different content, then reclaim it.
      writeFileSync(join(publicDir, "assets", "orphan.txt"), "orphan", "utf8");
      const store = new AssetSnapshotStore(root, publicDir);
      const orphan = store.freeze(store.capture()).version;
      expect(orphan).not.toBe(referenced);
      const gc = queue.reclaimAssets();
      expect(gc?.removedVersions).toContain(orphan);
      expect(gc?.removedVersions).not.toContain(referenced);
      expect(existsSync(join(root, "studio", "renders", "assets", referenced, ".snapshot-ok"))).toBe(true);
      expect(existsSync(join(root, "studio", "renders", "assets", orphan))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects an unknown frozen version instead of silently using current assets", () => {
    const { root, publicDir, spec } = setup();
    try {
      const queue = new RenderQueue(root, { publicDir, autoStart: false });
      expect(() =>
        queue.submit(spec, { mode: "video", outputPath: "out/retry.mp4" }, { assetVersion: "000000000000" }),
      ).toThrow(/素材快照/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
