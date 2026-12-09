package io.github.iampeter.jamming;

import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The app draws under the status and navigation bars, so their icons must
 * contrast with the page: dark icons on the light theme, light icons on the
 * dark one. The web app says which theme is showing.
 */
@CapacitorPlugin(name = "Theme")
public class ThemePlugin extends Plugin {

    /** { light: boolean } – true = the page is light, so the bar icons turn dark. */
    @PluginMethod
    public void set(PluginCall call) {
        boolean light = Boolean.TRUE.equals(call.getBoolean("light", false));
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
            bars.setAppearanceLightStatusBars(light);
            bars.setAppearanceLightNavigationBars(light);
            call.resolve();
        });
    }
}
