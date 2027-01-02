import { existsSync } from "node:fs";
import { resolve } from "node:path";

export function resolvePmNodeBinary(): string {
  const candidates = [process.env.PM_NODE_BIN, resolve("tools/pm-node/pm-node-linux-x64.bin")].filter((value): value is string => Boolean(value));
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`pm-node binary not found. Set PM_NODE_BIN. Tried: ${candidates.join(", ")}`);
}
