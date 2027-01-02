# TechShort Studio Mobile APK（TechShort Engine + PM Node AAR + 原生离线渲染）

更新：2027-01-02 · 版本：`3.0.0-mobile.2`（debug 签名开发版）

Android APK 现已补全离线 Studio 的全部能力：在 APK 内运行 **TechShort Studio 移动 Web 版**（共享同一套 Studio SPA / VideoSpec 编译器 / EditorCommand / StudioStore / Player 预览），内嵌**真实官方 `hb-pm-node` Android AAR**（54/54 Pack matters 均可执行），并提供**原生离线渲染、混音、素材不可变快照、缩略图、成片验证、上传下载与持久化**：

- 完整 Studio 离线工作台：打开内置 22 个示例、编辑、时间轴、Inspector、快照、另存、恢复草稿、素材上传 + SVG 可编辑导入、文件选择器、MediaStore 下载（导出 Markdown/SRT/验证报告）；
- 真实 PM Node 0.1.0 嵌入进程（`PmNode.start`）：本地 HTTP/MCP 节点，加载 41 条核心 TechShort Pack（其中 5 条桌面 shell Matter 在 Android combined Pack 中改写为 5 个 Web Bridge app action）+ 13 条 Android 扩展 Matter（共 54；桌面 `pm-pack/pack.yaml` 仍保持 36 app + 5 shell 不变）；
- 41 个 Studio Web Bridge app actions（36 核心 + `video.preflight`/`video.validate`/`video.designLint`/`video.avReport`/`studio.listCommands` 离线实现）与 13 个 AAR Java/JNI 原生 actions（`PmWebViewAction`、`PmUiAction`、`PmAnnotationController`、原生审批弹窗）；
- **原生离线渲染引擎**（不依赖 Remotion/Chromium/FFmpeg/Node）：
  - `render.html` 独立渲染 WebView 使用共享 `TechShortVideo` + `@remotion/player` Thumbnail 绘制精确帧（`studio/src/render/RenderHarness.tsx`）；
  - Android `PixelCopy` 从窗口表面捕获帧；输出大于屏幕时自动**分块渲染 + 原生 Canvas 拼接**（已验证 2160×3840 2× 缩放静帧/视频；带 16:9 横屏临时旋转与恢复）；
  - `MediaCodec`（`video/avc`）+ `MediaMuxer` 编码 H.264/yuv420p MP4；WebAudio `OfflineAudioContext` 离线混音（placement/sourceIn/volume/fade/ducking）并通过 `TechShortNative` 分块传给原生 `MediaCodec` AAC-LC 编码器（48 kHz 双声道）；无音频/静音预览自动不写音轨；
  - BS.1770 K-weighting 实测 + 400ms/100ms 门限响度归一化到 -15 LUFS / -1.5 dBFS 限幅（`studio/src/mobile/audio.ts`）；
  - 任务队列：提交/运行/进度/完成/失败/取消/重试、历史持久化、spec + **素材快照冻结**（`studio/renders/assets/<version>/`，SHA-256 manifest，重试校验并沿用原快照，`reclaimCache` 清理未引用版本）、`studio/preview` 独立预览工程、`studio/thumbnails` 场景缩略图缓存、`captureFrame`、`reclaimCache`；preflight 返回 `READY`（`android-webview-mediacodec` 渲染器）；
  - 成片验证 `studio.verifyJob` 与 `video.avReport`：真实读取 MP4（MediaExtractor 探针 + 视频帧计数 + SHA-256 + MediaCodec AAC 解码 PCM + BS.1770 响度/真峰值 + 事件模板互相关 A/V 同步），并按任务 scale/输出 metadata 校验分辨率（实测 9 项 checks 全 PASS；2× 2160×3840 输出 resolution PASS）；
  - 安全边界：Studio/render WebView 仅允许 `127.0.0.1:<webPort>` 同源导航，外部 http(s) 链接交系统浏览器，禁止 mixed content/多窗口；Manifest 仅保留 `INTERNET`，`network_security_config.xml` 禁止全局明文、只允许 loopback 明文；`scale` 后输出宽或高超过 3840 被拒绝；
  - 预检/拒绝顺序：上传 SVG 先校验后落盘，解析失败不留下文件；`TechShortNative.readFileBase64` 供重试校验快照 manifest。

