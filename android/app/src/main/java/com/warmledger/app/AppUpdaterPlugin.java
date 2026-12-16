package com.warmledger.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * 暖账自研双轨更新插件（零第三方 SDK）：
 * - 轨道 A：前端 OTA 热更新（下载 zip → SHA-256 校验 → 安全解压 → setServerBasePath 热切换 + 防白屏回滚）
 * - 轨道 B：APK 整包下载（下载 → SHA-256 → FileProvider 调起系统安装器）
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private static final String PREFS_UPDATER = "warm_ledger_updater";
    private static final String PREFS_WEBVIEW = "CapWebViewSettings";
    private static final String KEY_SERVER_PATH = "serverBasePath";
    private static final String BUNDLES_DIR = "ota_bundles";
    private static final String BUILTIN_WEB_DIR = "public";
    private static final String APK_FILE_NAME = "warm-ledger-update.apk";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    // ===== 启动保护（MainActivity.onCreate 在 super.onCreate 之前调用） =====

    /**
     * 1. APK 升级检测：版本码变化时清理旧热更缓存，防止覆盖安装后仍加载旧前端
     * 2. 防白屏自动回滚：pending 热更包未确认且已尝试过至少一次时，回退内置稳定包
     */
    public static void handleStartupGuard(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_UPDATER, Context.MODE_PRIVATE);
        SharedPreferences webPrefs = context.getSharedPreferences(PREFS_WEBVIEW, Context.MODE_PRIVATE);

        int currentCode = getVersionCode(context);
        int lastCode = prefs.getInt("last_apk_version_code", -1);
        if (lastCode != currentCode) {
            // 新 APK 安装 / 覆盖升级：清空 OTA 路径与历史热更包
            webPrefs.edit().putString(KEY_SERVER_PATH, "").apply();
            deleteDir(new File(context.getFilesDir(), BUNDLES_DIR));
            prefs.edit()
                    .clear()
                    .putInt("last_apk_version_code", currentCode)
                    .putString("active_bundle_version", "builtin")
                    .apply();
            return;
        }

        String pendingVersion = prefs.getString("pending_bundle_version", "");
        if (pendingVersion != null && !pendingVersion.isEmpty()) {
            int attempts = prefs.getInt("pending_boot_attempts", 0);
            if (attempts >= 1) {
                // 未走到 confirmBundleReady()（疑似白屏/崩溃）：自动回滚内置包
                webPrefs.edit().putString(KEY_SERVER_PATH, "").apply();
                prefs.edit()
                        .putString("rolled_back_version", pendingVersion)
                        .putString("active_bundle_version", "builtin")
                        .remove("pending_bundle_version")
                        .remove("pending_bundle_path")
                        .putInt("pending_boot_attempts", 0)
                        .apply();
            } else {
                prefs.edit().putInt("pending_boot_attempts", 1).apply();
            }
        }
    }

    private static int getVersionCode(Context context) {
        try {
            PackageManager pm = context.getPackageManager();
            PackageInfo info = pm.getPackageInfo(context.getPackageName(), 0);
            return (int) PackageInfoCompat.getLongVersionCode(info);
        } catch (Exception e) {
            return 0;
        }
    }

    // ===== 基本信息 =====

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            PackageManager pm = getContext().getPackageManager();
            PackageInfo info = pm.getPackageInfo(getContext().getPackageName(), 0);
            ret.put("nativeVersionName", info.versionName == null ? "" : info.versionName);
            ret.put("nativeVersionCode", (int) PackageInfoCompat.getLongVersionCode(info));
        } catch (Exception e) {
            ret.put("nativeVersionName", "");
            ret.put("nativeVersionCode", 0);
        }
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_UPDATER, Context.MODE_PRIVATE);
        String active = prefs.getString("active_bundle_version", "builtin");
        ret.put("activeWebVersion", active == null ? "builtin" : active);
        ret.put("rolledBackVersion", prefs.getString("rolled_back_version", ""));
        String serverPath = getContext()
                .getSharedPreferences(PREFS_WEBVIEW, Context.MODE_PRIVATE)
                .getString(KEY_SERVER_PATH, "");
        ret.put("serverBasePath", serverPath == null ? "" : serverPath);
        call.resolve(ret);
    }

    // ===== 更新清单拉取（原生无 CORS 限制） =====

    @PluginMethod
    public void fetchManifest(PluginCall call) {
        final String url = call.getString("url");
        if (url == null || url.trim().isEmpty()) {
            call.reject("缺少更新源地址");
            return;
        }
        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                conn = openConnection(url.trim(), "application/json");
                int status = conn.getResponseCode();
                InputStream in = (status >= 200 && status < 300) ? conn.getInputStream() : conn.getErrorStream();
                String body = readStream(in);
                if (status < 200 || status >= 300) {
                    call.reject("更新清单请求失败（HTTP " + status + "）");
                    return;
                }
                String baseUrl = url.trim().substring(0, url.trim().lastIndexOf('/') + 1);
                JSObject ret = new JSObject();
                ret.put("body", body);
                ret.put("baseUrl", baseUrl);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("获取更新信息失败：" + e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    // ===== 轨道 A：前端 OTA 热更新 =====

    @PluginMethod
    public void downloadAndApplyWebBundle(PluginCall call) {
        final String url = call.getString("url");
        final String version = call.getString("version");
        final String sha256 = call.getString("sha256", "");
        if (url == null || url.trim().isEmpty() || version == null || version.trim().isEmpty()) {
            call.reject("缺少更新包地址或版本号");
            return;
        }
        final Context ctx = getContext();
        executor.execute(() -> {
            File tmpZip = null;
            File tmpExtract = null;
            try {
                File baseDir = new File(ctx.getFilesDir(), BUNDLES_DIR);
                if (!baseDir.exists() && !baseDir.mkdirs()) {
                    call.reject("无法创建热更目录");
                    return;
                }
                String safeVersion = version.replaceAll("[^a-zA-Z0-9._-]", "_");
                File targetDir = new File(baseDir, safeVersion);
                tmpZip = new File(ctx.getCacheDir(), "ota_download_" + System.currentTimeMillis() + ".zip");

                String actualSha = downloadFile(url.trim(), tmpZip, "web");
                if (sha256 != null && !sha256.isEmpty() && !sha256.equalsIgnoreCase(actualSha)) {
                    call.reject("更新包完整性校验失败（SHA-256 不匹配）");
                    return;
                }

                // 安全解压到临时目录后再原子替换（含 Zip Slip 路径穿越防护）
                tmpExtract = new File(baseDir, safeVersion + ".tmp");
                deleteDir(tmpExtract);
                unzipSafely(tmpZip, tmpExtract);
                if (!new File(tmpExtract, "index.html").exists()) {
                    call.reject("更新包内容无效（缺少 index.html）");
                    return;
                }
                deleteDir(targetDir);
                if (tmpExtract.renameTo(targetDir)) {
                    tmpExtract = null; // 原子重命名成功，无需再清理
                } else {
                    // 重命名失败降级复制：保留 tmpExtract 交由 finally 统一清理
                    copyDir(tmpExtract, targetDir);
                }

                String dirPath = targetDir.getAbsolutePath();
                SharedPreferences prefs = ctx.getSharedPreferences(PREFS_UPDATER, Context.MODE_PRIVATE);
                // 紧接着执行 setServerBasePath 热加载（第 1 次尝试），
                // 若白屏未确认，下次冷启 handleStartupGuard 读到 attempts>=1 即可一次回滚
                prefs.edit()
                        .putString("pending_bundle_version", version)
                        .putString("pending_bundle_path", dirPath)
                        .putInt("pending_boot_attempts", 1)
                        .apply();
                // 持久化到 Capacitor WebView 配置，冷启动同样生效
                ctx.getSharedPreferences(PREFS_WEBVIEW, Context.MODE_PRIVATE)
                        .edit()
                        .putString(KEY_SERVER_PATH, dirPath)
                        .apply();

                getBridge().executeOnMainThread(() -> {
                    JSObject ret = new JSObject();
                    ret.put("ok", true);
                    ret.put("version", version);
                    call.resolve(ret);
                    // 热切换后 WebView 自动重载新前端
                    getBridge().setServerBasePath(dirPath);
                });
            } catch (Exception e) {
                call.reject("下载或解压更新包失败：" + e.getMessage());
            } finally {
                // 统一清理临时下载包与残余解压目录，防止缓存垃圾堆积
                if (tmpZip != null) tmpZip.delete();
                if (tmpExtract != null) deleteDir(tmpExtract);
            }
        });
    }

    /** 前端挂载成功后调用：确认热更包可用，清理 pending 标记与旧版本目录 */
    @PluginMethod
    public void confirmBundleReady(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_UPDATER, Context.MODE_PRIVATE);
        String pendingVersion = prefs.getString("pending_bundle_version", "");
        String active = prefs.getString("active_bundle_version", "builtin");
        if (pendingVersion != null && !pendingVersion.isEmpty()) {
            active = pendingVersion;
            String pendingPath = prefs.getString("pending_bundle_path", "");
            prefs.edit()
                    .putString("active_bundle_version", active)
                    .putString("active_bundle_path", pendingPath == null ? "" : pendingPath)
                    .remove("pending_bundle_version")
                    .remove("pending_bundle_path")
                    .remove("rolled_back_version")
                    .putInt("pending_boot_attempts", 0)
                    .apply();
            cleanupOldBundles(pendingPath);
        } else {
            prefs.edit()
                    .remove("pending_bundle_version")
                    .remove("pending_bundle_path")
                    .putInt("pending_boot_attempts", 0)
                    .apply();
        }
        JSObject ret = new JSObject();
        ret.put("activeWebVersion", active == null ? "builtin" : active);
        call.resolve(ret);
    }

    /** 一键恢复内置出厂前端包 */
    @PluginMethod
    public void resetToBuiltIn(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_UPDATER, Context.MODE_PRIVATE);
        prefs.edit()
                .remove("pending_bundle_version")
                .remove("pending_bundle_path")
                .remove("active_bundle_path")
                .putInt("pending_boot_attempts", 0)
                .putString("active_bundle_version", "builtin")
                .apply();
        ctx.getSharedPreferences(PREFS_WEBVIEW, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_SERVER_PATH, "")
                .apply();
        deleteDir(new File(ctx.getFilesDir(), BUNDLES_DIR));
        call.resolve();
        getBridge().executeOnMainThread(() -> getBridge().setServerAssetPath(BUILTIN_WEB_DIR));
    }

    // ===== 轨道 B：APK 整包更新 =====

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        final String url = call.getString("url");
        final String sha256 = call.getString("sha256", "");
        if (url == null || url.trim().isEmpty()) {
            call.reject("缺少安装包地址");
            return;
        }
        final Context ctx = getContext();
        executor.execute(() -> {
            try {
                File updatesDir = new File(ctx.getCacheDir(), "updates");
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    call.reject("无法创建下载目录");
                    return;
                }
                File apkFile = new File(updatesDir, APK_FILE_NAME);
                String expectedSha = sha256 == null ? "" : sha256.trim();

                // 已下载的安装包校验命中：跳过重复下载，直接进入安装流程
                if (apkFile.exists() && !expectedSha.isEmpty()) {
                    String cachedSha = sha256File(apkFile);
                    if (expectedSha.equalsIgnoreCase(cachedSha)) {
                        long size = apkFile.length();
                        emitProgress("apk", 100, size, size);
                        finishInstall(ctx, apkFile, call);
                        return;
                    }
                }

                // 原子下载：先写 .part 临时文件，校验通过后再替换正式包，失败不破坏旧缓存
                File partFile = new File(updatesDir, APK_FILE_NAME + ".part");
                String actualSha;
                try {
                    actualSha = downloadFile(url.trim(), partFile, "apk");
                } catch (Exception e) {
                    partFile.delete();
                    throw e;
                }
                if (!expectedSha.isEmpty() && !expectedSha.equalsIgnoreCase(actualSha)) {
                    partFile.delete();
                    call.reject("安装包完整性校验失败（SHA-256 不匹配）");
                    return;
                }
                apkFile.delete();
                if (!partFile.renameTo(apkFile)) {
                    copyFile(partFile, apkFile);
                    partFile.delete();
                }
                finishInstall(ctx, apkFile, call);
            } catch (Exception e) {
                call.reject("下载安装包失败：" + e.getMessage());
            }
        });
    }

    /** 用户开启「安装未知应用」权限后返回：复用已下载的 APK 直接调起安装器，无需重新下载 */
    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        final String sha256 = call.getString("sha256", "");
        final Context ctx = getContext();
        executor.execute(() -> {
            File apkFile = new File(new File(ctx.getCacheDir(), "updates"), APK_FILE_NAME);
            if (!apkFile.exists() || apkFile.length() == 0) {
                call.reject("未找到已下载的安装包，请重新下载");
                return;
            }
            String expectedSha = sha256 == null ? "" : sha256.trim();
            if (!expectedSha.isEmpty()) {
                try {
                    String actualSha = sha256File(apkFile);
                    if (!expectedSha.equalsIgnoreCase(actualSha)) {
                        apkFile.delete();
                        call.reject("已下载安装包校验失败，请重新下载");
                        return;
                    }
                } catch (Exception e) {
                    call.reject("校验安装包失败：" + e.getMessage());
                    return;
                }
            }
            finishInstall(ctx, apkFile, call);
        });
    }

    /** 统一安装入口：检查「安装未知应用」权限并在主线程启动系统安装器 */
    private void finishInstall(Context ctx, File apkFile, PluginCall call) {
        boolean needPermission = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !ctx.getPackageManager().canRequestPackageInstalls();
        getBridge().executeOnMainThread(() -> {
            JSObject ret = new JSObject();
            if (needPermission) {
                ret.put("needInstallPermission", true);
                ret.put("installing", false);
                call.resolve(ret);
                return;
            }
            try {
                installApk(ctx, apkFile);
                ret.put("needInstallPermission", false);
                ret.put("installing", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("无法启动安装器：" + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                Intent intent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()));
                Activity activity = getActivity();
                if (activity != null) {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(intent);
                } else {
                    getContext().startActivity(intent);
                }
            } catch (Exception e) {
                call.reject("无法打开安装权限设置：" + e.getMessage());
                return;
            }
        }
        call.resolve();
    }

    private void installApk(Context ctx, File apkFile) {
        Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apkFile);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
    }

    // ===== 通用工具 =====

    private static HttpURLConnection openConnection(String urlStr, String accept) throws Exception {
        String current = urlStr;
        for (int hop = 0; hop < 5; hop++) {
            URL u = new URL(current);
            HttpURLConnection conn = (HttpURLConnection) u.openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setInstanceFollowRedirects(false);
            // 禁用 HTTP 缓存，确保清单与更新包始终拉取最新内容
            conn.setUseCaches(false);
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setRequestProperty("User-Agent", "WarmLedgerUpdater/1.0");
            if (accept != null) conn.setRequestProperty("Accept", accept);
            conn.connect();
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) throw new IOException("重定向缺少目标地址");
                if (!loc.startsWith("http://") && !loc.startsWith("https://")) {
                    loc = new URL(u, loc).toString();
                }
                current = loc;
                continue;
            }
            return conn;
        }
        throw new IOException("重定向次数过多");
    }

    private String downloadFile(String urlStr, File dest, String stage) throws Exception {
        HttpURLConnection conn = null;
        try {
            conn = openConnection(urlStr, null);
            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) {
                throw new IOException("HTTP " + status);
            }
            // getContentLengthLong 为 API 24+ 新增，minSdk=23 下直接调用会触发 Release Lint NewApi 报错
            long total = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    ? conn.getContentLengthLong()
                    : conn.getContentLength();
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(dest)) {
                byte[] buf = new byte[16 * 1024];
                long loaded = 0;
                long lastEmitBytes = 0;
                int lastProgress = -1;
                int len;
                while ((len = in.read(buf)) != -1) {
                    out.write(buf, 0, len);
                    digest.update(buf, 0, len);
                    loaded += len;
                    if (total > 0) {
                        int progress = (int) (loaded * 100 / total);
                        if (progress - lastProgress >= 2 || progress == 100) {
                            lastProgress = progress;
                            emitProgress(stage, progress, loaded, total);
                        }
                    } else if (loaded - lastEmitBytes >= 64 * 1024) {
                        // chunked 响应无 Content-Length：每 64KB 上报一次已下载字节数
                        lastEmitBytes = loaded;
                        emitProgress(stage, -1, loaded, -1);
                    }
                }
                out.flush();
                if (total <= 0) {
                    emitProgress(stage, 100, loaded, loaded);
                }
            }
            return bytesToHex(digest.digest());
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String sha256File(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[16 * 1024];
            int len;
            while ((len = in.read(buf)) != -1) {
                digest.update(buf, 0, len);
            }
        }
        return bytesToHex(digest.digest());
    }

    private static void copyFile(File src, File dst) throws IOException {
        try (InputStream in = new FileInputStream(src); FileOutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[16 * 1024];
            int len;
            while ((len = in.read(buf)) != -1) {
                out.write(buf, 0, len);
            }
            out.flush();
        }
    }

    private void emitProgress(String stage, int progress, long loaded, long total) {
        JSObject data = new JSObject();
        data.put("stage", stage);
        data.put("progress", progress);
        data.put("loaded", loaded);
        data.put("total", total);
        notifyListeners("downloadProgress", data);
    }

    private static String readStream(InputStream in) throws IOException {
        if (in == null) return "";
        // 收集完整字节后统一按 UTF-8 解码，避免分块截断多字节中文
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (InputStream stream = in) {
            byte[] buf = new byte[8192];
            int len;
            while ((len = stream.read(buf)) != -1) {
                baos.write(buf, 0, len);
            }
        }
        return new String(baos.toByteArray(), StandardCharsets.UTF_8);
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }

    /** 安全解压：拒绝任何越界（Zip Slip）路径 */
    private static void unzipSafely(File zipFile, File targetDir) throws IOException {
        String canonicalTarget = targetDir.getCanonicalPath() + File.separator;
        if (!targetDir.exists() && !targetDir.mkdirs()) {
            throw new IOException("无法创建解压目录");
        }
        try (ZipInputStream zis = new ZipInputStream(new FileInputStream(zipFile))) {
            ZipEntry entry;
            byte[] buf = new byte[16 * 1024];
            while ((entry = zis.getNextEntry()) != null) {
                File outFile = new File(targetDir, entry.getName());
                String canonicalOut = outFile.getCanonicalPath();
                if (!canonicalOut.startsWith(canonicalTarget)) {
                    throw new IOException("检测到非法压缩路径：" + entry.getName());
                }
                if (entry.isDirectory()) {
                    if (!outFile.exists()) outFile.mkdirs();
                } else {
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        int len;
                        while ((len = zis.read(buf)) != -1) {
                            fos.write(buf, 0, len);
                        }
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private static void cleanupOldBundles(String activePath) {
        if (activePath == null || activePath.isEmpty()) return;
        try {
            File activeDir = new File(activePath);
            File baseDir = activeDir.getParentFile();
            if (baseDir == null || !baseDir.exists()) return;
            File[] children = baseDir.listFiles();
            if (children == null) return;
            for (File child : children) {
                if (child.isDirectory() && !child.getCanonicalPath().equals(activeDir.getCanonicalPath())) {
                    deleteDir(child);
                }
            }
        } catch (Exception ignored) {
            // 清理失败不影响主流程
        }
    }

    private static void deleteDir(File dir) {
        if (dir == null || !dir.exists()) return;
        File[] children = dir.listFiles();
        if (children != null) {
            for (File child : children) {
                deleteDir(child);
            }
        }
        dir.delete();
    }

    private static void copyDir(File src, File dst) throws IOException {
        if (!dst.exists() && !dst.mkdirs()) throw new IOException("无法创建替换目录");
        File[] children = src.listFiles();
        if (children == null) return;
        for (File child : children) {
            File target = new File(dst, child.getName());
            if (child.isDirectory()) {
                copyDir(child, target);
            } else {
                try (InputStream in = new FileInputStream(child); FileOutputStream out = new FileOutputStream(target)) {
                    byte[] buf = new byte[16 * 1024];
                    int len;
                    while ((len = in.read(buf)) != -1) out.write(buf, 0, len);
                }
            }
        }
    }
}