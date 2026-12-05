package com.gossip.app;

import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

public class GossipBackgroundService extends Service {
    private static final String TAG = "GossipBgService";
    private static final String BACKGROUND_CHANNEL_ID = "gossip_background_channel";
    private static final String MESSAGES_CHANNEL_ID = "gossip_messages";
    private static final int NOTIFICATION_ID = 2002;
    private static final int MAX_SEEN_PUSH_IDS = 100;

    public static final String ACTION_STOP = "com.gossip.app.ACTION_STOP";
    public static final String ACTION_FOREGROUND_STATE = "com.gossip.app.ACTION_FOREGROUND_STATE";
    public static final String EXTRA_WS_CONNECTED = "wsConnected";

    private static volatile GossipBackgroundService activeInstance = null;
    private static volatile boolean foregroundWsConnected = false;
    private final Object sleepMonitor = new Object();
    private volatile boolean wakeRequested = false;
    private volatile boolean resetBackoffRequested = false;
    private volatile boolean abortCurrentPollForNetworkSwitch = false;
    private volatile HttpURLConnection foregroundAbortedConnection = null;
    private volatile boolean pollReadingResponse = false;
    private volatile boolean forceConnectionCloseNextPoll = false;
    private volatile HttpURLConnection currentPollConnection = null;
    private BroadcastReceiver screenOffReceiver = null;

    private PowerManager.WakeLock wakeLock = null;
    private final Object wakeLockMutex = new Object();
    private volatile boolean isPollingActive = false;
    private Thread pollingThread = null;
    private ConnectivityManager.NetworkCallback networkCallback = null;
    private volatile long networkCallbackRegisteredAtMs = 0L;
    private volatile Network lastDefaultNetwork = null;
    private final Handler networkDebounceHandler = new Handler(Looper.getMainLooper());
    private Runnable pendingNetworkWakeRunnable = null;
    private final LinkedHashSet<String> seenPushIds = new LinkedHashSet<>();

    static boolean isAllowedBackendUrl(String raw) {
        if (raw == null) return false;
        String lower = raw.trim().toLowerCase();
        return lower.startsWith("https://")
            || lower.startsWith("http://localhost")
            || lower.startsWith("http://127.0.0.1")
            || lower.startsWith("http://10.0.2.2");
    }

    static String normalizeBackendUrl(String raw) {
        if (raw == null) return null;
        String clean = raw.trim();
        while (clean.endsWith("/")) {
            clean = clean.substring(0, clean.length() - 1);
        }
        return isAllowedBackendUrl(clean) ? clean : null;
    }

    private static List<String> buildCandidateBaseUrls(SharedPreferences prefs, String configuredBase) {
        LinkedHashSet<String> ordered = new LinkedHashSet<>();
        String normalizedPrimary = normalizeBackendUrl(configuredBase);
        ordered.add(normalizedPrimary != null ? normalizedPrimary : "https://skuf-net.ru");

        if (prefs != null) {
            String rawFallbacks = prefs.getString("fallback_urls", "");
            if (rawFallbacks != null && !rawFallbacks.trim().isEmpty()) {
                try {
                    JSONArray arr = new JSONArray(rawFallbacks);
                    for (int i = 0; i < arr.length(); i++) {
                        String normalized = normalizeBackendUrl(arr.optString(i, ""));
                        if (normalized != null) {
                            ordered.add(normalized);
                        }
                    }
                } catch (Exception e) {
                    Log.w(TAG, "Invalid fallback_urls JSON in prefs: " + e.getMessage());
                }
            }
        }

        ordered.add("https://skuf-net.ru");
        ordered.add("https://skuf-net.ru:8443");
        ordered.add("https://skuf-net.ru:9443");
        return new ArrayList<>(ordered);
    }

    private static long computeRotationSleepMs(int nextIdx, int candidateCount, int consecutiveErrors) {
        if (candidateCount > 1 && nextIdx != 0) {
            return 500L;
        }
        int sweepCount = Math.max(1, consecutiveErrors / Math.max(1, candidateCount));
        return Math.min(45000L, 3000L + (sweepCount * 4000L));
    }

    public static boolean isForegroundWsConnected() {
        return foregroundWsConnected;
    }

    public static void setForegroundWsConnected(boolean connected) {
        boolean prev = foregroundWsConnected;
        foregroundWsConnected = connected;
        if (prev != connected) {
            Log.d(TAG, "Foreground WebView WSS state changed: " + prev + " -> " + connected);
        }
        GossipBackgroundService instance = activeInstance;
        if (instance != null) {
            instance.onForegroundOrWsStateChanged();
        }
    }

