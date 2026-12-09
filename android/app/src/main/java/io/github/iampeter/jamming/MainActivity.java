package io.github.iampeter.jamming;

import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // The coach's voice: Gemini Nano on the phone (CoachPlugin.java)
        registerPlugin(CoachPlugin.class);
        // Dark or light icons in the system bars, to match the page (ThemePlugin.java)
        registerPlugin(ThemePlugin.class);
        super.onCreate(savedInstanceState);

        // Both hands are on the guitar: the screen must not dim or lock while the
        // app is open. The flag only applies while this activity is in front, so
        // the phone sleeps normally once the app is in the background.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // The web app keeps its pages in the browser history (Settings on top of a
        // section, every section on top of Jam). Back steps through that history;
        // on Jam it sends the app to the background, like other Android apps.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge().getWebView();
                if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    moveTaskToBack(true);
                }
            }
        });
    }
}
