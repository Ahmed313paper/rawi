package com.mirva.rawi;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Capacitor bridge for optional offline neural TTS (Sherpa-ONNX / Piper).
 *
 * Intentionally does NOT bundle large .onnx models or fake silent synthesis.
 * Checks at runtime whether the Sherpa-ONNX Android AAR is linked; when absent,
 * reports `available: false` and `neural_unavailable` so RAWI falls back cleanly
 * to native Android `TextToSpeech` (RawiTtsPlugin).
 */
@CapacitorPlugin(name = "NeuralTts")
public class NeuralTtsPlugin extends Plugin {
    private static final String SHERPA_CLASS = "com.k2fsa.sherpa.onnx.OfflineTts";
    private static final String REQUIRED_ARTIFACT =
        "sherpa-onnx-android-<version>.aar (arm64-v8a / armeabi-v7a) placed in android/app/libs/ + implementation files('libs/...') in android/app/build.gradle";

    private boolean isSherpaRuntimePresent() {
        try {
            Class.forName(SHERPA_CLASS);
            return true;
        } catch (ClassNotFoundException e) {
            return false;
        }
    }

    private String getPrimaryAbi() {
        if (Build.SUPPORTED_ABIS != null && Build.SUPPORTED_ABIS.length > 0) {
            return Build.SUPPORTED_ABIS[0];
        }
        return Build.CPU_ABI != null ? Build.CPU_ABI : "unknown";
    }

    private long getTotalRamMb() {
        try {
            ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
            if (am != null) {
                ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
                am.getMemoryInfo(info);
                return info.totalMem / (1024L * 1024L);
            }
        } catch (Exception ignored) {
            // ignore
        }
        return 0L;
    }

    @PluginMethod
    public void getRuntimeInfo(PluginCall call) {
        boolean available = isSherpaRuntimePresent();
        JSObject result = new JSObject();
        result.put("available", available);
        result.put("abi", getPrimaryAbi());
        result.put("ramMb", getTotalRamMb());
        if (!available) {
            result.put("reason", "حزمة Sherpa-ONNX الأصلية غير مضمّنة في هذه النسخة. سيعمل التطبيق بسلاسة عبر صوت الجهاز مع بقاء مدير الحزم جاهزاً.");
            result.put("requiredArtifact", REQUIRED_ARTIFACT);
        }
        call.resolve(result);
    }

    @PluginMethod
    public void synthesizeAndPlay(PluginCall call) {
        if (!isSherpaRuntimePresent()) {
            JSObject result = new JSObject();
            result.put("ok", false);
            result.put("reason", "neural_unavailable");
            result.put("error", "حزمة Sherpa-ONNX الأصلية غير مضمّنة في هذه النسخة.");
            call.resolve(result);
            return;
        }
        JSObject result = new JSObject();
        result.put("ok", false);
        result.put("reason", "neural_unavailable");
        result.put("error", "لم يتم ربط محرّك الصوت العصبي بعد.");
        call.resolve(result);
    }

    @PluginMethod
    public void pause(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void resume(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        call.resolve();
    }
}
