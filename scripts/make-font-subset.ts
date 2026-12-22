import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import subsetFont from "subset-font";
import { flagString, parseArgs } from "./lib";

/**
 * Builds a CJK subset from a locally installed, redistributable font
 * (default: Noto Sans SC, SIL OFL 1.1) containing every character used by the
 * examples plus printable ASCII. The subset is generated locally and is
 * gitignored; no font files are redistributed by this repository.
 */
const args = parseArgs(process.argv.slice(2));
const source = flagString(args, "font") ?? "C:\\Windows\\Fonts\\NotoSansSC-VF.ttf";
const out = flagString(args, "out") ?? resolve("public/assets/fonts/techshort-sans.woff2");

if (!source || !existsSync(source)) {
  console.error(`找不到字体文件: ${source}\n用 --font 指定一个可再分发的 CJK 字体（例如 Noto Sans SC / 思源黑体）。`);
  process.exit(2);
}

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else if (["json", "srt", "vtt", "csv"].includes(extname(entry.name).slice(1))) {
      files.push(path);
    }
  }
  return files;
}

const charset = new Set<string>();
for (let code = 0x20; code <= 0x7e; code += 1) charset.add(String.fromCharCode(code));
for (const char of "，。；：！？、（）《》“”‘’—…·「」【】→←↑↓≥≤×±") charset.add(char);
for (const file of walk("examples")) {
  const text = readFileSync(file, "utf8");
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code > 0x7e) charset.add(char);
  }
}

const characters = [...charset].join("");
const sourceBuffer = readFileSync(source);
const subset = await subsetFont(sourceBuffer, characters, { targetFormat: "woff2" });

mkdirSync(resolve(out, ".."), { recursive: true });
writeFileSync(out, subset);
console.log(
  `✓ ${out}\n  源字体: ${basename(source)} (${(sourceBuffer.length / 1024 / 1024).toFixed(1)} MB)\n  子集: ${(subset.length / 1024).toFixed(0)} KB · ${charset.size} 个字符（ASCII + 示例中全部非 ASCII 字符）`,
);
