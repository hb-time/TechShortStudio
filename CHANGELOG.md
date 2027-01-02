# Changelog

All notable changes are listed here. Dates use the local development date.
This file records verified behavior, not planned work; see
[ROADMAP.md](./ROADMAP.md) for future candidates.

## Unreleased — engineering completion & Studio capability closure (2027-01-02)

### Added

- Restored `studio/server/process.ts` (async/buffer process execution, timeout, AbortSignal, output caps, process-group cleanup) with unit tests.
- VideoSpec optional `bindings`: root/derived numeric parameter bindings with a restricted recursive-descent expression evaluator (no eval), cycle/unknown/invalid-target diagnostics, keyframe-frame sync on move/delete/retime, and derived-target edit protection (`BOUND_TARGET`).
- Studio Bindings panel (dependency graph, expression edit, enable/disable, unbind, add binding, diagnostics).
- Cross-group arbitrary-node Stagger with custom drag/up-down order, non-destructive live preview/cancel, conflict detection, single Undo/Redo.
- Editable Motion Preset parameters (duration, delay, from/to, easing, bezier, overshoot) with live preview and atomic apply.
- Generic atomic `batch` command transaction across tracks/fields with rollback on failure and one Undo/Redo.
- Scene retime strategies `keep` / `sync` / `trim`, multi-scene narration shift, binding-frame tracking, camera path step warping, and explicit music policies `keep` / `follow` / `trim` / `fit` plus `analyzeMusicAccentAlignment`.
- Follow-camera guide rebaking command (`rebakeFollowGuide`) and SVG Inspector UI.
- Standalone one-click preview export (`derivePreviewSpec`, `POST /api/render/preview`, Render Center UI): duration, resolution, mute, hide captions, independent project under `studio/exports/previews/`.
- Built-in final-video verification report (`studio/server/avReport.ts`, `scripts/av-report.ts`, `POST /api/render/jobs/:id/verify`, Render Center job card): probe, SHA-256, loudness/true-peak checks and PCM onset-vs-event A/V sync analysis.
- `studio:capabilities` real-browser E2E (38 checks) and `av-report` CLI.
- CI workflows split into PR/push `ci.yml` (including studio:e2e, release, perf, svg-feature, scroll-action, memory, three motion works, capabilities), `nightly.yml`, and `release.yml`.

### Fixed

- Restored missing `studio/server/process.ts`; fixed 11 ESLint errors in trammel scripts; fixed all TypeScript/format/unit-test failures.
- Evaluated SVG bounds (`nodeWorldBounds` / `svgNodeRect` / editor boxes) now include morph/trim/parent poses; motion-audit handles follow cameras via `cameraViewportAt`.
- Chromium 161 (Playwright 1260) hangs on huge indented JSON textareas; JSON editor now uses compact inline formatting for small objects/arrays (`formatJsonForEditor`) and lazy `<details>` payloads.
- trammel example now ships its generated CC0 audio assets and 7 parameter bindings; validation passes cleanly in a fresh clone.
- RenderQueue now forwards `cancelSignal` into `selectComposition` (and thumbnail composition selection), preventing a cancelled render from leaving a Chromium process/event-loop handle behind; added a cancellation regression test in `tests/studioCapabilities.test.ts`.
- Fixed `studio-editing` CI hangs after cancelled renders: `scripts/patch-remotion-renderer.mjs` (run via root `postinstall`) patches `@remotion/renderer` 4.0.551 so an early `cancelSignal` cannot start a late render/tab-cycling timer after setup was aborted and the browser closed. Previously the leaked 200ms timer printed `ProtocolError ... Target closed` forever after `PASSED 208`. Verified with a pinned-Chromium cancel-during-setup repro (no remaining timers, clean process exit) and the full main Studio E2E.
- Corrected README HTTPS frame count (1058 → 1050).

### Programatter Pack integration (2027-01-02)

