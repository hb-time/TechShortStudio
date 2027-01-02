import { createReadStream, existsSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, isAbsolute, relative, resolve } from "node:path";
import { compileSpec } from "../../src/compiler/compile";
import { lintDesign } from "../../src/compiler/designLint";
import { formatDiagnostics, type Diagnostic } from "../../src/schema/diagnostics";
import { VideoSpecSchema } from "../../src/schema/spec";
import { APP_NAME, APP_VERSION } from "../../src/version";
import { importedSvgElementData } from "../../src/svg/import";
import { derivePreviewSpec, type PreviewOptions } from "../../src/compiler/preview";
import { analyzeVideoFile } from "./avReport";
import { RenderQueue, type RenderRequest } from "./renderQueue";
import { runRenderPreflight } from "./renderPreflight";
import { checkProjectDisk, deleteRecord, ensureProjectIdentity, getProjectIdentity, getRecord, listRecords, putRecord, updateProjectIdentity } from "./programatter";
import { assertJsonSize, resolveInside, StudioError } from "./security";
import {
  assertSafeSvgBytes,
  audioWaveformAsync,
  clearRecovery,
  createProject,
  createSnapshot,
  duplicateProject,
  listProjects,
  listSnapshots,
  mimeFor,
  missingAssetsFor,
  openProject,
  readRecovery,
  resolveOutputAbsolute,
  restoreSnapshot,
  saveProject,
  saveUploadedAssetAsync,
  scanAssetsAsync,
  studioPaths,
  writeRecovery,
} from "./workspace";

export interface StudioServerOptions {
  root: string;
  port?: number;
  host?: string;
  staticDir?: string;
  queue?: RenderQueue;
  apiToken?: string;
  quiet?: boolean;
}

export interface StudioServerHandle {
  server: Server;
  queue: RenderQueue;
  port: number;
  url: string;
  ready: Promise<void>;
  close: () => Promise<void>;
}

const MEDIA_PREFIXES = ["out", "studio/exports", "studio/cache", "studio/renders", "public/assets"];

function isInsideDir(base: string, target: string): boolean {
  const rel = relative(base, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** Static files must stay inside their base directory, including after resolving symlinks. */
function safeStaticFile(base: string, target: string): boolean {
  if (!isInsideDir(base, target) || !existsSync(target)) return false;
  try {
    if (!statSync(target).isFile()) return false;
    return isInsideDir(realpathSync(base), realpathSync(target));
  } catch {
    return false;
  }
}

function contentType(path: string): string {
  if (path.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (path.endsWith(".css")) return "text/css; charset=utf-8";
  if (path.endsWith(".html")) return "text/html; charset=utf-8";
  if (path.endsWith(".map")) return "application/json";
  return mimeFor(extname(path));
}

function readBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new StudioError(413, "BODY_TOO_LARGE", `请求体超过 ${Math.round(maxBytes / 1024)} KB 限制`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks)));
    req.on("error", (error) => reject(error));
  });
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const body = (await readBody(req, 5 * 1024 * 1024)).toString("utf8");
  assertJsonSize(body);
  if (body.trim() === "") return {};
  try {
    const parsed = JSON.parse(body) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("root must be an object");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    throw new StudioError(400, "JSON_PARSE", `请求体不是合法 JSON 对象: ${(error as Error).message}`);
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function serveFileWithRange(
  req: IncomingMessage,
  res: ServerResponse,
  absPath: string,
  type: string,
): void {
  const stat = statSync(absPath);
  const range = req.headers.range;
  const headers: Record<string, string> = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (absPath.toLowerCase().endsWith(".svg")) {
    headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'";
  }
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      res.end();
      return;
    }
    const start = match[1] === "" ? Math.max(0, stat.size - Number(match[2])) : Number(match[1]);
    const end = match[1] !== "" && match[2] !== "" ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      res.end();
      return;
    }
    headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
    headers["Content-Length"] = String(end - start + 1);
    res.writeHead(206, headers);
    createReadStream(absPath, { start, end }).pipe(res);
    return;
  }
  headers["Content-Length"] = String(stat.size);
  res.writeHead(200, headers);
  createReadStream(absPath).pipe(res);
}

function zodDiagnostics(error: { issues: { message: string; path: PropertyKey[] }[] }): Diagnostic[] {
  return error.issues.map((issue) => ({
    severity: "error" as const,
    code: "SCHEMA",
    message: issue.message,
    path: issue.path.map(String).join(".") || "(root)",
  }));
}

