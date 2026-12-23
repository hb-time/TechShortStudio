import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { createStudioServer, ensureDirs } from "./server";

const root = resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const portArg = args.indexOf("--port");
const positionalPort = args.find((arg) => /^\d+$/.test(arg));
const rawPort = portArg >= 0 ? args[portArg + 1] : (positionalPort ?? process.env.PORT ?? "4310");
const port = Number(rawPort);
if (!Number.isFinite(port) || port < 1 || port > 65535) {
  console.error("端口不合法；用法: npm run studio:web -- --port 4310");
  process.exit(2);
}

ensureDirs(root);

const distIndex = resolve(root, "studio/dist/index.html");
if (!existsSync(distIndex)) {
  console.log("Studio UI 尚未构建，运行 vite build…");
  const viteBin = resolve(root, "node_modules/vite/bin/vite.js");
  const build = spawnSync(
    process.execPath,
    [viteBin, "build", "--config", resolve(root, "studio/vite.config.ts")],
    { cwd: root, stdio: "inherit" },
  );
  if (build.status !== 0) {
    console.error("Studio UI 构建失败，请运行 `npm run studio:build` 查看完整输出。");
    process.exit(1);
  }
}

const handle = createStudioServer({ root, port, host: "127.0.0.1" });
await handle.ready;
console.log(`\nTechShort Studio 工作台已启动: ${handle.url}`);
console.log("仅绑定 127.0.0.1；按 Ctrl+C 停止。\n");

const shutdown = () => {
  void handle.close().then(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
