import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import { compileSpec } from "../src/compiler/compile";
import { formatDiagnostics } from "../src/schema/diagnostics";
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
requireCli(specPath, out);

const spec = readJson(specPath as string);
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

const output = resolve(out as string);
mkdirSync(dirname(output), { recursive: true });
const inputProps = { spec, debug };
const serveUrl = await bundle({
  entryPoint: resolve("src/index.ts"),
  publicDir: resolve("public"),
});
const composition = await selectComposition({
  serveUrl,
  id: "TechShort",
  inputProps,
});
await renderStill({
  composition,
  serveUrl,
  output,
  frame,
  inputProps,
  imageFormat: "png",
});
console.log(
  `✓ ${out} · frame ${frame} · ${timeline.width}x${timeline.height} · scene ${
    timeline.scenes.find((scene) => frame >= scene.range.start && frame < scene.range.end)?.id ?? "-"
  }`,
);
