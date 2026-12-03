package com.meandyson.ke3simulator;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Map;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String LESSON =
        "https://media.githubusercontent.com/media/meandyson66/ke3-trainer/main/media/subject3.mp4";
    private static final int OPEN_FILE = 1;
    private static final int SAVE_FILE = 2;
    private static final Map<String, String> MIME = Map.of(
        "html", "text/html", "css", "text/css", "js", "text/javascript",
        "png", "image/png", "jpg", "image/jpeg");
    private WebView web;
    private ValueCallback<Uri[]> picker;
    private OutputStream output;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(true);
        web.addJavascriptInterface(new CourseExport(), "KE3Android");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (LESSON.equals(uri.toString()) && "GET".equals(request.getMethod())) return null;
                String path = uri.getPath();
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost())
                        && path != null && path.matches("/(?:assets/)?[a-zA-Z0-9_-]+\\.[a-z]+")) {
                    String mime = MIME.get(path.substring(path.lastIndexOf('.') + 1));
                    if (mime != null) {
                        try {
                            return new WebResourceResponse(mime, "UTF-8", getAssets().open(path.substring(1)));
                        } catch (IOException ignored) { }
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", Map.of(), null);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*");
                try {
                    startActivityForResult(intent, OPEN_FILE);
                } catch (android.content.ActivityNotFoundException e) {
                    picker = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        setContentView(web);
        web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == OPEN_FILE && picker != null) {
            Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
            ValueCallback<Uri[]> callback = picker;
            picker = null;
            callback.onReceiveValue(uri == null ? null : new Uri[]{uri});
        } else if (request == SAVE_FILE) {
            boolean ready = false;
            if (result == RESULT_OK && data != null && data.getData() != null) {
                try {
                    synchronized (this) {
                        output = getContentResolver().openOutputStream(data.getData());
                        ready = output != null;
                    }
                } catch (IOException | SecurityException ignored) { }
            }
            web.evaluateJavascript("window.ke3ExportDestination?.(" + ready + ")", null);
        }
    }

    private synchronized boolean finishExport() {
        if (output == null) return false;
        try {
            output.close();
            return true;
        } catch (IOException e) {
            return false;
        } finally {
            output = null;
        }
    }

    @Override protected void onDestroy() {
        finishExport();
        web.destroy();
        super.onDestroy();
    }

    public class CourseExport {
        @JavascriptInterface public void choose(String name) {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(intent, SAVE_FILE);
                } catch (android.content.ActivityNotFoundException e) {
                    web.evaluateJavascript("window.ke3ExportDestination?.(false)", null);
                }
            });
        }
        @JavascriptInterface public boolean write(String chunk) {
            synchronized (MainActivity.this) {
                if (output == null || chunk.length() > 90000) return false;
                try {
                    output.write(Base64.decode(chunk, Base64.DEFAULT));
                    return true;
                } catch (IOException | IllegalArgumentException e) {
                    finishExport();
                    return false;
                }
            }
        }
        @JavascriptInterface public boolean finish() {
            return finishExport();
        }
    }
}
