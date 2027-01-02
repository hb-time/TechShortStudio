# TechShort Studio 3.0 – Acceptance Record

> 历史记录（2026-12-24）。**不是当前版本的验收结论**；当前独立复验见
> [`FINAL_ACCEPTANCE.md`](./FINAL_ACCEPTANCE.md)。本文件中的测试数量（238/273）与“全绿”结论已过期。

Date: 2026-12-24 (local). Basis: the Studio 3.0 release objective. This file
records only results that were actually executed in this repository; code
presence or documentation claims are not treated as acceptance.

## Status summary

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| P0.1 | Real render loop Player → saved VideoSpec → Remotion → PNG/MP4; configurable Chromium path; preflight; explicit environment diagnostics | **PASS** | `studio/server/renderPreflight.ts`; `GET /api/render/preflight`; `STUDIO_BROWSER_EXECUTABLE` / `REMOTION_BROWSER_EXECUTABLE`; `tests/studio30.test.ts`; `studio/e2e/studio30.e2e.ts` [6][7] (preflight OK + Studio still + 450-frame MP4) |
| P0.2 | Editable narration captions, music, voice lanes, multi-step camera path middle keyframes; move/trim/params; undo/redo; Inspector/JSON/Player sync | **PASS** | `updateNarration` / `updateMusic` commands + tests; `scaleActions`; `pathStepFrames` schema/compiler/validation; timeline drag code; `studio30.e2e.ts` [2][3][4]; edited narration appears in the rendered Player caption at frame 45; `tests/studio30.test.ts` asserts edited caption text/range and music event window in the compiled timeline |
| P0.3 | Legacy migration, autosave + crash recovery, rotation transform, Chinese IME, narrow-window interaction | **PASS** | 0.1→0.2 migration tests (`tests/v02Schema.test.ts`); crash recovery in 208-check E2E; rotation schema/renderer/canvas/Inspector; IME composition guard; 1024-px layout check (`studio30.e2e.ts` [5]) |
| P0.4 | Real 15s / 30fps / 130 BPM (450 frames) project: edit, save/reopen, frame preview, PNG + AAC MP4; ffprobe, decode integrity, keyframe consistency, snapshot isolation, cancel/retry | **PASS** | `examples/studio-3-0-acceptance.json`; `docs/studio/evidence-studio30-still.png`; `docs/studio/evidence-studio30-clip.mp4`; ffprobe assertions in `studio30.e2e.ts`; Studio-vs-CLI decoded-pixel equality at frame 45; snapshot/cancel/retry covered by the 208-check Studio E2E |
| P1.5 | Multi-keyframe easing curve editing and interaction consistency | **PASS** | Per-step camera `pathEasing` presets/curves in Inspector with shared cubic-bezier editor; compiler uses per-step easing/bezier; `tests/studio30.test.ts` asserts compiled keyframes; `studio30.e2e.ts` selects a step and persists `pathEasing` to JSON with undo. Element actions keep their per-action curve editor and the shared evaluator. |
| P1.6 | 60s / 120+ element playback, timeline zoom, multi-select, drag, save performance with before/after timings | **PASS** | Concrete optimization: `openProject` now consumes the server-returned timeline/diagnostics/lint/missingAssets instead of re-running `VideoSpecSchema` parse + `compileSpec` + `lintDesign` + missing-asset scan (measured 2.2 ms avoided per open on this 129-element spec). Same `examples/perf-60s-120.json` benchmark on `e801fee` vs current: before open 580 / zoom 562 / 12-select 441 / drag 319 / save 5 ms / 27.01 fps; after 570 / 548 / 406 / 316 / 3 ms / 27.45 fps (Δ −10 / −14 / −35 / −3 / −2 ms, +0.44 fps). Raw: `docs/studio/perf-studio30.json` + `perf-baseline.json`. |
| P1.7 | Five templates, portrait/landscape, target browsers, unified version, license review | **PASS (evidence split)** | `npm run verify:visuals` renders 8 real PNGs with ffprobe: mechanism 1080×1920, comparison 1080×1920, code 1080×1920, product 1080×1920, data 1920×1080, plus 16:9 1920×1080 / 1:1 1080×1080 / 9:16 1080×1920 (`docs/studio/visuals/`, `verification.json`). Current 129-item suite passes on Edge 159 / Chromium 121 / Firefox 162 / WebKit 27.2 + smoke each. Version 3.0.0, MIT holder Lipo. Safari real device/iOS deferred. |

Overall: **PASS for all P0 items and P1.5/P1.6**. P1.7 splits into verified engine/browser/license evidence plus deferred Safari real device.

