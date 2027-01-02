# TechShort Studio Mobile APK（TechShort Engine + PM Node AAR）

更新：2027-01-02 · 版本：`3.0.0-mobile.1`（debug 签名开发版）

本仓库现在提供一个可离线运行的 Android APK：在 APK 内运行 **TechShort Studio 离线 Web 版**（打包自同一套 Studio SPA / VideoSpec 编译器 / EditorCommand / Player 预览），并内嵌**真实官方 `hb-pm-node` Android AAR**，通过 PM Node 的 **Web Bridge** 与 Android 原生 JNI handler 同时提供：

- 完整 TechShort Studio 离线工作台：打开内置示例、预览、编辑、时间轴、Inspector、快照、另存、恢复草稿、离线持久化；
- 真实 PM Node 0.1.0 嵌入进程（`PmNode.start`）：本地 HTTP/MCP 节点，加载 41 条核心 TechShort Pack + 13 条 Android 扩展 Matter（共 54）；
- 36 个 Studio `kind: app` Matter 经 Android WebView 的 Studio Web Bridge 分派（与桌面 Programatter 流程一致，审批 UI 在 Studio WebView 中）；
- 13 个 Android 原生扩展 Matter 经 AAR Java/JNI handler 执行：
  - `android.deviceInfo` / `android.status`（原生只读状态）
  - `web.read` / `web.input` / `web.click`（`PmWebViewAction` 操作 Studio WebView DOM）
  - `app.setTitle`（`PmUiAction` 主线程更新原生标题栏，带原生审批弹窗）
  - `ui.annotate` / `ui.takeover` / `ui.clear` / `ui.tracking` / `ui.trackingState` / `ui.remoteAnnotate` / `ui.drawNext`（`PmAnnotationController` 原生覆盖层，z=10/20/30）
- **内嵌 AAR 修复**：原 2026-12-23 构建的 AAR 在 Android JNI `kind: app` 路径缺少 Web Bridge 回退，导致嵌入式节点无法分派 Studio 的 36 个 app action。本仓库在 `android/libs/hb-pm-node-android-0.1.0.aar` 中提供基于 `hb-pm-node` 0.1.0（upstream `1da1eee`）+ `android/patches/hb-pm-node-web-bridge-android.patch` 重新构建的 AAR（MIT），补丁只改 `src/matters/app.rs`：Android 路径优先在动作/审批由 Web Bridge session 注册时走 Web Bridge，否则走原生 AAR handler。

## 构建

环境：JDK 17（`JAVA_HOME` 或 `~/.local/opt/jdk-17`）、Android SDK（`platforms/android-35`、`build-tools/36.0.0`、NDK 仅重编 AAR 时需要）、Node ≥ 20、真实 `pm-node` 二进制（仓库已带 `tools/pm-node/pm-node-linux-x64.bin`）。

```bash
npm ci
npm run android:apk        # = android:web (Vite offline mobile build + combined pack + pm-node strict validate) + android/build.sh
```

产物：

```text
android/build/techshort-studio-mobile.apk   (~27.5 MB, debug-signed, debuggable)
```

`npm run android:apk` 会：

1. 用 `studio/vite.mobile.config.ts` 构建离线移动 Studio SPA 到 `android/assets/studio/`（使用 `studio/src/mobile/api.ts` 替代 HTTP server API，内嵌示例工程与素材目录）；
2. 把 `pm-pack/pack.yaml` 与 `android/mobile-pack-extension.yaml` 合并生成 `android/assets/pm-pack/pack.yaml`（54 matters），并用真实 `pm-node validate --strict` 校验；
3. `android/build.sh` 解包 `android/libs/hb-pm-node-android-0.1.0.aar` 的 `classes.jar` + `jni/<abi>/libpm_node.so` + `assets/pmnode/fonts/*`，用 `aapt2`/`javac`/`d8`/`zipalign`/`apksigner` 打包签名（无需 Gradle/网络）。

其它命令：