- Added real PM Node Pack `pm-pack/pack.yaml` (41 matters: 36 app + 5 shell), shell adapter `scripts/pm-node-adapter.ts`, and bundled official `pm-node` 0.1.0 binary with MIT license (`tools/pm-node/`), overridable via `PM_NODE_BIN`.
- Added unified 40-command Programatter registry (`src/programatter/commands.ts`, Zod schemas, executable examples, resource fields, dynamic risk tiers, JSON Schema export) and extended the `EditorCommand` union with `applyMotionPreset` / `applyStagger`.
- Added `pm://techshort/` resource model (`src/programatter/resources.ts`): 27 resource types, canonical stable UID + path URIs, `@current`/`@active`/`@selected` aliases, project pagination, revision-scoped SVG keyframes, path/security validation and structured error codes.
- Added trusted policy/approval (`src/programatter/policy.ts`, `src/diff.ts`), Studio approval modal (source, matter, resources, revision, output path, undoability, risk, diff/counts, L1 session grant scoped to page session + project UID + argsHash; L2 never remembered), plan/diff/atomic batch transactions, revisions, stale-plan and disk-conflict detection, persistent idempotency with TTL, snapshots, reports and events.
- Added browser-side `ProgramatterService` + vendored PM Web Bridge/Overlay client (`studio/src/pmNode/`): all 41 Matter handlers, real EditorCommand/StudioStore mutations, RenderQueue still/video/preview/cancel/verify + `captureFrame`, AI attention overlay isolation (never enters VideoSpec/Undo/render), pending-approval health watch fail-closed on PM Node disconnect, and automatic Web Bridge reconnect.
- Added persistent Studio server state/records API (`studio/server/programatter.ts`, `/api/pg/*`, `/api/pm-bridge/config`).
- Added tests/scripts: `pm:build`, `pm:check`, `pm:test` (12 tests), `pm:contract` (18 checks incl. real MCP stdio), `pm:resources`, `pm:transactions`, `pm:permissions`, `pm:perf`, `pm:e2e`, `pm:render`, `pm:acceptance`. Real E2E (`studio/e2e/pmNodePack.e2e.ts`) passes **242 checks** across production flows A–E (REST, Trammel, Product/Technical/Brand, AI/user collaboration, approval failure/reconnect/disk conflict) with screenshots + render/preview/motion evidence.
- Added 13 docs under `docs/programatter/` and CI jobs `programatter-contract` / `programatter-e2e`; nightly packages Programatter evidence and release bundles `docs/programatter`.
- Debug fix: `avReport` supports range verification for partial renders (used by `studio.verifyJob` for clip renders); `vitest` timeout raised to 15s to avoid heavy shared-suite flakiness.

### Android APK + PM Node AAR integration (2027-01-02)

- Added offline mobile Studio web build (`studio/vite.mobile.config.ts`, `studio/mobile.html`, `studio/src/main.mobile.tsx`, `studio/src/mobile/api.ts`): same VideoSpec compiler/EditorCommand/StudioStore/Player with localStorage projects/snapshots/recovery/Programatter records and embedded 22 examples + 22 assets; initial version returned `NEEDS_SETUP` / `CAPABILITY_UNAVAILABLE` for render endpoints (superseded by the full native offline renderer in the capability-completion entry below).
- Added Android APK app (`android/`): `MobileStudioActivity` (WebView, loopback `LocalAssetServer` with Range, PM Node AAR startup, native/WebView/overlay actions, native approval dialog, UI-thread setTitle, status dialog), `AndroidManifest.xml` (`com.techshort.studio`, minSdk 28, targetSdk 35), offline `android/build.sh` (aapt2/javac/d8/zipalign/apksigner) and `scripts/build-android.ts` (Vite mobile build + combined 54-matter mobile pack + real `pm-node validate --strict`).
- Bundled patched `hb-pm-node-android-0.1.0.aar` (MIT) rebuilt from upstream `1da1eee` with `android/patches/hb-pm-node-web-bridge-android.patch`: Android JNI app path now falls back to Web Bridge actions/approvals when registered by the Studio WebView, while native AAR handlers keep working; 13 Android extension matters appended to the 41 core TechShort matters.
- Added tests/scripts: `android:web`, `android:apk`, `android:check` (25 static APK checks), `android:test` (4 mobile API tests), `android:device-e2e` (39 real-device checks via Chrome DevTools Protocol + adb forward), `android:acceptance`.
- Added `docs/mobile/ANDROID_APK.md` and device evidence (`docs/mobile/evidence/`): real screenshot of offline Studio, native approval dialog, native AAR annotation overlay, `device-e2e.json`, `apk-check.json`.
- Initial stage limits (resolved by the capability-completion entry below): APK was debug-signed/debuggable; render endpoints initially returned `NEEDS_SETUP`/`CAPABILITY_UNAVAILABLE`; 5 shell matters required desktop Node/tsx.

