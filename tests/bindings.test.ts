import { describe, expect, it } from "vitest";
import { evaluateExpression, expressionReferences, resolveBindings } from "../src/compiler/bindings";
import { compileSpec } from "../src/compiler/compile";
import { applyEditorCommand } from "../studio/src/commands";
import { VideoSpecSchema, type VideoSpec } from "../src/schema/spec";
import type { ParameterBinding } from "../src/schema/bindings";
import demoA from "../examples/svg-demo-a-icon.json";

function demoSpec(): VideoSpec {
  return VideoSpecSchema.parse(structuredClone(demoA)) as VideoSpec;
}

function binding(id: string, trackId: string, frame: number, expression?: string): ParameterBinding {
  return {
    id,
    label: id,
    target: { kind: "svgKeyframe", sceneId: "logo-build", elementId: "icon-stage", trackId, frame },
    ...(expression !== undefined ? { expression } : {}),
    enabled: true,
  };
}

describe("restricted expression evaluator", () => {
  it("evaluates arithmetic, comparisons, ternary and whitelisted functions", () => {
    expect(evaluateExpression("1 + 2 * 3").value).toBe(7);
    expect(evaluateExpression("(1 + 2) * 3").value).toBe(9);
    expect(evaluateExpression("2 ^ 3 ^ 2").value).toBe(512);
    expect(evaluateExpression("clamp(12, 0, 10)").value).toBe(10);
    expect(evaluateExpression("min(4, 2, 9) + max(1, 3)").value).toBe(5);
    expect(evaluateExpression("round(3.14159, 2)").value).toBe(3.14);
    expect(evaluateExpression("x > 2 ? 10 : 20", { x: 3 }).value).toBe(10);
    expect(evaluateExpression("x > 2 && !0", { x: 3 }).value).toBe(1);
  });

  it("rejects unsafe syntax, unknown identifiers/functions and division by zero", () => {
    expect(() => evaluateExpression("process.exit(1)")).toThrow();
    expect(() => evaluateExpression("globalThis")).toThrow();
    expect(() => evaluateExpression("foo(1)")).toThrow();
    expect(() => evaluateExpression("1 / 0")).toThrow(/除数/);
    expect(() => evaluateExpression("1; 2")).toThrow();
    expect(() => evaluateExpression("a[0]", { a: 1 })).toThrow();
  });

  it("statically collects references without confusing functions/constants", () => {
    expect(expressionReferences("a ? min(b, pi) : c + round(d, 1)")).toEqual(["a", "b", "c", "d"]);
  });
});

