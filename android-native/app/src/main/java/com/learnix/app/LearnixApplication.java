package com.learnix.app;

import android.app.Application;

import com.learnix.app.core.ApiClient;
import com.learnix.app.core.DeviceCrypto;
import com.learnix.app.core.ThemeManager;

public class LearnixApplication extends Application {
    private static LearnixApplication instance;

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        ThemeManager.applySavedTheme(this);
        // Verify APK signature, package name, anti-debug & anti-Frida inside liblearnix_core.so
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        DeviceCrypto.init(this);
        ApiClient.init(this);
    }

    public static LearnixApplication getInstance() {
        return instance;
    }
}
