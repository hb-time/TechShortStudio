# Manual 1× Audio-Visual Review Checklist (BLOCKED in headless automation)

This checklist is intentionally separate from automated evidence. Frame
extraction, SSIM, pixel probes, headless playback and automated A/V sync reports
do **not** replace a human watching at normal speed and listening critically.

Status in the current headless environment: **BLOCKED — no human continuous
playback/listening session was performed.**

## Playable deliverables

| Work | Playable file | Spec |
|---|---|---|
| Product motion (15s) | `docs/studio/motion-design/product/product.mp4` | 1920×1080 / 30fps / 450f / H.264+AAC |
| Technical motion (30s) | `docs/studio/motion-design/technical/technical.mp4` | 1080×1920 / 30fps / 900f / H.264+AAC |
| Brand motion (10s) | `docs/studio/motion-design/brand/brand.mp4` | 1920×1080 / 30fps / 300f / H.264+AAC |
| Trammel original (18.47s) | `trammel-18s/final.mp4` | 1080×1920 / 30fps / 554f / H.264+AAC |
| Trammel retimed (18.47s) | `trammel-18s/retimed.mp4` | 1080×1920 / 30fps / 554f / H.264+AAC |
| SVG feature film (24.8s) | `docs/studio/svg-feature/svg-feature-film.mp4` | 1080×1920 / 30fps / 744f / H.264+AAC |
| Capability preview (9s) | `docs/studio/capabilities/preview-export.mp4` | 540×960 / 30fps / 270f / H.264+AAC |

## What to check at 1× speed (desktop + phone-width player)

- [ ] **Hook (0–2s)**: result/contradiction/observable phenomenon appears immediately; no long logo or generic intro.
- [ ] **Narrative causality**: input → action → state change → result → conclusion; nothing appears without traceable cause.
- [ ] **Composition / occlusion**: no unintended text/object overlap, no cropped titles/keys/labels, no HUD covering the active subject.
- [ ] **Visual unity**: palette, typography, card/stroke weights, caption style consistent within each work.
- [ ] **Pacing / rhythm**: information lands before it leaves; motion is fast, comprehension is not rushed; no dead air or unmotivated floating.
- [ ] **Motion**: camera moves anchored and finite; no jitter/pop/zoom jump at scene seams; follow/camera guides stay on the subject.
- [ ] **Captions / mobile readability**: 1–2 lines, inside safe area, readable at 375px portrait / 844px landscape; no caption covering the active subject.
- [ ] **Audio**: narration natural/clear; music/SFX balanced and ducked under voice; no clipping; sync perceived as tight.
- [ ] **Trammel specifics**: pen clamp edit, retimed ellipse closure at f394, SFX at 394/438, music accent alignment; compare `final.mp4` vs `retimed.mp4`.
- [ ] **Motion review records**: read `docs/studio/motion-design/{product,technical,brand}/review.json` and confirm/override each score and frame rationale.
- [ ] **Safari / iOS real device**: touch editing, inline IME, audio playback, layout at real device widths (separate **BLOCKED** item; headless WebKit is not a real-device claim).

## Sign-off record (to be filled by a human reviewer)

| Item | Reviewer | Date | Verdict | Notes |
|---|---|---|---|---|
| Product 15s 1× review | | | | |
| Technical 30s 1× review | | | | |
| Brand 10s 1× review | | | | |
| Trammel final/retimed 1× review | | | | |
| SVG feature 1× review | | | | |
| Subjective audio listening | | | | |
| Safari / iOS real device | | | | |