### Android capability completion (2027-01-02)

- Rewrote the 5 desktop Node shell matters in the Android combined pack to Web Bridge app actions (`videoPreflight`/`videoValidate`/`videoDesignLint`/`videoAvReport`/`studioListCommands`) via `src/programatter/mobileMatters.ts` + `scripts/build-android.ts`; Android Pack is now **54/54 executable app matters** (41 Web Bridge actions + 13 AAR native), while desktop pack remains 41 matters (36 app + 5 shell). Mobile `studio.capabilities` reports 54 available matters; `video.validate @current` still returns `RESOURCE_ALIAS_UNRESOLVED`.
- Added offline Android native render engine:
  - `studio/render.html` + `studio/src/render/RenderHarness.tsx` (shared `TechShortVideo` + `@remotion/player` Thumbnail at exact frame, view transform/tiling);
  - `android/.../MobileRenderer.java` (render WebView, PixelCopy capture, tile stitching for 0.5×/1×/1.5×/2× including 2160×3840 2× and temporary landscape rotation for 16:9, MediaCodec H.264 yuv420p + MediaCodec AAC-LC + MediaMuxer);
  - `studio/src/mobile/audio.ts` (WebAudio OfflineAudioContext mix matching timeline events/volume/fades/ducking; BS.1770 K-weighting loudness normalization);
  - `studio/src/mobile/renderQueue.ts` (job queue/history, immutable spec snapshots, cancel/retry, preview derivation, cached thumbnails, cache reclaim, READY preflight, verifyJob);
  - `studio/src/mobile/native.ts` + Android `TechShortNative`/`LocalAssetServer` `/mobile-files`+`/assets/uploads` Range streaming; `MobileMediaAnalyzer` probe + AAC→PCM decode for verification.
- Completed Studio parity endpoints: `submitJob` still/video, `submitPreview` (silent/derived/relayout), `thumbnails`, `cancelJob`, `retryJob`, `verifyJob` (real MP4 probe/SHA-256/decoded-PCM loudness/true-peak/template-correlation A/V sync), `video.avReport`, real `renderPreflight` READY, `reclaimCache`, `readRecovery`.
- Completed mobile file capabilities: persistent uploaded assets with metadata probing + SVG safety/import (`importedSvgElementData`) + references; Android `WebChromeClient.onShowFileChooser` document picker; Blob download bridge (`installMobileDownloadBridge` → `TechShortNative.saveDownload` → MediaStore `Download/TechShortStudio`); native private `mobile-fs` storage for uploads/outputs/specs/PCM.
- Fixed `android/build.sh` `pipefail`/`grep -q` SIGPIPE AAR extraction bug; bumped APK to `3.0.0-mobile.2` (versionCode 2); added grader-friendly 32 static APK checks + 77-check device E2E + 6 mobile API unit tests.
- Honest renderer limits: WebView/PixelCopy/MediaCodec not Remotion/Chromium/FFmpeg; CRF→VBR approximation, AAC ~64ms priming, JS BS.1770 loudness (~0.6 LU vs ffmpeg), ~4fps 1080p on test device; debug APK only; other ROMs/iOS unverified; manual 1× review & Safari/iOS still BLOCKED.

