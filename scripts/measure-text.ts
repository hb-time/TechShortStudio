import { mkdirSync, writeFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { compileSpec } from "../src/compiler/compile";
import { contentScale } from "../src/theme/layout";
import { getTheme } from "../src/theme/themes";
import { formatDiagnostics } from "../src/schema/diagnostics";
import { flagString, parseArgs, readJson, requireCli } from "./lib";

interface MeasureItem {
  id: string;
  sceneId: string;
  label: string;
  text: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  maxWidth: number;
  maxHeight: number;
  mono: boolean;
}

interface MeasureResult {
  lines: number;
  height: number;
  widestLine: number;
  widestToken: number;
  overflow: boolean;
}

const args = parseArgs(process.argv.slice(2));
const specPath = flagString(args, "spec") ?? args.positionals[0];
requireCli(specPath);

const compiled = compileSpec(readJson(specPath as string));
if (!compiled.ok) {
  console.error(formatDiagnostics(compiled.diagnostics));
  process.exit(1);
}
const { timeline } = compiled;
const theme = getTheme(timeline.themeId);
const scale = contentScale(timeline.width, timeline.height);

const items: MeasureItem[] = [];
for (const scene of timeline.scenes) {
  for (const element of scene.elements) {
    if (element.type === "text") {
      const token = theme.typography.roles[element.role];
      items.push({
        id: element.id,
        sceneId: scene.id,
        label: `text(${element.role})`,
        text: element.content,
        fontSize: token.size * scale,
        fontWeight: token.weight,
        lineHeight: token.lineHeight,
        maxWidth: element.rect.w,
        maxHeight: element.rect.h,
        mono: element.role === "mono",
      });
    } else if (element.type === "code") {
      const token = theme.typography.roles.code;
      element.lines.forEach((line, index) => {
        items.push({
          id: `${element.id}#L${index + 1}`,
          sceneId: scene.id,
          label: "code line",
          text: line.text,
          fontSize: token.size * scale,
          fontWeight: token.weight,
          lineHeight: token.lineHeight,
          maxWidth: element.rect.w - 66 * scale,
          maxHeight: token.size * token.lineHeight * scale,
          mono: true,
        });
      });
    } else if (element.type === "node") {
      const token = theme.typography.roles.nodeTitle;
      items.push({
        id: element.id,
        sceneId: scene.id,
        label: "node title",
        text: element.title,
        fontSize: token.size * scale,
        fontWeight: token.weight,
        lineHeight: token.lineHeight,
        maxWidth: element.rect.w - 44 * scale,
        maxHeight: element.rect.h,
        mono: false,
      });
    }
  }
}

function findBrowser(): string | null {
  const candidates = [
    process.env.TECHSHORT_BROWSER,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter((candidate): candidate is string => Boolean(candidate));
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

const browser = findBrowser();
if (!browser) {
  console.error(
    "找不到 Chrome/Edge。可设置 TECHSHORT_BROWSER 环境变量指向浏览器可执行文件。",
  );
  process.exit(2);
}

const page = `<!doctype html>
<html><head><meta charset="utf-8"></head><body>
<script type="application/json" id="payload">${JSON.stringify({ items, sans: theme.typography.families.sans, mono: theme.typography.families.mono }).replace(/</g, "\\u003c")}</script>
<script>
const payload = JSON.parse(document.getElementById("payload").textContent);
const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d");
const isCJK = (ch) => /[\\u2E80-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF\\u3000-\\u303F]/.test(ch);
function tokenize(text) {
  const tokens = [];
  let latin = "";
  const flush = () => { if (latin) { tokens.push(latin); latin = ""; } };
  for (const ch of text) {
    if (isCJK(ch)) { flush(); tokens.push(ch); }
    else if (/\\s/.test(ch)) { flush(); tokens.push(" "); }
    else latin += ch;
  }
  flush();
  return tokens;
}
function measure(item) {
  const family = item.mono ? payload.mono : payload.sans;
  ctx.font = item.fontWeight + " " + item.fontSize + "px " + family;
  const paragraphs = item.text.split("\\n");
  let lineCount = 0, widestLine = 0, widestToken = 0;
  for (const paragraph of paragraphs) {
    let line = "", lineWidth = 0;
    const flushLine = () => {
      widestLine = Math.max(widestLine, lineWidth);
      lineCount += 1;
      line = ""; lineWidth = 0;
    };
    for (const token of tokenize(paragraph)) {
      const width = ctx.measureText(token).width;
      widestToken = Math.max(widestToken, width);
      if (lineWidth + width > item.maxWidth && line.trim().length > 0) {
        flushLine();
        if (token === " ") continue;
      }
      line += token; lineWidth += width;
    }
    flushLine();
  }
  const height = lineCount * item.fontSize * item.lineHeight;
  return { lines: lineCount, height, widestLine, widestToken,
    overflow: height > item.maxHeight + 0.5 || widestToken > item.maxWidth + 0.5 };
}
const results = {};
for (const item of payload.items) results[item.id] = measure(item);
document.title = "done";
const pre = document.createElement("pre");
pre.id = "result";
pre.textContent = JSON.stringify(results);
document.body.appendChild(pre);
</script>
</body></html>`;

mkdirSync(resolve("out"), { recursive: true });
const pagePath = resolve("out/measure-text.html");
writeFileSync(pagePath, page, "utf8");

const run = spawnSync(
  browser,
  ["--headless=new", "--disable-gpu", "--dump-dom", pathToFileURL(pagePath).href],
  { encoding: "utf8", timeout: 60000 },
);
if (run.error) {
  console.error(`浏览器启动失败: ${run.error.message}`);
  process.exit(2);
}
const match = run.stdout.match(/<pre id="result">([\s\S]*?)<\/pre>/);
if (!match) {
  console.error("浏览器没有返回测量结果。输出片段:\n" + run.stdout.slice(0, 600));
  process.exit(2);
}
const decode = (text: string) =>
  text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'");
const results = JSON.parse(decode(match[1] as string)) as Record<string, MeasureResult>;

let overflows = 0;
for (const item of items) {
  const result = results[item.id];
  if (!result) continue;
  if (result.overflow) {
    overflows += 1;
    console.error(
      `✗ [${item.sceneId}] ${item.id} ${item.label}: ${result.lines} 行 × ${item.fontSize.toFixed(1)}px = ${result.height.toFixed(0)}px 高，可用 ${item.maxHeight.toFixed(0)}px；最宽 token ${result.widestToken.toFixed(0)}px / ${item.maxWidth.toFixed(0)}px`,
    );
  }
}
console.log(
  `${overflows === 0 ? "✓" : "✗"} ${specPath}: 用 ${browser.includes("Edge") ? "Edge" : "Chrome"} 真实字体测量 ${items.length} 个文本项，${overflows} 个溢出`,
);
process.exit(overflows > 0 ? 1 : 0);
