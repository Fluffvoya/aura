package app.aura.companion;

import android.app.Activity;
import android.app.NotificationManager;
import android.os.Build;
import android.provider.Settings;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.*;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import android.widget.FrameLayout;
import java.io.*;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final Uri ORIGIN = Uri.parse("https://" + HOST);
    private static final int OPEN = 1, SAVE = 2;
    private WebView web;
    private Runnable unregisterBack;
    private boolean backPending;
    private WebMessagePort exportPort;
    private String pendingAlarm;
    private boolean calendarReady, restoreAlarms = true;
    private ValueCallback<Uri[]> chooser;
    private byte[] export;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        ReminderReceiver.channel(this);
        WebView.setWebContentsDebuggingEnabled(
            (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        web.setBackgroundColor(0xfffaf7f1);
        web.setHorizontalScrollBarEnabled(false);
        web.setVerticalScrollBarEnabled(false);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xfffaf7f1);
        root.addView(web);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                // The IME overlaps the navigation bar. Apply their union once, outside WebView.
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        } else {
            // The legacy decor fits system bars and adjustResize handles the IME.
            getWindow().getDecorView().setSystemUiVisibility(
                android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR |
                android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(0xfffaf7f1);
            getWindow().setNavigationBarColor(0xfffaf7f1);
        }
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(light, light);
        }
        if (Build.VERSION.SDK_INT >= 33) unregisterBack = BackApi33.register(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return !local(req.getUrl()) || !"/index.html".equals(req.getUrl().getPath());
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                if (!local(uri) && !req.isForMainFrame() && "https".equals(uri.getScheme())) return null;
                String path = uri.getPath();
                if (local(uri) && path != null && (path.equals("/index.html")
                        || path.matches("/assets/[A-Za-z0-9_-]+[.](js|css)"))) {
                    String mime = path.endsWith(".js") ? "text/javascript" :
                        path.endsWith(".css") ? "text/css" : "text/html";
                    try {
                        return new WebResourceResponse(mime, "UTF-8", getAssets().open(path.substring(1)));
                    } catch (IOException ignored) {}
                }
                return new WebResourceResponse("text/plain", "UTF-8", null);
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (!local(Uri.parse(url))) return;
                backPending = false;
                calendarReady = false;
                restoreAlarms = true;
                WebMessagePort[] ports = view.createWebMessageChannel();
                if (exportPort != null) exportPort.close();
                exportPort = ports[0];
                exportPort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override public void onMessage(WebMessagePort port, WebMessage msg) {
                        handleMessage(msg.getData());
                    }
                });
                view.postWebMessage(new WebMessage("aura-export", new WebMessagePort[]{ports[1]}), ORIGIN);
                sendStatus();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                        FileChooserParams params) {
                if (chooser != null) return false;
                chooser = callback;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), OPEN);
                    return true;
                } catch (RuntimeException e) {
                    chooser = null;
                    return false;
                }
            }
        });
        pendingAlarm = takeAlarm(getIntent());
        web.loadUrl(ORIGIN + "/index.html");
    }

    private String takeAlarm(Intent intent) {
        String token = intent.getStringExtra("alarm");
        intent.removeExtra("alarm");
        return token != null && token.matches("[0-9a-f-]{36}") ? token : null;
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String token = takeAlarm(intent);
        if (token != null) pendingAlarm = token;
        openReminder();
    }

    private void openReminder() {
        // Android can recreate the launcher activity before delivering the notification intent.
        if (pendingAlarm == null || !calendarReady || exportPort == null) return;
        exportPort.postMessage(new WebMessage("alarm/" + pendingAlarm));
        pendingAlarm = null;
    }

    @Override protected void onResume() {
        super.onResume();
        sendStatus();
    }

    private void sendStatus() {
        if (exportPort == null) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        int importance = manager.getNotificationChannel(ReminderReceiver.CHANNEL).getImportance();
        exportPort.postMessage(new WebMessage("status/" + (manager.areNotificationsEnabled() ? importance : 0)
            + "/" + ReminderReceiver.exact(this)));
    }

    private void handleMessage(String message) {
        try {
            JSONObject request = new JSONObject(message);
            switch (request.optString("action")) {
                case "sync":
                    JSONObject pending = request.getJSONObject("pending");
                    // Force-stop or exact-alarm revocation can clear alarms while preferences survive.
                    try {
                        restoreAlarms = !ReminderReceiver.sync(this, pending, request.getJSONObject("due"), restoreAlarms);
                    } catch (RuntimeException failure) {
                        restoreAlarms = true;
                    }
                    if (restoreAlarms) {
                        exportPort.postMessage(new WebMessage("sync-failed"));
                        notice("部分系统提醒同步失败，请检查系统提醒设置");
                    }
                    calendarReady = true;
                    openReminder();
                    if (pending.length() > 0 && Build.VERSION.SDK_INT >= 33 &&
                            !getPreferences(MODE_PRIVATE).getBoolean("asked", false) &&
                            !getSystemService(NotificationManager.class).areNotificationsEnabled()) {
                        getPreferences(MODE_PRIVATE).edit().putBoolean("asked", true).apply();
                        requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 3);
                    }
                    break;
                case "haptic":
                    if (!web.hasWindowFocus() || !web.isShown()) break;
                    // No override flags: respect the user's touch feedback setting.
                    String kind = request.optString("kind");
                    if ("select".equals(kind)) {
                        web.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                    } else if ("confirm".equals(kind)) {
                        web.performHapticFeedback(Build.VERSION.SDK_INT >= 30
                                ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY);
                    }
                    break;
                case "notifications":
                    startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
                    break;
                case "exact":
                    if (Build.VERSION.SDK_INT >= 31) startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        Uri.parse("package:" + getPackageName())));
                    break;
                default: save(message);
            }
        } catch (Exception e) {
            notice("操作失败，请检查系统提醒设置");
        }
    }

    private static boolean local(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getAuthority());
    }

    private void save(String message) {
        if (export != null) return;
        try {
            JSONObject file = new JSONObject(message);
            export = Base64.decode(file.getString("data"), Base64.DEFAULT);
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType("application/octet-stream")
                .putExtra(Intent.EXTRA_TITLE, file.getString("name")), SAVE);
        } catch (Exception e) {
            export = null;
            notice("无法导出文件");
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (uri != null && !"content".equals(uri.getScheme())) uri = null;
        if (request == OPEN && chooser != null) {
            chooser.onReceiveValue(uri == null ? null : new Uri[]{uri});
            chooser = null;
        } else if (request == SAVE && export != null) {
            byte[] bytes = export;
            export = null;
            if (uri == null) return;
            Uri destination = uri;
            new Thread(() -> {
                try (OutputStream out = getContentResolver().openOutputStream(destination, "wt")) {
                    out.write(bytes);
                } catch (Exception e) {
                    notice("文件保存失败");
                    return;
                }
                notice("文件已保存");
            }).start();
        }
    }

    private void notice(String text) {
        runOnUiThread(() -> {
            if (!isDestroyed() && exportPort != null) exportPort.postMessage(new WebMessage("notice/" + text));
        });
    }

    // Keep platform callback types out of the activity on pre-Android 13 devices.
    private static final class BackApi33 {
        static Runnable register(MainActivity activity) {
            OnBackInvokedDispatcher dispatcher = activity.getOnBackInvokedDispatcher();
            OnBackInvokedCallback callback = Build.VERSION.SDK_INT >= 34
                    ? BackApi34.create(activity) : activity::dispatchBack;
            // The keyboard must get the first chance to consume Back.
            dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
            return () -> dispatcher.unregisterOnBackInvokedCallback(callback);
        }
    }

    private static final class BackApi34 implements android.window.OnBackAnimationCallback {
        private final MainActivity activity;
        private android.window.BackEvent latest;
        private boolean active, inFlight;

        static OnBackInvokedCallback create(MainActivity activity) {
            return new BackApi34(activity);
        }

        private BackApi34(MainActivity activity) {
            this.activity = activity;
        }

        @Override public void onBackStarted(android.window.BackEvent event) {
            active = !activity.backPending && !activity.isDestroyed();
            onBackProgressed(event);
        }

        @Override public void onBackProgressed(android.window.BackEvent event) {
            if (!active) return;
            latest = event;
            flush();
        }

        // Bound the queue to one WebView call and the latest unsent sample.
        private void flush() {
            if (!active || inFlight || latest == null || activity.isDestroyed()) return;
            float progress = Math.max(0f, Math.min(1f, latest.getProgress()));
            String edge = latest.getSwipeEdge() == android.window.BackEvent.EDGE_RIGHT ? "right" : "left";
            latest = null;
            inFlight = true;
            activity.web.evaluateJavascript("window.dispatchEvent(new CustomEvent('aura-back-progress',"
                    + "{detail:{progress:" + progress + ",edge:'" + edge + "'}}))", ignored -> {
                inFlight = false;
                flush();
            });
        }

        private void finishGesture() {
            active = false;
            latest = null;
        }

        @Override public void onBackCancelled() {
            finishGesture();
            if (!activity.isDestroyed()) {
                activity.web.evaluateJavascript("window.dispatchEvent(new Event('aura-back-cancel'))", null);
            }
        }

        @Override public void onBackInvoked() {
            finishGesture();
            activity.dispatchBack();
        }
    }

    @Override public void onBackPressed() {
        dispatchBack();
    }

    private void dispatchBack() {
        if (backPending || isDestroyed()) return;
        backPending = true;
        web.evaluateJavascript("window.dispatchEvent(new Event('aura-back',{cancelable:true}))", result -> {
            backPending = false;
            if ("true".equals(result) && !isDestroyed() && hasWindowFocus()) moveTaskToBack(true);
        });
    }

    @Override protected void onDestroy() {
        if (unregisterBack != null) unregisterBack.run();
        if (exportPort != null) exportPort.close();
        if (chooser != null) chooser.onReceiveValue(null);
        web.destroy();
        super.onDestroy();
    }
}
