/**
 * Lightweight formatting gate for tracked text files.
 *
 * Enforces LF line endings, a final newline, no trailing whitespace, and no tab
 * indentation in code/config files. It intentionally does not rewrite files;
 * the goal is to catch accidental editor/OS noise in review and CI.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const TEXT_EXTENSIONS = new Set([
  "",
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".md",
  ".yml",
  ".yaml",
  ".css",
  ".html",
  ".txt",
  ".srt",
  ".vtt",
]);
const TABBED_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".yml", ".yaml", ".css"]);
const BINARY_EXTENSIONS = /\.(png|jpe?g|gif|webp|mp4|webm|mp3|wav|m4a|ogg|woff2?|ttf|otf|zip|pdf)$/i;
const ROOT_DOTFILES = new Set([".gitignore", ".gitattributes", ".editorconfig", ".env.example"]);

function extensionOf(file: string): string {
  const dot = file.lastIndexOf(".");
  return dot === -1 ? "" : file.slice(dot);
}

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean)
  .filter((file) => !BINARY_EXTENSIONS.test(file))
  .filter((file) => TEXT_EXTENSIONS.has(extensionOf(file)) || file === "LICENSE" || ROOT_DOTFILES.has(file));

const problems: string[] = [];
for (const file of tracked) {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  const lines = text.split("\n");
  if (text.includes("\r\n")) problems.push(`${file}: CRLF line endings (expected LF)`);
  if (!text.endsWith("\n")) problems.push(`${file}: missing final newline`);
  lines.forEach((line, index) => {
    if (/[ \t]+$/.test(line)) problems.push(`${file}:${index + 1}: trailing whitespace`);
    if (TABBED_EXTENSIONS.has(extensionOf(file)) && line.includes("\t")) problems.push(`${file}:${index + 1}: tab indentation`);
  });
}

if (problems.length > 0) {
  console.error(`format:check failed with ${problems.length} issue(s):`);
  for (const problem of problems.slice(0, 60)) console.error(`  ${problem}`);
  if (problems.length > 60) console.error(`  ... ${problems.length - 60} more`);
  process.exit(1);
}
console.log(`format:check passed (${tracked.length} tracked text files)`);
