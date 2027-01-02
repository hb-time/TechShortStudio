import { bytesToBase64 } from "./native";

/**
 * Route WebView blob/data downloads (storyboard Markdown, SRT, verification
 * JSON, etc.) through the Android host's MediaStore download saver. WebView
 * does not implement `<a download>` for blob: URLs, so without this bridge the
 * download buttons silently do nothing on Android.
 */
export function installMobileDownloadBridge(): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  try {
    const originalRevoke = typeof URL.revokeObjectURL === "function" ? URL.revokeObjectURL.bind(URL) : null;
    if (originalRevoke) {
      URL.revokeObjectURL = (url: string) => {
        window.setTimeout(() => originalRevoke(url), 30000);
      };
    }
  } catch {
    // ignore URL override failures
  }
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target as Element | null;
      const anchor = target?.closest?.("a[download]") as HTMLAnchorElement | null;
      if (!anchor) return;
      const native = window.TechShortNative;
      if (!native || typeof native.saveDownload !== "function") return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("javascript:")) return;
      event.preventDefault();
      event.stopPropagation();
      void (async () => {
        try {
          const url = new URL(href, window.location.href);
          const response = await fetch(url.href, { cache: "no-store" });
          if (!response.ok) throw new Error(`download HTTP ${response.status}`);
          const bytes = new Uint8Array(await response.arrayBuffer());
          const name = anchor.getAttribute("download") || url.pathname.split("/").pop() || "download";
          const mime = response.headers.get("content-type") || "application/octet-stream";
          const raw = native.saveDownload?.(name, bytesToBase64(bytes), mime) ?? "";
          const result = JSON.parse(raw) as { ok?: boolean; error?: string };
          if (!result.ok) throw new Error(result.error || "save failed");
        } catch (error) {
          // Keep failures visible in logcat/CDP instead of silently dropping them.
          console.error("download bridge failed", error);
        }
      })();
    },
    true,
  );
}
