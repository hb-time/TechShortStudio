import { describe, expect, it } from "vitest";
import {
  checkCues,
  cuesToNarration,
  parseSrt,
  parseSubtitles,
  parseTimestamp,
  parseVtt,
} from "../src/compiler/subtitles";

const SRT = `1
00:00:00,000 --> 00:00:02,000
先看结果：用户列表已经出现。

2
00:00:02,500 --> 00:00:05,000
数据其实来自
另一台服务器。
`;

const VTT = `WEBVTT

cue-1
00:00.000 --> 00:02.000
先看结果：用户列表已经出现。

00:02.500 --> 00:05.000
数据其实来自另一台服务器。
`;

describe("subtitle import", () => {
  it("parses SRT timestamps and multi-line text", () => {
    const cues = parseSrt(SRT);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({
      index: 1,
      startMs: 0,
      endMs: 2000,
      text: "先看结果：用户列表已经出现。",
    });
    expect(cues[1]?.text).toBe("数据其实来自 另一台服务器。");
  });

  it("parses WebVTT with cue ids and short timestamps", () => {
    const cues = parseVtt(VTT);
    expect(cues).toHaveLength(2);
    expect(cues[0]?.endMs).toBe(2000);
    expect(cues[1]?.startMs).toBe(2500);
  });

  it("detects the format from content and strips markup", () => {
    expect(parseSubtitles(VTT)).toHaveLength(2);
    const withTags = parseSrt(`1\n00:00:01,000 --> 00:00:02,000\n<v Speaker>你好</v>\n`);
    expect(withTags[0]?.text).toBe("你好");
  });

  it("parses hours, minutes and fractions", () => {
    expect(parseTimestamp("01:02:03,004")).toBe(3723004);
    expect(parseTimestamp("02:03.5")).toBe(123500);
    expect(parseTimestamp("nope")).toBeNull();
  });

  it("converts cues to narration with stable ids", () => {
    const narration = cuesToNarration(parseSrt(SRT));
    expect(narration.map((item) => item.id)).toEqual(["sub-1", "sub-2"]);
    expect(narration[0]?.endMs).toBe(2000);
  });

  it("reports overlapping cues", () => {
    const cues = parseSrt(`1\n00:00:00,000 --> 00:00:03,000\na\n\n2\n00:00:02,000 --> 00:00:04,000\nb\n`);
    expect(checkCues(cues).map((problem) => problem.kind)).toEqual(["overlap"]);
  });

  it("ignores malformed blocks", () => {
    expect(parseSrt("not a subtitle\n\n1\n00:00:02,000 --> 00:00:01,000\nbackwards\n")).toEqual([]);
  });
});
