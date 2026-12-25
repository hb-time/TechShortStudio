/**
 * Review evidence for the three motion works.
 *
 * For each work it pulls real frames out of the delivered MP4, renders the same
 * frames from the editable VideoSpec, diffs them, and writes 375px-wide copies
 * so mobile readability can be inspected instead of asserted. The numbers land
 * in `review-evidence.json`; the five score rationales live in the human-written
 * `review.json` consumed by the motion E2E.
 *
 * Usage:
 *   npx tsx scripts/motion-review.ts            # all three works
 *   npx tsx scripts/motion-review.ts product
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve, relative } from "node:path";
import { compileSpec } from "../src/compiler/compile";
import { VideoSpecSchema } from "../src/schema/spec";
import { contentScale, captionRect, safeAreaRect } from "../src/theme/layout";
import { getTheme } from "../src/theme/themes";

export type ReviewWork = "product" | "technical" | "brand";

export const REVIEW_FRAMES: Record<ReviewWork, number[]> = {
  product: [40, 130, 280, 360, 430],
  technical: [60, 190, 420, 620, 860],
  brand: [40, 120, 240, 290],
};

export const WORKS: Record<ReviewWork, { id: string; spec: string; film: string }> = {
  product: {
    id: "motion-breeze-keys",
    spec: "docs/studio/motion-design/product/final-video-spec.json",
    film: "out/motion-product-film.mp4",
  },
  technical: {
    id: "svg-technical-30",
    spec: "docs/studio/motion-design/technical/final-video-spec.json",
    film: "out/motion-technical-film.mp4",
  },
  brand: {
    id: "motion-brand-10",
    spec: "docs/studio/motion-design/brand/final-video-spec.json",
    film: "out/motion-brand-film.mp4",
  },
};

const ROOT = resolve(process.cwd());
const PORTRAIT_WIDTH = 375;
const LANDSCAPE_WIDTH = 844;

interface DiffStats {
  mean: number;
  ratio: number;
  max: number;
}

export interface ReviewFrameEvidence {
  frame: number;
  second: number;
  still: string;
  mp4: string;
  mobile: string;
  diff: DiffStats;
  ssim: number;
  caption: string | null;
  captionFontPx375: number;
}

export interface ReviewEvidence {
  work: ReviewWork;
  id: string;
  spec: string;
  film: string;
  filmSha256: string;
  reviewedAt: string;
  output: { width: number; height: number; fps: number; frames: number; seconds: number };
  mobile: {
    width: number;
    height: number;
    captionFontPx: number;
    captionBox: { x: number; y: number; w: number; h: number };
    safeArea: { x: number; y: number; w: number; h: number };
  };
  frames: ReviewFrameEvidence[];
}

function ffmpeg(args: string[]): void {
  const result = spawnSync("ffmpeg", ["-v", "error", "-y", ...args], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
}

function decodePng(file: string, width: number, height: number): Buffer {
  const result = spawnSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-vf", `scale=${width}:${height}:flags=neighbor`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
    { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return result.stdout as Buffer;
}

export function pixelDiff(fileA: string, fileB: string, width: number, height: number): DiffStats {
  const a = decodePng(fileA, width, height);
  const b = decodePng(fileB, width, height);
  if (a.length !== b.length) throw new Error(`pixel buffers differ: ${a.length} vs ${b.length}`);
  let changed = 0;
  let sum = 0;
  let max = 0;
  for (let i = 0; i < a.length; i += 3) {
    const delta = Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!);
    sum += delta;
    if (delta > 6) changed += 1;
    if (delta > max) max = delta;
  }
  const pixels = a.length / 3;
  return { mean: sum / pixels, ratio: changed / pixels, max };
}

/**
 * Structural similarity between the delivered MP4 frame and the engine still.
 * Raw RGB differs by a few levels because H.264 stores BT.709 limited-range
 * yuv420, so SSIM is the meaningful "same picture" check.
 */
export function frameSsim(fileA: string, fileB: string): number {
  const result = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-i", fileA, "-i", fileB, "-lavfi", "ssim", "-f", "null", "-"],
    { encoding: "utf8" },
  );
  const match = /All:([\d.]+)/.exec(`${result.stdout}\n${result.stderr}`);
  if (!match) throw new Error(`ssim failed for ${fileA}: ${result.stderr.slice(-400)}`);
  return Number(match[1]);
}

/** Renders the spec frame through the engine so the MP4 frame can be compared. */
function renderStill(specPath: string, frame: number, out: string): void {
  const result = spawnSync(
    "npx",
    ["tsx", "scripts/still.ts", "--spec", specPath, "--frame", String(frame), "--out", out],
    { encoding: "utf8", shell: true },
  );
  if (result.status !== 0) throw new Error(result.stderr.slice(-600) || `still render failed at frame ${frame}`);
}

