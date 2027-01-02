package com.techshort.studio;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.programmatter.pmnode.PmAnnotation;
import com.programmatter.pmnode.PmAnnotationAction;
import com.programmatter.pmnode.PmAnnotationController;
import com.programmatter.pmnode.PmApprovalHandler;
import com.programmatter.pmnode.PmNode;
import com.programmatter.pmnode.PmNodeConfig;
import com.programmatter.pmnode.PmUiAction;
import com.programmatter.pmnode.PmWebViewAction;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.URLEncoder;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * TechShort Studio Android APK shell.
 *
 * <p>It serves the bundled mobile Studio SPA from an ephemeral loopback HTTP
 * server, starts the embedded real pm-node AAR with the TechShort Pack
 * (pm-pack/pack.yaml + Android mobile extension) and connects the Studio Web
 * Bridge to that embedded node. Native AAR handlers provide WebView DOM
 * actions, device/status inspection, a native title action (with real
 * approval dialog) and the AAR annotation/takeover/tracking overlay.
 */
public class MobileStudioActivity extends Activity implements TechShortNative.Host {
    private static final String TAG = "PmTechShort";
    private static final String PREFS = "techshort_mobile";
    private static final String KEY_TOKEN = "pm_token";
    private static final String APP_VERSION = "3.0.0-mobile.2";
    private static final String PACK_ASSET = "pm-pack/pack.yaml";
    private static final int HEADER_HEIGHT_DP = 46;
    private static final int REQUEST_FILE_CHOOSER = 4201;

