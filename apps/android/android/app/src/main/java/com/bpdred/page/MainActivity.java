package com.bpdred.page;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import org.json.JSONObject;

/**
 * Hosts the bundled web app. Also turns Android "Share" and the home-screen
 * "New page" shortcut into events the web app listens for.
 */
public class MainActivity extends BridgeActivity {
    private final Handler handler = new Handler(Looper.getMainLooper());

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        String script = null;
        try {
            if ("com.bpdred.page.NEW_PAGE".equals(action)) {
                script = "window.dispatchEvent(new CustomEvent('bp:new-page'))";
            } else if (Intent.ACTION_SEND.equals(action)) {
                String type = intent.getType() == null ? "" : intent.getType();
                if (type.startsWith("image/")) {
                    Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                    if (uri != null) {
                        String data = readBase64(uri);
                        JSONObject detail = new JSONObject();
                        detail.put("name", uri.getLastPathSegment() == null ? "image" : uri.getLastPathSegment());
                        detail.put("type", type);
                        detail.put("data", data);
                        script = "window.dispatchEvent(new CustomEvent('bp:shared-file',{detail:" + detail.toString() + "}))";
                    }
                } else {
                    String text = intent.getStringExtra(Intent.EXTRA_TEXT);
                    String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                    StringBuilder body = new StringBuilder();
                    if (subject != null && !subject.isEmpty()) body.append("# ").append(subject).append("\n\n");
                    if (text != null) body.append(text);
                    script = "window.dispatchEvent(new CustomEvent('bp:shared-text',{detail:" + JSONObject.quote(body.toString()) + "}))";
                }
            }
        } catch (Exception e) {
            script = null;
        }
        // Clear the action so rotating the screen doesn't share the same thing twice.
        intent.setAction(null);
        if (script != null) runWhenReady(script, 0);
    }

    /** The web app sets window.__bpReady once it has loaded; wait for it (up to ~15 s). */
    private void runWhenReady(final String script, final int attempt) {
        if (attempt > 30 || getBridge() == null) return;
        final WebView web = getBridge().getWebView();
        web.evaluateJavascript("window.__bpReady === true", value -> {
            if ("true".equals(value)) web.evaluateJavascript(script, null);
            else handler.postDelayed(() -> runWhenReady(script, attempt + 1), 500);
        });
    }

    private String readBase64(Uri uri) throws Exception {
        try (InputStream in = getContentResolver().openInputStream(uri); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            int total = 0;
            while (in != null && (n = in.read(buf)) > 0) {
                total += n;
                if (total > 25 * 1024 * 1024) throw new Exception("too large");
                out.write(buf, 0, n);
            }
            return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        }
    }
}
