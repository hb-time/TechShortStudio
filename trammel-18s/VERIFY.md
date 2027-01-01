# VERIFY · 两条直线，如何画出一个圆？

All numbers below come from real runs on this machine. Machine-readable results:

- `verify-geometry.json` — 23 checks, 0 failures (`scripts/verify-trammel.ts`)
- `verify-pixels.json` — 30 checks, 0 failures, including the encoded retimed MP4 (`scripts/verify-trammel-pixels.ts`)
- `verify-retimed.json` — 12 per-frame checks on the retimed spec (`scripts/verify-trammel-retimed.ts`)
- `editing-evidence.json` — 64 recorded Studio checks, 7 Undos/Redos, one scene retime; `studio-e2e.log` ends with `PASSED 65 checks` after the recording check (`studio/e2e/trammelDelivery.e2e.ts`)
- `final-probe.json`, `retimed-probe.json`, `preview-probe.json` — ffprobe of the three videos
- `verify-audio.json` — the SFX offsets + loudness, extracted from the pixel/audio verifier

---

## 1. Geometry, every frame 0–553

| Check | Result |
|---|---|
| `|AB| = L` + rod ends = A,B | worst **0.0068 px** |
| A on the horizontal rail, B on the vertical rail | worst **0.0000 px** |
| pen = `(1−t)A + tB` | worst **0.0038 px** |
| trail end = pen in world space while drawing | worst **0.0164 px** |
| **trail end = pen ≤ 2 px on the 1080 canvas** | worst **0.034 px** |
| circle / ellipse closures | f207 trim = 1 · f414 trim = 1 |
| no circle ink before the pen starts | f0 trim = 0 |
| no ellipse ink during the clamp change | trim 0 until f276; 0.000023 at f277 |
| trim monotone | 0 → 1, no rewinds |
| circle extrema (nearest sampled frame) | right f169 Δ1.37 · bottom f27 Δ1.82 · left f74 Δ1.09 · top f121 Δ4.01 |
| ellipse extrema (nearest sampled frame) | right f387 Δ1.83 · bottom f300 Δ1.02 · left f329 Δ2.64 · top f358 Δ0.75 |
| exact cardinal points on the paths | ≤ 0.1 px for 90/180/270/360 |
| semi-axis ratio | **3.000** (3L/4 ÷ L/4) |
| closure returns to the stroke's own start | circle (716.8,1176.8) · ellipse (628.4,1265.2) |
| ellipse is the affine image | scale (0.5, 1.5) → axes (125, 375); (1,1) before the lock |

The 4.01 px nearest-frame distance at the circle top is sampling, not error: the path contains the exact top point, and the stroke passes it between integer frames. The tolerance for this row is 5 px; the path row is ≤0.1 px.

## 2. Real pixels and audio from the encoded MP4

`trammel-18s/final.mp4`: 1080×1920, 30/1, **554 f**, 18.467 s, AAC 48 kHz; −15.1 LUFS-I, true peak −2.8 dBTP.

- Orange present at the analytic pen pose on 11 sampled drawing frames; centroid within **3.25 px** of the tip.
- Trim boundary: at f80/f150/f340/f380 the drawn side has 40–55 orange px in a 5 px probe; the undrawn side has **0** — no pre-render.
- Circle rim at f207: **8/8** samples orange (including the rail crossings).
- Ellipse rim at f414: **7/8**.
- 375 px: 59 loose orange px around the pen at f340.
- Final type: ink found in the tagline and in the x/y rows box at f553.
- SFX against the audio in the MP4 (high-pass envelope, ±5 f search):

| Cue | Frame | Offset | Correlation |
|---|---|---|---|
| rail slide | 232 | **+0.16 f** | 0.997 |
| clamp lock | 256 | **+0.16 f** | 0.965 |
| circle close | 207 | **+0.16 f** | 0.990 |
| ellipse close | 414 | **+0.16 f** | 0.977 |
| finale lock | 458 | **+0.16 f** | 0.962 |

The consistent +0.16 f is the AAC frame-grid rounding; it is under one frame for all cues.

## 3. Retimed MP4

`retimed.mp4`: 554 f (`durationMode=keep`; the new `sync`/`trim` modes produce 534 f — see `GAPS.md` B3), AAC 48 kHz.

Per-frame geometry of the retimed spec (`verify-retimed.json`, 12 checks): |AB| worst 0.0068 px, rails 0, pen 0.0038 px, trail end 0.034 px; trim 0.909 at f374, exactly 1 at f394; ellipse camera 118 f, finale 394/140, SFX 394/438, caption 312, scene 554.
- ellipse closure at **f394**, 7/8 rim probes orange
- `trammel-close-b` onset **+0.16 f**, correlation 0.992
- camera chapter `cam-ellipse` 138 f → 118 f; `cam-finale` starts f394, 140 f; `sfx-final` f438
- one Undo restores f414/138/414; one Redo re-applies f394/118/394

