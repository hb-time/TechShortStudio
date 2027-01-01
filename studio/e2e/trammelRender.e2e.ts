/**
 * Queue-render the full 554f / 18.47 s film through the real Studio queue.
 *
 * Run: npx tsx studio/e2e/trammelRender.e2e.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createStudioServer } from "../server/server";

const ROOT = resolve(".");
const PORT = Number(process.env.TRAMMEL_PORT ?? 4403);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = "trammel-18s";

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
    const response = await api("/api/render/jobs", {
      method: "POST",
      body: JSON.stringify({
        spec,
        request: { mode: "video", outputPath: "out/trammel-18s/final.mp4", from: 0, to: 554, crf: 19, concurrency: 2, scale: 1, loudnorm: true },
      }),
    });
    if (response.status !== 200) throw new Error(`queue rejected film: ${JSON.stringify(response.body)}`);
    const job = response.body.job;
    let status = "queued";
    const started = Date.now();
    while (status === "queued" || status === "running") {
      await new Promise((r) => setTimeout(r, 1200));
      status = (await api(`/api/render/jobs/${job.id}`)).body?.job?.status ?? status;
      if (Date.now() - started > 900000) throw new Error("render timeout");
    }
    if (status !== "done") throw new Error(`render failed: ${status}`);
    const { copyFileSync } = await import("node:fs");
    copyFileSync(resolve(ROOT, "out/trammel-18s/final.mp4"), resolve(ROOT, `${OUT}/final.mp4`));
    const probe = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "-count_frames", resolve(ROOT, `${OUT}/final.mp4`)], { encoding: "utf8" });
    const parsed = JSON.parse(probe.stdout);
    const video = parsed.streams.find((s: any) => s.codec_type === "video");
    const audio = parsed.streams.find((s: any) => s.codec_type === "audio");
    writeFileSync(resolve(ROOT, `${OUT}/probe.json`), probe.stdout, "utf8");
    console.log(`final: ${video.width}x${video.height} ${video.r_frame_rate} ${video.nb_frames}f · audio ${audio?.codec_name} ${audio?.sample_rate}Hz · ${Number(parsed.format.duration).toFixed(3)}s`);
  } finally {
    await server.close?.();
  }
}

await main();
