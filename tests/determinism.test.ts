import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compileOk, EXAMPLES } from "./helpers";

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(path);
  }
  return files;
}

const NON_DETERMINISTIC = [
  { pattern: /Math\.random\s*\(/, label: "Math.random" },
  { pattern: /Date\.now\s*\(/, label: "Date.now" },
  { pattern: /new Date\s*\(/, label: "new Date" },
  { pattern: /setTimeout\s*\(/, label: "setTimeout" },
  { pattern: /setInterval\s*\(/, label: "setInterval" },
  { pattern: /requestAnimationFrame\s*\(/, label: "requestAnimationFrame" },
  { pattern: /fetch\s*\(/, label: "fetch" },
  { pattern: /XMLHttpRequest/, label: "XMLHttpRequest" },
];

const FORBIDDEN_CSS = [
  { pattern: /@keyframes/, label: "CSS keyframes" },
  { pattern: /(?:^|[\s;{"'])animation\s*:/, label: "CSS animation property" },
  { pattern: /(?:^|[\s;{"'])transition\s*:/, label: "CSS transition property" },
];

describe("determinism", () => {
  it("compiles every example to an identical timeline twice", () => {
    for (const [name, raw] of Object.entries(EXAMPLES)) {
      expect(compileOk(raw), name).toEqual(compileOk(raw));
    }
  });

  it("contains no nondeterministic APIs in the source", () => {
    const offenders: string[] = [];
    for (const file of walk("src")) {
      const content = readFileSync(file, "utf8");
      for (const rule of NON_DETERMINISTIC) {
        if (rule.pattern.test(content)) offenders.push(`${file}: ${rule.label}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("uses no CSS animations or transitions in renderer code", () => {
    const offenders: string[] = [];
    for (const dir of ["src/engine", "src/primitives", "src/templates"]) {
      for (const file of walk(dir)) {
        const content = readFileSync(file, "utf8");
        for (const rule of FORBIDDEN_CSS) {
          if (rule.pattern.test(content)) offenders.push(`${file}: ${rule.label}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps the compiler free of React, Remotion and DOM access", () => {
    for (const file of [
      "compile.ts",
      "validate.ts",
      "beats.ts",
      "focus.ts",
      "camera.ts",
      "audio.ts",
      "captions.ts",
    ]) {
      const content = readFileSync(join("src/compiler", file), "utf8");
      expect(content, file).not.toMatch(/from ["']react/);
      expect(content, file).not.toMatch(/from ["']remotion/);
      expect(content, file).not.toMatch(/\bdocument\.|\bwindow\./);
      expect(content, file).not.toMatch(/fetch\s*\(/);
    }
  });
});
