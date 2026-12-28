package com.mirva.rawi;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;

@CapacitorPlugin(name = "RawiTts")
public class RawiTtsPlugin extends Plugin implements TextToSpeech.OnInitListener {
    private static final String TAG = "RawiTtsPlugin";

    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private final List<Runnable> pendingInitActions = new ArrayList<>();
    private final AtomicReference<String> activeUtteranceId = new AtomicReference<>(null);

    @Override
    public void load() {
        super.load();
        initTtsIfNeeded();
    }

    private synchronized void initTtsIfNeeded() {
        if (tts != null) return;
        try {
            tts = new TextToSpeech(getContext().getApplicationContext(), this);
        } catch (Exception e) {
            Log.e(TAG, "Failed to initialize TextToSpeech", e);
            ttsReady = false;
        }
    }

    @Override
    public void onInit(int status) {
        if (status == TextToSpeech.SUCCESS && tts != null) {
            ttsReady = true;
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {
                    if (utteranceId == null || !utteranceId.equals(activeUtteranceId.get())) {
                        return;
                    }
                    JSObject payload = new JSObject();
                    payload.put("utteranceId", utteranceId);
                    notifyListeners("ttsStart", payload);
                }

                @Override
                public void onRangeStart(String utteranceId, int start, int end, int frame) {
                    if (utteranceId == null || !utteranceId.equals(activeUtteranceId.get())) {
                        return;
                    }
                    JSObject payload = new JSObject();
                    payload.put("utteranceId", utteranceId);
                    payload.put("start", start);
                    payload.put("end", end);
                    notifyListeners("ttsRange", payload);
                }

                @Override
                public void onDone(String utteranceId) {
                    if (utteranceId == null || !utteranceId.equals(activeUtteranceId.get())) {
                        return;
                    }
                    activeUtteranceId.compareAndSet(utteranceId, null);
                    JSObject payload = new JSObject();
                    payload.put("utteranceId", utteranceId);
                    notifyListeners("ttsDone", payload);
                }

                @Override
                @Deprecated
                public void onError(String utteranceId) {
                    emitError(utteranceId, TextToSpeech.ERROR);
                }

                @Override
                public void onError(String utteranceId, int errorCode) {
                    emitError(utteranceId, errorCode);
                }

                @Override
                public void onStop(String utteranceId, boolean interrupted) {
                    if (utteranceId != null && utteranceId.equals(activeUtteranceId.get())) {
                        activeUtteranceId.compareAndSet(utteranceId, null);
                    }
                }
            });
        } else {
            ttsReady = false;
            Log.w(TAG, "TextToSpeech init failed with status: " + status);
        }

        List<Runnable> actions;
        synchronized (pendingInitActions) {
            actions = new ArrayList<>(pendingInitActions);
            pendingInitActions.clear();
        }
        for (Runnable r : actions) {
            r.run();
        }
    }

    private void emitError(String utteranceId, int code) {
        if (utteranceId == null || !utteranceId.equals(activeUtteranceId.get())) {
            return;
        }
        activeUtteranceId.compareAndSet(utteranceId, null);
        JSObject payload = new JSObject();
        payload.put("utteranceId", utteranceId);
        payload.put("code", code);
        notifyListeners("ttsError", payload);
    }

    private void runWhenReady(Runnable action) {
        initTtsIfNeeded();
        if (ttsReady && tts != null) {
            action.run();
            return;
        }
        synchronized (pendingInitActions) {
            pendingInitActions.add(action);
        }
    }

    @PluginMethod
    public void getVoices(PluginCall call) {
        runWhenReady(() -> {
            JSObject result = new JSObject();
            JSArray voicesArray = new JSArray();

            if (tts != null) {
                try {
                    Set<Voice> voices = tts.getVoices();
                    if (voices != null) {
                        for (Voice v : voices) {
                            JSObject obj = new JSObject();
                            obj.put("name", v.getName());
                            Locale loc = v.getLocale();
                            String localeTag = loc != null
                                ? (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP
                                    ? loc.toLanguageTag()
                                    : loc.toString())
                                : "";
                            obj.put("locale", localeTag);
                            obj.put("isNetworkConnectionRequired", v.isNetworkConnectionRequired());
                            obj.put("quality", v.getQuality());
                            voicesArray.put(obj);
                        }
                    }
                } catch (Exception e) {
                    Log.w(TAG, "Failed to enumerate TTS voices", e);
                }
            }

            result.put("voices", voicesArray);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void speak(PluginCall call) {
        final String utteranceId = call.getString("utteranceId", "");
        final String text = call.getString("text", "");
        final float rate = call.getFloat("rate", 1.0f);
        final float pitch = call.getFloat("pitch", 1.0f);
        final String voiceName = call.getString("voiceName", null);
        final String lang = call.getString("lang", "ar");

        if (utteranceId == null || utteranceId.isEmpty() || text == null || text.trim().isEmpty()) {
            call.reject("Missing utteranceId or text.");
            return;
        }

        runWhenReady(() -> {
            if (tts == null || !ttsReady) {
                call.reject("Android TextToSpeech engine is not available.");
                return;
            }

            try {
                // Stop previous speech cleanly and update active token
                activeUtteranceId.set(utteranceId);
                tts.stop();

                float clampedRate = Math.max(0.6f, Math.min(2.0f, rate));
                float clampedPitch = Math.max(0.75f, Math.min(1.3f, pitch));
                tts.setSpeechRate(clampedRate);
                tts.setPitch(clampedPitch);

                boolean voiceSelected = false;
                if (voiceName != null && !voiceName.isEmpty()) {
                    Set<Voice> installed = tts.getVoices();
                    if (installed != null) {
                        for (Voice v : installed) {
                            if (voiceName.equals(v.getName())) {
                                tts.setVoice(v);
                                voiceSelected = true;
                                break;
                            }
                        }
                    }
                }

                if (!voiceSelected) {
                    boolean wantArabic = lang == null || lang.toLowerCase(Locale.ROOT).startsWith("ar");
                    Voice bestVoice = findBestVoiceForLang(wantArabic ? "ar" : "en");
                    if (bestVoice != null) {
                        tts.setVoice(bestVoice);
                    } else {
                        Locale fallbackLocale = wantArabic ? new Locale("ar", "SA") : Locale.US;
                        int res = tts.setLanguage(fallbackLocale);
                        if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                            activeUtteranceId.compareAndSet(utteranceId, null);
                            call.reject("Requested language voice is not installed: " + fallbackLocale.toLanguageTag());
                            return;
                        }
                    }
                }

                Bundle params = new Bundle();
                params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, utteranceId);
                int speakResult = tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
                if (speakResult == TextToSpeech.ERROR) {
                    activeUtteranceId.compareAndSet(utteranceId, null);
                    call.reject("TextToSpeech speak() failed.");
                    return;
                }

                call.resolve();
            } catch (Exception e) {
                activeUtteranceId.compareAndSet(utteranceId, null);
                call.reject("Exception while speaking: " + e.getMessage());
            }
        });
    }

    private Voice findBestVoiceForLang(String langPrefix) {
        if (tts == null) return null;
        Set<Voice> voices = tts.getVoices();
        if (voices == null || voices.isEmpty()) return null;

        Voice best = null;
        int bestScore = Integer.MIN_VALUE;

        for (Voice v : voices) {
            Locale loc = v.getLocale();
            if (loc == null) continue;
            String tag = loc.toLanguageTag().toLowerCase(Locale.ROOT);
            if (!tag.startsWith(langPrefix)) continue;

            int score = v.getQuality();
            // Strongly prefer offline-ready voices so RAWI works reliably without internet
            if (!v.isNetworkConnectionRequired()) {
                score += 1000;
            }
            if ("ar".equals(langPrefix) && (tag.startsWith("ar-sa") || tag.startsWith("ar-eg") || tag.startsWith("ar-ae"))) {
                score += 100;
            } else if ("en".equals(langPrefix) && (tag.startsWith("en-us") || tag.startsWith("en-gb"))) {
                score += 100;
            }

            if (score > bestScore) {
                bestScore = score;
                best = v;
            }
        }
        return best;
    }

    @PluginMethod
    public void stop(PluginCall call) {
        activeUtteranceId.set(null);
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception e) {
                Log.w(TAG, "Error stopping TTS", e);
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void openSystemTtsSettings(PluginCall call) {
        try {
            Intent intent = new Intent("com.android.settings.TTS_SETTINGS");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception primaryError) {
            try {
                Intent fallback = new Intent(android.provider.Settings.ACTION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                call.resolve();
            } catch (Exception fallbackError) {
                call.reject("Unable to open system TTS settings: " + fallbackError.getMessage());
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        activeUtteranceId.set(null);
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception e) {
                Log.w(TAG, "Error shutting down TTS", e);
            }
            tts = null;
        }
        ttsReady = false;
        super.handleOnDestroy();
    }
}
