package com.warmledger.app;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 启动保护：APK 升级清旧热更缓存 + 防白屏自动回滚（必须在 super.onCreate 之前）
        AppUpdaterPlugin.handleStartupGuard(this);
        // 自定义插件必须在 super.onCreate 之前注册
        registerPlugin(WidgetBridgePlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);

        // 首帧即同步系统栏可见性与底色，防止 Android 15 Edge-to-Edge 暴露白/黑底导致状态栏电量图标隐身
        int nightMask = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean systemDark = nightMask == Configuration.UI_MODE_NIGHT_YES;
        applySystemBarsAppearance(
                this,
                systemDark,
                Color.parseColor(systemDark ? "#1C1815" : "#FAF6F0"),
                getBridge() != null ? getBridge().getWebView() : null);

        applyWidgetRoute(getIntent(), 1200);
    }

    @SuppressWarnings("deprecation")
    public static void applySystemBarsAppearance(Activity activity, boolean dark, int color, View webView) {
        if (activity == null) return;
        Window window = activity.getWindow();
        if (window == null) return;
        View decorView = window.getDecorView();
        decorView.setBackgroundColor(color);
        View contentView = activity.findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(color);
        }
        if (webView != null && webView.getParent() instanceof View) {
            ((View) webView.getParent()).setBackgroundColor(color);
        }
        window.setStatusBarColor(color);
        window.setNavigationBarColor(color);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.show(WindowInsetsCompat.Type.statusBars());
            controller.setAppearanceLightStatusBars(!dark);
            controller.setAppearanceLightNavigationBars(!dark);
        }
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        applyWidgetRoute(intent, 300);
    }

    /** 桌面小组件点击「+ 记一笔」后，把 widget_route 转成 WebView 内的 hash 路由 */
    private void applyWidgetRoute(Intent intent, long delayMs) {
        if (intent == null) return;
        // 从最近任务列表历史卡片冷启恢复时，绝不重放旧的小组件直达参数
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
            intent.removeExtra("widget_route");
            setIntent(intent);
            return;
        }
        final String route = intent.getStringExtra("widget_route");
        if (route == null || route.isEmpty()) return;
        intent.removeExtra("widget_route");
        setIntent(intent);
        final String safe = route.replace("'", "").replace("\\", "");
        final android.webkit.WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        webView.postDelayed(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(
                        "window.location.hash = '#" + safe + "'", null);
            }
        }, delayMs);
    }
}