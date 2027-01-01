# Contributing

Thanks for helping improve TechShort Engine. This project is a local,
deterministic Remotion video engine plus a local Studio workbench. Please keep
changes focused on correctness, reproducibility, and the data contract.

## Setup

Requirements: Node.js >= 20 (CI covers 20 and 24), npm, git. Rendering needs
ffmpeg/ffprobe on `PATH`, and a local Chromium/Chrome/Edge for Studio previews.

```bash
npm ci
npm run typecheck
npm run lint
npm run format:check
npm test
npm run validate -- examples/rest-api.json
npm run lint:design:strict -- examples/rest-api.json
```

`npm install` works too, but `npm ci` is the reproducible path because
`package-lock.json` is committed.

## Repository rules

- `AGENTS.md` is the content/design/engineering contract. Read it before
  changing templates, timing, assets, or rendering.
- Rendering must stay deterministic: integer frames, no `Math.random`,
  `Date.now`, CSS animations/keyframes, timers, or network fetches inside the
  renderer. ESLint enforces several of these rules.
- `VideoSpec` JSON is the single source of truth. Schema changes belong in
  `src/schema/`, the compiler, docs, and tests together. New fields should be
  optional and backwards compatible unless a schema version bump is agreed.
- Keep the Studio local-only: no accounts, cloud backends, multi-tenancy, or
  telemetry.
- Every user-visible asset must have a license and attribution. Generated
  audio/vector assets are CC0; do not add third-party media without checking
  redistribution rights.
- Do not commit secrets, tokens, private recordings, caches, render outputs,
  `studio/projects/` content, or `public/assets/voice/` (git-ignored).

## Tests

- Unit tests live in `tests/**/*.test.ts` and run with `npm test`.
- Pure editor transactions live in `studio/src/commands.ts` and are covered by
  `tests/studioCommands.test.ts`; add a case for every new command or guard.
- Studio E2E uses real browsers and real Remotion rendering:
  `npm run studio:e2e` (Edge by default). Cross-browser runs:

  ```bash
  $env:STUDIO_E2E_BROWSER="chromium"   # or firefox / webkit
  node node_modules/tsx/dist/cli.mjs studio/e2e/editing.e2e.ts
  ```

  Override browser binaries with `STUDIO_EDGE_PATH` or
  `STUDIO_CHROMIUM_PATH` if they are not in the default locations.

- Capability E2E: `npm run studio:capabilities` (cross-group stagger, preset
  params, bindings, retime/music policy, guide rebake, standalone preview
  export, built-in verification report). `npm run studio:memory` probes memory;
  `npm run av-report -- --file <mp4> --spec <json>` checks probe/loudness/A/V
  sync on a delivered MP4.
- CI: `.github/workflows/ci.yml` runs on pull_request and push to master
  (Node 20/24 check matrix + smoke + render + editing + release + feature +
  perf/scroll/memory + motion product/technical/brand + capabilities);
  `nightly.yml` reuses it daily; `release.yml` runs it on `v*` tags/manual and
  packages evidence with SHA256SUMS.
- If a change affects rendering output, include a still or short clip plus the
  ffprobe result in `docs/studio/` and update `docs/verification.md` with real
  numbers.

## Commits and review

- One logical change per commit; describe what was verified, not only what was
  edited.
- Do not push to a remote, publish packages, or rewrite history without the
  maintainer's explicit approval.
- Keep generated evidence current: if counts change, update README / docs /
  ROADMAP in the same commit.
- By contributing you agree that your contribution is licensed under the
  repository's MIT license. No CLA is required unless the maintainer adds one.

## Questions

Open an issue with the command you ran, the observed output, and whether the
problem is local-only (no network/credentials) so it can be reproduced.
