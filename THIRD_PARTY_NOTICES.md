# Third-party notices

This repository contains original code, locally generated demo assets, and one
bundled third-party executable (`tools/pm-node/`, MIT) used to run the
Programatter Pack. It does not vendor third-party source code, fonts, or media.

## npm dependencies

Dependencies are installed from npm and are **not** committed to this
repository. Each package keeps its own license in `node_modules` and in the
lockfile metadata. Check the exact license of every package before publishing
or redistributing artifacts.

Notable licenses observed in `package.json` / package metadata at the time of
writing:

| Package | License |
|---|---|
| `remotion`, `@remotion/player`, `@remotion/cli`, `@remotion/bundler`, `@remotion/renderer` | Remotion License (`SEE LICENSE IN LICENSE.md`, not MIT). Read `node_modules/remotion/LICENSE.md` and <https://www.remotion.dev/license>. This repository is maintained as a personal project by an individual; Remotion's Free License covers individual use, including commercial videos. If you are a for-profit organization above Remotion's size threshold, obtain a company license. |
| `react`, `react-dom`, `zod`, `codehike`, `vite`, `vitest`, `eslint` | MIT |
| `typescript`, `playwright-core` | Apache-2.0 |
| `subset-font` | BSD-3-Clause |

`typescript-eslint` and `@eslint/js` keep their own upstream licenses; consult
their package metadata. This table is a pointer, not a replacement for the
license texts shipped with each package.

## Bundled PM Node binary

`tools/pm-node/pm-node-linux-x64.bin` is a stripped Linux x64 release binary of
`hb-pm-node` 0.1.0 (upstream commit `1da1eee`), licensed **MIT**; the license
text is included at `tools/pm-node/LICENSE`. It is used by the Programatter
Pack tests and local runs; `PM_NODE_BIN` can point at another official build.
The Programatter web client protocol code under `studio/src/pmNode/vendor/`
is an adapted copy of the official PM Node web SDK/overlay client (MIT).

`android/libs/hb-pm-node-android-0.1.0.aar` is the official `hb-pm-node` 0.1.0
Android library (Java facade + JNI `libpm_node.so` + DejaVu overlay fonts,
MIT) rebuilt from upstream commit `1da1eee` with
`android/patches/hb-pm-node-web-bridge-android.patch` (Web Bridge fallback in
the Android JNI app path). License text: `android/libs/PM-NODE-LICENSE.txt`.
The bundled overlay fonts are DejaVu Sans (license included in the AAR at
`assets/pmnode/fonts/LICENSE-DejaVu.txt`).

## Audio

All audio files in `public/assets/audio/` are generated locally by
`scripts/make-bgm.mjs` and `scripts/make-assets.mjs` (sine/chirp synthesis, no
third-party samples) and are released as **CC0-1.0**. Details:
[docs/assets.md](./docs/assets.md).

## Images

`public/assets/images/techshort-mark.svg` is an original vector mark created
for this project and released as **CC0-1.0**.

## Fonts

Fonts are **not distributed** in this repository. `npm run fonts` can generate a
local Noto Sans SC subset (SIL Open Font License 1.1) into
`public/assets/fonts/`, which is git-ignored. If you commit generated font
files, keep the OFL license and attribution with them.

## Voice-over WAV files

`npm run voiceover` writes Windows SAPI output to `public/assets/voice/`
(git-ignored). The voice is an operating-system component and is not
redistributed here. `examples/derived/rest-api-voice.json` references those
local-only files; rendering it requires generating your own replacement audio.

## External references

Examples cite MDN and RFC documents through `sources[].url` / `checkedAt`.
Only short factual references and citations are stored; no external page text
is bundled. Demo UIs, charts, and data are synthetic and labelled as such in
the specs.

## "No Code" / "No Decode"

No such additional license restriction is present in this repository, and none
has been added. MIT is the only project license. If the copyright holder wants
an extra restriction, the exact clauses must be supplied and their
compatibility with MIT confirmed before changing `LICENSE`; do not append
restrictions that contradict MIT.
