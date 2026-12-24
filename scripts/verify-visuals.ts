/**
 * Real render verification for the five templates and three orientations.
 * Renders one still per spec with the real Remotion renderer, probes it with
 * ffprobe and records dimensions/hash. Run: npm run verify:visuals
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(".");
const OUT = resolve(ROOT, "out/verify-visuals");
const DOCS = resolve(ROOT, "docs/studio/visuals");
mkdirSync(OUT, { recursive: true });
mkdirSync(DOCS, { recursive: true });

const targets = [
  { id: "template-mechanism", spec: "examples/rest-api.json", frame: 45, kind: "template", template: "mechanism" },
  { id: "template-comparison", spec: "examples/comparison.json", frame: 60, kind: "template", template: "comparison" },
  { id: "template-code", spec: "examples/code-execution.json", frame: 90, kind: "template", template: "code" },
  { id: "template-product", spec: "examples/product-demo.json", frame: 90, kind: "template", template: "product" },
  { id: "template-data", spec: "examples/data-story.json", frame: 60, kind: "template", template: "data" },
  { id: "orientation-16x9", spec: "examples/derived/rest-api-16x9.json", frame: 45, kind: "orientation" },
  { id: "orientation-1x1", spec: "examples/derived/rest-api-1x1.json", frame: 45, kind: "orientation" },
  { id: "orientation-9x16", spec: "examples/derived/data-story-9x16.json", frame: 60, kind: "orientation" },
];

function probe(file: string) {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", file], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  const stream = JSON.parse(result.stdout).streams?.[0];
  return { width: stream?.width ?? null, height: stream?.height ?? null, codec: stream?.codec_name ?? null };
}

interface VisualResult {
  id: string;
  kind: string;
  template: string | null;
  spec: string;
  frame: number;
  file: string;
  bytes: number;
  sha256: string;
  width: number | null;
  height: number | null;
  codec: string | null;
  ok: boolean;
}

const results: VisualResult[] = [];
for (const target of targets) {
  if (!existsSync(resolve(ROOT, target.spec))) throw new Error(`missing spec ${target.spec}`);
  const outFile = resolve(OUT, `${target.id}.png`);
  const run = spawnSync("npx", ["tsx", "scripts/still.ts", "--spec", target.spec, "--frame", String(target.frame), "--out", outFile], { cwd: ROOT, encoding: "utf8", shell: true });
  if (run.status !== 0) throw new Error(`${target.id} still failed: ${run.stderr?.slice(-400)}`);
  if (!existsSync(outFile)) throw new Error(`${target.id} did not produce ${outFile}`);
  const probed = probe(outFile);
  const bytes = readFileSync(outFile);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const copy = resolve(DOCS, `${target.id}.png`);
  copyFileSync(outFile, copy);
  results.push({
    id: target.id,
    kind: target.kind,
    template: target.template ?? null,
    spec: target.spec,
    frame: target.frame,
    file: copy.replace(`${ROOT}\\`, "").replaceAll("\\", "/"),
    bytes: bytes.length,
    sha256: hash,
    ...probed,
    ok: Boolean(probed.width && probed.height && probed.codec === "png"),
  });
  console.log(`✓ ${target.id}: ${probed.codec} ${probed.width}×${probed.height} ${bytes.length} bytes`);
}

const templates = new Set(results.filter((item) => item.kind === "template").map((item) => item.template));
const orientations = results.filter((item) => item.kind === "orientation");
const expectedOrientations = new Set(["orientation-16x9", "orientation-1x1", "orientation-9x16"]);
if (templates.size !== 5) throw new Error(`expected 5 templates, got ${templates.size}`);
if (![...expectedOrientations].every((id) => orientations.some((item) => item.id === id && item.ok))) throw new Error("missing orientation render");
if (!results.every((item) => item.ok)) throw new Error("at least one still render failed");
if (!results.some((item) => item.kind === "orientation" && item.width === 1920 && item.height === 1080)) throw new Error("16:9 render is not 1920×1080");
if (!results.some((item) => item.kind === "orientation" && item.width === 1080 && item.height === 1080)) throw new Error("1:1 render is not 1080×1080");
if (!results.some((item) => item.kind === "orientation" && item.width === 1080 && item.height === 1920)) throw new Error("9:16 render is not 1080×1920");

writeFileSync(
  resolve(DOCS, "verification.json"),
  `${JSON.stringify({ ranAt: new Date().toISOString(), templates: [...templates], results }, null, 2)}\n`,
  "utf8",
);
console.log(`verify:visuals PASSED ${results.length} real renders (5 templates + 3 orientations)`);
