import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createStudioServer, type StudioServerHandle } from "../studio/server/server";
import { APP_VERSION, APP_NAME } from "../src/version";
import { safeAssetName, StudioError } from "../studio/server/security";
import {
  audioWaveform,
  createProject,
  clearRecovery,
  duplicateProject,
  listProjects,
  listSnapshots,
  openProject,
  readRecovery,
  resolveOutputAbsolute,
  restoreSnapshot,
  saveProject,
  scanAssets,
  saveUploadedAsset,
  writeRecovery,
} from "../studio/server/workspace";
import { EXAMPLES } from "./helpers";

const realRoot = resolve(".");
const tempRoot = resolve("out/studio-test-root");

function freshTempRoot() {
  rmSync(tempRoot, { recursive: true, force: true });
  mkdirSync(resolve(tempRoot, "examples"), { recursive: true });
  mkdirSync(resolve(tempRoot, "public/assets"), { recursive: true });
  mkdirSync(resolve(tempRoot, "studio/projects"), { recursive: true });
  writeFileSync(
    resolve(tempRoot, "examples/demo.json"),
    JSON.stringify(EXAMPLES["code-execution"], null, 2),
    "utf8",
  );
  writeFileSync(resolve(tempRoot, "examples/broken.json"), "{ not json", "utf8");
}

beforeAll(() => freshTempRoot());
afterAll(() => rmSync(tempRoot, { recursive: true, force: true }));

describe("studio security", () => {
  it("rejects traversal, absolute paths and disallowed prefixes", () => {
    expect(() => safeAssetName("../evil.png")).not.toThrow(); // basename is taken
    expect(safeAssetName("../evil.png")).toBe("evil.png");
    expect(() => safeAssetName("evil.exe")).toThrow(StudioError);
    expect(scanAssets(realRoot).assets.some((asset) => asset.path === "assets/audio/click.mp3")).toBe(true);
  });

  it("exposes only content inside allowed prefixes", async () => {
    const { resolveInside } = await import("../studio/server/security");
    expect(() => resolveInside({ root: tempRoot, input: "../outside.json", allowedPrefixes: ["examples"] })).toThrow(StudioError);
    expect(() => resolveInside({ root: tempRoot, input: "C:/Windows/win.ini", allowedPrefixes: ["examples"] })).toThrow(StudioError);
    expect(() => resolveInside({ root: tempRoot, input: "public/x.png", allowedPrefixes: ["examples"] })).toThrow(StudioError);
    expect(resolveInside({ root: tempRoot, input: "examples/demo.json", allowedPrefixes: ["examples"], mustExist: true })).toContain("demo.json");
  });
});