export function createStudioServer(options: StudioServerOptions): StudioServerHandle {
  const root = resolve(options.root);
  const paths = studioPaths(root);
  const staticDir = options.staticDir ?? resolve(root, "studio/dist");
  const apiToken = options.apiToken ?? "techshort-studio";
  const queue = options.queue ?? new RenderQueue(root, { maxConcurrent: 1 });
  let boundPort = options.port ?? 4310;
  const host = options.host ?? "127.0.0.1";
  const sseClients = new Set<{ res: ServerResponse; cleanup: () => void }>();
  const log = (message: string) => {
    if (!options.quiet) console.log(message);
  };

  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? `127.0.0.1:${boundPort}`}`);
    const path = url.pathname;
    const method = req.method ?? "GET";

    // ---- API ----
    if (path.startsWith("/api/")) {
      const token = req.headers["x-techshort-studio"];
      const queryToken = path === "/api/media/file" || path === "/api/render/events" ? url.searchParams.get("token") : null;
      if (token !== apiToken && queryToken !== apiToken) {
        throw new StudioError(403, "FORBIDDEN", "缺少 Studio 请求头或令牌不符");
      }
      const origin = req.headers.origin;
      if (
        origin &&
        origin !== `http://127.0.0.1:${boundPort}` &&
        origin !== `http://localhost:${boundPort}`
      ) {
        throw new StudioError(403, "FORBIDDEN_ORIGIN", `不允许的 Origin: ${origin}`);
      }

      if (path === "/api/health" && method === "GET") {
        return sendJson(res, 200, {
          ok: true,
          name: APP_NAME,
          version: APP_VERSION,
          root,
          staticReady: existsSync(resolve(staticDir, "index.html")),
        });
      }
      if (path === "/api/projects" && method === "GET") {
        return sendJson(res, 200, { projects: listProjects(root) });
      }
      if (path === "/api/projects/open" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.path !== "string") throw new StudioError(400, "VALIDATION", "缺少 path");
        return sendJson(res, 200, openProject(root, body.path));
      }
      if (path === "/api/projects/save" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.path !== "string") throw new StudioError(400, "VALIDATION", "缺少 path");
        const result = saveProject(root, {
          path: body.path,
          spec: body.spec,
          confirmOverwriteExamples: body.confirmOverwriteExamples === true,
          note: typeof body.note === "string" ? body.note : undefined,
        });
        return sendJson(res, 200, { ...result, snapshots: listSnapshots(root, result.normalizedSpec.id) });
      }
      if (path === "/api/projects/create" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.id !== "string" || typeof body.template !== "string") {
          throw new StudioError(400, "VALIDATION", "需要 id 与 template");
        }
        const result = createProject(root, {
          id: body.id,
          template: body.template,
          topic: typeof body.topic === "string" ? body.topic : undefined,
          themeId: typeof body.themeId === "string" ? body.themeId : undefined,
        });
        return sendJson(res, 200, {
          ...result,
          projects: listProjects(root),
        });
      }
      if (path === "/api/projects/duplicate" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.from !== "string" || typeof body.newId !== "string") {
          throw new StudioError(400, "VALIDATION", "需要 from 与 newId");
        }
        const result = duplicateProject(root, { from: body.from, newId: body.newId });
        return sendJson(res, 200, { ...result, projects: listProjects(root) });
      }
      if (path === "/api/projects/snapshots" && method === "GET") {
        const id = url.searchParams.get("id") ?? "";
        return sendJson(res, 200, { snapshots: listSnapshots(root, id) });
      }
      if (path === "/api/projects/snapshot" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.id !== "string") throw new StudioError(400, "VALIDATION", "需要 id");
        return sendJson(res, 200, createSnapshot(root, body.id, body.spec));
      }
      if (path === "/api/projects/restore" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.id !== "string" || typeof body.file !== "string") {
          throw new StudioError(400, "VALIDATION", "需要 id 与 file");
        }
        const restored = restoreSnapshot(root, body.id, body.file);
        return sendJson(res, 200, { ...restored, opened: openProject(root, restored.path) });
      }
      if (path === "/api/recovery" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.id !== "string") throw new StudioError(400, "VALIDATION", "需要 id");
        return sendJson(res, 200, writeRecovery(root, body.id, body.spec));
      }
      if (path === "/api/recovery" && method === "GET") {
        const id = url.searchParams.get("id") ?? "";
        return sendJson(res, 200, { recovery: readRecovery(root, id) });
      }
      if (path === "/api/recovery" && method === "DELETE") {
        const id = url.searchParams.get("id") ?? "";
        clearRecovery(root, id);
        return sendJson(res, 200, { ok: true });
      }
      if (path === "/api/pm-bridge/config" && method === "GET") {
        const urlValue = process.env.PM_NODE_BRIDGE_URL ?? "";
        return sendJson(res, 200, {
          enabled: Boolean(urlValue),
          url: urlValue,
          token: process.env.PM_NODE_BRIDGE_TOKEN ?? "",
          siteId: process.env.PM_NODE_BRIDGE_SITE_ID ?? "techshort-studio",
          pollWaitMs: Number(process.env.PM_NODE_BRIDGE_POLL_MS ?? 15000),
        });
      }
      if (path === "/api/pg/projects/ensure" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.path !== "string") throw new StudioError(400, "VALIDATION", "需要 path");
        return sendJson(res, 200, { identity: ensureProjectIdentity(root, body.path) });
      }
      if (path === "/api/pg/projects/update" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.uid !== "string") throw new StudioError(400, "VALIDATION", "需要 uid");
        return sendJson(res, 200, {
          identity: updateProjectIdentity(root, body.uid, {
            path: typeof body.path === "string" ? body.path : undefined,
            revision: typeof body.revision === "number" ? body.revision : undefined,
            savedRevision: typeof body.savedRevision === "number" ? body.savedRevision : undefined,
            diskHash: typeof body.diskHash === "string" ? body.diskHash : undefined,
            recomputeHash: body.recomputeHash === true,
          }),
        });
      }
      if (path === "/api/pg/projects/check" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.uid !== "string") throw new StudioError(400, "VALIDATION", "需要 uid");
        return sendJson(res, 200, checkProjectDisk(root, body.uid));
      }
      if (path === "/api/pg/projects/lookup" && method === "POST") {
        const body = await readJson(req);
        return sendJson(res, 200, {
          identity: getProjectIdentity(root, {
            uid: typeof body.uid === "string" ? body.uid : undefined,
            path: typeof body.path === "string" ? body.path : undefined,
          }),
        });
      }
      if (path === "/api/pg/records/get" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.collection !== "string" || typeof body.id !== "string") throw new StudioError(400, "VALIDATION", "需要 collection 与 id");
        return sendJson(res, 200, { record: getRecord(root, body.collection, body.id) });
      }
      if (path === "/api/pg/records/put" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.collection !== "string" || typeof body.id !== "string") throw new StudioError(400, "VALIDATION", "需要 collection 与 id");
        putRecord(root, body.collection, body.id, body.value, typeof body.ttlMs === "number" ? body.ttlMs : undefined);
        return sendJson(res, 200, { ok: true });
      }
      if (path === "/api/pg/records/delete" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.collection !== "string" || typeof body.id !== "string") throw new StudioError(400, "VALIDATION", "需要 collection 与 id");
        deleteRecord(root, body.collection, body.id);
        return sendJson(res, 200, { ok: true });
      }
      if (path === "/api/pg/records/list" && method === "POST") {
        const body = await readJson(req);
        if (typeof body.collection !== "string") throw new StudioError(400, "VALIDATION", "需要 collection");
        return sendJson(res, 200, { records: listRecords(root, body.collection) });
      }
      if (path === "/api/validate" && method === "POST") {
        const body = await readJson(req);
        const parsed = VideoSpecSchema.safeParse(body.spec);
        const compiled = compileSpec(body.spec);
        const lint = lintDesign(body.spec);
        const timeline = compiled.ok ? compiled.timeline : null;
        return sendJson(res, 200, {
          schemaDiagnostics: parsed.success ? [] : zodDiagnostics(parsed.error),
          compileDiagnostics: compiled.ok ? [] : compiled.diagnostics,
          lint,
          timeline: timeline
            ? {
                durationInFrames: timeline.durationInFrames,
                fps: timeline.fps,
                width: timeline.width,
                height: timeline.height,
                scenes: timeline.scenes.length,
                captions: timeline.captions.length,
                audio: timeline.audio.length,
                stats: timeline.stats,
              }
            : null,
          missingAssets: parsed.success && compiled.ok ? missingAssetsFor(root, parsed.data) : [],
        });
      }
      if (path === "/api/assets" && method === "GET") {
        return sendJson(res, 200, await scanAssetsAsync(root));
      }
      if (path === "/api/assets/upload" && method === "POST") {
        const name = url.searchParams.get("name") ?? "";
        const overwrite = url.searchParams.get("overwrite") === "1";
        const bytes = await readBody(req, 20 * 1024 * 1024 + 1);
        // Validate SVG before writing so a rejected upload never leaves a file behind.
        let svgImport = null;
        if (name.toLowerCase().endsWith(".svg")) {
          assertSafeSvgBytes(bytes);
          try {
            svgImport = importedSvgElementData(bytes.toString("utf8"));
          } catch (error) {
            throw new StudioError(422, "SVG_IMPORT", `SVG 可上传但无法解析为可编辑节点：${error instanceof Error ? error.message : String(error)}`);
          }
        }
        const asset = await saveUploadedAssetAsync(root, { name, bytes, overwrite });
        return sendJson(res, 200, { asset, svgImport, ...(await scanAssetsAsync(root)) });
      }
      if (path === "/api/audio/waveform" && method === "GET") {
        const assetPath = url.searchParams.get("path") ?? "";
        const bins = Math.min(2000, Math.max(40, Number(url.searchParams.get("bins") ?? 320)));
        return sendJson(res, 200, { peaks: await audioWaveformAsync(root, assetPath, bins) });
      }
      if (path === "/api/media/file" && method === "GET") {
        const file = url.searchParams.get("path") ?? "";
        const abs = resolveInside({ root, input: file, allowedPrefixes: MEDIA_PREFIXES, mustExist: true });
        return serveFileWithRange(req, res, abs, contentType(abs));
      }
      if (path === "/api/render/preflight" && (method === "GET" || method === "POST")) {
        let spec: unknown;
        if (method === "POST") {
          const body = await readJson(req);
          spec = body?.spec;
        }
        return sendJson(res, 200, { preflight: await runRenderPreflight({ root, spec }) });
      }
      if (path === "/api/render/events" && method === "GET") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Content-Type-Options": "nosniff",
        });
        const writeEvent = (jobs: unknown, assets: unknown) => {
          if (res.writableEnded) return;
          res.write(`event: jobs\ndata: ${JSON.stringify({ jobs, assets })}\n\n`);
        };
        writeEvent(queue.list(), queue.assetStoreStatus());
        const unsubscribe = queue.subscribe((jobs, assets) => writeEvent(jobs, assets));
        const heartbeat = setInterval(() => {
          if (!res.writableEnded) res.write(": keepalive\n\n");
        }, 15_000);
        heartbeat.unref?.();
        let cleaned = false;
        const client = {
          res,
          cleanup: () => {
            if (cleaned) return;
            cleaned = true;
            clearInterval(heartbeat);
            unsubscribe();
            sseClients.delete(client);
            if (!res.writableEnded) res.end();
          },
        };
        sseClients.add(client);
        req.on("close", client.cleanup);
        return;
      }
      if (path === "/api/render/cache" && method === "GET") {
        return sendJson(res, 200, { assets: queue.assetStoreStatus() });
      }
      if (path === "/api/render/cache/reclaim" && method === "POST") {
        const body = await readJson(req);
        if (body.pruneHistory === true) {
          const cleared = queue.clearFinishedHistory();
          return sendJson(res, 200, { ...cleared, assets: queue.assetStoreStatus(), jobs: queue.list() });
        }
        const gc = queue.reclaimAssets();
        return sendJson(res, 200, { removedJobs: 0, gc, assets: queue.assetStoreStatus(), jobs: queue.list() });
      }
      if (path === "/api/render/preview" && method === "POST") {
        const body = await readJson(req);
        const rawOptions = (body.options ?? {}) as Record<string, unknown>;
        const options: PreviewOptions = {};
        if (rawOptions.durationFrames !== undefined) {
          if (typeof rawOptions.durationFrames !== "number") throw new StudioError(400, "VALIDATION", "durationFrames 必须是数字");
          options.durationFrames = rawOptions.durationFrames;
        }
        if (rawOptions.width !== undefined || rawOptions.height !== undefined) {
          if (typeof rawOptions.width !== "number" || typeof rawOptions.height !== "number") {
            throw new StudioError(400, "VALIDATION", "width/height 必须是数字");
          }
          options.width = rawOptions.width;
          options.height = rawOptions.height;
        }
        if (rawOptions.mute !== undefined) options.mute = rawOptions.mute === true;
        if (rawOptions.hideCaptions !== undefined) options.hideCaptions = rawOptions.hideCaptions === true;
        const parsedSpec = VideoSpecSchema.safeParse(body.spec);
        if (!parsedSpec.success) throw new StudioError(422, "SCHEMA_INVALID", "spec 未通过 schema 校验");
        const derived = derivePreviewSpec(parsedSpec.data, options);
        if (!derived.ok) throw new StudioError(422, derived.code, derived.error);
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        const projectPath = `studio/exports/previews/${derived.spec.id}-${stamp}.json`;
        saveProject(root, { path: projectPath, spec: derived.spec });
        const outputPath =
          typeof body.outputPath === "string" && body.outputPath.trim().length > 0
            ? body.outputPath.trim()
            : `out/previews/${derived.spec.id}-${stamp}.mp4`;
        const job = queue.submit(derived.spec, {
          mode: "video",
          outputPath,
          from: 0,
          to: derived.durationFrames,
          crf: typeof body.crf === "number" ? body.crf : 20,
          concurrency: typeof body.concurrency === "number" ? body.concurrency : 2,
          scale: 1,
          loudnorm: options.mute ? false : body.loudnorm !== false,
        });
        return sendJson(res, 200, {
          preview: {
            spec: derived.spec,
            notes: derived.notes,
            durationFrames: derived.durationFrames,
            projectPath,
            outputPath,
          },
          job,
        });
      }
      if (path === "/api/render/jobs" && method === "GET") {
        return sendJson(res, 200, { jobs: queue.list(), assets: queue.assetStoreStatus() });
      }
      if (path === "/api/render/jobs" && method === "POST") {
        const body = await readJson(req);
        const request = (body.request ?? {}) as RenderRequest;
        if (!request || typeof request !== "object" || typeof request.outputPath !== "string") {
          throw new StudioError(400, "VALIDATION", "缺少 request.outputPath");
        }
        const job = queue.submit(body.spec, request);
        return sendJson(res, 200, { job });
      }
      const jobMatch = /^\/api\/render\/jobs\/([A-Za-z0-9_]+)(\/cancel|\/retry|\/verify)?$/.exec(path);
      if (jobMatch) {
        const id = jobMatch[1] as string;
        if (!jobMatch[2] && method === "GET") {
          const job = queue.get(id);
          if (!job) throw new StudioError(404, "JOB_NOT_FOUND", `任务不存在: ${id}`);
          return sendJson(res, 200, { job });
        }
        if (jobMatch[2] === "/cancel" && method === "POST") {
          return sendJson(res, 200, { job: queue.cancel(id) });
        }
        if (jobMatch[2] === "/retry" && method === "POST") {
          return sendJson(res, 200, { job: queue.retry(id) });
        }
        if (jobMatch[2] === "/verify" && method === "POST") {
          const job = queue.get(id);
          if (!job) throw new StudioError(404, "JOB_NOT_FOUND", `任务不存在: ${id}`);
          if (job.status !== "done" || job.request.mode !== "video") {
            throw new StudioError(409, "JOB_NOT_DONE", "只有已完成的视频任务可以生成验证报告");
          }
          const storedSpec = queue.getStoredSpec(id);
          if (storedSpec === undefined) throw new StudioError(410, "JOB_SPEC_GONE", "该任务的历史输入已不存在");
          const abs = resolveOutputAbsolute(root, job.request.outputPath);
          const report = await analyzeVideoFile(abs, storedSpec, {
            assetRoot: root,
            scale: job.request.scale ?? 1,
            ...(typeof job.metadata?.width === "number" ? { expectedWidth: job.metadata.width } : {}),
            ...(typeof job.metadata?.height === "number" ? { expectedHeight: job.metadata.height } : {}),
            ...(job.request.mode === "video" && job.request.to !== undefined ? { range: { from: job.request.from ?? 0, to: job.request.to } } : {}),
          });
          return sendJson(res, 200, { report });
        }
      }
      if (path === "/api/thumbnails" && method === "POST") {
        const body = await readJson(req);
        const parsed = VideoSpecSchema.safeParse(body.spec);
        if (!parsed.success) throw new StudioError(422, "SCHEMA_INVALID", "spec 未通过 schema 校验");
        const frames = Array.isArray(body.frames) ? body.frames.filter((f): f is number => Number.isInteger(f)) : [];
        if (frames.length === 0 || frames.length > 12) throw new StudioError(400, "FRAMES", "frames 需要 1–12 个整数");
        const thumbs: { frame: number; path: string; url: string }[] = [];
        for (const frame of frames) {
          const file = await queue.renderThumbnail(parsed.data, frame);
          const rel = file.replace(/\\/g, "/").split("/studio/cache/")[1];
          const relPath = `studio/cache/${rel}`;
          thumbs.push({ frame, path: relPath, url: mediaTokenUrl(relPath, apiToken) });
        }
        return sendJson(res, 200, { thumbs });
      }
      throw new StudioError(404, "API_NOT_FOUND", `未知接口: ${method} ${path}`);
    }

    // ---- Static (Studio UI + public assets) ----
    if (method !== "GET" && method !== "HEAD") {
      throw new StudioError(405, "METHOD_NOT_ALLOWED", "只支持 GET");
    }
    let rel: string;
    try {
      rel = decodeURIComponent(path).replace(/^\/+/, "");
    } catch {
      throw new StudioError(400, "PATH_INVALID", "URL 路径编码非法");
    }
    if (rel.includes("\0")) throw new StudioError(400, "PATH_INVALID", "URL 路径包含非法字符");
    const candidates: string[] = [];
    if (rel.startsWith("assets/")) {
      candidates.push(resolve(paths.publicDir, rel));
    }
    candidates.push(resolve(staticDir, rel === "" ? "index.html" : rel));
    if (!rel.startsWith("assets/")) {
      candidates.push(resolve(paths.publicDir, rel));
    }
    for (const candidate of candidates) {
      const base = isInsideDir(staticDir, candidate) ? staticDir : paths.publicDir;
      if (safeStaticFile(base, candidate)) {
        return serveFileWithRange(req, res, candidate, contentType(candidate));
      }
    }
    if (path.startsWith("/assets/")) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("asset not found");
      return;
    }
    const index = resolve(staticDir, "index.html");
    if (existsSync(index)) {
      return serveFileWithRange(req, res, index, "text/html; charset=utf-8");
    }
    res.writeHead(503, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      "<h1>Studio UI 尚未构建</h1><p>请运行 <code>npm run studio:build</code> 后重试，或直接运行 <code>npm run studio:web</code>（会自动构建）。</p>",
    );
  };

  const server = createServer((req, res) => {
    handler(req, res).catch((error: unknown) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (error instanceof StudioError) {
        sendJson(res, error.status, { error: { code: error.code, message: error.message } });
      } else {
        const message = error instanceof Error ? error.message : String(error);
        log(`[studio] 500 ${methodSafe(req)} ${req.url}: ${message}`);
        sendJson(res, 500, { error: { code: "INTERNAL", message } });
      }
    });
  });

  const promise = new Promise<void>((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 4310, host, () => {
      const address = server.address();
      boundPort = typeof address === "object" && address ? address.port : boundPort;
      resolveListen();
    });
  });

  // start listening synchronously enough for callers that await `ready`
  void promise;

  const handle: StudioServerHandle = {
    server,
    queue,
    get port() {
      return boundPort;
    },
    get url() {
      return `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${boundPort}`;
    },
    ready: promise,
    close: () =>
      new Promise<void>((resolveClose) => {
        queue.shutdown();
        for (const client of [...sseClients]) client.cleanup();
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(forceTimer);
          resolveClose();
        };
        const forceTimer = setTimeout(() => {
          server.closeAllConnections?.();
          done();
        }, 250);
        forceTimer.unref?.();
        server.close(() => done());
        server.closeIdleConnections?.();
      }),
  };
  return handle;
}

function methodSafe(req: IncomingMessage): string {
  return req.method ?? "?";
}

export function ensureDirs(root: string): void {
  const paths = studioPaths(root);
  for (const dir of [paths.projectsDir, paths.snapshotsDir, paths.recoveryDir, paths.rendersDir, paths.thumbsDir, paths.exportsDir]) {
    mkdirSync(dir, { recursive: true });
  }
}

export function mediaTokenUrl(path: string, token = "techshort-studio"): string {
  return `/api/media/file?path=${encodeURIComponent(path)}&token=${encodeURIComponent(token)}`;
}

export function readSpecJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

export { formatDiagnostics };
