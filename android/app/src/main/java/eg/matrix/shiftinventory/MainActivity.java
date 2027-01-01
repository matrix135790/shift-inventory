package eg.matrix.shiftinventory;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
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
    /* The page's own files, packed next to it. The app is one page plus three scripts, and the
       wrapper serves each of them from the APK when the network cannot answer, so a phone with no
       signal opens the app instead of an empty screen. */
    private static final String[] PACKED_FILES = {
        "app.js", "analytics.js", "sync.js", "sw.js", "manifest.webmanifest",
        "icon-192.png", "icon-512.png"
    };

    /* A shop with one bar of signal can hold a request open far longer than anyone waits for an
       app, so the packed page opens the app instead once these run out. */
    private static final int CONNECT_TIMEOUT_MS = 4000;
    private static final int READ_TIMEOUT_MS = 6000;

    private static final int REQUEST_NOTIFICATIONS = 1;

    /* ---------- the sign-in ---------- */
    /* Google will not show its sign-in screen inside a WebView: it reads the wrapper as an unsafe
       browser and stops, which is why the Google button inside the app never worked. The page asks
       the wrapper for the phone's own browser instead, and the browser comes back on this app's own
       address. What crosses back is the one-time code, which is useless without the verifier the
       page kept: that never leaves the app. */
    private static final String HANDOFF_SCHEME = "eg.matrix.shiftinventory";
    private static final String HANDOFF_HOST = "auth";
    /* The page's marker for "I am inside the wrapper". It is how the page knows to ask for the
       browser at all, so it has to be in the user agent before the page loads. */
    private static final String UA_MARK = " ShiftInventoryApp/2";

    private static final String PREFS = "shift-inventory";
    private static final String PREF_SESSION = "session";
    private static final String PREF_CODE_URL = "signin-code-url";
    /* When the answer above arrived. A code is good for minutes, not hours: one this old is dead,
       and opening it forever would leave the app stuck instead of asking the browser again. */
    private static final String PREF_CODE_AT = "signin-code-at";
    private static final String PREF_WAITING = "signin-waiting-at";
    private static final String PREF_TRIED = "signin-handoff-tried";

    /* A sign-in left half-done deserves one more try, not a permanent state: after this the app
       opens normally and the button is there to press again. */
    private static final long WAITING_MS = 30L * 60L * 1000L;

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
    private SharedPreferences prefs;
    /* Set once the site has failed to answer in this run: the rest of the page's files then come
       from the APK straight away instead of waiting out a timeout each. */
    private volatile boolean networkDown;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        askForNotifications();

        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setUserAgentString(web.getSettings().getUserAgentString() + UA_MARK);
        /* The page drives the browser and keeps the session the wrapper is holding; both are the
           app's own plumbing, not a general bridge to the phone. */
        web.addJavascriptInterface(new Bridge(), "ShiftAppBridge");
        web.setWebViewClient(new SiteClient());

        String fromLink = handoffUrl(getIntent());
        /* The answer came back once and the page never took it: open the page again with the same
           code, so he is signed in when he reopens the app. A code that has gone stale is dropped
           first, and the browser is asked once for a fresh one instead. The check covers a code
           that arrives through the app's own link as well: Android restores that link when it
           reopens the app, and a restored link is not a fresh answer. */
        if (pendingIsStale()) {
            dropStaleCode();
            fromLink = null;
        }
        String target = fromLink;
        if (target == null) {
            String pending = prefs.getString(PREF_CODE_URL, "");
            target = pending.length() > 0 ? pending : START_URL;
        }
        web.loadUrl(target);
        setContentView(web);

        if (START_URL.equals(target)) retryHandoff();
    }

    /* The app's own data changes while the user is in it, and a notification can only be honest
       about numbers the wrapper has actually read, so the snapshot is refreshed on both edges. */
    @Override
    protected void onPause() {
        captureSnapshot();
        super.onPause();
    }

    /* The wait for a fresh answer is picked up every time the app comes back to the foreground,
       not only on a cold start: pressing Home and reopening used to leave the dead code behind. */
    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) retryHandoff();
    }

    /* The browser comes back while the app is still in memory. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String url = handoffUrl(intent);
        if (url != null && web != null) web.loadUrl(url);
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

    /* ---------- the sign-in, wrapper side ---------- */

    /* The address the app is opened on when the browser has an answer for it, turned into the page
       address that takes it: the code goes back in the query, the emailed session in the fragment,
       both of which the page already knows how to read. Null when the app was opened normally. */
    private String handoffUrl(Intent intent) {
        if (intent == null || intent.getData() == null) return null;
        Uri data = intent.getData();
        if (!HANDOFF_SCHEME.equals(data.getScheme())) return null;
        if (!HANDOFF_HOST.equals(data.getHost())) return null;
        String url = null;
        String code = data.getQueryParameter("code");
        if (code != null && code.length() > 0) {
            url = START_URL + "?code=" + Uri.encode(code);
        } else {
            String fragment = data.getFragment();
            if (fragment != null && fragment.contains("access_token=")) {
                url = START_URL + "#" + fragment;
            }
        }
        if (url != null) {
            /* Kept until the page has actually taken it, so a hand-off that arrives while the app
               is closing is not lost. Its arrival time is kept with it, so an answer that the page
               could not use is not reopened forever. */
            prefs.edit()
                    .putString(PREF_CODE_URL, url)
                    .putLong(
                            PREF_CODE_AT,
                            PendingCode.arrivalFor(
                                    url,
                                    prefs.getString(PREF_CODE_URL, ""),
                                    prefs.getLong(PREF_CODE_AT, 0L),
                                    System.currentTimeMillis()))
                    .remove(PREF_WAITING)
                    .remove(PREF_TRIED)
                    .apply();
        }
        return url;
    }

    /* Whether the answer the wrapper is holding has aged out. A missing arrival time counts as
       stale: it is the state an older version of the app left behind. */
    private boolean pendingIsStale() {
        return PendingCode.isStale(
                prefs.getString(PREF_CODE_URL, "").length() > 0,
                prefs.getLong(PREF_CODE_AT, 0L),
                System.currentTimeMillis());
    }

    /* Throw the dead answer away and ask the browser for a fresh one on this open, exactly as if he
       had just started the sign-in and gone to the browser. */
    private void dropStaleCode() {
        prefs.edit()
                .remove(PREF_CODE_URL)
                .remove(PREF_CODE_AT)
                .putLong(PREF_WAITING, System.currentTimeMillis())
                .remove(PREF_TRIED)
                .apply();
    }

    /* He started a sign-in, went to the browser and nothing came back. On the next open the browser
       is asked once for the session it is holding: the page there still has the code, so it comes
       back without another Google round. */
    private void retryHandoff() {
        long at = prefs.getLong(PREF_WAITING, 0L);
        boolean tried = prefs.getBoolean(PREF_TRIED, false);
        if (PendingCode.shouldRetry(at, System.currentTimeMillis(), tried, WAITING_MS)) {
            prefs.edit().putBoolean(PREF_TRIED, true).apply();
            openInBrowser(START_URL + "?handoff=1");
            return;
        }
        /* A wait that has run out is forgotten, so a later failure starts a new one. */
        if (at != 0L && System.currentTimeMillis() - at > WAITING_MS) {
            prefs.edit().remove(PREF_WAITING).remove(PREF_TRIED).apply();
        }
    }

    private void openInBrowser(String url) {
        prefs.edit().putLong(PREF_WAITING, System.currentTimeMillis()).apply();
        Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        view.addCategory(Intent.CATEGORY_BROWSABLE);
        view.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(view);
        } catch (ActivityNotFoundException e) {
            /* No browser on the phone: the WebView is the only place left, so try the page there. */
            if (web != null) web.loadUrl(url);
        }
    }

    /* What the page can call. Small on purpose: open a sign-in, and keep the session it produced. */
    public class Bridge {

        @JavascriptInterface
        public void openAuth(final String url) {
            runOnUiThread(
                    new Runnable() {
                        @Override
                        public void run() {
                            prefs.edit().remove(PREF_TRIED).apply();
                            openInBrowser(url);
                        }
                    });
        }

        @JavascriptInterface
        public void saveSession(String json) {
            prefs.edit()
                    .putString(PREF_SESSION, json)
                    .remove(PREF_CODE_URL)
                    .remove(PREF_CODE_AT)
                    .remove(PREF_WAITING)
                    .remove(PREF_TRIED)
                    .apply();
        }

        /* The page took the code and the exchange was refused: the code is dead, so the wrapper must
           not open it again. It is dropped, and the next open asks the browser once for another. */
        @JavascriptInterface
        public void handoffFailed() {
            prefs.edit()
                    .remove(PREF_CODE_URL)
                    .remove(PREF_CODE_AT)
                    .putLong(PREF_WAITING, System.currentTimeMillis())
                    .remove(PREF_TRIED)
                    .apply();
        }

        @JavascriptInterface
        public void clearSession() {
            prefs.edit()
                    .remove(PREF_SESSION)
                    .remove(PREF_CODE_URL)
                    .remove(PREF_CODE_AT)
                    .remove(PREF_WAITING)
                    .remove(PREF_TRIED)
                    .apply();
        }

        @JavascriptInterface
        public String restore() {
            return prefs.getString(PREF_SESSION, "");
        }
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
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            /* A page still trying to open the sign-in inside the wrapper (an older copy of the page,
               or a browser that ignored the bridge): the phone's browser has to take it. */
            if (url.contains("/auth/v1/authorize")) {
                openInBrowser(url);
                return true;
            }
            return false;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            if (!url.startsWith(SITE_ROOT)) return null;
            if (request.isForMainFrame()) networkDown = false;
            String name = packedName(url);
            if (networkDown && name != null) return packed(name);
            WebResourceResponse live = live(url);
            if (live != null) return live;
            networkDown = true;
            return packed(name);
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

    /* The file's name inside the APK, for an address of the site: the page itself, one of the
       scripts and pictures packed next to it, or null for anything else (a guide page, the PDF),
       which the WebView loads normally. */
    private static String packedName(String url) {
        String path = url;
        int cut = path.indexOf('?');
        if (cut >= 0) path = path.substring(0, cut);
        cut = path.indexOf('#');
        if (cut >= 0) path = path.substring(0, cut);
        if (!path.startsWith(SITE_ROOT)) return null;
        path = path.substring(SITE_ROOT.length());
        while (path.startsWith("/")) path = path.substring(1);
        if (path.length() == 0 || PACKED_PAGE.equals(path)) return PACKED_PAGE;
        for (String name : PACKED_FILES) {
            if (name.equals(path)) return name;
        }
        return null;
    }

    private static String mimeOf(String name) {
        if (name.endsWith(".html")) return "text/html";
        if (name.endsWith(".js")) return "application/javascript";
        if (name.endsWith(".webmanifest")) return "application/manifest+json";
        if (name.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    /* The copy packed in the APK. Null only if it is missing, which would leave the WebView to show
       its own error page. */
    private WebResourceResponse packed(String name) {
        if (name == null) return null;
        try {
            InputStream page = getAssets().open(name);
            return new WebResourceResponse(mimeOf(name), "utf-8", 200, "OK", headers(), page);
        } catch (IOException e) {
            return null;
        }
    }
}
