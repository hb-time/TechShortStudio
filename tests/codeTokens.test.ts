import { describe, expect, it } from "vitest";
import {
  codeHikeTheme,
  codeTokensKey,
  prepareCodeTokens,
} from "../src/prepare/codeTokens";
import { VideoSpecSchema } from "../src/schema/spec";
import { EXAMPLES } from "./helpers";

const specOf = (name: keyof typeof EXAMPLES) => VideoSpecSchema.parse(EXAMPLES[name]);

describe("Code Hike token preparation", () => {
  it("tokenizes every code element of the code fixture", async () => {
    const spec = specOf("code-execution");
    const tokens = await prepareCodeTokens(spec);
    const codeElements = spec.scenes.flatMap((scene) =>
      scene.elements
        .filter((element) => element.type === "code")
        .map((element) => ({ sceneId: scene.id, element })),
    );
    expect(Object.keys(tokens)).toHaveLength(codeElements.length);
    for (const { sceneId, element } of codeElements) {
      if (element.type !== "code") continue;
      const prepared = tokens[codeTokensKey(sceneId, element.id)];
      expect(prepared).toBeDefined();
      expect(prepared?.lines).toHaveLength(element.lines.length);
      // Tokens never lose or reorder characters.
      prepared?.lines.forEach((line, index) => {
        expect(line.map((token) => token.text).join("")).toBe(
          element.lines[index]?.text ?? "",
        );
      });
      expect(prepared?.lines.some((line) => line.some((token) => token.color))).toBe(
        true,
      );
    }
  });

  it("is deterministic", async () => {
    const a = await prepareCodeTokens(specOf("code-execution"));
    const b = await prepareCodeTokens(specOf("code-execution"));
    expect(a).toEqual(b);
  });

  it("picks a theme per engine theme", () => {
    expect(codeHikeTheme(specOf("code-execution"))).toBe("github-dark");
    expect(codeHikeTheme(specOf("rest-api"))).toBe("github-light");
  });

  it("falls back to plain lines for unknown languages", async () => {
    const spec = specOf("code-execution");
    const scene = spec.scenes[0]!;
    const element = scene.elements.find((item) => item.type === "code");
    if (!element || element.type !== "code") throw new Error("missing code element");
    element.language = "not-a-language";
    const tokens = await prepareCodeTokens(spec);
    const prepared = tokens[codeTokensKey(scene.id, element.id)];
    expect(prepared?.lines).toHaveLength(element.lines.length);
    expect(prepared?.lines[0]?.map((token) => token.text).join("")).toBe(
      element.lines[0]?.text ?? "",
    );
  });
});
