import { describe, expect, it } from "vitest";
import { tokenizeCode, tokenizeCodeLine } from "../src/engine/syntax";

function kinds(line: string, language = "ts"): [string, string][] {
  return tokenizeCodeLine(line, language).map((token) => [token.text, token.kind]);
}

describe("code tokenizer (display only)", () => {
  it("classifies keywords, functions, properties and numbers", () => {
    const input = "const total = prices.filter((p) => p >= 10);";
    const tokens = tokenizeCodeLine(input);
    expect(tokens.map((token) => token.text).join("")).toBe(input);
    expect(tokens).toContainEqual({ text: "const", kind: "keyword" });
    expect(tokens).toContainEqual({ text: "filter", kind: "property" });
    expect(tokens).toContainEqual({ text: "10", kind: "number" });
    expect(tokens).toContainEqual({ text: "=>", kind: "punctuation" });
  });

  it("classifies member accesses as properties", () => {
    const tokens = tokenizeCodeLine("console.log(total);");
    expect(tokens).toContainEqual({ text: "log", kind: "property" });
    expect(tokens.map((token) => token.text).join("")).toBe("console.log(total);");
  });

  it("keeps string literals together, including escapes", () => {
    const input = 'const s = "a\\"b";';
    const tokens = tokenizeCodeLine(input);
    expect(tokens).toContainEqual({ text: '"a\\"b"', kind: "string" });
    expect(tokens.map((token) => token.text).join("")).toBe(input);
  });

  it("detects comments by language", () => {
    expect(kinds("const a = 1; // note")).toContainEqual(["// note", "comment"]);
    expect(kinds("echo hi # note", "shell")).toContainEqual(["# note", "comment"]);
    const json = tokenizeCodeLine('{"a": 1}', "json");
    expect(json.some((token) => token.kind === "comment")).toBe(false);
  });

  it("tokenizes every line without losing characters", () => {
    const lines = ["const x = [1, 2, 3];", "", '  .map((v) => v * 2);', "console.log(x);"];
    const tokens = tokenizeCode(lines);
    expect(tokens).toHaveLength(4);
    tokens.forEach((line, index) => {
      const joined = line.map((token) => token.text).join("");
      expect(joined).toBe(lines[index]);
    });
  });

  it("degrades unknown content to plain text without throwing", () => {
    const tokens = tokenizeCodeLine("路由 → /users 中文", "unknown");
    expect(tokens.map((token) => token.text).join("")).toBe("路由 → /users 中文");
  });
});
