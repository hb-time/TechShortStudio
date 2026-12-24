import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import { compileSpec } from "../src/compiler/compile";
import { prepareCodeTokens } from "../src/prepare/codeTokens";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { VideoSpecSchema } from "../src/schema/spec";
import { resolveBrowserExecutable } from "../src/renderEnvironment";
import {
  flagBool,
  flagNumber,
  flagString,
  parseArgs,
  readJson,
  requireCli,
} from "./lib";

const args = parseArgs(process.argv.slice(2));
const specPath = flagString(args, "spec") ?? args.positionals[0];
const out = flagString(args, "out") ?? "out/still.png";
const frame = flagNumber(args, "frame") ?? 0;
const debug = flagBool(args, "debug");
const themeOverride = flagString(args, "theme");
requireCli(specPath, out);

const rawSpec = readJson(specPath as string) as Record<string, unknown>;
const spec =
  themeOverride && themeOverride !== ""
    ? { ...rawSpec, themeId: themeOverride }
    : rawSpec;
const compiled = compileSpec(spec);
if (!compiled.ok) {
  console.error(formatDiagnostics(compiled.diagnostics));
  process.exit(1);
}
const { timeline } = compiled;
if (frame < 0 || frame >= timeline.durationInFrames) {
  console.error(
    `--frame ${frame} 越界：有效范围是 0–${timeline.durationInFrames - 1}`,
  );
  process.exit(1);
}

// Code Hike tokens are prepared here (Node), never inside the Remotion bundle.
let codeTokens;
try {
  codeTokens = await prepareCodeTokens(VideoSpecSchema.parse(spec));
} catch (error) {
  console.warn(`Code Hike 分词失败，回退到内置分词器: ${(error as Error).message}`);
}

const output = resolve(out as string);
mkdirSync(dirname(output), { recursive: true });
const inputProps = {
  spec,
  debug,
  codeTokens,
  useSubsetFont:
    !flagBool(args, "no-subset-font") &&
    existsSync(resolve("public/assets/fonts/techshort-sans.woff2")),
};
const serveUrl = await bundle({
  entryPoint: resolve("src/index.ts"),
  publicDir: resolve("public"),
});
const browserExecutable = resolveBrowserExecutable();
const composition = await selectComposition({
  serveUrl,
  id: "TechShort",
  inputProps,
  ...(browserExecutable ? { browserExecutable } : {}),
});
await renderStill({
  composition,
  serveUrl,
  output,
  frame,
  inputProps,
  imageFormat: "png",
  ...(browserExecutable ? { browserExecutable } : {}),
});
console.log(
  `✓ ${out} · frame ${frame} · ${timeline.width}x${timeline.height} · scene ${
    timeline.scenes.find((scene) => frame >= scene.range.start && frame < scene.range.end)?.id ?? "-"
  } · codehike ${codeTokens ? Object.keys(codeTokens).length : 0} 块`,
);