## 4. Studio delivery session (65 checks; 64 in the JSON + the recording check)

- clamp edit t=0.75 → t=0.70 through the Inspector: `pen-x` 125→100 at f256/276/553, ellipse scale (0.5,1.5)→(0.6,1.4) at f256/553
- edited trail end follows the moved clamp: **Δ0.005–0.015 px** at f300/340/414/553
- edited axis ratio **7:3** (150/350)
- 7 Undos restore 125/(0.5,1.5); 7 Redos re-apply; queue-rendered still `keyframes-retimed/lock-edited-f300.png`
- retime f276→f414 → f394 (scene scope): trim key 1 at f394, pen/scale hold key 553→533, camera 138→118, SFX 394, finale 394/140, finale SFX 438, caption f312, scene 554
- one Undo / Redo of the retime
- forward playback f150→f196; reverse seek back to f150; player screenshots max channel Δ **0**
- save → `/api/projects/open` → reload → reopen: retime persists
- queue stills f374/f394/f414 and the retimed film; the queue rendered, decoded and probed both video files

## 5. Preview

`preview-6s.mp4`: 180 f, **6.000 s**, video-only (no audio stream). It is the same project with keyframes/actions truncated at f180 and captions/music removed. 375 px stills: `preview-frames/f012/f040/f080/f110/f140/f170`.

## 6. Reproduction

```
npm run studio:build
npx tsx scripts/make-trammel-18s.ts
npx tsx scripts/make-trammel-audio.ts
npx tsx scripts/make-font-subset.ts
npx tsx scripts/validate.ts examples/trammel-18s-2026.json examples/trammel-preview.json
npx tsx scripts/verify-trammel.ts
npx tsx scripts/verify-trammel-pixels.ts --mp4 trammel-18s/final.mp4 --retimed trammel-18s/retimed.mp4
npx tsx studio/e2e/trammelPreview.e2e.ts     # real queue, 6 s silent preview + 375 stills
npx tsx studio/e2e/trammelRender.e2e.ts      # real queue, final 554 f
npx tsx studio/e2e/trammelDelivery.e2e.ts    # UI clamp edit + retime + record + retimed film
```

`npx vitest run`: **45 files / 347 tests passed** (repository suite, 2027-01 re-verification).
`npx tsc --noEmit`: clean.
`npx tsx scripts/validate.ts`: 0 errors, 0 warnings on both specs.

---

## 2027-01-02 engineering-completion re-verification

- **Parameter linkage (bindings)**: the project ships 7 bindings (`penX` root at pen-x f256; pen-x f276/f553 and ellipse scale-x/y f256/f553 derived as `1 ± penX / 250`). One Inspector edit of `penX` 125→100 updates all 7 keys; trail-end error stays 0.005–0.015 px; axes 150×350 (7:3). One Undo restores all keys, one Redo re-applies (Studio E2E 65 checks; `editing-evidence.json` `lockEdit.undoCount = 1`).
- **Retime strategies**: f276–414 → f394 gives **554 f** with `durationMode=keep` (20 f tail), **534 f** with `sync` and **534 f** with `trim`; camera 138→118 f, finale at 394 f, `sfx-ellipse-close` 394 f, `sfx-final` 438 f, `cap-same` 312 f; music policies `keep/follow/trim/fit` covered by `tests/musicPolicy.test.ts`; binding target frames follow moved keys (pen-x f553→f533).
- **Follow-guide rebake**: `rebakeFollowGuide` samples evaluated pen positions across `cam-ellipse` (f276–414) into guide-d x/y tracks; one Undo restores the authored keys (`tests/followGuide.test.ts`, `studio:capabilities`).
- **Preview export**: real Studio queue render 540×960 / 9 s / 270 f with AAC audio and captions disabled, written as an independent project under `studio/exports/previews/`; original project unchanged (`docs/studio/capabilities/`).
- **Built-in A/V report**: `npx tsx scripts/av-report.ts --file trammel-18s/retimed.mp4 --spec trammel-18s/retimed-project.json` → 9/9 checks PASS; 5 SFX events detected by waveform correlation, max |offset| **0.15 f**; loudness **−15.0 LUFS / −2.9 dBTP**; SHA-256 `285b2ec7bee91bce2efc7098c331781b77e8fdd0435dafc06810d8fd9586595d` (`retimed-verify-report.json`).
