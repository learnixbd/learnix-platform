package com.learnix.app.ui.widget;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PathMeasure;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.SystemClock;
import android.util.AttributeSet;
import android.util.TypedValue;
import android.view.View;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.LinearInterpolator;

/**
 * 1:1 Native Canvas implementation of the 150dp animated progress orb from Learnix_update_popup.html:
 * - Outer 150dp circular ring (r=68 on 150x150 viewBox, stroke=7dp, #F0EBFC track, #4F46E5->#EC4899 round arc)
 * - Expanding 1.8s purple ripple ring (#9333EA, scale 1.0 -> 1.5, opacity 0.7 -> 0)
 * - Inner 106dp gradient core (140deg #4F46E5 -> #9333EA 55% -> #EC4899) with soft purple glow shadow
 * - Center 54dp white round-cap vector icon:
 *     STATE_IDLE: static download arrow + bottom tray
 *     STATE_BUSY: 1.0s dropping download arrow (-9dp -> +9dp) + steady bottom tray
 *     STATE_DONE: 0.5s self-drawing checkmark + 22 colorful radial burst confetti dots
 */
public class AnimatedUpdateOrbView extends View {
    public static final int STATE_IDLE = 0;
    public static final int STATE_BUSY = 1;
    public static final int STATE_DONE = 2;

    private static final int[] BURST_COLORS = new int[]{
            0xFF4F46E5, 0xFF9333EA, 0xFFEC4899, 0xFFFACC15
    };

    private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint corePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ripplePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint iconPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint dotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

    private final RectF arcBounds = new RectF();
    private final RectF dotRect = new RectF();
    private final Path arrowPath = new Path();
    private final Path trayPath = new Path();
    private final Path checkFullPath = new Path();
    private final Path checkSegmentPath = new Path();
    private final PathMeasure checkMeasure = new PathMeasure();

    private int state = STATE_IDLE;
    private float targetProgress = 0f;
    private float displayProgress = 0f;

    private float checkFraction = 0f;
    private float burstFraction = -1f;
    private long animEpochMs = SystemClock.uptimeMillis();

    private ValueAnimator loopAnimator;
    private ValueAnimator checkAnimator;
    private ValueAnimator burstAnimator;

    public AnimatedUpdateOrbView(Context context) {
        super(context);
        init();
    }

