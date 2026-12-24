import { describe, expect, it } from "vitest";
import { compileSpec } from "../src/compiler/compile";
import { migrateSpec } from "../src/schema/migrate";
import { VideoSpecSchema } from "../src/schema/spec";
import { clone, EXAMPLES } from "./helpers";

describe("schema 0.2 and migration", () => {
  it("parses the v0.2 feature fixture", () => {
    const parsed = VideoSpecSchema.safeParse(EXAMPLES["v02-features"]);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.schemaVersion).toBe("0.2");
      expect(parsed.data.captions.style).toBe("plain");
      expect(parsed.data.captions.maxLines).toBe(2);
    }
  });

  it("compiles v0.1 specs and reports the normalized schemaVersion", () => {
    const result = compileSpec(EXAMPLES["rest-api"]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.timeline.schemaVersion).toBe("0.3");
      expect(result.timeline.captionStyle).toBe("boxed");
      expect(result.timeline.captionMaxLines).toBe(2);
    }
  });

  it("migrates 0.1 → 0.3 without changing anything else", () => {
    const raw = clone(EXAMPLES["rest-api"]) as Record<string, unknown>;
    const result = migrateSpec(raw);
    expect(result.migrated).toBe(true);
    expect(result.from).toBe("0.1");
    expect(result.to).toBe("0.3");
    expect((result.raw as Record<string, unknown>).schemaVersion).toBe("0.3");
    expect({ ...(result.raw as Record<string, unknown>), schemaVersion: "0.1" }).toEqual(raw);
    expect(result.notes.length).toBeGreaterThan(0);
  });

  it("upgrades 0.2 and leaves unknown versions untouched", () => {
    const already = migrateSpec(EXAMPLES["v02-features"]);
    expect(already.migrated).toBe(true);
    expect(already.from).toBe("0.2");
    expect(already.to).toBe("0.3");
    const unknown = migrateSpec({ schemaVersion: "9.9" });
    expect(unknown.migrated).toBe(false);
    expect((unknown.raw as Record<string, unknown>).schemaVersion).toBe("9.9");
    expect(migrateSpec("not-an-object").migrated).toBe(false);
  });

  it("rejects unsupported schema versions at compile time", () => {
    const bad = { ...clone(EXAMPLES["v02-features"]), schemaVersion: "9.9" };
    const result = compileSpec(bad);
    expect(result.ok).toBe(false);
  });

  it("applies caption defaults and supports plain single-line captions", () => {
    const parsed = VideoSpecSchema.parse({
      ...clone(EXAMPLES["v02-features"]),
      captions: { enabled: true, position: "bottom", style: "plain", maxLines: 1 },
    });
    expect(parsed.captions.maxLines).toBe(1);
    const result = compileSpec(parsed);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.timeline.captionMaxLines).toBe(1);
      expect(result.timeline.captionStyle).toBe("plain");
    }
  });

  it("validates annotations: target must exist, be non-annotation and non-bleed", () => {
    const base = clone(EXAMPLES["v02-features"]) as any;
    const missing = clone(base);
    missing.scenes[0].elements.find((e: any) => e.id === "callout").targetId = "ghost";
    expect(compileSpec(missing).ok).toBe(false);
    expect(
      (compileSpec(missing) as { diagnostics: { code: string }[] }).diagnostics.some(
        (d) => d.code === "ANNOTATION_TARGET",
      ),
    ).toBe(true);

    const toAnnotation = clone(base);
    toAnnotation.scenes[0].elements.push({
      id: "callout-2",
      type: "annotation",
      targetId: "callout",
      label: "嵌套标注",
      rect: { x: 760, y: 600, w: 320, h: 80 },
    });
    expect(
      (compileSpec(toAnnotation) as { diagnostics: { code: string }[] }).diagnostics.some(
        (d) => d.code === "ANNOTATION_TARGET",
      ),
    ).toBe(true);

    const toBleed = clone(base);
    toBleed.scenes[0].elements.find((e: any) => e.id === "callout").targetId = "flow-main";
    expect(
      (compileSpec(toBleed) as { diagnostics: { code: string }[] }).diagnostics.some(
        (d) => d.code === "ANNOTATION_TARGET",
      ),
    ).toBe(true);
  });

  it("rejects an annotation that leaves the cover-safe area", () => {
    const spec = clone(EXAMPLES["v02-features"]) as any;
    spec.scenes[0].elements.find((e: any) => e.id === "callout").rect.y = 120;
    const result = compileSpec(spec);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.diagnostics.map((d) => d.code)).toContain("ELEMENT_OUT_OF_COVER_SAFE");
    }
  });

  it("validates images: asset must exist and be an image", () => {
    const base = clone(EXAMPLES["v02-features"]) as any;
    const missing = clone(base);
    missing.scenes[0].elements.find((e: any) => e.id === "mark").assetId = "nope";
    expect(
      (compileSpec(missing) as { diagnostics: { code: string }[] }).diagnostics.some(
        (d) => d.code === "ASSET_REF",
      ),
    ).toBe(true);

    const wrongType = clone(base);
    wrongType.assets[0].type = "audio";
    wrongType.assets[0].localPath = "assets/audio/click.mp3";
    expect(
      (compileSpec(wrongType) as { diagnostics: { code: string }[] }).diagnostics.some(
        (d) => d.code === "ASSET_TYPE",
      ),
    ).toBe(true);
  });

  it("accepts layout hints and rejects unknown density", () => {
    expect(VideoSpecSchema.safeParse(EXAMPLES["v02-features"]).success).toBe(true);
    const bad = clone(EXAMPLES["v02-features"]) as any;
    bad.scenes[0].layout = { density: "tiny" };
    expect(VideoSpecSchema.safeParse(bad).success).toBe(false);
    bad.scenes[0].layout = { columns: 4 };
    expect(VideoSpecSchema.safeParse(bad).success).toBe(false);
  });
});
