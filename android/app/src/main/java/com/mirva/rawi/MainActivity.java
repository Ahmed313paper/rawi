package com.mirva.rawi;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RawiTtsPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