## 构建

环境：JDK 17（`JAVA_HOME` 或 `~/.local/opt/jdk-17`）、Android SDK（`platforms/android-35`、`build-tools/36.0.0`、NDK 仅重编 AAR 时需要）、Node ≥ 20、真实 `pm-node` 二进制（仓库已带 `tools/pm-node/pm-node-linux-x64.bin`）。

```bash
npm ci
npm run android:acceptance # = android:test + android:apk + android:check
```

或分步：

```bash
npm run android:test       # 离线移动 API 单测（8 tests：含 native 文件桥、上传/SVG、渲染队列/取消/重试/预览/缩略图/缓存、素材快照/输出上限、sha256）
npm run android:apk        # = android:web (Vite mobile + render 双入口构建 + combined pack 严格校验) + android/build.sh
npm run android:check      # 静态检查 APK（34 checks：manifest/权限/网络配置/双入口 JS/54 全 app matters/原生渲染类/AAR 类/JNI/验签）
npm run android:device-e2e # 真机端到端（80 checks，需已安装 APK 且设备解锁）
```

产物：

```text
android/build/techshort-studio-mobile.apk   (~27.5 MB, debug-signed, debuggable)
```

`npm run android:apk` 会：

1. 用 `studio/vite.mobile.config.ts` 构建 `studio/mobile.html`（离线 Studio）与 `studio/render.html`（原生渲染页）双入口到 `android/assets/studio/`；
2. 把 `pm-pack/pack.yaml` 与 `android/mobile-pack-extension.yaml` 合并：将 5 条 Node shell Matter 改写为 app actions，再追加 13 条 Android 扩展，生成 54/54 全 app 的 `android/assets/pm-pack/pack.yaml` 并用真实 `pm-node validate --strict` 校验；
3. `android/build.sh` 解包 AAR 的 `classes.jar` + `jni/<abi>/libpm_node.so` + 字体，用 `aapt2`/`javac`/`d8`/`zipalign`/`apksigner` 打包签名（无 Gradle/网络）。

## 安装与运行

调试 APK 使用本机 debug keystore 签名且 `android:debuggable="true"`（便于 `adb run-as` 读取本地节点 token 与 WebView DevTools；这不是上架发布签名版本）。小米/MIUI 等设备首次 `adb install` 可能弹出「USB安装提示」，需要设备端确认。

```bash
adb install -r android/build/techshort-studio-mobile.apk
adb shell am start -n com.techshort.studio/.MobileStudioActivity
```

启动后：

1. 原生标题栏显示 `TechShort Studio · PM:<port> · 状态 · 重载`；
2. 本地 loopback 静态服务器（`127.0.0.1:<webPort>`）同时提供 APK 内资源、`/mobile-files/`（应用私有 `files/mobile-fs` 下的上传/输出/spec/PCM/素材快照，带 Range）与 `/assets/uploads/`；
3. 内嵌 PM Node AAR 在 `127.0.0.1:<nodePort>` 启动（随机 token 存于 app `SharedPreferences`），加载 54/54 app matters Pack；
4. WebView 加载离线 Studio 并注册 41 个 Web Bridge app actions；渲染页 WebView 使用 `TechShortRender` JS bridge 与 `TechShortNative` 文件/渲染 bridge；
5. 「状态」按钮显示节点 endpoint、token、Pack、已注册原生 actions、缺失 actions、audit/overlay 状态。

外部 PM Node 调用示例（宿主机通过 adb forward）：

```bash
adb forward tcp:18797 tcp:<nodePort>
TOKEN=tsm-...
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:18797/v1/health
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"apiVersion":"pm.exec/v1","matter":"studio.capabilities","args":{}}' \
  http://127.0.0.1:18797/v1/execute
```

## 真机验收（当前设备，Android 16 / arm64）

`npm run android:device-e2e` 通过 Chrome DevTools Protocol 连接真实 WebView，并通过 `adb forward` 直接调用内嵌 PM Node AAR，验证 **80 checks PASS**：

