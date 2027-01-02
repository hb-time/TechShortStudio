import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import type { MobileCatalog, MobileCatalogAsset } from "./src/mobile/catalog";

const studioDir = fileURLToPath(new URL(".", import.meta.url));
const engineRoot = resolve(studioDir, "..");
const examplesDir = resolve(engineRoot, "examples");
const publicDir = resolve(engineRoot, "public");
const outDir = resolve(engineRoot, "android/assets/studio");

function assetKind(path: string): MobileCatalogAsset["kind"] {
  const ext = extname(path).toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(ext)) return "image";
  if ([".mp3", ".wav", ".m4a", ".ogg"].includes(ext)) return "audio";
  if ([".mp4", ".webm"].includes(ext)) return "video";
  if ([".ttf", ".otf", ".woff2"].includes(ext)) return "font";
  if (ext === ".json" || ext === ".csv") return "data";
  if (ext === ".srt" || ext === ".vtt") return "caption";
  return "other";
}

function assetMime(path: string): string {
  const ext = extname(path).toLowerCase();
  const map: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".woff2": "font/woff2",
    ".json": "application/json",
    ".srt": "application/x-subrip",
    ".vtt": "text/vtt",
    ".csv": "text/csv",
  };
  return map[ext] ?? "application/octet-stream";
}

function walkFiles(dir: string, out: string[] = []): string[] {
  const entries = (() => {
    try {
      return readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
  })();
  for (const entry of entries) {
    const full = resolve(dir, String(entry.name));
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function buildMobileCatalog(): MobileCatalog {
  const examples: Record<string, unknown> = {};
  const exampleFiles = readdirSync(examplesDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort();
  for (const name of exampleFiles) {
    const full = resolve(examplesDir, name);
    examples[`examples/${name}`] = JSON.parse(readFileSync(full, "utf8")) as unknown;
  }
  const assets: MobileCatalogAsset[] = walkFiles(resolve(publicDir, "assets"))
    .map((full) => {
      const stat = statSync(full);
      const rel = relative(publicDir, full).replace(/\\/g, "/");
      return {
        path: rel,
        name: basename(full),
        kind: assetKind(full),
        bytes: stat.size,
        mtimeMs: stat.mtimeMs,
        mime: assetMime(full),
        meta: {},
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
  return { examples, assets };
}

function mobileCatalogPlugin(): Plugin {
  const virtualId = "virtual:techshort-mobile-catalog";
  const resolvedVirtualId = `\0${virtualId}`;
  return {
    name: "techshort-mobile-catalog",
    resolveId(source) {
      if (source === virtualId) return resolvedVirtualId;
      return null;
    },
    load(id) {
      if (id !== resolvedVirtualId) return null;
      return `export default ${JSON.stringify(buildMobileCatalog())};`;
    },
  };
}

function mobileApiAliasPlugin(): Plugin {
  const webApi = resolve(studioDir, "src/api.ts");
  const mobileApi = resolve(studioDir, "src/mobile/api.ts");
  return {
    name: "techshort-mobile-api-alias",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!importer || (source !== "./api" && source !== "../api")) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (resolved && resolved.id === webApi) return mobileApi;
      return null;
    },
  };
}

export default defineConfig({
  root: studioDir,
  plugins: [mobileApiAliasPlugin(), react(), mobileCatalogPlugin()],
  publicDir,
  server: {
    port: 5174,
    fs: { allow: [engineRoot] },
  },
  build: {
    outDir,
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 5000,
    target: "es2022",
    rollupOptions: {
      input: {
        mobile: resolve(studioDir, "mobile.html"),
        render: resolve(studioDir, "render.html"),
      },
    },
  },
});
