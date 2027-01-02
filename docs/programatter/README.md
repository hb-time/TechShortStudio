# TechShort Programatter Pack v1

TechShort Studio 的 Programatter 化接口：AI Agent 可通过真实 PM Node 发现能力、读取/描述 `pm://techshort/` 资源、规划 Diff、经 Studio UI 审批后原子编辑、观察实时界面与渲染队列、捕获真实静帧并验证成片。

- Pack：`pm-pack/pack.yaml`（41 Matter = 36 app + 5 shell）
- 统一命令注册表：`src/programatter/commands.ts`（40 个 EditorCommand 类型）
- 资源解析：`src/programatter/resources.ts`
- 权限/审批：`src/programatter/policy.ts` + Studio 授权弹窗
- 浏览器桥接/注意力：`studio/src/pmNode/` + 官方 PM Node Web Bridge/Overlay 协议兼容客户端
- 持久化状态：`studio/programatter/state.json`（identity/plan/transaction/idempotency/report/snapshot 记录，运行时忽略）
- PM Node 运行二进制：`tools/pm-node/pm-node-linux-x64.bin`（官方 `hb-pm-node` 0.1.0，MIT；可用 `PM_NODE_BIN` 覆盖）

## 快速开始

```bash
npm ci
npm run studio:build
# 终端 A：启动 Studio
npm run studio:web -- --port 4310
# 终端 B：启动真实 PM Node
tools/pm-node/pm-node-linux-x64.bin serve --pack pm-pack --host 127.0.0.1 --port 8787 --token pm-token --core-url off --no-discover
# 浏览器打开（通过 pmNode/pmToken query 连接桥接）
# http://127.0.0.1:4310/?pmNode=http%3A%2F%2F127.0.0.1%3A8787&pmToken=pm-token
# 或通过环境变量让 Studio server 下发配置：
# PM_NODE_BRIDGE_URL=http://127.0.0.1:8787 PM_NODE_BRIDGE_TOKEN=pm-token npm run studio:web
```

```bash
PM=tools/pm-node/pm-node-linux-x64.bin
$PM validate --pack pm-pack --strict
$PM list --pack pm-pack --json
$PM run studio.capabilities --pack pm-pack --args '{}' --json
$PM run studio.listCommands --pack pm-pack --args '{"includeSchema":true,"includeExamples":true,"limit":100}' --json
```

> 所有 `studio.*`/`ai.*` app Matter 需要 Studio UI 已打开并连接 Web Bridge；只读 shell Matter 可脱离 Studio 运行。
> 手动 1× 视听评审与 Safari/iOS 真机验证仍为 BLOCKED；详见 `docs/programatter/ACCEPTANCE.md`。

## 测试与验收脚本

```bash
npm run pm:build        # Studio Vite 生产构建
npm run pm:check        # PM Node strict validate + typecheck + lint + format
npm run pm:test         # Programatter 单测（12 tests）
npm run pm:contract     # 真实 PM Node validate/list/run + MCP stdio 18 checks
npm run pm:resources    # 资源解析/分页/别名测试
npm run pm:transactions # batch/diff 事务测试
npm run pm:permissions  # 分级/会话授权/审批绑定测试
npm run pm:perf         # 性能基线 → docs/programatter/perf.json
npm run pm:e2e          # 真实 PM Node + Studio + Chromium + RenderQueue + ffprobe（242 checks）
npm run pm:render       # 同 pm:e2e，重点验证真实 render/verify 闭环（含 90f MP4 证据）
npm run pm:acceptance   # pm:check + pm:test + pm:contract + pm:perf + pm:e2e
```

自动化证据在 `docs/programatter/contract.json`、`perf.json`、`e2e-summary.json`、`render-evidence.json`、`evidence-rest-90f.mp4` 与 5 张 E2E 截图。人工 1× 视听与 Safari/iOS 真机仍为 **BLOCKED**。

## 文档索引

- [ARCHITECTURE.md](./ARCHITECTURE.md) 分层与数据流
- [INSTALL.md](./INSTALL.md) 安装、启动、环境变量与故障处理
- [MATTERS.md](./MATTERS.md) 41 个 Matter 清单
- [COMMANDS.md](./COMMANDS.md) 40 个 EditorCommand 与动态风险
- [RESOURCES.md](./RESOURCES.md) `pm://` URI 规范与解析规则
- [PERMISSIONS.md](./PERMISSIONS.md) L0/L1/L2 与审批绑定
- [TRANSACTIONS.md](./TRANSACTIONS.md) Revision、Plan/Diff、幂等、Undo/Redo
- [EVENTS.md](./EVENTS.md) 事件类型、过滤、分页与 TTL
- [AI_ATTENTION.md](./AI_ATTENTION.md) 注意力标注参考
- [EXAMPLES.md](./EXAMPLES.md) 完整可复制流程
- [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) 错误码与定位
- [ACCEPTANCE.md](./ACCEPTANCE.md) 验收证据与剩余边界
