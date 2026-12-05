package com.gossip.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;

public class BootReceiver extends BroadcastReceiver {
    private static final String TAG = "GossipBootReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                && !"android.intent.action.QUICKBOOT_POWERON".equals(action)
                && !"com.htc.intent.action.QUICKBOOT_POWERON".equals(action)) {
            return;
        }

        try {
            SharedPreferences prefs = context.getSharedPreferences("gossip_prefs", Context.MODE_PRIVATE);
            boolean bgEnabled = prefs.getBoolean("bg_service_enabled", true);
            String userId = prefs.getString("user_id", "");
            String sessionToken = prefs.getString("session_token", "");

            if (!bgEnabled) {
                Log.i(TAG, "Skipping auto-start on " + action + ": bg_service_enabled=false");
                return;
            }
            if (userId == null || userId.trim().isEmpty() || sessionToken == null || sessionToken.trim().isEmpty()) {
                Log.i(TAG, "Skipping auto-start on " + action + ": credentials not configured");
                return;
            }

            Intent serviceIntent = new Intent(context, GossipBackgroundService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent);
            } else {
                context.startService(serviceIntent);
            }
            Log.i(TAG, "Auto-started GossipBackgroundService on " + action);
        } catch (Exception e) {
            // Android 14+/16 and OEM power managers may deny foreground service start from background broadcast
            Log.w(TAG, "Failed to auto-start GossipBackgroundService on " + action + ": " + e.getClass().getSimpleName() + ": " + e.getMessage());
        }
    }
}
