package com.example.frontend.ui.custom;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.SweepGradient;
import android.util.AttributeSet;
import android.view.View;
import android.view.animation.LinearInterpolator;

public class RadarPulseView extends View {

    private Paint circlePaint;
    private Paint linePaint;
    private Paint sweepPaint;
    private Paint dotPaint;

    private float sweepAngle = 0f;
    private ValueAnimator animator;

    public RadarPulseView(Context context) {
        super(context);
        init();
    }

    public RadarPulseView(Context context, AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    private void init() {
        circlePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        circlePaint.setStyle(Paint.Style.STROKE);
        circlePaint.setColor(Color.parseColor("#2A3B50"));
        circlePaint.setStrokeWidth(2f);
        circlePaint.setPathEffect(new DashPathEffect(new float[]{8f, 8f}, 0));

        linePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        linePaint.setStyle(Paint.Style.STROKE);
        linePaint.setColor(Color.parseColor("#192A3D"));
        linePaint.setStrokeWidth(2f);

        sweepPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        sweepPaint.setStyle(Paint.Style.FILL);

        dotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        dotPaint.setStyle(Paint.Style.FILL);

        animator = ValueAnimator.ofFloat(0f, 360f);
        animator.setDuration(3000);
        animator.setRepeatCount(ValueAnimator.INFINITE);
        animator.setInterpolator(new LinearInterpolator());
        animator.addUpdateListener(animation -> {
            sweepAngle = (float) animation.getAnimatedValue();
            invalidate();
        });
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (animator != null && !animator.isRunning()) {
            animator.start();
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        if (animator != null) {
            animator.cancel();
        }
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);

        float cx = getWidth() / 2f;
        float cy = getHeight() / 2f;
        float maxRadius = Math.min(cx, cy) * 0.85f;

        // Draw crosshairs
        canvas.drawLine(cx - maxRadius, cy, cx + maxRadius, cy, linePaint);
        canvas.drawLine(cx, cy - maxRadius, cx, cy + maxRadius, linePaint);

        // Draw concentric circles
        canvas.drawCircle(cx, cy, maxRadius * 0.33f, circlePaint);
        canvas.drawCircle(cx, cy, maxRadius * 0.66f, circlePaint);
        canvas.drawCircle(cx, cy, maxRadius, circlePaint);

        // Draw sweeping radar gradient
        int[] colors = new int[]{Color.TRANSPARENT, Color.parseColor("#3010B981"), Color.parseColor("#6010B981")};
        float[] positions = new float[]{0f, 0.75f, 1f};
        SweepGradient gradient = new SweepGradient(cx, cy, colors, positions);

        canvas.save();
        canvas.rotate(sweepAngle, cx, cy);
        sweepPaint.setShader(gradient);
        canvas.drawCircle(cx, cy, maxRadius, sweepPaint);
        canvas.restore();

        // Draw blips (simulated ESP32 nodes)
        dotPaint.setColor(Color.parseColor("#10B981"));
        canvas.drawCircle(cx + maxRadius * 0.45f, cy - maxRadius * 0.25f, 6f, dotPaint);

        dotPaint.setColor(Color.parseColor("#67DDEB"));
        canvas.drawCircle(cx - maxRadius * 0.5f, cy + maxRadius * 0.35f, 5f, dotPaint);

        // Center dot
        dotPaint.setColor(Color.parseColor("#10B981"));
        canvas.drawCircle(cx, cy, 8f, dotPaint);
    }
}
