package io.github.iampeter.jamming;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // The coach's voice: Gemini Nano on the phone (CoachPlugin.java)
        registerPlugin(CoachPlugin.class);
        super.onCreate(savedInstanceState);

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
