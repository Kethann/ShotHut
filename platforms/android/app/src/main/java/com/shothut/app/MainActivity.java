package com.shothut.app;

import android.Manifest;
import android.app.DownloadManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

/**
 * The ShotHut app: Capacitor loads the live site (see capacitor.config.ts). On top of Capacitor this adds
 * downloads: a tap on "Download HD", "Download all" or any file link saves it to the phone's Downloads
 * folder with the signed-in session, and shows it in the notification shade. (Android web views ignore
 * downloads unless the app handles them.)
 */
public class MainActivity extends BridgeActivity {
    /** A download waiting for the storage permission (Android 9 and older only). */
    private DownloadManager.Request pending;
    private String pendingName;
    private ActivityResultLauncher<String> storagePermission;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        storagePermission = registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
            DownloadManager.Request req = pending;
            String name = pendingName;
            pending = null;
            pendingName = null;
            if (req == null) return;
            if (granted) enqueue(req, name);
            else Toast.makeText(this, R.string.download_needs_storage, Toast.LENGTH_LONG).show();
        });

        WebView webView = getBridge().getWebView();
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            // blob: and data: files are saved by the page itself through the share sheet.
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return;
            try {
                String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                String cookies = CookieManager.getInstance().getCookie(url);
                if (cookies != null) req.addRequestHeader("Cookie", cookies);
                if (userAgent != null) req.addRequestHeader("User-Agent", userAgent);
                if (mimeType != null && !mimeType.isEmpty()) req.setMimeType(mimeType);
                req.setTitle(name);
                req.setDescription(getString(R.string.app_name));
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "ShotHut/" + name);
                // Android 10+ saves to Downloads without any permission; 9 and older must ask first.
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                        && ContextCompat.checkSelfPermission(this, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                        != PackageManager.PERMISSION_GRANTED) {
                    pending = req;
                    pendingName = name;
                    storagePermission.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE);
                    return;
                }
                enqueue(req, name);
            } catch (Exception e) {
                Toast.makeText(this, R.string.download_failed, Toast.LENGTH_LONG).show();
            }
        });
    }

    private void enqueue(DownloadManager.Request req, String name) {
        try {
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            dm.enqueue(req);
            Toast.makeText(this, getString(R.string.download_started, name), Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, R.string.download_failed, Toast.LENGTH_LONG).show();
        }
    }
}
