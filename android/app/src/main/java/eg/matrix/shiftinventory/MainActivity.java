package eg.matrix.shiftinventory;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * The Play build wraps the site instead of shipping a second copy of it: the app is one page served
 * from GitHub Pages, and the service worker there already keeps it working offline.
 */
public class MainActivity extends Activity {

    private static final String START_URL = "https://matrix135790.github.io/shift-inventory/";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient());
        web.loadUrl(START_URL);

        setContentView(web);
    }
}
