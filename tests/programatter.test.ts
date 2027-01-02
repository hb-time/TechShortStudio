import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { applyEditorCommand, type EditorCommand } from "../studio/src/commands";
import { COMMAND_REGISTRY, commandResourceFields, evaluateCommandRisk, getTerminalCommandTypes, listCommandDefinitions, validateCommandShape } from "../src/programatter/commands";
import { parsePmUri, describeSpecResource, listProjectResources, UI_TARGETS } from "../src/programatter/resources";
import { approvalBindings, approvalStillValid, evaluateCommandsPolicy, mayUseSessionGrant, type SessionGrant } from "../src/programatter/policy";
import { diffSpecs } from "../src/programatter/diff";
import type { VideoSpec } from "../src/schema/spec";

function loadSpec(path: string): VideoSpec {
  return JSON.parse(readFileSync(path, "utf8")) as VideoSpec;
}

describe("Programatter command registry", () => {
  it("registers every EditorCommand type and exposes complete metadata", () => {
    const types = getTerminalCommandTypes();
    expect(types.length).toBe(Object.keys(COMMAND_REGISTRY).length);
    expect(types.length).toBe(40);
    for (const type of types) {
      const def = COMMAND_REGISTRY[type];
      expect(def.type).toBe(type);
      expect(def.category.length).toBeGreaterThan(0);
      expect(def.title.length).toBeGreaterThan(0);
      expect(def.description.length).toBeGreaterThan(0);
      expect(def.inputSchema).toBeTruthy();
      expect(def.baseTier).toMatch(/^L[12]$/);
      expect(def.mutates).toBe(true);
      expect(def.undoable).toBe(true);
      expect(def.version).toBe("1");
      expect(def.example.type).toBe(type);
      expect(validateCommandShape(def.example).ok).toBe(true);
    }
    expect(listCommandDefinitions({ tier: "L2" }).map((d) => d.type)).toEqual(
      expect.arrayContaining(["deleteElements", "deleteActions", "deleteSvgKeyframes", "replaceSvgSource", "removeBinding", "retimeSegment"]),
    );
  });

  it("executes every registry example against its declared fixture project", () => {
    const failures: string[] = [];
    for (const def of Object.values(COMMAND_REGISTRY)) {
      const fixture = def.exampleProject ?? "examples/rest-api.json";
      const spec = loadSpec(fixture);
      const result = applyEditorCommand(spec, def.example as EditorCommand, {});
      if (!result.ok) failures.push(`${def.type} @ ${fixture}: [${result.code}] ${result.error}`);
    }
    expect(failures).toEqual([]);
  });

  it("computes dynamic risk tiers for generic patches and batches", () => {
    expect(evaluateCommandRisk({ type: "deleteElements", sceneId: "hook", elementIds: ["note"] })).toBe("L2");
    expect(evaluateCommandRisk({ type: "batch", commands: [{ type: "moveElements", sceneId: "hook", elementIds: ["title"], dx: 1, dy: 0 }, { type: "deleteActions", actionIds: ["x"] }] })).toBe("L2");
    expect(evaluateCommandRisk({ type: "updateScene", sceneId: "hook", patch: { durationFrames: 80 } })).toBe("L2");
    expect(evaluateCommandRisk({ type: "updateScene", sceneId: "hook", patch: { purpose: "新目的" } })).toBe("L1");
    expect(evaluateCommandRisk({ type: "updateElement", sceneId: "hook", elementId: "title", patch: { rect: { x: 0, y: 0, w: 10, h: 10 } } })).toBe("L1");
    expect(evaluateCommandRisk({ type: "updateElement", sceneId: "hook", elementId: "title", patch: { nodes: [] } })).toBe("L2");
    expect(evaluateCommandRisk({ type: "updateAction", sceneId: "hook", actionId: "a", patch: { targetId: "x" } })).toBe("L2");
    expect(evaluateCommandRisk({ type: "updateSvgTrack", sceneId: "s", elementId: "e", trackId: "t", patch: { keyframes: [] as never } })).toBe("L2");
  });

  it("rejects unknown fields and invalid patch shapes at runtime", () => {
    expect(validateCommandShape({ type: "updateElement", sceneId: "hook", elementId: "title", patch: { unknownField: 1 } }).ok).toBe(false);
    expect(validateCommandShape({ type: "deleteElements", sceneId: "hook", elementIds: [] }).ok).toBe(false);
    expect(validateCommandShape({ type: "moveAction", sceneId: "hook", actionId: "a", extra: 1 }).ok).toBe(false);
    expect(commandResourceFields({ type: "batch", commands: [{ type: "moveAction", sceneId: "s", actionId: "pm://techshort/x", atFrame: 1 }] }).some((f) => f.path === "actionId")).toBe(true);
  });
});

