import { describe, expect, it } from "vitest";
import { compileSpec } from "../src/compiler/compile";
import { VideoSpecSchema } from "../src/schema/spec";
import { clone, EXAMPLES } from "./helpers";

function rest(): any {
  return clone(EXAMPLES["rest-api"]);
}

function hasError(
  raw: unknown,
  code: string,
  extra: (diagnostic: { sceneId?: string; actionId?: string }) => boolean = () => true,
): boolean {
  const result = compileSpec(raw);
  if (result.ok) return false;
  return result.diagnostics.some(
    (diagnostic) => diagnostic.severity === "error" && diagnostic.code === code && extra(diagnostic),
  );
}

describe("VideoSpec schema", () => {
  it("parses all five example fixtures", () => {
    for (const [name, raw] of Object.entries(EXAMPLES)) {
      const parsed = VideoSpecSchema.safeParse(raw);
      expect(parsed.success, name).toBe(true);
    }
  });

  it("rejects an unknown template", () => {
    const spec = rest();
    spec.template = "hologram";
    expect(hasError(spec, "SCHEMA")).toBe(true);
  });

  it("rejects a zero-length scene", () => {
    const spec = rest();
    spec.scenes[0].durationFrames = 0;
    expect(hasError(spec, "SCHEMA")).toBe(true);
  });

  it("rejects an unknown element type", () => {
    const spec = rest();
    spec.scenes[0].elements[0].type = "hologram";
    expect(hasError(spec, "SCHEMA")).toBe(true);
  });

  it("rejects an unknown action kind", () => {
    const spec = rest();
    spec.scenes[0].actions[0].kind = "teleport";
    expect(hasError(spec, "SCHEMA")).toBe(true);
  });

  it("rejects a duplicate scene id", () => {
    const spec = rest();
    spec.scenes[1].id = spec.scenes[0].id;
    expect(hasError(spec, "DUPLICATE_ID")).toBe(true);
  });

  it("rejects a duplicate element id inside a scene", () => {
    const spec = rest();
    spec.scenes[0].elements.push(clone(spec.scenes[0].elements[0]));
    expect(
      hasError(spec, "DUPLICATE_ID", (diagnostic) => diagnostic.sceneId === "hook"),
    ).toBe(true);
  });

  it("rejects a duplicate action id", () => {
    const spec = rest();
    spec.scenes[0].actions.push(clone(spec.scenes[0].actions[0]));
    expect(hasError(spec, "DUPLICATE_ID")).toBe(true);
  });

  it("reports scene and action context for schema errors", () => {
    const spec = rest();
    spec.scenes[2].actions[0].atFrame = -1;
    const result = compileSpec(spec);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const diagnostic = result.diagnostics.find((item) => item.code === "SCHEMA");
    expect(diagnostic).toBeDefined();
    expect(diagnostic?.sceneId).toBe("request");
    expect(diagnostic?.actionId).toBe("request-client-state");
    expect(diagnostic?.path).toContain("actions");
  });
});