describe("parameter bindings resolution", () => {
  it("resolves root and derived bindings and writes targets", () => {
    const spec = demoSpec();
    spec.bindings = [
      binding("iconScale", "icon-in", 0),
      binding("iconScaleY", "icon-in-y", 0, "iconScale * 2"),
      binding("iconRot", "icon-rotate", 0, "iconScale - 10"),
    ];
    const resolved = resolveBindings(spec);
    expect(resolved.ok).toBe(true);
    expect(resolved.values).toMatchObject({ iconScale: 0.6, iconScaleY: 1.2, iconRot: -9.4 });
    const element = resolved.spec.scenes[0]!.elements.find((item) => item.id === "icon-stage");
    if (!element || element.type !== "svg") throw new Error("missing svg");
    expect(element.tracks.find((t) => t.id === "icon-in-y")!.keyframes[0]!.value).toBe(1.2);
    expect(element.tracks.find((t) => t.id === "icon-rotate")!.keyframes[0]!.value).toBe(-9.4);
    // original spec is untouched
    expect(spec.bindings).toHaveLength(3);
    expect((spec.scenes[0]!.elements.find((e) => e.id === "icon-stage") as { tracks: { id: string; keyframes: { value: unknown }[] }[] }).tracks.find((t) => t.id === "icon-rotate")!.keyframes[0]!.value).toBe(-30);
  });

  it("propagates a root target edit to all dependents in one command", () => {
    const spec = demoSpec();
    spec.bindings = [
      binding("iconScale", "icon-in", 0),
      binding("iconScaleY", "icon-in-y", 0, "iconScale * 2"),
      binding("iconRot", "icon-rotate", 0, "iconScale - 10"),
    ];
    const updated = applyEditorCommand(spec, {
      type: "updateSvgKeyframe",
      sceneId: "logo-build",
      elementId: "icon-stage",
      trackId: "icon-in",
      frame: 0,
      patch: { value: 2 },
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    const element = updated.spec.scenes[0]!.elements.find((item) => item.id === "icon-stage");
    if (!element || element.type !== "svg") throw new Error("missing svg");
    expect(element.tracks.find((t) => t.id === "icon-in-y")!.keyframes[0]!.value).toBe(4);
    expect(element.tracks.find((t) => t.id === "icon-rotate")!.keyframes[0]!.value).toBe(-8);
  });

  it("reports cycles, unknown references, disabled references and bad targets", () => {
    const spec = demoSpec();
    spec.bindings = [
      binding("a", "icon-in", 0, "b + 1"),
      binding("b", "icon-in-y", 0, "a + 1"),
    ];
    const cycle = resolveBindings(spec);
    expect(cycle.ok).toBe(false);
    expect(cycle.diagnostics.some((d) => d.code === "BINDING_CYCLE")).toBe(true);

    const unknown = demoSpec();
    unknown.bindings = [binding("a", "icon-in", 0, "missing + 1")];
    expect(resolveBindings(unknown).diagnostics.some((d) => d.code === "BINDING_EXPRESSION")).toBe(true);

    const disabled = demoSpec();
    disabled.bindings = [binding("root", "icon-in", 0), binding("dep", "icon-in-y", 0, "root")];
    disabled.bindings[0]!.enabled = false;
    expect(resolveBindings(disabled).diagnostics.some((d) => d.code === "BINDING_EXPRESSION")).toBe(true);

    const missing = demoSpec();
    missing.bindings = [binding("bad", "nope", 0)];
    expect(resolveBindings(missing).diagnostics.some((d) => d.code === "BINDING_TARGET")).toBe(true);
  });

  it("adds, removes and validates bindings through commands and compiles resolved values", () => {
    let spec = demoSpec();
    const added = applyEditorCommand(spec, { type: "setBinding", binding: binding("iconScale", "icon-in", 0) });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    spec = added.spec;
    const derived = applyEditorCommand(spec, { type: "setBinding", binding: binding("iconRot", "icon-rotate", 0, "iconScale - 10") });
    expect(derived.ok).toBe(true);
    if (!derived.ok) return;
    spec = derived.spec;
    const compiled = compileSpec(spec);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const scene = compiled.timeline.scenes[0]!;
    expect(scene.elements.find((e) => e.id === "icon-stage")).toBeTruthy();

    const removed = applyEditorCommand(spec, { type: "removeBinding", bindingId: "iconRot" });
    expect(removed.ok).toBe(true);
    if (removed.ok) {
      expect(removed.spec.bindings?.map((item) => item.id)).toEqual(["iconScale"]);
      // value stays at the last resolved number after unbinding
      const element = removed.spec.scenes[0]!.elements.find((e) => e.id === "icon-stage");
      if (element?.type === "svg") expect(element.tracks.find((t) => t.id === "icon-rotate")!.keyframes[0]!.value).toBe(-9.4);
    }
    const missing = applyEditorCommand(spec, { type: "removeBinding", bindingId: "nope" });
    expect(missing.ok).toBe(false);
  });

  it("rejects direct value edits on derived bound targets and keeps binding frames in sync on keyframe moves", () => {
    const spec = demoSpec();
    spec.bindings = [binding("iconScale", "icon-in", 0), binding("iconRot", "icon-rotate", 0, "iconScale - 10")];
    const blocked = applyEditorCommand(spec, {
      type: "updateSvgKeyframe",
      sceneId: "logo-build",
      elementId: "icon-stage",
      trackId: "icon-rotate",
      frame: 0,
      patch: { value: 5 },
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.code).toBe("BOUND_TARGET");
    const rootEdit = applyEditorCommand(spec, {
      type: "updateSvgKeyframe",
      sceneId: "logo-build",
      elementId: "icon-stage",
      trackId: "icon-in",
      frame: 0,
      patch: { value: 2 },
    });
    expect(rootEdit.ok).toBe(true);
    if (!rootEdit.ok) return;
    expect(rootEdit.spec.bindings?.find((item) => item.id === "iconRot")?.target).toMatchObject({ frame: 0 });
    const moved = applyEditorCommand(rootEdit.spec, {
      type: "updateSvgKeyframe",
      sceneId: "logo-build",
      elementId: "icon-stage",
      trackId: "icon-in",
      frame: 0,
      patch: { frame: 5 },
    });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.spec.bindings?.find((item) => item.id === "iconScale")?.target).toMatchObject({ frame: 5 });
    const deleted = applyEditorCommand(moved.spec, {
      type: "deleteSvgKeyframes",
      sceneId: "logo-build",
      elementId: "icon-stage",
      items: [{ trackId: "icon-in", frame: 5 }],
    });
    expect(deleted.ok).toBe(true);
    if (deleted.ok) expect((deleted.spec.bindings ?? []).some((item) => item.id === "iconScale")).toBe(false);
  });

  it("unbinding a root binding cascades to dependents in one command", () => {
    const spec = demoSpec();
    spec.bindings = [binding("iconScale", "icon-in", 0), binding("iconScaleY", "icon-in-y", 0, "iconScale * 2"), binding("iconRot", "icon-rotate", 0, "iconScale - 10")];
    const removed = applyEditorCommand(spec, { type: "removeBinding", bindingId: "iconScale" });
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.spec.bindings ?? []).toHaveLength(0);
    const values = (removed.spec.scenes[0]!.elements.find((e) => e.id === "icon-stage") as { tracks: { id: string; keyframes: { value: unknown }[] }[] }).tracks;
    expect(values.find((t) => t.id === "icon-rotate")!.keyframes[0]!.value).toBe(-30);
  });

  it("rejects invalid binding commands atomically", () => {
    const spec = demoSpec();
    const bad = applyEditorCommand(spec, { type: "setBinding", binding: binding("loop", "icon-in", 0, "loop + 1") });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.code).toBe("BINDING_INVALID");
    expect(spec.bindings).toBeUndefined();
  });
});
