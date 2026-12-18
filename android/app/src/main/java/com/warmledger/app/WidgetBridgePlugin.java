package com.warmledger.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import com.warmledger.app.widget.LedgerWidgetProvider;

/**
 * 前端 → 原生桥接：刷新桌面小组件 + 同步 Android 15 Edge-to-Edge 状态栏底色与文字色
 */
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

    @PluginMethod
    public void syncSystemBars(PluginCall call) {
        boolean dark = call.getBoolean("dark", false);
        String rawColor = call.getString("color", dark ? "#1C1815" : "#FAF6F0");
        int parsedColor;
        try {
            parsedColor = Color.parseColor(rawColor);
        } catch (IllegalArgumentException e) {
            parsedColor = Color.parseColor(dark ? "#1C1815" : "#FAF6F0");
        }
        final int finalColor = parsedColor;
        getBridge().executeOnMainThread(() -> {
            if (getActivity() instanceof MainActivity) {
                ((MainActivity) getActivity()).updateSystemBarsState(dark, finalColor);
            } else {
                MainActivity.applySystemBarsAppearance(
                        getActivity(),
                        dark,
                        finalColor,
                        getBridge() != null ? getBridge().getWebView() : null);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void syncWidget(PluginCall call) {
        double monthExpense = call.getDouble("monthExpense", 0.0);
        double totalBudget = call.getDouble("totalBudget", 0.0);
        double remaining = call.getDouble("remaining", 0.0);
        int percent = call.getInt("percent", 0);

        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(
                LedgerWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        editor.putLong(LedgerWidgetProvider.KEY_EXPENSE, Double.doubleToLongBits(monthExpense));
        editor.putLong(LedgerWidgetProvider.KEY_BUDGET, Double.doubleToLongBits(totalBudget));
        editor.putLong(LedgerWidgetProvider.KEY_REMAINING, Double.doubleToLongBits(remaining));
        editor.putInt(LedgerWidgetProvider.KEY_PERCENT, percent);
        editor.putLong(LedgerWidgetProvider.KEY_UPDATED_AT, System.currentTimeMillis());
        editor.apply();

        try {
            LedgerWidgetProvider.updateAll(ctx);
        } catch (Exception e) {
            // 桌面更新失败不影响主流程
        }
        call.resolve();
    }

    @PluginMethod
    public void consumePendingRoute(PluginCall call) {
        String route = "";
        if (getActivity() instanceof MainActivity) {
            route = ((MainActivity) getActivity()).consumePendingRoute();
        }
        JSObject ret = new JSObject();
        ret.put("route", route != null ? route : "");
        call.resolve(ret);
    }
}