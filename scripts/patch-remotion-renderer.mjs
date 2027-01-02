#!/usr/bin/env node
/**
 * Workaround for a @remotion/renderer 4.0.551 lifecycle bug.
 *
 * When a render is cancelled before `internalRenderFramesRaw` finishes
 * preparing its server and browser, its Promise.race rejects before the
 * cleanup array is populated. The late setup path then still starts
 * `innerRenderFrames()` and `cycleBrowserTabs()` even though the browser is
 * being closed. The tab-cycling timeout is never stopped, throws
 * "Protocol error (...): Target closed" or spins on an empty page list every
 * 200ms forever, and keeps the Node process alive after a cancelled render.
 *
 * Two minimal guards are applied:
 * 1. In `renderFrames`, remember cancellation during setup and abort the late
 *    setup path (cleaning up the offthread server) instead of starting a render.
 * 2. In `cycleBrowserTabs`, stop rescheduling once the browser target is gone.
 *
 * The patch is idempotent and fails loudly if the expected code shape changes.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cycleMarker = "techshort-remotion-tab-cycle-fix";
const earlyCancelMarker = "techshort-remotion-early-cancel-fix";

const cjsRenderer = resolve(root, "node_modules/@remotion/renderer/dist");
const esmBundle = resolve(cjsRenderer, "esm/index.mjs");

const targets = [
  {
    file: resolve(cjsRenderer, "cycle-browser-tabs.js"),
    marker: cycleMarker,
    find: `                .catch((err) => logger_1.Log.error({ indent, logLevel }, err))
                .finally(() => {
                if (!stopped) {
                    set();
                }
            });`,
    replace: `                .catch((err) => {
                // ${cycleMarker}: stop once the browser connection is gone, otherwise
                // this timeout reschedules forever after an early cancellation.
                if (!flaky_errors_1.isTargetClosedErr(err)) {
                    logger_1.Log.error({ indent, logLevel }, err);
                }
                stopped = true;
            })
                .finally(() => {
                if (!stopped) {
                    set();
                }
            });`,
  },
  {
    file: esmBundle,
    marker: cycleMarker,
    find: `      }).catch((err) => Log.error({ indent, logLevel }, err)).finally(() => {
        if (!stopped) {
          set();
        }
      });`,
    replace: `      }).catch((err) => {
        // ${cycleMarker}: stop once the browser connection is gone, otherwise
        // this timeout reschedules forever after an early cancellation.
        if (!isTargetClosedErr(err)) {
          Log.error({ indent, logLevel }, err);
        }
        stopped = true;
      }).finally(() => {
        if (!stopped) {
          set();
        }
      });`,
  },
  {
    file: resolve(cjsRenderer, "render-frames.js"),
    marker: earlyCancelMarker,
    find: `    const openedPages = [];
    let browserReplacer = null;
    return new Promise((resolve, reject) => {`,
    replace: `    const openedPages = [];
    let browserReplacer = null;
    // ${earlyCancelMarker}: track cancellation that races with setup.
    let cancelledBeforeSetup = false;
    return new Promise((resolve, reject) => {`,
  },
  {
    file: resolve(cjsRenderer, "render-frames.js"),
    marker: earlyCancelMarker,
    find: `                cancelSignal === null || cancelSignal === void 0 ? void 0 : cancelSignal(() => {
                    rej(new Error(make_cancel_signal_1.cancelErrorMessages.renderFrames));
                });`,
    replace: `                cancelSignal === null || cancelSignal === void 0 ? void 0 : cancelSignal(() => {
                    cancelledBeforeSetup = true;
                    rej(new Error(make_cancel_signal_1.cancelErrorMessages.renderFrames));
                });`,
  },
  {
    file: resolve(cjsRenderer, "render-frames.js"),
    marker: earlyCancelMarker,
    find: `            ]).then(([{ server: openedServer, cleanupServer }, pInstance]) => {
                var _a;
                const { serveUrl, offthreadPort, sourceMap, downloadMap } = openedServer;`,
    replace: `            ]).then(([{ server: openedServer, cleanupServer }, pInstance]) => {
                var _a;
                if (cancelledBeforeSetup) {
                    Promise.resolve(cleanupServer(false)).catch(() => undefined);
                    return;
                }
                const { serveUrl, offthreadPort, sourceMap, downloadMap } = openedServer;`,
  },
  {
    file: esmBundle,
    marker: earlyCancelMarker,
    find: `  const openedPages = [];
  let browserReplacer = null;
  return new Promise((resolve, reject) => {`,
    replace: `  const openedPages = [];
  let browserReplacer = null;
  // ${earlyCancelMarker}: track cancellation that races with setup.
  let cancelledBeforeSetup = false;
  return new Promise((resolve, reject) => {`,
  },
  {
    file: esmBundle,
    marker: earlyCancelMarker,
    find: `        cancelSignal?.(() => {
          rej(new Error(cancelErrorMessages.renderFrames));
        });`,
    replace: `        cancelSignal?.(() => {
          cancelledBeforeSetup = true;
          rej(new Error(cancelErrorMessages.renderFrames));
        });`,
  },
  {
    file: esmBundle,
    marker: earlyCancelMarker,
    find: `      ]).then(([{ server: openedServer, cleanupServer }, pInstance]) => {
        const { serveUrl, offthreadPort, sourceMap, downloadMap } = openedServer;`,
    replace: `      ]).then(([{ server: openedServer, cleanupServer }, pInstance]) => {
        if (cancelledBeforeSetup) {
          Promise.resolve(cleanupServer(false)).catch(() => undefined);
          return;
        }
        const { serveUrl, offthreadPort, sourceMap, downloadMap } = openedServer;`,
  },
];

let changed = 0;
for (const target of targets) {
  if (!existsSync(target.file)) {
    throw new Error(`[patch-remotion-renderer] missing expected file: ${target.file}`);
  }
  const before = readFileSync(target.file, "utf8");
  if (before.includes(target.replace)) continue;
  if (!before.includes(target.find)) {
    throw new Error(
      `[patch-remotion-renderer] expected Remotion code shape not found in ${target.file}; ` +
        "update or remove the workaround after upgrading @remotion/renderer",
    );
  }
  writeFileSync(target.file, before.replace(target.find, target.replace), "utf8");
  changed += 1;
}

console.log(`[patch-remotion-renderer] ${changed === 0 ? "already patched" : `applied ${changed} patch hunk(s)`}`);
