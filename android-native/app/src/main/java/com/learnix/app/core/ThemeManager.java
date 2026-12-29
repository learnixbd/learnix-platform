package com.learnix.app.core;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.PathInterpolator;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatDelegate;
import androidx.core.view.ViewCompat;

/**
 * Persists and applies user Light / Dark mode preference across the native Android app
 * with a zero-flicker, 120fps hardware-accelerated asymmetric circular transition:
 * - Dark -> Light: the old Dark screen shrinks smoothly from full-screen into the top-right theme button center (maxRadius -> 0),
 *   revealing the crisp Light UI underneath from bottom-left to top-right.
 * - Light -> Dark: the new Dark screen expands smoothly outward from the top-right theme button center (0 -> maxRadius).
 */
public final class ThemeManager {
    private static final String PREFS = "learnix_theme_prefs";
    private static final String KEY_DARK_MODE = "is_dark_mode";
    private static final long TRANSITION_DURATION_MS = 560L;
    private static final long SNAPSHOT_TTL_MS = 3000L;

    private static PendingReveal sPendingReveal;
    private static boolean sJustAnimatedIcon = false;

    private static final class PendingReveal {
        final Bitmap snapshot;
        final float centerX;
        final float centerY;
        final boolean fromDarkToLight;
        final long capturedAtUptimeMs;

        PendingReveal(Bitmap snapshot, float centerX, float centerY, boolean fromDarkToLight, long capturedAtUptimeMs) {
            this.snapshot = snapshot;
            this.centerX = centerX;
            this.centerY = centerY;
            this.fromDarkToLight = fromDarkToLight;
            this.capturedAtUptimeMs = capturedAtUptimeMs;
        }
    }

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

    public static boolean consumeIconAnimationFlag() {
        boolean val = sJustAnimatedIcon;
        sJustAnimatedIcon = false;
        return val;
    }

    public static boolean toggleTheme(Context context) {
        return toggleTheme(context, null);
    }

    public static boolean toggleTheme(Context context, @Nullable View originView) {
        boolean wasDark = isDarkMode(context);
        boolean nextDark = !wasDark;
        boolean fromDarkToLight = wasDark && !nextDark;

        Activity activity = (context instanceof Activity) ? (Activity) context : null;
        if (activity == null && originView != null && (originView.getContext() instanceof Activity)) {
            activity = (Activity) originView.getContext();
        }

        if (activity != null && !activity.isFinishing() && !activity.isDestroyed()) {
            captureWindowSnapshotForReveal(activity, originView, fromDarkToLight);
        }

        context.getApplicationContext()
                .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_DARK_MODE, nextDark)
                .apply();

        int desiredMode = nextDark ? AppCompatDelegate.MODE_NIGHT_YES : AppCompatDelegate.MODE_NIGHT_NO;
        int prevMode = AppCompatDelegate.getDefaultNightMode();
        AppCompatDelegate.setDefaultNightMode(desiredMode);

