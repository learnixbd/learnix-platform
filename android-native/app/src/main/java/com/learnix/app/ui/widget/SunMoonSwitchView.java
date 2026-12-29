package com.learnix.app.ui.widget;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.util.AttributeSet;
import android.util.TypedValue;
import android.view.View;
import android.view.animation.OvershootInterpolator;

import androidx.annotation.Nullable;
import androidx.core.graphics.ColorUtils;

/**
 * 1:1 `#th` Sun-to-Crescent-Moon Animated Theme Switch matching `Learnix_home_redesign.html` (lines 348-351):
 * - Pill track: `68dp x 36dp`, `30dp` radius, `#FFFFFF26` fill, `1dp` `#FFFFFF40` border
 * - Knob `i`: `28dp x 28dp` circle at `(4dp, 4dp)` in Light mode (`#FFD45C` warm glowing sun)
 *   sliding `32dp` right with spring overshoot in Dark mode (`#E9E4FF` moon) while a `22dp` `#4A2496`
 *   crescent mask circle scales from `0 -> 1` at the top-right corner of the knob.
 */
public class SunMoonSwitchView extends View {
    private static final int COLOR_TRACK_FILL = Color.parseColor("#26FFFFFF");
    private static final int COLOR_TRACK_STROKE = Color.parseColor("#40FFFFFF");
    private static final int COLOR_SUN = Color.parseColor("#FFD45C");
    private static final int COLOR_SUN_GLOW = Color.parseColor("#55FFD45C");
    private static final int COLOR_MOON = Color.parseColor("#E9E4FF");
    private static final int COLOR_MOON_GLOW = Color.parseColor("#44C9BFFF");
    private static final int COLOR_CRESCENT_CUT = Color.parseColor("#4A2496");

    private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint knobPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint cutPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF trackRect = new RectF();
    private final Path knobClipPath = new Path();

    private float progress = 0f; // 0f = light (sun), 1f = dark (crescent moon)
    private ValueAnimator animator;

    public SunMoonSwitchView(Context context) {
        super(context);
        init();
    }

    public SunMoonSwitchView(Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    public SunMoonSwitchView(Context context, @Nullable AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init();
    }

    private void init() {
        setClickable(true);
        setFocusable(true);

        trackPaint.setStyle(Paint.Style.FILL);
        trackPaint.setColor(COLOR_TRACK_FILL);

        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeWidth(dp(1f));
        strokePaint.setColor(COLOR_TRACK_STROKE);

        glowPaint.setStyle(Paint.Style.FILL);
        knobPaint.setStyle(Paint.Style.FILL);

        cutPaint.setStyle(Paint.Style.FILL);
        cutPaint.setColor(COLOR_CRESCENT_CUT);
    }

    public void setDarkState(boolean isDark, boolean animateFromOpposite) {
        if (animator != null) {
            animator.cancel();
            animator = null;
        }
        final float target = isDark ? 1f : 0f;
        if (!animateFromOpposite) {
            progress = target;
            invalidate();
            return;
        }
        final float start = isDark ? 0f : 1f;
        progress = start;
        animator = ValueAnimator.ofFloat(start, target);
        animator.setDuration(460L);
        animator.setInterpolator(new OvershootInterpolator(1.35f));
        animator.addUpdateListener(a -> {
            progress = (float) a.getAnimatedValue();
            invalidate();
        });
        animator.start();
    }

    @Override
    protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
        int defW = Math.round(dp(68f));
        int defH = Math.round(dp(36f));
        setMeasuredDimension(resolveSize(defW, widthMeasureSpec), resolveSize(defH, heightMeasureSpec));
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float w = getWidth();
        float h = getHeight();
        if (w <= 0 || h <= 0) return;

        float halfStroke = dp(0.5f);
        trackRect.set(halfStroke, halfStroke, w - halfStroke, h - halfStroke);
        float rx = h / 2f;
        canvas.drawRoundRect(trackRect, rx, rx, trackPaint);
        canvas.drawRoundRect(trackRect, rx, rx, strokePaint);

        float clamped = Math.max(0f, Math.min(1f, progress));
        float knobRadius = dp(14f); // 28dp diameter
        float pad = (h - knobRadius * 2f) / 2f;
        float travel = Math.max(0f, w - pad * 2f - knobRadius * 2f);
        float cx = pad + knobRadius + (travel * progress);
        float cy = h / 2f;

        // Soft outer glow halo
        glowPaint.setColor(ColorUtils.blendARGB(COLOR_SUN_GLOW, COLOR_MOON_GLOW, clamped));
        canvas.drawCircle(cx, cy, knobRadius + dp(3.5f), glowPaint);

        // Main sun / moon orb
        knobPaint.setColor(ColorUtils.blendARGB(COLOR_SUN, COLOR_MOON, clamped));
        canvas.drawCircle(cx, cy, knobRadius, knobPaint);

        // Crescent moon mask clipped strictly inside the orb (`#th i { overflow: hidden }`)
        if (clamped > 0.02f) {
            int save = canvas.save();
            knobClipPath.reset();
            knobClipPath.addCircle(cx, cy, knobRadius, Path.Direction.CW);
            canvas.clipPath(knobClipPath);

            float cutRadius = dp(11f) * clamped; // 22dp diameter at full dark state
            float cutCx = cx + dp(5.5f);
            float cutCy = cy - dp(4.5f);
            canvas.drawCircle(cutCx, cutCy, cutRadius, cutPaint);
            canvas.restoreToCount(save);
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        if (animator != null) {
            animator.cancel();
            animator = null;
        }
        super.onDetachedFromWindow();
    }

    private float dp(float v) {
        return TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }
}