```bash
npm run android:test       # 离线移动 API 单测（4 tests）
npm run android:check      # 静态检查 APK：manifest/icon label/权限/assets/54 matters/AAR classes/JNI/apksigner（25 checks）
npm run android:acceptance # android:test + android:apk + android:check
npm run android:device-e2e # 真机/模拟器端到端（39 checks，需已安装 APK 且设备解锁）
```

## 安装与运行

调试 APK 使用本机 debug keystore 签名且 `android:debuggable="true"`（便于 `adb run-as` 读取本地节点 token 与 WebView DevTools；这不是上架发布签名版本）。小米/MIUI 等设备首次 `adb install` 可能弹出「USB安装提示」，需要设备端确认。

```bash
adb install -r android/build/techshort-studio-mobile.apk
adb shell am start -n com.techshort.studio/.MobileStudioActivity
```

启动后：

1. 原生标题栏显示 `TechShort Studio · PM:<port> · 状态 · 重载`；
2. 本地 loopback 静态服务器（`127.0.0.1:<webPort>`）提供离线 Studio；
3. 内嵌 PM Node AAR 在 `127.0.0.1:<nodePort>` 启动（随机 token 存于 app `SharedPreferences`），加载复制到 `files/pm-pack/pack.yaml` 的 54-matter Pack；
4. WebView 加载 `http://127.0.0.1:<webPort>/mobile.html?pmNode=...&pmToken=...&pmSiteId=techshort-android&pmPollWaitMs=5000`，Studio 自动连接 Web Bridge 并注册 36 个 app action；
5. 「状态」按钮显示节点 endpoint、token、Pack、已注册原生 actions、缺失 actions、audit/overlay 状态。

外部 PM Node 调用示例（宿主机通过 adb forward）：

```bash
# 端口与 token 可在 App「状态」弹窗查看；debug 版也可：
adb shell run-as com.techshort.studio cat shared_prefs/techshort_mobile.xml
adb forward tcp:18797 tcp:<nodePort>
TOKEN=tsm-...
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:18797/v1/health
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"apiVersion":"pm.exec/v1","matter":"studio.state","args":{}}' \
  http://127.0.0.1:18797/v1/execute
```

## 真机验收（当前设备，Android 16 / arm64）

`npm run android:device-e2e` 通过 Chrome DevTools Protocol 连接真实 WebView，并通过 `adb forward` 直接调用内嵌 PM Node AAR，验证 **39 checks PASS**：

- 内嵌 AAR 节点：`android.deviceInfo` / `android.status` / 13 原生 actions / `PmAnnotationController` z-order 10/20/30；
- Web Bridge：Studio 页面注册 36 app actions，`studio.capabilities`（41 matters / 40 commands）、`studio.state` 经 AAR → WebView 正常；
- `PmWebViewAction`：`web.read` 读取 Studio WebView 标题/文本；`web.click` 经原生审批点击 Studio 标签页；
- 离线 Studio：打开 `examples/rest-api.json`、Player 预览、`ai.focus`/`ai.annotate`/`ai.clear` DOM 覆盖层、plan→L1 WebView 审批→apply→undo、另存 localStorage、WebView 重载后重开、离线保存；
- 原生审批：`app.setTitle` 弹出 Android AlertDialog，允许后主线程更新标题栏；拒绝返回 `approval_denied` 且标题不变；
- 原生标注：`ui.annotate` 绘制，`ui.clear` 清除；
- 渲染边界：Render Center 如实显示 `NEEDS_SETUP`（APK 不含 Remotion/Chromium/FFmpeg），不伪造渲染。

证据（提交在仓库）：

- `docs/mobile/evidence/device-studio.png`
- `docs/mobile/evidence/device-native-approval.png`
- `docs/mobile/evidence/device-native-annotation.png`
- `docs/mobile/evidence/device-e2e.json`
- `docs/mobile/evidence/apk-check.json`

## 离线版能力与边界

