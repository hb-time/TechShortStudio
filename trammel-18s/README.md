# 两条直线，如何画出一个圆？ — 18.47 s delivery

Trammel of Archimedes. 9:16 · 1080×1920 · 30 fps · **554 f / 18.467 s** · 130 BPM / 40 beats. Warm paper, graphite mechanism, one orange pen; circle then ellipse with the same rails and the same rod.

```
final.mp4                    554 f / 18.467 s / AAC 48 kHz · −15.1 LUFS · −2.8 dBTP
preview-6s.mp4               180 f / 6.000 s · no audio · silent motion check
retimed.mp4                  554 f · ellipse pass f276→f394 (−20 f), everything after shifts
studio-operation-record.mp4  116 s real 1440×900 Studio session
project.json                 editable original spec (schema 0.3)
preview-project.json         derived 180 f silent spec
retimed-project.json         saved project after the scene retime
assets/audio/*.mp3           original CC0 music + 5 SFX
keyframes/                   23 frames of the final, 1080 px
keyframes-retimed/           f374/f394/f414 of the retimed cut + the lock-edited still
preview-frames/              6 × 1080 + 6 × 375 of the preview
contact-sheet.png            19 frames at 375 px, 5×4
verify-geometry.json         23 checks · 0 failures
verify-pixels.json           30 checks · 0 failures (pixels + audio, incl. retimed)
verify-retimed.json          12 per-frame checks of the compressed ellipse pass
verify-audio.json            the five SFX offsets and the loudness measurement
editing-evidence.json        64 recorded Studio checks (+ recording check in studio-e2e.log = 65)
studio-e2e.log               full console log of the delivery E2E
STORYBOARD.md · GAPS.md · VERIFY.md · LICENSES.md · SHA256SUMS.txt
```

## Open it

Studio: copy `project.json` to `studio/projects/` and open the project card, or run `npm run studio` and import it. The SVG element `trammel-stage` has every mechanism part as an editable node: `slider-a`, `slider-b`, `rod`, `pen`, `pen-stylus`, `trail-circle`, `trail-ellipse`, etc. The pen clamp is 5 keys (`pen-x`), the ellipse is the same circle path under `ellipse-scale-x/y`, and the camera is five real follow chapters on `guide-a…e`.

## Geometry in one line

`A=(L cosθ,0)`, `B=(0,L sinθ)`, `|AB|=L`, `P=(1−t)A+tB`; `t=0.5` → circle r=L/2, `t=0.75` → ellipse 125×375. The first stroke starts at θ=45° so the closure and the f256 clamp sit on a diagonal rod (at θ=0 the rod would be hidden inside the rail). The ellipse trail is the affine image `(2(1−t), 2t)` of the same circle path — no morph.

## How it was checked

- Frame-by-frame evaluator: rod endpoints equal A/B (0.0068 px), rails 0.0000, pen 0.0038, trail end 0.034 px on the 1080 canvas; closures at f207 / f414; 3:1 axes.
- Encoded MP4 pixels: orange at the pen on 11 frames; drawn/undrawn boundary 0 px beyond; 8/8 and 7/8 rim probes at the closures; 375 px probes.
- Audio: all five SFX at **+0.16 f** against the MP4 (high-pass envelope, corr 0.96–0.997).
- Studio E2E: real linked clamp edit (t 0.75→0.70 via root `penX` binding, 7 keyframes updated in one transaction, 0.005–0.015 px trail end, 7:3 axes); one linked Undo/Redo; scene retime −20 f with camera/SFX/caption follow; save/reopen; forward play + reverse seek; queue stills and the retimed film; screen recording (65 checks).
- Repository-wide `npm test`: 45 files / 347 tests pass; `npx tsc --noEmit` clean; `validate.ts` 0 errors/0 warnings on both specs.

See `VERIFY.md` for numbers, `GAPS.md` for design decisions and Studio gaps, `STORYBOARD.md` for beats/shots/keyframes, `LICENSES.md` for assets.
