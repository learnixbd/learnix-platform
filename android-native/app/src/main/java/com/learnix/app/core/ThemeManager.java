package com.learnix.app.core;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;

import androidx.appcompat.app.AppCompatDelegate;

import com.learnix.app.R;

/**
 * Persists and applies user Light / Dark mode preference across the native Android app.
 * Default is always Light (pure white background) unless the user explicitly switches to Dark.
 * Uses non-blocking async SharedPreferences writes and smooth 140ms crossfade window animations.
 */
public final class ThemeManager {
    private static final String PREFS = "learnix_theme_prefs";
    private static final String KEY_DARK_MODE = "is_dark_mode";

    private ThemeManager() {}

    public static boolean isDarkMode(Context context) {
        SharedPreferences sp = context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return sp.getBoolean(KEY_DARK_MODE, false);
    }

    public static void applySavedTheme(Context context) {
        boolean dark = isDarkMode(context);
        int desired = dark ? AppCompatDelegate.MODE_NIGHT_YES : AppCompatDelegate.MODE_NIGHT_NO;
        if (AppCompatDelegate.getDefaultNightMode() != desired) {
            AppCompatDelegate.setDefaultNightMode(desired);
        }
    }

    public static boolean toggleTheme(Context context) {
        boolean nextDark = !isDarkMode(context);
        context.getApplicationContext()
                .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_DARK_MODE, nextDark)
                .apply();
        AppCompatDelegate.setDefaultNightMode(
                nextDark ? AppCompatDelegate.MODE_NIGHT_YES : AppCompatDelegate.MODE_NIGHT_NO
        );
        if (context instanceof Activity) {
            ((Activity) context).overridePendingTransition(R.anim.theme_fade_in, R.anim.theme_fade_out);
        }
        return nextDark;
    }
}
