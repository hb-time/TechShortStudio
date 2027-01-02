import { useEffect, useMemo, useRef, useState } from "react";
import { Thumbnail } from "@remotion/player";
import { compileSpec } from "../../../src/compiler/compile";
import { TechShortVideo } from "../../../src/engine/TechShortVideo";
import { VideoSpecSchema } from "../../../src/schema/spec";

/**
 * Offline Android frame renderer. The Android host sizes the render WebView to
 * the exact output pixels, drives `__techshortRenderSetSpec` and
 * `__techshortRenderSetFrame`, waits for the `TechShortRender.ready(token)`
 * callback, and captures the composited frame with PixelCopy.
 */
interface RenderBridge {
  ready(token: string): void;
  log?(message: string): void;
}

declare global {
  interface Window {
    TechShortRender?: RenderBridge;
    __techshortRenderSetSpec?: (specJson: string, token: string, assetBaseUrl?: string | null) => void;
    __techshortRenderSetFrame?: (frame: number, token: string) => void;
    __techshortRenderSetView?: (scale: number, translateX: number, translateY: number, token: string) => void;
    __techshortRenderResize?: () => void;
    __techshortRenderInfo?: () => string;
  }
}

interface ViewTransform {
  scale: number;
  x: number;
  y: number;
}

interface HarnessState {
  spec: unknown | null;
  frame: number;
  view: ViewTransform | null;
  assetBaseUrl: string | null;
  revision: number;
}

function log(message: string): void {
  try {
    window.TechShortRender?.log?.(message);
  } catch {
    // logging must never break rendering
  }
}

async function decodeImage(img: HTMLImageElement): Promise<void> {
  if (!img.complete) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        img.removeEventListener("load", done);
        img.removeEventListener("error", done);
        resolve();
      };
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
      window.setTimeout(done, 8000);
    });
  }
  try {
    await img.decode?.();
  } catch {
    // broken/missing image is handled by the composition's fallback
  }
}

async function waitForPaint(spec: unknown | null): Promise<void> {
  if (spec !== null) {
    try {
      await document.fonts?.ready;
    } catch {
      // fonts API unavailable
    }
    const images = Array.from(document.images);
    await Promise.all(images.map((img) => decodeImage(img)));
    const videos = Array.from(document.querySelectorAll("video"));
    await Promise.all(
      videos.map(
        (video) =>
          new Promise<void>((resolve) => {
            if (video.readyState >= 1) {
              resolve();
              return;
            }
            const done = () => resolve();
            video.addEventListener("loadedmetadata", done, { once: true });
            video.addEventListener("error", done, { once: true });
            window.setTimeout(done, 3000);
          }),
      ),
    );
  }
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

export function RenderHarness() {
  const [state, setState] = useState<HarnessState>({ spec: null, frame: 0, view: null, assetBaseUrl: null, revision: 0 });
  const latestToken = useRef<{ spec: string | null; frame: string | null; view: string | null }>({
    spec: null,
    frame: null,
    view: null,
  });

  useEffect(() => {
    window.__techshortRenderSetSpec = (specJson: string, token: string, assetBaseUrl?: string | null) => {
      latestToken.current.spec = token;
      try {
        const parsed = JSON.parse(specJson) as unknown;
        setState((previous) => ({
          ...previous,
          spec: parsed,
          frame: 0,
          view: null,
          assetBaseUrl: assetBaseUrl && assetBaseUrl.length > 0 ? assetBaseUrl : null,
          revision: previous.revision + 1,
        }));
      } catch (error) {
        log(`spec parse failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    };
    window.__techshortRenderSetFrame = (frame: number, token: string) => {
      latestToken.current.frame = token;
      setState((previous) => ({ ...previous, frame, revision: previous.revision + 1 }));
    };
    window.__techshortRenderSetView = (scale: number, x: number, y: number, token: string) => {
      latestToken.current.view = token;
      setState((previous) => ({ ...previous, view: { scale, x, y }, revision: previous.revision + 1 }));
    };
    window.__techshortRenderResize = () => {
      setState((previous) => ({ ...previous, revision: previous.revision + 1 }));
    };
    window.__techshortRenderInfo = () =>
      JSON.stringify({
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        dpr: window.devicePixelRatio,
        clientWidth: document.documentElement.clientWidth,
        clientHeight: document.documentElement.clientHeight,
      });
    window.dispatchEvent(new Event("resize"));
    return () => {
      delete window.__techshortRenderSetSpec;
      delete window.__techshortRenderSetFrame;
      delete window.__techshortRenderSetView;
      delete window.__techshortRenderResize;
    };
  }, []);

  // Re-render on viewport size changes driven by the host resizing the WebView.
  useEffect(() => {
    const onResize = () => setState((previous) => ({ ...previous, revision: previous.revision + 1 }));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const timeline = useMemo(() => {
    if (state.spec === null) return null;
    const parsed = VideoSpecSchema.safeParse(state.spec);
    if (!parsed.success) {
      log(`invalid spec: ${parsed.error.issues[0]?.message ?? "unknown"}`);
      return null;
    }
    const compiled = compileSpec(parsed.data);
    if (!compiled.ok) {
      log(`compile failed: ${compiled.diagnostics[0]?.message ?? "unknown"}`);
      return null;
    }
    return compiled.timeline;
  }, [state.spec]);

  useEffect(() => {
    let cancelled = false;
    const spec = state.spec;
    void (async () => {
      try {
        await waitForPaint(spec);
      } catch (error) {
        log(`paint wait error: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (cancelled) return;
      if (latestToken.current.spec) {
        const token = latestToken.current.spec;
        latestToken.current.spec = null;
        window.TechShortRender?.ready(token);
      }
      if (latestToken.current.frame) {
        const token = latestToken.current.frame;
        latestToken.current.frame = null;
        window.TechShortRender?.ready(token);
      }
      if (latestToken.current.view) {
        const token = latestToken.current.view;
        latestToken.current.view = null;
        window.TechShortRender?.ready(token);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [state.spec, state.frame, state.view, state.revision]);

  if (!timeline || state.spec === null) {
    return <div style={{ width: "100%", height: "100%", background: "#000" }} />;
  }
  const innerWidth = Math.max(1, window.innerWidth);
  const innerHeight = Math.max(1, window.innerHeight);
  const scale = state.view?.scale ?? Math.min(innerWidth / timeline.width, innerHeight / timeline.height);
  const translateX = state.view?.x ?? 0;
  const translateY = state.view?.y ?? 0;
  const inputProps = {
    spec: state.spec,
    debug: false,
    useSubsetFont: false,
    disableAudio: true,
    assetBaseUrl: state.assetBaseUrl,
  };
  return (
    <div
      style={{
        position: "fixed",
        left: 0,
        top: 0,
        width: timeline.width,
        height: timeline.height,
        transform: `translate(${translateX}px, ${translateY}px) scale(${scale})`,
        transformOrigin: "0 0",
        overflow: "hidden",
        background: "#000",
      }}
    >
      <Thumbnail
        component={TechShortVideo as unknown as React.ComponentType<Record<string, unknown>>}
        inputProps={inputProps}
        frameToDisplay={Math.max(0, Math.min(timeline.durationInFrames - 1, state.frame))}
        compositionWidth={timeline.width}
        compositionHeight={timeline.height}
        durationInFrames={timeline.durationInFrames}
        fps={timeline.fps}
        style={{ width: timeline.width, height: timeline.height }}
        noSuspense
        logLevel="error"
        errorFallback={() => <div style={{ width: "100%", height: "100%", background: "#500", color: "#fff" }}>render error</div>}
      />
    </div>
  );
}
