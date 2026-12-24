/**
 * Release regression: Remotion asset-cache invalidation + real audio source trim.
 *
 * - render still A (before image) -> upload red SVG -> edit/save -> still B (red)
 * - overwrite SVG green -> still C (green) -> retry B must stay red (asset version snapshot)
 * - synthesize a two-tone WAV, render untrimmed/trimmed ranges and compare decoded
 *   audio hashes to prove a left trim advances sourceIn instead of restarting at 0.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createStudioServer, type StudioServerHandle } from "../server/server";

const ROOT = resolve(".");
const PORT = Number(process.env.STUDIO_RELEASE_PORT ?? 4331);
const BASE = `http://127.0.0.1:${PORT}`;
const DOCS = resolve(ROOT, "docs/studio");
const PROJECT_PATH = "studio/projects/release-cache-audio.json"; // relative, used with the Studio server root
const checks: string[] = [];
function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`CHECK FAILED: ${message}`);
  checks.push(message);
  console.log(`  ✓ ${message}`);
}

async function api(path: string, init: RequestInit = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "x-techshort-studio": "techshort-studio", ...(init.body ? { "content-type": "application/json" } : {}), ...(init.headers ?? {}) },
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

async function upload(name: string, bytes: Buffer, overwrite = true) {
  const response = await fetch(`${BASE}/api/assets/upload?name=${encodeURIComponent(name)}&overwrite=${overwrite ? "1" : "0"}`, {
    method: "POST",
    headers: { "x-techshort-studio": "techshort-studio", "content-type": "application/octet-stream" },
    body: bytes as unknown as BodyInit,
  });
  const body = await response.json();
  return { status: response.status, body };
}

function ffprobe(file: string): any {
  const result = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", resolve(ROOT, file)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}

function decodedPixels(file: string): string {
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(ROOT, file), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return createHash("sha256").update(result.stdout as Buffer).digest("hex");
}

function decodedAudio(file: string): string {
  const result = spawnSync("ffmpeg", ["-v", "error", "-i", resolve(ROOT, file), "-map", "0:a:0", "-f", "md5", "-"], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

function svg(color: string): Buffer {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="${color}"/></svg>`);
}

async function main(): Promise<void> {
  mkdirSync(DOCS, { recursive: true });
  const baseSpec = JSON.parse(readFileSync(resolve(ROOT, "examples/studio-3-0-acceptance.json"), "utf8"));
  let spec = structuredClone(baseSpec);
  let handle: StudioServerHandle | null = null;
  const produced = ["out/release-cache-a.png", "out/release-cache-b.png", "out/release-cache-c.png", "out/release-cache-retry.png", "out/release-audio-a0.mp4", "out/release-audio-a1.mp4", "out/release-audio-b.mp4"];
  const generatedAssets = [
    resolve(ROOT, "public/assets/uploads/release-cache.svg"),
    resolve(ROOT, "public/assets/uploads/release-trimtest.wav"),
    resolve(ROOT, "public/assets/audio/release-trimtest.wav"),
  ];
  try {
    for (const file of produced) rmSync(resolve(ROOT, file), { force: true });
    for (const file of generatedAssets) rmSync(file, { force: true });
    rmSync(resolve(ROOT, PROJECT_PATH), { force: true });
    handle = createStudioServer({ root: ROOT, port: PORT, host: "127.0.0.1", quiet: true });
    await handle.ready;

    const submit = async (request: any, input = spec) => {
      const response = await api("/api/render/jobs", { method: "POST", body: JSON.stringify({ spec: input, request }) });
      check(response.status === 200, `job accepted: ${request.outputPath} (${JSON.stringify(response.body).slice(0, 1400)})`);
      return response.body.job;
    };
    const waitJob = async (id: string, timeoutMs = 180000) => {
      const started = Date.now();
      for (;;) {
        const { body } = await api(`/api/render/jobs/${id}`);
        const job = body?.job;
        if (job && ["done", "failed", "cancelled"].includes(job.status)) return job;
        if (Date.now() - started > timeoutMs) throw new Error(`TIMEOUT ${id}`);
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 900));
      }
    };

    console.log("\n[1] asset cache: first render, upload, edit, second render");
    const jobA = await submit({ mode: "still", outputPath: "out/release-cache-a.png", frame: 45, scale: 1 });
    const doneA = await waitJob(jobA.id);
    check(doneA.status === "done", "first still rendered before the asset existed");
    copyFileSync(resolve(ROOT, "out/release-cache-a.png"), resolve(DOCS, "evidence-release-cache-a.png"));
    const hashA = decodedPixels("out/release-cache-a.png");

    const red = await upload("release-cache.svg", svg("#e53935"));
    check(red.status === 200 && red.body?.asset?.path === "assets/uploads/release-cache.svg", `upload stored at ${red.body?.asset?.path}`);
    spec.assets.push({ id: "release-cache-image", localPath: "assets/uploads/release-cache.svg", type: "image", license: "CC0-1.0", attribution: "E2E generated SVG", synthetic: true });
    const overview = spec.scenes.find((scene: any) => scene.id === "overview");
    overview.elements.push({ id: "release-cache-image", layer: 9, rect: { x: 300, y: 700, w: 480, h: 320 }, type: "image", assetId: "release-cache-image", fit: "contain" });
    overview.contextIds.push("release-cache-image");
    const saved = await api("/api/projects/save", { method: "POST", body: JSON.stringify({ path: PROJECT_PATH, spec }) });
    check(saved.status === 200, "edited spec saved with the new asset");
    spec = saved.body.normalizedSpec;

    const jobB = await submit({ mode: "still", outputPath: "out/release-cache-b.png", frame: 45, scale: 1 });
    const doneB = await waitJob(jobB.id);
    check(doneB.status === "done", "second still rendered after upload + save");
    copyFileSync(resolve(ROOT, "out/release-cache-b.png"), resolve(DOCS, "evidence-release-cache-b.png"));
    const hashB = decodedPixels("out/release-cache-b.png");
    check(hashA !== hashB, "new image appears after the asset cache invalidation");

    console.log("\n[2] overwrite image, then retry the previous job with its asset snapshot");
    const green = await upload("release-cache.svg", svg("#43a047"), true);
    check(green.status === 200, "overwrite upload accepted");
    const jobC = await submit({ mode: "still", outputPath: "out/release-cache-c.png", frame: 45, scale: 1 });
    const doneC = await waitJob(jobC.id);
    check(doneC.status === "done", "third still rendered after overwrite");
    copyFileSync(resolve(ROOT, "out/release-cache-c.png"), resolve(DOCS, "evidence-release-cache-c.png"));
    const hashC = decodedPixels("out/release-cache-c.png");
    check(hashB !== hashC, "overwritten asset changes the new render");
    check(doneB.assetVersion && doneC.assetVersion && doneB.assetVersion !== doneC.assetVersion, `jobs bind different asset versions (${doneB.assetVersion} → ${doneC.assetVersion})`);

    const retry = await api(`/api/render/jobs/${jobB.id}/retry`, { method: "POST", body: "{}" });
    check(retry.status === 200, "retry accepted for the original job");
    const doneRetry = await waitJob(retry.body.job.id);
    check(doneRetry.status === "done", "retry completed");
    copyFileSync(resolve(ROOT, "out/release-cache-b.png"), resolve(DOCS, "evidence-release-cache-retry.png"));
    const hashRetry = decodedPixels("out/release-cache-b.png");
    check(hashRetry === hashB, "retry reused the original red asset snapshot, not the green overwrite");
    check(doneRetry.assetVersion === doneB.assetVersion, "retry kept the original assetVersion");

    console.log("\n[3] real two-tone audio left-trim verification");
    const wav = resolve(ROOT, "public/assets/audio/release-trimtest.wav");
    mkdirSync(resolve(ROOT, "public/assets/audio"), { recursive: true });
    const made = spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1.05", "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=48000:duration=1.05", "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[out]", "-map", "[out]", wav], { encoding: "utf8" });
    check(made.status === 0 && existsSync(wav), "synthesized two-tone test wav (440Hz then 880Hz)");
    const uploadedAudio = await upload("release-trimtest.wav", readFileSync(wav));
    check(uploadedAudio.status === 200 && uploadedAudio.body?.asset?.path === "assets/uploads/release-trimtest.wav", `test audio stored at ${uploadedAudio.body?.asset?.path}`);
    const audioAssetPath = uploadedAudio.body.asset.path as string;
    const audioSpec = structuredClone(spec);
    audioSpec.id = "release-audio-trim";
    audioSpec.narration = [];
    audioSpec.assets = audioSpec.assets.filter((asset: any) => asset.id !== "release-cache-image" && asset.type !== "image");
    for (const scene of audioSpec.scenes) {
      scene.elements = scene.elements.filter((element: any) => element.type !== "image");
      scene.contextIds = scene.contextIds.filter((id: string) => scene.elements.some((element: any) => element.id === id));
      scene.focusIds = scene.focusIds.filter((id: string) => scene.elements.some((element: any) => element.id === id));
      scene.actions = (scene.actions ?? []).filter((action: any) => action.kind !== "audio");
      scene.narrationIds = [];
    }
    audioSpec.assets = [{ id: "release-trimtest", localPath: audioAssetPath, type: "audio", license: "CC0-1.0", attribution: "ffmpeg sine test", synthetic: true }];
    audioSpec.music = { assetId: "release-trimtest", volume: 1, duckTo: 1, startFrame: 0, durationFrames: 60, sourceInFrame: 0 };
    audioSpec.narration = [];
    const audioA0 = await submit({ mode: "video", outputPath: "out/release-audio-a0.mp4", from: 0, to: 30, crf: 20, concurrency: 1, scale: 1, loudnorm: false, audioCodec: "aac" }, audioSpec);
    const doneA0 = await waitJob(audioA0.id);
    check(doneA0.status === "done", "untrimmed first-second clip rendered");
    const audioA1 = await submit({ mode: "video", outputPath: "out/release-audio-a1.mp4", from: 30, to: 60, crf: 20, concurrency: 1, scale: 1, loudnorm: false }, audioSpec);
    const doneA1 = await waitJob(audioA1.id);
    check(doneA1.status === "done", "untrimmed second-second clip rendered");

    const trimmedSpec = structuredClone(audioSpec);
    trimmedSpec.music = { assetId: "release-trimtest", volume: 1, duckTo: 1, startFrame: 30, durationFrames: 30, sourceInFrame: 30 };
    const audioB = await submit({ mode: "video", outputPath: "out/release-audio-b.mp4", from: 30, to: 60, crf: 20, concurrency: 1, scale: 1, loudnorm: false }, trimmedSpec);
    const doneB2 = await waitJob(audioB.id);
    check(doneB2.status === "done", "left-trimmed clip rendered");
    const hashA0 = decodedAudio("out/release-audio-a0.mp4");
    const hashA1 = decodedAudio("out/release-audio-a1.mp4");
    const hashB2 = decodedAudio("out/release-audio-b.mp4");
    check(hashA0 !== hashA1, "440Hz and 880Hz seconds produce different decoded audio");
    check(hashB2 === hashA1, "left trim starts at sourceIn 30 (880Hz) instead of source frame 0 (440Hz)");
    for (const file of ["out/release-audio-a0.mp4", "out/release-audio-a1.mp4", "out/release-audio-b.mp4"]) {
      const probe = ffprobe(file);
      const audio = probe.streams.find((stream: any) => stream.codec_type === "audio");
      check(Boolean(audio && audio.codec_name === "aac"), `${file} has real AAC audio`);
    }
    for (const [source, target] of [
      ["out/release-audio-a0.mp4", "evidence-release-audio-a0.mp4"],
      ["out/release-audio-a1.mp4", "evidence-release-audio-a1.mp4"],
      ["out/release-audio-b.mp4", "evidence-release-audio-b.mp4"],
    ] as const) {
      copyFileSync(resolve(ROOT, source), resolve(DOCS, target));
    }
    writeFileSync(
      resolve(DOCS, "release-cache-audio.json"),
      `${JSON.stringify({ checks: checks.length + 1, checkNames: checks, assetVersions: { before: doneA.assetVersion, red: doneB.assetVersion, green: doneC.assetVersion, retry: doneRetry.assetVersion }, pixelHashes: { a: hashA, b: hashB, c: hashC, retry: hashRetry, bEqualsRetry: hashB === hashRetry }, audioHashes: { a0: hashA0, a1: hashA1, trimmedB: hashB2, trimmedEqualsSecond: hashB2 === hashA1 }, evidence: ["evidence-release-cache-a.png", "evidence-release-cache-b.png", "evidence-release-cache-c.png", "evidence-release-cache-retry.png", "evidence-release-audio-a0.mp4", "evidence-release-audio-a1.mp4", "evidence-release-audio-b.mp4"] }, null, 2)}\n`,
      "utf8",
    );
    check(true, "release cache/audio summary written");
    console.log(`\n[release] PASSED ${checks.length} checks`);
  } finally {
    if (handle) await handle.close().catch(() => undefined);
    for (const file of produced) rmSync(resolve(ROOT, file), { force: true });
    for (const file of generatedAssets) rmSync(file, { force: true });
    rmSync(resolve(ROOT, PROJECT_PATH), { force: true });
    rmSync(resolve(ROOT, "studio/recovery", "studio-3-0-acceptance.json"), { force: true });
  }
}

main().catch((error) => {
  console.error(`\n[release] FAILED after ${checks.length} passed checks`);
  console.error(`[release] ERROR: ${error instanceof Error ? error.stack : String(error)}`);
  process.exit(1);
});
