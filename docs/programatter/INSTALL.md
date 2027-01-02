# Install & Run

## 依赖

- Node.js >= 20，npm
- `npm ci`
- `ffmpeg` / `ffprobe` 7.x（PATH）
- Chromium（`STUDIO_CHROMIUM_PATH` / `STUDIO_BROWSER_EXECUTABLE`）
- PM Node：仓库内置 `tools/pm-node/pm-node-linux-x64.bin`（Linux x64 glibc 2.39+）；其他平台设置 `PM_NODE_BIN=/path/to/pm-node`

## 校验 Pack

```bash
PM=tools/pm-node/pm-node-linux-x64.bin
$PM validate --pack pm-pack --strict
$PM list --pack pm-pack --json
$PM describe studio.capabilities --pack pm-pack --json
```

## 本地真实运行

```bash
npm run studio:build
npm run studio:web -- --port 4310
# another terminal
tools/pm-node/pm-node-linux-x64.bin serve --pack pm-pack --host 127.0.0.1 --port 8787 --token pm-token --core-url off --no-discover
# open http://127.0.0.1:4310/?pmNode=http%3A%2F%2F127.0.0.1%3A8787&pmToken=pm-token
```

或通过环境变量让 Studio server 提供桥接配置（前端自动拉取 `/api/pm-bridge/config`）：

```bash
PM_NODE_BRIDGE_URL=http://127.0.0.1:8787 \
PM_NODE_BRIDGE_TOKEN=pm-token \
npm run studio:web -- --port 4310
```

## 外部调用入口

- CLI：`$PM run studio.state --pack pm-pack --args '{}' --json`
- HTTP：`POST http://127.0.0.1:8787/v1/execute`（`Authorization: Bearer pm-token`）
- MCP：`$PM mcp --pack pm-pack`（stdio；stdio 配置见 README）
- Web Bridge：Studio 页面长轮询 `/v1/web/bridge/*`；`kind: app` action 与审批经此路由
- PM Core：`pm-node serve --core-url ...`，OAuth/tunnel 由 PM Node 官方协议处理

## 测试命令

```bash
npm run pm:check        # pack strict validate + typecheck + lint + format
npm run pm:test         # registry/resources/policy/diff contract units
npm run pm:contract     # real PM Node validate/list/describe/shell listCommands
npm run pm:perf         # core perf baseline
npm run pm:e2e          # real PM Node + Studio UI + Chromium + RenderQueue + ffprobe E2E
npm run pm:acceptance   # all Programatter gates
```

## 安全

- 不把 token 写入 Pack；PM Node token 通过 `--token`/env 传入。
- Studio API token 仅本地默认 `techshort-studio`；生产/远端暴露请加反向代理和认证。
- `studio/programatter/` 与 `studio/projects/*` 运行时文件被 gitignore。
