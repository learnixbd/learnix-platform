package com.learnix.app.ui.profile;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.util.AttributeSet;
import android.view.View;

import androidx.annotation.Nullable;

public class LearnixAvatarView extends View {
    private AvatarConfig config = new AvatarConfig();
    private boolean circular = false;
    private String thumbCategory = null; // null = full avatar
    private int thumbIndex = 0;
    private String thumbColor = "#111827";

    private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path clipPath = new Path();
    private final Path tmpPath = new Path();
    private final RectF tmpRect = new RectF();

    public LearnixAvatarView(Context context) {
        super(context);
        init();
    }

    public LearnixAvatarView(Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    public LearnixAvatarView(Context context, @Nullable AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init();
    }

    private void init() {
        fillPaint.setStyle(Paint.Style.FILL);
        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeCap(Paint.Cap.ROUND);
        strokePaint.setStrokeJoin(Paint.Join.ROUND);
    }

    public void setAvatarConfig(AvatarConfig cfg) {
        this.config = cfg != null ? cfg : new AvatarConfig();
        this.thumbCategory = null;
        invalidate();
    }

    public void setCircular(boolean circular) {
        this.circular = circular;
        invalidate();
    }

    public void setThumbPreview(String category, int index, String color) {
        this.thumbCategory = category;
        this.thumbIndex = index;
        this.thumbColor = color != null ? color : "#111827";
        invalidate();
    }

    private int parseColorSafe(String hex, int fallback) {
        try {
            return Color.parseColor(hex);
        } catch (Exception e) {
            return fallback;
        }
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float w = getWidth();
        float h = getHeight();
        if (w <= 0 || h <= 0) return;

        int save = canvas.save();
        if (circular) {
            clipPath.reset();
            clipPath.addCircle(w / 2f, h / 2f, Math.min(w, h) / 2f, Path.Direction.CW);
            canvas.clipPath(clipPath);
        }

        float size = Math.min(w, h);
        float dx = (w - size) / 2f;
        float dy = (h - size) / 2f;

        if (thumbCategory == null) {
            fillPaint.setColor(parseColorSafe(config.bgColor, Color.parseColor("#A5A6F6")));
            canvas.drawRect(0, 0, w, h, fillPaint);
        }

        canvas.translate(dx, dy);
        float scale = size / 240f;
        canvas.scale(scale, scale);

        if (thumbCategory != null) {
            drawThumb(canvas);
        } else {
            drawFullAvatar(canvas);
        }

        canvas.restoreToCount(save);
    }

    private void drawThumb(Canvas c) {
        if ("pet".equals(thumbCategory) && thumbIndex > 0) {
            int s = c.save();
            c.translate(-86f, -86f);
            c.scale(1.1f, 1.1f);
            drawPet(c, thumbIndex);
            c.restoreToCount(s);
            return;
        }

        int col = parseColorSafe(thumbColor, Color.parseColor("#111827"));
        if ("hair".equals(thumbCategory)) {
            drawHairBack(c, thumbIndex, col);
        }

        // Mini ears & face
        fillPaint.setColor(Color.parseColor("#F7B7B7"));
        c.drawCircle(68, 118, 10, fillPaint);
        c.drawCircle(172, 118, 10, fillPaint);
        fillPaint.setColor(Color.parseColor("#FFC5C5"));
        tmpRect.set(72, 66, 168, 180);
        c.drawRoundRect(tmpRect, 26, 26, fillPaint);

        if ("hair".equals(thumbCategory)) drawHairFront(c, thumbIndex, col);
        else if ("facialHair".equals(thumbCategory)) drawFacialHair(c, thumbIndex, col);
        else if ("beard".equals(thumbCategory)) drawBeard(c, thumbIndex, col);
        else if ("glasses".equals(thumbCategory)) drawGlasses(c, thumbIndex, col);
        else if ("accessory".equals(thumbCategory)) drawAccessory(c, thumbIndex);
        else if ("hat".equals(thumbCategory)) drawHat(c, thumbIndex);
    }

    private void drawFullAvatar(Canvas c) {
        int hairCol = parseColorSafe(config.hairColor, Color.parseColor("#111827"));
        int facialCol = parseColorSafe(config.facialHairColor, Color.parseColor("#111827"));
        int beardCol = parseColorSafe(config.beardColor, Color.parseColor("#111827"));
        int glassesCol = parseColorSafe(config.glassesColor, Color.parseColor("#0F172A"));
        int shirtCol = parseColorSafe(config.shirtColor, Color.parseColor("#0B7B9E"));

        drawHairBack(c, config.hair, hairCol);

        // Neck
        fillPaint.setColor(Color.parseColor("#F4A8A8"));
        tmpRect.set(100, 170, 140, 198);
        c.drawRoundRect(tmpRect, 10, 10, fillPaint);

        // Shirt body
        fillPaint.setColor(shirtCol);
        tmpPath.reset();
        tmpPath.moveTo(58, 240);
        tmpPath.lineTo(68, 202);
        tmpPath.cubicTo(74, 188, 94, 184, 120, 184);
        tmpPath.cubicTo(146, 184, 166, 188, 172, 202);
        tmpPath.lineTo(182, 240);
        tmpPath.close();
        c.drawPath(tmpPath, fillPaint);
        if ("#FFFFFF".equalsIgnoreCase(config.shirtColor)) {
            strokePaint.setColor(Color.parseColor("#CBD5E1"));
            strokePaint.setStrokeWidth(2f);
            c.drawPath(tmpPath, strokePaint);
        }
        tmpRect.set(96, 178, 144, 192);
        c.drawRoundRect(tmpRect, 7, 7, fillPaint);

        // Ears
        fillPaint.setColor(Color.parseColor("#F7B7B7"));
        c.drawCircle(68, 118, 11, fillPaint);
        c.drawCircle(172, 118, 11, fillPaint);

        // Face
        fillPaint.setColor(Color.parseColor("#FFC5C5"));
        tmpRect.set(72, 66, 168, 180);
        c.drawRoundRect(tmpRect, 26, 26, fillPaint);

        // Eyebrows
        strokePaint.setColor(Color.parseColor("#1E293B"));
        strokePaint.setStrokeWidth(5.5f);
        tmpPath.reset();
        tmpPath.moveTo(84, 96);
        tmpPath.quadTo(98, 87, 110, 95);
        c.drawPath(tmpPath, strokePaint);
        tmpPath.reset();
        tmpPath.moveTo(130, 95);
        tmpPath.quadTo(142, 87, 156, 96);
        c.drawPath(tmpPath, strokePaint);

        // Eyes
        fillPaint.setColor(Color.WHITE);
        tmpRect.set(85, 106, 111, 118);
        c.drawRoundRect(tmpRect, 6, 6, fillPaint);
        tmpRect.set(129, 106, 155, 118);
        c.drawRoundRect(tmpRect, 6, 6, fillPaint);

        fillPaint.setColor(Color.parseColor("#111827"));
        c.drawCircle(101, 112, 5, fillPaint);
        c.drawCircle(139, 112, 5, fillPaint);
        fillPaint.setColor(Color.WHITE);
        c.drawCircle(103, 110, 1.6f, fillPaint);
        c.drawCircle(141, 110, 1.6f, fillPaint);

        // Nose
        strokePaint.setColor(Color.parseColor("#D98A8A"));
        strokePaint.setStrokeWidth(3.5f);
        tmpPath.reset();
        tmpPath.moveTo(120, 110);
        tmpPath.lineTo(120, 128);
        tmpPath.cubicTo(120, 132, 126, 133, 126, 129);
        c.drawPath(tmpPath, strokePaint);

        // Beard
        drawBeard(c, config.beard, beardCol);

        // Smile
        strokePaint.setColor(Color.parseColor("#C97C7C"));
        strokePaint.setStrokeWidth(5.5f);
        tmpPath.reset();
        tmpPath.moveTo(100, 152);
        tmpPath.quadTo(122, 158, 142, 145);
        c.drawPath(tmpPath, strokePaint);

        drawFacialHair(c, config.facialHair, facialCol);
        drawHairFront(c, config.hair, hairCol);
        drawGlasses(c, config.glasses, glassesCol);
        drawAccessory(c, config.accessory);
        drawHat(c, config.hat);
        drawPet(c, config.pet);
    }

    private void drawHairBack(Canvas c, int hair, int color) {
        fillPaint.setColor(color);
        if (hair == 1 || hair == 6 || hair == 7 || hair == 8) {
            tmpRect.set(64, 62, 176, 184);
            c.drawRoundRect(tmpRect, 28, 28, fillPaint);
        } else if (hair == 2 || hair == 4) {
            c.drawCircle(72, 86, 24, fillPaint);
            c.drawCircle(168, 86, 24, fillPaint);
            c.drawCircle(68, 122, 22, fillPaint);
            c.drawCircle(172, 122, 22, fillPaint);
            c.drawCircle(92, 60, 24, fillPaint);
            c.drawCircle(148, 60, 24, fillPaint);
            c.drawCircle(120, 54, 26, fillPaint);
        } else if (hair == 5) {
            c.drawCircle(60, 94, 18, fillPaint);
            c.drawCircle(180, 94, 18, fillPaint);
        } else if (hair == 13) {
            c.drawCircle(78, 58, 18, fillPaint);
            c.drawCircle(162, 58, 18, fillPaint);
            tmpRect.set(68, 72, 172, 178);
            c.drawRoundRect(tmpRect, 24, 24, fillPaint);
        } else if (hair == 15) {
            strokePaint.setColor(color);
            strokePaint.setStrokeWidth(14f);
            c.drawLine(74, 96, 52, 162, strokePaint);
            c.drawLine(166, 96, 188, 162, strokePaint);
        }
    }

    private void drawHairFront(Canvas c, int hair, int color) {
        fillPaint.setColor(color);
        tmpPath.reset();
        switch (hair) {
            case 0:
                tmpPath.moveTo(68, 102);
                tmpPath.lineTo(68, 76);
                tmpPath.cubicTo(68, 58, 84, 52, 104, 52);
                tmpPath.cubicTo(110, 46, 126, 46, 146, 52);
                tmpPath.cubicTo(164, 56, 174, 68, 176, 86);
                tmpPath.cubicTo(176, 92, 172, 98, 166, 96);
                tmpPath.cubicTo(150, 92, 122, 86, 106, 72);
                tmpPath.cubicTo(88, 70, 76, 80, 74, 102);
                tmpPath.close();
                c.drawPath(tmpPath, fillPaint);
                tmpRect.set(68, 88, 76, 110);
                c.drawRoundRect(tmpRect, 4, 4, fillPaint);
                tmpRect.set(164, 88, 172, 108);
                c.drawRoundRect(tmpRect, 4, 4, fillPaint);
                break;
            case 2:
                c.drawCircle(92, 64, 18, fillPaint);
                c.drawCircle(120, 58, 20, fillPaint);
                c.drawCircle(148, 64, 18, fillPaint);
                break;
            case 8:
                tmpRect.set(68, 50, 172, 90);
                c.drawRoundRect(tmpRect, 20, 20, fillPaint);
                break;
            case 9:
                c.drawCircle(120, 46, 14, fillPaint);
                tmpPath.moveTo(74, 92);
                tmpPath.cubicTo(74, 60, 94, 54, 120, 54);
                tmpPath.cubicTo(146, 54, 166, 60, 166, 92);
                tmpPath.cubicTo(150, 76, 90, 76, 74, 92);
                tmpPath.close();
                c.drawPath(tmpPath, fillPaint);
                break;
            case 11:
            case 14:
                tmpPath.moveTo(68, 96);
                tmpPath.lineTo(74, 68);
                tmpPath.lineTo(90, 52);
                tmpPath.lineTo(106, 60);
                tmpPath.lineTo(120, 42);
                tmpPath.lineTo(136, 58);
                tmpPath.lineTo(152, 50);
                tmpPath.lineTo(166, 70);
                tmpPath.lineTo(172, 96);
                tmpPath.cubicTo(152, 78, 88, 78, 68, 96);
                tmpPath.close();
                c.drawPath(tmpPath, fillPaint);
                break;
            default:
                tmpPath.moveTo(68, 96);
                tmpPath.cubicTo(68, 56, 92, 48, 120, 48);
                tmpPath.cubicTo(148, 48, 172, 56, 172, 96);
                tmpPath.cubicTo(156, 76, 84, 76, 68, 96);
                tmpPath.close();
                c.drawPath(tmpPath, fillPaint);
                break;
        }
    }

    private void drawFacialHair(Canvas c, int style, int color) {
        fillPaint.setColor(color);
        if (style == 1) {
            tmpRect.set(98, 142, 116, 147);
            c.drawRoundRect(tmpRect, 2.5f, 2.5f, fillPaint);
            tmpRect.set(124, 142, 142, 147);
            c.drawRoundRect(tmpRect, 2.5f, 2.5f, fillPaint);
        } else if (style == 2) {
            tmpRect.set(115, 160, 125, 168);
            c.drawRoundRect(tmpRect, 3, 3, fillPaint);
        } else if (style == 3) {
            tmpPath.reset();
            tmpPath.moveTo(90, 144);
            tmpPath.cubicTo(98, 152, 112, 150, 120, 143);
            tmpPath.cubicTo(128, 150, 142, 152, 150, 144);
            tmpPath.cubicTo(146, 158, 128, 160, 120, 151);
            tmpPath.cubicTo(112, 160, 94, 158, 90, 144);
            tmpPath.close();
            c.drawPath(tmpPath, fillPaint);
        }
    }

    private void drawBeard(Canvas c, int style, int color) {
        fillPaint.setColor(color);
        tmpPath.reset();
        if (style == 1 || style == 4) {
            tmpPath.moveTo(72, 138);
            tmpPath.lineTo(72, 154);
            tmpPath.cubicTo(72, 174, 90, 182, 120, 182);
            tmpPath.cubicTo(150, 182, 168, 174, 168, 154);
            tmpPath.lineTo(168, 138);
            tmpPath.lineTo(157, 138);
            tmpPath.lineTo(157, 150);
            tmpPath.cubicTo(157, 163, 144, 169, 120, 169);
            tmpPath.cubicTo(96, 169, 83, 163, 83, 150);
            tmpPath.lineTo(83, 138);
            tmpPath.close();
            c.drawPath(tmpPath, fillPaint);
        } else if (style == 2) {
            tmpPath.moveTo(72, 134);
            tmpPath.lineTo(72, 156);
            tmpPath.cubicTo(72, 184, 94, 196, 120, 196);
            tmpPath.cubicTo(146, 196, 168, 184, 168, 156);
            tmpPath.lineTo(168, 134);
            tmpPath.lineTo(156, 134);
            tmpPath.lineTo(156, 150);
            tmpPath.cubicTo(156, 164, 144, 170, 120, 170);
            tmpPath.cubicTo(96, 170, 84, 164, 84, 150);
            tmpPath.lineTo(84, 134);
            tmpPath.close();
            c.drawPath(tmpPath, fillPaint);
        } else if (style == 3 || style == 5) {
            tmpPath.moveTo(96, 160);
            tmpPath.lineTo(120, 190);
            tmpPath.lineTo(144, 160);
            tmpPath.close();
            c.drawPath(tmpPath, fillPaint);
        }
    }

    private void drawGlasses(Canvas c, int style, int color) {
        if (style == 0) return;
        boolean sun = style >= 8;
        fillPaint.setColor(sun ? Color.parseColor("#111827") : Color.argb(46, 255, 255, 255));
        strokePaint.setColor(color);
        strokePaint.setStrokeWidth(style % 2 == 0 ? 4f : 3f);

        if (style == 1 || style == 2 || style == 5 || style == 9 || style == 10) {
            float r = style == 5 ? 16f : 14f;
            c.drawCircle(98, 112, r, fillPaint);
            c.drawCircle(142, 112, r, fillPaint);
            c.drawCircle(98, 112, r, strokePaint);
            c.drawCircle(142, 112, r, strokePaint);
            c.drawLine(98 + r, 112, 142 - r, 112, strokePaint);
            c.drawLine(72, 110, 98 - r, 112, strokePaint);
            c.drawLine(142 + r, 112, 168, 110, strokePaint);
        } else {
            float rx = (style == 7 || style == 8) ? 8f : 5f;
            tmpRect.set(82, 99, 114, 123);
            c.drawRoundRect(tmpRect, rx, rx, fillPaint);
            c.drawRoundRect(tmpRect, rx, rx, strokePaint);
            tmpRect.set(126, 99, 158, 123);
            c.drawRoundRect(tmpRect, rx, rx, fillPaint);
            c.drawRoundRect(tmpRect, rx, rx, strokePaint);
            c.drawLine(114, 109, 126, 109, strokePaint);
            c.drawLine(72, 108, 82, 108, strokePaint);
            c.drawLine(158, 108, 168, 108, strokePaint);
        }
    }

    private void drawAccessory(Canvas c, int acc) {
        if (acc == 0) return;
        int band = acc == 1 ? Color.parseColor("#1E3A8A") : (acc == 2 ? Color.parseColor("#EA580C") : Color.parseColor("#15803D"));
        int cup = acc == 1 ? Color.parseColor("#3B82F6") : (acc == 2 ? Color.parseColor("#FACC15") : Color.parseColor("#22C55E"));

        strokePaint.setColor(band);
        strokePaint.setStrokeWidth(9f);
        tmpPath.reset();
        tmpPath.moveTo(64, 114);
        tmpPath.cubicTo(64, 60, 90, 44, 120, 44);
        tmpPath.cubicTo(150, 44, 176, 60, 176, 114);
        c.drawPath(tmpPath, strokePaint);

        fillPaint.setColor(cup);
        strokePaint.setStrokeWidth(3f);
        tmpRect.set(52, 102, 68, 134);
        c.drawRoundRect(tmpRect, 8, 8, fillPaint);
        c.drawRoundRect(tmpRect, 8, 8, strokePaint);
        tmpRect.set(172, 102, 188, 134);
        c.drawRoundRect(tmpRect, 8, 8, fillPaint);
        c.drawRoundRect(tmpRect, 8, 8, strokePaint);
    }

    private void drawHat(Canvas c, int hat) {
        if (hat == 0) return;
        switch (hat) {
            case 1: // Red cap
            case 2: // White cap
            case 3: // Black cap
                int main = hat == 1 ? Color.parseColor("#DC2626") : (hat == 2 ? Color.parseColor("#F8FAFC") : Color.parseColor("#1E293B"));
                int brim = hat == 1 ? Color.parseColor("#991B1B") : (hat == 2 ? Color.parseColor("#CBD5E1") : Color.parseColor("#0F172A"));
                fillPaint.setColor(main);
                tmpRect.set(68, 40, 172, 114);
                c.drawArc(tmpRect, 180, 180, true, fillPaint);
                fillPaint.setColor(brim);
                tmpRect.set(62, 74, 184, 88);
                c.drawRoundRect(tmpRect, 7, 7, fillPaint);
                break;
            case 4: // Astronaut helmet
                strokePaint.setColor(Color.parseColor("#E2E8F0"));
                strokePaint.setStrokeWidth(10f);
                c.drawCircle(120, 112, 64, strokePaint);
                break;
            case 5: // Orange headband
                fillPaint.setColor(Color.parseColor("#FB923C"));
                tmpRect.set(68, 68, 172, 86);
                c.drawRoundRect(tmpRect, 9, 9, fillPaint);
                fillPaint.setColor(Color.parseColor("#FEF08A"));
                c.drawCircle(120, 77, 5, fillPaint);
                break;
            case 6: // Pink sunhat
                fillPaint.setColor(Color.parseColor("#DB2777"));
                tmpRect.set(50, 66, 190, 90);
                c.drawOval(tmpRect, fillPaint);
                fillPaint.setColor(Color.parseColor("#EC4899"));
                tmpRect.set(80, 42, 160, 110);
                c.drawArc(tmpRect, 180, 180, true, fillPaint);
                break;
            case 7: // Blue bow
                fillPaint.setColor(Color.parseColor("#38BDF8"));
                c.drawCircle(140, 62, 10, fillPaint);
                fillPaint.setColor(Color.parseColor("#0284C7"));
                c.drawCircle(156, 66, 10, fillPaint);
                break;
            case 8: // Space visor
                strokePaint.setColor(Color.parseColor("#1E3A8A"));
                strokePaint.setStrokeWidth(14f);
                tmpPath.reset();
                tmpPath.moveTo(64, 114);
                tmpPath.cubicTo(64, 56, 88, 42, 120, 42);
                tmpPath.cubicTo(152, 42, 176, 56, 176, 114);
                c.drawPath(tmpPath, strokePaint);
                break;
            case 9: // Crown
                fillPaint.setColor(Color.parseColor("#FACC15"));
                tmpPath.reset();
                tmpPath.moveTo(86, 74);
                tmpPath.lineTo(92, 44);
                tmpPath.lineTo(108, 60);
                tmpPath.lineTo(120, 38);
                tmpPath.lineTo(132, 60);
                tmpPath.lineTo(148, 44);
                tmpPath.lineTo(154, 74);
                tmpPath.close();
                c.drawPath(tmpPath, fillPaint);
                break;
            case 10:
            case 11: // Beanies
                fillPaint.setColor(hat == 10 ? Color.parseColor("#6366F1") : Color.parseColor("#7C3AED"));
                tmpRect.set(68, 38, 172, 114);
                c.drawArc(tmpRect, 180, 180, true, fillPaint);
                fillPaint.setColor(hat == 10 ? Color.parseColor("#4338CA") : Color.parseColor("#5B21B6"));
                tmpRect.set(66, 72, 174, 86);
                c.drawRoundRect(tmpRect, 7, 7, fillPaint);
                if (hat == 11) {
                    fillPaint.setColor(Color.parseColor("#FACC15"));
                    c.drawCircle(152, 79, 5, fillPaint);
                }
                break;
            case 12: // Sport visor
                fillPaint.setColor(Color.parseColor("#2563EB"));
                tmpRect.set(68, 64, 172, 80);
                c.drawRoundRect(tmpRect, 8, 8, fillPaint);
                fillPaint.setColor(Color.parseColor("#93C5FD"));
                tmpRect.set(86, 68, 154, 76);
                c.drawRoundRect(tmpRect, 4, 4, fillPaint);
                break;
            case 13: // Pink fedora
                fillPaint.setColor(Color.parseColor("#F472B6"));
                tmpRect.set(58, 72, 182, 82);
                c.drawRoundRect(tmpRect, 5, 5, fillPaint);
                fillPaint.setColor(Color.parseColor("#EC4899"));
                tmpRect.set(84, 46, 156, 74);
                c.drawRoundRect(tmpRect, 8, 8, fillPaint);
                break;
            case 14: // Straw sunhat
                fillPaint.setColor(Color.parseColor("#D97706"));
                tmpRect.set(48, 66, 192, 90);
                c.drawOval(tmpRect, fillPaint);
                fillPaint.setColor(Color.parseColor("#F59E0B"));
                tmpRect.set(82, 40, 158, 110);
                c.drawArc(tmpRect, 180, 180, true, fillPaint);
                break;
        }
    }

    private void drawPet(Canvas c, int pet) {
        if (pet == 1) {
            fillPaint.setColor(Color.parseColor("#FACC15"));
            c.drawCircle(196, 194, 16, fillPaint);
            fillPaint.setColor(Color.parseColor("#111827"));
            c.drawCircle(190, 192, 2.5f, fillPaint);
            c.drawCircle(202, 192, 2.5f, fillPaint);
            fillPaint.setColor(Color.WHITE);
            tmpRect.set(180, 200, 212, 218);
            c.drawArc(tmpRect, 0, 180, true, fillPaint);
        } else if (pet == 2) {
            fillPaint.setColor(Color.WHITE);
            c.drawCircle(195, 196, 18, fillPaint);
            strokePaint.setColor(Color.parseColor("#CBD5E1"));
            strokePaint.setStrokeWidth(2f);
            c.drawCircle(195, 196, 18, strokePaint);
            fillPaint.setColor(Color.parseColor("#111827"));
            c.drawCircle(189, 193, 2.5f, fillPaint);
            c.drawCircle(201, 193, 2.5f, fillPaint);
            fillPaint.setColor(Color.parseColor("#F472B6"));
            c.drawCircle(195, 203, 3.5f, fillPaint);
        }
    }
}
