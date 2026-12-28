package com.mirva.rawi;

import android.content.Intent;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "RawiMedia")
public class RawiMediaPlugin extends Plugin {
    @Override
    public void load() {
        super.load();
        RawiMediaService.setActionCallback(action -> {
            JSObject payload = new JSObject();
            payload.put("action", action);
            notifyListeners("mediaAction", payload);
        });
    }

    @PluginMethod
    public void updateState(PluginCall call) {
        String title = call.getString("title", "راوي");
        String subtitle = call.getString("subtitle", "");
        boolean isPlaying = call.getBoolean("isPlaying", false);

        Intent intent = new Intent(getContext(), RawiMediaService.class);
        intent.setAction(RawiMediaService.ACTION_UPDATE);
        intent.putExtra(RawiMediaService.EXTRA_TITLE, title);
        intent.putExtra(RawiMediaService.EXTRA_SUBTITLE, subtitle);
        intent.putExtra(RawiMediaService.EXTRA_IS_PLAYING, isPlaying);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Unable to start RawiMediaService: " + e.getMessage());
        }
    }

    @PluginMethod
    public void dismiss(PluginCall call) {
        try {
            Intent intent = new Intent(getContext(), RawiMediaService.class);
            getContext().stopService(intent);
            call.resolve();
        } catch (Exception e) {
            call.resolve();
        }
    }

    @Override
    protected void handleOnDestroy() {
        RawiMediaService.setActionCallback(null);
        super.handleOnDestroy();
    }
}
