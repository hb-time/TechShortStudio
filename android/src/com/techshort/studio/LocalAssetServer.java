package com.techshort.studio;

import android.content.res.AssetManager;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Tiny loopback-only static asset server for the bundled mobile Studio SPA.
 *
 * <p>Android WebView blocks ES modules on file:// origins, so the APK serves
 * its embedded web bundle from an ephemeral 127.0.0.1 HTTP port with Range
 * support for audio/video preview.
 */
public final class LocalAssetServer {
    private static final int MAX_ASSET_BYTES = 24 * 1024 * 1024;

    private final AssetManager assets;
    private final String rootAssetDir;
    private final File mobileFsRoot;
    private ServerSocket serverSocket;
    private ExecutorService pool;
    private Thread acceptThread;
    private volatile boolean running;
    private int port;

    public LocalAssetServer(AssetManager assets, String rootAssetDir) {
        this(assets, rootAssetDir, null);
    }

    public LocalAssetServer(AssetManager assets, String rootAssetDir, File mobileFsRoot) {
        this.assets = assets;
        this.rootAssetDir = rootAssetDir;
        this.mobileFsRoot = mobileFsRoot;
    }

    public int start() throws IOException {
        serverSocket = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        port = serverSocket.getLocalPort();
        running = true;
        pool = Executors.newCachedThreadPool();
        acceptThread = new Thread(new Runnable() {
            @Override
            public void run() {
                while (running) {
                    try {
                        final Socket socket = serverSocket.accept();
                        pool.execute(new Runnable() {
                            @Override
                            public void run() {
                                handle(socket);
                            }
                        });
                    } catch (IOException error) {
                        if (running) {
                            // Socket closed or transient accept failure; loop continues while running.
                        }
                    }
                }
            }
        }, "TechShortAssetServer");
        acceptThread.setDaemon(true);
        acceptThread.start();
        return port;
    }

    public int port() {
        return port;
    }

    public void stop() {
        running = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {
        }
        if (pool != null) pool.shutdownNow();
    }

    private void handle(Socket socket) {
        try {
            socket.setSoTimeout(8000);
            InputStream input = socket.getInputStream();
            OutputStream output = socket.getOutputStream();
            String requestLine = readLine(input);
            if (requestLine == null || requestLine.isEmpty()) return;
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                sendText(output, 400, "Bad Request", "bad request");
                return;
            }
            String method = parts[0].toUpperCase(Locale.ROOT);
            String target = parts[1];
            String rangeHeader = null;
            String line;
            while ((line = readLine(input)) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon > 0) {
                    String name = line.substring(0, colon).trim().toLowerCase(Locale.ROOT);
                    if ("range".equals(name)) rangeHeader = line.substring(colon + 1).trim();
                }
            }

