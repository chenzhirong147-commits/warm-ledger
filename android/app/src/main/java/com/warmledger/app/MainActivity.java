package com.warmledger.app;

import android.content.Intent;
import android.os.Bundle;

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
        applyWidgetRoute(getIntent(), 1200);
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
        final String route = intent.getStringExtra("widget_route");
        if (route == null || route.isEmpty()) return;
        intent.removeExtra("widget_route");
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