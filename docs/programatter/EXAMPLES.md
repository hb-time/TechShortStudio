# Examples

所有示例使用仓库根目录作为 cwd；`PM=tools/pm-node/pm-node-linux-x64.bin`。

## 1. 安装与启动

```bash
npm ci && npm run studio:build
PM_NODE_BRIDGE_TOKEN=pm-token npm run studio:web -- --port 4310 &
tools/pm-node/pm-node-linux-x64.bin serve --pack pm-pack --host 127.0.0.1 --port 8787 --token pm-token --core-url off --no-discover &
# open http://127.0.0.1:4310/?pmNode=http%3A%2F%2F127.0.0.1%3A8787&pmToken=pm-token
```

## 2. 发现能力

```bash
$PM run studio.capabilities --pack pm-pack --args '{}' --json
$PM run studio.listCommands --pack pm-pack --args '{"includeSchema":false,"limit":10}' --json
http POST http://127.0.0.1:8787/v1/execute Authorization:'Bearer pm-token' \
  apiVersion=pm.exec/v1 matter=studio.listResources args:='{"root":"pm://techshort/workspace","kind":"project"}'
```

## 3. 打开工程 + 查询资源（需 UI 审批）

```bash
# 触发审批弹窗，在 Studio UI 点击 Allow
$PM run studio.openProject --pack pm-pack --args '{"resource":"pm://techshort/projects/examples/rest-api.json"}' --json
$PM run studio.state --pack pm-pack --args '{}' --json
$PM run studio.describeResource --pack pm-pack --args '{"resource":"pm://techshort/projects/@current/scenes/hook/actions/hook-click"}' --json
```

## 4. 注意力定位

```bash
$PM run ai.tracking --pack pm-pack --args '{"enabled":true}' --json
$PM run ai.focus --pack pm-pack --args '{"resource":"pm://techshort/projects/@current/scenes/hook/actions/hook-click","label":"hook-click"}' --json
$PM run ai.annotate --pack pm-pack --args '{"status":"AI 检查","resource":"pm://techshort/projects/@current/scenes/hook","label":"Hook"}' --json
```

## 5. 规划 -> Diff -> 审批 -> 原子提交 -> Undo/Redo

```bash
PLAN=$($PM run studio.planCommands --pack pm-pack --args '{"commands":[{"type":"moveAction","sceneId":"pm://techshort/projects/@current/scenes/hook","actionId":"pm://techshort/projects/@current/scenes/hook/actions/hook-click","atFrame":20}]}' --json)
# 提取 output.data.planId 后：
$PM run studio.applyCommands --pack pm-pack --args '{"planId":"<planId>","expectedRevision":0}' --json
$PM run studio.undo --pack pm-pack --args '{"expectedRevision":1,"transaction":"pm://techshort/transactions/<tx>"}' --json
$PM run studio.redo --pack pm-pack --args '{"expectedRevision":2}' --json
```

## 6. 画面捕获、保存重开、预览与正式渲染

```bash
$PM run studio.captureFrame --pack pm-pack --args '{"frame":12,"revision":3}' --json
$PM run studio.saveProject --pack pm-pack --args '{"path":"studio/projects/rest-api-demo.json","expectedRevision":3}' --json
$PM run studio.render --pack pm-pack --args '{"project":"pm://techshort/projects/@current","request":{"mode":"video","outputPath":"out/rest-api-demo.mp4","from":0,"to":90,"crf":28,"loudnorm":true}}' --json
$PM run studio.waitForJob --pack pm-pack --args '{"resource":"pm://techshort/jobs/<jobId>","timeoutMs":180000}' --json
$PM run studio.verifyJob --pack pm-pack --args '{"resource":"pm://techshort/jobs/<jobId>"}' --json
```

## 7. MCP

```json
{
  "mcpServers": {
    "techshort": {
      "command": "/abs/path/TechShortStudio/tools/pm-node/pm-node-linux-x64.bin",
      "args": ["mcp", "--pack", "/abs/path/TechShortStudio/pm-pack"]
    }
  }
}
```
