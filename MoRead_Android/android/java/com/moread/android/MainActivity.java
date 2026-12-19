package com.moread.android;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 墨悦 MoRead · Android 原生外壳
 * 仅负责 WebView 承载、文件选择、系统栏配色、返回键回传、分享与跨域 HTTP 代理，
 * 所有阅读与书库逻辑都在 assets/www 的 HTML/CSS/JS 中完成。
 */
public class MainActivity extends Activity {
    private static final int REQ_FILE = 1001;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private final ExecutorService io = Executors.newCachedThreadPool();
    private boolean pageReady = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        super.onCreate(savedInstanceState);

        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#E7EAF0"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);
        s.setLoadsImagesAutomatically(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= 21) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }
        if (Build.VERSION.SDK_INT >= 16) {
            s.setAllowFileAccessFromFileURLs(false);
            s.setAllowUniversalAccessFromFileURLs(false);
        }

        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                try {
                    Uri u = request.getUrl();
                    if (u != null && "moread.local".equals(u.getHost())) {
                        String path = u.getPath();
                        if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
                        if (path.contains("..")) return notFound();
                        InputStream is = getAssets().open("www" + path);
                        String mime = guessMime(path);
                        String enc = (mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("svg")) ? "utf-8" : null;
                        return new WebResourceResponse(mime, enc, 200, "OK", null, is);
                    }
                } catch (IOException e) {
                    return notFound();
                } catch (Exception e) {
                    return null;
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url == null) return false;
                if (url.startsWith("https://moread.local/")) return false;
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    openUrl(url);
                    return true;
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                view.evaluateJavascript("window.__androidResume&&window.__androidResume()", null);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    try { filePathCallback.onReceiveValue(null); } catch (Exception ignored) {}
                }
                filePathCallback = callback;
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(intent, REQ_FILE);
                } catch (Exception e) {
                    filePathCallback = null;
                    toast("无法打开文件选择器：" + e.getMessage());
                    return false;
                }
                return true;
            }
        });

        setContentView(webView);
        webView.loadUrl("https://moread.local/index.html");
    }

    private WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null,
            new ByteArrayInputStream("not found".getBytes(StandardCharsets.UTF_8)));
    }

    private String guessMime(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".gif")) return "image/gif";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".ttf")) return "font/ttf";
        if (p.endsWith(".otf")) return "font/otf";
        if (p.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            if (filePathCallback == null) return;
            Uri[] results = null;
            if (resultCode == Activity.RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    results = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) {
                        results[i] = clip.getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{ data.getData() };
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView == null || !pageReady) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
            "(function(){try{return !!(window.__androidBack&&window.__androidBack());}catch(e){return false;}})()",
            new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String value) {
                    if (!"true".equals(value)) {
                        finish();
                    }
                }
            });
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (pageReady && webView != null) {
            webView.evaluateJavascript("window.__androidPause&&window.__androidPause()", null);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pageReady && webView != null) {
            webView.evaluateJavascript("window.__androidResume&&window.__androidResume()", null);
        }
    }

    @Override
    protected void onDestroy() {
        try { io.shutdownNow(); } catch (Exception ignored) {}
        if (webView != null) {
            try {
                webView.removeJavascriptInterface("AndroidBridge");
                webView.destroy();
            } catch (Exception ignored) {}
        }
        super.onDestroy();
    }

    private void toast(final String msg) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try { Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show(); } catch (Exception ignored) {}
            }
        });
    }

    private void openUrl(String url) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Exception e) {
            toast("无法打开链接");
        }
    }

    private void applySystemBars(final String statusColor, final String navColor,
                                 final boolean darkStatusIcons, final boolean darkNavIcons) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    Window w = getWindow();
                    int sc = safeColor(statusColor, "#E7EAF0");
                    int nc = (navColor == null || navColor.trim().isEmpty()) ? sc : safeColor(navColor, "#E7EAF0");
                    w.setStatusBarColor(sc);
                    w.setNavigationBarColor(nc);
                    View dv = w.getDecorView();
                    int flags = dv.getSystemUiVisibility();
                    if (Build.VERSION.SDK_INT >= 23) {
                        if (darkStatusIcons) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                        else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    }
                    if (Build.VERSION.SDK_INT >= 26) {
                        if (darkNavIcons) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                        else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    }
                    dv.setSystemUiVisibility(flags);
                } catch (Exception ignored) {}
            }
        });
    }

    private int safeColor(String hex, String fallback) {
        try { return Color.parseColor(hex); } catch (Exception e) {
            try { return Color.parseColor(fallback); } catch (Exception e2) { return Color.WHITE; }
        }
    }

    private void setFullscreen(final boolean on) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    Window w = getWindow();
                    if (on) {
                        w.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                    } else {
                        w.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                    }
                } catch (Exception ignored) {}
            }
        });
    }

    private static final java.util.Set<String> STD_METHODS = new java.util.HashSet<String>(
            java.util.Arrays.asList("GET", "POST", "HEAD", "OPTIONS", "PUT", "DELETE", "TRACE", "PATCH"));

    private static class RawResp { int status; byte[] body; }

    /** 极简原始 HTTP 客户端：仅用于 HttpURLConnection 不支持的自定义方法（如 WebDAV MKCOL）。 */
    private RawResp rawHttp(String method, String urlStr, java.util.Map<String, String> headers, byte[] body,
                            int connectMs, int readMs) throws Exception {
        URL u = new URL(urlStr);
        boolean https = "https".equalsIgnoreCase(u.getProtocol());
        String host = u.getHost();
        int port = u.getPort() > 0 ? u.getPort() : (https ? 443 : 80);
        String path = u.getFile();
        if (path == null || path.isEmpty()) path = "/";
        java.net.Socket sock;
        if (https) {
            javax.net.ssl.SSLSocketFactory f = (javax.net.ssl.SSLSocketFactory) javax.net.ssl.SSLSocketFactory.getDefault();
            javax.net.ssl.SSLSocket s = (javax.net.ssl.SSLSocket) f.createSocket();
            s.connect(new java.net.InetSocketAddress(host, port), connectMs);
            try {
                javax.net.ssl.SSLParameters p = s.getSSLParameters();
                if (Build.VERSION.SDK_INT >= 24) p.setEndpointIdentificationAlgorithm("HTTPS");
                s.setSSLParameters(p);
            } catch (Throwable ignored) {}
            s.startHandshake();
            sock = s;
        } else {
            sock = new java.net.Socket();
            sock.connect(new java.net.InetSocketAddress(host, port), connectMs);
        }
        try {
            sock.setSoTimeout(readMs);
            OutputStream os = sock.getOutputStream();
            StringBuilder sb = new StringBuilder();
            sb.append(method).append(' ').append(path).append(" HTTP/1.1\r\n");
            sb.append("Host: ").append(host);
            if (u.getPort() > 0) sb.append(':').append(port);
            sb.append("\r\n");
            sb.append("Connection: close\r\n");
            boolean hasUA = false, hasCT = false;
            if (headers != null) {
                for (java.util.Map.Entry<String, String> e : headers.entrySet()) {
                    String k = e.getKey();
                    String v = e.getValue() == null ? "" : e.getValue();
                    String lk = k.toLowerCase(java.util.Locale.ROOT);
                    if ("host".equals(lk) || "connection".equals(lk) || "content-length".equals(lk) || "accept-encoding".equals(lk)) continue;
                    if ("content-type".equals(lk)) hasCT = true;
                    if ("user-agent".equals(lk)) hasUA = true;
                    sb.append(k).append(": ").append(v).append("\r\n");
                }
            }
            if (!hasUA) sb.append("User-Agent: MoRead/1.10\r\n");
            if (body != null) {
                if (body.length > 0 && !hasCT) sb.append("Content-Type: application/octet-stream\r\n");
                sb.append("Content-Length: ").append(body.length).append("\r\n");
            }
            sb.append("\r\n");
            os.write(sb.toString().getBytes(StandardCharsets.UTF_8));
            if (body != null && body.length > 0) os.write(body);
            os.flush();
            InputStream in = new java.io.BufferedInputStream(sock.getInputStream());
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) all.write(buf, 0, n);
            byte[] raw = all.toByteArray();
            int sep = -1;
            for (int i = 0; i + 3 < raw.length; i++) {
                if (raw[i] == '\r' && raw[i + 1] == '\n' && raw[i + 2] == '\r' && raw[i + 3] == '\n') { sep = i; break; }
            }
            if (sep < 0) throw new IOException("无效的 HTTP 响应");
            String headStr = new String(raw, 0, sep, StandardCharsets.ISO_8859_1);
            String[] lines = headStr.split("\r\n");
            int status = 0;
            try {
                String[] sp = lines[0].split(" ");
                if (sp.length > 1) status = Integer.parseInt(sp[1]);
            } catch (Exception ignored) {}
            boolean chunked = false, gzip = false;
            for (int i = 1; i < lines.length; i++) {
                String ln = lines[i];
                int ci = ln.indexOf(':');
                if (ci < 0) continue;
                String k = ln.substring(0, ci).trim().toLowerCase(java.util.Locale.ROOT);
                String v = ln.substring(ci + 1).trim().toLowerCase(java.util.Locale.ROOT);
                if ("transfer-encoding".equals(k) && v.contains("chunked")) chunked = true;
                if ("content-encoding".equals(k) && v.contains("gzip")) gzip = true;
            }
            int off = sep + 4;
            byte[] bodyBytes;
            if (chunked) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                int p = off;
                while (p < raw.length) {
                    int le = -1;
                    for (int i = p; i + 1 < raw.length; i++) {
                        if (raw[i] == '\r' && raw[i + 1] == '\n') { le = i; break; }
                    }
                    if (le < 0) break;
                    String sz = new String(raw, p, le - p, StandardCharsets.ISO_8859_1).trim();
                    int semi = sz.indexOf(';');
                    if (semi >= 0) sz = sz.substring(0, semi).trim();
                    int len = 0;
                    try { len = Integer.parseInt(sz, 16); } catch (Exception ignored) {}
                    p = le + 2;
                    if (len <= 0) break;
                    if (p + len > raw.length) len = raw.length - p;
                    out.write(raw, p, len);
                    p += len + 2;
                }
                bodyBytes = out.toByteArray();
            } else {
                if (off > raw.length) off = raw.length;
                bodyBytes = java.util.Arrays.copyOfRange(raw, off, raw.length);
            }
            if (gzip && bodyBytes.length > 0) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                java.util.zip.GZIPInputStream gz = new java.util.zip.GZIPInputStream(new ByteArrayInputStream(bodyBytes));
                byte[] b2 = new byte[8192];
                int m;
                while ((m = gz.read(b2)) > 0) out.write(b2, 0, m);
                gz.close();
                bodyBytes = out.toByteArray();
            }
            RawResp rr = new RawResp();
            rr.status = status;
            rr.body = bodyBytes;
            return rr;
        } finally {
            try { sock.close(); } catch (Exception ignored) {}
        }
    }

    private void doHttp(final int id, final String url, final String method,
                        final String headersJson, final String body) {
        JSONObject res = new JSONObject();
        HttpURLConnection conn = null;
        try {
            String m = (method == null || method.trim().isEmpty()) ? "GET" : method.trim().toUpperCase(Locale.ROOT);
            java.util.LinkedHashMap<String, String> headers = new java.util.LinkedHashMap<String, String>();
            boolean b64Req = false, b64Res = false;
            if (headersJson != null && !headersJson.isEmpty()) {
                JSONObject h = new JSONObject(headersJson);
                Iterator<String> it = h.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    String v = h.optString(k, "");
                    String lk = k.toLowerCase(Locale.ROOT);
                    if ("x-moread-res-b64".equals(lk)) { b64Res = "1".equals(v); continue; }
                    if ("x-moread-req-b64".equals(lk)) { b64Req = "1".equals(v); continue; }
                    headers.put(k, v);
                }
            }
            byte[] bodyBytes = null;
            if (body != null) {
                bodyBytes = b64Req ? android.util.Base64.decode(body, android.util.Base64.DEFAULT)
                        : body.getBytes(StandardCharsets.UTF_8);
            }
            int status = 0;
            byte[] rb;
            if (!STD_METHODS.contains(m)) {
                // WebDAV 扩展方法（MKCOL / PROPFIND 等）：HttpURLConnection 只允许标准方法
                RawResp rr = rawHttp(m, url, headers, bodyBytes, 20000, 60000);
                status = rr.status;
                rb = rr.body == null ? new byte[0] : rr.body;
            } else {
                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setRequestMethod(m);
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(60000);
                conn.setInstanceFollowRedirects(true);
                boolean hasContentType = false;
                for (java.util.Map.Entry<String, String> e : headers.entrySet()) {
                    if ("content-type".equalsIgnoreCase(e.getKey())) hasContentType = true;
                    conn.setRequestProperty(e.getKey(), e.getValue());
                }
                if (!"GET".equals(m) && !"HEAD".equals(m) && bodyBytes != null) {
                    conn.setDoOutput(true);
                    if (!hasContentType) conn.setRequestProperty("Content-Type", b64Req ? "application/octet-stream" : "application/json; charset=utf-8");
                    conn.setFixedLengthStreamingMode(bodyBytes.length);
                    OutputStream os = conn.getOutputStream();
                    os.write(bodyBytes);
                    os.flush();
                    os.close();
                }
                status = conn.getResponseCode();
                InputStream is = null;
                try {
                    is = (status >= 400) ? conn.getErrorStream() : conn.getInputStream();
                } catch (Exception e) {
                    is = conn.getErrorStream();
                }
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                if (is != null) {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
                    is.close();
                }
                rb = bo.toByteArray();
            }
            res.put("ok", status >= 200 && status < 400);
            res.put("status", status);
            res.put("body", b64Res ? android.util.Base64.encodeToString(rb, android.util.Base64.NO_WRAP) : new String(rb, StandardCharsets.UTF_8));
            res.put("error", "");
        } catch (Exception e) {
            try {
                res.put("ok", false);
                res.put("status", 0);
                res.put("body", "");
                res.put("error", e.getClass().getSimpleName() + (e.getMessage() != null ? (": " + e.getMessage()) : ""));
            } catch (Exception ignored) {}
        } finally {
            if (conn != null) {
                try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }
        final String js = res.toString();
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    if (webView != null) {
                        webView.evaluateJavascript(
                            "window.__bridgeResolve&&window.__bridgeResolve(" + id + "," + js + ")", null);
                    }
                } catch (Exception ignored) {}
            }
        });
    }

    public class Bridge {
        @JavascriptInterface
        public void setSystemBars(String statusColor, String navColor, boolean darkStatusIcons, boolean darkNavIcons) {
            applySystemBars(statusColor, navColor, darkStatusIcons, darkNavIcons);
        }

        @JavascriptInterface
        public void setFullscreen(boolean on) {
            MainActivity.this.setFullscreen(on);
        }

        @JavascriptInterface
        public void keepScreenOn(final boolean on) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    } catch (Exception ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void shareText(final String text, final String title) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        Intent i = new Intent(Intent.ACTION_SEND);
                        i.setType("text/plain");
                        i.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
                        if (title != null) i.putExtra(Intent.EXTRA_SUBJECT, title);
                        startActivity(Intent.createChooser(i, title == null ? "分享" : title));
                    } catch (Exception e) {
                        toast("分享失败");
                    }
                }
            });
        }

        @JavascriptInterface
        public void openExternal(final String url) {
            runOnUiThread(new Runnable() {
                @Override public void run() { openUrl(url); }
            });
        }

        @JavascriptInterface
        public void toast(final String msg) {
            MainActivity.this.toast(msg);
        }

        @JavascriptInterface
        public void haptic() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try { webView.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY); } catch (Exception ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(new Runnable() {
                @Override public void run() { finish(); }
            });
        }

        @JavascriptInterface
        public String getVersion() {
            try {
                String vn = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
                if (vn != null && !vn.isEmpty()) return vn;
            } catch (Exception ignored) {}
            return "1.10";
        }

        @JavascriptInterface
        public void httpRequest(final int id, final String url, final String method,
                                final String headersJson, final String body) {
            io.execute(new Runnable() {
                @Override public void run() {
                    doHttp(id, url, method, headersJson, body);
                }
            });
        }
    }
}