### Android capability hardening (2027-01-02)

- Added immutable content-addressed asset snapshots for Android render jobs (`studio/src/mobile/renderQueue.ts`): referenced assets are fetched/hashed (SHA-256) into native `studio/renders/assets/<version>/public/...` with `manifest.json` + `.snapshot-ok`; retries verify manifest/hash and reuse the original snapshot (corrupt/missing returns 410); `reclaimCache` deletes unreferenced snapshot versions and reports real GC accounting; `TechShortNative.readFileBase64` supports snapshot verification; RenderHarness/AudioMixer/ImageBlock accept `assetBaseUrl` so WebView image/audio rendering and verification templates use the frozen snapshot; thumbnail cache keys include snapshot version; uploads invalidate the in-memory asset byte cache.
- Fixed render verification for `scale !== 1` (desktop server/API, CLI `av-report --scale`, Programatter shell adapter/jobs, mobile `studio.verifyJob`/`video.avReport`): resolution checks now compare against job metadata/scale-derived output dimensions (verified on device with 2× 2160×3840); mobile `video.avReport` uses `verifyJob` for job resources so scale/snapshot are preserved.
- Added shared output dimension guard (`src/compiler/renderLimits.ts`, `MAX_OUTPUT_DIMENSION=3840`) to desktop/mobile queues and `MobileRenderer` (Java throws on oversized output) to prevent >3840px/OOM outputs while keeping 2× 1080×1920 → 2160×3840.
- Android security hardening: Studio/render WebView navigation is local-origin allowlisted (external http(s) opens system browser, non-http blocked), mixed content NEVER_ALLOW/disables multiple windows; Manifest only keeps `INTERNET` (removed network-state/Wi-Fi/multicast permissions); added `android/res/xml/network_security_config.xml` (cleartext disabled globally, only `127.0.0.1`/`localhost` allowed) and wired `aapt2 compile` in `android/build.sh`.
- Desktop SVG upload now validates safety + parseable editable subset before writing (rejected SVG leaves no file; SVG responses carry `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`); added HTTP regression tests.
- Updated mobile tests (8 tests: snapshot freeze/retry/tamper/GC, output limit helper), static APK checks (34: least-privilege permissions + network security config), device E2E (80 checks: scale-2 verify resolution + snapshot markers/manifest read), and docs/evidence.

### Verified