| 能力 | APK 离线版 | 说明 |
|---|---|---|
| 打开/新建/复制/保存/另存/快照/恢复/崩溃恢复草稿 | PASS | 持久化在 WebView `localStorage`（quota 失败时保留内存态） |
| VideoSpec schema/compile/design lint | PASS | 共用仓库 TypeScript 编译器（打包进 WebView JS） |
| Player 预览与编辑事务（EditorCommand/Undo/Redo/绑定/SVG/时间轴） | PASS | 与桌面同一 Studio SPA/store；真机截图见 `device-studio.png` |
| 内置示例与素材 | PASS | 22 个 `examples/*.json` + `public/assets`（22 个 tracked 文件）打包进 APK |
| Programatter Pack + Web Bridge + L1/L2 审批 + AI 覆盖层 | PASS | 54 matters：36 Studio app（Web Bridge）+ 13 Android 原生（AAR）+ 5 shell（见下） |
| 5 条 shell 只读 Matter（`video.validate` 等） | 不可用于 APK 内 | 它们调用 `node_modules/.bin/tsx scripts/pm-node-adapter.ts`，Android 无 Node/tsx；调用会返回 PM Node `matter_failed`。桌面环境仍完整可用；APK 的离线等效能力在 Studio 前端/`/api/validate` 逻辑中 |
| Remotion/Chromium/FFmpeg 真实视频渲染、captureFrame、preview、verifyJob、缩略图 | 不可用于 APK 内 | `renderPreflight` 如实返回 `NEEDS_SETUP`；`submitJob/preview/thumbnails/verifyJob` 返回 `CAPABILITY_UNAVAILABLE`；渲染请用桌面 Studio server |
| 多标签页/多实例 Store 共享 | 不支持 | 本地单 WebView 实例；Programatter 记录/身份在 localStorage；disk hash 检测基于本地保存内容 |

## PM Node AAR 修复与可复现性

- AAR 位于 `android/libs/hb-pm-node-android-0.1.0.aar`（12 MB，含 arm64-v8a / armeabi-v7a / x86_64 JNI、Java facade、DejaVu 字体；MIT，许可 `android/libs/PM-NODE-LICENSE.txt`）。
- SHA-256：`db9771a79b676242637518492a93e8bf464ad817c9a559eafce2bf267abf4bc0`
- 补丁：`android/patches/hb-pm-node-web-bridge-android.patch`（基于 `hb-pm-node` `1da1eee` 的 `src/matters/app.rs`，约 75 行）。
- 重建 AAR（可选，需要 hb-pm-node 源码、Rust Android targets、NDK、JDK17）：

```bash
cd /path/to/hb-pm-node
git apply /path/to/TechShortStudio/android/patches/hb-pm-node-web-bridge-android.patch
scripts/build-android-aar.sh --output dist/hb-pm-node-android-0.1.0-web-bridge.aar
cp dist/hb-pm-node-android-0.1.0-web-bridge.aar /path/to/TechShortStudio/android/libs/hb-pm-node-android-0.1.0.aar
```

## 已知限制

- 这是 **debug 签名、debuggable** 的开发 APK；未做 release 混淆/上架签名/Play 审核配置。
- 移动数据使用 WebView `localStorage`，清除 App 数据会重置本地工程/身份/节点 token（内置示例不受影响）。
- 视频渲染不在 APK 内实现（没有嵌入 Chromium/FFmpeg/Node），移动端定位为离线编辑/预览/Programatter 协作端；桌面 Studio 仍是渲染主机。
- 真机 E2E 依赖一台已解锁、允许 USB 安装的 Android 设备；当前验证设备为 Xiaomi 23113RKC6C / Android 16 / arm64-v8a，未验证其他厂商 ROM 与 iOS。
- CI：`.github/workflows/ci.yml` 新增 `android-apk` job（`npm run android:acceptance`，上传 APK 与 `apk-check.json` 证据）；本地干净 checkout 已按 `npm ci` + `android:acceptance` 验证；PR #2 CI run `53253019985` **15/15 jobs success**（含 `android-apk`）。
- WebView 调试已开启（`WebView.setWebContentsDebuggingEnabled(true)`），生产发布前应关闭。
