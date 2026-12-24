import { describe, expect, it } from "vitest";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { runRenderPreflight } from "../studio/server/renderPreflight";
import { VideoSpecSchema } from "../src/schema/spec";
import demoA from "../examples/svg-demo-a-icon.json";

const okSpawn = ((binary: string) => ({
  status: 0,
  stdout: `${binary} version 7.0`,
  stderr: "",
  error: undefined,
  pid: 1,
  output: [],
  signal: null,
})) as any;

const launchBrowser = async () => ({ version: () => "Chromium 131", close: async () => undefined });
const network = (() => ({ eth0: [{ internal: false, address: "10.0.0.1" }] })) as any;
const memory = () => ({ total: 16 * 1024 * 1024 * 1024, free: 8 * 1024 * 1024 * 1024 });
const statfs = () => ({ bavail: 10 * 1024 * 1024, bsize: 4096 });

function setup(withAsset: boolean) {
  const root = mkdtempSync(join(tmpdir(), "studio-preflight-"));
  mkdirSync(join(root, "public", "assets", "svg"), { recursive: true });
  if (withAsset) copyFileSync("public/assets/svg/demo-icon.svg", join(root, "public", "assets", "svg", "demo-icon.svg"));
  const spec = VideoSpecSchema.parse(structuredClone(demoA));
  return { root, spec };
}

const base = {
  spawn: okSpawn,
  network,
  memory,
  statfs,
  env: { STUDIO_BROWSER_EXECUTABLE: "C:/chrome/chrome.exe" },
  exists: () => true,
  launchBrowser,
  now: () => new Date("2026-12-24T00:00:00Z"),
};

describe("render preflight", () => {
  it("checks the current spec's missing assets and blocks submission", async () => {
    const { root, spec } = setup(false);
    try {
      const full = await runRenderPreflight({ ...base, root, spec });
      expect(full.status).toBe("BLOCKED");
      const assets = full.checks.find((check) => check.id === "assets");
      expect(assets?.ok).toBe(false);
      expect(assets?.detail).toContain("demo-icon");
      expect(assets?.detail).toContain("public/assets/svg/demo-icon.svg");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reports READY when assets, disk and memory are sufficient", async () => {
    const { root, spec } = setup(true);
    try {
      const full = await runRenderPreflight({ ...base, root, spec });
      expect(full.status).toBe("READY");
      expect(full.checks.find((check) => check.id === "assets")?.detail).toContain("均存在");
      expect(full.checks.find((check) => check.id === "disk")?.ok).toBe(true);
      expect(full.checks.find((check) => check.id === "resources")?.detail).toContain("可用");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("captures exceptions as explicit failed checks instead of throwing", async () => {
    const { root, spec } = setup(true);
    try {
      const broken = await runRenderPreflight({
        ...base,
        root,
        spec,
        network: (() => { throw new Error("network probe crashed"); }) as any,
        statfs: (() => { throw new Error("disk probe crashed"); }) as any,
        spawn: ((binary: string) => ({
          status: binary === "ffmpeg" ? 1 : 0,
          stdout: "",
          stderr: "not found",
          error: new Error("spawn failed"),
          pid: 0,
          output: [],
          signal: null,
        })) as any,
        memory: () => ({ total: 1 * 1024 * 1024 * 1024, free: 64 * 1024 * 1024 }),
      });
      expect(broken.status).toBe("BLOCKED");
      expect(broken.checks.find((check) => check.id === "network")?.detail).toContain("network probe crashed");
      expect(broken.checks.find((check) => check.id === "disk")?.detail).toContain("disk probe crashed");
      expect(broken.checks.find((check) => check.id === "ffmpeg")?.ok).toBe(false);
      expect(broken.checks.find((check) => check.id === "resources")?.detail).toContain("内存");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("uses NEEDS_SETUP for unverified browser auto-download", async () => {
    const { root, spec } = setup(true);
    try {
      const auto = await runRenderPreflight({
        ...base,
        root,
        spec,
        env: {},
        exists: (path) => path.endsWith("assets"),
        launchBrowser: async (path) => {
          if (!path) throw new Error("no local browser");
          return { version: () => "Chromium" };
        },
      });
      expect(auto.ok).toBe(false);
      expect(auto.status).toBe("NEEDS_SETUP");
      expect(auto.checks.find((check) => check.id === "browser")?.state).toBe("auto");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
