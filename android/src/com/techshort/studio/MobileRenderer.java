package com.techshort.studio;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.media.Image;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.Gravity;
import android.net.Uri;
import android.view.PixelCopy;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Offline Android frame renderer and video encoder host.
 *
 * <p>Frames are rendered by the shared React/Remotion composition inside a
 * dedicated render WebView (`render.html`) sized to the exact output pixels,
 * captured from the window surface with PixelCopy and encoded with Android
 * MediaCodec (H.264 video + AAC audio via MediaMuxer).
 */
public final class MobileRenderer implements TechShortRenderBridge.Host {
    private static final String TAG = "PmTechShort";
    private static final long READY_TIMEOUT_MS = 20000;
    private static final long PAGE_TIMEOUT_MS = 20000;
    private static final int MAX_OUTPUT_DIMENSION = 3840;

    public interface EventSink {
        void emitRenderEvent(String eventJson);
    }

    private final Activity activity;
    private final File fsRoot;
    private final int webPort;
    private final EventSink sink;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Object readyLock = new Object();
    private final Set<String> readyTokens = new HashSet<>();
    private final AtomicInteger tokenSeq = new AtomicInteger(1);
    private final Set<String> cancelledJobIds = java.util.Collections.synchronizedSet(new HashSet<String>());
    private final Object pageLock = new Object();
    private volatile boolean pageLoaded = false;
    private volatile String activeJobId = null;
    private volatile boolean cancelRequested = false;
    private int savedRequestedOrientation = Integer.MIN_VALUE;

    private FrameLayout overlay;
    private WebView renderWebView;
    private int overlayWidth = 0;
    private int overlayHeight = 0;

    public MobileRenderer(Activity activity, File fsRoot, int webPort, EventSink sink) {
        this.activity = activity;
        this.fsRoot = fsRoot;
        this.webPort = webPort;
        this.sink = sink;
    }

