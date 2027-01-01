# GAPS · 两条直线，如何画出一个圆？

Honest split between **design decisions** and **Studio gaps**. No entry claims a test or a viewing session that did not happen.

---

## A. Design decisions (not bugs)

1. **The first stroke starts at 45°.** At θ=0 or 90° the rod is collinear with one rail: the circle closure and the pen change would be hidden inside the slot board. Starting at 45° keeps the closure and the f256 clamp on a diagonal rod. The circle is still one full 360° revolution.
2. **The trace is composited above the slot boards.** The pen writes across the slot (a hole), so the trail must stay continuous at the rail crossings; otherwise the circle has a 24 px hole at its top/bottom and the ellipse a gap at its extrema. The rod, sliders and pen remain above the trail, so the one occlusion at the clamp is still physical.
3. **The circle stays orange in the finale.** The same pen drew both curves. They are separated by weight and opacity (circle 0.78 / 2.4 px, ellipse 0.92 / 4.2 px) and by the type rows, not by a color change or a moved position — the geometry requires the same centre.
4. **The amplitude comparison is typographic, not floating rules.** Rules at 22 px collided with the ellipse/circle arcs at 375 px, so the comparison is carried by the final rows (`圆 · x L/2 · y L/2`, `椭圆 · x L/4 · y 3L/4`) plus the ½ / ¾ clamp marks. This is a deliberate size trade, not missing information.
5. **The 2.95× opening is a rod detail, not a needle-only macro.** The schema caps camera zoom at 3.0, and the pen is the rod midpoint, so the sliders sit 177 px from the pen at 2.95× and stay at the frame edges. A pen-only macro would require a >4× limit (engine change) or a masked opening; the current opening still shows the pen laying the first arc.
6. **The ellipse extrema sit on the vertical rail.** Both the circle and ellipse touch the rail at x=540. The trace is above the board (decision 2); the pen passage is stylised as a pen riding over the slot.
7. **The last 2 s are a slow drift, not a freeze.** Tagline f446–458, rows f486–518, underline to f544, camera 1.0→1.045. There is no long held still. It is still a closing statement, so motion is intentionally quiet.
8. **Captions are screen-space.** They stay readable through the 1.6× pause push; at f244 the caption sits on the empty lower paper, not on the rail (checked). They are not part of the SVG camera.
9. **The delivered retimed film uses `keep` mode and stays 554 frames.** The scene-scope retime shortens the ellipse chapter and shifts everything after it; `keep` preserves the scene duration, so the last 20 frames become a slightly longer tail. The delivered `retimed.mp4` is therefore 554 f in keep mode, while the new `sync` / `trim` strategies shrink it to 534 f (see Studio gap 3).
10. **The preview is a derived slice of the same project.** 180 f / 6.000 s, audio and captions removed, keyframes truncated at f180. It is not a separately authored film.
11. **375 px checks are frame samples, not a real-time human watch.** Frames were rendered from the real queue and inspected at 375 px plus pixel probes. No "I watched it on a phone at 1×" claim is made.
12. **The music is original synthesis.** No commercial track was used; the cue is deterministic (seeded), offline.

---

## B. Studio gaps (resolved in the 2027-01 engineering completion round)

