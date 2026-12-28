package com.mirva.rawi;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RawiTtsPlugin.class);
        registerPlugin(NeuralTtsPlugin.class);
        registerPlugin(DeviceFilesPlugin.class);
        registerPlugin(RawiMediaPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