## Final release-hardening round (review basis `084b9c5`)

The independent review of `084b9c5` raised four release blockers. They were
fixed and re-verified on commit `772a63a` with real renders, not just
unit-level assertions.

| ID | Review finding | Result | Real execution evidence |
|---|---|---|---|
| P0.1 | RenderQueue kept a stale Remotion bundle after new assets were uploaded | **PASS** | `studio/server/renderQueue.ts` fingerprints the whole `public/` asset tree (SHA-256 per file + sorted manifest), writes versioned manifests, copies a per-version `public` snapshot before bundling, and caches bundles by asset version. Every job records `assetVersion`; retry reuses the original spec snapshot and the original asset snapshot. Concurrent uploads that land mid-copy are caught by re-hashing the copied tree and rejected with `ASSET_RACE` instead of mixing assets; later submissions see the new fingerprint. `npm run studio:release` (30/30 checks) rendered still A → uploaded red image → saved → still B (different pixels) → overwrote image green → still C (different pixels) → retried job B (pixel hash equals B, asset version stays `2236478f90bc`). Evidence: `docs/studio/release-cache-audio.json`, `docs/studio/evidence-release-cache-{a,b,c,retry}.png`. Unchanged assets reuse the same in-memory bundle, so the fix does not re-bundle unconditionally. |
| P0.2 | Music/narration left trim changed only timeline while audio still started at source frame 0 | **PASS** | Optional `sourceInFrame` added to `MusicSchema`/`NarrationSchema` (old projects load as 0). Compiler computes music source window as `sourceIn + offset` and voice source window from `sourceIn`; timeline drag for narration/music advances `previewSourceIn` on left trim only, move and right trim keep it, Inspector exposes the field. `studio30.e2e.ts` [2][3] drags the real voice/music left handles and asserts timeline start and `sourceInFrame` both advance, the audio asset is untouched, right trim keeps `sourceIn`, and undo restores start/duration/sourceIn; clamp tests cover source 0, timeline 0, one-frame minimum and save/reopen recompilation. `studio:release` renders a synthesized 440 Hz→880 Hz WAV: untrimmed second-second clip and left-trimmed clip produce identical decoded audio (`MD5=f3e5ea1c…`), while first and second seconds differ; all three outputs carry AAC. Evidence: `evidence-release-audio-{a0,a1,b}.mp4`. |
| P1.1 | Preflight only checked that files existed and could call a not-yet-downloaded browser “ok” | **PASS** | `studio/server/renderPreflight.ts` now actually launches the browser through Playwright, enumerates Node network interfaces, runs `ffmpeg -version` and `ffprobe -version`, creates/writes the export directory, checks `public/assets`, and returns `READY` / `NEEDS_SETUP` / `BLOCKED`. Auto-download is never reported as success. The resolved browser is passed to the Studio queue, `scripts/still.ts`, `scripts/render.ts` and `selectComposition`; the earlier mismatch (selectComposition pinned but renderStill/renderMedia auto) was found by Studio-vs-CLI pixel comparison and fixed. Acceptance asserts `READY` plus “实际启动” browser detail; unit tests cover READY/NEEDS_SETUP/BLOCKED and missing-browser diagnostics. |
| P1.2 | UI/package said 3.0.0 while `/api/health` returned 0.3.0 | **PASS** | `src/version.ts` reads `package.json` as the single source (`APP_VERSION`, `APP_NAME`); `studio/src/version.ts` only re-exports; `/api/health` returns `APP_NAME`/`APP_VERSION`; `tests/version.test.ts` asserts package/UI consistency and the live `/api/health` test asserts the HTTP response equals 3.0.0 and not 0.3.0. |
| P0.3 | Release CI only ran smoke tests; no real PNG/MP4 export | **PASS** | New Ubuntu job `studio-render` installs ffmpeg + pinned Chromium, runs `studio:ci-render` (14 checks: real PNG 1080×1920 signature/decode; 45-frame H.264 yuv420p 1080×1920 30 fps with AAC, ffmpeg full decode) and `studio:acceptance` (76 checks incl. real timeline trim drags and the 450-frame project), and uploads evidence artifacts. Local full gates: 238 unit tests, 208 + 129 Studio E2E, 76 acceptance, 30 release checks, 12 perf checks (60 s / 129 elements, 26.9 fps), 8 template/orientation PNGs. CI run: `https://github.com/hb-time/TechShortStudio/actions/runs/51510337478`. |

Release conclusion: **GO for the local desktop release** once the linked CI
run is green; no account/cloud/multi-tenant features were added and no
deployment was performed.


## Commands actually run

