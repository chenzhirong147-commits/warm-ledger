package com.warmledger.app;

import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import com.warmledger.app.widget.LedgerWidgetProvider;

/**
 * 前端 → 原生 Widget 桥接：写入 SharedPreferences 并通知桌面小组件刷新
 */
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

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
}