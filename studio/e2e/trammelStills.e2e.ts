/**
 * Queue stills for the 554f film through the real Studio queue, at 1080 and
 * 375 px, for design review of the pause / ellipse / finale.
 *
 * Run: npx tsx studio/e2e/trammelStills.e2e.ts
 */
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createStudioServer } from "../server/server";

const ROOT = resolve(".");
const PORT = Number(process.env.TRAMMEL_PORT ?? 4402);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = "out/trammel-stills";
const FRAMES = [207, 232, 244, 256, 268, 276, 300, 340, 380, 414, 436, 460, 500, 553];

async function api(path: string, init: RequestInit = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "x-techshort-studio": "techshort-studio", connection: "close", ...(init.body ? { "content-type": "application/json" } : {}) },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function main(): Promise<void> {
  mkdirSync(resolve(ROOT, OUT), { recursive: true });
  const spec = JSON.parse(readFileSync(resolve(ROOT, "examples/trammel-18s-2026.json"), "utf8"));
  const server = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
  await server.ready;
  try {
    for (const frame of FRAMES) {
      const still = await api("/api/render/jobs", {
        method: "POST",
        body: JSON.stringify({ spec, request: { mode: "still", outputPath: `${OUT}/f${frame}.png`, frame, scale: 1 } }),
      });
      if (still.status !== 200) throw new Error(`queue rejected still f${frame}: ${JSON.stringify(still.body)}`);
      let status = "queued";
      while (status === "queued" || status === "running") {
        await new Promise((r) => setTimeout(r, 500));
        status = (await api(`/api/render/jobs/${still.body.job.id}`)).body?.job?.status ?? status;
      }
      if (status !== "done") throw new Error(`still f${frame} failed: ${status}`);
      const small = resolve(ROOT, `${OUT}/f${frame}-375.png`);
      const result = spawnSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", resolve(ROOT, `${OUT}/f${frame}.png`), "-vf", "scale=375:-2", small], { encoding: "utf8" });
      if (result.status !== 0) throw new Error(String(result.stderr));
      console.log(`f${frame} → 1080 + 375`);
    }
  } finally {
    await server.close?.();
  }
}

await main();
