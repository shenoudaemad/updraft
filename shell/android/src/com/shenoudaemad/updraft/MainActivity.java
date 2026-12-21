package com.shenoudaemad.updraft;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.View;
import android.view.Window;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.JavascriptInterface;
import android.widget.FrameLayout;

import java.util.ArrayList;
import java.util.Locale;

/**
 * Updraft for Android.
 *
 * The whole interface is the shared ui/ + core/ folder, loaded from assets.
 * This class only gives it a window, a voice and a bridge to the device.
 */
public class MainActivity extends Activity {

    private WebView web;
    private SpeechRecognizer recognizer;
    private Bridge bridge;
    private static final int MIC_PERMISSION = 41;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        web.setWebViewClient(new WebViewClient());
        web.setBackgroundColor(0xFF0D1117);

        bridge = new Bridge(this, web);
        web.addJavascriptInterface(bridge, "UpdraftNative");

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF0D1117);
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        web.loadUrl("file:///android_asset/index.html");

        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC_PERMISSION);
        }
        if (android.os.Build.VERSION.SDK_INT >= 21) {
            getWindow().setStatusBarColor(0xFF0D1117);
            getWindow().setNavigationBarColor(0xFF0D1117);
        }
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(true);
        }
        hideSystemBars();
    }

    private void hideSystemBars() {
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    /** Called by the bridge when the mic button is tapped. */
    void startVoice(final String lang) {
        runOnUiThread(() -> {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                sendVoice("", false, "no permission");
                return;
            }
            // On-device recognition only: nothing about the voice leaves the
            // phone. If the phone has no on-device recogniser, say so instead
            // of quietly falling back to a cloud service.
            if (android.os.Build.VERSION.SDK_INT < 31) {
                sendVoice("", true, "needs Android 12");
                return;
            }
            if (recognizer != null) {
                recognizer.destroy();
            }
            try {
                recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
            } catch (Exception e) {
                sendVoice("", true, "no on-device recognizer");
                return;
            }
            final Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ar".equals(lang) ? "ar-EG" : "en-US");
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);

            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onError(int error) { sendVoice("", false, "error " + error); }
                @Override public void onEvent(int eventType, Bundle params) {}
                @Override public void onPartialResults(Bundle partial) {
                    ArrayList<String> r = partial.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (r != null && !r.isEmpty()) sendVoice(r.get(0), false, null);
                }
                @Override public void onResults(Bundle results) {
                    ArrayList<String> r = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    sendVoice(r != null && !r.isEmpty() ? r.get(0) : "", true, null);
                }
            });
            recognizer.startListening(intent);
        });
    }

    private void sendVoice(String text, boolean isFinal, String error) {
        final String js = "window.onUpdraftVoice && window.onUpdraftVoice("
                + quote(text) + "," + (isFinal ? "true" : "false") + ");";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
        if (error != null) {
            runOnUiThread(() -> web.evaluateJavascript(
                    "window.onUpdraftVoice && window.onUpdraftVoice('', true);", null));
        }
    }

    private static String quote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 0x20) b.append(' ');
            else b.append(c);
        }
        return b.append('"').toString();
    }

    @Override
    protected void onDestroy() {
        if (recognizer != null) recognizer.destroy();
        super.onDestroy();
    }
}
