package io.github.iampeter.jamming;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.mlkit.genai.common.DownloadCallback;
import com.google.mlkit.genai.common.FeatureStatus;
import com.google.mlkit.genai.common.GenAiException;
import com.google.mlkit.genai.prompt.GenerateContentRequest;
import com.google.mlkit.genai.prompt.GenerateContentResponse;
import com.google.mlkit.genai.prompt.Generation;
import com.google.mlkit.genai.prompt.TextPart;
import com.google.mlkit.genai.prompt.java.GenerativeModelFutures;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

/**
 * The coach's voice: Gemini Nano on the phone, through ML Kit's Prompt API.
 * Runs entirely on the device (Android's AICore) – nothing is sent anywhere.
 * The web app calls it as the "Coach" plugin: status, download, warmup, generate.
 */
@CapacitorPlugin(name = "Coach")
public class CoachPlugin extends Plugin {

    private GenerativeModelFutures model;
    // The futures are waited on here, never on the main thread
    private final Executor worker = Executors.newSingleThreadExecutor();

    private GenerativeModelFutures model() {
        if (model == null) model = GenerativeModelFutures.from(Generation.INSTANCE.getClient());
        return model;
    }

    /** Resolves { status: "available" | "downloadable" | "downloading" | "unavailable", model?: name }. */
    @PluginMethod
    public void status(PluginCall call) {
        worker.execute(() -> {
            JSObject out = new JSObject();
            try {
                int s = model().checkStatus().get();
                out.put("status", s == FeatureStatus.AVAILABLE ? "available"
                        : s == FeatureStatus.DOWNLOADABLE ? "downloadable"
                        : s == FeatureStatus.DOWNLOADING ? "downloading" : "unavailable");
                if (s == FeatureStatus.AVAILABLE) {
                    try { out.put("model", model().getBaseModelName().get()); } catch (Exception ignored) { }
                }
            } catch (Throwable t) {
                // No AICore, an unsupported phone, or an unlocked bootloader
                out.put("status", "unavailable");
                out.put("reason", reason(t));
            }
            call.resolve(out);
        });
    }

    /** Downloads Gemini Nano if the phone offers it; sends "downloadProgress" events { total } / { done }. */
    @PluginMethod
    public void download(PluginCall call) {
        try {
            model().download(new DownloadCallback() {
                @Override public void onDownloadStarted(long total) { send("total", total); }
                @Override public void onDownloadProgress(long done) { send("done", done); }
                @Override public void onDownloadCompleted() { call.resolve(); }
                @Override public void onDownloadFailed(GenAiException e) { call.reject(e.getMessage(), String.valueOf(e.getErrorCode())); }
            });
        } catch (Throwable t) {
            call.reject(reason(t));
        }
    }

    private void send(String key, long value) {
        JSObject d = new JSObject();
        d.put(key, value);
        notifyListeners("downloadProgress", d);
    }

    /** Loads the model into memory, so the first answer comes quicker. */
    @PluginMethod
    public void warmup(PluginCall call) {
        whenDone(model().warmup(), call, v -> call.resolve());
    }

    /** { prompt, temperature?, maxTokens? } → resolves { text }. */
    @PluginMethod
    public void generate(PluginCall call) {
        String prompt = call.getString("prompt");
        if (prompt == null || prompt.isEmpty()) { call.reject("No prompt"); return; }
        GenerateContentRequest.Builder b = new GenerateContentRequest.Builder(new TextPart(prompt));
        b.setTemperature(call.getFloat("temperature", 0.3f));
        b.setTopK(call.getInt("topK", 16));
        b.setMaxOutputTokens(call.getInt("maxTokens", 90));
        ListenableFuture<GenerateContentResponse> f;
        try { f = model().generateContent(b.build()); } catch (Throwable t) { call.reject(reason(t)); return; }
        whenDone(f, call, r -> {
            JSObject out = new JSObject();
            out.put("text", r.getCandidates().isEmpty() ? "" : r.getCandidates().get(0).getText());
            call.resolve(out);
        });
    }

    private interface Then<T> { void run(T value); }

    private <T> void whenDone(ListenableFuture<T> f, PluginCall call, Then<T> then) {
        f.addListener(() -> {
            try {
                then.run(f.get());
            } catch (ExecutionException e) {
                Throwable c = e.getCause();
                if (c instanceof GenAiException) call.reject(c.getMessage(), String.valueOf(((GenAiException) c).getErrorCode()));
                else call.reject(reason(c));
            } catch (Throwable t) {
                call.reject(reason(t));
            }
        }, worker);
    }

    private static String reason(Throwable t) {
        if (t == null) return "unknown";
        return t.getClass().getSimpleName() + (t.getMessage() != null ? ": " + t.getMessage() : "");
    }
}
