package com.learnix.app.core;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;

import androidx.appcompat.app.AppCompatDelegate;

/**
 * Persists and applies user Light / Dark mode preference across the native Android app.
 */
public final class ThemeManager {
    private static final String PREFS = "learnix_theme_prefs";
    private static final String KEY_DARK_MODE = "is_dark_mode";

    private ThemeManager() {}

    public static boolean isDarkMode(Context context) {
        SharedPreferences sp = context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (sp.contains(KEY_DARK_MODE)) {
            return sp.getBoolean(KEY_DARK_MODE, false);
        }
        int uiMode = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return uiMode == Configuration.UI_MODE_NIGHT_YES;
    }

    public static void applySavedTheme(Context context) {
        boolean dark = isDarkMode(context);
        AppCompatDelegate.setDefaultNightMode(
                dark ? AppCompatDelegate.MODE_NIGHT_YES : AppCompatDelegate.MODE_NIGHT_NO
        );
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
        return nextDark;
    }
}
