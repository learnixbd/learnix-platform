package com.learnix.app.core;

import android.app.Activity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

/**
 * Guarantees zero top/bottom overlap across all Android versions (including Android 15/16 edge-to-edge
 * and display cutouts/notches). Every screen applies exact system bar + cutout insets.
 */
public final class UiInsets {
    private UiInsets() {}

    public static void setupEdgeToEdge(Activity activity) {
        Window window = activity.getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            boolean isLight = !ThemeManager.isDarkMode(activity);
            controller.setAppearanceLightStatusBars(isLight);
            controller.setAppearanceLightNavigationBars(isLight);
        }
    }

    public static void enableScreenProtection(Activity activity) {
        activity.getWindow().setFlags(
                WindowManager.LayoutParams.FLAG_SECURE,
                WindowManager.LayoutParams.FLAG_SECURE
        );
    }

    public static void applyTopInset(View view) {
        final int initialTop = view.getPaddingTop();
        final int initialLeft = view.getPaddingLeft();
        final int initialRight = view.getPaddingRight();
        final int initialBottom = view.getPaddingBottom();

        ViewCompat.setOnApplyWindowInsetsListener(view, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.displayCutout()
            );
            v.setPadding(
                    initialLeft + bars.left,
                    initialTop + bars.top,
                    initialRight + bars.right,
                    initialBottom
            );
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(view);
    }

    public static void applyBottomInset(View view) {
        final int initialTop = view.getPaddingTop();
        final int initialLeft = view.getPaddingLeft();
        final int initialRight = view.getPaddingRight();
        final int initialBottom = view.getPaddingBottom();

        ViewCompat.setOnApplyWindowInsetsListener(view, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.navigationBars() | WindowInsetsCompat.Type.ime()
            );
            v.setPadding(
                    initialLeft,
                    initialTop,
                    initialRight,
                    initialBottom + bars.bottom
            );
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(view);
    }

    public static void applyBottomMarginInset(View view) {
        android.view.ViewGroup.LayoutParams lp = view.getLayoutParams();
        if (!(lp instanceof android.view.ViewGroup.MarginLayoutParams)) return;
        final int initialBottom = ((android.view.ViewGroup.MarginLayoutParams) lp).bottomMargin;

        ViewCompat.setOnApplyWindowInsetsListener(view, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars());
            android.view.ViewGroup.MarginLayoutParams params =
                    (android.view.ViewGroup.MarginLayoutParams) v.getLayoutParams();
            params.bottomMargin = initialBottom + bars.bottom;
            v.setLayoutParams(params);
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(view);
    }

    public static void applyAllSystemBarInsets(View view) {
        final int initialTop = view.getPaddingTop();
        final int initialLeft = view.getPaddingLeft();
        final int initialRight = view.getPaddingRight();
        final int initialBottom = view.getPaddingBottom();

        ViewCompat.setOnApplyWindowInsetsListener(view, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout()
                            | WindowInsetsCompat.Type.ime()
            );
            v.setPadding(
                    initialLeft + bars.left,
                    initialTop + bars.top,
                    initialRight + bars.right,
                    initialBottom + bars.bottom
            );
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(view);
    }
}