1. **Linked pen/ellipse parameters — RESOLVED.** The trammel project now ships 7 parameter bindings (`penX` root at pen-x f256; pen-x f276/f553 and ellipse scale-x/y f256/f553 derived via `1 ± penX / 250`). Editing the root `pen-x` f256 value in the Inspector updates all six dependent keys in one transaction; one Undo restores all seven values and one Redo re-applies them. Safe expression evaluator, cycle/unknown diagnostics, dependency graph and unbind live in the Studio Bindings panel. Evidence: `tests/bindings.test.ts`, `tests/studioCapabilities.test.ts`, `studio:e2e/trammelDelivery` checks, `docs/studio/capabilities/`.
2. **Follow camera rebake — RESOLVED.** `rebakeFollowGuide` command + SVG Inspector "相机跟随引导关键帧重生成" panel samples the evaluated source node (`svgWorldCenter`, morph/trim/ancestor aware) across a follow action's frame range, clamps to the zoom viewport and writes compressed guide x/y tracks; one Undo reverts. Evidence: `tests/followGuide.test.ts`, `studio:capabilities` section [6].
3. **Scene retime never trims — RESOLVED.** `retimeSegment` supports `durationMode: keep | sync | trim`: trammel f276–f414 → f394 yields 554 frames in `keep` mode, 534 frames in `sync` and `trim` modes; SVG keys, linked events, camera zoom stages/path steps, captions, SFX, bindings and later-scene narration shift correctly. Evidence: `tests/musicPolicy.test.ts`, `tests/studioCapabilities.test.ts`, `studio:capabilities` section [5].
4. **Multi-field edits need multiple Undos — RESOLVED.** Generic `batch` command executes multiple editor commands atomically with rollback on failure and one history entry; bindings provide linked single-edit updates. Evidence: `tests/studioCapabilities.test.ts`, `tests/bindings.test.ts`.
5. **No numeric dependency view — RESOLVED.** Studio Bindings tab renders the dependency graph/edges, live values, expression editing, enable/disable, unbind, add-binding form and diagnostics (cycles/invalid expressions/missing targets). Evidence: `docs/studio/capabilities/capabilities-render-center.png` (Bindings steps in `studio:capabilities`), `tests/bindings.test.ts`.
6. **Render queue path allow-list — RESOLVED for previews.** One-click preview export derives a standalone preview spec (`derivePreviewSpec`) and saves it under `studio/exports/previews/`, renders to `out/previews/` with duration/resolution/mute/hide-caption options, and leaves the original project untouched; preview projects are readable via `openProject`. Evidence: `tests/preview.test.ts`, `tests/studioCapabilities.test.ts`, `docs/studio/capabilities/preview-project.json`, `preview-export.mp4`, `preview-verify-report.json`.
7. **No preview-export command — RESOLVED.** Render Center has a one-click preview export panel; `POST /api/render/preview` queues a real render job. Verified with a real 540×960 / 30-frame muted, caption-free H.264 preview through the Studio queue.
8. **Audio sync verified externally — RESOLVED.** Built-in `av-report` CLI, `POST /api/render/jobs/:id/verify` and Render Center job-card button produce a verification report: ffprobe metadata, SHA-256, EBU R128 loudness/true-peak checks, and event-vs-decoded-PCM onset sync with anomaly localization. Evidence: `src/compiler/avReport.ts`, `studio/server/avReport.ts`, `tests/avReport.test.ts`, `docs/studio/capabilities/preview-verify-report.json`.
9. **Music bed did not move with retime — RESOLVED.** Explicit music policies `keep` / `follow` / `trim` / `fit` are selectable in the retime UI and applied atomically; `analyzeMusicAccentAlignment` reports cue-to-beat distances for verification. Evidence: `src/compiler/musicPolicy.ts`, `tests/musicPolicy.test.ts`.
10. **Other GAPS items retained as design/operational notes.** Delivery-folder copies remain an external step (queue allow-list is `out/` + `studio/exports/`); authored camera shots remain a designed sweep unless the user explicitly runs "rebake guide keys"; audio sync/loudness verification is automated but human listening is still required for subjective review; Safari/iOS real-device verification remains BLOCKED.

## C. Residual risks

- The fine orange trail is ~1.4 px at 375 px on the circle and ~1.45 px on the ellipse. It is visible in the sampled frames and in the pixel probes, but a viewer on a low-brightness phone could find it thin. The film deliberately keeps a drafting-line weight rather than a thick marker.
- The ellipse and circle share the centre by geometry; "separate" in the brief is interpreted as visually distinguishable, not spatially offset. Moving them would violate "保持真实绘制位置和比例".
- The `½` / `¾` glyphs are 34 px in the 1080 frame (11 px at 375). The parameter rows carry the same information in words.
- The loudness was normalised at export (−15.1 LUFS, −2.8 dBTP). A platform re-encode can change the perceived level; that was not measured.
- The `keep`-mode retimed delivery keeps a 20 f tail by design (554 f); `sync`/`trim` modes shrink it to 534 f. The closure and all dependent cues move to f394 in both cases (verified in the retimed MP4 and tests).
- The 6.000 s preview stops at f180, before the circle closes (f207). It validates the motion language (macro → pull-back → two sliders → rod → trail) by design; closure and SFX are checked on the full film.