describe("Programatter resources", () => {
  it("parses path-based and stable resources, aliases and rejects traversal", () => {
    expect(parsePmUri("pm://techshort/workspace").kind).toBe("workspace");
    expect(parsePmUri("pm://techshort/projects/examples/rest-api.json/scenes/hook/actions/hook-click")).toMatchObject({
      kind: "action",
      project: { mode: "path", path: "examples/rest-api.json" },
      sceneId: "hook",
      actionId: "hook-click",
    });
    expect(parsePmUri("pm://techshort/projects/proj_abc123/scenes/hook/elements/title")).toMatchObject({
      kind: "element",
      project: { mode: "uid", uid: "proj_abc123" },
    });
    expect(parsePmUri("pm://techshort/transactions/tx_1").kind).toBe("transaction");
    expect(parsePmUri("pm://techshort/plans/plan_1").kind).toBe("plan");
    expect(parsePmUri("pm://techshort/reports/rpt_1").kind).toBe("report");
    expect(parsePmUri("pm://techshort/projects/@current/scenes/@active/elements/@selected")).toMatchObject({ alias: "selected-element", kind: "element" });
    expect(parsePmUri("pm://techshort/ui/canvas").uiTarget).toBe("canvas");
    expect(parsePmUri("pm://techshort/commands/updateElement").commandType).toBe("updateElement");
    expect(() => parsePmUri("pm://techshort/projects/examples/rest-api.json/../secret.json")).toThrow();
    expect(() => parsePmUri("pm://other/projects/examples/rest-api.json")).toThrow();
    expect(() => parsePmUri("pm://techshort/projects/etc/passwd")).toThrow(/RESOURCE_PATH_FORBIDDEN|不在允许范围/);
  });

  it("describes real scene/action/SVG resources and lists project trees", () => {
    const spec = loadSpec("examples/rest-api.json");
    const project = { uid: "proj_test", path: "examples/rest-api.json" };
    const scene = describeSpecResource(spec, parsePmUri("pm://techshort/projects/proj_test/scenes/hook"), project, 7);
    expect(scene.canonical).toBe("pm://techshort/projects/proj_test/scenes/hook");
    expect(scene.revision).toBe(7);
    expect(scene.data).toMatchObject({ id: "hook", durationFrames: 60 });
    const action = describeSpecResource(spec, parsePmUri("pm://techshort/projects/proj_test/scenes/hook/actions/hook-click"), project, 7);
    expect(action.type).toBe("action");
    expect(action.data).toMatchObject({ kind: "audio", id: "hook-click" });
    expect(() => describeSpecResource(spec, parsePmUri("pm://techshort/projects/proj_test/scenes/hook/actions/missing"), project, 7)).toThrow();
    const tree = listProjectResources(project, spec, { depth: 2, limit: 20 });
    expect(tree.resources.some((item) => item.uri === "pm://techshort/projects/proj_test/scenes/hook")).toBe(true);
    expect(tree.resources.some((item) => item.type === "action" && item.uri.endsWith("/actions/hook-click"))).toBe(true);
    expect(tree.nextCursor).not.toBeNull();
    expect(UI_TARGETS).toContain("canvas");
  });

  it("paginates large project resource listings without gaps or duplicates", () => {
    const spec = loadSpec("examples/trammel-18s-2026.json");
    const project = { uid: "proj_trammel_page", path: "examples/trammel-18s-2026.json" };
    const seen = new Set<string>();
    let cursor: string | undefined;
    let pages = 0;
    for (;;) {
      const page = listProjectResources(project, spec, { depth: 2, limit: 7, cursor });
      for (const item of page.resources) {
        expect(seen.has(item.uri)).toBe(false);
        seen.add(item.uri);
      }
      pages += 1;
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
      if (pages > 40) throw new Error("pagination did not terminate");
    }
    expect(pages).toBeGreaterThan(3);
    expect(seen.size).toBeGreaterThan(25);
    expect(seen.has("pm://techshort/projects/proj_trammel_page/scenes/trammel")).toBe(true);
  });

  it("resolves SVG nodes, tracks and frame-scoped keyframes for trammel", () => {
    const spec = loadSpec("examples/trammel-18s-2026.json");
    const project = { uid: "proj_trammel", path: "examples/trammel-18s-2026.json" };
    const node = describeSpecResource(spec, parsePmUri("pm://techshort/projects/proj_trammel/scenes/trammel/elements/trammel-stage/svg-nodes/pen"), project, 2);
    expect(node.type).toBe("svg-node");
    const track = describeSpecResource(spec, parsePmUri("pm://techshort/projects/proj_trammel/scenes/trammel/elements/trammel-stage/tracks/pen-x"), project, 2);
    expect(track.type).toBe("svg-track");
    const keyUri = `pm://techshort/projects/proj_trammel/scenes/trammel/elements/trammel-stage/tracks/pen-x/keyframes/${(track.data as { keyframes: { frame: number }[] }).keyframes[0]!.frame}`;
    const key = describeSpecResource(spec, parsePmUri(keyUri), project, 2);
    expect(key.revisionScoped).toBe(true);
    expect(() => describeSpecResource(spec, parsePmUri("pm://techshort/projects/proj_trammel/scenes/trammel/elements/trammel-stage/tracks/pen-x/keyframes/9999"), project, 2)).toThrow(/RESOURCE_STALE|不存在/);
  });
});