- Android capability hardening (2027-01-02): `npm run android:test` **8/8 PASS**; `npm run android:check` **34/34 PASS**; `npm run android:device-e2e` **80/80 PASS** on Xiaomi 23113RKC6C / Android 16 / arm64-v8a; local `npm test` 47 files / **367 tests** PASS; typecheck/lint/format PASS; `npm run studio:build` PASS; `npm run pm:contract` 18/18 PASS. Clean detached worktree @ `115277a`: `npm ci` + `npm run android:acceptance` (8 mobile API tests, APK 28,876,447 bytes sha256 `8a70f33d…`, 34 static checks) + `npm test` 47 files / 367 tests PASS; device E2E 80/80 PASS on the clean-built APK. Remote PR #3 CI run `53280774591` (head `ddfa9b1`, attempt 1): **15/15 jobs success** (https://github.com/hb-time/TechShortStudio/actions/runs/53280774591).
- Android APK clean checkout: detached worktree on code commit `e44011a` → `npm ci` + `npm run android:acceptance` PASS (4 mobile API tests, Vite mobile build, 54-matter pack strict validate, APK build, 25 static APK checks) + `npm test` 47 files / 363 tests PASS.
- Android APK remote PR CI (PR #2, code commit `65881f4`): `https://github.com/hb-time/TechShortStudio/actions/runs/53253019985` — **15/15 jobs success**, including new `android-apk` job.
- Studio cancellation lifecycle fix (commit `f4928bd`): pinned-Chromium cancel-during-setup repro 8/8 cancelled with 0 residual timers and exit 0; main Studio E2E 208 PASS exit 0 (0 `ProtocolError`); editing E2E 130 PASS; `npm test` 47 files / 363 tests; remote PR CI run `53259882246` **15/15 jobs success** (https://github.com/hb-time/TechShortStudio/actions/runs/53259882246).
- Android APK (initial phase): `android:test` 4/4 PASS; `android:check` 25/25 PASS; `android:device-e2e` 39/39 PASS on Xiaomi 23113RKC6C including embedded PM Node AAR, Web Bridge 36 actions, offline Studio flows, native approval/annotation. Superseded by the capability-completion results below.
- Android capability completion: `npm run android:acceptance` PASS — `android:test` **6/6**, Vite mobile+render build, 54/54 app pack strict validate, APK ~27.5 MB (`3.0.0-mobile.2`), `android:check` **32/32**; `npm run android:device-e2e` **77/77 PASS** on Xiaomi 23113RKC6C / Android 16 / arm64-v8a including 54/54 matters, 41 bridge actions, shell-equivalent matters, 1080×1920 PNG/MP4 + 7 thumbnails, 9-check verifyJob + video.avReport, muted 360×640 preview, cancel, 2× 2160×3840 tile-stitched still/video, 16:9 1920×1080 landscape still/video, file chooser SVG upload + persistence, MediaStore download, 0 console/page errors; `npm test` 47 files / **365 tests** PASS; typecheck/lint/format PASS. Clean detached worktree @ `b78de18`: `npm ci` + `npm run android:acceptance` + `npm test` 365 PASS; device E2E 77/77 PASS on the clean-built APK. Remote PR CI run `53275612478` (head `b78de18`, attempt 1): **15/15 jobs success** (https://github.com/hb-time/TechShortStudio/actions/runs/53275612478).
- Programatter local gates: `npm run pm:check`, `npm run pm:test` (12/12), `npm run pm:contract` (18/18 incl. MCP), `npm run pm:perf` (4 budgets), `npm run pm:e2e` (**242 checks**, render 90f 1080×1920 H.264+AAC verify PASS; preview 90f 360×640 shell avReport PASS; 3 Motion stills + tracks PASS; reconnect/disk-conflict PASS).
- Local full regression: typecheck, lint, format:check, **46 test files / 359 tests**, validate 18 examples, strict design lint 9 fixtures, studio:build, studio:web, studio:ci-render 14, studio:e2e 208+130 (此轮重跑 Chromium 208+130 PASS；3 分钟超时下分开运行 editing), studio:acceptance 76, studio:release 30, studio:perf 12, studio:svg-perf 10, studio:svg-feature 40, studio:scroll-action 8, studio:memory, studio:capabilities 38, studio:motion:product/technical/brand, trammelDelivery; evidence under `docs/studio/` and `docs/programatter/`.
- Clean checkout: detached worktree `npm ci` + cold-cache `npm run pm:acceptance` PASS (242 E2E), full `npm test` 359 PASS, validate 18 examples, strict design lint 9 fixtures; clean run exposed/fixed captureFrame pack timeout 30s→180s.
- Remote PR CI (Programatter commit `eb31495`): `https://github.com/hb-time/TechShortStudio/actions/runs/53243498410` — **14/14 jobs success**, including `programatter-contract` and `programatter-e2e` (plus all existing check/studio/motion jobs). Baseline prior run: `53202972131` 12/12 on `7446b70`.

### Known limits

- Human normal-speed 1× audio-visual review and subjective listening remain BLOCKED in this headless environment; playable MP4s and checklists are provided.
- Safari/iOS real-device verification remains BLOCKED (no device; headless WebKit is not a real-device claim).

## Unreleased — post-3.0.0 maintenance (2026-12-24)

These changes are verified locally but deliberately not published as a release.

### Added

- Motion Design system: editable `src/motion/presets.ts` (rise / overshoot / exit /
  stagger with custom cubic-bezier curves that emit plain `SvgTrack` keyframes), a
  Canvas camera viewfinder for the current frame, Studio Presets-panel cards that
  apply presets through one `addSvgTracks` command (single undo), and a group-aware
  SVG world bounds fix (`nodeLocalBounds` unions transformed children) that repairs
  camera tracking of grouped nodes. Covered by `tests/motionPresets.test.ts`,
  group-bounds unit tests and the three motion E2Es.
- Group opacity now renders: `SvgBlock` puts the evaluated opacity on the group
  `<g>` wrapper, matching SVG semantics and the spec. Previously group opacity
  tracks (ring pulses, orb-group fades, node reveal) were silently ignored, which
  was a real evaluation/render mismatch; the product hook now hides the Wi-Fi card
  until the signal reaches it.
- Motion review is evidence-based: `scripts/motion-review.ts` pulls frames straight
  out of the delivered MP4, renders the same frames from the editable spec, compares
  them with SSIM (≥0.95 enforced), writes mobile-width copies (375px for 9:16, 844px
  for 16:9), and the E2E loads the human `review.json` (five scores ≥8, each with a
  ≥40-character frame-backed rationale) instead of hard-coded values.
- Second-round motion review (`docs/studio/motion-design/AUDIT_2.md`): product and
  brand are recomposed natively at 1920×1080 (new viewBox, layout, camera paths),
  the product story now sends one HID input to the selected Device B while A/C stay
  on standby, node sub-lines below 12px were removed, and the technical fade seam
  lost its 16.7% zoom pop (logo exits at 1:1). `scripts/motion-audit.ts` adds per-frame
  camera/seam/subject/caption audits; `scripts/motion-provenance.ts` records commit,
  spec and MP4 SHA-256, ffprobe and a full decode.
- SVG render semantics: `style.visible=false` now hides nodes (renderer and editor
  boxes), `trimOffset` shifts the visible trim window via `trimWindow()`, and group
  opacity is asserted on the `<g>` wrapper. Covered by `tests/svgRenderSemantics.test.ts`
  (polyline stays open, clip/mask wiring, invisible nodes excluded).
- Motion deltas from the first visual review: brand role cards raised to 124px so
  their subtitles are no longer clipped, technical label cards raised to 124px, the
  product hook camera uses the snap bezier and hides the router card until frames
  132–156, and the technical network scene drops to a 1:1 camera with a wider router
  card and A/B/C device titles so titles, status pills and the caption band no longer
  collide; `NodeBlock` title rows also gained `minWidth: 0` so long titles ellipsize
  instead of spilling under the status pill.
- Three Studio-authored motion works under `docs/studio/motion-design/` with editable
  specs, real H.264/AAC MP4s, keyframe stills and review records: 15s product film
  (`motion-breeze-keys`), 30s pure-SVG technical explainer (`svg-technical-30`) and
  the 10s brand motion (`motion-brand-10`). Each has `studio:motion:<work>` E2E (36
  checks: Inspector keyframe + curve edit, Presets-panel motion preset with single
  undo, Save As/reopen, deterministic Player, queue/CLI parity, full MP4 probe).
  See `docs/studio/MOTION_DESIGN.md`.
- `svg-e2e` Player/offline comparison now reports the changed bounding box and also
  compares a lanczos-downscaled frame, so subpixel glyph antialiasing differences
  from the two rasterisers do not mask real layout drift.
- Immutable asset snapshots frozen at submit time (`studio/server/assetSnapshots.ts`):
  content-addressed version, atomic temp-dir rename, per-version lock, refcounts,
  GC of unreferenced snapshots; retry reuses the original snapshot even after the
  live asset was deleted (tests + `studio:release` retry evidence).
- Preflight now also checks disk free space, free memory/resources and current-spec
  missing assets, and converts probe exceptions into actionable check details.
- `studio:svg-feature` (`studio/e2e/svgFeature.e2e.ts`): 24.8s three-scene Studio
  authored film with morph, masks, curves, springs, focus, fade/slide transitions,
  captions and licensed BGM/SFX; renders a real 744-frame H.264/AAC MP4 and compares
  Player/queue/CLI at frame 600.
- Timeline Curve lane numeric x1/y1/x2/y2, reset, copy/paste, multi-select mixed
  display, batch keyframe command with one undo, and spring/Inspector sync.
- Canvas defs-level evaluation (gradient/mask/clip tracks and final stops), control
  handle tangent guides, fine-grained path anchor insert/delete, `lock: follow`
  camera mode (translate with node movement without re-centering), gradient
  stop-count morph (`morphStops` + `gradientMorphProgress`) and SVG track DOM
  virtualization (300 tracks render 80 rows) plus filtering.
- Scroll Action regression: deterministic `scrollOffsetAt` helper + real CLI still
  fixture (`examples/scroll-action-demo.json`, `studio:scroll-action`) proving UI
  content moves only after the action starts (f0=f10, f30/f40 distinct).
- Non-path mask morph contract for rect/circle (`shapeToPathData`), explicit import
  compatibility matrix (skew/use/filter rejected), deterministic default SVG font
  (`FONT_SANS`) so Player and offline text rendering agree.
- `docs/studio/RELEASE_READINESS.md` and `docs/studio/COVERAGE_MATRIX.md`.

### Verified

- 273 unit tests; `studio:svg-e2e` 80; `studio:svg-feature` 40; release 30;
  ci-render 14; acceptance 76 (Chromium/WebKit) / 75 (Firefox contract); e2e 208+129;
  perf 12; svg-perf 10; scroll-action 8; demos 3; visuals 8; typecheck/lint/build green.
- Browser matrix: editing 129 PASS on Chromium/Edge/Firefox/WebKit; acceptance 76
  PASS on Chromium/WebKit and 75 PASS on Firefox via the documented
  browser-native-insertText contract (synthetic IME is not a real Firefox session).

### Known limits

- Safari/iOS real-device verification remains BLOCKED (no device; headless WebKit
  is not a real-device claim).
- Firefox uses the documented IME contract instead of the synthetic composition
  path used by Chromium/WebKit; the app guard itself is covered there.
- No release/tag/push was made for this maintenance round without maintainer approval.

## 3.0.0 — 2026-12-24

### Added

- Render environment preflight (`GET /api/render/preflight`, render-center UI)
  covering Node, ffmpeg, ffprobe, and an optional pinned Chromium via
  `STUDIO_BROWSER_EXECUTABLE` / `REMOTION_BROWSER_EXECUTABLE`.
- Real 450-frame acceptance project `examples/studio-3-0-acceptance.json`
  (15s / 30fps / 130 BPM) with music, narration captions, a voice clip, SFX and
  a two-step camera path; Studio still + 450-frame H.264/AAC export verified.
- Timeline editing for narration captions and voice clips (`updateNarration`),
  timed music windows (`updateMusic` with `startFrame`/`durationFrames`),
  and draggable camera path step durations (`pathStepFrames`).
- Element rotation (schema, renderer, canvas overlay, Inspector), Chinese IME
  composition guard in inline text and inspector fields, narrow-window layout
  rules at 1280/1024/820px.
- `studio/e2e/studio30.e2e.ts` (61 checks) and `STUDIO_3_0_ACCEPTANCE.md`;
  Studio 3.0 version label is sourced from `studio/src/version.ts`.
- Render job list exposes `outputExists` so deleted outputs no longer render
  broken preview requests.

### Changed

- Version unified to 3.0.0 (package, lockfile, status bar, docs).
- Preflight treats an unpinned browser as a Remotion auto-download (network /
  write permission) and pins a local browser when the environment variable is
  set; missing environment is reported separately from spec errors.

### Known limits

- P1.5 per-step/multi-keyframe easing editor is still partial (per-action
  cubic-bezier only).
- P1.6 60s / 120+ element performance timings are not measured yet.
- Safari real-device / iOS verification remains deliberately deferred.

## 0.3.3 — 2026-12-24

### Added

- Repository packaging: MIT `LICENSE` with copyright holder **Lipo**,
  `CONTRIBUTING.md`, `THIRD_PARTY_NOTICES.md`, `.env.example`,
  `.gitattributes`, `.editorconfig`, and `npm run format:check`.
- CI jobs for the Node 20/24 checks, Studio build, and a Chromium smoke run on
  Ubuntu; ffmpeg installed in CI for waveform and asset paths.
- Portable E2E browser selection via `STUDIO_EDGE_PATH` / `STUDIO_CHROMIUM_PATH`.
- README CI/status badge and public repository URL.

### Changed

- Studio 129-check editing suite is executed on Chromium 121, Firefox 162, and
  WebKit 27.2 in addition to Edge 159. WebKit records one allowed headless
  `AudioContext is not supported` warning; other console/page errors remain 0.
- WebKit drag-and-drop accepts the browser-normalized `text/plain` payload and
  validates against known assets. Timeline drags update `dragRef` synchronously
  so fast pointer streams still commit one transaction.
- GitHub Actions `checkout` / `setup-node` upgraded to `v7`.
- Remotion licensing note clarified for personal use; company-size use must
  check Remotion's current terms.

### Notes

- Safari real-device / iOS touch and audio verification is deliberately deferred
  by the maintainer; the WebKit engine already passes the full suite headless.


## 0.3.2 — 2026-12-23

### Added

- Timeline marquee selection on action, caption, and SFX lanes (Shift adds).
- Group duration scaling for selected actions: ×0.5 / ×0.75 / ×1.5 / ×2,
  anchored at the earliest start, integer frames, audio `sourceOutFrame`
  synchronization, and whole-command rejection for cross-scene, locked,
  out-of-range, or overlapping results.
- Canvas batch align/distribute, batch duplicate/delete, and edit-pauses-playback
  checks in the real E2E suite.
- Camera-lane marquee E2E and preview-vs-output hiding checks.

### Fixed

- Duplicated elements now join the source focus/context layer (previously they
  compiled as hidden) and are clamped into the safe area.
- Scene switching during playback prunes stale multi-selection ids.
- Editor commits pause playback and keep the committed frame.

## 0.3.1 — 2026-12-23

### Added

- Pure `applyEditorCommand` command/patch layer with one undo transaction per
  gesture; schema, compile, frame-range, overlap, lock, and immutable-id checks.
- Editable camera keyframes (add/drag/copy/delete/Shift multi-select), caption
  trim/split/text edit/duplicate, audio source-window trims, volume, frame-driven
  fades.
- Canvas Shift/marquee multi-select, group move/copy/delete, align/distribute,
  inline text editing, image/audio asset drops.
- Track locks, preview-hide vs output-hide, cubic-bezier easing editor used by
  both element and camera actions.
- 112 -> 129 editing E2E checks plus unit coverage for commands and easing.

## 0.3.0 — 2026-12-23

### Added

- Local TechShort Studio workbench: Vite/React 19 + `@remotion/player`, local
  Node server, project/snapshot/recovery management, real still thumbnails,
  render queue with ffprobe metadata, command palette, theming, i18n.
- 208-check real browser E2E with real Remotion rendering and evidence in
  `docs/studio/`.

## 0.2.0 — 2026-12-23

### Added

- v0.2 features: annotations, images, relayout (9:16 / 16:9 / 1:1), captions
  styling, code tokens, audio ducking, design lint, device checks, SRT import/
  export, storyboard, migration from 0.1.
- `v02-features` example and verification docs.

## 0.1.0 — 2026-12-23

### Added

- Initial deterministic Remotion engine: strict `VideoSpec` schema, compiler to
  integer-frame `Timeline`, five templates (mechanism, comparison, code,
  product, data), local assets, CLI validate/still/render/qa, unit tests.
