package com.gossip.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import java.util.LinkedHashSet;
import java.util.List;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import java.io.File;

@CapacitorPlugin(name = "GossipBackground")
public class GossipBackgroundPlugin extends Plugin {
    private static final String TAG = "GossipBgPlugin";
    private static volatile GossipBackgroundPlugin activeInstance = null;
    private static String pendingOpenChatId = null;
    private static String pendingSenderId = null;
    private static String pendingSenderName = null;
    private static String pendingMessageText = null;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    public static void notifyForegroundPushWakeup(String chatId, String messageId) {
        notifyForegroundPushWakeup(chatId, messageId, "message");
    }

    public static void notifyForegroundPushWakeup(String chatId, String messageId, String type) {
        GossipBackgroundPlugin instance = activeInstance;
        if (instance == null) return;
        try {
            JSObject payload = new JSObject();
            payload.put("chatId", chatId != null ? chatId : "");
            payload.put("messageId", messageId != null ? messageId : "");
            payload.put("type", type != null ? type : "message");
            payload.put("ts", System.currentTimeMillis());
            instance.notifyListeners("pushWakeup", payload);
        } catch (Exception e) {
            Log.w(TAG, "Failed to notify foreground listeners on pushWakeup", e);
        }
    }

    public static void setPendingNotificationData(String chatId, String senderId, String senderName, String messageText) {
        pendingOpenChatId = chatId;
        pendingSenderId = senderId;
        pendingSenderName = senderName;
        pendingMessageText = messageText;
    }

    public static void setPendingOpenChatId(String chatId) {
        pendingOpenChatId = chatId;
    }

    public static String getPendingOpenChatId() {
        return pendingOpenChatId;
    }

    @PluginMethod
    public void configure(PluginCall call) {
        try {
            String userId = call.getString("userId", "");
            String sessionToken = call.getString("sessionToken", "");
            String backendUrl = call.getString("backendUrl", "");
            String deviceId = call.getString("deviceId", "");
            JSArray fallbackUrls = call.getArray("fallbackUrls");

            Context context = getContext();
            if (context != null) {
                SharedPreferences prefs = context.getSharedPreferences("gossip_prefs", Context.MODE_PRIVATE);
                SharedPreferences.Editor editor = prefs.edit();
                if (userId != null && !userId.trim().isEmpty()) {
                    editor.putString("user_id", userId.trim());
                } else if (call.hasOption("userId")) {
                    editor.remove("user_id");
                }
                if (sessionToken != null && !sessionToken.trim().isEmpty()) {
                    editor.putString("session_token", sessionToken.trim());
                } else if (call.hasOption("sessionToken")) {
                    editor.remove("session_token");
                }
                if (backendUrl != null && !backendUrl.trim().isEmpty()) {
                    String cleanUrl = GossipBackgroundService.normalizeBackendUrl(backendUrl);
                    if (cleanUrl != null) {
                        editor.putString("backend_url", cleanUrl);
                    }
                }
                if (fallbackUrls != null) {
                    LinkedHashSet<String> deduped = new LinkedHashSet<>();
                    for (int i = 0; i < fallbackUrls.length(); i++) {
                        String normalized = GossipBackgroundService.normalizeBackendUrl(fallbackUrls.optString(i, ""));
                        if (normalized != null) {
                            deduped.add(normalized);
                        }
                    }
                    JSONArray sanitizedArray = new JSONArray();
                    for (String item : deduped) {
                        sanitizedArray.put(item);
                    }
                    editor.putString("fallback_urls", sanitizedArray.toString());
                }
                if (call.hasOption("bgServiceEnabled")) {
                    boolean enabled = Boolean.TRUE.equals(call.getBoolean("bgServiceEnabled", true));
                    editor.putBoolean("bg_service_enabled", enabled);
                }
                if (deviceId != null && !deviceId.trim().isEmpty()) {
                    editor.putString("push_device_id", deviceId.trim());
                }
                editor.apply();
                if (call.hasOption("wsConnected")) {
                    boolean wsConnected = Boolean.TRUE.equals(call.getBoolean("wsConnected", false));
                    GossipBackgroundService.setForegroundWsConnected(wsConnected);
                }
                GossipBackgroundService.triggerImmediatePoll();
                Log.d(TAG, "Учетные данные для фоновой службы обновлены в SharedPreferences: userId=" + userId);
            }
            call.resolve();
        } catch (Exception e) {
            Log.e(TAG, "Ошибка в методе configure: ", e);
            call.reject("Ошибка настройки фонового сервиса: " + e.getMessage());
        }
    }

    @PluginMethod
    public void setForegroundWsState(PluginCall call) {
        try {
            boolean connected = false;
            if (call.hasOption("wsConnected")) {
                connected = Boolean.TRUE.equals(call.getBoolean("wsConnected", false));
            } else if (call.hasOption("connected")) {
                connected = Boolean.TRUE.equals(call.getBoolean("connected", false));
            }
            GossipBackgroundService.setForegroundWsConnected(connected);
            call.resolve();
        } catch (Exception e) {
            Log.e(TAG, "Error updating foreground WS state", e);
            call.reject("Failed to update foreground WS state: " + e.getMessage());
        }
    }

