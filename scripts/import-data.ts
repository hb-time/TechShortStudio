import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { chartCategoriesFromCsv, jsonLinesToTable, parseCsv } from "../src/compiler/csv";
import { compileSpec } from "../src/compiler/compile";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { VideoSpecSchema } from "../src/schema/spec";
import { flagNumber, flagString, parseArgs, readJson, requireCli } from "./lib";

const args = parseArgs(process.argv.slice(2));
const csvPath = flagString(args, "csv");
const jsonlPath = flagString(args, "jsonl");
const specPath = flagString(args, "spec");
const sceneId = flagString(args, "scene");
const elementId = flagString(args, "element");
const labelColumn = flagString(args, "label") ?? "label";
const valueColumn = flagString(args, "value") ?? "value";
const limit = flagNumber(args, "limit");
const out = flagString(args, "out");
requireCli(specPath, sceneId, elementId, out);
if (!csvPath && !jsonlPath) {
  console.error("需要 --csv 或 --jsonl");
  process.exit(2);
}

const spec = VideoSpecSchema.parse(readJson(specPath as string));
const table = jsonlPath
  ? jsonLinesToTable(readFileSync(resolve(jsonlPath), "utf8"))
  : parseCsv(readFileSync(resolve(csvPath as string), "utf8"));
const { categories, errors } = chartCategoriesFromCsv(table, labelColumn, valueColumn, limit);
if (errors.length > 0) {
  for (const message of errors) console.error(`✗ ${message}`);
  process.exit(1);
}

const scene = spec.scenes.find((item) => item.id === sceneId);
const element = scene?.elements.find((item) => item.id === elementId);
if (!scene || !element || element.type !== "chart") {
  console.error(`找不到 chart 元素 ${sceneId}/${elementId}`);
  process.exit(1);
}

const next = {
  ...spec,
  scenes: spec.scenes.map((item) =>
    item.id !== sceneId
      ? item
      : {
          ...item,
          elements: item.elements.map((entry) =>
            entry.id === elementId && entry.type === "chart"
              ? { ...entry, categories, sourceNote: entry.sourceNote }
              : entry,
          ),
        },
  ),
};

const result = compileSpec(next);
if (!result.ok) {
  console.error(formatDiagnostics(result.diagnostics));
  process.exit(1);
}

const output = resolve(out as string);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(next, null, 2) + "\n", "utf8");
console.log(
  `✓ ${out}: ${categories.length} 个数据点 → ${sceneId}/${elementId} · 编译 ${result.timeline.durationInFrames} 帧`,
);
