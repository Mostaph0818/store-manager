package com.storemanager.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

/**
 * Store Manager Android shell.
 *
 * A lightweight WebView client for the deployed Store Manager web app.
 * End users never see or enter a server URL: the app opens the deployed
 * frontend directly (DEFAULT_URL below, baked in at build time).
 *
 * Admin escape hatch (hidden, not shown to end users): tap the top corner
 * of the screen 5 times quickly, or long-press the title on the loading /
 * error screen, to open «إعدادات الخادم» and change the URL. The override
 * is stored in SharedPreferences; a URL saved by an older version is kept
 * silently. No API keys or secrets are embedded.
 */
public class MainActivity extends Activity {

    private static final String PREFS = "store_manager";
    private static final String KEY_URL = "server_url";
    // Deployed frontend, baked in at build time. This is the URL documented
    // in DEPLOYMENT.md; the frontend talks to the Render API itself.
    private static final String DEFAULT_URL = "https://store-manager.vercel.app";
    // Placeholder default of v1.0.0 (API-only host, not the frontend). If an
    // old install saved exactly this, migrate it to DEFAULT_URL silently.
    private static final String OLD_PLACEHOLDER_URL = "https://store-manager-api.onrender.com";
    private static final int FILE_CHOOSER_REQUEST = 1001;

    private WebView webView;
    private ProgressBar progressBar;
    private LinearLayout loadingLayout;
    private LinearLayout errorLayout;
    private boolean mainFrameError = false;
    private boolean firstPageLoaded = false;

