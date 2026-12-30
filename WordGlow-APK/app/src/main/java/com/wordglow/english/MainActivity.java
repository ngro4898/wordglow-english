package com.wordglow.english;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.tts.TextToSpeech;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.util.Locale;
import java.util.UUID;

public class MainActivity extends Activity {
    private WebView web;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private String pendingText = null;
    private float pendingRate = 0.85f;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(0xFF4A90E2);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);

        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setUserAgentString(s.getUserAgentString() + " WordGlow/1.0");

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return true;
            }
        });
        web.loadUrl("file:///android_asset/index.html");
        initTTS();
    }

    private void initTTS() {
        if (tts != null) return;
        try {
            tts = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
                @Override
                public void onInit(int status) {
                    if (status == TextToSpeech.SUCCESS) {
                        int r = tts.setLanguage(Locale.US);
                        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                            tts.setLanguage(Locale.ENGLISH);
                            new Bridge().toast("未检测到英文语音包，可在手机「设置 - 文字转语音」中下载英语语音");
                        }
                        ttsReady = true;
                        if (pendingText != null) {
                            String t = pendingText;
                            float rate = pendingRate;
                            pendingText = null;
                            doSpeak(t, rate);
                        }
                    }
                }
            });
        } catch (Exception e) {
            ttsReady = false;
        }
    }

    private void doSpeak(final String text, final float rate) {
        if (tts == null || !ttsReady) return;
        try {
            tts.setSpeechRate(Math.max(0.5f, Math.min(1.3f, rate)));
            tts.setPitch(1.0f);
            String id = UUID.randomUUID().toString();
            android.os.Bundle b = new android.os.Bundle();
            b.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, id);
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, b, id);
        } catch (Exception e) {
        }
    }

    private class Bridge {
        @JavascriptInterface
        public void speak(final String text, final double rate) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (ttsReady) {
                        doSpeak(text, (float) rate);
                    } else {
                        pendingText = text;
                        pendingRate = (float) rate;
                        initTTS();
                    }
                }
            });
        }

        @JavascriptInterface
        public void vibrate(final int ms) {
            try {
                Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null && v.hasVibrator()) {
                    if (android.os.Build.VERSION.SDK_INT >= 26) {
                        v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
                    } else {
                        v.vibrate(ms);
                    }
                }
            } catch (Exception e) {
            }
        }

        @JavascriptInterface
        public void saveData(String key, String value) {
            getSharedPreferences("wg_data", MODE_PRIVATE).edit().putString(key, value).apply();
        }

        @JavascriptInterface
        public String loadData(String key) {
            return getSharedPreferences("wg_data", MODE_PRIVATE).getString(key, "");
        }

        @JavascriptInterface
        public void toast(final String msg) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    finish();
                }
            });
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("onBackPressed()", null);
    }

    @Override
    protected void onDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
        }
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