describe("studio workspace", () => {
  it("lists and opens projects, reporting broken JSON", () => {
    const projects = listProjects(tempRoot);
    expect(projects.map((project) => project.path)).toContain("examples/demo.json");
    expect(projects.find((project) => project.path === "examples/demo.json")?.durationFrames).toBe(240);

    const opened = openProject(tempRoot, "examples/demo.json");
    expect(opened.ok).toBe(true);
    expect(opened.source).toBe("example");
    expect(opened.timeline?.durationInFrames).toBe(240);
    expect(opened.missingAssets).toEqual([]);

    expect(() => openProject(tempRoot, "examples/broken.json")).toThrow(/JSON/);
    expect(() => openProject(tempRoot, "examples/missing.json")).toThrow(StudioError);
    expect(() => openProject(tempRoot, "../outside.json")).toThrow(StudioError);
  });

  it("reports schema-invalid specs instead of crashing", () => {
    writeFileSync(
      resolve(tempRoot, "studio/projects/bad.json"),
      JSON.stringify({ schemaVersion: "0.2", id: "bad", template: "nope" }),
      "utf8",
    );
    const opened = openProject(tempRoot, "studio/projects/bad.json");
    expect(opened.ok).toBe(false);
    expect(opened.spec).toBeNull();
    expect(opened.schemaDiagnostics.length).toBeGreaterThan(0);
    expect(opened.raw).toBeTruthy();
    rmSync(resolve(tempRoot, "studio/projects/bad.json"), { force: true });
  });

  it("refuses silent overwrite of examples and saves studio copies with snapshots", () => {
    const spec = structuredClone(EXAMPLES["code-execution"]) as any;
    expect(() =>
      saveProject(tempRoot, { path: "examples/demo.json", spec }),
    ).toThrow(/确认/);
    const saved = saveProject(tempRoot, { path: "studio/projects/demo.json", spec });
    expect(saved.path).toBe("studio/projects/demo.json");
    expect(saved.snapshot).toBeNull();
    spec.topic = "第二次保存";
    const saved2 = saveProject(tempRoot, { path: "studio/projects/demo.json", spec });
    expect(saved2.snapshot).not.toBeNull();
    const snapshots = listSnapshots(tempRoot, "code-execution");
    expect(snapshots.length).toBeGreaterThanOrEqual(1);
    expect(JSON.parse(readFileSync(resolve(tempRoot, "studio/projects/demo.json"), "utf8")).topic).toBe("第二次保存");
    // restore first snapshot → topic goes back
    const restored = restoreSnapshot(tempRoot, "code-execution", snapshots[snapshots.length - 1]!.file);
    expect(JSON.parse(readFileSync(resolve(tempRoot, restored.path), "utf8")).topic).not.toBe("第二次保存");
  });

  it("rejects schema-invalid saves", () => {
    expect(() => saveProject(tempRoot, { path: "studio/projects/x.json", spec: { schemaVersion: "0.2" } })).toThrow(/SCHEMA|schema/i);
  });

  it("exports a validated project package to studio/exports without listing it as a source project", () => {
    const exported = saveProject(tempRoot, { path: "studio/exports/package-demo.json", spec: EXAMPLES["code-execution"] });
    expect(exported.path).toBe("studio/exports/package-demo.json");
    expect(JSON.parse(readFileSync(resolve(tempRoot, exported.path), "utf8")).id).toBe("code-execution");
    expect(listProjects(tempRoot).map((project) => project.path)).not.toContain("studio/exports/package-demo.json");
    expect(() => saveProject(tempRoot, { path: "studio/cache/evil.json", spec: EXAMPLES["code-execution"] })).toThrow(StudioError);
  });

  it("creates, duplicates and lists projects", () => {
    const created = createProject(tempRoot, { id: "studio-test-mechanism", template: "mechanism", topic: "新建测试" });
    expect(created.path).toBe("studio/projects/studio-test-mechanism.json");
    const dup = duplicateProject(tempRoot, { from: created.path, newId: "studio-test-copy" });
    expect(dup.path).toBe("studio/projects/studio-test-copy.json");
    expect(JSON.parse(readFileSync(resolve(tempRoot, dup.path), "utf8")).id).toBe("studio-test-copy");
    expect(listProjects(tempRoot).map((p) => p.path)).toContain("studio/projects/studio-test-copy.json");
    expect(() => createProject(tempRoot, { id: "studio-test-mechanism", template: "mechanism" })).toThrow(/已存在/);
  });

  it("stores and clears crash-recovery drafts", () => {
    expect(readRecovery(tempRoot, "recover-me")).toBeNull();
    writeRecovery(tempRoot, "recover-me", { id: "recover-me", draft: true });
    const rec = readRecovery(tempRoot, "recover-me");
    expect((rec?.spec as { draft: boolean }).draft).toBe(true);
    clearRecovery(tempRoot, "recover-me");
    expect(readRecovery(tempRoot, "recover-me")).toBeNull();
  });

  it("adds layout hints in the saved spec after studio creation", () => {
    const s = structuredClone(EXAMPLES["code-execution"]) as any;
    s.scenes[0].layout = { columns: 1, density: "roomy" };
    s.captions.style = "plain";
    const saved = saveProject(tempRoot, { path: "studio/projects/with-layout.json", spec: s });
    expect(saved.normalizedSpec.scenes[0]?.layout?.density).toBe("roomy");
    expect(existsSync(resolve(tempRoot, saved.path))).toBe(true);
  });
});