export function extractReviewFrames(options: {
  work: ReviewWork;
  specPath: string;
  filmPath: string;
  outDir: string;
  frames?: number[];
}): ReviewEvidence {
  const work = options.work;
  const specPath = resolve(ROOT, options.specPath);
  const filmPath = resolve(ROOT, options.filmPath);
  const frames = options.frames ?? REVIEW_FRAMES[work];
  if (!existsSync(specPath)) throw new Error(`missing spec ${specPath}`);
  if (!existsSync(filmPath)) throw new Error(`missing film ${filmPath}`);
  mkdirSync(options.outDir, { recursive: true });
  // Old frame copies would otherwise mix with the current review set.
  for (const file of readdirSync(options.outDir)) {
    if (file.startsWith("frame-")) rmSync(resolve(options.outDir, file), { force: true });
  }

  const spec = VideoSpecSchema.parse(JSON.parse(readFileSync(specPath, "utf8")));
  const compiled = compileSpec(spec);
  if (!compiled.ok) throw new Error(`spec does not compile: ${specPath}`);
  const timeline = compiled.timeline;
  const theme = getTheme(timeline.themeId);
  const mobileWidth = timeline.width > timeline.height ? LANDSCAPE_WIDTH : PORTRAIT_WIDTH;
  const mobileHeight = Math.round((timeline.height * mobileWidth) / timeline.width);
  const captionFontPx = theme.typography.roles.caption.size * contentScale(mobileWidth, mobileHeight);
  const mobileCaption = captionRect(theme, mobileWidth, mobileHeight);
  const mobileSafe = safeAreaRect(theme, mobileWidth, mobileHeight);

  const evidence: ReviewFrameEvidence[] = [];
  for (const frame of frames) {
    const tag = `frame-${String(frame).padStart(3, "0")}`;
    const still = resolve(options.outDir, `${tag}-spec.png`);
    const mp4 = resolve(options.outDir, `${tag}-mp4.png`);
    const mobile = resolve(options.outDir, `${tag}-mobile.png`);
    renderStill(specPath, frame, still);
    ffmpeg(["-i", filmPath, "-vf", `select=eq(n\\,${frame})`, "-vframes", "1", mp4]);
    if (!existsSync(mp4)) throw new Error(`could not extract frame ${frame} from ${filmPath}`);
    ffmpeg(["-i", mp4, "-vf", `scale=${mobileWidth}:-2:flags=lanczos`, mobile]);
    const caption = timeline.captions.find((event) => frame >= event.range.start && frame < event.range.end)?.text ?? null;
    const rel = (file: string) => relative(ROOT, file).replace(/\\/g, "/");
    evidence.push({
      frame,
      second: Math.round((frame / timeline.fps) * 100) / 100,
      still: rel(still),
      mp4: rel(mp4),
      mobile: rel(mobile),
      diff: pixelDiff(mp4, still, timeline.width, timeline.height),
      ssim: frameSsim(mp4, still),
      caption,
      captionFontPx375: Math.round(captionFontPx * 10) / 10,
    });
  }

  const filmSha256 = createHash("sha256").update(readFileSync(filmPath)).digest("hex");
  const result: ReviewEvidence = {
    work,
    id: WORKS[work].id,
    spec: options.specPath,
    film: options.filmPath,
    filmSha256,
    reviewedAt: new Date().toISOString(),
    output: {
      width: timeline.width,
      height: timeline.height,
      fps: timeline.fps,
      frames: timeline.durationInFrames,
      seconds: timeline.durationInFrames / timeline.fps,
    },
    mobile: {
      width: mobileWidth,
      height: mobileHeight,
      captionFontPx: Math.round(captionFontPx * 10) / 10,
      captionBox: mobileCaption,
      safeArea: mobileSafe,
    },
    frames: evidence,
  };
  writeFileSync(resolve(options.outDir, "review-evidence.json"), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  return result;
}

function main(): void {
  const requested = (process.argv[2] ?? "") as ReviewWork | "";
  const works: ReviewWork[] = requested ? [requested] : ["product", "technical", "brand"];
  for (const work of works) {
    const config = WORKS[work];
    const evidence = extractReviewFrames({
      work,
      specPath: config.spec,
      filmPath: config.film,
      outDir: resolve(ROOT, `docs/studio/motion-design/${work}/review-frames`),
    });
    console.log(
      `[review:${work}] ${evidence.frames.length} frames from ${evidence.film} · caption ${evidence.mobile.captionFontPx}px at ${evidence.mobile.width}w`,
    );
    for (const frame of evidence.frames) {
      console.log(
        `  f${frame.frame} (${frame.second}s) mp4-vs-spec SSIM ${frame.ssim.toFixed(4)} · raw mean ${frame.diff.mean.toFixed(2)} · caption ${frame.caption ? `"${frame.caption}"` : "none"}`,
      );
    }
  }
}

const invokedDirectly = process.argv[1] ? /motion-review\.(ts|js)$/.test(process.argv[1].replace(/\\/g, "/")) : false;
if (invokedDirectly) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exit(1);
  }
}
