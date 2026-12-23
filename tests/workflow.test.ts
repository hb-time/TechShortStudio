import { describe, expect, it } from "vitest";
import { compileSpec } from "../src/compiler/compile";
import { lintDesign } from "../src/compiler/designLint";
import { parseSrt } from "../src/compiler/subtitles";
import { formatSrtTime, toSrt } from "../src/prepare/srt";
import { renderStoryboard } from "../src/prepare/storyboard";
import { scaffoldSpec } from "../src/prepare/scaffold";
import { TemplateSchema } from "../src/schema/common";
import { VideoSpecSchema, type VideoSpec } from "../src/schema/spec";
import { EXAMPLES, compileOk } from "./helpers";

describe("SRT export", () => {
  it("formats timestamps", () => {
    expect(formatSrtTime(0)).toBe("00:00:00,000");
    expect(formatSrtTime(2000)).toBe("00:00:02,000");
    expect(formatSrtTime(3723004)).toBe("01:02:03,004");
    expect(formatSrtTime(-5)).toBe("00:00:00,000");
  });

  it("round-trips compiled captions through the SRT parser", () => {
    const timeline = compileOk(EXAMPLES["rest-api"]);
    const srt = toSrt(timeline.captions, timeline.fps);
    const cues = parseSrt(srt);
    expect(cues).toHaveLength(timeline.captions.length);
    expect(cues[0]).toMatchObject({ index: 1, startMs: 0, endMs: 2000 });
    const spec = EXAMPLES["rest-api"];
    expect(cues[0]?.text).toBe(spec.narration[0]?.text);
    expect(cues[cues.length - 1]?.endMs).toBe(36000);
  });
});

describe("storyboard markdown", () => {
  it("renders sections, scene table and sourcing info", () => {
    const spec = VideoSpecSchema.parse(EXAMPLES["rest-api"]);
    const timeline = compileOk(EXAMPLES["rest-api"]);
    const md = renderStoryboard(spec, timeline);
    expect(md).toContain("# 一次 GET /users 请求如何变成页面上的用户列表 — 分镜");
    expect(md).toContain("schema 0.1");
    expect(md).toContain("## 场景时间轴");
    expect(md).toContain("| 1 | hook | product | [0, 60) | 2.00s |");
    expect(md).toContain("| 3 | request | mechanism | [174, 354) | 6.00s |");
    expect(md).toContain("## 旁白");
    expect(md).toContain("先看结果：用户列表已经出现在页面上。");
    expect(md).toContain("## 来源");
    expect(md).toContain("mdn-get");
    expect(md).toContain("request:fade×6");
    expect(md).toContain("## 素材与许可");
  });
});

describe("scaffold", () => {
  it("produces a clean, compiling spec for every template", () => {
    for (const template of TemplateSchema.options) {
      const spec = scaffoldSpec({ template, id: `scaffold-${template}`, topic: "脚手架测试" });
      expect(spec.schemaVersion).toBe("0.2");
      const result = compileSpec(spec);
      expect(result.ok, template).toBe(true);
      if (result.ok) {
        expect(result.diagnostics, template).toEqual([]);
        expect(result.timeline.template).toBe(template);
      }
      const lint = lintDesign(spec);
      expect(lint.ok, template).toBe(true);
      expect(lint.diagnostics, template).toEqual([]);
    }
  });

  it("honours topic and theme overrides", () => {
    const spec = scaffoldSpec({ template: "data", id: "d1", topic: "我的数据", themeId: "warm-paper" });
    expect(spec.topic).toBe("我的数据");
    expect(spec.themeId).toBe("warm-paper");
    const compiled = compileSpec(spec);
    expect(compiled.ok).toBe(true);
  });
});

describe("schema version handling", () => {
  it("compiles a migrated 0.1 spec", () => {
    const result = compileSpec(EXAMPLES["rest-api"]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.timeline.schemaVersion).toBe("0.2");
  });
});

const asSpec = (raw: unknown): VideoSpec => VideoSpecSchema.parse(raw);
void asSpec;
