package com.techshort.studio;

import android.util.Log;
import android.webkit.JavascriptInterface;

/**
 * Bridge injected into the dedicated render WebView. The render page calls
 * {@link #ready(String)} after React has committed the requested frame, fonts
 * and images are decoded, and two animation frames have passed.
 */
public final class TechShortRenderBridge {
    public interface Host {
        void onRenderPageReady(String token);
    }

    private final Host host;

    public TechShortRenderBridge(Host host) {
        this.host = host;
    }

    @JavascriptInterface
    public void ready(String token) {
        host.onRenderPageReady(token);
    }

    @JavascriptInterface
    public void log(String message) {
        Log.i("PmTechShort", "render " + message);
    }
}
