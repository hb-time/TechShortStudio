# 两条直线，如何画出一个圆？ · STORYBOARD

**Trammel of Archimedes** — 9:16, 1080×1920, 30 fps, **554 f / 18.467 s**, **130 BPM / 40 beats**, silent playback still readable.

Project: `project.json` (schema 0.3, one `mechanism` scene, SVG `trammel-stage`)
Preview: `preview-project.json` (same keyframes, 180 f / 6.000 s, no audio, no captions)

---

## 1. The mechanism on screen

```
A = O + (L cosθ, 0)          horizontal slot, y = 1000
B = O + (0, L sinθ)          vertical slot,   x = 540
|AB| = L = 500               rigid rod
P = (1−t) A + t B            pen clamp on the rod
    t = 0.5  → circle  r = L/2 = 250
    t = 0.75 → ellipse semi-axes L/4 = 125 and 3L/4 = 375
```

- `O = (540, 1000)`. Rails run x∈[30,1050] and y∈[500,1500].
- The rod is a real nested group at its midpoint `M=(A+B)/2`, `rotation = 180° − θ`; the pen is its child at local `x = (t−0.5)L`; a `pen-stylus` child counter-rotates by `−rodRotation` so the needle stays vertical.
- **The first stroke starts at θ=45°, not at 0°.** At θ=0/90° the rod lies inside one rail, so the closure and the pen change would be invisible. Starting 45° off the axes keeps the rod diagonal at both decisive poses and changes nothing in the geometry: the circle still closes after 360°.
- The ellipse trail is not a morph. `trail-ellipse` is the **same circle path** in a group at O, under `scaleX/scaleY = 2(1−t), 2t`. At t=0.75 that is (0.5, 1.5) → (125, 375). Its `trimEnd` is the *parameter* fraction θ/2π, so the stroke end and the pen are the same point on every frame; no arc-length approximation is involved.
- z-order: paper → grid → slot boards → **trail** (the pen writes across the slots) → sliders → rod → pen → finale overlay → type. The rod occludes the trace at the clamp, which is the one physically correct occlusion in the frame.

The four cardinal points the verifier measures are (790,1000), (540,1250), (290,1000), (540,750) for the circle and (665,1000), (540,1375), (415,1000), (540,625) for the ellipse.

---

## 2. Beats and sections

130 BPM → one beat 15 f (0.4615 s). 40 beats = 18.4615 s; the last 0.005 s is the 554th frame tail.

| # | Frames | Time | Beats | Shot | Camera | What happens |
|---|---|---|---|---|---|---|
| 1 | 0–69 | 0.00–2.30 | 0–5 | `cam-macro` | zoom 2.95 → 2.0 (f40) → 1.25 (f52) → 1.0 (f58), guide on the pen | 45° rod detail; the pen glides down and lays the first 17° of the circle; title enters at f58 and holds until f90 |
| 2 | 69–207 | 2.30–6.90 | 5–15 | `cam-circle` | 1.0 until f98, 1.3 by f116, 1.0 by f161, then full | both sliders reciprocate; the trail closes at f207 (beat 15), full frame, glow pulse + close SFX |
| 3 | 207–276 | 6.90–9.20 | 15–20 | `cam-pause` | 1.0 → 1.42 (f225) → 1.6 (f247) → 1.56 (f261) → 1.0 | pen stops; needle lifts 6 px, clamp slides 125 px along the diagonal rod to the 3/4 tick and seats at f256 (lock SFX); caption 1 |
| 4 | 276–414 | 9.20–13.80 | 20–30 | `cam-ellipse` | 1.0 → 1.22 (f316) → 1.24 (f346), guide on the pen to f340, then home → 1.0 at f414 | same rails, same rod, same stroke speed; the ellipse (125×375) grows; the circle drops to context weight; closure f414 (beat 30), close SFX; caption 2 |
| 5 | 414–554 | 13.80–18.47 | 30–40 | `cam-finale` | 1.0 → 1.02 → 1.035 → 1.045 | rails/rod/sliders dim; circle 0.78 / 2.4 px, ellipse 0.92 / 4.2 px; ½/¾ clamp marks; tagline f446–458; x/y parameter rows f486–518; underline draws to f544 |

The section boundaries land within one frame of beats 5, 15, 20, 30 and 40 (207 f = beat 14.95, 414 f = beat 29.95).

---

## 3. Camera language