            int query = target.indexOf('?');
            if (query >= 0) target = target.substring(0, query);
            int fragment = target.indexOf('#');
            if (fragment >= 0) target = target.substring(0, fragment);
            target = URLDecoder.decode(target, "UTF-8");
            if (target.equals("/") || target.isEmpty()) target = "/mobile.html";
            if (target.contains("..") || target.contains("\\") || target.indexOf('\0') >= 0) {
                sendText(output, 403, "Forbidden", "forbidden");
                return;
            }
            if ("OPTIONS".equals(method)) {
                output.write(("HTTP/1.1 204 No Content\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                output.flush();
                return;
            }
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                sendText(output, 405, "Method Not Allowed", "method not allowed");
                return;
            }
            if (target.startsWith("/mobile-files/")) {
                File file = resolveMobileFile(target.substring("/mobile-files/".length()));
                if (file == null || !file.isFile()) {
                    sendText(output, 404, "Not Found", "not found: " + target);
                    return;
                }
                serveDiskFile(file, mimeFor(file.getName()), rangeHeader, output, "HEAD".equals(method));
                return;
            }
            if (target.startsWith("/assets/") && mobileFsRoot != null) {
                File uploaded = resolveMobileFile("public" + target);
                if (uploaded != null && uploaded.isFile()) {
                    serveDiskFile(uploaded, mimeFor(target), rangeHeader, output, "HEAD".equals(method));
                    return;
                }
            }
            String assetPath = rootAssetDir + (target.startsWith("/") ? target : "/" + target);
            byte[] body;
            try {
                body = readAsset(assetPath);
            } catch (IOException missing) {
                sendText(output, 404, "Not Found", "not found: " + target);
                return;
            }
            String mime = mimeFor(target);
            int start = 0;
            int end = body.length - 1;
            boolean partial = false;
            if (rangeHeader != null && rangeHeader.startsWith("bytes=") && body.length > 0) {
                String spec = rangeHeader.substring("bytes=".length());
                int comma = spec.indexOf(',');
                if (comma >= 0) spec = spec.substring(0, comma);
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    String left = spec.substring(0, dash).trim();
                    String right = spec.substring(dash + 1).trim();
                    try {
                        if (left.isEmpty()) {
                            int suffix = Integer.parseInt(right);
                            start = Math.max(0, body.length - suffix);
                            end = body.length - 1;
                        } else {
                            start = Integer.parseInt(left);
                            end = right.isEmpty() ? body.length - 1 : Math.min(body.length - 1, Integer.parseInt(right));
                        }
                        partial = start >= 0 && start < body.length && end >= start;
                        if (!partial) {
                            start = 0;
                            end = body.length - 1;
                        }
                    } catch (NumberFormatException ignored) {
                        partial = false;
                    }
                }
            }
            int length = end >= start ? end - start + 1 : 0;
            StringBuilder headers = new StringBuilder();
            if (partial) headers.append("HTTP/1.1 206 Partial Content\r\n");
            else headers.append("HTTP/1.1 200 OK\r\n");
            headers.append("Content-Type: ").append(mime).append("\r\n");
            headers.append("Content-Length: ").append(length).append("\r\n");
            headers.append("Accept-Ranges: bytes\r\n");
            if (partial) headers.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(body.length).append("\r\n");
            headers.append("Cache-Control: no-cache\r\n");
            headers.append("Connection: close\r\n\r\n");
            output.write(headers.toString().getBytes(StandardCharsets.US_ASCII));
            if (!"HEAD".equals(method) && length > 0) output.write(body, start, length);
            output.flush();
        } catch (Exception ignored) {
            // Best-effort static server: close the socket below.
        } finally {
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
    }

    private File resolveMobileFile(String relative) {
        if (mobileFsRoot == null || relative == null) return null;
        String normalized = relative.replace('\\', '/');
        while (normalized.startsWith("/")) normalized = normalized.substring(1);
        if (normalized.isEmpty() || normalized.contains("..") || normalized.indexOf('\0') >= 0) return null;
        File file = new File(mobileFsRoot, normalized);
        try {
            String rootCanonical = mobileFsRoot.getCanonicalPath();
            String canonical = file.getCanonicalPath();
            if (!canonical.startsWith(rootCanonical + File.separator)) return null;
            return file;
        } catch (IOException error) {
            return null;
        }
    }

    private static void serveDiskFile(
            File file, String mime, String rangeHeader, OutputStream output, boolean headOnly) throws IOException {
        long length = file.length();
        long start = 0;
        long end = length - 1;
        boolean partial = false;
        if (rangeHeader != null && rangeHeader.startsWith("bytes=") && length > 0) {
            String spec = rangeHeader.substring("bytes=".length());
            int comma = spec.indexOf(',');
            if (comma >= 0) spec = spec.substring(0, comma);
            int dash = spec.indexOf('-');
            if (dash >= 0) {
                String left = spec.substring(0, dash).trim();
                String right = spec.substring(dash + 1).trim();
                try {
                    if (left.isEmpty()) {
                        long suffix = Long.parseLong(right);
                        start = Math.max(0, length - suffix);
                        end = length - 1;
                    } else {
                        start = Long.parseLong(left);
                        end = right.isEmpty() ? length - 1 : Math.min(length - 1, Long.parseLong(right));
                    }
                    partial = start >= 0 && start < length && end >= start;
                    if (!partial) {
                        start = 0;
                        end = length - 1;
                    }
                } catch (NumberFormatException ignored) {
                    partial = false;
                }
            }
        }
        long contentLength = end >= start ? end - start + 1 : 0;
        StringBuilder headers = new StringBuilder();
        headers.append(partial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
        headers.append("Content-Type: ").append(mime).append("\r\n");
        headers.append("Content-Length: ").append(contentLength).append("\r\n");
        headers.append("Accept-Ranges: bytes\r\n");
        if (partial) {
            headers.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(length).append("\r\n");
        }
        headers.append("Cache-Control: no-cache\r\n");
        headers.append("Connection: close\r\n\r\n");
        output.write(headers.toString().getBytes(StandardCharsets.US_ASCII));
        if (!headOnly && contentLength > 0) {
            RandomAccessFile raf = new RandomAccessFile(file, "r");
            try {
                raf.seek(start);
                byte[] buffer = new byte[64 * 1024];
                long remaining = contentLength;
                while (remaining > 0) {
                    int read = raf.read(buffer, 0, (int) Math.min(buffer.length, remaining));
                    if (read < 0) break;
                    output.write(buffer, 0, read);
                    remaining -= read;
                }
            } finally {
                raf.close();
            }
        }
        output.flush();
    }

    private byte[] readAsset(String assetPath) throws IOException {
        InputStream stream = assets.open(assetPath);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16 * 1024];
            int total = 0;
            int read;
            while ((read = stream.read(buffer)) >= 0) {
                total += read;
                if (total > MAX_ASSET_BYTES) throw new IOException("asset too large");
                out.write(buffer, 0, read);
            }
            return out.toByteArray();
        } finally {
            stream.close();
        }
    }

    private static String readLine(InputStream input) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        int value;
        boolean any = false;
        while ((value = input.read()) >= 0) {
            any = true;
            if (value == '\n') break;
            if (value != '\r') out.write(value);
            if (out.size() > 16 * 1024) break;
        }
        if (!any && out.size() == 0) return null;
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void sendText(OutputStream output, int status, String reason, String message) throws IOException {
        byte[] body = message.getBytes(StandardCharsets.UTF_8);
        String headers = "HTTP/1.1 " + status + " " + reason + "\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n";
        output.write(headers.getBytes(StandardCharsets.US_ASCII));
        output.write(body);
        output.flush();
    }

    private static String mimeFor(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html; charset=utf-8";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript; charset=utf-8";
        if (lower.endsWith(".css")) return "text/css; charset=utf-8";
        if (lower.endsWith(".json")) return "application/json; charset=utf-8";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".m4a")) return "audio/mp4";
        if (lower.endsWith(".ogg")) return "audio/ogg";
        if (lower.endsWith(".mp4")) return "video/mp4";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".otf")) return "font/otf";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".txt") || lower.endsWith(".md")) return "text/plain; charset=utf-8";
        return "application/octet-stream";
    }
}
