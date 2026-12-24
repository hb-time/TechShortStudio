# TechShort Studio 3.0 — Acceptance Record

Date: 2026-12-24 (local). Basis: the Studio 3.0 release objective. This file
records only results that were actually executed in this repository; code
presence or documentation claims are not treated as acceptance.

## Status summary

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| P0.1 | Real render loop Player → saved VideoSpec → Remotion → PNG/MP4; configurable Chromium path; preflight; explicit environment diagnostics | **PASS** | `studio/server/renderPreflight.ts`; `GET /api/render/preflight`; `STUDIO_BROWSER_EXECUTABLE` / `REMOTION_BROWSER_EXECUTABLE`; `tests/studio30.test.ts`; `studio/e2e/studio30.e2e.ts` [6][7] (preflight OK + Studio still + 450-frame MP4) |
| P0.2 | Editable narration captions, music, voice lanes, multi-step camera path middle keyframes; move/trim/params; undo/redo; Inspector/JSON/Player sync | **PASS** | `updateNarration` / `updateMusic` commands + tests; `scaleActions`; `pathStepFrames` schema/compiler/validation; timeline drag code; `studio30.e2e.ts` [2][3][4] |
| P0.3 | Legacy migration, autosave + crash recovery, rotation transform, Chinese IME, narrow-window interaction | **PASS** | 0.1→0.2 migration tests (`tests/v02Schema.test.ts`); crash recovery in 208-check E2E; rotation schema/renderer/canvas/Inspector; IME composition guard; 1024-px layout check (`studio30.e2e.ts` [5]) |
| P0.4 | Real 15s / 30fps / 130 BPM (450 frames) project: edit, save/reopen, frame preview, PNG + AAC MP4; ffprobe, decode integrity, keyframe consistency, snapshot isolation, cancel/retry | **PASS** | `examples/studio-3-0-acceptance.json`; `docs/studio/evidence-studio30-still.png`; `docs/studio/evidence-studio30-clip.mp4`; ffprobe assertions in `studio30.e2e.ts`; Studio-vs-CLI decoded-pixel equality at frame 45; snapshot/cancel/retry covered by the 208-check Studio E2E |
| P1.5 | Multi-keyframe easing curve editing and interaction consistency | **PASS** | Per-step camera `pathEasing` presets/curves in Inspector with shared cubic-bezier editor; compiler uses per-step easing/bezier; `tests/studio30.test.ts` asserts compiled keyframes; `studio30.e2e.ts` selects a step and persists `pathEasing` to JSON with undo. Element actions keep their per-action curve editor and the shared evaluator. |
| P1.6 | 60s / 120+ element playback, timeline zoom, multi-select, drag, save performance with before/after timings | **PASS** | Same `examples/perf-60s-120.json` measured on pre-change build `e801fee` and current build: before open 580 / zoom 562 / 12-select 441 / drag 319 / dirty save 5 ms / 27.0 fps; after 577 / 549 / 432 / 306 / 4 ms / 27.25 fps (Δ −3 / −13 / −9 / −13 / −1 ms, +0.24 fps; within run noise, no regression). Raw JSON `docs/studio/perf-studio30.json` + baseline in `perf-baseline.json`. |
| P1.7 | Five templates, portrait/landscape, target browsers, unified version, license review | **PASS (evidence split)** | `npm run verify:visuals` renders 8 real PNGs with ffprobe: mechanism 1080×1920, comparison 1080×1920, code 1080×1920, product 1080×1920, data 1920×1080, plus 16:9 1920×1080 / 1:1 1080×1080 / 9:16 1080×1920 (`docs/studio/visuals/`, `verification.json`). Current 129-item suite passes on Edge 159 / Chromium 121 / Firefox 162 / WebKit 27.2 + smoke each. Version 3.0.0, MIT holder Lipo. Safari real device/iOS deferred. |

Overall: **PASS for all P0 items and P1.5/P1.6**. P1.7 splits into verified engine/browser/license evidence plus deferred Safari real device.

## Commands actually run

```text
npm ci
npx tsc --noEmit
npm run lint
npm run format:check
npm test                                     # 29 files / 232 tests
npm run validate -- examples/*.json          # includes studio-3-0-acceptance
npm run lint:design:strict -- 6 examples
npm run studio:build
npm run studio:smoke                         # Edge, 13 checks
npm run studio:e2e                           # 208 + 129 checks
npm run studio:acceptance                    # 63 checks (450-frame project)
npm run studio:perf                          # 12 checks (60s/129 elements)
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

- Preflight: Node + ffmpeg + ffprobe + browser (auto or pinned path) with
  per-check state and environment-vs-product wording.
- Still frame 45 through `/api/render/jobs`: completed, ffprobe 1080×1920.
- Full 450-frame video through `/api/render/jobs`: completed, ffprobe H.264
  1080×1920, 450 frames, 15.00s, AAC audio track.
- Studio still and CLI still of the same saved spec decode to identical RGB
  pixels at frame 45 (deterministic keyframe consistency).
- Save → reload → reopen keeps narration text, music volume, rotation 18° and
  the Chinese inline text.

## Real-browser matrix

| Engine | Full editing suite | Acceptance suite | Smoke |
|---|---|---|---|
| Edge 159 | 129 PASS | 63 PASS | 13 PASS |
| Chromium 121 | 129 PASS | not run (full suite is Edge-only) | 13 PASS |
| Firefox 162 | 129 PASS | not run (full suite is Edge-only) | 13 PASS |
| WebKit 27.2 | 129 PASS | not run (full suite is Edge-only) | 13 PASS |

WebKit headless records one allowed `AudioContext is not supported` warning;
all other console/page errors are 0. Safari real device / iOS touch and audio
verification stays deferred by the maintainer decision.

## Known limits carried forward

- Safari real-device / iOS touch and audio verification remains deliberately deferred by the maintainer decision.
- Third-party Remotion license applies to Remotion itself; this repo is a
  personal project under Remotion's Free License. Company-size use must check
  Remotion terms.
- Agreement: no account/cloud/multi-tenant features were added.

## Reproduction

```bash
npm ci
npm run studio:build
npm run studio:acceptance
```

Outputs are written to `out/studio30-frame45.png` and
`out/studio30-acceptance.mp4` (git-ignored); summaries and screenshots are in
`docs/studio/`.
