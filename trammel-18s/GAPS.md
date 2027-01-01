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
9. **The retimed film keeps 554 frames.** The scene-scope retime shortens the ellipse chapter and shifts everything after it; the engine only grows a scene, never trims it, so the last 20 frames become a slighter longer tail. The delivered `retimed.mp4` is therefore 554 f, not 534 f (see Studio gap 3).
10. **The preview is a derived slice of the same project.** 180 f / 6.000 s, audio and captions removed, keyframes truncated at f180. It is not a separately authored film.
11. **375 px checks are frame samples, not a real-time human watch.** Frames were rendered from the real queue and inspected at 375 px plus pixel probes. No "I watched it on a phone at 1×" claim is made.
12. **The music is original synthesis.** No commercial track was used; the cue is deterministic (seeded), offline.

---

## B. Studio gaps (observed, not patched)

1. **No binding between `pen` local x and the ellipse scale pair.** The visual truth is `scale = (2(1−t), 2t)`, but Studio stores `pen-x` and `ellipse-scale-x/y` as independent tracks. A clamp move therefore needs seven field edits (256/276/553 × pen-x, 256/553 × both scales). The delivery E2E did exactly that and proved the edited trail follows the moved clamp to 0.015 px. The engine was not changed; a "linked key" constraint would be a real feature request.
2. **The follow camera is baked to authored guide keys.** After a clamp edit the camera keeps its authored sweep; it does not re-follow the moved pen. For this film that is correct (the camera is a designed shot), but a user expecting "follow the edited object" must re-bake the guide. There is no "rebake guides" command in the UI.
3. **A scene retime never trims the scene.** `retimeSegment` grows `durationFrames` when content exceeds it, but does not shrink it when the segment shortens. The −20 f retime leaves a 20 f tail at 554 f. A "trim scene to last action" command does not exist; we deliberately did not fake one by editing `durationFrames` by hand.
4. **Multi-field edits are multi-command.** Each keyframe value is one undo step, so the seven-field clamp edit needs seven Undos (verified) rather than one atomic "link group" undo.
5. **No numeric dependency view.** The Inspector shows tracks and keys but not "this scale pair is the affine image of that pen x". The relationship is documented in `STORYBOARD.md` and checked by the verifier, not surfaced in the UI.
6. **The render queue path allow-list is `out` and `studio/exports`.** Delivery copies are made after the queue render; the UI cannot write directly to a delivery folder. (Operational, not a visual gap.)
7. **No preview-export command.** The 6 s silent preview is generated by a script that derives the spec (truncate keyframes/actions, strip audio/captions). The Studio queue renders it, but the derivation is not a UI action.
8. **Audio sync is verified externally.** There is no built-in event-vs-waveform report; the verifier high-pass correlates the encoded MP4 against each SFX (all five at +0.16 f). The engine's audio scheduling itself was not changed.
9. **The music bed does not move with a scene retime.** It is one asset spanning the scene, not an event; the retime warps SFX, camera, captions and SVG keys, but not the cue. The retimed cut is an editorial/engine test; a re-scored mix would need a new 18.4 s cue.

---

## C. Residual risks

- The fine orange trail is ~1.4 px at 375 px on the circle and ~1.45 px on the ellipse. It is visible in the sampled frames and in the pixel probes, but a viewer on a low-brightness phone could find it thin. The film deliberately keeps a drafting-line weight rather than a thick marker.
- The ellipse and circle share the centre by geometry; "separate" in the brief is interpreted as visually distinguishable, not spatially offset. Moving them would violate "保持真实绘制位置和比例".
- The `½` / `¾` glyphs are 34 px in the 1080 frame (11 px at 375). The parameter rows carry the same information in words.
- The loudness was normalised at export (−15.1 LUFS, −2.8 dBTP). A platform re-encode can change the perceived level; that was not measured.
- The retimed delivery has a 20 f tail by engine behaviour; the closure and all dependent cues still move to f394 (verified in the retimed MP4).
- The 6.000 s preview stops at f180, before the circle closes (f207). It validates the motion language (macro → pull-back → two sliders → rod → trail) by design; closure and SFX are checked on the full film.