```text
npm ci
npx tsc --noEmit
npm run lint
npm run format:check
npm test                                     # 30 files / 238 tests
npm run validate -- examples/*.json          # includes studio-3-0-acceptance
npm run lint:design:strict -- 6 examples
npm run studio:build
npm run studio:smoke                         # Chromium, 13 checks
npm run studio:e2e                           # 208 + 129 checks
npm run studio:acceptance                    # 76 checks (450-frame project + real trim drags)
npm run studio:release                       # 30 checks (asset cache + real audio trim)
npm run studio:perf                          # 12 checks (60s/129 elements)
npm run studio:ci-render                     # 14 checks (real PNG + 45-frame MP4)
npm run verify:visuals                       # 8 real PNGs: 5 templates + 3 orientations
```

CLI export evidence:

```text
npx tsx scripts/still.ts --spec examples/studio-3-0-acceptance.json --frame 45 --out out/acceptance-frame45.png
npx tsx scripts/render.ts --spec examples/studio-3-0-acceptance.json --out out/acceptance.mp4
npx tsx scripts/qa.ts --file out/acceptance.mp4 --spec examples/studio-3-0-acceptance.json
→ 13 通过 / 0 失败：h264, 1080×1920, 30.0 fps, yuv420p, 450 frames, 15.000s,
  AAC 48kHz, −15.4 LUFS, −1.2 dBTP
```

Studio-queue evidence (`studio30.e2e.ts`):

- Preflight: Node network interfaces + ffmpeg + ffprobe + output write test +
  resources + real browser launch, each with READY / NEEDS_SETUP / BLOCKED
  status and per-check diagnostics; auto-download is never reported as success.
- Still frame 45 through `/api/render/jobs`: completed, ffprobe 1080×1920.
- Full 450-frame video through `/api/render/jobs`: completed, ffprobe H.264
  1080×1920, 450 frames, 15.00s, AAC audio track.
- Studio still and CLI still of the same saved spec decode to identical RGB
  pixels at frame 45 (deterministic keyframe consistency).
- Save → reload → reopen keeps narration text, music volume, rotation 18° and
  the Chinese inline text.

## Real-browser matrix

| Engine | Full editing suite | Acceptance suite | Notes |
|---|---|---|---|
| Chromium 121 | 129 PASS | 76 PASS | current regression channel |
| Edge (local) | 129 PASS | not rerun | editing green |
| Firefox (Playwright 1589) | 129 PASS | 75 PASS | documented browser-native insertText contract for IME |
| WebKit (Playwright) | 129 PASS | 76 PASS | headless, not Safari real-device |

WebKit headless records one allowed `AudioContext is not supported` warning;
all other console/page errors are 0. Safari real device / iOS touch and audio
verification stays deferred by the maintainer decision (BLOCKED, no device).

## Known limits carried forward

- Safari real-device / iOS touch and audio verification remains deliberately deferred by the maintainer decision.
- Third-party Remotion license applies to Remotion itself; this repo is a
  personal project under Remotion's Free License. Company-size use must check
  Remotion terms.
- Agreement: no account/cloud/multi-tenant features were added.

## P0 production readiness (asset snapshots + render preflight)

Render jobs now freeze the complete `public/` tree at submit time into a content-addressed snapshot
(`studio/renders/assets/<version>/public`, atomic temp-dir rename, per-version lock, `.snapshot-ok`
with file list). Queue mutation cannot alter a submitted job; retry reuses the original snapshot and
fails with an actionable 410 if it was reclaimed instead of silently switching to current assets.
Reference counts are derived from retained jobs and unreferenced snapshots are garbage-collected;
referenced snapshots are never deleted. Source assets are only read, never overwritten.

Preflight reports READY / NEEDS_SETUP / BLOCKED from real checks: network interfaces, ffmpeg/ffprobe,
output write, disk free space, memory/resources, current-spec missing assets, and an actual browser
launch. Exceptions are captured into failed check details rather than thrown as opaque errors.

Verified this round: `tests/assetSnapshots.test.ts` (3), `tests/renderPreflight.test.ts` (4),
`studio:release` 30 checks (retry reused original red snapshot), `studio:ci-render` 14 checks,
`studio:acceptance` 76 checks (preflight READY), `studio:e2e` 208+129. Full details and remaining
P1 gaps: `docs/studio/RELEASE_READINESS.md`.

## SVG Motion upgrade (post-3.0, schema 0.3)
The engine now contains a native, node-level SVG scene graph with property
tracks, path morph/follow, trim, defs gradients, dynamic clip/mask, repeater
stagger, node-tracking camera and curved branching flow. `schemaVersion` is
`0.3`; `0.1`/`0.2` projects migrate without data loss. Full feature matrix,
interpolation/conflict rules, demos and remaining limits are in
`docs/studio/SVG_MOTION.md`.