- 内嵌 AAR 节点：`android.deviceInfo`/`android.status`、13 原生 actions、`PmWebViewAction`、`PmUiAction`、`PmAnnotationController` z-order 10/20/30、原生审批允许/拒绝；
- Web Bridge：Studio 页面注册 **41** app actions，`studio.capabilities`（**54 matters / 40 commands**，54/54 app/available、0 shell），`studio.state` 经 AAR → WebView 正常；
- 5 个 shell 等效 Matter 离线执行：`video.preflight` READY、`video.validate`（1080 帧 rest-api，`@current` 按桌面语义拒绝）、`video.designLint`、`studio.listCommands`（40 命令、Schema/分页）；
- 离线 Studio：打开 rest-api、Player、`ai.focus`/`ai.annotate`/`ai.clear` 覆盖层、plan→L1 WebView 审批→apply→undo、另存本地项目、重载后重新打开并保留 revision、原生审批允许/拒绝、`web.read`/`web.click`、原生标注/清除；
- 渲染中心 preflight 显示 `READY`（Android WebView + PixelCopy + MediaCodec）；
- 真实静帧：`studio.captureFrame` 1080×1920 PNG、`scale=2` 2160×3840 分块拼接 PNG（校验 PNG IHDR）、16:9 1920×1080 横屏静帧；
- 真实缩略图：Storyboard UI 生成 7 张 1080×1920 PNG 通过 `/mobile-files/studio/cache/thumbs/` 加载；
- 真实视频：15 帧 1080×1920 H.264+AAC MP4（实测 MediaCodec 输出 + MP4 ftyp）→ `studio.verifyJob` 9 项 probe/codec/resolution/fps/frames/duration/audio/loudness/av_sync 全 PASS → `video.avReport`（job 资源 + 存储 spec）PASS；
- 预览：静音 360×640 6 帧 H.264 无音轨 MP4（独立预览工程 + 验证 + `video.avReport` PASS）；
- 取消：180 帧任务提交后经 WebView 审批取消 → `cancelled` 且无残留输出文件；
- 2× 缩放与验证：2160×3840 静帧 + 2 帧 H.264 分块拼接视频；`studio.verifyJob` 的 resolution check 按任务输出校验 `2160×3840` PASS；
- 素材快照：原生 `mobile-fs/studio/renders/assets/<version>/` 存在 `.snapshot-ok` manifest 标记，`TechShortNative.readFileBase64` 可读回有效 manifest（供重试校验）；
- 16:9 横屏：1920×1080 8 帧 H.264 视频临时旋转捕获并恢复界面；
- 文件能力：Android 文件选择器上传 SVG（写入 `mobile-fs/public/assets/uploads/` 并作为可编辑 SVG 元素导入、dirty=true、WebView 重载后仍存在）；Blob 下载经 MediaStore 保存到公共 `Download/TechShortStudio/`；
- 无 WebView console/page 错误（0）。

证据（提交在仓库）：

- `docs/mobile/evidence/device-studio.png`
- `docs/mobile/evidence/device-native-approval.png`
- `docs/mobile/evidence/device-native-annotation.png`
- `docs/mobile/evidence/device-render-thumbnails.png`
- `docs/mobile/evidence/device-e2e.json`（80 checks）
- `docs/mobile/evidence/apk-check.json`（34 checks）
- `docs/mobile/fixtures/upload-fixture.svg`

## 能力对照（APK 离线版）

