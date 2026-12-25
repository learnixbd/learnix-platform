package com.learnix.app.ui.widget;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.SweepGradient;
import android.util.AttributeSet;
import android.view.View;
import android.view.animation.LinearInterpolator;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;

import com.learnix.app.R;

/**
 * Hardware-accelerated 60fps animated download indicator:
 * - IDLE: Crisp minimal download arrow & tray
 * - DOWNLOADING: Glowing pulse halo + rotating indigo/cyan gradient progress arc + smooth bouncing arrow
 * - COMPLETED: Emerald circle + crisp white checkmark
 */
public class AnimatedDownloadRingView extends View {
    public static final int STATE_IDLE = 0;
    public static final int STATE_DOWNLOADING = 1;
    public static final int STATE_COMPLETED = 2;

    private int state = STATE_IDLE;
    private int progress = 0;
    private int idleIconColor = Color.parseColor("#0F172A");

    private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint arcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint pulsePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint iconPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint doneBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF arcRect = new RectF();
    private final Path iconPath = new Path();

    private ValueAnimator loopAnimator;
    private float phase = 0f; // 0..1 continuous animation phase

    public AnimatedDownloadRingView(Context context) {
        super(context);
        init();
    }

    public AnimatedDownloadRingView(Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    public AnimatedDownloadRingView(Context context, @Nullable AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init();
    }

    private void init() {
        idleIconColor = ContextCompat.getColor(getContext(), R.color.text_primary);
        float d = getResources().getDisplayMetrics().density;

        trackPaint.setStyle(Paint.Style.STROKE);
        trackPaint.setStrokeWidth(2.6f * d);
        trackPaint.setColor(Color.parseColor("#266366F1"));

        arcPaint.setStyle(Paint.Style.STROKE);
        arcPaint.setStrokeCap(Paint.Cap.ROUND);
        arcPaint.setStrokeWidth(2.8f * d);

        pulsePaint.setStyle(Paint.Style.FILL);
        pulsePaint.setColor(Color.parseColor("#1F6366F1"));

        iconPaint.setStyle(Paint.Style.STROKE);
        iconPaint.setStrokeCap(Paint.Cap.ROUND);
        iconPaint.setStrokeJoin(Paint.Join.ROUND);
        iconPaint.setStrokeWidth(2.0f * d);

        doneBgPaint.setStyle(Paint.Style.FILL);
        doneBgPaint.setColor(Color.parseColor("#10B981"));
    }

    public void setIdleIconColor(int color) {
        this.idleIconColor = color;
        invalidate();
    }

    public void setStateAndProgress(int newState, int newProgress) {
        boolean stateChanged = this.state != newState;
        this.state = newState;
        this.progress = Math.max(0, Math.min(100, newProgress));
        if (this.state == STATE_DOWNLOADING) {
            startLoop();
        } else {
            stopLoop();
        }
        if (stateChanged || this.state != STATE_DOWNLOADING) {
            invalidate();
        }
    }

    public int getDownloadState() {
        return state;
    }

    private void startLoop() {
        if (loopAnimator != null && loopAnimator.isRunning()) return;
        loopAnimator = ValueAnimator.ofFloat(0f, 1f);
        loopAnimator.setDuration(1350L);
        loopAnimator.setRepeatCount(ValueAnimator.INFINITE);
        loopAnimator.setInterpolator(new LinearInterpolator());
        loopAnimator.addUpdateListener(anim -> {
            phase = (float) anim.getAnimatedValue();
            invalidate();
        });
        loopAnimator.start();
    }

    private void stopLoop() {
        if (loopAnimator != null) {
            loopAnimator.cancel();
            loopAnimator = null;
        }
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w, h, oldw, oldh);
        if (w > 0 && h > 0) {
            SweepGradient gradient = new SweepGradient(
                    w / 2f,
                    h / 2f,
                    new int[]{
                            Color.parseColor("#4F46E5"),
                            Color.parseColor("#7C3AED"),
                            Color.parseColor("#06B6D4"),
                            Color.parseColor("#10B981"),
                            Color.parseColor("#4F46E5")
                    },
                    null
            );
            arcPaint.setShader(gradient);
        }
    }

