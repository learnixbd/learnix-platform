package com.learnix.app.ui.widget;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.SystemClock;
import android.util.AttributeSet;
import android.view.View;
import android.view.animation.LinearInterpolator;

/**
 * High-framerate animated gradient primitives for Learnix_update_popup.html:
 * - MODE_TOP_STRIP: 6dp flowing top gradient strip (#4f46e5 -> #9333ea -> #ec4899 -> #4f46e5, 2.5s loop)
 * - MODE_PROGRESS_BAR: 10dp rounded progress bar (#F0EBFC track, #4F46E5->#9333EA->#EC4899 fill + 1.1s white shine sweep)
 * - MODE_CTA_BUTTON: 58dp rounded-20dp flowing gradient button background (#4f46e5, #9333ea, #ec4899, #9333ea, #4f46e5, 3s loop)
 */
public class AnimatedUpdateBarView extends View {
    public static final int MODE_PROGRESS_BAR = 0;
    public static final int MODE_TOP_STRIP = 1;
    public static final int MODE_CTA_BUTTON = 2;

    private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint shinePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF fullRect = new RectF();
    private final RectF fillRect = new RectF();
    private final Path clipPath = new Path();
    private final Matrix shaderMatrix = new Matrix();
    private final Matrix shineMatrix = new Matrix();

    private LinearGradient flowShader;
    private LinearGradient barFillShader;
    private LinearGradient shineShader;

    private int mode = MODE_PROGRESS_BAR;
    private float cornerRadiusPx = 0f;
    private float progress = 0f;
    private long epochMs = SystemClock.uptimeMillis();
    private ValueAnimator animator;

    public AnimatedUpdateBarView(Context context) {
        super(context);
        init();
    }

    public AnimatedUpdateBarView(Context context, AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    public AnimatedUpdateBarView(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init();
    }

    private void init() {
        trackPaint.setStyle(Paint.Style.FILL);
        trackPaint.setColor(0xFFF0EBFC);
        fillPaint.setStyle(Paint.Style.FILL);
        shinePaint.setStyle(Paint.Style.FILL);
    }

    public void configureMode(int newMode, float radiusPx) {
        this.mode = newMode;
        this.cornerRadiusPx = radiusPx;
        rebuildShaders(getWidth(), getHeight());
        invalidate();
    }

    public void setProgress(float pct) {
        this.progress = Math.max(0f, Math.min(100f, pct));
        invalidate();
    }

    private void rebuildShaders(int w, int h) {
        if (w <= 0 || h <= 0) return;
        if (mode == MODE_TOP_STRIP) {
            flowShader = new LinearGradient(
                    0f, 0f, w, 0f,
                    new int[]{0xFF4F46E5, 0xFF9333EA, 0xFFEC4899, 0xFF4F46E5},
                    new float[]{0f, 0.33f, 0.66f, 1f},
                    Shader.TileMode.REPEAT
            );
            fillPaint.setShader(flowShader);
        } else if (mode == MODE_CTA_BUTTON) {
            flowShader = new LinearGradient(
                    0f, 0f, w * 2f, h * 0.35f,
                    new int[]{0xFF4F46E5, 0xFF9333EA, 0xFFEC4899, 0xFF9333EA, 0xFF4F46E5},
                    new float[]{0f, 0.25f, 0.5f, 0.75f, 1f},
                    Shader.TileMode.REPEAT
            );
            fillPaint.setShader(flowShader);
        } else {
            barFillShader = new LinearGradient(
                    0f, 0f, w, 0f,
                    new int[]{0xFF4F46E5, 0xFF9333EA, 0xFFEC4899},
                    new float[]{0f, 0.5f, 1f},
                    Shader.TileMode.CLAMP
            );
            fillPaint.setShader(barFillShader);

            shineShader = new LinearGradient(
                    0f, 0f, w * 0.75f, h * 0.2f,
                    new int[]{0x00FFFFFF, 0xB0FFFFFF, 0x00FFFFFF},
                    new float[]{0.2f, 0.5f, 0.8f},
                    Shader.TileMode.CLAMP
            );
            shinePaint.setShader(shineShader);
        }
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w, h, oldw, oldh);
        rebuildShaders(w, h);
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        epochMs = SystemClock.uptimeMillis();
        if (animator == null) {
            animator = ValueAnimator.ofFloat(0f, 1f);
            animator.setDuration(1000L);
            animator.setRepeatCount(ValueAnimator.INFINITE);
            animator.setInterpolator(new LinearInterpolator());
            animator.addUpdateListener(a -> invalidate());
        }
        if (!animator.isStarted()) {
            animator.start();
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        if (animator != null) {
            animator.cancel();
        }
        super.onDetachedFromWindow();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        long elapsed = SystemClock.uptimeMillis() - epochMs;
        fullRect.set(0f, 0f, w, h);

        if (mode == MODE_TOP_STRIP) {
            if (flowShader != null) {
                float shift = ((elapsed % 2500L) / 2500f) * w;
                shaderMatrix.reset();
                shaderMatrix.setTranslate(shift, 0f);
                flowShader.setLocalMatrix(shaderMatrix);
            }
            canvas.drawRect(fullRect, fillPaint);
            return;
        }

        if (mode == MODE_CTA_BUTTON) {
            float r = cornerRadiusPx > 0f ? cornerRadiusPx : (h * 0.34f);
            if (flowShader != null) {
                float shift = ((elapsed % 3000L) / 3000f) * (w * 2f);
                shaderMatrix.reset();
                shaderMatrix.setTranslate(-shift, 0f);
                flowShader.setLocalMatrix(shaderMatrix);
            }
            canvas.drawRoundRect(fullRect, r, r, fillPaint);
            return;
        }

        // MODE_PROGRESS_BAR
        float r = h * 0.5f;
        canvas.drawRoundRect(fullRect, r, r, trackPaint);
        if (progress <= 0.1f) {
            return;
        }

        float fillW = Math.max(h, (progress / 100f) * w);
        if (progress < 3f) {
            fillW = (progress / 100f) * w;
        }
        fillRect.set(0f, 0f, Math.min(w, fillW), h);

        canvas.save();
        clipPath.reset();
        clipPath.addRoundRect(fillRect, r, r, Path.Direction.CW);
        canvas.clipPath(clipPath);
        canvas.drawRect(fillRect, fillPaint);

        if (shineShader != null) {
            float shinePhase = (elapsed % 1100L) / 1100f;
            float tx = -w * 0.75f + shinePhase * (fillRect.width() + w * 0.9f);
            shineMatrix.reset();
            shineMatrix.setTranslate(tx, 0f);
            shineShader.setLocalMatrix(shineMatrix);
            canvas.drawRect(fillRect, shinePaint);
        }
        canvas.restore();
    }
}