        if (activity != null) {
            activity.overridePendingTransition(0, 0);
            if (prevMode == desiredMode) {
                activity.recreate();
                activity.overridePendingTransition(0, 0);
            }
        }
        return nextDark;
    }

    private static void captureWindowSnapshotForReveal(
            @NonNull Activity activity,
            @Nullable View originView,
            boolean fromDarkToLight
    ) {
        try {
            View decor = activity.getWindow() != null ? activity.getWindow().getDecorView() : null;
            if (decor == null) return;
            int w = decor.getWidth();
            int h = decor.getHeight();
            if (w <= 0 || h <= 0) return;

            float cx;
            float cy;
            if (originView != null && originView.getWidth() > 0 && originView.getHeight() > 0) {
                int[] winLoc = new int[2];
                originView.getLocationInWindow(winLoc);
                cx = winLoc[0] + (originView.getWidth() / 2f);
                cy = winLoc[1] + (originView.getHeight() / 2f);
            } else {
                float dp32 = TypedValue.applyDimension(
                        TypedValue.COMPLEX_UNIT_DIP, 32f, activity.getResources().getDisplayMetrics());
                float dp52 = TypedValue.applyDimension(
                        TypedValue.COMPLEX_UNIT_DIP, 52f, activity.getResources().getDisplayMetrics());
                cx = Math.max(0f, w - dp32);
                cy = dp52;
            }

            Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bmp);
            decor.draw(canvas);

            sPendingReveal = new PendingReveal(bmp, cx, cy, fromDarkToLight, SystemClock.uptimeMillis());
            sJustAnimatedIcon = true;
        } catch (Throwable ignored) {
            sPendingReveal = null;
        }
    }

    /**
     * Attaches the seamless circular shrink/expand overlay onto the recreated Activity's DecorView
     * before the first frame is presented, eliminating all Activity recreation flicker.
     */
    public static void attachPendingRevealIfAny(@Nullable Activity activity) {
        PendingReveal pending = sPendingReveal;
        sPendingReveal = null;
        if (pending == null || pending.snapshot == null || pending.snapshot.isRecycled()) {
            return;
        }
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            return;
        }
        if (SystemClock.uptimeMillis() - pending.capturedAtUptimeMs > SNAPSHOT_TTL_MS) {
            return;
        }

        activity.overridePendingTransition(0, 0);
        View decor = activity.getWindow() != null ? activity.getWindow().getDecorView() : null;
        if (!(decor instanceof ViewGroup)) {
            return;
        }
        ViewGroup decorGroup = (ViewGroup) decor;

        // Remove any earlier overlay still attached
        for (int i = decorGroup.getChildCount() - 1; i >= 0; i--) {
            View child = decorGroup.getChildAt(i);
            if (child instanceof ThemeCircularTransitionView) {
                ((ThemeCircularTransitionView) child).cancelNow();
                decorGroup.removeViewAt(i);
            }
        }

        ThemeCircularTransitionView overlay = new ThemeCircularTransitionView(activity, pending);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        );
        ViewCompat.setElevation(overlay, TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, 1000f, activity.getResources().getDisplayMetrics()));
        decorGroup.addView(overlay, lp);
        overlay.beginWhenLaidOut(decorGroup);
    }

    private static final class ThemeCircularTransitionView extends View {
        private final Bitmap snapshot;
        private final Paint shaderPaint;
        private final BitmapShader bitmapShader;
        private final Matrix shaderMatrix = new Matrix();
        private final Path evenOddHolePath = new Path();
        private final float cx;
        private final float cy;
        private final boolean fromDarkToLight;

        private float progress = 0f; // 0f = 100% old screen, 1f = 100% new screen
        private ValueAnimator animator;
        private boolean finished = false;

        ThemeCircularTransitionView(Context context, PendingReveal pending) {
            super(context);
            this.snapshot = pending.snapshot;
            this.cx = pending.centerX;
            this.cy = pending.centerY;
            this.fromDarkToLight = pending.fromDarkToLight;

            this.bitmapShader = new BitmapShader(
                    snapshot, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            this.shaderPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            this.shaderPaint.setShader(bitmapShader);
            this.evenOddHolePath.setFillType(Path.FillType.EVEN_ODD);

            setClickable(false);
            setFocusable(false);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        void beginWhenLaidOut(ViewGroup parent) {
            // Wait one frame so the new theme's View & Fragment hierarchy finishes layout beneath the static snapshot
            postOnAnimation(() -> {
                if (finished || !isAttachedToWindow()) return;
                animator = ValueAnimator.ofFloat(0f, 1f);
                animator.setDuration(TRANSITION_DURATION_MS);
                animator.setInterpolator(new PathInterpolator(0.22f, 1f, 0.36f, 1f));
                animator.addUpdateListener(anim -> {
                    progress = (float) anim.getAnimatedValue();
                    invalidate();
                });
                animator.addListener(new AnimatorListenerAdapter() {
                    @Override
                    public void onAnimationEnd(Animator animation) {
                        detachOverlay(parent);
                    }

                    @Override
                    public void onAnimationCancel(Animator animation) {
                        detachOverlay(parent);
                    }
                });
                animator.start();
            });
        }

        void cancelNow() {
            finished = true;
            if (animator != null) {
                animator.cancel();
                animator = null;
            }
        }

        private void detachOverlay(ViewGroup parent) {
            if (finished) return;
            finished = true;
            if (parent != null) {
                parent.removeView(this);
            }
        }

        @Override
        protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            if (w > 0 && h > 0 && snapshot != null && !snapshot.isRecycled()) {
                shaderMatrix.reset();
                if (snapshot.getWidth() != w || snapshot.getHeight() != h) {
                    shaderMatrix.setScale(
                            (float) w / Math.max(1, snapshot.getWidth()),
                            (float) h / Math.max(1, snapshot.getHeight())
                    );
                }
                bitmapShader.setLocalMatrix(shaderMatrix);
            }
        }

        @Override
        protected void onDraw(@NonNull Canvas canvas) {
            if (finished || snapshot == null || snapshot.isRecycled()) return;
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;

            if (progress <= 0.001f) {
                canvas.drawRect(0f, 0f, w, h, shaderPaint);
                return;
            }
            if (progress >= 0.999f) {
                return;
            }

            float maxDx = Math.max(cx, w - cx);
            float maxDy = Math.max(cy, h - cy);
            float maxRadius = (float) Math.hypot(maxDx, maxDy);

            if (fromDarkToLight) {
                // Dark -> Light: old Dark screen circle collapses smoothly into (cx, cy) button center
                float radius = maxRadius * (1f - progress);
                canvas.drawCircle(cx, cy, radius, shaderPaint);
            } else {
                // Light -> Dark: circular opening expands from (cx, cy) button center outward to reveal new Dark UI
                float radius = maxRadius * progress;
                evenOddHolePath.reset();
                evenOddHolePath.setFillType(Path.FillType.EVEN_ODD);
                evenOddHolePath.addRect(0f, 0f, w, h, Path.Direction.CW);
                evenOddHolePath.addCircle(cx, cy, radius, Path.Direction.CW);
                canvas.drawPath(evenOddHolePath, shaderPaint);
            }
        }
    }
}