| 能力 | APK 离线版 | 实现 / 说明 |
|---|---|---|
| 打开/新建/复制/保存/另存/快照/恢复/恢复草稿 | PASS | 项目 JSON 存 WebView localStorage，恢复草稿/身份/事务记录同；大文件（上传/输出/spec/音频 PCM）落应用私有 `files/mobile-fs` |
| VideoSpec schema/compile/design lint | PASS | 共用仓库 TypeScript 编译器，打包进 WebView JS |
| Player 预览与编辑事务（EditorCommand/Undo/Redo/绑定/SVG/时间轴/预设/Stagger/Retime） | PASS | 与桌面同一 Studio SPA/store |
| 素材上传 + SVG 可编辑导入 + 文件选择器 | PASS | `WebChromeClient.onShowFileChooser` → 系统文件选择器；`api.uploadAsset` 安全校验/元数据探测/SVG 解析；写入 native 文件并持久化，支持重载后读取 |
| 导出/下载（分镜 Markdown、SRT、验证报告 JSON 等） | PASS | `installMobileDownloadBridge` 拦截 `<a download>` Blob/data URL，base64 交 `TechShortNative.saveDownload` 经 MediaStore 保存到 `Download/TechShortStudio/` |
| 内置示例与素材 / 波形 | PASS | 22 个 `examples/*.json` + `public/assets` 打包；波形用 WebAudio 解码并归一化 |
| PM Node Pack + Web Bridge + L1/L2 审批 + AI 覆盖层 | PASS | 54/54 Android Pack matters 可用：41 Web Bridge app（36 核心 + 5 离线等效 shell）+ 13 AAR 原生 |
| `video.preflight` / `video.validate` / `video.designLint` / `studio.listCommands` | PASS | 改写为 Web Bridge app actions，复用 WebView 共享 TS 编译器/设计检查/命令注册表，语义与桌面 shell adapter 对齐 |
| `video.avReport` | PASS | 对 job/file 输出执行原生 probe + AAC 解码 + 响度/同步分析（新 Android Pack 改写为 app action） |
| 渲染预检 / 环境检查 | PASS | `renderPreflight` 返回 `READY`，检查 native 渲染桥、WebAudio OfflineAudioContext、应用存储空间、当前 spec 素材 |
| 静帧 PNG / `captureFrame` / 场景缩略图 | PASS | render WebView Thumbnail → PixelCopy → PNG；>屏幕尺寸自动分块拼接（0.5×/1×/1.5×/2×，已验证 2×=2160×3840）；竖屏/横屏自动切换并恢复 |
| 视频 MP4（H.264 + AAC） | PASS | WebAudio 离线混音 + BS.1770 归一化；MediaCodec `video/avc` yuv420p + AAC-LC 48k stereo + MediaMuxer；支持 range、静音、preview、CRF 近似码率、scale 0.5–2 |
| 渲染队列：历史/进度/取消/重试/素材快照/缓存清理 | PASS | 队列持久化 localStorage + spec 快照本地文件；提交时按内容 SHA-256 冻结引用素材到 `studio/renders/assets/<version>/`，重试验证 manifest/hash 并复用原快照（篡改/缺失返回 410）；取消清理半成品且无输出残留；`reclaimCache` 删除历史/缩略图与未引用快照 |
| 输出尺寸上限 | PASS | 共享 `scaledOutputDimensions`/`MAX_OUTPUT_DIMENSION=3840`：桌面与移动队列及 `MobileRenderer` 均拒绝 scale 后宽或高超过 3840 的输出（仍支持 2× 1080×1920 → 2160×3840） |
| 安全边界 | PASS | WebView 同源导航白名单（外部链接系统浏览器）、mixed content NEVER_ALLOW、禁用多窗口；Manifest 仅保留 INTERNET；Network Security Config 只允许 loopback 明文；SVG 上传先校验后落盘 |
| 一键预览导出（独立预览工程） | PASS | `derivePreviewSpec` + 保存 `studio/exports/previews/` + 视频渲染；静音/去字幕可用 |
| 成片验证 `studio.verifyJob` / `video.avReport` | PASS | 真实读取输出 MP4：MediaExtractor probe、帧计数/SHA-256、MediaCodec 解码 PCM、BS.1770 响度/真峰值、模板互相关 A/V 同步；按 job scale/metadata 校验 resolution（2× 已验证），模板/快照音频从同一素材快照读取；9 项 checks |
| 多标签页/多实例 Store 共享 | 不支持 | 单 WebView 实例；Programatter 记录/身份在 localStorage，素材/输出在 native 私有目录 |

## 边界（如实说明）

