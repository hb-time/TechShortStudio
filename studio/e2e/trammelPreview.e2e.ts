/**
 * Render the 6 s silent motion preview through the real Studio render queue,
 * then extract 1080 stills and 375 px downscales for the readability check.
 *
 * Run: npx tsx studio/e2e/trammelPreview.e2e.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createStudioServer } from "../server/server";

const ROOT = resolve(".");
const PORT = Number(process.env.TRAMMEL_PORT ?? 4401);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = "out/trammel-preview";
const FRAMES = [12, 40, 80, 110, 140, 170];

async function api(path: string, init: RequestInit = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "x-techshort-studio": "techshort-studio", connection: "close", ...(init.body ? { "content-type": "application/json" } : {}) },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function main(): Promise<void> {
  mkdirSync(resolve(ROOT, OUT), { recursive: true });
  const spec = JSON.parse(readFileSync(resolve(ROOT, "examples/trammel-preview.json"), "utf8"));
  const server = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
  await server.ready;
  try {
    const response = await api("/api/render/jobs", {
      method: "POST",
      body: JSON.stringify({
        spec,
        request: { mode: "video", outputPath: `${OUT}/preview-6s.mp4`, from: 0, to: 180, crf: 19, concurrency: 2, scale: 1, loudnorm: false },
      }),
    });
    if (response.status !== 200) throw new Error(`queue rejected preview: ${JSON.stringify(response.body)}`);
    const job = response.body.job;
    let status = "queued";
    while (status === "queued" || status === "running") {
      await new Promise((r) => setTimeout(r, 700));
      status = (await api(`/api/render/jobs/${job.id}`)).body?.job?.status ?? status;
    }
    if (status !== "done") throw new Error(`preview render failed: ${status}`);
    console.log(`preview rendered: ${OUT}/preview-6s.mp4 (job ${job.id})`);

    for (const frame of FRAMES) {
      const still = await api("/api/render/jobs", {
        method: "POST",
        body: JSON.stringify({ spec, request: { mode: "still", outputPath: `${OUT}/f${frame}.png`, frame, scale: 1 } }),
      });
      if (still.status !== 200) throw new Error(`queue rejected still f${frame}`);
      const id = still.body.job.id;
      let s = "queued";
      while (s === "queued" || s === "running") {
        await new Promise((r) => setTimeout(r, 600));
        s = (await api(`/api/render/jobs/${id}`)).body?.job?.status ?? s;
      }
      if (s !== "done") throw new Error(`still f${frame} failed: ${s}`);
      const src = resolve(ROOT, `${OUT}/f${frame}.png`);
      const small = resolve(ROOT, `${OUT}/f${frame}-375.png`);
      const result = spawnSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", src, "-vf", "scale=375:-2", small], { encoding: "utf8" });
      if (result.status !== 0) throw new Error(String(result.stderr));
      console.log(`still f${frame} → 1080 + 375`);
    }
    const probe = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", resolve(ROOT, `${OUT}/preview-6s.mp4`)], { encoding: "utf8" });
    writeFileSync(resolve(ROOT, `${OUT}/probe.json`), probe.stdout ?? "", "utf8");
    if (!existsSync(resolve(ROOT, `${OUT}/preview-6s.mp4`))) throw new Error("preview file missing");
    console.log("preview probe saved");
  } finally {
    await server.close?.();
  }
}

await main();
