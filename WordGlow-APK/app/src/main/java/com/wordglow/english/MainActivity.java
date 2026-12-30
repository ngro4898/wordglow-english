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
    private boolean ttsWarned = false;
    private String pendingText = null;
    private float pendingRate = 0.85f;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(0xFF4A90E2);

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
                    if (status == TextToSpeech.SUCCESS && tts != null) {
                        int r = tts.setLanguage(Locale.US);
                        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                            r = tts.setLanguage(Locale.ENGLISH);
                        }
                        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                            ttsReady = false;
                            try { tts.shutdown(); } catch (Exception ignored) {}
                            tts = null;
                            warnTTS("未检测到英文语音包，请到「设置 - 文字转语音」下载英语语音");
                        } else {
                            ttsReady = true;
                            if (pendingText != null) {
                                String t = pendingText;
                                float rate = pendingRate;
                                pendingText = null;
                                doSpeak(t, rate);
                            }
                        }
                    } else {
                        ttsReady = false;
                        try { if (tts != null) tts.shutdown(); } catch (Exception ignored) {}
                        tts = null;
                        warnTTS("语音引擎初始化失败，请检查系统「文字转语音」设置");
                    }
                }
            });
        } catch (Exception e) {
            tts = null;
            ttsReady = false;
            warnTTS("当前设备无法启动语音朗读");
        }
    }

    private void warnTTS(final String msg) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (!ttsWarned) {
                    ttsWarned = true;
                    Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show();
                }
                String t = pendingText;
                float rate = pendingRate;
                pendingText = null;
                if (t != null) fallbackSpeak(t, rate);
            }
        });
    }

    private void fallbackSpeak(final String text, final float rate) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    String js = "window.__wgFallbackSpeak && window.__wgFallbackSpeak("
                            + org.json.JSONObject.quote(text) + "," + rate + ")";
                    web.evaluateJavascript(js, null);
                } catch (Exception ignored) {
                }
            }
        });
    }

    private void doSpeak(final String text, final float rate) {
        if (tts == null || !ttsReady) {
            fallbackSpeak(text, rate);
            return;
        }
        try {
            float r = Math.max(0.4f, Math.min(1.3f, rate));
            tts.setSpeechRate(r);
            tts.setPitch(1.0f);
            String id = UUID.randomUUID().toString();
            android.os.Bundle b = new android.os.Bundle();
            b.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, id);
            int res = tts.speak(text, TextToSpeech.QUEUE_FLUSH, b, id);
            if (res != TextToSpeech.SUCCESS) {
                fallbackSpeak(text, r);
            }
        } catch (Exception e) {
            fallbackSpeak(text, rate);
        }
    }

    private class Bridge {
        @JavascriptInterface
        public void speak(final String text, final double rate) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    float r = (float) (Double.isNaN(rate) ? 0.85 : rate);
                    if (ttsReady) {
                        doSpeak(text, r);
                    } else {
                        pendingText = text;
                        pendingRate = r;
                        fallbackSpeak(text, r);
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
        public void openTtsSettings() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        android.content.Intent i = new android.content.Intent("com.android.settings.TTS_SETTINGS");
                        i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(i);
                    } catch (Exception e) {
                        try {
                            android.content.Intent i = new android.content.Intent(android.provider.Settings.ACTION_SETTINGS);
                            Toast.makeText(MainActivity.this, "请在系统设置中打开「文字转语音」下载英语语音", Toast.LENGTH_LONG).show();
                            startActivity(i);
                        } catch (Exception ignored) {
                        }
                    }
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
