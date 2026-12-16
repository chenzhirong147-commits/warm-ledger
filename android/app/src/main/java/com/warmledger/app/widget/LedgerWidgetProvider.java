package com.warmledger.app.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

import com.warmledger.app.MainActivity;
import com.warmledger.app.R;

import java.util.Locale;

/**
 * 暖账桌面小组件：展示本月已花金额、预算进度条与剩余额度，
 * 点击「+ 记一笔」通过 widget_route extra 直达记账页。
 */
public class LedgerWidgetProvider extends AppWidgetProvider {

    public static final String PREFS_NAME = "warm_ledger_widget";
    public static final String KEY_EXPENSE = "monthExpense";
    public static final String KEY_BUDGET = "totalBudget";
    public static final String KEY_REMAINING = "remaining";
    public static final String KEY_PERCENT = "percent";
    public static final String KEY_UPDATED_AT = "updatedAt";
    public static final String EXTRA_WIDGET_ROUTE = "widget_route";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            appWidgetManager.updateAppWidget(appWidgetId, buildViews(context));
        }
    }

    /** 供 WidgetBridgePlugin 在账本/预算变化后调用 */
    public static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName name = new ComponentName(context, LedgerWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(name);
        for (int id : ids) {
            manager.updateAppWidget(id, buildViews(context));
        }
    }

    private static RemoteViews buildViews(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        double expense = Double.longBitsToDouble(prefs.getLong(KEY_EXPENSE, Double.doubleToLongBits(0)));
        double budget = Double.longBitsToDouble(prefs.getLong(KEY_BUDGET, Double.doubleToLongBits(0)));
        double remaining = Double.longBitsToDouble(prefs.getLong(KEY_REMAINING, Double.doubleToLongBits(0)));
        int percent = prefs.getInt(KEY_PERCENT, 0);
        long updatedAt = prefs.getLong(KEY_UPDATED_AT, 0);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_ledger);
        views.setTextViewText(R.id.widget_expense, String.format(Locale.CHINA, "¥%.2f", expense));

        if (budget > 0) {
            views.setProgressBar(R.id.widget_progress, 100, Math.min(100, Math.max(0, percent)), false);
            if (remaining >= 0) {
                views.setTextViewText(
                        R.id.widget_remaining,
                        String.format(Locale.CHINA, "剩余预算 ¥%.2f", remaining));
            } else {
                views.setTextViewText(
                        R.id.widget_remaining,
                        String.format(Locale.CHINA, "已超支 ¥%.2f", Math.abs(remaining)));
            }
        } else {
            views.setProgressBar(R.id.widget_progress, 100, 0, false);
            views.setTextViewText(R.id.widget_remaining, "设置月预算后显示剩余额度");
        }

        if (updatedAt > 0) {
            java.text.SimpleDateFormat fmt = new java.text.SimpleDateFormat("HH:mm", Locale.CHINA);
            views.setTextViewText(R.id.widget_updated, fmt.format(new java.util.Date(updatedAt)));
        } else {
            views.setTextViewText(R.id.widget_updated, "");
        }

        // 点击「+ 记一笔」直达记账页
        Intent addIntent = new Intent(context, MainActivity.class);
        addIntent.setAction("com.warmledger.app.action.WIDGET_ADD");
        addIntent.putExtra(EXTRA_WIDGET_ROUTE, "/add");
        addIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
                context,
                0,
                addIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_add_button, pi);

        return views;
    }
}