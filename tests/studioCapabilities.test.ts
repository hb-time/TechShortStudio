import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { StudioStore } from "../studio/src/store";
import { RenderQueue } from "../studio/server/renderQueue";
import { createStudioServer, type StudioServerHandle } from "../studio/server/server";
import { openProject, saveProject } from "../studio/server/workspace";
import { derivePreviewSpec } from "../src/compiler/preview";
import { bindingGraph } from "../src/compiler/bindings";
import { VideoSpecSchema, type VideoSpec } from "../src/schema/spec";
import demoA from "../examples/svg-demo-a-icon.json";
import trammel from "../examples/trammel-18s-2026.json";

function loadTrammel(): VideoSpec {
  return VideoSpecSchema.parse(structuredClone(trammel)) as VideoSpec;
}

function loadDemo(): VideoSpec {
  return VideoSpecSchema.parse(structuredClone(demoA)) as VideoSpec;
}

let originalWindow: unknown;
let originalLocalStorage: unknown;

beforeAll(() => {
  originalWindow = (globalThis as Record<string, unknown>).window;
  originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;
  (globalThis as Record<string, unknown>).window = {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
    confirm: () => true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
});

afterAll(() => {
  (globalThis as Record<string, unknown>).window = originalWindow;
  (globalThis as Record<string, unknown>).localStorage = originalLocalStorage;
});

function makeStore(spec: VideoSpec): StudioStore {
  const store = new StudioStore();
  expect(store.commitSpec(spec)).toBe(true);
  return store;
}

function stageOf(spec: VideoSpec, elementId = "trammel-stage") {
  const element = spec.scenes[0]!.elements.find((item) => item.id === elementId);
  if (!element || element.type !== "svg") throw new Error("missing svg");
  return element;
}

describe("Studio store capability transactions", () => {
  it("previews and applies a cross-group custom-order stagger with single undo/redo", () => {
    const store = makeStore(loadDemo());
    store.selectScene("logo-build");
    store.selectElement("icon-stage");
    store.selectSvgNode("icon");
    store.selectSvgNode("mark", true);
    store.selectSvgNode("subtitle", true);
    const before = JSON.stringify(store.state.spec);
    const ok = store.previewStagger(["subtitle", "icon", "mark"], {
      property: "y",
      order: "custom",
      durationFrames: 10,
      staggerFrames: 3,
      startFrame: 0,
    });
    expect(ok).toBe(true);
    expect(store.state.previewSpec).not.toBeNull();
    expect(JSON.stringify(store.state.spec)).toBe(before);
    expect(store.state.undoCount).toBe(0);
    store.cancelPreview();
    expect(store.state.previewSpec).toBeNull();
    expect(JSON.stringify(store.state.spec)).toBe(before);

    store.applyStagger(["subtitle", "icon", "mark"], {
      property: "y",
      order: "custom",
      durationFrames: 10,
      staggerFrames: 3,
      startFrame: 0,
    });
    expect(store.state.undoCount).toBe(1);
    const tracks = stageOf(store.state.spec!, "icon-stage").tracks.filter((track) => track.id.includes("-stagger-y-"));
    expect(tracks).toHaveLength(3);
    // explicit custom order: subtitle first, icon second, mark third
    const startFrame = (targetId: string) => tracks.find((track) => track.targetId === targetId)!.keyframes[0]!.frame;
    expect(startFrame("subtitle")).toBe(0);
    expect(startFrame("icon")).toBe(3);
    expect(startFrame("mark")).toBe(6);
    store.undo();
    expect(stageOf(store.state.spec!, "icon-stage").tracks.some((track) => track.id.includes("-stagger-y-"))).toBe(false);
    store.redo();
    expect(stageOf(store.state.spec!, "icon-stage").tracks.filter((track) => track.id.includes("-stagger-y-"))).toHaveLength(3);
  });

  it("previews and atomically applies parameterized motion presets", () => {
    const store = makeStore(loadDemo());
    store.selectScene("logo-build");
    store.selectElement("icon-stage");
    store.selectSvgNode("icon");
    const before = JSON.stringify(store.state.spec);
    const previewed = store.previewMotionPreset("rise", "icon", {
      durationFrames: 14,
      delayFrames: 2,
      from: 0.2,
      to: 0.9,
      easing: "easeOut",
    });
    expect(previewed).toBe(true);
    expect(store.state.previewSpec).not.toBeNull();
    expect(JSON.stringify(store.state.spec)).toBe(before);
    expect(store.applyPreview()).toBe(true);
    expect(store.state.previewSpec).toBeNull();
    expect(store.state.undoCount).toBe(1);
    const track = stageOf(store.state.spec!, "icon-stage").tracks.find((item) => item.id.includes("-preset-rise-opacity"));
    expect(track).toBeTruthy();
    expect(track!.keyframes[0]).toMatchObject({ value: 0.2, easing: "easeOut" });
    expect(track!.keyframes[1]).toMatchObject({ value: 0.9 });
    store.undo();
    expect(stageOf(store.state.spec!, "icon-stage").tracks.some((item) => item.id.includes("-preset-rise-opacity-"))).toBe(false);
  });

  it("executes batch transactions as one undo and rolls back failures", () => {
    const store = makeStore(loadTrammel());
    const before = JSON.stringify(store.state.spec);
    const ok = store.executeBatch([
      { type: "updateSvgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "pen-x", frame: 232, patch: { value: 12 } },
      { type: "updateSvgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "ellipse-scale-x", frame: 232, patch: { value: 0.9 } },
    ]);
    expect(ok).toBe(true);
    expect(store.state.undoCount).toBe(1);
    const key = (trackId: string, frame: number) => stageOf(store.state.spec!).tracks.find((t) => t.id === trackId)!.keyframes.find((k) => k.frame === frame)!.value;
    expect(key("pen-x", 232)).toBe(12);
    expect(key("ellipse-scale-x", 232)).toBe(0.9);
    store.undo();
    expect(JSON.stringify(store.state.spec)).toBe(before);
    const failed = store.executeBatch([
      { type: "updateSvgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "pen-x", frame: 232, patch: { value: 90 } },
      { type: "updateSvgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "missing", frame: 0, patch: { value: 1 } },
    ]);
    expect(failed).toBe(false);
    expect(JSON.stringify(store.state.spec)).toBe(before);
    expect(store.state.undoCount).toBe(0);
  });

  it("links trammel pen-x to ellipse scale via bindings and unbinds without reverting values", () => {
    const store = makeStore(loadTrammel());
    const bindings = [
      { id: "penX", label: "penX", target: { kind: "svgKeyframe" as const, sceneId: "trammel", elementId: "trammel-stage", trackId: "pen-x", frame: 256 }, enabled: true },
      { id: "penX276", label: "penX276", target: { kind: "svgKeyframe" as const, sceneId: "trammel", elementId: "trammel-stage", trackId: "pen-x", frame: 276 }, expression: "penX", enabled: true },
      { id: "penX553", label: "penX553", target: { kind: "svgKeyframe" as const, sceneId: "trammel", elementId: "trammel-stage", trackId: "pen-x", frame: 553 }, expression: "penX", enabled: true },
      { id: "scaleX256", label: "scaleX256", target: { kind: "svgKeyframe" as const, sceneId: "trammel", elementId: "trammel-stage", trackId: "ellipse-scale-x", frame: 256 }, expression: "1 - penX / 250", enabled: true },
      { id: "scaleX553", label: "scaleX553", target: { kind: "svgKeyframe" as const, sceneId: "trammel", elementId: "trammel-stage", trackId: "ellipse-scale-x", frame: 553 }, expression: "1 - penX / 250", enabled: true },
      { id: "scaleY256", label: "scaleY256", target: { kind: "svgKeyframe" as const, sceneId: "trammel", elementId: "trammel-stage", trackId: "ellipse-scale-y", frame: 256 }, expression: "1 + penX / 250", enabled: true },
      { id: "scaleY553", label: "scaleY553", target: { kind: "svgKeyframe" as const, sceneId: "trammel", elementId: "trammel-stage", trackId: "ellipse-scale-y", frame: 553 }, expression: "1 + penX / 250", enabled: true },
    ];
    for (const item of bindings) expect(store.setBinding(item)).toBe(true);
    expect(store.state.undoCount).toBe(7);
    const graph = bindingGraph(store.state.spec!);
    expect(graph.nodes.find((node) => node.id === "scaleX256")?.value).toBeCloseTo(0.5, 6);
    expect(graph.edges.some((edge) => edge.from === "penX" && edge.to === "scaleY553")).toBe(true);
    // edit root penX at f256: all dependent fields update atomically
    expect(
      store.executeCommand({ type: "updateSvgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "pen-x", frame: 256, patch: { value: 100 } }),
    ).toBe(true);
    const value = (trackId: string, frame: number) =>
      stageOf(store.state.spec!).tracks.find((t) => t.id === trackId)!.keyframes.find((k) => k.frame === frame)!.value;
    expect(value("pen-x", 256)).toBe(100);
    expect(value("pen-x", 276)).toBe(100);
    expect(value("pen-x", 553)).toBe(100);
    expect(value("ellipse-scale-x", 256)).toBeCloseTo(0.6, 6);
    expect(value("ellipse-scale-x", 553)).toBeCloseTo(0.6, 6);
    expect(value("ellipse-scale-y", 256)).toBeCloseTo(1.4, 6);
    expect(value("ellipse-scale-y", 553)).toBeCloseTo(1.4, 6);
    // one undo restores root and all dependents
    store.undo();
    expect(value("pen-x", 256)).toBe(125);
    expect(value("ellipse-scale-x", 256)).toBeCloseTo(0.5, 6);
    // unbind removes only the binding, leaves value intact
    expect(store.removeBinding("scaleX256")).toBe(true);
    expect(store.state.spec!.bindings?.some((item) => item.id === "scaleX256")).toBe(false);
    expect(value("ellipse-scale-x", 256)).toBeCloseTo(0.5, 6);
  });

  it("retimes trammel with keep/sync/trim strategies through store undo/redo and rebakes guides", () => {
    const store = makeStore(loadTrammel());
    const retime = (durationMode: "keep" | "sync" | "trim", musicPolicy: "keep" | "follow" | "trim" | "fit") =>
      store.executeCommand({
        type: "retimeSegment",
        sceneId: "trammel",
        elementId: "trammel-stage",
        startFrame: 276,
        endFrame: 414,
        newEndFrame: 394,
        scope: "scene",
        durationMode,
        musicPolicy,
      });
    expect(retime("keep", "keep")).toBe(true);
    expect(store.state.timeline?.durationInFrames).toBe(554);
    store.undo();
    expect(retime("sync", "follow")).toBe(true);
    expect(store.state.timeline?.durationInFrames).toBe(534);
    expect(store.state.spec!.music?.durationFrames).toBe(534);
    store.undo();
    expect(retime("trim", "fit")).toBe(true);
    expect(store.state.timeline?.durationInFrames).toBe(534);
    store.undo();
    expect(store.state.timeline?.durationInFrames).toBe(554);
    // rebake guide after editing pen-x clamp
    expect(
      store.executeCommand({ type: "updateSvgKeyframe", sceneId: "trammel", elementId: "trammel-stage", trackId: "pen-x", frame: 256, patch: { value: 100 } }),
    ).toBe(true);
    const originalGuideKeys = stageOf(store.state.spec!).tracks.find((track) => track.targetId === "guide-d" && track.property === "x")!.keyframes.length;
    expect(
      store.executeCommand({ type: "rebakeFollowGuide", sceneId: "trammel", elementId: "trammel-stage", actionId: "cam-ellipse", sourceNodeId: "pen" }),
    ).toBe(true);
    const guideTrack = stageOf(store.state.spec!).tracks.find((track) => track.targetId === "guide-d" && track.property === "x");
    expect(guideTrack!.keyframes.length).toBeGreaterThan(0);
    expect(guideTrack!.keyframes[0]!.frame).toBe(276);
    expect(guideTrack!.keyframes[guideTrack!.keyframes.length - 1]!.frame).toBe(414);
    expect(guideTrack!.keyframes.length).not.toBe(originalGuideKeys);
    store.undo();
    expect(stageOf(store.state.spec!).tracks.find((track) => track.targetId === "guide-d" && track.property === "x")!.keyframes.length).toBe(originalGuideKeys);
  });
});

describe("preview project and API isolation", () => {
  const tempRoot = resolve("out/studio-capabilities-test-root");

  beforeAll(() => {
    rmSync(tempRoot, { recursive: true, force: true });
    mkdirSync(resolve(tempRoot, "examples"), { recursive: true });
    mkdirSync(resolve(tempRoot, "public/assets/svg"), { recursive: true });
    mkdirSync(resolve(tempRoot, "studio/projects"), { recursive: true });
    copyFileSync(resolve("public/assets/svg/demo-icon.svg"), resolve(tempRoot, "public/assets/svg/demo-icon.svg"));
    writeFileSync(resolve(tempRoot, "examples/demo.json"), JSON.stringify(demoA, null, 2), "utf8");
  });

  afterAll(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it("round-trips bindings through save and reopen without losing linkage", () => {
    const spec = loadTrammel();
    const saved = saveProject(tempRoot, { path: "studio/projects/bound-trammel.json", spec });
    expect(saved.normalizedSpec.bindings).toHaveLength(7);
    const opened = openProject(tempRoot, saved.path);
    expect(opened.ok).toBe(true);
    expect(opened.spec?.bindings).toHaveLength(7);
    expect(opened.spec?.bindings?.find((item) => item.id === "scaleX256")?.expression).toBe("1 - penX / 250");
    // Reopen still compiles with the bound values resolved to the authored state.
    expect(opened.timeline?.durationInFrames).toBe(554);
  });

  it("passes cancelSignal to selectComposition so a cancelled job releases its browser", async () => {
    let selectStarted!: () => void;
    const started = new Promise<void>((resolveStarted) => {
      selectStarted = resolveStarted;
    });
    let cancelReceived!: () => void;
    const cancelFired = new Promise<void>((resolveCancel) => {
      cancelReceived = resolveCancel;
    });
    let sawCancelSignal = false;
    const queue = new RenderQueue(tempRoot, {
      hooks: {
        ensureBundle: async () => "http://127.0.0.1:9/bundle",
        selectComposition: async ({ cancelSignal }) => {
          sawCancelSignal = typeof cancelSignal === "function";
          cancelSignal?.(() => cancelReceived());
          selectStarted();
          await new Promise<never>(() => undefined);
          throw new Error("unreachable");
        },
      },
    });
    const job = queue.submit(loadDemo(), { mode: "still", outputPath: "out/cancel-select.png", frame: 0 });
    await started;
    expect(sawCancelSignal).toBe(true);
    queue.cancel(job.id);
    await cancelFired;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (queue.get(job.id)?.status === "cancelled") break;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 10));
    }
    expect(queue.get(job.id)?.status).toBe("cancelled");
  });

  it("saves an independent preview project and leaves the source untouched", async () => {
    const source = readFileSync(resolve(tempRoot, "examples/demo.json"), "utf8");
    const spec = loadDemo();
    const derived = derivePreviewSpec(spec, { durationFrames: 90, width: 540, height: 960, mute: true, hideCaptions: true });
    expect(derived.ok).toBe(true);
    if (!derived.ok) return;
    const queue = new RenderQueue(tempRoot, { autoStart: false });
    const handle: StudioServerHandle = createStudioServer({ root: tempRoot, port: 0, quiet: true, apiToken: "techshort-studio", queue });
    await handle.ready;
    try {
      const headers = { "x-techshort-studio": "techshort-studio", "content-type": "application/json" };
      const res = await fetch(`${handle.url}/api/render/preview`, {
        method: "POST",
        headers,
        body: JSON.stringify({ spec, options: { durationFrames: 90, width: 540, height: 960, mute: true, hideCaptions: true } }),
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.preview.durationFrames).toBe(90);
      expect(body.preview.projectPath).toMatch(/^studio\/exports\/previews\//);
      expect(existsSync(resolve(tempRoot, body.preview.projectPath))).toBe(true);
      expect(body.job.status).toBe("queued");
      expect(body.job.specId).toBe(body.preview.spec.id);
      expect(readFileSync(resolve(tempRoot, "examples/demo.json"), "utf8")).toBe(source);
      const opened = openProject(tempRoot, body.preview.projectPath);
      expect(opened.ok).toBe(true);
      expect(opened.spec?.output.width).toBe(540);
      expect(opened.timeline?.durationInFrames).toBe(90);
      expect(queue.getStoredSpec(body.job.id)).toMatchObject({ id: body.preview.spec.id });
      // invalid preview options are rejected before queueing
      const bad = await fetch(`${handle.url}/api/render/preview`, {
        method: "POST",
        headers,
        body: JSON.stringify({ spec, options: { durationFrames: 0 } }),
      });
      expect(bad.status).toBe(422);
    } finally {
      await handle.close();
    }
  });
});