| Shot | Frames | Start zoom | End zoom | Purpose |
|---|---|---|---|---|
| macro | 0–69 | 2.95 | 1.0 | pen/rod detail → the two rails exist |
| circle | 69–207 | 1.0 | 1.0 (1.3 mid) | track the pen, then pull back so both slider directions read |
| pause | 207–276 | 1.0 | 1.0 (1.6 mid) | push into the rod; the variable change is the only event |
| ellipse | 276–414 | 1.0 | 1.0 (1.24 mid) | follow the pen on the new curve; sliders stay in frame |
| finale | 414–554 | 1.0 | 1.045 | reveal both curves, then a slow drift, no freeze |

Every `camera` action is a real follow on a baked `guide-*` node (`exact` mode, `smoothingFrames: 0`). The guides were clamped to the 1080×1920 canvas at bake time, so no shot shows the paper edge. Hand-offs use fixed anchors (`macroStart`, `circleEnd`, `pausePen`, `ellipseStartPen`, `ellipseFollowEnd`) so a seek cannot jump the camera.

---

## 4. Keyframes that matter

- `slider-a-x`, `slider-b-y`, `rod-x`, `rod-y`, `rod-rotation` — one key per moving frame (0–207, 276–414), linear output. The rod endpoints equal A and B every frame (`|AB|−L ≤ 0.007 px`).
- `pen-x` — **5 keys**: `0, 232, 256, 276, 553`; 0 until f232, `settle` to 125 at the f256 lock, holds. This is the editable clamp.
- `ellipse-scale-x/y` — **4 keys**: `0, 232, 256, 553`; (1,1) until f232, `settle` to (0.5,1.5) at f256, holds. The pair must be edited with `pen-x` when the clamp moves (no binding in the engine).
- `trail-circle-trim`, `trail-ellipse-trim` (+ glow copies) — one key per drawing frame, `(θ−θ₀)/2π` and `(θ−θ₀−2π)/2π`; 0→1 exactly, monotone, no pre-roll.
- `pen-stylus-rotation` — `−rodRotation` every moving frame; `pen-lift-y` — 0 → −6 (f236–252) → 0 at f256.
- `trail-circle-opacity` 0.92 → 0.34 (during the second pass) → 0.78; `trail-circle-strokeWidth` 4.2 → 2.4; `trail-ellipse-opacity` 0 → 0.92 at f278.
- `mechanism-dim` rails 1→0.24, `rod-dim` 0.32, sliders 0.3, ticks 0.2, grid 0.26 at f432.
- `final-a/b` fade at f486/506 and rise 8 px at f498/518; `final-rule-2` scaleX 0→1 at f544.

The ellipse trail share of the pen is exact because both use θ; the verifier measured the trail end at the pen to **0.03 px** on the 1080 canvas.

---

## 5. Sound (original, synthesized offline)

- Bed: 10 bars of D-minor chamber cue at 130 BPM (felt piano / pizzicato / bowed pad / sub pulse), original synthesis, no samples.
- `trammel-slide` f232 — friction + seating bump, 0.3
- `trammel-lock` f256 — clamp detent and seat, 0.5
- `trammel-close-a` f207 — circle closure bloom + high chime, 0.46
- `trammel-close-b` f414 — ellipse closure, deeper chord, 0.52
- `trammel-final` f458 — finale chord and lock, 0.34
- Measured offsets against the encoded MP4: **+0.16 f** for all five (high-pass envelope, correlation 0.96–0.997).
- Loudness: −15.1 LUFS-I, true peak −2.8 dBTP.

---

## 6. 375 px readability

Frames sampled from the real queue at 375 px (`preview-frames/f*-375.png`, `contact-sheet.png`):

| Frame | What must read | Measured |
|---|---|---|
| f12 | pen + rod + both sliders, first arc | pen clamp 12 px, arc 1.5 px |
| f40 | both rails, two sliders, rod, pen, growing arc | sliders 20×14 px, rod 3 px, arc 1.5 px |
| f80 | title 2 lines + the full mechanism | title 26 px, trail 1.4 px, pen 12 px |
| f244 | lock change: rod, pen, caption | caption 14 px, pen 13 px |
| f340 | ellipse vs the faint circle | ellipse 1.45 px, circle 0.8 px |
| f414 | closed ellipse, rod still visible | 7/8 rim pixel probes |
| f553 | tagline + two x/y rows | tagline 25 px, rows 11 px |

No claim of a real-time human viewing session is made; the check is the rendered frame set at phone width plus pixel probes (see `GAPS.md`).
