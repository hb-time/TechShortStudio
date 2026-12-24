/**
 * Scroll Action visual regression: renders real stills through the CLI at
 * pre-action, mid-action and post-action frames and proves the UI content moves.
 * Run: npm run studio:scroll-action
 */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = resolve(".");
const SPEC = "examples/scroll-action-demo.json";
const DOCS = resolve(ROOT, "docs/studio/scroll-action");
const checks: string[] = [];

function check(value: unknown, message: string): void {
  if (!value) throw new Error(`scroll action check failed: ${message}`);
  checks.push(message);
  console.log(`  ✓ ${message}`);
}

function run(command: string, args: string[]): void {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", shell: process.platform === "win32" });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed\n${result.stdout}\n${result.stderr}`);
}

function pixels(file: string): string {
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(ROOT, file), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return createHash("sha256").update(result.stdout as Buffer).digest("hex");
}

mkdirSync(DOCS, { recursive: true });
const files = ["out/scroll-frame-0.png", "out/scroll-frame-10.png", "out/scroll-frame-30.png", "out/scroll-frame-40.png"];
for (const file of files) rmSync(resolve(ROOT, file), { force: true });

for (const [frame, file] of [[0, files[0]!], [10, files[1]!], [30, files[2]!], [40, files[3]!]] as const) {
  run("npx", ["tsx", "scripts/still.ts", "--spec", SPEC, "--frame", String(frame), "--out", file]);
  check(existsSync(resolve(ROOT, file)), `frame ${frame} still written`);
}
const hash0 = pixels(files[0]!);
const hash10 = pixels(files[1]!);
const hash30 = pixels(files[2]!);
const hash40 = pixels(files[3]!);
check(hash0 === hash10, "scroll has not started before its first frame (f0 == f10)");
check(hash30 !== hash0, "scroll mid-progress moves the UI content (f30 != f0)");
check(hash40 !== hash0 && hash40 !== hash30, "scroll completes at a distinct final position (f40)");
check(readFileSync(resolve(ROOT, files[3]!)).length > 1024, "post-scroll still is a real PNG");

copyFileSync(resolve(ROOT, files[0]!), resolve(DOCS, "scroll-frame-0.png"));
copyFileSync(resolve(ROOT, files[3]!), resolve(DOCS, "scroll-frame-40.png"));
writeFileSync(
  resolve(DOCS, "scroll-action.json"),
  `${JSON.stringify({ ranAt: new Date().toISOString(), spec: SPEC, frames: [0, 10, 30, 40], offset: 240, hashes: { f0: hash0, f10: hash10, f30: hash30, f40: hash40 }, checks, evidence: ["scroll-frame-0.png", "scroll-frame-40.png"] }, null, 2)}\n`,
  "utf8",
);
console.log(`\n[scroll-action] PASSED ${checks.length} checks`);