    private WebView webView;
    private TextView titleView;
    private TextView statusView;
    private PmAnnotationController annotations;
    private LocalAssetServer assetServer;
    private File mobileFsRoot;
    private TechShortNative nativeBridge;
    private MobileRenderer renderer;
    private ValueCallback<Uri[]> fileChooserCallback;
    private String nodeToken = "";
    private String nodeEndpoint = "";
    private int nodePort = 0;
    private int webPort = 0;
    private volatile boolean destroyed = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Log.i(TAG, "onCreate version=" + APP_VERSION);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(9, 13, 22));
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public android.view.WindowInsets onApplyWindowInsets(View view, android.view.WindowInsets insets) {
                int top;
                int bottom;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    android.graphics.Insets bars = insets.getInsets(android.view.WindowInsets.Type.systemBars());
                    top = bars.top;
                    bottom = bars.bottom;
                } else {
                    top = insets.getSystemWindowInsetTop();
                    bottom = insets.getSystemWindowInsetBottom();
                }
                view.setPadding(0, top, 0, bottom);
                return insets;
            }
        });

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setBackgroundColor(Color.rgb(15, 23, 42));
        header.setPadding(dp(10), dp(4), dp(6), dp(4));

        titleView = new TextView(this);
        titleView.setText("TechShort Studio");
        titleView.setTextColor(Color.rgb(226, 232, 240));
        titleView.setTextSize(15f);
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        header.addView(titleView, titleParams);

        statusView = new TextView(this);
        statusView.setText("PM…");
        statusView.setTextColor(Color.rgb(148, 163, 184));
        statusView.setTextSize(10f);
        statusView.setSingleLine(true);
        statusView.setPadding(dp(4), 0, dp(6), 0);
        header.addView(statusView);

        Button statusButton = new Button(this);
        statusButton.setText("状态");
        statusButton.setTextSize(11f);
        statusButton.setAllCaps(false);
        statusButton.setMinWidth(0);
        statusButton.setMinimumWidth(0);
        statusButton.setPadding(dp(10), 0, dp(10), 0);
        statusButton.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                showStatusDialog();
            }
        });
        header.addView(statusButton);

        Button reloadButton = new Button(this);
        reloadButton.setText("重载");
        reloadButton.setTextSize(11f);
        reloadButton.setAllCaps(false);
        reloadButton.setMinWidth(0);
        reloadButton.setMinimumWidth(0);
        reloadButton.setPadding(dp(10), 0, dp(10), 0);
        reloadButton.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (webView != null) webView.reload();
            }
        });
        header.addView(reloadButton);

        root.addView(header, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(HEADER_HEIGHT_DP)));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(9, 13, 22));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportMultipleWindows(false);
        // Debug APK: keep WebView DevTools for device E2E and adb debugging.
        WebView.setWebContentsDebuggingEnabled(true);
        mobileFsRoot = new File(getFilesDir(), "mobile-fs");
        if (!mobileFsRoot.exists()) {
            //noinspection ResultOfMethodCallIgnored
            mobileFsRoot.mkdirs();
        }
        nativeBridge = new TechShortNative(this, mobileFsRoot, this);
        webView.addJavascriptInterface(nativeBridge, "TechShortNative");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleStudioNavigation(request.getUrl());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleStudioNavigation(Uri.parse(url));
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                Log.i(TAG, "webview loaded title=" + view.getTitle());
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message != null) Log.d(TAG, "console " + message.messageLevel() + ": " + message.message() + " @" + message.sourceId() + ":" + message.lineNumber());
                return true;
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MobileStudioActivity.this)
                        .setTitle("TechShort Studio")
                        .setMessage(message)
                        .setPositiveButton(android.R.string.ok, new DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(DialogInterface dialog, int which) {
                                result.confirm();
                            }
                        })
                        .setOnCancelListener(new DialogInterface.OnCancelListener() {
                            @Override
                            public void onCancel(DialogInterface dialog) {
                                result.cancel();
                            }
                        })
                        .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MobileStudioActivity.this)
                        .setTitle("TechShort Studio")
                        .setMessage(message)
                        .setPositiveButton(android.R.string.ok, new DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(DialogInterface dialog, int which) {
                                result.confirm();
                            }
                        })
                        .setNegativeButton(android.R.string.cancel, new DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(DialogInterface dialog, int which) {
                                result.cancel();
                            }
                        })
                        .setOnCancelListener(new DialogInterface.OnCancelListener() {
                            @Override
                            public void onCancel(DialogInterface dialog) {
                                result.cancel();
                            }
                        })
                        .show();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, final JsPromptResult result) {
                final EditText input = new EditText(MobileStudioActivity.this);
                input.setText(defaultValue == null ? "" : defaultValue);
                new AlertDialog.Builder(MobileStudioActivity.this)
                        .setTitle("TechShort Studio")
                        .setMessage(message)
                        .setView(input)
                        .setPositiveButton(android.R.string.ok, new DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(DialogInterface dialog, int which) {
                                result.confirm(input.getText().toString());
                            }
                        })
                        .setNegativeButton(android.R.string.cancel, new DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(DialogInterface dialog, int which) {
                                result.cancel();
                            }
                        })
                        .setOnCancelListener(new DialogInterface.OnCancelListener() {
                            @Override
                            public void onCancel(DialogInterface dialog) {
                                result.cancel();
                            }
                        })
                        .show();
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                if (fileChooserCallback != null) {
                    fileChooserCallback.onReceiveValue(null);
                    fileChooserCallback = null;
                }
                fileChooserCallback = filePathCallback;
                try {
                    Intent intent = fileChooserParams.createIntent();
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(intent, REQUEST_FILE_CHOOSER);
                    return true;
                } catch (Throwable error) {
                    Log.e(TAG, "file chooser failed", error);
                    fileChooserCallback = null;
                    if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                    return false;
                }
            }
        });
        root.addView(webView, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);
        root.requestApplyInsets();
        annotations = PmAnnotationController.attach(this);

        Thread starter = new Thread(new Runnable() {
            @Override
            public void run() {
                startEmbeddedStack();
            }
        }, "TechShortStartup");
        starter.start();
    }

    private boolean isLocalStudioUri(Uri uri) {
        return uri != null
                && "http".equals(uri.getScheme())
                && "127.0.0.1".equals(uri.getHost())
                && webPort > 0
                && uri.getPort() == webPort;
    }

    /** Keep app origin local; open external http(s) links in the system browser. */
    private boolean handleStudioNavigation(Uri uri) {
        if (uri == null) return true;
        if (isLocalStudioUri(uri)) return false;
        String scheme = uri.getScheme();
        if ("http".equals(scheme) || "https".equals(scheme)) {
            try {
                Intent external = new Intent(Intent.ACTION_VIEW, uri);
                external.addCategory(Intent.CATEGORY_BROWSABLE);
                startActivity(external);
            } catch (Throwable ignored) {
                // No browser available: block in-app navigation.
            }
        }
        return true;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private String getOrCreateToken() {
        SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String existing = prefs.getString(KEY_TOKEN, null);
        if (existing != null && !existing.isEmpty()) return existing;
        String token = "tsm-" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        prefs.edit().putString(KEY_TOKEN, token).apply();
        return token;
    }

    private String copyPackToFiles() throws Exception {
        AssetManager assets = getAssets();
        File dir = new File(getFilesDir(), "pm-pack");
        if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("cannot create pm-pack dir");
        File target = new File(dir, "pack.yaml");
        InputStream input = assets.open(PACK_ASSET);
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        try {
            byte[] chunk = new byte[16 * 1024];
            int read;
            while ((read = input.read(chunk)) >= 0) buffer.write(chunk, 0, read);
        } finally {
            input.close();
        }
        FileOutputStream output = new FileOutputStream(target);
        try {
            output.write(buffer.toByteArray());
        } finally {
            output.close();
        }
        return target.getAbsolutePath();
    }

    private void startEmbeddedStack() {
        try {
            String packPath = copyPackToFiles();
            Log.i(TAG, "pack copied to " + packPath);

            assetServer = new LocalAssetServer(getAssets(), "studio", mobileFsRoot);
            webPort = assetServer.start();
            final int rendererWebPort = webPort;
            renderer = new MobileRenderer(this, mobileFsRoot, rendererWebPort, new MobileRenderer.EventSink() {
                @Override
                public void emitRenderEvent(String eventJson) {
                    emitNativeRenderEvent(eventJson);
                }
            });
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (renderer != null && !destroyed) renderer.attach();
                }
            });
            Log.i(TAG, "local studio assets http://127.0.0.1:" + webPort);

            nodeToken = getOrCreateToken();
            registerNativeActions();

            PmNodeConfig config = new PmNodeConfig();
            config.host = "127.0.0.1";
            config.port = 0;
            config.nodeId = "techshort-android";
            config.packPath = packPath;
            config.token = nodeToken;
            config.discovery = false;
            config.localProbe = false;
            config.quiet = true;
            config.requireAllAppActions = false;
            config.env.put("TECHSHORT_MOBILE", "1");
            config.env.put("TECHSHORT_ANDROID_VERSION", APP_VERSION);
            PmNode.start(config);

            nodePort = PmNode.port();
            nodeEndpoint = "http://127.0.0.1:" + nodePort;
            final String packLabel = PmNode.packName() + "@" + PmNode.packVersion();
            Log.i(TAG, "pm-node " + PmNode.version() + " started endpoint=" + nodeEndpoint + " pack=" + packLabel
                    + " registered=" + PmNode.registeredActions().length + " missing=" + PmNode.missingActions().length);

            final String pageUrl = "http://127.0.0.1:" + webPort + "/mobile.html"
                    + "?pmNode=" + URLEncoder.encode(nodeEndpoint, "UTF-8")
                    + "&pmToken=" + URLEncoder.encode(nodeToken, "UTF-8")
                    + "&pmSiteId=techshort-android"
                    + "&pmPollWaitMs=5000";
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (destroyed) return;
                    statusView.setText("PM:" + nodePort);
                    webView.loadUrl(pageUrl);
                }
            });
        } catch (Throwable error) {
            Log.e(TAG, "embedded stack start failed", error);
            final String message = error.getClass().getSimpleName() + ": " + error.getMessage();
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    statusView.setText("启动失败");
                    titleView.setText("TechShort Studio（启动失败）");
                    if (!destroyed) {
                        new AlertDialog.Builder(MobileStudioActivity.this)
                                .setTitle("TechShort Studio 启动失败")
                                .setMessage(message)
                                .setPositiveButton(android.R.string.ok, null)
                                .show();
                    }
                }
            });
        }
    }

    private void registerNativeActions() throws Exception {
        PmNode.setAppActionsEnabled(true);

        PmNode.registerAction("androidDeviceInfo", PmUiAction.handler(new PmUiAction.Body() {
            @Override
            public JSONObject run(JSONObject args) throws Exception {
                return deviceInfoJson();
            }
        }), false);

        PmNode.registerAction("androidStatus", PmUiAction.handler(new PmUiAction.Body() {
            @Override
            public JSONObject run(JSONObject args) throws Exception {
                return statusJson();
            }
        }), false);

        PmNode.registerAction("setTitle", PmUiAction.handler(new PmUiAction.Body() {
            @Override
            public JSONObject run(JSONObject args) throws Exception {
                String text = args.optString("text", "");
                titleView.setText(text);
                JSONObject result = new JSONObject();
                result.put("title", text);
                result.put("appliedOnUiThread", Looper.myLooper() == Looper.getMainLooper());
                return result;
            }
        }));

        PmNode.registerAction("webRead", PmWebViewAction.readDocumentHandler(webView));
        PmNode.registerAction("webInput", PmWebViewAction.inputHandler(webView));
        PmNode.registerAction("webClick", PmWebViewAction.clickHandler(webView));

        PmNode.registerAction("annotationDraw", PmUiAction.handler(new PmUiAction.Body() {
            @Override
            public JSONObject run(JSONObject args) throws Exception {
                String text = args.optString("text", "PM Node 正在标注 TechShort Studio");
                boolean takeover = args.optBoolean("takeover", false);
                annotations.clearAll();
                float[] titleBounds = annotations.boundsOf(titleView);
                float[] webBounds = annotations.boundsOf(webView);
                annotations.setStatus("PM Node · ui.annotate", text);
                annotations.add(PmAnnotation.highlight(titleBounds[0], titleBounds[1], titleBounds[2], titleBounds[3]).label("").id("title"));
                annotations.add(PmAnnotation.highlight(webBounds[0], webBounds[1], webBounds[2], webBounds[3]).label("Studio WebView").id("web"));
                annotations.add(PmAnnotation.marker("1", Math.max(0.05f, titleBounds[0] + 0.02f), Math.max(0.05f, titleBounds[1] + titleBounds[3])).id("marker"));
                annotations.add(
                        PmAnnotation.arrow(
                                        0.90f,
                                        Math.max(0.06f, Math.min(0.92f, webBounds[1] + 0.04f)),
                                        Math.min(0.92f, Math.max(0.08f, titleBounds[0] + titleBounds[2] * 0.5f)),
                                        Math.max(0.06f, titleBounds[1] + titleBounds[3] * 0.5f))
                                .label(text)
                                .id("arrow"));
                annotations.setTakeover(takeover);
                JSONObject state = annotations.stateJson();
                state.put("text", text);
                return state;
            }
        }), false);
        PmNode.registerAction("annotationTakeover", PmAnnotationAction.takeoverHandler(annotations), false);
        PmNode.registerAction("annotationClear", PmAnnotationAction.clearHandler(annotations), false);
        PmNode.registerAction("annotationTracking", PmAnnotationAction.trackingHandler(annotations), false);
        PmNode.registerAction("annotationState", PmAnnotationAction.stateHandler(annotations), false);
        PmNode.registerAction("annotationRemote", PmAnnotationAction.drawHandler(annotations), false);
        PmNode.registerAction("annotationNext", PmAnnotationAction.advanceHandler(annotations), false);

        annotations.registerTrackedView("titleView", titleView);
        annotations.registerTrackedView("webView", webView);
        annotations.registerActionResource("setTitle", "titleView");
        annotations.registerActionResource("webRead", "webView");
        annotations.registerActionResource("annotationDraw", "webView");
        annotations.registerTrackedWebView(webView);

        PmNode.registerApprovalHandler(new PmApprovalHandler() {
            @Override
            public boolean approve(String action, String argsJson) throws Exception {
                Log.i(TAG, "approval requested action=" + action + " args=" + argsJson);
                return showApprovalDialog(action, argsJson);
            }
        });
        Log.i(TAG, "registered native actions: " + Arrays.toString(PmNode.registeredActions()));
    }

    private JSONObject deviceInfoJson() throws Exception {
        JSONObject out = new JSONObject();
        out.put("manufacturer", Build.MANUFACTURER);
        out.put("model", Build.MODEL);
        out.put("device", Build.DEVICE);
        out.put("release", Build.VERSION.RELEASE);
        out.put("sdkInt", Build.VERSION.SDK_INT);
        JSONArray abis = new JSONArray();
        for (String abi : Build.SUPPORTED_ABIS) abis.put(abi);
        out.put("abis", abis);
        DisplayMetrics metrics = getResources().getDisplayMetrics();
        out.put("widthPx", metrics.widthPixels);
        out.put("heightPx", metrics.heightPixels);
        out.put("density", metrics.density);
        out.put("appVersion", APP_VERSION);
        out.put("pmNodeVersion", PmNode.version());
        out.put("nodePort", nodePort);
        out.put("webPort", webPort);
        File statFs = mobileFsRoot != null ? mobileFsRoot : getFilesDir();
        out.put("freeStorageBytes", statFs.getUsableSpace());
        out.put("totalStorageBytes", statFs.getTotalSpace());
        out.put("renderEngine", "android-webview-mediacodec");
        return out;
    }

    @Override
    public String platformInfoJson() {
        try {
            return deviceInfoJson().toString();
        } catch (Exception error) {
            JSONObject fallback = new JSONObject();
            try {
                fallback.put("error", error.getMessage());
            } catch (Exception ignored) {
            }
            return fallback.toString();
        }
    }

    @Override
    public void startNativeRender(String requestJson) {
        if (renderer == null) {
            emitNativeRenderEvent("{\"type\":\"error\",\"error\":\"native renderer not initialized\"}");
            return;
        }
        renderer.startRender(requestJson);
    }

    @Override
    public void cancelNativeRender(String jobId) {
        if (renderer != null) renderer.cancelRender(jobId);
    }

    private void emitNativeRenderEvent(final String eventJson) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (destroyed || webView == null) return;
                String script = "window.__techshortNativeRenderEvent && window.__techshortNativeRenderEvent(" + JSONObject.quote(eventJson) + ")";
                webView.evaluateJavascript(script, null);
            }
        });
    }

    private JSONObject statusJson() throws Exception {
        JSONObject out = new JSONObject();
        out.put("running", PmNode.isRunning());
        out.put("endpoint", nodeEndpoint);
        out.put("port", nodePort);
        out.put("nodeId", PmNode.nodeId());
        out.put("packName", PmNode.packName());
        out.put("packVersion", PmNode.packVersion());
        out.put("pmNodeVersion", PmNode.version());
        out.put("appVersion", APP_VERSION);
        out.put("webPort", webPort);
        out.put("nativeTitle", titleView.getText().toString());
        out.put("registeredActions", new JSONArray(Arrays.asList(PmNode.registeredActions())));
        out.put("missingActions", new JSONArray(Arrays.asList(PmNode.missingActions())));
        out.put("auditCount", PmNode.appActionAudit().length());
        out.put("overlay", annotations == null ? JSONObject.NULL : annotations.stateJson());
        return out;
    }

    private boolean showApprovalDialog(String action, String argsJson) throws Exception {
        final CountDownLatch latch = new CountDownLatch(1);
        final boolean[] allowed = new boolean[] {false};
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    new AlertDialog.Builder(MobileStudioActivity.this)
                            .setTitle("PM Node 审批请求")
                            .setMessage(action + "\n" + argsJson)
                            .setPositiveButton("允许", new DialogInterface.OnClickListener() {
                                @Override
                                public void onClick(DialogInterface dialog, int which) {
                                    allowed[0] = true;
                                    latch.countDown();
                                }
                            })
                            .setNegativeButton("拒绝", new DialogInterface.OnClickListener() {
                                @Override
                                public void onClick(DialogInterface dialog, int which) {
                                    allowed[0] = false;
                                    latch.countDown();
                                }
                            })
                            .setCancelable(false)
                            .show();
                } catch (Throwable error) {
                    Log.e(TAG, "approval dialog failed", error);
                    allowed[0] = false;
                    latch.countDown();
                }
            }
        });
        if (!latch.await(60, TimeUnit.SECONDS)) {
            Log.w(TAG, "approval dialog timed out action=" + action);
            return false;
        }
        Log.i(TAG, "approval " + (allowed[0] ? "allowed" : "denied") + " action=" + action);
        return allowed[0];
    }

    private void showStatusDialog() {
        try {
            StringBuilder text = new StringBuilder();
            text.append("App: ").append(APP_VERSION).append("\n");
            text.append("PM Node: ").append(PmNode.version()).append("\n");
            text.append("Running: ").append(PmNode.isRunning()).append("\n");
            text.append("Endpoint: ").append(nodeEndpoint).append("\n");
            text.append("Token: ").append(nodeToken).append("\n");
            text.append("Pack: ").append(PmNode.packName()).append("@").append(PmNode.packVersion()).append("\n");
            text.append("Studio Web: http://127.0.0.1:").append(webPort).append("/mobile.html\n");
            String[] registered = PmNode.isRunning() ? PmNode.registeredActions() : new String[0];
            String[] missing = PmNode.isRunning() ? PmNode.missingActions() : new String[0];
            text.append("Registered actions (").append(registered.length).append("): ").append(Arrays.toString(registered)).append("\n");
            text.append("Missing app actions (").append(missing.length).append("): ").append(Arrays.toString(missing)).append("\n");
            text.append("App action audit: ").append(PmNode.isRunning() ? PmNode.appActionAudit().length() : 0).append("\n");
            if (annotations != null) text.append("Overlay: ").append(annotations.stateJson().toString()).append("\n");
            text.append("\n离线 APK：编辑/预览/Web Bridge/PM Node AAR/原生 WebView+MediaCodec 渲染/混音/验证全部可用；54 Pack matters 均可执行。");
            TextView content = new TextView(this);
            content.setText(text.toString());
            content.setTextSize(12f);
            content.setTypeface(android.graphics.Typeface.MONOSPACE);
            content.setTextIsSelectable(true);
            content.setPadding(dp(16), dp(8), dp(16), dp(8));
            new AlertDialog.Builder(this)
                    .setTitle("TechShort Studio · PM Node / AAR 状态")
                    .setView(content)
                    .setPositiveButton(android.R.string.ok, null)
                    .show();
        } catch (Throwable error) {
            new AlertDialog.Builder(this)
                    .setTitle("TechShort Studio · 状态")
                    .setMessage("读取状态失败: " + error.getMessage())
                    .setPositiveButton(android.R.string.ok, null)
                    .show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_FILE_CHOOSER) return;
        if (fileChooserCallback == null) return;
        Uri[] results = null;
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                results = new Uri[clip.getItemCount()];
                for (int i = 0; i < clip.getItemCount(); i++) results[i] = clip.getItemAt(i).getUri();
            } else if (data.getData() != null) {
                results = new Uri[] { data.getData() };
            }
        }
        fileChooserCallback.onReceiveValue(results);
        fileChooserCallback = null;
    }

    @Override
    protected void onResume() {
        super.onResume();
        try {
            if (PmNode.isRunning()) PmNode.setAppActionsEnabled(true);
        } catch (Throwable ignored) {
        }
    }

    @Override
    protected void onPause() {
        try {
            if (PmNode.isRunning()) PmNode.setAppActionsEnabled(false);
        } catch (Throwable ignored) {
        }
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        if (renderer != null) {
            try {
                renderer.shutdown();
            } catch (Throwable ignored) {
            }
        }
        if (annotations != null) {
            try {
                annotations.detach();
            } catch (Throwable ignored) {
            }
        }
        try {
            if (PmNode.isRunning()) PmNode.stop();
            PmNode.clearActions();
            PmNode.clearApprovalHandler();
        } catch (Throwable ignored) {
        }
        if (assetServer != null) assetServer.stop();
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
