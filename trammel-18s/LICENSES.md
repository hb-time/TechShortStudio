# LICENSES · 两条直线，如何画出一个圆？

## 1. Visuals

No external video, GIF, bitmap or footage is used. Every frame is the SVG element `trammel-stage` in `project.json` (17 top-level nodes / 49 tracks) evaluated by the engine and rendered with Remotion + Chromium to 1080×1920 H.264. Rails, sliders, rod, pen, grid, trails and type are all procedural. The only raster assets are the rendered frames in `keyframes*/` and `preview-frames/`.

## 2. Font

- The render uses `TechShort Sans` (`public/assets/fonts/techshort-sans.woff2`), a locally generated subset of **Noto Sans SC** (SIL Open Font License 1.1) built from the characters in this project (`scripts/make-font-subset.ts`, 794 chars, ~224 KB). The source font is the locally installed `NotoSansSC-VF.ttf`; **the font file is not redistributed in this package**. To reproduce, run `npx tsx scripts/make-font-subset.ts` with an OFL-licensed Noto Sans SC file.
- Monospace labels use the system `Consolas` stack (Windows/Chromium); no monospace font is embedded.

## 3. Music and SFX

- `assets/audio/trammel-130.mp3` — original 130 BPM mechanical chamber cue, 18.467 s / 10 bars / 40 beats, 48 kHz, MP3 192 kbps. Synthesised offline by `scripts/make-trammel-audio.ts` from oscillators and a seeded xorshift. **No samples, loops, third-party recordings or network calls.**
- `trammel-slide`, `trammel-lock`, `trammel-close-a`, `trammel-close-b`, `trammel-final` — original SFX from the same script.
- License for all six audio files: **CC0-1.0** (original work by this project).

## 4. Sources

| sourceId | Title | URL | Checked | Used for |
|---|---|---|---|---|
| `trammel` | Trammel of Archimedes — Wikipedia | https://en.wikipedia.org/wiki/Trammel_of_Archimedes | 2027-01-01 | A trammel with perpendicular slots and a fixed-length rod draws an ellipse; the midpoint pen draws a circle |
| `ellipse-compass` | Ellipse — Wikipedia | https://en.wikipedia.org/wiki/Ellipse | 2027-01-01 | For a rod of length L with ends on perpendicular axes, a point at fraction t traces the ellipse with semi-axes (1−t)L and tL |

Reference only. All on-screen text, geometry, music and scripts are original; no source text or imagery is copied.

## 5. Code

The generator, verifiers, Studio commands and E2E live in the TechShort Engine repository; the repository `LICENSE` applies to the code.