describe("studio assets and waveform", () => {
  it("uploads safe assets, rejects unsafe SVG, and scans metadata", () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );
    const record = saveUploadedAsset(tempRoot, { name: "pixel.png", bytes: png });
    expect(record.path).toBe("assets/uploads/pixel.png");
    expect(record.kind).toBe("image");
    expect(record.bytes).toBe(png.length);
    expect(() => saveUploadedAsset(tempRoot, { name: "pixel.png", bytes: png })).toThrow(/已存在/);
    expect(() => saveUploadedAsset(tempRoot, { name: "pixel.png", bytes: png, overwrite: true })).not.toThrow();

    const unsafeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(() => saveUploadedAsset(tempRoot, { name: "bad.svg", bytes: unsafeSvg })).toThrow(/SVG/);
    const safeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
    const svg = saveUploadedAsset(tempRoot, { name: "ok.svg", bytes: safeSvg });
    expect(svg.meta).toMatchObject({ width: 10, height: 10 });

    const scan = scanAssets(tempRoot);
    expect(scan.assets.map((a) => a.name)).toContain("pixel.png");
    expect(() => saveUploadedAsset(tempRoot, { name: "x.exe", bytes: png })).toThrow();
  });

  it("computes normalized audio waveform peaks from a real local asset", () => {
    const peaks = audioWaveform(realRoot, "assets/audio/click.mp3", 80);
    expect(peaks).toHaveLength(80);
    expect(Math.max(...peaks)).toBe(1);
    expect(Math.min(...peaks)).toBeGreaterThanOrEqual(0);
    expect(() => audioWaveform(realRoot, "../package.json", 80)).toThrow();
  });
});

