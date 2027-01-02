package com.techshort.studio;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * JavaScript bridge for offline file persistence and native rendering.
 *
 * <p>All paths are virtual paths under the app-private {@code mobile-fs} root:
 * {@code public/assets/uploads/...}, {@code out/...} and {@code studio/...}.
 * Path traversal is rejected. File writes are synchronous on the WebView
 * JavaBridge thread; rendering calls are delegated to the Activity.
 */
public final class TechShortNative {
    public interface Host {
        String platformInfoJson();
        void startNativeRender(String requestJson);
        void cancelNativeRender(String jobId);
    }

    private final Host host;
    private final File root;
    private final Context context;

    public TechShortNative(Host host, File root, Context context) {
        this.host = host;
        this.root = root;
        this.context = context;
        if (!root.exists()) {
            //noinspection ResultOfMethodCallIgnored
            root.mkdirs();
        }
    }

    public File getRoot() {
        return root;
    }

    @JavascriptInterface
    public String platformInfo() {
        return host.platformInfoJson();
    }

    @JavascriptInterface
    public boolean writeFileBase64(String path, String base64) {
        File target = resolveWritable(path);
        if (target == null) return false;
        File parent = target.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) return false;
        try {
            byte[] bytes = base64 == null ? new byte[0] : Base64.decode(base64, Base64.DEFAULT);
            FileOutputStream output = new FileOutputStream(target, false);
            try {
                output.write(bytes);
            } finally {
                output.close();
            }
            return true;
        } catch (Throwable error) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean appendFileBase64(String path, String base64) {
        File target = resolveWritable(path);
        if (target == null) return false;
        File parent = target.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) return false;
        try {
            byte[] bytes = base64 == null ? new byte[0] : Base64.decode(base64, Base64.DEFAULT);
            FileOutputStream output = new FileOutputStream(target, true);
            try {
                output.write(bytes);
            } finally {
                output.close();
            }
            return true;
        } catch (Throwable error) {
            return false;
        }
    }

    @JavascriptInterface
    public String readFileBase64(String path) {
        File target = resolveReadable(path);
        if (target == null || !target.isFile() || target.length() > 64L * 1024 * 1024) return null;
        try {
            FileInputStream input = new FileInputStream(target);
            try {
                byte[] data = new byte[(int) target.length()];
                int offset = 0;
                while (offset < data.length) {
                    int read = input.read(data, offset, data.length - offset);
                    if (read < 0) break;
                    offset += read;
                }
                byte[] exact = offset == data.length ? data : java.util.Arrays.copyOf(data, offset);
                return Base64.encodeToString(exact, Base64.NO_WRAP);
            } finally {
                input.close();
            }
        } catch (Throwable error) {
            return null;
        }
    }

    @JavascriptInterface
    public boolean deleteFile(String path) {
        File target = resolveReadable(path);
        if (target == null || !target.exists()) return false;
        return target.delete();
    }

    @JavascriptInterface
    public boolean fileExists(String path) {
        File target = resolveReadable(path);
        return target != null && target.isFile();
    }

    @JavascriptInterface
    public long fileSize(String path) {
        File target = resolveReadable(path);
        return target != null && target.isFile() ? target.length() : 0L;
    }

    @JavascriptInterface
    public String listFiles(String dir) {
        JSONArray out = new JSONArray();
        String normalized = dir == null ? "" : dir.replace('\\', '/');
        while (normalized.startsWith("/")) normalized = normalized.substring(1);
        if (normalized.contains("..") || normalized.indexOf('\0') >= 0) return out.toString();
        File base = normalized.isEmpty() ? root : new File(root, normalized);
        try {
            String rootCanonical = root.getCanonicalPath();
            if (!base.getCanonicalPath().startsWith(rootCanonical)) return out.toString();
            collectFiles(base, out);
        } catch (IOException ignored) {
        }
        return out.toString();
    }

    @JavascriptInterface
    public void startRender(String requestJson) {
        host.startNativeRender(requestJson);
    }

    @JavascriptInterface
    public void cancelRender(String jobId) {
        host.cancelNativeRender(jobId);
    }

    @JavascriptInterface
    public String probeMedia(String path) {
        try {
            File target = resolveReadable(path);
            if (target == null || !target.isFile()) {
                return new JSONObject().put("error", "media not found: " + path).toString();
            }
            return MobileMediaAnalyzer.probe(target).toString();
        } catch (Throwable error) {
            try {
                return new JSONObject().put("error", error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage()).toString();
            } catch (Exception ignored) {
                return "{\"error\":\"probe failed\"}";
            }
        }
    }

    @JavascriptInterface
    public String decodeAudioToPcm(String path, String pcmPath, int sampleRate, int channels) {
        try {
            File input = resolveReadable(path);
            if (input == null || !input.isFile()) {
                return new JSONObject().put("error", "media not found: " + path).toString();
            }
            File output = resolveWritable(pcmPath);
            if (output == null) return new JSONObject().put("error", "invalid pcm path: " + pcmPath).toString();
            JSONObject result = MobileMediaAnalyzer.decodeAudioToPcm(input, output, sampleRate, channels);
            result.put("pcmPath", normalize(pcmPath));
            result.put("bytes", output.length());
            return result.toString();
        } catch (Throwable error) {
            try {
                return new JSONObject().put("error", error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage()).toString();
            } catch (Exception ignored) {
                return "{\"error\":\"decode failed\"}";
            }
        }
    }

    @JavascriptInterface
    public void log(String message) {
        android.util.Log.i("PmTechShort", "js " + message);
    }

    @JavascriptInterface
    public String saveDownload(String name, String base64, String mime) {
        try {
            String safe = name == null ? "download" : name.replaceAll("[^A-Za-z0-9._-]+", "_");
            if (safe.isEmpty()) safe = "download";
            byte[] bytes = base64 == null ? new byte[0] : Base64.decode(base64, Base64.DEFAULT);
            String resolvedMime = (mime == null || mime.isEmpty() || mime.contains("/") == false) ? "application/octet-stream" : mime;
            String location;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = context.getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                values.put(MediaStore.MediaColumns.MIME_TYPE, resolvedMime);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/TechShortStudio");
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("MediaStore insert failed");
                OutputStream stream = resolver.openOutputStream(uri);
                if (stream == null) throw new IllegalStateException("cannot open MediaStore output");
                try {
                    stream.write(bytes);
                } finally {
                    stream.close();
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(uri, done, null, null);
                location = Environment.DIRECTORY_DOWNLOADS + "/TechShortStudio/" + safe;
            } else {
                File dir = new File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "TechShortStudio");
                if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("cannot create download dir");
                File target = new File(dir, safe);
                FileOutputStream output = new FileOutputStream(target, false);
                try {
                    output.write(bytes);
                } finally {
                    output.close();
                }
                location = target.getAbsolutePath();
            }
            final String message = "已保存到 " + location;
            new Handler(Looper.getMainLooper()).post(new Runnable() {
                @Override
                public void run() {
                    Toast.makeText(context, message, Toast.LENGTH_LONG).show();
                }
            });
            JSONObject result = new JSONObject();
            result.put("ok", true);
            result.put("path", location);
            result.put("bytes", bytes.length);
            return result.toString();
        } catch (Throwable error) {
            try {
                return new JSONObject().put("ok", false).put("error", error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage()).toString();
            } catch (Exception ignored) {
                return "{\"ok\":false,\"error\":\"save failed\"}";
            }
        }
    }

    private void collectFiles(File base, JSONArray out) {
        if (base == null || !base.exists()) return;
        File[] children = base.listFiles();
        if (children == null) return;
        String rootPath;
        try {
            rootPath = root.getCanonicalPath();
        } catch (IOException error) {
            return;
        }
        for (File child : children) {
            if (child.isDirectory()) {
                collectFiles(child, out);
            } else if (child.isFile()) {
                try {
                    String path = child.getCanonicalPath();
                    if (path.startsWith(rootPath + File.separator)) {
                        out.put(path.substring(rootPath.length() + 1).replace('\\', '/'));
                    }
                } catch (IOException ignored) {
                }
            }
        }
    }

    private boolean allowedWritable(String normalized) {
        return normalized.startsWith("public/assets/uploads/")
                || normalized.startsWith("out/")
                || normalized.startsWith("studio/");
    }

    private boolean allowedReadable(String normalized) {
        return allowedWritable(normalized) || normalized.startsWith("public/assets/");
    }

    private File resolveWritable(String path) {
        String normalized = normalize(path);
        if (normalized == null || !allowedWritable(normalized)) return null;
        return resolveInside(normalized);
    }

    private File resolveReadable(String path) {
        String normalized = normalize(path);
        if (normalized == null || !allowedReadable(normalized)) return null;
        return resolveInside(normalized);
    }

    private static String normalize(String path) {
        if (path == null) return null;
        String normalized = path.replace('\\', '/');
        while (normalized.startsWith("/")) normalized = normalized.substring(1);
        if (normalized.isEmpty() || normalized.contains("..") || normalized.indexOf('\0') >= 0) return null;
        return normalized;
    }

    private File resolveInside(String normalized) {
        File target = new File(root, normalized);
        try {
            String rootCanonical = root.getCanonicalPath();
            String targetCanonical = target.getCanonicalPath();
            if (!targetCanonical.equals(rootCanonical) && !targetCanonical.startsWith(rootCanonical + File.separator)) return null;
            return target;
        } catch (IOException error) {
            return null;
        }
    }

    public static byte[] readSmallFile(File file) throws IOException {
        FileInputStream input = new FileInputStream(file);
        try {
            byte[] buffer = new byte[(int) Math.min(file.length(), 8 * 1024 * 1024)];
            int offset = 0;
            while (offset < buffer.length) {
                int read = input.read(buffer, offset, buffer.length - offset);
                if (read < 0) break;
                offset += read;
            }
            return buffer;
        } finally {
            input.close();
        }
    }
}
