package eg.matrix.shiftinventory;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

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
 */
public class MainActivity extends Activity {

    private static final String START_URL = "https://matrix135790.github.io/shift-inventory/";
    private static final String SITE_ROOT = "https://matrix135790.github.io/shift-inventory";
    private static final String PACKED_PAGE = "index.html";

    /* A shop with one bar of signal can hold a request open far longer than anyone waits for an
       app, so the packed page opens the app instead once these run out. */
    private static final int CONNECT_TIMEOUT_MS = 4000;
    private static final int READ_TIMEOUT_MS = 6000;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new SiteClient());
        web.loadUrl(START_URL);

        setContentView(web);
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