describe("studio HTTP API", () => {
  let handle: StudioServerHandle;
  const headers = { "content-type": "application/json", "x-techshort-studio": "techshort-studio" };

  beforeAll(async () => {
    freshTempRoot();
    handle = createStudioServer({ root: tempRoot, port: 0, quiet: true, apiToken: "techshort-studio" });
    await handle.ready;
  });
  afterAll(async () => {
    await handle.close();
  });

  it("requires the studio token header", async () => {
    const res = await fetch(`${handle.url}/api/projects`);
    expect(res.status).toBe(403);
    const ok = await fetch(`${handle.url}/api/projects`, { headers: { "x-techshort-studio": "techshort-studio" } });
    expect(ok.status).toBe(200);
    expect((await ok.json()).projects.length).toBeGreaterThan(0);
  });

  it("reports the single-source app version from /api/health", async () => {
    const res = await fetch(`${handle.url}/api/health`, { headers: { "x-techshort-studio": "techshort-studio" } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe(APP_NAME);
    expect(body.version).toBe(APP_VERSION);
    expect(body.version).toBe("3.0.0");
    expect(body.version).not.toBe("0.3.0");
  });

  it("sanitizes SVG uploads and returns an editable node tree", async () => {
    const svg = `<svg viewBox="0 0 100 100"><defs><linearGradient id="g"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient></defs><g id="root"><path id="curve" d="M 0 0 C 20 80 80 80 100 0" fill="url(#g)" stroke="#fff"/><text x="50" y="80" font-size="12">ok</text></g></svg>`;
    const res = await fetch(`${handle.url}/api/assets/upload?name=route-test.svg&overwrite=1`, {
      method: "POST",
      headers: { "x-techshort-studio": "techshort-studio", "content-type": "application/octet-stream" },
      body: Buffer.from(svg) as unknown as BodyInit,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.asset.path).toBe("assets/uploads/route-test.svg");
    expect(body.svgImport.viewBox).toMatchObject({ w: 100, h: 100 });
    expect(body.svgImport.nodes[0].children.length).toBe(2);
    expect(body.svgImport.defs.gradients.length).toBe(1);
    rmSync(resolve(tempRoot, "public/assets/uploads/route-test.svg"), { force: true });

    const unsafe = await fetch(`${handle.url}/api/assets/upload?name=unsafe.svg&overwrite=1`, {
      method: "POST",
      headers: { "x-techshort-studio": "techshort-studio", "content-type": "application/octet-stream" },
      body: Buffer.from(`<svg viewBox="0 0 10 10"><script>alert(1)</script><rect width="10" height="10"/></svg>`) as unknown as BodyInit,
    });
    expect(unsafe.status).toBeGreaterThanOrEqual(400);
    rmSync(resolve(tempRoot, "public/assets/uploads/unsafe.svg"), { force: true });
  });

  it("opens, validates and saves over HTTP", async () => {
    const open = await fetch(`${handle.url}/api/projects/open`, {
      method: "POST",
      headers,
      body: JSON.stringify({ path: "examples/demo.json" }),
    });
    expect(open.status).toBe(200);
    const opened = await open.json();
    expect(opened.ok).toBe(true);

    const bad = await fetch(`${handle.url}/api/projects/open`, {
      method: "POST",
      headers,
      body: JSON.stringify({ path: "examples/broken.json" }),
    });
    expect(bad.status).toBe(422);
    expect((await bad.json()).error.code).toBe("JSON_PARSE");

    const validate = await fetch(`${handle.url}/api/validate`, {
      method: "POST",
      headers,
      body: JSON.stringify({ spec: EXAMPLES["rest-api"] }),
    });
    const validated = await validate.json();
    expect(validated.lint.ok).toBe(true);
    expect(validated.timeline.durationInFrames).toBe(1080);

    const overwriteBlocked = await fetch(`${handle.url}/api/projects/save`, {
      method: "POST",
      headers,
      body: JSON.stringify({ path: "examples/demo.json", spec: EXAMPLES["code-execution"] }),
    });
    expect(overwriteBlocked.status).toBe(409);
  });

  it("rejects invalid render requests before enqueueing", async () => {
    const res = await fetch(`${handle.url}/api/render/jobs`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        spec: EXAMPLES["code-execution"],
        request: { mode: "still", outputPath: "out/x.png", frame: 99999 },
      }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("FRAME_RANGE");

    const traversal = await fetch(`${handle.url}/api/render/jobs`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        spec: EXAMPLES["code-execution"],
        request: { mode: "still", outputPath: "../evil.png", frame: 1 },
      }),
    });
    expect(traversal.status).toBe(400);
  });

  it("streams media with Range support and blocks paths outside allowed dirs", async () => {
    mkdirSync(resolve(tempRoot, "out"), { recursive: true });
    writeFileSync(resolve(tempRoot, "out/hello.mp4"), "0123456789");
    const full = await fetch(`${handle.url}/api/media/file?path=out/hello.mp4`, {
      headers: { "x-techshort-studio": "techshort-studio" },
    });
    expect(full.status).toBe(200);
    expect(await full.text()).toBe("0123456789");
    const ranged = await fetch(`${handle.url}/api/media/file?path=out/hello.mp4`, {
      headers: { "x-techshort-studio": "techshort-studio", range: "bytes=2-5" },
    });
    expect(ranged.status).toBe(206);
    expect(await ranged.text()).toBe("2345");
    const blocked = await fetch(`${handle.url}/api/media/file?path=package.json`, {
      headers: { "x-techshort-studio": "techshort-studio" },
    });
    expect(blocked.status).toBe(400);

    const traversalQuery = await fetch(`${handle.url}/api/media/file?path=../../package.json&token=techshort-studio`);
    expect(traversalQuery.status).toBe(400);
    expect((await traversalQuery.json()).error.code).toBe("PATH_TRAVERSAL");
    const disallowedQuery = await fetch(`${handle.url}/api/media/file?path=examples/demo.json&token=techshort-studio`);
    expect(disallowedQuery.status).toBe(400);
    const queryMedia = await fetch(`${handle.url}/api/media/file?path=out/hello.mp4&token=techshort-studio`, {
      headers: { range: "bytes=0-1" },
    });
    expect(queryMedia.status).toBe(206);
    expect(await queryMedia.text()).toBe("01");
  });

  it("accepts the media query token only on the media route", async () => {
    const noHeader = await fetch(`${handle.url}/api/projects?token=techshort-studio`);
    expect(noHeader.status).toBe(403);
    const wrongToken = await fetch(`${handle.url}/api/media/file?path=out/hello.mp4&token=nope`);
    expect(wrongToken.status).toBe(403);
  });

  it("creates manual snapshots without modifying project files and rejects mismatched ids", async () => {
    const response = await fetch(`${handle.url}/api/projects/snapshot`, {
      method: "POST",
      headers,
      body: JSON.stringify({ id: "code-execution", spec: EXAMPLES["code-execution"] }),
    });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.snapshot.file).toMatch(/\.json$/);
    expect(result.snapshots.length).toBeGreaterThan(0);
    expect(result.snapshot.id).toBe("code-execution");

    const mismatch = await fetch(`${handle.url}/api/projects/snapshot`, {
      method: "POST",
      headers,
      body: JSON.stringify({ id: "wrong-id", spec: EXAMPLES["code-execution"] }),
    });
    expect(mismatch.status).toBe(400);
    expect((await mismatch.json()).error.code).toBe("ID_MISMATCH");
  });

  it("resolves new render output paths without requiring them to exist yet", () => {
    const abs = resolveOutputAbsolute(tempRoot, "out/new-file.png");
    expect(abs.endsWith("out\\new-file.png") || abs.endsWith("out/new-file.png")).toBe(true);
    expect(() => resolveOutputAbsolute(tempRoot, "../evil.png")).toThrow(StudioError);
    expect(() => resolveOutputAbsolute(tempRoot, "examples/evil.png")).toThrow(StudioError);
  });

  it("rejects missing assets and example overwrites before rendering", async () => {
    const broken = structuredClone(EXAMPLES["rest-api"]) as any;
    broken.assets[0].localPath = "assets/audio/definitely-missing.mp3";
    const render = await fetch(`${handle.url}/api/render/jobs`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        spec: broken,
        request: { mode: "still", outputPath: "out/missing.png", frame: 0 },
      }),
    });
    expect(render.status).toBe(422);
    expect((await render.json()).error.code).toBe("MISSING_ASSETS");

    const exampleBefore = readFileSync(resolve(tempRoot, "examples/demo.json"), "utf8");
    const overwrite = await fetch(`${handle.url}/api/projects/save`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        path: "examples/demo.json",
        spec: EXAMPLES["code-execution"],
        confirmOverwriteExamples: false,
      }),
    });
    expect(overwrite.status).toBe(409);
    expect(readFileSync(resolve(tempRoot, "examples/demo.json"), "utf8")).toBe(exampleBefore);
  });

  it("rejects malicious SVG uploads and non-whitelisted names over HTTP", async () => {
    const badSvg = await fetch(`${handle.url}/api/assets/upload?name=evil.svg`, {
      method: "POST",
      headers: { "x-techshort-studio": "techshort-studio", "content-type": "application/octet-stream" },
      body: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    });
    expect(badSvg.status).toBe(400);
    const parserRejected = await fetch(`${handle.url}/api/assets/upload?name=parser-rejected.svg`, {
      method: "POST",
      headers: { "x-techshort-studio": "techshort-studio", "content-type": "application/octet-stream" },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><style>rect{fill:red}</style><rect width="10" height="10"/></svg>',
    });
    expect(parserRejected.status).toBe(422);
    expect((await parserRejected.json()).error.code).toBe("SVG_IMPORT");
    expect(existsSync(resolve(tempRoot, "public/assets/uploads/parser-rejected.svg"))).toBe(false);
    const safeSvg = await fetch(`${handle.url}/api/assets/upload?name=upload-csp.svg`, {
      method: "POST",
      headers: { "x-techshort-studio": "techshort-studio", "content-type": "application/octet-stream" },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
    });
    expect(safeSvg.status).toBe(200);
    const servedSvg = await fetch(`${handle.url}/assets/uploads/upload-csp.svg`);
    expect(servedSvg.status).toBe(200);
    expect(servedSvg.headers.get("content-security-policy")).toContain("default-src 'none'");
    const badName = await fetch(`${handle.url}/api/assets/upload?name=evil.exe`, {
      method: "POST",
      headers: { "x-techshort-studio": "techshort-studio", "content-type": "application/octet-stream" },
      body: "MZ",
    });
    expect(badName.status).toBe(400);
  });
});