    @Override
    protected void onDraw(@NonNull Canvas canvas) {
        super.onDraw(canvas);
        float w = getWidth();
        float h = getHeight();
        if (w <= 0 || h <= 0) return;

        float cx = w / 2f;
        float cy = h / 2f;
        float radius = Math.min(w, h) / 2f;
        float d = getResources().getDisplayMetrics().density;

        if (state == STATE_COMPLETED) {
            float circleR = radius - 1.5f * d;
            canvas.drawCircle(cx, cy, circleR, doneBgPaint);

            iconPaint.setColor(Color.WHITE);
            iconPaint.setStrokeWidth(2.2f * d);
            iconPath.reset();
            iconPath.moveTo(cx - circleR * 0.36f, cy + circleR * 0.02f);
            iconPath.lineTo(cx - circleR * 0.08f, cy + circleR * 0.30f);
            iconPath.lineTo(cx + circleR * 0.40f, cy - circleR * 0.24f);
            canvas.drawPath(iconPath, iconPaint);
            return;
        }

        if (state == STATE_DOWNLOADING) {
            // Breathing pulse halo
            float pulseWave = (float) (0.5 + 0.5 * Math.sin(phase * Math.PI * 2.0));
            pulsePaint.setAlpha((int) (20 + 36 * pulseWave));
            canvas.drawCircle(cx, cy, radius * (0.76f + 0.22f * pulseWave), pulsePaint);

            // Progress ring track & active arc
            float pad = 3.0f * d;
            arcRect.set(cx - radius + pad, cy - radius + pad, cx + radius - pad, cy + radius - pad);
            canvas.drawOval(arcRect, trackPaint);

            if (progress <= 2) {
                float startAngle = -90f + phase * 360f;
                canvas.drawArc(arcRect, startAngle, 95f, false, arcPaint);
            } else {
                float sweep = Math.max(18f, (progress / 100f) * 360f);
                canvas.drawArc(arcRect, -90f, sweep, false, arcPaint);
            }

            // Smooth bouncing arrow inside the ring
            float bounceOffset = (float) (Math.sin(phase * Math.PI * 2.0) * 2.2f * d);
            iconPaint.setColor(Color.parseColor("#4F46E5"));
            iconPaint.setStrokeWidth(2.0f * d);
            float arm = radius * 0.26f;
            float stemTop = cy - radius * 0.30f + bounceOffset;
            float stemBot = cy + radius * 0.24f + bounceOffset;

            iconPath.reset();
            iconPath.moveTo(cx, stemTop);
            iconPath.lineTo(cx, stemBot);
            iconPath.moveTo(cx - arm, stemBot - arm);
            iconPath.lineTo(cx, stemBot);
            iconPath.lineTo(cx + arm, stemBot - arm);
            canvas.drawPath(iconPath, iconPaint);
            return;
        }

        // STATE_IDLE: Clean minimal YouTube-style download icon
        iconPaint.setColor(idleIconColor);
        iconPaint.setStrokeWidth(1.9f * d);
        float arm = radius * 0.28f;
        float stemTop = cy - radius * 0.36f;
        float stemBot = cy + radius * 0.14f;
        float trayY = cy + radius * 0.36f;

        iconPath.reset();
        iconPath.moveTo(cx, stemTop);
        iconPath.lineTo(cx, stemBot);
        iconPath.moveTo(cx - arm, stemBot - arm * 0.92f);
        iconPath.lineTo(cx, stemBot);
        iconPath.lineTo(cx + arm, stemBot - arm * 0.92f);
        iconPath.moveTo(cx - radius * 0.38f, trayY);
        iconPath.lineTo(cx + radius * 0.38f, trayY);
        canvas.drawPath(iconPath, iconPaint);
    }

    @Override
    protected void onDetachedFromWindow() {
        stopLoop();
        super.onDetachedFromWindow();
    }
}