- **渲染器不是 Remotion/Chromium/FFmpeg**：APK 无 Node/Chromium/FFmpeg，使用 Android 系统 WebView 绘制共享 React composition 帧并经 PixelCopy/MediaCodec 编码；不承诺与桌面 x264/FFmpeg 像素级一致（浏览器/Android GPU 文本栅格化、CRF→VBR 码率近似、颜色转换可能有差异）。同一设备同一输入为确定性帧（固定帧号/固定布局/无随机）。
- **音频/验证实现**：混音由 WebView `OfflineAudioContext` 完成（与桌面 `AudioMixer` 相同 timeline 事件/音量/淡入淡出/ducking）；响度采用 JS BS.1770 K-weighting 门限实现（实测与 ffmpeg ebur128 差异约 0.6 LU 内、真峰值估算含 0.4 dB 余量）；AAC 编码器会带来约 64 ms 尾部填充（verify duration 容差 0.08s；A/V sync 实测偏差约 1.29 帧，容差 1.5 帧）；未实现 `loudnorm=false` 时的强制响度校验通过。
- **性能**：主验证设备（Xiaomi Android 16 / arm64，1080×2400 逻辑分辨率）约 4 fps（1080×1920 视频，30 帧约 7.5s），远慢于桌面 Chromium+FFmpeg；2× 缩放/4K 分块会更慢且占用更多内存。适合离线短片段/预览/静帧，长片批量导出仍建议桌面 Studio。
- **缩放**：Render Center 的 0.5×/1×/1.5×/2× 由分块拼接支持；桌面/移动队列与 `MobileRenderer` 统一拒绝 scale 后宽或高超过 3840px 的输出（例如 4K schema 再 ×2 会被拒绝），避免超大 Bitmap OOM。
- **桌面 shell 与移动差异**：5 条 shell Matter 仅在 Android combined Pack 改写为 app actions；桌面 `pm-pack/pack.yaml` 仍为 41 matters（36 app + 5 shell）与 `scripts/pm-node-adapter.ts`。`video.validate @current` 在两个环境均返回 `RESOURCE_ALIAS_UNRESOLVED`。
- **存储**：项目/快照/Programatter 记录在 WebView localStorage（quota 满时保留内存态）；上传素材/输出/渲染 spec/PCM/素材快照在 native 私有目录（不清 App 数据则保留）。素材快照以内容地址存储（512MB 上限/会话内不超上限），重试沿用原版本；清除 App 数据或删除快照后旧任务重试返回 410，需重新提交。
- **Debug 开发版**：debug keystore 签名、`debuggable=true`、WebView 调试开启；未做 release 混淆/上架签名/Play 审核配置。loopback 文件服务仍无跨进程鉴权（仅绑定 127.0.0.1），发布前应补会话 token 并关闭 WebView 调试/去 debuggable。
- 真机验收仅当前 Xiaomi Android 16 arm64 设备；其他厂商 ROM/iOS 未验证；人工 1× 连续视听评审与 Safari/iOS 真机验收仍 **BLOCKED**。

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

## 验证与证据

- `npm run android:test`：**8 tests PASS**（含 fake native 桥驱动渲染队列/取消/重试/预览/缩略图/缓存、素材快照冻结/篡改 410/未引用回收、输出尺寸上限、上传/SVG/引用、SHA-256 向量、非 Android 环境诚实 `BLOCKED`/`CAPABILITY_UNAVAILABLE`）。
- `npm run android:check`：**34 checks PASS**（含最小权限、loopback 网络配置、render.html + render JS、54 全 app matters、无 shell、5 改写 actions、`TechShortNative`/`MobileRenderer`/`MobileMediaAnalyzer` dex、3 ABI JNI、APK 验签）。
- `npm run android:device-e2e`：**80 checks PASS**（见上；`docs/mobile/evidence/device-e2e.json`）。
- 本地全量：`npm test` 47 files / **367 tests** PASS；typecheck/lint/format PASS；`npm run android:acceptance` PASS。
- 干净 checkout：detached worktree @ `115277a` 运行 `npm ci` + `npm run android:acceptance`（8 tests + APK 28,876,447 bytes / sha256 `8a70f33d…` + 34 checks）与 `npm test`（367 tests）全部 PASS；clean-built APK 真机 E2E **80/80 PASS**。
- CI：`.github/workflows/ci.yml` 的 `android-apk` job 运行 `npm run android:acceptance` 并上传 APK 与 `apk-check.json`；历史提交 `b78de18` 的 PR #2 CI run `53275612478` 为 **15/15 jobs success**（含 `android-apk`）；本轮 hardening 提交 `ddfa9b1` 的 PR #3 CI run `53280774591` 为 **15/15 jobs success**（含 `android-apk`）。
- WebView 调试已开启（`WebView.setWebContentsDebuggingEnabled(true)`），生产发布前应关闭。