describe("Programatter permissions", () => {
  it("computes L0/L1/L2 and never allows L2 session grants", () => {
    const decision = evaluateCommandsPolicy([{ type: "moveAction", sceneId: "hook", actionId: "hook-click", atFrame: 20 }], { matter: "studio.applyCommands", declaredTier: "L1" }, "L1");
    expect(decision.tier).toBe("L1");
    expect(decision.requiresApproval).toBe(true);
    const escalate = evaluateCommandsPolicy([{ type: "deleteActions", actionIds: ["hook-click"] }], { matter: "studio.applyCommands", declaredTier: "L1" }, "L1");
    expect(escalate.tier).toBe("L2");
    expect(escalate.requiresApproval).toBe(true);
    const grant: SessionGrant = { action: "studioSaveProject", matter: "studio.saveProject", scope: "action", createdAtMs: 1000, projectUid: "proj_1", argsHash: "same-args" };
    expect(mayUseSessionGrant("studio.saveProject", "L1", "studioSaveProject", "proj_1", [grant], 2000, "same-args")).toBe(true);
    expect(mayUseSessionGrant("studio.saveProject", "L1", "studioSaveProject", "proj_2", [grant], 2000, "same-args")).toBe(false);
    expect(mayUseSessionGrant("studio.saveProject", "L1", "studioSaveProject", "proj_1", [grant], 2000, "other-args")).toBe(false);
    expect(mayUseSessionGrant("studio.restoreSnapshot", "L2", "studioRestoreSnapshot", "proj_1", [grant], 2000, "same-args")).toBe(false);
    const legacyGrant: SessionGrant = { action: "studioSaveProject", matter: "studio.saveProject", scope: "action", createdAtMs: 1000, projectUid: "proj_1" };
    expect(mayUseSessionGrant("studio.saveProject", "L1", "studioSaveProject", "proj_1", [legacyGrant], 2000, "any")).toBe(true);
    expect(mayUseSessionGrant("studio.saveProject", "L1", "studioSaveProject", "proj_1", [legacyGrant], 90 * 60 * 1000, "any")).toBe(false);
  });

  it("binds approval to revision/project/resources/args and detects drift", () => {
    const input = { sessionId: "s1", matter: "studio.applyCommands", action: "studioApplyCommands", projectUid: "proj_1", revision: 3, resources: ["a"], argsHash: "h", planId: "plan_1", tier: "L1" as const, expiresAtMs: 100 };
    const approved = approvalBindings(input);
    expect(approvalStillValid(approved, approvalBindings({ ...input, revision: 3 }))).toEqual({ ok: true });
    expect(approvalStillValid(approved, approvalBindings({ ...input, revision: 4 }))).toMatchObject({ ok: false });
    expect(approvalStillValid(approved, approvalBindings({ ...input, resources: ["b"] }))).toMatchObject({ ok: false });
  });

});

describe("Programatter transactions", () => {
  it("produces structured diffs with resource links", () => {
    const before = loadSpec("examples/rest-api.json");
    const result = applyEditorCommand(before, { type: "moveAction", sceneId: "hook", actionId: "hook-click", atFrame: 20 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const diff = diffSpecs(before, result.spec, { uid: "proj_diff", path: "examples/rest-api.json" });
    expect(diff.changes.some((c) => c.resource === "pm://techshort/projects/proj_diff/scenes/hook/actions/hook-click")).toBe(true);
    expect(diff.affectedResources.length).toBeGreaterThan(0);
  });

  it("rejects an invalid multi-command batch atomically without partial mutation", () => {
    const before = loadSpec("examples/rest-api.json");
    const result = applyEditorCommand(before, {
      type: "batch",
      commands: [
        { type: "moveAction", sceneId: "hook", actionId: "hook-click", atFrame: 20 },
        { type: "moveAction", sceneId: "hook", actionId: "hook-click", atFrame: 99999 },
      ],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("batch[1]");
    expect(before.scenes.find((scene) => scene.id === "hook")?.actions.find((action) => action.id === "hook-click")?.atFrame).toBe(8);
    const valid = applyEditorCommand(before, {
      type: "batch",
      commands: [
        { type: "moveAction", sceneId: "hook", actionId: "hook-click", atFrame: 20 },
        { type: "moveAction", sceneId: "hook", actionId: "hook-click", atFrame: 22 },
      ],
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.spec.scenes.find((scene) => scene.id === "hook")?.actions.find((action) => action.id === "hook-click")?.atFrame).toBe(22);
      expect(before.scenes.find((scene) => scene.id === "hook")?.actions.find((action) => action.id === "hook-click")?.atFrame).toBe(8);
    }
  });
});
