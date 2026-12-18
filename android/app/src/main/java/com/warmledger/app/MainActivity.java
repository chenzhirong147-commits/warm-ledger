package com.warmledger.app;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean lastBarsDark = false;
    private int lastBarsColor = Color.parseColor("#FAF6F0");
    private String pendingLaunchRoute = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 启动保护：APK 升级清旧热更缓存 + 防白屏自动回滚（必须在 super.onCreate 之前）
        AppUpdaterPlugin.handleStartupGuard(this);
        // 自定义插件必须在 super.onCreate 之前注册
        registerPlugin(WidgetBridgePlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);

        // 首帧即同步系统栏可见性与底色，防止 Android 15 Edge-to-Edge 暴露白/黑底或灰度遮罩导致电量图标模糊
        int nightMask = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean systemDark = nightMask == Configuration.UI_MODE_NIGHT_YES;
        updateSystemBarsState(systemDark, Color.parseColor(systemDark ? "#1C1815" : "#FAF6F0"));

        captureLaunchRoute(getIntent());
    }

    @Override
    public void onResume() {
        super.onResume();
        // 从后台、权限弹窗或锁屏恢复时重刷系统栏对比度，防止部分国产 ROM 重置状态栏反色
        applySystemBarsAppearance(
                this,
                lastBarsDark,
                lastBarsColor,
                getBridge() != null ? getBridge().getWebView() : null);
        notifyPendingRoute();
    }

    public void updateSystemBarsState(boolean dark, int color) {
        lastBarsDark = dark;
        lastBarsColor = color;
        applySystemBarsAppearance(
                this,
                dark,
                color,
                getBridge() != null ? getBridge().getWebView() : null);
    }

    @SuppressWarnings("deprecation")
    public static void applySystemBarsAppearance(Activity activity, boolean dark, int color, View webView) {
        if (activity == null) return;
        Window window = activity.getWindow();
        if (window == null) return;

        // 清除半透明系统栏标记，避免 MIUI/HyperOS/ColorOS 叠加半透明灰膜使电量/时间模糊
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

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

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            int vis = decorView.getSystemUiVisibility();
            vis &= ~View.SYSTEM_UI_FLAG_FULLSCREEN;
            if (!dark) {
                vis |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            } else {
                vis &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            }
            decorView.setSystemUiVisibility(vis);
        }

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
        captureLaunchRoute(intent);
        notifyPendingRoute();
    }

    /** 供 WidgetBridgePlugin 在前端就绪/热恢复时读取并消费挂起的快捷入口路由 */
    public synchronized String consumePendingRoute() {
        String route = pendingLaunchRoute;
        pendingLaunchRoute = null;
        return route != null ? route : "";
    }

    /** 解析桌面小组件与长按快捷入口带来的目标路由，并立即消费掉 Intent 参数防止重放 */
    private void captureLaunchRoute(Intent intent) {
        if (intent == null) return;
        // 从最近任务列表历史卡片冷启恢复时，绝不重放旧的快捷入口参数
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
            synchronized (this) {
                pendingLaunchRoute = null;
            }
            intent.removeExtra("widget_route");
            intent.setAction(Intent.ACTION_MAIN);
            setIntent(intent);
            return;
        }
        String route = extractLaunchRoute(intent);
        intent.removeExtra("widget_route");
        if (route != null && !route.isEmpty()) {
            intent.setAction(Intent.ACTION_MAIN);
        }
        setIntent(intent);
        if (route == null || route.isEmpty()) return;
        String safe = route.replace("'", "").replace("\\", "").trim();
        if (!safe.startsWith("/")) safe = "/" + safe;
        synchronized (this) {
            pendingLaunchRoute = safe;
        }
    }

    private String extractLaunchRoute(Intent intent) {
        String route = intent.getStringExtra("widget_route");
        if (route != null && !route.isEmpty()) return route;
        String action = intent.getAction();
        if ("com.warmledger.app.action.SHORTCUT_ADD".equals(action)
                || "com.warmledger.app.action.WIDGET_ADD".equals(action)) {
            return "/add";
        }
        if ("com.warmledger.app.action.SHORTCUT_STATS".equals(action)) {
            return "/?tab=stats";
        }
        if ("com.warmledger.app.action.SHORTCUT_BUDGET".equals(action)) {
            return "/?tab=budget";
        }
        return null;
    }

    private void notifyPendingRoute() {
        synchronized (this) {
            if (pendingLaunchRoute == null || pendingLaunchRoute.isEmpty()) return;
        }
        final android.webkit.WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        webView.post(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('warm-native-route'))", null);
            }
        });
    }
}