    /** Must run on the UI thread. */
    public void attach() {
        if (overlay != null) return;
        overlay = new FrameLayout(activity);
        overlay.setBackgroundColor(Color.BLACK);
        overlay.setVisibility(View.GONE);

        renderWebView = new WebView(activity);
        renderWebView.setBackgroundColor(Color.BLACK);
        WebSettings settings = renderWebView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        renderWebView.addJavascriptInterface(new TechShortRenderBridge(this), "TechShortRender");
        renderWebView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isLocalRenderUri(request.getUrl());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !isLocalRenderUri(Uri.parse(url));
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                synchronized (pageLock) {
                    pageLoaded = true;
                    pageLock.notifyAll();
                }
                Log.i(TAG, "render webview loaded " + url);
            }
        });
        FrameLayout.LayoutParams webParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, Gravity.TOP | Gravity.START);
        overlay.addView(renderWebView, webParams);
        activity.addContentView(overlay, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    public void shutdown() {
        cancelActive();
        executor.shutdownNow();
        if (overlay != null && Looper.myLooper() == Looper.getMainLooper()) {
            overlay.setVisibility(View.GONE);
        }
    }

    public void startRender(final String requestJson) {
        executor.execute(new Runnable() {
            @Override
            public void run() {
                String jobId = "";
                try {
                    JSONObject request = new JSONObject(requestJson);
                    jobId = request.optString("jobId", "");
                    if (cancelledJobIds.remove(jobId)) {
                        emitCancelled(jobId);
                        return;
                    }
                    String kind = request.optString("kind", "still");
                    if ("still".equals(kind)) {
                        renderStill(request);
                    } else if ("video".equals(kind)) {
                        renderVideo(request);
                    } else {
                        throw new IllegalArgumentException("unknown render kind: " + kind);
                    }
                } catch (Throwable error) {
                    Log.e(TAG, "render failed", error);
                    if (cancelledJobIds.remove(jobId)) {
                        emitCancelled(jobId);
                    } else {
                        emitError(jobId, error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage());
                    }
                }
            }
        });
    }

    public void cancelRender(String jobId) {
        cancelledJobIds.add(jobId);
        if (activeJobId != null && activeJobId.equals(jobId)) {
            cancelRequested = true;
        }
    }

    private boolean isCancelled(String jobId) {
        return cancelRequested || (jobId != null && cancelledJobIds.contains(jobId));
    }

    private void cancelActive() {
        cancelRequested = true;
    }

    @Override
    public void onRenderPageReady(String token) {
        synchronized (readyLock) {
            readyTokens.add(token);
            readyLock.notifyAll();
        }
    }

    private String nextToken(String prefix) {
        return prefix + "-" + tokenSeq.getAndIncrement();
    }

    private void waitReady(String token, long timeoutMs) throws Exception {
        long deadline = System.currentTimeMillis() + timeoutMs;
        synchronized (readyLock) {
            while (!readyTokens.remove(token)) {
                long remaining = deadline - System.currentTimeMillis();
                if (remaining <= 0) throw new IllegalStateException("render page ready timeout: " + token);
                readyLock.wait(Math.min(remaining, 250));
            }
        }
    }

    private void ensurePageLoaded() throws Exception {
        synchronized (pageLock) {
            if (!pageLoaded) {
                final CountDownLatch started = new CountDownLatch(1);
                activity.runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (renderWebView != null) {
                            renderWebView.loadUrl("http://127.0.0.1:" + webPort + "/render.html");
                        }
                        started.countDown();
                    }
                });
                started.await(5, TimeUnit.SECONDS);
                long deadline = System.currentTimeMillis() + PAGE_TIMEOUT_MS;
                while (!pageLoaded) {
                    long remaining = deadline - System.currentTimeMillis();
                    if (remaining <= 0) throw new IllegalStateException("render page load timeout");
                    pageLock.wait(Math.min(remaining, 250));
                }
            }
        }
    }

    private void showOverlay(final int width, final int height) throws Exception {
        final CountDownLatch done = new CountDownLatch(1);
        final Exception[] failure = new Exception[1];
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    attach();
                    overlay.setVisibility(View.VISIBLE);
                    overlay.bringToFront();
                    FrameLayout.LayoutParams params = (FrameLayout.LayoutParams) renderWebView.getLayoutParams();
                    if (params == null) {
                        params = new FrameLayout.LayoutParams(width, height, Gravity.TOP | Gravity.START);
                    } else {
                        params.width = width;
                        params.height = height;
                        params.gravity = Gravity.TOP | Gravity.START;
                    }
                    renderWebView.setLayoutParams(params);
                    overlay.requestLayout();
                    overlayWidth = width;
                    overlayHeight = height;
                } catch (Exception error) {
                    failure[0] = error;
                } finally {
                    done.countDown();
                }
            }
        });
        done.await(10, TimeUnit.SECONDS);
        if (failure[0] != null) throw failure[0];
        // Give the WebView layout and compositor a moment to resize.
        Thread.sleep(250);
        String infoToken = nextToken("info");
        evalJs("window.__techshortRenderInfo && (function(){var t=window.__techshortRenderInfo(); TechShortRender.log(t); TechShortRender.ready(" + JSONObject.quote(infoToken) + ");})()");
        waitReady(infoToken, READY_TIMEOUT_MS);
    }

    private void hideOverlay() {
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (overlay != null) overlay.setVisibility(View.GONE);
            }
        });
        restoreOrientation();
    }

    private void restoreOrientation() {
        final int orientation = savedRequestedOrientation;
        if (orientation == Integer.MIN_VALUE) return;
        savedRequestedOrientation = Integer.MIN_VALUE;
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    activity.setRequestedOrientation(orientation);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private void evalJs(final String script) {
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (renderWebView != null) renderWebView.evaluateJavascript(script, null);
            }
        });
    }

    private boolean isLocalRenderUri(Uri uri) {
        return uri != null
                && "http".equals(uri.getScheme())
                && "127.0.0.1".equals(uri.getHost())
                && webPort > 0
                && uri.getPort() == webPort;
    }

    private void setSpec(String specJson, String assetBaseUrl) throws Exception {
        String token = nextToken("spec");
        evalJs(
                "window.__techshortRenderSetSpec("
                        + JSONObject.quote(specJson)
                        + ","
                        + JSONObject.quote(token)
                        + ","
                        + JSONObject.quote(assetBaseUrl == null ? "" : assetBaseUrl)
                        + ")");
        waitReady(token, READY_TIMEOUT_MS);
    }

    private void setFrame(int frame) throws Exception {
        String token = nextToken("frame");
        evalJs("window.__techshortRenderSetFrame(" + frame + "," + JSONObject.quote(token) + ")");
        waitReady(token, READY_TIMEOUT_MS);
        // Let the WebView compositor submit the updated frame before capture.
        Thread.sleep(40);
    }

    private void setView(double scale, double translateX, double translateY) throws Exception {
        String token = nextToken("view");
        evalJs("window.__techshortRenderSetView && window.__techshortRenderSetView(" + scale + "," + translateX + "," + translateY + "," + JSONObject.quote(token) + ")");
        waitReady(token, READY_TIMEOUT_MS);
        Thread.sleep(30);
    }

    private int[] screenSize() {
        DisplayMetrics metrics = activity.getResources().getDisplayMetrics();
        return new int[] { metrics.widthPixels, metrics.heightPixels };
    }

    private Bitmap captureComposedFrame(
            String jobId,
            int width,
            int height,
            int viewWidth,
            int viewHeight,
            double scaleCss,
            double density,
            boolean singleTile) throws Exception {
        if (singleTile) {
            if (isCancelled(jobId)) throw new IllegalStateException("render cancelled");
            return captureFrame(width, height);
        }
        Bitmap composed = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(composed);
        for (int tileY = 0; tileY < height; tileY += viewHeight) {
            for (int tileX = 0; tileX < width; tileX += viewWidth) {
                if (isCancelled(jobId)) {
                    composed.recycle();
                    throw new IllegalStateException("render cancelled");
                }
                int tileWidth = Math.min(viewWidth, width - tileX);
                int tileHeight = Math.min(viewHeight, height - tileY);
                setView(scaleCss, -tileX / density, -tileY / density);
                Bitmap tile = captureFrame(tileWidth, tileHeight);
                canvas.drawBitmap(tile, tileX, tileY, null);
                tile.recycle();
            }
        }
        canvas.setBitmap(null);
        return composed;
    }

    private Bitmap captureFrame(final int width, final int height) throws Exception {
        final CountDownLatch done = new CountDownLatch(1);
        final Bitmap[] result = new Bitmap[1];
        final int[] errorCode = new int[] { -1 };
        final int[] location = new int[2];
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    renderWebView.getLocationInWindow(location);
                } catch (Exception error) {
                    Log.e(TAG, "location failed", error);
                }
            }
        });
        Thread.sleep(20);
        final Rect src = new Rect(location[0], location[1], location[0] + width, location[1] + height);
        final Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    PixelCopy.request(activity.getWindow(), src, bitmap, new PixelCopy.OnPixelCopyFinishedListener() {
                        @Override
                        public void onPixelCopyFinished(int copyResult) {
                            errorCode[0] = copyResult;
                            if (copyResult == PixelCopy.SUCCESS) result[0] = bitmap;
                            done.countDown();
                        }
                    }, new Handler(Looper.getMainLooper()));
                } catch (Exception error) {
                    Log.e(TAG, "PixelCopy request failed", error);
                    done.countDown();
                }
            }
        });
        if (!done.await(15, TimeUnit.SECONDS)) throw new IllegalStateException("PixelCopy timeout");
        if (result[0] == null) {
            throw new IllegalStateException("PixelCopy failed code=" + errorCode[0] + " rect=" + src.flattenToString());
        }
        return result[0];
    }

    private File resolveOutput(String outputPath) throws Exception {
        if (outputPath == null) throw new IllegalArgumentException("missing outputPath");
        String normalized = outputPath.replace('\\', '/');
        while (normalized.startsWith("/")) normalized = normalized.substring(1);
        if (normalized.isEmpty() || normalized.contains("..") || normalized.indexOf('\0') >= 0) {
            throw new IllegalArgumentException("invalid outputPath");
        }
        if (!normalized.startsWith("out/") && !normalized.startsWith("studio/")) {
            throw new IllegalArgumentException("outputPath must be under out/ or studio/");
        }
        File file = new File(fsRoot, normalized);
        File parent = file.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IllegalStateException("cannot create output dir");
        String rootCanonical = fsRoot.getCanonicalPath();
        if (!file.getCanonicalPath().startsWith(rootCanonical + File.separator)) {
            throw new IllegalArgumentException("outputPath escapes mobile fs");
        }
        return file;
    }

    private void renderStill(JSONObject request) throws Exception {
        String jobId = request.optString("jobId", "");
        activeJobId = jobId;
        cancelRequested = false;
        int frame = request.optInt("frame", 0);
        int width = request.optInt("width", 1080);
        int height = request.optInt("height", 1920);
        validateOutputDimensions(width, height);
        String outputPath = request.getString("outputPath");
        Object specRaw = request.opt("spec");
        String specJson = specRaw instanceof String ? (String) specRaw : (specRaw == null ? "null" : specRaw.toString());
        String assetBaseUrl = request.optString("assetBaseUrl", "");
        int timelineWidth = request.optInt("timelineWidth", width);
        int timelineHeight = request.optInt("timelineHeight", height);
        Log.i(TAG, "renderStill job=" + jobId + " frame=" + frame + " size=" + width + "x" + height + " -> " + outputPath);
        long started = System.currentTimeMillis();
        ensureOrientationForCapture(width, height);
        ensurePageLoaded();
        if (isCancelled(jobId)) {
            hideOverlay();
            emitCancelled(jobId);
            return;
        }
        int[] screen = screenSize();
        int viewWidth = Math.min(width, screen[0]);
        int viewHeight = Math.min(height, screen[1]);
        double density = Math.min(width / (double) Math.max(1, timelineWidth), height / (double) Math.max(1, timelineHeight));
        double dpr = Math.max(1.0, activity.getResources().getDisplayMetrics().density);
        double scaleCss = density / dpr;
        boolean singleTile = width <= viewWidth && height <= viewHeight;
        Log.i(TAG, "renderStill viewport=" + viewWidth + "x" + viewHeight + " scaleCss=" + scaleCss + " singleTile=" + singleTile);
        showOverlay(viewWidth, viewHeight);
        setSpec(specJson, assetBaseUrl);
        if (isCancelled(jobId)) {
            hideOverlay();
            emitCancelled(jobId);
            return;
        }
        if (singleTile) setView(scaleCss, 0, 0);
        setFrame(frame);
        if (isCancelled(jobId)) {
            hideOverlay();
            emitCancelled(jobId);
            return;
        }
        Bitmap bitmap = captureComposedFrame(jobId, width, height, viewWidth, viewHeight, scaleCss, dpr, singleTile);
        File output = resolveOutput(outputPath);
        FileOutputStream stream = new FileOutputStream(output, false);
        try {
            if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)) throw new IllegalStateException("PNG encode failed");
        } finally {
            stream.close();
            bitmap.recycle();
        }
        hideOverlay();
        long elapsed = System.currentTimeMillis() - started;
        Log.i(TAG, "renderStill done job=" + jobId + " bytes=" + output.length() + " ms=" + elapsed);
        JSONObject data = new JSONObject();
        data.put("type", "done");
        data.put("jobId", jobId);
        data.put("kind", "still");
        data.put("file", outputPath);
        data.put("bytes", output.length());
        data.put("width", width);
        data.put("height", height);
        data.put("elapsedMs", elapsed);
        sink.emitRenderEvent(data.toString());
        activeJobId = null;
    }

    private static final class EncodedSample {
        final byte[] bytes;
        final long ptsUs;
        final int flags;

        EncodedSample(byte[] bytes, long ptsUs, int flags) {
            this.bytes = bytes;
            this.ptsUs = ptsUs;
            this.flags = flags;
        }
    }

    private static final class AudioEncodeResult {
        List<EncodedSample> samples = new ArrayList<>();
        byte[] csd0;
        boolean hasAudio;
    }

    private static byte[] readFileBytes(File file) throws Exception {
        long length = file.length();
        if (length > 512L * 1024 * 1024) throw new IllegalStateException("PCM file too large");
        byte[] data = new byte[(int) length];
        FileInputStream input = new FileInputStream(file);
        try {
            int offset = 0;
            while (offset < data.length) {
                int read = input.read(data, offset, data.length - offset);
                if (read < 0) break;
                offset += read;
            }
            if (offset != data.length) throw new IllegalStateException("short read reading PCM");
        } finally {
            input.close();
        }
        return data;
    }

    private AudioEncodeResult encodeAudioAac(String pcmRelPath, int sampleRate, int channels, String jobId) throws Exception {
        AudioEncodeResult result = new AudioEncodeResult();
        File pcmFile = new File(fsRoot, pcmRelPath);
        if (!pcmFile.isFile()) throw new IllegalStateException("missing PCM file: " + pcmRelPath);
        byte[] pcm = readFileBytes(pcmFile);
        if (pcm.length < channels * 2) {
            result.hasAudio = false;
            return result;
        }
        result.hasAudio = true;
        MediaFormat format = MediaFormat.createAudioFormat("audio/mp4a-latm", sampleRate, channels);
        format.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
        format.setInteger(MediaFormat.KEY_BIT_RATE, 192000);
        format.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384);
        MediaCodec encoder = MediaCodec.createEncoderByType("audio/mp4a-latm");
        encoder.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        encoder.start();
        try {
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            int pcmOffset = 0;
            int frameBytes = channels * 2;
            boolean inputDone = false;
            long deadline = System.currentTimeMillis() + 120000;
            while (System.currentTimeMillis() < deadline) {
                if (cancelRequested || (activeJobId != null && cancelledJobIds.contains(activeJobId))) throw new IllegalStateException("render cancelled");
                boolean progressed = false;
                if (!inputDone) {
                    int inputIndex = encoder.dequeueInputBuffer(5000);
                    if (inputIndex >= 0) {
                        ByteBuffer inputBuffer = encoder.getInputBuffer(inputIndex);
                        if (inputBuffer != null) {
                            inputBuffer.clear();
                            int remaining = pcm.length - pcmOffset;
                            if (remaining <= 0) {
                                encoder.queueInputBuffer(inputIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                inputDone = true;
                            } else {
                                int capacity = Math.min(inputBuffer.capacity(), remaining);
                                capacity -= capacity % frameBytes;
                                if (capacity <= 0) capacity = Math.min(frameBytes, Math.min(inputBuffer.capacity(), remaining));
                                long ptsUs = (long) ((pcmOffset / (double) frameBytes) * 1000000.0 / sampleRate);
                                inputBuffer.put(pcm, pcmOffset, capacity);
                                encoder.queueInputBuffer(inputIndex, 0, capacity, ptsUs, 0);
                                pcmOffset += capacity;
                            }
                            progressed = true;
                        }
                    }
                }
                int outputIndex = encoder.dequeueOutputBuffer(info, inputDone ? 10000 : 1000);
                if (outputIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    byte[] csd = extractCsd0(encoder.getOutputFormat());
                    if (csd != null) result.csd0 = csd;
                    progressed = true;
                } else if (outputIndex >= 0) {
                    ByteBuffer outputBuffer = encoder.getOutputBuffer(outputIndex);
                    if (outputBuffer != null) {
                        outputBuffer.position(info.offset);
                        outputBuffer.limit(info.offset + info.size);
                        if ((info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) {
                            byte[] csd = new byte[info.size];
                            outputBuffer.get(csd);
                            if (csd.length > 0) result.csd0 = csd;
                        } else if (info.size > 0) {
                            byte[] data = new byte[info.size];
                            outputBuffer.get(data);
                            result.samples.add(new EncodedSample(data, info.presentationTimeUs, info.flags));
                        }
                    }
                    encoder.releaseOutputBuffer(outputIndex, false);
                    progressed = true;
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break;
                }
                if (!progressed) Thread.sleep(5);
            }
        } finally {
            try {
                encoder.stop();
            } catch (Exception ignored) {
            }
            encoder.release();
        }
        return result;
    }

    private static byte[] extractCsd0(MediaFormat format) {
        if (format == null) return null;
        try {
            ByteBuffer csd = format.getByteBuffer("csd-0");
            if (csd == null) return null;
            ByteBuffer copy = csd.duplicate();
            copy.rewind();
            byte[] bytes = new byte[copy.remaining()];
            copy.get(bytes);
            return bytes;
        } catch (Exception ignored) {
            return null;
        }
    }

    private int chooseVideoColorFormat() throws Exception {
        MediaCodec probe = MediaCodec.createEncoderByType("video/avc");
        try {
            MediaCodecInfo.CodecCapabilities caps = probe.getCodecInfo().getCapabilitiesForType("video/avc");
            int[] preferred = new int[] {
                MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible,
                MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420SemiPlanar,
                MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Planar,
            };
            for (int candidate : preferred) {
                for (int supported : caps.colorFormats) {
                    if (supported == candidate) return candidate;
                }
            }
        } finally {
            probe.release();
        }
        throw new IllegalStateException("no supported YUV420 color format for video/avc encoder");
    }

    private static int estimateVideoBitrate(int width, int height, int fps, int crf) {
        // Approximate x264 CRF quality with a practical H.264 VBR bitrate.
        double bitsPerPixel;
        if (crf <= 15) bitsPerPixel = 0.30;
        else if (crf <= 18) bitsPerPixel = 0.22;
        else if (crf <= 20) bitsPerPixel = 0.16;
        else if (crf <= 23) bitsPerPixel = 0.11;
        else if (crf <= 28) bitsPerPixel = 0.07;
        else bitsPerPixel = 0.035;
        long bitrate = (long) (width * (double) height * fps * bitsPerPixel);
        return (int) Math.max(400000L, Math.min(20_000_000L, bitrate));
    }

    private static final class YuvConverter {
        private final int width;
        private final int height;
        private int[] pixels;

        YuvConverter(int width, int height) {
            this.width = width;
            this.height = height;
            this.pixels = new int[width * height];
        }

        byte[] convertPlanar(Bitmap bitmap) {
            bitmap.getPixels(pixels, 0, width, 0, 0, width, height);
            int ySize = width * height;
            int uvWidth = width / 2;
            int uvHeight = height / 2;
            byte[] out = new byte[ySize + 2 * uvWidth * uvHeight];
            int yIndex = 0;
            for (int row = 0; row < height; row++) {
                int rowBase = row * width;
                for (int col = 0; col < width; col++) {
                    int color = pixels[rowBase + col];
                    int r = (color >> 16) & 0xff;
                    int g = (color >> 8) & 0xff;
                    int b = color & 0xff;
                    int y = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
                    out[yIndex++] = (byte) Math.max(0, Math.min(255, y));
                }
            }
            int uIndex = ySize;
            int vIndex = ySize + uvWidth * uvHeight;
            for (int row = 0; row < uvHeight; row++) {
                int r0 = (row * 2) * width;
                int r1 = r0 + width;
                for (int col = 0; col < uvWidth; col++) {
                    int c = col * 2;
                    int p0 = pixels[r0 + c];
                    int p1 = pixels[r0 + c + 1];
                    int p2 = pixels[r1 + c];
                    int p3 = pixels[r1 + c + 1];
                    int r = (((p0 >> 16) & 0xff) + ((p1 >> 16) & 0xff) + ((p2 >> 16) & 0xff) + ((p3 >> 16) & 0xff)) >> 2;
                    int g = (((p0 >> 8) & 0xff) + ((p1 >> 8) & 0xff) + ((p2 >> 8) & 0xff) + ((p3 >> 8) & 0xff)) >> 2;
                    int b = ((p0 & 0xff) + (p1 & 0xff) + (p2 & 0xff) + (p3 & 0xff)) >> 2;
                    int u = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
                    int v = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;
                    out[uIndex++] = (byte) Math.max(0, Math.min(255, u));
                    out[vIndex++] = (byte) Math.max(0, Math.min(255, v));
                }
            }
            return out;
        }

        void convertSemiPlanar(Bitmap bitmap, byte[] out) {
            bitmap.getPixels(pixels, 0, width, 0, 0, width, height);
            int ySize = width * height;
            int uvWidth = width / 2;
            int uvHeight = height / 2;
            int yIndex = 0;
            for (int row = 0; row < height; row++) {
                int rowBase = row * width;
                for (int col = 0; col < width; col++) {
                    int color = pixels[rowBase + col];
                    int r = (color >> 16) & 0xff;
                    int g = (color >> 8) & 0xff;
                    int b = color & 0xff;
                    int y = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
                    out[yIndex++] = (byte) Math.max(0, Math.min(255, y));
                }
            }
            int uvIndex = ySize;
            for (int row = 0; row < uvHeight; row++) {
                int r0 = (row * 2) * width;
                int r1 = r0 + width;
                for (int col = 0; col < uvWidth; col++) {
                    int c = col * 2;
                    int p0 = pixels[r0 + c];
                    int p1 = pixels[r0 + c + 1];
                    int p2 = pixels[r1 + c];
                    int p3 = pixels[r1 + c + 1];
                    int r = (((p0 >> 16) & 0xff) + ((p1 >> 16) & 0xff) + ((p2 >> 16) & 0xff) + ((p3 >> 16) & 0xff)) >> 2;
                    int g = (((p0 >> 8) & 0xff) + ((p1 >> 8) & 0xff) + ((p2 >> 8) & 0xff) + ((p3 >> 8) & 0xff)) >> 2;
                    int b = ((p0 & 0xff) + (p1 & 0xff) + (p2 & 0xff) + (p3 & 0xff)) >> 2;
                    int u = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
                    int v = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;
                    out[uvIndex++] = (byte) Math.max(0, Math.min(255, u));
                    out[uvIndex++] = (byte) Math.max(0, Math.min(255, v));
                }
            }
        }

        void convertToImage(Bitmap bitmap, Image image) {
            bitmap.getPixels(pixels, 0, width, 0, 0, width, height);
            Image.Plane[] planes = image.getPlanes();
            fillPlaneY(pixels, planes[0]);
            fillPlaneChroma(pixels, planes[1], 1);
            fillPlaneChroma(pixels, planes[2], 2);
        }

        private void fillPlaneY(int[] argb, Image.Plane plane) {
            ByteBuffer buffer = plane.getBuffer();
            int rowStride = plane.getRowStride();
            int pixelStride = plane.getPixelStride();
            int index = 0;
            for (int row = 0; row < height; row++) {
                int rowOffset = row * rowStride;
                for (int col = 0; col < width; col++) {
                    int color = argb[index++];
                    int r = (color >> 16) & 0xff;
                    int g = (color >> 8) & 0xff;
                    int b = color & 0xff;
                    int y = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
                    buffer.put(rowOffset + col * pixelStride, (byte) Math.max(0, Math.min(255, y)));
                }
            }
        }

        private void fillPlaneChroma(int[] argb, Image.Plane plane, int channel) {
            ByteBuffer buffer = plane.getBuffer();
            int rowStride = plane.getRowStride();
            int pixelStride = plane.getPixelStride();
            int uvWidth = width / 2;
            int uvHeight = height / 2;
            for (int row = 0; row < uvHeight; row++) {
                int rowOffset = row * rowStride;
                int r0 = (row * 2) * width;
                int r1 = r0 + width;
                for (int col = 0; col < uvWidth; col++) {
                    int c = col * 2;
                    int p0 = argb[r0 + c];
                    int p1 = argb[r0 + c + 1];
                    int p2 = argb[r1 + c];
                    int p3 = argb[r1 + c + 1];
                    int r = (((p0 >> 16) & 0xff) + ((p1 >> 16) & 0xff) + ((p2 >> 16) & 0xff) + ((p3 >> 16) & 0xff)) >> 2;
                    int g = (((p0 >> 8) & 0xff) + ((p1 >> 8) & 0xff) + ((p2 >> 8) & 0xff) + ((p3 >> 8) & 0xff)) >> 2;
                    int b = ((p0 & 0xff) + (p1 & 0xff) + (p2 & 0xff) + (p3 & 0xff)) >> 2;
                    int value = channel == 1
                            ? ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128
                            : ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;
                    buffer.put(rowOffset + col * pixelStride, (byte) Math.max(0, Math.min(255, value)));
                }
            }
        }
    }

    private void validateOutputDimensions(int width, int height) {
        if (width <= 0 || height <= 0 || width > MAX_OUTPUT_DIMENSION || height > MAX_OUTPUT_DIMENSION) {
            throw new IllegalArgumentException(
                    "output dimensions " + width + "x" + height + " exceed limit " + MAX_OUTPUT_DIMENSION + "x" + MAX_OUTPUT_DIMENSION);
        }
    }

    private void renderVideo(JSONObject request) throws Exception {
        String jobId = request.optString("jobId", "");
        activeJobId = jobId;
        cancelRequested = false;
        int from = request.optInt("from", 0);
        int to = request.optInt("to", 0);
        int width = request.optInt("width", 1080);
        int height = request.optInt("height", 1920);
        int fps = request.optInt("fps", 30);
        int crf = request.optInt("crf", 19);
        validateOutputDimensions(width, height);
        String outputPath = request.getString("outputPath");
        JSONObject audioRequest = request.optJSONObject("audio");
        Object specRaw = request.opt("spec");
        String specJson = specRaw instanceof String ? (String) specRaw : (specRaw == null ? "null" : specRaw.toString());
        String assetBaseUrl = request.optString("assetBaseUrl", "");
        if (to <= from) throw new IllegalArgumentException("invalid video range");
        if (width % 2 != 0 || height % 2 != 0) throw new IllegalArgumentException("video dimensions must be even for H.264");
        int totalFrames = to - from;
        long started = System.currentTimeMillis();
        Log.i(TAG, "renderVideo job=" + jobId + " frames=" + from + ".." + (to - 1) + " size=" + width + "x" + height + " fps=" + fps + " -> " + outputPath);

        int timelineWidth = request.optInt("timelineWidth", width);
        int timelineHeight = request.optInt("timelineHeight", height);
        ensureOrientationForCapture(width, height);
        ensurePageLoaded();
        int[] screen = screenSize();
        final int viewWidth = Math.min(width, screen[0]);
        final int viewHeight = Math.min(height, screen[1]);
        double densityRatio = Math.min(width / (double) Math.max(1, timelineWidth), height / (double) Math.max(1, timelineHeight));
        double dpr = Math.max(1.0, activity.getResources().getDisplayMetrics().density);
        final double scaleCss = densityRatio / dpr;
        final boolean singleTile = width <= viewWidth && height <= viewHeight;
        Log.i(TAG, "renderVideo viewport=" + viewWidth + "x" + viewHeight + " scaleCss=" + scaleCss + " singleTile=" + singleTile);
        showOverlay(viewWidth, viewHeight);
        if (isCancelled(jobId)) {
            hideOverlay();
            emitCancelled(jobId);
            return;
        }

        File output = resolveOutput(outputPath);
        if (output.exists()) {
            //noinspection ResultOfMethodCallIgnored
            output.delete();
        }

        AudioEncodeResult audioResult = new AudioEncodeResult();
        if (audioRequest != null) {
            String pcmPath = audioRequest.optString("pcmPath", "");
            int sampleRate = audioRequest.optInt("sampleRate", 48000);
            int channels = audioRequest.optInt("channels", 2);
            emitProgress(jobId, 0.05, "encoding-audio");
            audioResult = encodeAudioAac(pcmPath, sampleRate, channels, jobId);
            deleteFileQuiet(new File(fsRoot, pcmPath));
        }
        if (isCancelled(jobId)) {
            hideOverlay();
            emitCancelled(jobId);
            return;
        }

        int colorFormat = chooseVideoColorFormat();
        Log.i(TAG, "video encoder colorFormat=0x" + Integer.toHexString(colorFormat) + " bitrate=" + estimateVideoBitrate(width, height, fps, crf));
        MediaFormat videoFormat = MediaFormat.createVideoFormat("video/avc", width, height);
        videoFormat.setInteger(MediaFormat.KEY_COLOR_FORMAT, colorFormat);
        videoFormat.setInteger(MediaFormat.KEY_BIT_RATE, estimateVideoBitrate(width, height, fps, crf));
        videoFormat.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
        videoFormat.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
        MediaCodec videoEncoder = MediaCodec.createEncoderByType("video/avc");
        videoEncoder.configure(videoFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        videoEncoder.start();

        MediaMuxer muxer = null;
        int videoTrack = -1;
        int audioTrack = -1;
        boolean muxerStarted = false;
        int audioWritten = 0;
        List<EncodedSample> pendingVideo = new ArrayList<>();
        YuvConverter converter = new YuvConverter(width, height);
        byte[] yuvScratch = new byte[width * height * 3 / 2];
        try {
            MediaCodec.BufferInfo bufferInfo = new MediaCodec.BufferInfo();
            muxer = new MediaMuxer(output.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            setSpec(specJson, assetBaseUrl);
            if (singleTile) setView(scaleCss, 0, 0);
            long frameDurationUs = Math.round(1000000.0 / fps);
            boolean inputDone = false;
            boolean encoderDone = false;
            int frameIndex = 0;
            long lastProgressEmit = 0;
            while (!encoderDone) {
                if (isCancelled(jobId)) throw new IllegalStateException("render cancelled");
                if (frameIndex < totalFrames) {
                    int timelineFrame = from + frameIndex;
                    setFrame(timelineFrame);
                    if (isCancelled(jobId)) throw new IllegalStateException("render cancelled");
                    Bitmap bitmap = captureComposedFrame(jobId, width, height, viewWidth, viewHeight, scaleCss, dpr, singleTile);
                    long ptsUs = Math.round(frameIndex * 1000000.0 / fps);
                    encodeVideoFrame(videoEncoder, bufferInfo, bitmap, frameIndex, timelineFrame, ptsUs, width, height, colorFormat, converter, yuvScratch, fps);
                    bitmap.recycle();
                    frameIndex++;
                    long now = System.currentTimeMillis();
                    if (now - lastProgressEmit >= 250 || frameIndex == totalFrames) {
                        lastProgressEmit = now;
                        emitProgress(jobId, 0.1 + 0.75 * (frameIndex / (double) totalFrames), "rendering");
                    }
                } else if (!inputDone) {
                    int inputIndex = videoEncoder.dequeueInputBuffer(10000);
                    if (inputIndex >= 0) {
                        videoEncoder.queueInputBuffer(inputIndex, 0, 0, (long) totalFrames * frameDurationUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                        inputDone = true;
                    }
                }
                // Drain encoder output; write samples once muxer has both tracks.
                while (true) {
                    int outputIndex = videoEncoder.dequeueOutputBuffer(bufferInfo, inputDone ? 10000 : 0);
                    if (outputIndex == MediaCodec.INFO_TRY_AGAIN_LATER) break;
                    if (outputIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        MediaFormat outFormat = videoEncoder.getOutputFormat();
                        // CSD bytes are read from the format before adding the track.
                        videoTrack = muxer.addTrack(outFormat);
                        if (audioResult.hasAudio) {
                            MediaFormat audioFormat = MediaFormat.createAudioFormat("audio/mp4a-latm", 48000, 2);
                            audioFormat.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
                            if (audioResult.csd0 != null) {
                                audioFormat.setByteBuffer("csd-0", ByteBuffer.wrap(audioResult.csd0));
                            }
                            audioTrack = muxer.addTrack(audioFormat);
                        }
                        muxer.start();
                        muxerStarted = true;
                        // Flush any samples drained before the muxer was ready.
                        for (EncodedSample sample : pendingVideo) {
                            writeMuxerSample(muxer, videoTrack, sample, bufferInfo);
                        }
                        pendingVideo.clear();
                        if (audioResult.hasAudio && audioTrack >= 0) {
                            audioWritten = flushAudioUpTo(muxer, audioTrack, audioResult.samples, audioWritten, 0, bufferInfo);
                        }
                        continue;
                    }
                    if (outputIndex < 0) break;
                    ByteBuffer outputBuffer = videoEncoder.getOutputBuffer(outputIndex);
                    if (outputBuffer != null && bufferInfo.size > 0 && (bufferInfo.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                        byte[] data = new byte[bufferInfo.size];
                        outputBuffer.position(bufferInfo.offset);
                        outputBuffer.limit(bufferInfo.offset + bufferInfo.size);
                        outputBuffer.get(data);
                        EncodedSample sample = new EncodedSample(data, bufferInfo.presentationTimeUs, bufferInfo.flags);
                        if (muxerStarted) {
                            if (audioTrack >= 0) {
                                audioWritten = flushAudioUpTo(muxer, audioTrack, audioResult.samples, audioWritten, sample.ptsUs, bufferInfo);
                            }
                            writeMuxerSample(muxer, videoTrack, sample, bufferInfo);
                        } else {
                            pendingVideo.add(sample);
                        }
                    }
                    boolean isEos = (bufferInfo.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                    videoEncoder.releaseOutputBuffer(outputIndex, false);
                    if (isEos) {
                        encoderDone = true;
                        break;
                    }
                }
            }
            if (!muxerStarted) throw new IllegalStateException("video encoder produced no output format");
            if (audioTrack >= 0) {
                audioWritten = flushAudioUpTo(muxer, audioTrack, audioResult.samples, audioWritten, Long.MAX_VALUE, bufferInfo);
            }
        } catch (Throwable error) {
            try {
                if (muxer != null && muxerStarted) muxer.stop();
            } catch (Exception ignored) {
            }
            try {
                if (muxer != null) muxer.release();
            } catch (Exception ignored) {
            }
            try {
                videoEncoder.stop();
            } catch (Exception ignored) {
            }
            videoEncoder.release();
            //noinspection ResultOfMethodCallIgnored
            output.delete();
            hideOverlay();
            if (isCancelled(jobId)) {
                cancelledJobIds.remove(jobId);
                emitCancelled(jobId);
                return;
            }
            throw error;
        }
        try {
            muxer.stop();
        } finally {
            muxer.release();
        }
        try {
            videoEncoder.stop();
        } finally {
            videoEncoder.release();
        }
        hideOverlay();
        long elapsed = System.currentTimeMillis() - started;
        JSONObject data = new JSONObject();
        data.put("type", "done");
        data.put("jobId", jobId);
        data.put("kind", "video");
        data.put("file", outputPath);
        data.put("bytes", output.length());
        data.put("width", width);
        data.put("height", height);
        data.put("fps", fps);
        data.put("nbFrames", totalFrames);
        data.put("durationSec", totalFrames / (double) fps);
        data.put("videoCodec", "h264");
        if (audioResult.hasAudio && audioTrack >= 0) {
            data.put("audioCodec", "aac");
            data.put("sampleRate", 48000);
            data.put("audioChannels", 2);
        } else {
            data.put("audioCodec", JSONObject.NULL);
            data.put("sampleRate", JSONObject.NULL);
            data.put("audioChannels", JSONObject.NULL);
        }
        data.put("elapsedMs", elapsed);
        Log.i(TAG, "renderVideo done job=" + jobId + " bytes=" + output.length() + " ms=" + elapsed);
        sink.emitRenderEvent(data.toString());
        activeJobId = null;
    }

    private void encodeVideoFrame(
            MediaCodec encoder,
            MediaCodec.BufferInfo bufferInfo,
            Bitmap bitmap,
            int frameIndex,
            int timelineFrame,
            long ptsUs,
            int width,
            int height,
            int colorFormat,
            YuvConverter converter,
            byte[] yuvScratch,
            int fps) throws Exception {
        long deadline = System.currentTimeMillis() + 15000;
        while (System.currentTimeMillis() < deadline) {
            int inputIndex = encoder.dequeueInputBuffer(10000);
            if (inputIndex < 0) continue;
            if (colorFormat == MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible) {
                Image image = encoder.getInputImage(inputIndex);
                if (image != null) {
                    converter.convertToImage(bitmap, image);
                    int queueSize = width * height * 3 / 2;
                    encoder.queueInputBuffer(inputIndex, 0, queueSize, ptsUs, 0);
                    return;
                }
                // Fallback to buffer-based flexible layout.
                int capacity = width * height * 3 / 2;
                ByteBuffer inputBuffer = encoder.getInputBuffer(inputIndex);
                if (inputBuffer != null) {
                    inputBuffer.clear();
                    byte[] planar = converter.convertPlanar(bitmap);
                    inputBuffer.put(planar, 0, Math.min(capacity, planar.length));
                    encoder.queueInputBuffer(inputIndex, 0, Math.min(capacity, planar.length), ptsUs, 0);
                    return;
                }
            } else if (colorFormat == MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420SemiPlanar) {
                converter.convertSemiPlanar(bitmap, yuvScratch);
                ByteBuffer inputBuffer = encoder.getInputBuffer(inputIndex);
                if (inputBuffer == null) throw new IllegalStateException("no input buffer");
                inputBuffer.clear();
                inputBuffer.put(yuvScratch, 0, yuvScratch.length);
                encoder.queueInputBuffer(inputIndex, 0, yuvScratch.length, ptsUs, 0);
                return;
            } else {
                byte[] planar = converter.convertPlanar(bitmap);
                ByteBuffer inputBuffer = encoder.getInputBuffer(inputIndex);
                if (inputBuffer == null) throw new IllegalStateException("no input buffer");
                inputBuffer.clear();
                inputBuffer.put(planar, 0, planar.length);
                encoder.queueInputBuffer(inputIndex, 0, planar.length, ptsUs, 0);
                return;
            }
        }
        throw new IllegalStateException("video encoder input timeout at frame " + timelineFrame);
    }

    private static void writeMuxerSample(MediaMuxer muxer, int track, EncodedSample sample, MediaCodec.BufferInfo info) {
        info.set(0, sample.bytes.length, sample.ptsUs, sample.flags & MediaCodec.BUFFER_FLAG_KEY_FRAME);
        muxer.writeSampleData(track, ByteBuffer.wrap(sample.bytes), info);
    }

    private static int flushAudioUpTo(
            MediaMuxer muxer,
            int audioTrack,
            List<EncodedSample> audioSamples,
            int startIndex,
            long upToPtsUs,
            MediaCodec.BufferInfo info) {
        int index = startIndex;
        while (index < audioSamples.size() && audioSamples.get(index).ptsUs <= upToPtsUs) {
            writeMuxerSample(muxer, audioTrack, audioSamples.get(index), info);
            index++;
        }
        return index;
    }

    private void emitProgress(String jobId, double progress, String stage) {
        try {
            JSONObject event = new JSONObject();
            event.put("type", "progress");
            event.put("jobId", jobId);
            event.put("progress", Math.max(0, Math.min(1, progress)));
            event.put("stage", stage);
            sink.emitRenderEvent(event.toString());
        } catch (Exception ignored) {
        }
    }

    private static void deleteFileQuiet(File file) {
        try {
            if (file != null && file.exists()) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        } catch (Exception ignored) {
        }
    }

    private void ensureOrientationForCapture(int width, int height) throws Exception {
        DisplayMetrics metrics = activity.getResources().getDisplayMetrics();
        int screenW = metrics.widthPixels;
        int screenH = metrics.heightPixels;
        Log.i(TAG, "render capture target=" + width + "x" + height + " screen=" + screenW + "x" + screenH);
        boolean targetLandscape = width > height;
        boolean screenLandscape = screenW > screenH;
        if (width == height || targetLandscape == screenLandscape) return;
        // Rotate once when the output orientation differs from the current screen
        // so each capture tile can use the larger surface dimension. Larger-than-
        // screen outputs are rendered in tiles and stitched natively.
        final boolean needLandscape = targetLandscape;
        final int originalOrientation = activity.getRequestedOrientation();
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (savedRequestedOrientation == Integer.MIN_VALUE) savedRequestedOrientation = originalOrientation;
                activity.setRequestedOrientation(needLandscape
                        ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
                        : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
            }
        });
        long deadline = System.currentTimeMillis() + 4000;
        while (System.currentTimeMillis() < deadline) {
            Thread.sleep(150);
            metrics = activity.getResources().getDisplayMetrics();
            if ((metrics.widthPixels > metrics.heightPixels) == targetLandscape) return;
        }
    }

    private void emitError(String jobId, String message) {
        try {
            JSONObject event = new JSONObject();
            event.put("type", "error");
            event.put("jobId", jobId == null ? "" : jobId);
            event.put("error", message == null ? "render error" : message);
            sink.emitRenderEvent(event.toString());
        } catch (Exception ignored) {
        }
        activeJobId = null;
    }

    private void emitCancelled(String jobId) {
        try {
            JSONObject event = new JSONObject();
            event.put("type", "cancelled");
            event.put("jobId", jobId == null ? "" : jobId);
            sink.emitRenderEvent(event.toString());
        } catch (Exception ignored) {
        }
        activeJobId = null;
    }

    public int getRenderWebPort() {
        return webPort;
    }
}