    // Hidden admin gesture state: 5 quick taps in a top corner.
    private int cornerTapCount = 0;
    private long firstCornerTapAt = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);

        webView = new WebView(this);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        FrameLayout.LayoutParams progressParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, dp(4));
        progressParams.gravity = Gravity.TOP;
        root.addView(progressBar, progressParams);

        loadingLayout = buildLoadingLayout();
        root.addView(loadingLayout, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        errorLayout = buildErrorLayout();
        errorLayout.setVisibility(View.GONE);
        root.addView(errorLayout, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        setContentView(root);
        setupWebView();
        setupHiddenAdminGesture();

        // No prompt, ever: saved override if there is one, else the default.
        webView.loadUrl(currentUrl());
    }

    private LinearLayout buildLoadingLayout() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setPadding(dp(32), dp(32), dp(32), dp(32));
        layout.setBackgroundColor(0xFFFFFFFF);

        TextView title = new TextView(this);
        title.setText("إدارة المتجر");
        title.setTextSize(24);
        title.setGravity(Gravity.CENTER);
        // Hidden admin entry point.
        title.setOnLongClickListener(v -> {
            showServerSettingsDialog();
            return true;
        });
        layout.addView(title);

        ProgressBar spinner = new ProgressBar(this);
        LinearLayout.LayoutParams spinnerParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT);
        spinnerParams.topMargin = dp(24);
        spinnerParams.gravity = Gravity.CENTER_HORIZONTAL;
        layout.addView(spinner, spinnerParams);

        TextView hint = new TextView(this);
        hint.setText("جارٍ التحميل…");
        hint.setGravity(Gravity.CENTER);
        hint.setPadding(0, dp(16), 0, 0);
        layout.addView(hint);

        return layout;
    }

    private LinearLayout buildErrorLayout() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setPadding(dp(32), dp(32), dp(32), dp(32));
        layout.setBackgroundColor(0xFFFFFFFF);

        TextView title = new TextView(this);
        title.setText("تعذّر الاتصال");
        title.setTextSize(20);
        title.setGravity(Gravity.CENTER);
        // Hidden admin entry point.
        title.setOnLongClickListener(v -> {
            showServerSettingsDialog();
            return true;
        });
        layout.addView(title);

        TextView message = new TextView(this);
        message.setText("تحقق من اتصالك بالإنترنت ثم حاول مرة أخرى.");
        message.setGravity(Gravity.CENTER);
        message.setPadding(0, dp(12), 0, dp(20));
        layout.addView(message);

        Button retry = new Button(this);
        retry.setText("إعادة المحاولة");
        retry.setOnClickListener(v -> {
            errorLayout.setVisibility(View.GONE);
            mainFrameError = false;
            if (!firstPageLoaded) {
                loadingLayout.setVisibility(View.VISIBLE);
            }
            webView.loadUrl(currentUrl());
        });
        layout.addView(retry);

        return layout;
    }

    private void setupWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUserAgentString(settings.getUserAgentString() + " StoreManagerAndroid/1.0.1");

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    return false;
                }
                // tel:, mailto:, whatsapp:, intent: etc. go to external apps.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {
                    Toast.makeText(MainActivity.this, "لا يوجد تطبيق لفتح هذا الرابط", Toast.LENGTH_SHORT).show();
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                mainFrameError = false;
                errorLayout.setVisibility(View.GONE);
                progressBar.setVisibility(View.VISIBLE);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                progressBar.setVisibility(View.GONE);
                if (!mainFrameError) {
                    firstPageLoaded = true;
                    loadingLayout.setVisibility(View.GONE);
                    errorLayout.setVisibility(View.GONE);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showError();
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request,
                                            WebResourceResponse errorResponse) {
                if (request.isForMainFrame() && errorResponse.getStatusCode() >= 400) {
                    showError();
                }
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                showError();
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = callback;
                Intent intent = params.createIntent();
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                } catch (Exception e) {
                    fileCallback = null;
                    Toast.makeText(MainActivity.this, "تعذّر فتح منتقي الملفات", Toast.LENGTH_SHORT).show();
                    return false;
                }
                return true;
            }
        });
    }

    private ValueCallback<Uri[]> fileCallback;

    private void showError() {
        mainFrameError = true;
        progressBar.setVisibility(View.GONE);
        loadingLayout.setVisibility(View.GONE);
        errorLayout.setVisibility(View.VISIBLE);
    }

    /**
     * Hidden admin gesture: 5 quick taps in either top corner open the
     * server settings. Taps are observed, never consumed, so the web app
     * underneath keeps working normally.
     */
    private void setupHiddenAdminGesture() {
        webView.setOnTouchListener((v, event) -> {
            if (event.getAction() == MotionEvent.ACTION_DOWN) {
                int corner = dp(64);
                boolean inTopCorner = event.getY() < corner
                        && (event.getX() < corner || event.getX() > v.getWidth() - corner);
                if (inTopCorner) {
                    long now = SystemClock.uptimeMillis();
                    if (now - firstCornerTapAt > 3000) {
                        firstCornerTapAt = now;
                        cornerTapCount = 0;
                    }
                    cornerTapCount++;
                    if (cornerTapCount >= 5) {
                        cornerTapCount = 0;
                        showServerSettingsDialog();
                    }
                }
            }
            return false;
        });
    }

    /** Admin-only dialog; never shown automatically. */
    private void showServerSettingsDialog() {
        EditText input = new EditText(this);
        input.setHint(DEFAULT_URL);
        input.setText(currentUrl());
        input.setSelection(input.getText().length());
        int pad = dp(20);
        FrameLayout container = new FrameLayout(this);
        container.setPadding(pad, dp(8), pad, 0);
        container.addView(input);

        new AlertDialog.Builder(this)
                .setTitle("إعدادات الخادم")
                .setMessage("رابط موقع إدارة المتجر (للمسؤول فقط)")
                .setView(container)
                .setPositiveButton("حفظ واتصال", (dialog, which) -> {
                    String url = normalizeUrl(input.getText().toString());
                    if (url == null) {
                        Toast.makeText(this, "رابط غير صالح", Toast.LENGTH_LONG).show();
                        return;
                    }
                    saveUrl(url);
                    errorLayout.setVisibility(View.GONE);
                    firstPageLoaded = false;
                    loadingLayout.setVisibility(View.VISIBLE);
                    webView.loadUrl(url);
                })
                .setNeutralButton("استعادة الافتراضي", (dialog, which) -> {
                    clearSavedUrl();
                    errorLayout.setVisibility(View.GONE);
                    firstPageLoaded = false;
                    loadingLayout.setVisibility(View.VISIBLE);
                    webView.loadUrl(DEFAULT_URL);
                })
                .setNegativeButton("إلغاء", null)
                .show();
    }

    private String normalizeUrl(String raw) {
        if (raw == null) return null;
        String url = raw.trim();
        if (url.isEmpty()) return null;
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            url = "https://" + url;
        }
        Uri uri = Uri.parse(url);
        if (uri.getHost() == null || !uri.getHost().contains(".")) return null;
        return url;
    }

    /**
     * The URL to load: a previously saved override (kept silently across
     * upgrades), otherwise the baked-in default. The v1.0.0 placeholder
     * (API-only host) is migrated to the default instead of being kept.
     */
    private String currentUrl() {
        String saved = getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_URL, null);
        if (saved == null) return DEFAULT_URL;
        String normalized = normalizeUrl(saved);
        if (normalized == null) return DEFAULT_URL;
        String withoutSlash = normalized.replaceAll("/+$", "");
        if (withoutSlash.equals(OLD_PLACEHOLDER_URL)) return DEFAULT_URL;
        return normalized;
    }

    private void saveUrl(String url) {
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(KEY_URL, url).apply();
    }

    private void clearSavedUrl() {
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().remove(KEY_URL).apply();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST && fileCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
            fileCallback.onReceiveValue(results);
            fileCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (errorLayout.getVisibility() == View.VISIBLE) {
            super.onBackPressed();
        } else if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
