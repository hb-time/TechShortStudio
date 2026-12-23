import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const studioDir = fileURLToPath(new URL(".", import.meta.url));
const engineRoot = resolve(studioDir, "..");

export default defineConfig({
  root: studioDir,
  plugins: [react()],
  publicDir: resolve(engineRoot, "public"),
  server: {
    port: 5173,
    fs: { allow: [engineRoot] },
  },
  build: {
    outDir: resolve(studioDir, "dist"),
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 4000,
    target: "es2022",
  },
});