Executed gates for this upgrade (Chromium + ffmpeg/ffprobe):

- `npm run studio:svg-e2e` — **80/80 PASSED** (real import → editable-SVG
  asset replacement → Canvas anchor drag → Bezier anchor/control drag →
  reverse path → Timeline SVG node hierarchy + lane marquee → Canvas live
  evaluated-property panel → Timeline curve lane (cubic-bezier handles +
  preset + undo) → beat-snapped and
  unsnapped keyframe drag → keyframes → undo/redo → save/reopen → continue
  editing → Player reverse-seek determinism → queue/CLI identical decoded
  pixels → 45-frame MP4).
- `npm run studio:svg-perf` — **10/10 PASSED** (60 s / 101 nodes / 300 tracks:
  worst seek 24 ms, ≈26.75 fps playback, add-keyframe 288 ms, save 116 ms).
- `npm run studio:svg-demos` — 3 demos, each real PNG + 45-frame MP4,
  repeated-frame hashes equal.
- `npm test` — **273 tests passed**; existing `studio:e2e` 208+129,
  `studio:acceptance` 76 and `studio:perf` 12 remain green.

Evidence: `docs/studio/svg-motion/`. Known limitations (documented, not hidden):
bit-identical browser composite vs offline render (direct pixel comparison currently 0.27%
anti-aliasing difference), Firefox synthetic-IME automation uses the documented browser-native
contract, and Safari/iOS real-device checks remain BLOCKED. No account/cloud/multi-tenant
features were added and no release was published.

## Reproduction

```bash
npm ci
npm run studio:build
npm run studio:acceptance
npm run studio:release
npm run studio:ci-render
```

Outputs are written to `out/studio30-frame45.png` and
`out/studio30-acceptance.mp4` (git-ignored); summaries, screenshots and
reproducible evidence clips are in `docs/studio/`.


---

## 2027-01-02 current re-verification (engineering completion round)

Verification commit: `7446b70` (PR #1); remote CI run `https://github.com/hb-time/TechShortStudio/actions/runs/53202972131` (attempt 2) passed 12/12 jobs. This historical acceptance record's counts (238/273 tests) and release verdict were superseded by `FINAL_ACCEPTANCE.md` §0. Current tree re-verified:

- `npm run studio:acceptance` → **76 checks PASS** (450-frame project, real still + 450f H.264/AAC MP4, save/reopen, preflight READY).
- `npm run studio:e2e` → **208 + 130 checks PASS** and exits cleanly (no hang).
- `npm run studio:release` → **30 checks PASS**; `studio:ci-render` → **14 checks PASS**.
- `npm run studio:capabilities` → **38 checks PASS** (real Chromium Studio UI: cross-group custom-order stagger preview/cancel/apply/undo, editable preset params, bindings panel, retime keep/sync + music policy, follow-guide rebake, one-click 540×960 9s (270f) AAC preview export, built-in verification report).
- Unit tests: 45 files / 347 tests PASS; typecheck/lint/format PASS; `studio:web` health `3.0.0 staticReady true`.
- Full evidence and before/after matrix: `FINAL_ACCEPTANCE.md` §0.
- Manual 1× continuous audio-visual review and Safari/iOS real-device verification remain **BLOCKED**; engineering automated acceptance is PASS, formal release acceptance is PARTIAL/BLOCKED until those human/device checks are completed.


---

## Programatter Pack addendum (2027-01-02)

The historical 3.0 acceptance above is unchanged. The Programatter Pack
integration adds a controlled AI/PM Node interface on top of the same
VideoSpec / EditorCommand / StudioStore / RenderQueue engine:

- **PASS (automated)**: pack strict validate 41 matters; real PM Node contract
  18 checks incl. MCP stdio; 12 Programatter unit tests; real PM Node + Studio
  UI + Chromium + RenderQueue E2E **242 checks** covering production flows A–E
  (REST, Trammel, Product/Technical/Brand, AI/user collaboration, approval
  failure/reconnect/disk conflict); generated 90f MP4 evidence verified by
  built-in `studio.verifyJob`; shell `video.avReport` verified a real 90f
  preview.
- **BLOCKED**: manual normal-speed 1× audio-visual/subjective review and
  Safari/iOS real-device checks (unchanged).
- Details, evidence and commands: [`docs/programatter/ACCEPTANCE.md`](./docs/programatter/ACCEPTANCE.md)
  and [`FINAL_ACCEPTANCE.md`](./FINAL_ACCEPTANCE.md) §0.6.