    public static void onAppForegroundChanged(boolean inForeground) {
        GossipBackgroundService instance = activeInstance;
        if (instance != null) {
            instance.onForegroundOrWsStateChanged();
        }
    }

    public static void triggerImmediatePoll() {
        GossipBackgroundService instance = activeInstance;
        if (instance != null) {
            SharedPreferences prefs = instance.getSharedPreferences("gossip_prefs", Context.MODE_PRIVATE);
            if (instance.shouldPauseForForegroundWs(prefs)) {
                return;
            }
            instance.wakePollingWorker(true, false);
        }
    }

    private boolean isScreenInteractiveAndUnlocked() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            boolean isScreenInteractive = (pm == null) || pm.isInteractive();
            boolean isDeviceLocked = (km != null) && km.isKeyguardLocked();
            return isScreenInteractive && !isDeviceLocked;
        } catch (Exception e) {
            return true;
        }
    }

    private boolean hasPendingAckIds(SharedPreferences prefs) {
        if (prefs == null) return false;
        String pendingAckIds = prefs.getString("pending_ack_ids", "");
        return pendingAckIds != null && !pendingAckIds.trim().isEmpty();
    }

    private boolean shouldPauseForForegroundWs(SharedPreferences prefs) {
        return MainActivity.isAppInForeground()
            && foregroundWsConnected
            && isScreenInteractiveAndUnlocked()
            && !hasPendingAckIds(prefs);
    }

    private void onForegroundOrWsStateChanged() {
        SharedPreferences prefs = getSharedPreferences("gossip_prefs", Context.MODE_PRIVATE);
        if (shouldPauseForForegroundWs(prefs)) {
            releaseTransientWakeLock();
            final HttpURLConnection connToClose = currentPollConnection;
            if (connToClose != null && !pollReadingResponse) {
                foregroundAbortedConnection = connToClose;
                Thread closeThread = new Thread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            connToClose.disconnect();
                        } catch (Exception ignored) {
                        }
                    }
                }, "GossipPollPauseDisconnect");
                closeThread.setDaemon(true);
                closeThread.start();
            }
        } else {
            wakePollingWorker(false, false);
        }
    }

    private void wakePollingWorker(boolean resetBackoff, boolean abortCurrentSocket) {
        if (resetBackoff) {
            resetBackoffRequested = true;
        }
        if (abortCurrentSocket) {
            abortCurrentPollForNetworkSwitch = true;
            forceConnectionCloseNextPoll = true;
        }
        synchronized (sleepMonitor) {
            wakeRequested = true;
            sleepMonitor.notifyAll();
        }
        if (abortCurrentSocket) {
            final HttpURLConnection connToClose = currentPollConnection;
            if (connToClose != null) {
                Thread closeThread = new Thread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            connToClose.disconnect();
                        } catch (Exception ignored) {
                        }
                    }
                }, "GossipPollDisconnect");
                closeThread.setDaemon(true);
                closeThread.start();
            }
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Log.d(TAG, "onStartCommand called");
        
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            Log.d(TAG, "Stopping service via ACTION_STOP");
            stopAllTasks();
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null && ACTION_FOREGROUND_STATE.equals(intent.getAction())) {
            if (intent.hasExtra(EXTRA_WS_CONNECTED)) {
                setForegroundWsConnected(intent.getBooleanExtra(EXTRA_WS_CONNECTED, false));
            } else {
                onForegroundOrWsStateChanged();
            }
            if (activeInstance != null) {
                return START_STICKY;
            }
        }

        createNotificationChannels();

        Intent notificationIntent = new Intent(this, MainActivity.class);
        notificationIntent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        
        PendingIntent pendingIntent = PendingIntent.getActivity(
            this, 0, notificationIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notification = new NotificationCompat.Builder(this, BACKGROUND_CHANNEL_ID)
            .setContentTitle("Gossip")
            .setContentText("Фоновое соединение активно")
            .setSmallIcon(getApplicationInfo().icon != 0 ? getApplicationInfo().icon : android.R.drawable.ic_dialog_info)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setVisibility(NotificationCompat.VISIBILITY_SECRET)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            // Android 14+ (UPSIDE_DOWN_CAKE) требует явного указания обоих типов FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE | FOREGROUND_SERVICE_TYPE_DATA_SYNC
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE | ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }

        activeInstance = this;
        Log.d(TAG, "Service started in foreground mode, initializing transient wake lock and starting push polling");
        initWakeLock();
        registerNetworkChangeCallback();
        registerScreenStateReceiver();
        startPushPolling();

        return START_STICKY;
    }

    private void registerScreenStateReceiver() {
        if (screenOffReceiver != null) return;
        try {
            screenOffReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (intent != null && Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) {
                        onForegroundOrWsStateChanged();
                    }
                }
            };
            IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
            ContextCompat.registerReceiver(this, screenOffReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        } catch (Exception e) {
            Log.w(TAG, "Unable to register ACTION_SCREEN_OFF receiver", e);
        }
    }

    private void unregisterScreenStateReceiver() {
        BroadcastReceiver receiver = screenOffReceiver;
        screenOffReceiver = null;
        if (receiver == null) return;
        try {
            unregisterReceiver(receiver);
        } catch (Exception ignored) {
        }
    }

    private void scheduleDebouncedNetworkPollReset(final boolean resetBackoff, final String reason) {
        synchronized (networkDebounceHandler) {
            if (pendingNetworkWakeRunnable != null) {
                networkDebounceHandler.removeCallbacks(pendingNetworkWakeRunnable);
            }
            pendingNetworkWakeRunnable = new Runnable() {
                @Override
                public void run() {
                    if (!isPollingActive) return;
                    Log.d(TAG, reason + " -> resetting poll socket after 1.5s debounce");
                    wakePollingWorker(resetBackoff, true);
                }
            };
            networkDebounceHandler.postDelayed(pendingNetworkWakeRunnable, 1500L);
        }
    }

    private void registerNetworkChangeCallback() {
        if (networkCallback != null) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            networkCallbackRegisteredAtMs = System.currentTimeMillis();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                lastDefaultNetwork = cm.getActiveNetwork();
            }
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    long elapsed = System.currentTimeMillis() - networkCallbackRegisteredAtMs;
                    Network prev = lastDefaultNetwork;
                    if (elapsed < 1500L && prev != null && prev.equals(network)) {
                        return;
                    }
                    if (prev != null && prev.equals(network)) {
                        return;
                    }
                    lastDefaultNetwork = network;
                    scheduleDebouncedNetworkPollReset(true, "Default network switched (VPN/Wi-Fi/Cell)");
                }

                @Override
                public void onLost(Network network) {
                    if (System.currentTimeMillis() - networkCallbackRegisteredAtMs < 1500L) {
                        return;
                    }
                    Network prev = lastDefaultNetwork;
                    if (prev == null || prev.equals(network)) {
                        lastDefaultNetwork = null;
                        scheduleDebouncedNetworkPollReset(false, "Default network lost");
                    }
                }
            };
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                // Отслеживаем только фактическую смену системного default-маршрута (без шторма фоновых callbacks при рекее VPN)
                cm.registerDefaultNetworkCallback(networkCallback);
            } else {
                NetworkRequest req = new NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .removeCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
                    .build();
                cm.registerNetworkCallback(req, networkCallback);
            }
        } catch (Exception e) {
            Log.w(TAG, "Unable to register ConnectivityManager NetworkCallback", e);
        }
    }

    private void unregisterNetworkChangeCallback() {
        synchronized (networkDebounceHandler) {
            if (pendingNetworkWakeRunnable != null) {
                networkDebounceHandler.removeCallbacks(pendingNetworkWakeRunnable);
                pendingNetworkWakeRunnable = null;
            }
        }
        ConnectivityManager.NetworkCallback cb = networkCallback;
        networkCallback = null;
        lastDefaultNetwork = null;
        if (cb == null) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null) {
                cm.unregisterNetworkCallback(cb);
            }
        } catch (Exception ignored) {
        }
    }

    private void initWakeLock() {
        try {
            PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (powerManager != null) {
                synchronized (wakeLockMutex) {
                    if (wakeLock == null) {
                        wakeLock = powerManager.newWakeLock(
                            PowerManager.PARTIAL_WAKE_LOCK,
                            "Gossip::TransientPollWakeLock"
                        );
                        wakeLock.setReferenceCounted(false);
                    }
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "Error initializing WakeLock", e);
        }
    }

    private void acquireTransientWakeLock(long timeoutMs) {
        synchronized (wakeLockMutex) {
            if (wakeLock != null) {
                try {
                    wakeLock.acquire(timeoutMs);
                } catch (Exception e) {
                    Log.e(TAG, "Error acquiring transient WakeLock", e);
                }
            }
        }
    }

    private void releaseTransientWakeLock() {
        synchronized (wakeLockMutex) {
            if (wakeLock != null && wakeLock.isHeld()) {
                try {
                    wakeLock.release();
                } catch (Exception e) {
                    Log.e(TAG, "Error releasing transient WakeLock", e);
                }
            }
        }
    }

    private synchronized void loadSeenPushIdsIfNeeded(SharedPreferences prefs) {
        if (!seenPushIds.isEmpty()) return;
        try {
            String raw = prefs.getString("seen_push_ids_json", "[]");
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                String id = arr.optString(i, "");
                if (!id.isEmpty()) {
                    seenPushIds.add(id);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private synchronized boolean markPushSeenIfNew(SharedPreferences prefs, String pushId) {
        if (pushId == null || pushId.isEmpty()) return true;
        loadSeenPushIdsIfNeeded(prefs);
        if (seenPushIds.contains(pushId)) {
            return false;
        }
        seenPushIds.add(pushId);
        while (seenPushIds.size() > MAX_SEEN_PUSH_IDS) {
            String oldest = seenPushIds.iterator().next();
            seenPushIds.remove(oldest);
        }
        try {
            JSONArray arr = new JSONArray();
            for (String id : seenPushIds) {
                arr.put(id);
            }
            prefs.edit().putString("seen_push_ids_json", arr.toString()).apply();
        } catch (Exception ignored) {
        }
        return true;
    }

    private String ensurePushDeviceId(SharedPreferences prefs) {
        String existing = prefs.getString("push_device_id", "");
        if (existing != null && !existing.trim().isEmpty()) {
            return existing.trim();
        }
        String generated = "android-" + UUID.randomUUID().toString();
        prefs.edit().putString("push_device_id", generated).apply();
        return generated;
    }

    /**
     * Фоновый сетевой поток для опроса сервера и автономной доставки сообщений/звонков в фоне
     */
    private synchronized void startPushPolling() {
        if (isPollingActive && pollingThread != null && pollingThread.isAlive()) return;
        isPollingActive = true;

        pollingThread = new Thread(new Runnable() {
            @Override
            public void run() {
                Log.d(TAG, "Push polling worker thread started (long-poll batch mode)");
                int consecutiveErrors = 0;
                String lastCandidateSignature = null;
                int gatewayIndex = 0;
                boolean pausedForForegroundWsLogged = false;

                try {
                while (isPollingActive) {
                    long nextSleepMs = 200L;
                    boolean shouldReleaseWakeLockForSleep = false;
                    HttpURLConnection conn = null;
                    List<String> activeCandidates = null;
                    int activeIdx = 0;
                    String activePollBase = "https://skuf-net.ru";
                    try {
                        if (resetBackoffRequested) {
                            resetBackoffRequested = false;
                            consecutiveErrors = 0;
                            gatewayIndex = 0;
                        }

                        SharedPreferences prefs = getSharedPreferences("gossip_prefs", Context.MODE_PRIVATE);
                        if (shouldPauseForForegroundWs(prefs)) {
                            releaseTransientWakeLock();
                            if (!pausedForForegroundWsLogged) {
                                pausedForForegroundWsLogged = true;
                                Log.d(TAG, "Pausing HTTP /poll-push and WakeLock (foreground WebView WSS active)");
                            }
                            synchronized (sleepMonitor) {
                                while (isPollingActive && !wakeRequested && shouldPauseForForegroundWs(prefs)) {
                                    sleepMonitor.wait();
                                }
                                wakeRequested = false;
                            }
                            if (!isPollingActive) break;
                            if (!shouldPauseForForegroundWs(prefs) && pausedForForegroundWsLogged) {
                                pausedForForegroundWsLogged = false;
                                Log.d(TAG, "Resuming HTTP /poll-push (backgrounded or foreground WSS dropped)");
                            }
                            continue;
                        }
                        if (pausedForForegroundWsLogged) {
                            pausedForForegroundWsLogged = false;
                            Log.d(TAG, "Resuming HTTP /poll-push (backgrounded or foreground WSS dropped)");
                        }

                        String userId = prefs.getString("user_id", "");
                        String sessionToken = prefs.getString("session_token", "");
                        String backendUrl = prefs.getString("backend_url", "https://skuf-net.ru");

                        if (userId == null || userId.trim().isEmpty() || sessionToken == null || sessionToken.trim().isEmpty()) {
                            releaseTransientWakeLock();
                            synchronized (sleepMonitor) {
                                if (!wakeRequested && isPollingActive) {
                                    sleepMonitor.wait(5000L);
                                }
                                wakeRequested = false;
                            }
                            continue;
                        }

                        activeCandidates = buildCandidateBaseUrls(prefs, backendUrl);
                        String candidateSignature = String.join("|", activeCandidates);
                        if (lastCandidateSignature == null || !lastCandidateSignature.equals(candidateSignature)) {
                            lastCandidateSignature = candidateSignature;
                            gatewayIndex = 0;
                            consecutiveErrors = 0;
                            Log.i(TAG, "Push gateway pool (" + activeCandidates.size() + "): " + candidateSignature);
                        }
                        if (gatewayIndex < 0 || gatewayIndex >= activeCandidates.size()) {
                            gatewayIndex = 0;
                        }
                        activeIdx = gatewayIndex;
                        activePollBase = activeCandidates.get(activeIdx);
                        String deviceId = ensurePushDeviceId(prefs);
                        String lastCursor = prefs.getString("push_cursor", "");
                        String pendingAckIds = prefs.getString("pending_ack_ids", "");

                        StringBuilder urlBuilder = new StringBuilder();
                        urlBuilder.append(activePollBase)
                            .append("/api/v1/devices/poll-push?user_id=")
                            .append(URLEncoder.encode(userId.trim(), "UTF-8"))
                            .append("&device_id=")
                            .append(URLEncoder.encode(deviceId, "UTF-8"))
                            .append("&batch=1&wait=12");
                        if (lastCursor != null && !lastCursor.isEmpty()) {
                            urlBuilder.append("&cursor=").append(URLEncoder.encode(lastCursor, "UTF-8"));
                        }
                        if (pendingAckIds != null && !pendingAckIds.isEmpty()) {
                            urlBuilder.append("&ack_ids=").append(URLEncoder.encode(pendingAckIds, "UTF-8"));
                        }

                        // Удерживаем PARTIAL_WAKE_LOCK с запасом на весь цикл wait=12 (22с), чтобы HyperOS/Android 16 Doze не замораживал сокет на 80с
                        acquireTransientWakeLock(22000L);
                        URL url = new URL(urlBuilder.toString());
                        conn = (HttpURLConnection) url.openConnection();
                        currentPollConnection = conn;
                        pollReadingResponse = false;
                        conn.setRequestMethod("GET");
                        conn.setConnectTimeout(6000);
                        conn.setReadTimeout(17000);
                        conn.setRequestProperty("Authorization", "Bearer " + sessionToken.trim());
                        if (forceConnectionCloseNextPoll) {
                            conn.setRequestProperty("Connection", "close");
                        }

                        int responseCode = conn.getResponseCode();
                        if (responseCode == 200) {
                            pollReadingResponse = true;
                            forceConnectionCloseNextPoll = false;
                            abortCurrentPollForNetworkSwitch = false;
                            if (foregroundAbortedConnection == conn) {
                                foregroundAbortedConnection = null;
                            }
                            acquireTransientWakeLock(10000L);
                            BufferedReader in = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                            StringBuilder response = new StringBuilder();
                            String inputLine;
                            while ((inputLine = in.readLine()) != null) {
                                response.append(inputLine);
                            }
                            in.close();

                            String jsonStr = response.toString().trim();
                            List<String> newAckIds = new ArrayList<>();
                            String updatedCursor = lastCursor;

                            if (!jsonStr.isEmpty() && !jsonStr.equals("{}")) {
                                JSONObject rootObj = new JSONObject(jsonStr);
                                if (rootObj.has("items")) {
                                    JSONArray items = rootObj.optJSONArray("items");
                                    if (rootObj.has("cursor") && !rootObj.isNull("cursor")) {
                                        updatedCursor = rootObj.optString("cursor", lastCursor);
                                    }
                                    if (items != null && items.length() > 0) {
                                        Log.d(TAG, "Received push batch from backend poll: count=" + items.length());
                                        for (int i = 0; i < items.length(); i++) {
                                            JSONObject item = items.optJSONObject(i);
                                            if (item == null) continue;
                                            String pushId = item.optString("pushId", item.optString("messageId", ""));
                                            if (!pushId.isEmpty()) {
                                                newAckIds.add(pushId);
                                            }
                                            if (pushId.isEmpty() || markPushSeenIfNew(prefs, pushId)) {
                                                handlePendingPushPayload(item);
                                            }
                                        }
                                    }
                                } else {
                                    String pushId = rootObj.optString("pushId", rootObj.optString("messageId", ""));
                                    if (!pushId.isEmpty()) {
                                        newAckIds.add(pushId);
                                    }
                                    if (pushId.isEmpty() || markPushSeenIfNew(prefs, pushId)) {
                                        handlePendingPushPayload(rootObj);
                                    }
                                }
                            }

                            SharedPreferences.Editor ed = prefs.edit();
                            if (updatedCursor != null && !updatedCursor.isEmpty()) {
                                ed.putString("push_cursor", updatedCursor);
                            }
                            if (!newAckIds.isEmpty()) {
                                ed.putString("pending_ack_ids", String.join(",", newAckIds));
                                nextSleepMs = 150L; // Сразу отправляем ack_ids без лишней паузы
                            } else {
                                ed.remove("pending_ack_ids");
                                nextSleepMs = 200L; // Long-poll уже выдержал паузу на сервере
                            }
                            ed.apply();
                            if (activeIdx > 0 || consecutiveErrors > 0) {
                                Log.i(TAG, "Push poll recovered on gateway[" + activeIdx + "/" + activeCandidates.size() + "]=" + activePollBase + " after errors=" + consecutiveErrors);
                            }
                            consecutiveErrors = 0;
                        } else if (responseCode == 401 || responseCode == 403) {
                            Log.w(TAG, "Push poll auth rejected HTTP " + responseCode + " on " + activePollBase + "; pausing 30s");
                            shouldReleaseWakeLockForSleep = true;
                            consecutiveErrors++;
                            nextSleepMs = 30000L;
                        } else {
                            Log.w(TAG, "Push poll HTTP error " + responseCode + " on gateway[" + activeIdx + "/" + activeCandidates.size() + "]=" + activePollBase);
                            forceConnectionCloseNextPoll = true;
                            shouldReleaseWakeLockForSleep = true;
                            consecutiveErrors++;
                            int nextIdx = (activeCandidates.size() > 1) ? ((activeIdx + 1) % activeCandidates.size()) : 0;
                            gatewayIndex = nextIdx;
                            nextSleepMs = computeRotationSleepMs(nextIdx, activeCandidates.size(), consecutiveErrors);
                            Log.i(TAG, "Rotating push gateway -> [" + nextIdx + "/" + activeCandidates.size() + "]=" + activeCandidates.get(nextIdx) + ", sleep=" + nextSleepMs + "ms (errors=" + consecutiveErrors + ")");
                        }
                    } catch (InterruptedException e) {
                        shouldReleaseWakeLockForSleep = true;
                        break;
                    } catch (Exception e) {
                        if (conn != null && conn == foregroundAbortedConnection) {
                            foregroundAbortedConnection = null;
                            shouldReleaseWakeLockForSleep = true;
                            nextSleepMs = 0L;
                        } else {
                            forceConnectionCloseNextPoll = true;
                            boolean wasIntentionalSwitch = abortCurrentPollForNetworkSwitch;
                            abortCurrentPollForNetworkSwitch = false;
                            if (wasIntentionalSwitch) {
                                // Намеренный разрыв сокета при смене маршрута VPN не должен раздувать backoff и consecutiveErrors
                                Log.i(TAG, "Push poll interrupted by network/VPN switch on " + activePollBase + "; resetting to primary gateway");
                                gatewayIndex = 0;
                                nextSleepMs = 250L;
                            } else {
                                shouldReleaseWakeLockForSleep = true;
                                consecutiveErrors++;
                                String errType = e.getClass().getSimpleName();
                                String errMsg = e.getMessage() != null ? e.getMessage() : "no message";
                                int count = (activeCandidates != null && !activeCandidates.isEmpty()) ? activeCandidates.size() : 1;
                                Log.w(TAG, "Push poll exception on gateway[" + activeIdx + "/" + count + "]=" + activePollBase + " (" + errType + ": " + errMsg + ")");
                                if (activeCandidates != null && !activeCandidates.isEmpty()) {
                                    int nextIdx = (count > 1) ? ((activeIdx + 1) % count) : 0;
                                    gatewayIndex = nextIdx;
                                    nextSleepMs = computeRotationSleepMs(nextIdx, count, consecutiveErrors);
                                    Log.i(TAG, "Rotating push gateway -> [" + nextIdx + "/" + count + "]=" + activeCandidates.get(nextIdx) + ", sleep=" + nextSleepMs + "ms (errors=" + consecutiveErrors + ")");
                                } else {
                                    nextSleepMs = Math.min(45000L, 3000L + (consecutiveErrors * 4000L));
                                }
                            }
                        }
                    } finally {
                        pollReadingResponse = false;
                        if (foregroundAbortedConnection == conn) {
                            foregroundAbortedConnection = null;
                        }
                        currentPollConnection = null;
                        if (conn != null) {
                            try {
                                conn.disconnect();
                            } catch (Exception ignored) {
                            }
                        }
                    }

                    if (!isPollingActive) break;
                    if (shouldReleaseWakeLockForSleep || nextSleepMs > 2000L) {
                        releaseTransientWakeLock();
                    }
                    if (nextSleepMs <= 0L) {
                        continue;
                    }
                    try {
                        synchronized (sleepMonitor) {
                            // Не схлопываем обязательную 200-250мс паузу после разрыва сокета, чтобы исключить гонку 200+499
                            if (!wakeRequested && isPollingActive) {
                                sleepMonitor.wait(nextSleepMs);
                            } else if (forceConnectionCloseNextPoll && isPollingActive) {
                                wakeRequested = false;
                                sleepMonitor.wait(250L);
                            }
                            wakeRequested = false;
                        }
                    } catch (InterruptedException ie) {
                        break;
                    }
                }
                } finally {
                    releaseTransientWakeLock();
                }
                Log.d(TAG, "Push polling worker thread finished");
            }
        }, "GossipPushPollingThread");
        pollingThread.start();
    }

    private void handlePendingPushPayload(JSONObject pushData) {
        try {
            String type = pushData.optString("type", "message");

            // 0. Служебное уведомление о нехватке OPK: не показываем в шторку, будим клиент для генерации свежей пачки
            if ("otpk_depleted".equals(type)) {
                Log.d(TAG, "Received otpk_depleted service push -> notifying frontend for prekey replenishment");
                GossipBackgroundPlugin.notifyForegroundPushWakeup("", "", "otpk_depleted");
                return;
            }
            
            // 1. Входящий VoIP звонок
            if ("incoming_call".equals(type) || pushData.has("callId")) {
                String callId = pushData.optString("callId", "");
                String chatId = pushData.optString("chatId", "");
                String callerName = pushData.optString("callerName", "Абонент");
                String mediaType = pushData.optString("mediaType", "video");

                if (!callId.isEmpty()) {
                    Log.d(TAG, "Launching VoIPForegroundService from polling worker for callId: " + callId);
                    Intent serviceIntent = new Intent(this, VoIPForegroundService.class);
                    Bundle extras = new Bundle();
                    extras.putString("callId", callId);
                    extras.putString("chatId", chatId);
                    extras.putString("callerName", callerName);
                    extras.putString("mediaType", mediaType);
                    serviceIntent.putExtras(extras);

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        startForegroundService(serviceIntent);
                    } else {
                        startService(serviceIntent);
                    }
                    return;
                }
            }

            // 2. Входящее сообщение в чате
            String chatId = pushData.optString("chat_id", pushData.optString("chatId", ""));
            String senderId = pushData.optString("senderId", pushData.optString("sender_id", ""));
            String messageId = pushData.optString("messageId", pushData.optString("pushId", ""));
            String senderName = pushData.optString("senderName", pushData.optString("title", "Gossip"));
            String rawText = pushData.optString("text", pushData.optString("body", "Новое сообщение"));

            if (senderName.isEmpty()) senderName = "Gossip";
            String text = sanitizeNotificationText(rawText);

            // Коррекция: если chatId совпадает с нашим ID, реальным чатом является отправитель senderId
            SharedPreferences prefs = getSharedPreferences("gossip_prefs", Context.MODE_PRIVATE);
            String myUserId = prefs.getString("user_id", "");
            if (myUserId != null && !myUserId.isEmpty() && myUserId.equals(chatId) && !senderId.isEmpty()) {
                chatId = senderId;
            }

            // Если пользователь сейчас активно смотрит в открытое приложение при включённом разблокированном экране — будим WebView и не дублируем системную шторку
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            boolean isScreenInteractive = (pm == null) || pm.isInteractive();
            boolean isDeviceLocked = (km != null) && km.isKeyguardLocked();
            if (MainActivity.isAppInForeground() && isScreenInteractive && !isDeviceLocked) {
                GossipBackgroundPlugin.notifyForegroundPushWakeup(chatId, messageId, type);
                return;
            }

            NotificationManager notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (notificationManager == null) return;

            Intent intent = new Intent(this, MainActivity.class);
            intent.setAction(Intent.ACTION_VIEW);
            intent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            if (!chatId.isEmpty()) {
                intent.putExtra("chatId", chatId);
            }
            if (!senderId.isEmpty()) {
                intent.putExtra("senderId", senderId);
            }
            if (!senderName.isEmpty()) {
                intent.putExtra("senderName", senderName);
            }
            if (!text.isEmpty()) {
                intent.putExtra("messageText", text);
            }
            MainActivity.signInternalIntent(this, intent);

            int notificationId = (!chatId.isEmpty()) 
                ? Math.abs(chatId.hashCode()) 
                : (int) (System.currentTimeMillis() % 100000);

            PendingIntent pendingIntent = PendingIntent.getActivity(
                this,
                notificationId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            int iconRes = getApplicationInfo().icon != 0 ? getApplicationInfo().icon : android.R.drawable.ic_dialog_info;
            NotificationCompat.Builder publicBuilder = new NotificationCompat.Builder(this, MESSAGES_CHANNEL_ID)
                .setSmallIcon(iconRes)
                .setContentTitle("Gossip")
                .setContentText("🔒 Новое сообщение")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

            NotificationCompat.Builder builder = new NotificationCompat.Builder(this, MESSAGES_CHANNEL_ID)
                .setSmallIcon(iconRes)
                .setContentTitle(senderName)
                .setContentText(text)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setPublicVersion(publicBuilder.build())
                .setAutoCancel(true)
                .setContentIntent(pendingIntent)
                .setDefaults(NotificationCompat.DEFAULT_ALL);

            notificationManager.notify(notificationId, builder.build());
            Log.d(TAG, "Notification successfully posted for chat " + chatId);
        } catch (Exception e) {
            Log.e(TAG, "Error handling pending push payload in service: ", e);
        }
    }

    private static String sanitizeNotificationText(String rawText) {
        if (rawText == null) return "Новое сообщение";
        String trimmed = rawText.trim();
        if (trimmed.isEmpty()) return "Новое сообщение";
        if (trimmed.startsWith("ENC:") || (trimmed.startsWith("{") && (
            trimmed.contains("\"ciphertext\"")
            || trimmed.contains("\"ciphertextHex\"")
            || trimmed.contains("\"ephemeralKey\"")
            || trimmed.contains("\"ratchet\"")
            || trimmed.contains("\"mls\"")
        ))) {
            return "🔒 Зашифрованное сообщение";
        }
        return trimmed;
    }

    private void stopAllTasks() {
        isPollingActive = false;
        activeInstance = null;
        unregisterNetworkChangeCallback();
        unregisterScreenStateReceiver();
        wakePollingWorker(false, true);

        if (pollingThread != null) {
            pollingThread.interrupt();
            pollingThread = null;
        }
        releaseTransientWakeLock();
        synchronized (wakeLockMutex) {
            wakeLock = null;
        }
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                // 1. Канал для служебного Foreground Service
                NotificationChannel bgChannel = new NotificationChannel(
                    BACKGROUND_CHANNEL_ID,
                    "Gossip Background Service",
                    NotificationManager.IMPORTANCE_MIN
                );
                bgChannel.setDescription("Системное фоновое соединение Gossip для получения сообщений");
                bgChannel.enableLights(false);
                bgChannel.enableVibration(false);
                bgChannel.setShowBadge(false);
                bgChannel.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
                manager.createNotificationChannel(bgChannel);

                // 2. Канал для входящих сообщений
                NotificationChannel msgChannel = new NotificationChannel(
                    MESSAGES_CHANNEL_ID,
                    "Сообщения Gossip",
                    NotificationManager.IMPORTANCE_HIGH
                );
                msgChannel.setDescription("Уведомления о входящих личных и групповых сообщениях");
                msgChannel.enableLights(true);
                msgChannel.setLightColor(Color.parseColor("#10B981"));
                msgChannel.enableVibration(true);
                msgChannel.setShowBadge(true);
                msgChannel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
                manager.createNotificationChannel(msgChannel);
            }
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        Log.d(TAG, "Service destroyed, stopping polling worker and releasing transient locks");
        stopAllTasks();
        super.onDestroy();
    }
}