    public AnimatedUpdateOrbView(Context context, AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    public AnimatedUpdateOrbView(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init();
    }

    private void init() {
        float ringStroke = dp(7f);
        trackPaint.setStyle(Paint.Style.STROKE);
        trackPaint.setStrokeWidth(ringStroke);
        trackPaint.setColor(0xFFF0EBFC);

        ringPaint.setStyle(Paint.Style.STROKE);
        ringPaint.setStrokeWidth(ringStroke);
        ringPaint.setStrokeCap(Paint.Cap.ROUND);

        ripplePaint.setStyle(Paint.Style.STROKE);
        ripplePaint.setStrokeWidth(dp(2f));
        ripplePaint.setColor(0xFF9333EA);

        corePaint.setStyle(Paint.Style.FILL);
        glowPaint.setStyle(Paint.Style.FILL);

        iconPaint.setStyle(Paint.Style.STROKE);
        iconPaint.setStrokeWidth(dp(2.4f) * (54f / 24f) * 0.45f);
        iconPaint.setStrokeCap(Paint.Cap.ROUND);
        iconPaint.setStrokeJoin(Paint.Join.ROUND);
        iconPaint.setColor(Color.WHITE);

        dotPaint.setStyle(Paint.Style.FILL);
    }

    public void setState(int newState, boolean triggerBurstOnDone) {
        boolean changed = (this.state != newState);
        this.state = newState;
        if (newState == STATE_DONE) {
            if (changed) {
                startCheckDrawAnimation();
                if (triggerBurstOnDone) {
                    startBurstAnimation();
                }
            } else if (checkFraction <= 0f) {
                checkFraction = 1f;
            }
        } else {
            if (checkAnimator != null) {
                checkAnimator.cancel();
            }
            checkFraction = 0f;
        }
        invalidate();
    }

    public void setProgress(float percent) {
        float clamped = Math.max(0f, Math.min(100f, percent));
        this.targetProgress = clamped;
        if (clamped <= 0f) {
            this.displayProgress = 0f;
        }
        invalidate();
    }

    private void startCheckDrawAnimation() {
        if (checkAnimator != null) {
            checkAnimator.cancel();
        }
        checkFraction = 0f;
        checkAnimator = ValueAnimator.ofFloat(0f, 1f);
        checkAnimator.setDuration(500L);
        checkAnimator.setInterpolator(new DecelerateInterpolator());
        checkAnimator.addUpdateListener(a -> {
            checkFraction = (float) a.getAnimatedValue();
            invalidate();
        });
        checkAnimator.start();
    }

    public void startBurstAnimation() {
        if (burstAnimator != null) {
            burstAnimator.cancel();
        }
        burstFraction = 0f;
        burstAnimator = ValueAnimator.ofFloat(0f, 1f);
        burstAnimator.setDuration(900L);
        burstAnimator.setInterpolator(new DecelerateInterpolator(1.4f));
        burstAnimator.addUpdateListener(a -> {
            burstFraction = (float) a.getAnimatedValue();
            invalidate();
        });
        burstAnimator.start();
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        animEpochMs = SystemClock.uptimeMillis();
        if (loopAnimator == null) {
            loopAnimator = ValueAnimator.ofFloat(0f, 1f);
            loopAnimator.setDuration(1000L);
            loopAnimator.setRepeatCount(ValueAnimator.INFINITE);
            loopAnimator.setInterpolator(new LinearInterpolator());
            loopAnimator.addUpdateListener(a -> {
                if (Math.abs(targetProgress - displayProgress) > 0.05f) {
                    displayProgress += (targetProgress - displayProgress) * 0.25f;
                    if (Math.abs(targetProgress - displayProgress) < 0.08f) {
                        displayProgress = targetProgress;
                    }
                } else {
                    displayProgress = targetProgress;
                }
                invalidate();
            });
        }
        if (!loopAnimator.isStarted()) {
            loopAnimator.start();
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        if (loopAnimator != null) {
            loopAnimator.cancel();
        }
        if (checkAnimator != null) {
            checkAnimator.cancel();
        }
        if (burstAnimator != null) {
            burstAnimator.cancel();
        }
        super.onDetachedFromWindow();
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w, h, oldw, oldh);
        if (w <= 0 || h <= 0) return;

        float cx = w * 0.5f;
        float cy = h * 0.5f;
        float minDim = Math.min(w, h);
        float scale150 = minDim / 150f;

        float ringRadius = 68f * scale150;
        arcBounds.set(cx - ringRadius, cy - ringRadius, cx + ringRadius, cy + ringRadius);

        ringPaint.setStrokeWidth(7f * scale150);
        trackPaint.setStrokeWidth(7f * scale150);
        ringPaint.setShader(new LinearGradient(
                cx - ringRadius, cy - ringRadius,
                cx + ringRadius, cy + ringRadius,
                0xFF4F46E5, 0xFFEC4899,
                Shader.TileMode.CLAMP
        ));

        float coreRadius = 53f * scale150; // inset 22 on 150 => (150 - 44)/2 = 53
        // 140deg gradient across core
        float angleRad = (float) Math.toRadians(50.0);
        float dx = (float) Math.cos(angleRad) * coreRadius;
        float dy = (float) Math.sin(angleRad) * coreRadius;
        corePaint.setShader(new LinearGradient(
                cx - dx, cy - dy,
                cx + dx, cy + dy,
                new int[]{0xFF4F46E5, 0xFF9333EA, 0xFFEC4899},
                new float[]{0f, 0.55f, 1f},
                Shader.TileMode.CLAMP
        ));

        float glowRadius = coreRadius * 1.42f;
        glowPaint.setShader(new RadialGradient(
                cx, cy + (10f * scale150),
                glowRadius,
                new int[]{0x589333EA, 0x229333EA, 0x009333EA},
                new float[]{0.45f, 0.78f, 1f},
                Shader.TileMode.CLAMP
        ));

        // Build 54x54 icon paths mapped from 24x24 viewBox centered at (cx, cy)
        float iconSize = 54f * scale150;
        float ox = cx - iconSize * 0.5f;
        float oy = cy - iconSize * 0.5f;
        float u = iconSize / 24f;
        iconPaint.setStrokeWidth(2.4f * u);

        arrowPath.reset();
        arrowPath.moveTo(ox + 12f * u, oy + 4f * u);
        arrowPath.lineTo(ox + 12f * u, oy + 15f * u);
        arrowPath.moveTo(ox + 7f * u, oy + 11f * u);
        arrowPath.lineTo(ox + 12f * u, oy + 16f * u);
        arrowPath.lineTo(ox + 17f * u, oy + 11f * u);

        trayPath.reset();
        trayPath.moveTo(ox + 5f * u, oy + 20f * u);
        trayPath.lineTo(ox + 19f * u, oy + 20f * u);

        checkFullPath.reset();
        checkFullPath.moveTo(ox + 5f * u, oy + 12.5f * u);
        checkFullPath.lineTo(ox + 9.5f * u, oy + 17f * u);
        checkFullPath.lineTo(ox + 19f * u, oy + 7.5f * u);
        checkMeasure.setPath(checkFullPath, false);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        float cx = w * 0.5f;
        float cy = h * 0.5f;
        float scale150 = Math.min(w, h) / 150f;
        float coreRadius = 53f * scale150;
        long elapsed = SystemClock.uptimeMillis() - animEpochMs;

        // 1. Outer progress track + progress arc
        canvas.drawOval(arcBounds, trackPaint);
        if (displayProgress > 0.2f) {
            float sweep = Math.min(360f, (displayProgress / 100f) * 360f);
            canvas.drawArc(arcBounds, -90f, sweep, false, ringPaint);
        }

        // 2. Soft purple glow below core
        canvas.drawCircle(cx, cy + (10f * scale150), coreRadius * 1.42f, glowPaint);

        // 3. Expanding 1.8s purple ripple ring (.core:after)
        float ripplePhase = (elapsed % 1800L) / 1800f;
        float easedRipple = 1f - (1f - ripplePhase) * (1f - ripplePhase);
        float rippleRadius = coreRadius * (1.0f + 0.5f * easedRipple);
        int rippleAlpha = Math.max(0, Math.min(255, Math.round(255f * 0.7f * (1f - easedRipple))));
        ripplePaint.setAlpha(rippleAlpha);
        canvas.drawCircle(cx, cy, rippleRadius, ripplePaint);

        // 4. Inner gradient core circle
        canvas.drawCircle(cx, cy, coreRadius, corePaint);

        // 5. Center icon (IDLE / BUSY / DONE)
        if (state == STATE_DONE) {
            iconPaint.setAlpha(255);
            float len = checkMeasure.getLength();
            if (len > 0f && checkFraction > 0f) {
                checkSegmentPath.reset();
                checkMeasure.getSegment(0f, len * Math.min(1f, checkFraction), checkSegmentPath, true);
                canvas.drawPath(checkSegmentPath, iconPaint);
            }
        } else if (state == STATE_BUSY) {
            iconPaint.setAlpha(255);
            canvas.drawPath(trayPath, iconPaint);

            // @keyframes drop: 0% (-9px, alpha 0) -> 40..60% (alpha 1) -> 100% (+9px, alpha 0)
            float dropRaw = (elapsed % 1000L) / 1000f;
            // ease-in-out
            float dropEased = dropRaw < 0.5f
                    ? 2f * dropRaw * dropRaw
                    : 1f - (float) Math.pow(-2f * dropRaw + 2f, 2.0) / 2f;
            float dy = (-9f + 18f * dropEased) * scale150;
            float alphaFrac;
            if (dropRaw < 0.4f) {
                alphaFrac = dropRaw / 0.4f;
            } else if (dropRaw <= 0.6f) {
                alphaFrac = 1f;
            } else {
                alphaFrac = (1f - dropRaw) / 0.4f;
            }
            iconPaint.setAlpha(Math.max(0, Math.min(255, Math.round(alphaFrac * 255f))));
            canvas.save();
            canvas.translate(0f, dy);
            canvas.drawPath(arrowPath, iconPaint);
            canvas.restore();
            iconPaint.setAlpha(255);
        } else {
            iconPaint.setAlpha(255);
            canvas.drawPath(trayPath, iconPaint);
            canvas.drawPath(arrowPath, iconPaint);
        }

        // 6. 22-dot colorful radial burst confetti on DONE
        if (burstFraction >= 0f && burstFraction < 1f) {
            float dotHalf = dp(4f);
            float dotRadius = dp(3f);
            float maxRx = dp(150f);
            float maxRy = dp(130f);
            int alpha = Math.max(0, Math.min(255, Math.round((1f - burstFraction) * 255f)));
            float rotDeg = 300f * burstFraction;

            for (int i = 0; i < 22; i++) {
                double angle = (i / 22.0) * (Math.PI * 2.0);
                float px = cx + (float) Math.cos(angle) * maxRx * burstFraction;
                float py = cy + (float) Math.sin(angle) * maxRy * burstFraction;
                dotPaint.setColor(BURST_COLORS[i % BURST_COLORS.length]);
                dotPaint.setAlpha(alpha);

                canvas.save();
                canvas.translate(px, py);
                canvas.rotate(rotDeg);
                dotRect.set(-dotHalf, -dotHalf, dotHalf, dotHalf);
                canvas.drawRoundRect(dotRect, dotRadius, dotRadius, dotPaint);
                canvas.restore();
            }
        }
    }

    private float dp(float v) {
        return TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }
}