    @PluginMethod
    public void isIgnoringBatteryOptimizations(PluginCall call) {
        try {
            boolean ignoring = true;
            Context context = getContext();
            if (context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                android.os.PowerManager pm = (android.os.PowerManager) context.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    ignoring = pm.isIgnoringBatteryOptimizations(context.getPackageName());
                }
            }
            JSObject ret = new JSObject();
            ret.put("ignoring", ignoring);
            call.resolve(ret);
        } catch (Exception e) {
            Log.e(TAG, "Error checking battery optimizations", e);
            JSObject ret = new JSObject();
            ret.put("ignoring", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        try {
            Context context = getContext();
            Activity activity = getActivity();
            boolean requested = false;
            if (context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                android.os.PowerManager pm = (android.os.PowerManager) context.getSystemService(Context.POWER_SERVICE);
                if (pm == null || !pm.isIgnoringBatteryOptimizations(context.getPackageName())) {
                    try {
                        Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                        intent.setData(Uri.parse("package:" + context.getPackageName()));
                        if (activity != null) {
                            activity.startActivity(intent);
                        } else {
                            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            context.startActivity(intent);
                        }
                        requested = true;
                    } catch (Exception directErr) {
                        Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                        if (activity != null) {
                            activity.startActivity(fallback);
                        } else {
                            fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            context.startActivity(fallback);
                        }
                        requested = true;
                    }
                }
            }
            JSObject ret = new JSObject();
            ret.put("requested", requested);
            call.resolve(ret);
        } catch (Exception e) {
            Log.e(TAG, "Failed to request battery optimization exemption", e);
            call.reject("Не удалось открыть настройки энергосбережения: " + e.getMessage());
        }
    }

    @PluginMethod
    public void getInitialChatId(PluginCall call) {
        JSObject result = new JSObject();
        result.put("chatId", pendingOpenChatId);
        result.put("senderId", pendingSenderId);
        result.put("senderName", pendingSenderName);
        result.put("messageText", pendingMessageText);
        pendingOpenChatId = null;
        pendingSenderId = null;
        pendingSenderName = null;
        pendingMessageText = null;
        call.resolve(result);
    }

    @PluginMethod
    public void startService(PluginCall call) {
        try {
            Log.d(TAG, "Starting GossipBackgroundService from plugin");
            Context context = getContext();
            if (context != null) {
                SharedPreferences prefs = context.getSharedPreferences("gossip_prefs", Context.MODE_PRIVATE);
                prefs.edit().putBoolean("bg_service_enabled", true).apply();
                Intent intent = new Intent(context, GossipBackgroundService.class);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent);
                } else {
                    context.startService(intent);
                }
            }
            call.resolve();
        } catch (Exception e) {
            Log.e(TAG, "Failed to start GossipBackgroundService", e);
            call.reject("Failed to start service: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stopService(PluginCall call) {
        try {
            Log.d(TAG, "Stopping GossipBackgroundService from plugin");
            Context context = getContext();
            if (context != null) {
                SharedPreferences prefs = context.getSharedPreferences("gossip_prefs", Context.MODE_PRIVATE);
                prefs.edit()
                    .putBoolean("bg_service_enabled", false)
                    .remove("session_token")
                    .remove("user_id")
                    .apply();
                Intent intent = new Intent(context, GossipBackgroundService.class);
                intent.setAction(GossipBackgroundService.ACTION_STOP);
                context.startService(intent);
            }
            call.resolve();
        } catch (Exception e) {
            Log.e(TAG, "Failed to stop GossipBackgroundService", e);
            call.reject("Failed to stop service: " + e.getMessage());
        }
    }

    @PluginMethod
    public void canRequestPackageInstalls(PluginCall call) {
        try {
            Context context = getContext();
            boolean canInstall = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && context != null) {
                canInstall = context.getPackageManager().canRequestPackageInstalls();
            }
            JSObject ret = new JSObject();
            ret.put("canInstall", canInstall);
            call.resolve(ret);
        } catch (Exception e) {
            Log.e(TAG, "Error checking canRequestPackageInstalls", e);
            call.reject("Failed to check install permission: " + e.getMessage());
        }
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        try {
            Context context = getContext();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && context != null) {
                Intent settingsIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                settingsIntent.setData(Uri.parse("package:" + context.getPackageName()));
                settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(settingsIntent);
            }
            call.resolve();
        } catch (Exception e) {
            Log.e(TAG, "Error opening install settings", e);
            call.reject("Failed to open install settings: " + e.getMessage());
        }
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        try {
            String filePath = call.getString("filePath");
            if (filePath == null || filePath.trim().isEmpty()) {
                call.reject("File path is empty");
                return;
            }

            Context context = getContext();
            if (context == null) {
                call.reject("Context is null");
                return;
            }

            // 1. Проверяем разрешение на установку неизвестных приложений (Android 8.0+)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (!context.getPackageManager().canRequestPackageInstalls()) {
                    Log.w(TAG, "Install permission not granted, opening Settings");
                    Intent settingsIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                    settingsIntent.setData(Uri.parse("package:" + context.getPackageName()));
                    settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(settingsIntent);
                    
                    JSObject ret = new JSObject();
                    ret.put("status", "permission_requested");
                    ret.put("message", "Разрешите установку из неизвестных источников для Gossip в открывшихся настройках и нажмите «Установить» повторно.");
                    call.resolve(ret);
                    return;
                }
            }

            // 2. Определяем путь к файлу
            File file;
            if (filePath.startsWith("file://")) {
                file = new File(Uri.parse(filePath).getPath());
            } else {
                file = new File(filePath);
            }

            if (!file.exists() || file.length() == 0) {
                Log.e(TAG, "APK file not found or empty: " + file.getAbsolutePath());
                call.reject("APK file not found: " + file.getAbsolutePath());
                return;
            }

            // P3-SEC: Строгая проверка принадлежности APK внутренним директориям приложения
            String canonicalPath = file.getCanonicalPath();
            String cacheDir = context.getCacheDir().getCanonicalPath();
            String filesDir = context.getFilesDir().getCanonicalPath();
            File extFiles = context.getExternalFilesDir(null);
            File extCache = context.getExternalCacheDir();
            boolean isAllowedDir = canonicalPath.startsWith(cacheDir + File.separator)
                || canonicalPath.startsWith(filesDir + File.separator)
                || (extFiles != null && canonicalPath.startsWith(extFiles.getCanonicalPath() + File.separator))
                || (extCache != null && canonicalPath.startsWith(extCache.getCanonicalPath() + File.separator));
            if (!isAllowedDir || !canonicalPath.endsWith(".apk")) {
                call.reject("Недопустимый путь к APK-файлу обновления");
                return;
            }

            // P3-SEC: Верификация SHA-256 сертификата подписи APK перед запуском системного установщика
            final String EXPECTED_CERT_SHA256 = "ec3e02afdef5c956a42c7b9f6f25fe91aa78917ddd75b77ef8d8507d11e8fea0";
            android.content.pm.PackageManager pm = context.getPackageManager();
            android.content.pm.Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                android.content.pm.PackageInfo pkgInfo = pm.getPackageArchiveInfo(
                    canonicalPath,
                    android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES
                );
                if (pkgInfo != null && pkgInfo.signingInfo != null) {
                    sigs = pkgInfo.signingInfo.hasMultipleSigners()
                        ? pkgInfo.signingInfo.getApkContentsSigners()
                        : pkgInfo.signingInfo.getSigningCertificateHistory();
                }
            } else {
                @SuppressWarnings("deprecation")
                android.content.pm.PackageInfo pkgInfo = pm.getPackageArchiveInfo(
                    canonicalPath,
                    android.content.pm.PackageManager.GET_SIGNATURES
                );
                if (pkgInfo != null) {
                    sigs = pkgInfo.signatures;
                }
            }
            boolean certVerified = false;
            if (sigs != null && sigs.length > 0) {
                java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
                for (android.content.pm.Signature sig : sigs) {
                    byte[] digest = md.digest(sig.toByteArray());
                    StringBuilder sb = new StringBuilder(digest.length * 2);
                    for (byte b : digest) {
                        sb.append(String.format("%02x", b & 0xff));
                    }
                    if (EXPECTED_CERT_SHA256.equalsIgnoreCase(sb.toString())) {
                        certVerified = true;
                        break;
                    }
                }
            }
            if (!certVerified) {
                call.reject("Подпись APK-файла обновления не прошла криптографическую проверку");
                return;
            }

            // 3. Получаем content:// URI через FileProvider
            Uri apkUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                file
            );

            Log.d(TAG, "Starting system package installer for APK URI: " + apkUri + " (size: " + file.length() + " bytes)");

            // 4. Запускаем системный PackageInstaller
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

            // Раздаем явные права на чтение URI всем подходящим активностям установщика
            List<ResolveInfo> resolveInfoList = context.getPackageManager().queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY);
            for (ResolveInfo resolveInfo : resolveInfoList) {
                String packageName = resolveInfo.activityInfo.packageName;
                context.grantUriPermission(packageName, apkUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }

            context.startActivity(intent);

            JSObject ret = new JSObject();
            ret.put("status", "installer_opened");
            ret.put("fileSize", file.length());
            ret.put("filePath", file.getAbsolutePath());
            call.resolve(ret);
        } catch (Exception e) {
            Log.e(TAG, "Failed to install APK", e);
            call.reject("Ошибка запуска установщика APK: " + e.getMessage());
        }
    }
}
