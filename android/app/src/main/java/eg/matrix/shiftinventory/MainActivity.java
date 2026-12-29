package eg.matrix.shiftinventory;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONException;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * The app is the site: one page served from GitHub Pages, so a change to the app reaches the phone
 * without a new release. The same page is also packed inside this APK, and the wrapper prefers the
 * live copy but falls back to the packed one whenever the network cannot deliver it, so the app
 * opens with no network at all.
 *
 * <p>Both copies are served at the site's own address, never from the APK's file path: the page
 * keeps one origin, and therefore one set of stored shifts, whichever copy opened.
 *
 * <p>The wrapper also leaves a snapshot of the page's data behind for the notifications: while the
 * app is open it reads the stored document out of the page, so a reminder that fires later quotes
 * the same shifts and counts the user last saw.
 */
public class MainActivity extends Activity {

    private static final String START_URL = "https://matrix135790.github.io/shift-inventory/";
    private static final String SITE_ROOT = "https://matrix135790.github.io/shift-inventory";
    private static final String PACKED_PAGE = "index.html";

    /* A shop with one bar of signal can hold a request open far longer than anyone waits for an
       app, so the packed page opens the app instead once these run out. */
    private static final int CONNECT_TIMEOUT_MS = 4000;
    private static final int READ_TIMEOUT_MS = 6000;

    private static final int REQUEST_NOTIFICATIONS = 1;

    /* Reads the page's own stored document and turns it into the few lines NotifyPlan needs. Kept as
       plain strings, not a template: the wrapper ships to phones with older Java than a text block
       needs. An unreadable document returns an empty string, which leaves the notifications quiet
       rather than guessing. */
    private static final String SNAPSHOT_JS =
            "(function(){try{"
                    + "var raw=localStorage.getItem('shiftInventory.v2')"
                    + "||localStorage.getItem('shiftInventory.v1');"
                    + "if(!raw)return '';"
                    + "var s=JSON.parse(raw),out=['v1'];"
                    + "function pad(n){return (n<10?'0':'')+n;}"
                    + "var d=new Date();"
                    + "out.push('today|'+d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()));"
                    + "out.push('now|'+d.getTime());"
                    + "var dr=s.draft,active=false;"
                    + "if(dr&&dr.lines){"
                    + "active=dr.started===true;"
                    + "if(!active){for(var k in dr.lines){var l=dr.lines[k];if(!l)continue;"
                    + "if(Number(l.added)>0){active=true;break;}"
                    + "if(l.close!==''&&l.close!==null&&l.close!==undefined){active=true;break;}}}"
                    + "if(!active&&dr.step&&dr.step!=='open')active=true;}"
                    + "if(active)out.push('open|'+(dr.startedAt||'')+'|'+(dr.date||''));"
                    + "var sh=s.shifts||[];"
                    + "for(var i=0;i<sh.length&&i<8;i++){"
                    + "out.push('shift|'+(sh[i].date||'')+'|'+(sh[i].startedAt||'')+'|'"
                    + "+(sh[i].finishedAt||sh[i].savedAt||''));}"
                    + "var last=sh[0],low=[];"
                    + "if(last&&last.lines){last.lines.forEach(function(x){"
                    + "if(x&&x.filled&&x.close!==null&&x.close!==undefined"
                    + "&&Number(x.close)<="
                    + NotifyPlan.LOW_LEFT
                    + ")low.push(String(x.name||'').replace(/[|\\n]/g,' '));});}"
                    + "out.push('lowcount|'+low.length);"
                    + "for(var j=0;j<low.length&&j<6;j++)out.push('low|'+low[j]);"
                    + "return out.join('\\n');"
                    + "}catch(e){return '';}})()";

    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        askForNotifications();

        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new SiteClient());
        web.loadUrl(START_URL);

        setContentView(web);
    }

    /* The app's own data changes while the user is in it, and a notification can only be honest
       about numbers the wrapper has actually read, so the snapshot is refreshed on both edges. */
    @Override
    protected void onPause() {
        captureSnapshot();
        super.onPause();
    }

    private void captureSnapshot() {
        if (web == null) return;
        web.evaluateJavascript(
                SNAPSHOT_JS,
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        String snapshot = unquote(value);
                        if (snapshot.length() == 0) return;
                        NotifyReceiver.saveSnapshot(MainActivity.this, snapshot);
                        NotifyReceiver.reschedule(MainActivity.this);
                    }
                });
    }

    /* evaluateJavascript hands back the result as JSON, so the string arrives quoted and escaped. */
    private static String unquote(String value) {
        if (value == null || value.length() < 2 || "null".equals(value)) return "";
        try {
            return new JSONArray("[" + value + "]").getString(0);
        } catch (JSONException e) {
            return "";
        }
    }

    /* Android 13 and later ask the user before an app may post anything. Asked once, on first open;
       a refusal only means the app stays quiet, everything else works. */
    private void askForNotifications() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED) {
            return;
        }
        requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, REQUEST_NOTIFICATIONS);
    }

    private static Map<String, String> headers() {
        /* The page and its copy are checked on every open, so neither the WebView's cache nor an
           intermediate one may answer for them. */
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return headers;
    }

    private final class SiteClient extends WebViewClient {

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            if (!request.isForMainFrame() || !url.startsWith(SITE_ROOT)) {
                return null;
            }
            WebResourceResponse live = live(url);
            return live != null ? live : packed();
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            captureSnapshot();
        }
    }

    /* The page from the site. Null when the network gives nothing usable: no connection, a timeout,
       or an error page instead of the app. */
    private static WebResourceResponse live(String url) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setInstanceFollowRedirects(true);
            int code = connection.getResponseCode();
            if (code < 200 || code > 299) {
                connection.disconnect();
                return null;
            }
            String type = connection.getContentType();
            String mime = "text/html";
            String charset = "utf-8";
            if (type != null) {
                String[] parts = type.split(";");
                mime = parts[0].trim();
                for (int i = 1; i < parts.length; i++) {
                    String parameter = parts[i].trim();
                    if (parameter.toLowerCase(Locale.ROOT).startsWith("charset=")) {
                        charset = parameter.substring("charset=".length()).trim();
                    }
                }
            }
            return new WebResourceResponse(
                    mime,
                    charset,
                    code,
                    connection.getResponseMessage(),
                    headers(),
                    connection.getInputStream());
        } catch (IOException e) {
            if (connection != null) {
                connection.disconnect();
            }
            return null;
        }
    }

    /* The page packed in the APK. Null only if it is missing, which would leave the WebView to show
       its own error page. */
    private WebResourceResponse packed() {
        try {
            InputStream page = getAssets().open(PACKED_PAGE);
            return new WebResourceResponse("text/html", "utf-8", 200, "OK", headers(), page);
        } catch (IOException e) {
            return null;
        }
    }
}
