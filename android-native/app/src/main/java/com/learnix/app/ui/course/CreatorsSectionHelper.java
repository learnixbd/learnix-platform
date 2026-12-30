package com.learnix.app.ui.course;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.core.content.res.ResourcesCompat;

import com.bumptech.glide.Glide;
import com.bumptech.glide.load.resource.bitmap.CircleCrop;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.data.Models;
import com.learnix.app.ui.MainActivity;

import java.util.ArrayList;
import java.util.List;

/**
 * 1:1 Native Renderer for the "Creators" and "Teachers" rounded white figure cards
 * matching `Learnix home redesign.html`:
 * - Section header `<h2>Creators <small>See all</small></h2>` & `<h2>Teachers <small>See all</small></h2>`
 * - `112dp` wide white cards (`border-radius: 20dp`, `padding: 12dp 8dp`, soft purple shadow)
 * - `76dp` circular avatars; Teachers (`figure.t`) feature a `2dp` `#8B46F6` purple ring with `3dp` inner padding
 * - `12sp` Plus Jakarta Sans Bold centered caption
 */
public final class CreatorsSectionHelper {
    private static Models.CreatorsDirectoryResponse cachedDirectory = null;
    private static boolean showCreatorsRow = true;
    private static boolean showTeachersRow = true;

    private CreatorsSectionHelper() {}

    public static void applyPlatformVisibility(Context context, LinearLayout targetContainer, boolean creatorsOn, boolean teachersOn) {
        showCreatorsRow = creatorsOn;
        showTeachersRow = teachersOn;
        if (context != null && targetContainer != null) {
            renderRows(context, targetContainer, cachedDirectory != null ? cachedDirectory : buildFallbackDirectory());
        }
    }

    public static void populateInto(Context context, LinearLayout targetContainer) {
        if (context == null || targetContainer == null) return;
        if (cachedDirectory != null) {
            renderRows(context, targetContainer, cachedDirectory);
        } else {
            renderRows(context, targetContainer, buildFallbackDirectory());
        }

        ApiClient.get("/courses/creators", Models.CreatorsDirectoryResponse.class,
                new ApiClient.Callback<Models.CreatorsDirectoryResponse>() {
                    @Override
                    public void onSuccess(Models.CreatorsDirectoryResponse data) {
                        if (data == null) return;
                        cachedDirectory = data;
                        renderRows(context, targetContainer, data);
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        // Keep fallback cards active
                    }
                });
    }

    private static void renderRows(Context ctx, LinearLayout container, Models.CreatorsDirectoryResponse dir) {
        container.removeAllViews();
        if (dir == null) return;

        if (showCreatorsRow && dir.creators != null && !dir.creators.isEmpty()) {
            addFigureCardRowSection(ctx, container, "Creators", dir.creators, false);
        }
        if (showTeachersRow && dir.teachers != null && !dir.teachers.isEmpty()) {
            addFigureCardRowSection(ctx, container, "Teachers", dir.teachers, true);
        }
    }

    private static void addFigureCardRowSection(
            Context ctx,
            LinearLayout parent,
            String sectionTitle,
            List<Models.CreatorProfile> items,
            boolean isTeacherRow
    ) {
        boolean isDark = ThemeManager.isDarkMode(ctx);
        Typeface fontExtraBold = ResourcesCompat.getFont(ctx, R.font.plus_jakarta_sans_extrabold);
        Typeface fontBold = ResourcesCompat.getFont(ctx, R.font.plus_jakarta_sans_bold);

        // <h2>Section <small>See all</small></h2>
        LinearLayout headerRow = new LinearLayout(ctx);
        headerRow.setOrientation(LinearLayout.HORIZONTAL);
        headerRow.setGravity(Gravity.CENTER_VERTICAL);
        headerRow.setPadding(dp(ctx, 18), dp(ctx, 24), dp(ctx, 18), dp(ctx, 12));

        TextView titleTv = new TextView(ctx);
        titleTv.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        titleTv.setText(sectionTitle);
        titleTv.setTextColor(Color.parseColor(isDark ? "#EFECFA" : "#17122E"));
        titleTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19f);
        if (fontExtraBold != null) {
            titleTv.setTypeface(fontExtraBold);
        } else {
            titleTv.setTypeface(Typeface.DEFAULT_BOLD);
        }
        headerRow.addView(titleTv);

        TextView seeAllTv = new TextView(ctx);
        seeAllTv.setText("See all");
        seeAllTv.setTextColor(Color.parseColor(isDark ? "#C4B5FD" : "#6A1FE8"));
        seeAllTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        if (fontBold != null) {
            seeAllTv.setTypeface(fontBold);
        } else {
            seeAllTv.setTypeface(Typeface.DEFAULT_BOLD);
        }
        seeAllTv.setPadding(dp(ctx, 11), dp(ctx, 5), dp(ctx, 11), dp(ctx, 5));
        GradientDrawable seeAllPill = new GradientDrawable();
        seeAllPill.setCornerRadius(dp(ctx, 30));
        seeAllPill.setColor(Color.parseColor(isDark ? "#2A204D" : "#EFE8FF"));
        seeAllTv.setBackground(seeAllPill);
        seeAllTv.setOnClickListener(v -> {
            if (!items.isEmpty()) {
                Models.CreatorProfile first = items.get(0);
                if (ctx instanceof MainActivity && !isTeacherRow) {
                    ((MainActivity) ctx).navigateToCourses();
                } else {
                    Intent intent = new Intent(ctx, CreatorCoursesActivity.class);
                    intent.putExtra("slug", first.slug);
                    intent.putExtra("name", first.name);
                    intent.putExtra("kind", first.kind);
                    ctx.startActivity(intent);
                }
            }
        });
        headerRow.addView(seeAllTv);
        parent.addView(headerRow);

        // <div class="row">
        HorizontalScrollView hsv = new HorizontalScrollView(ctx);
        hsv.setHorizontalScrollBarEnabled(false);
        hsv.setClipToPadding(false);
        hsv.setClipChildren(false);
        hsv.setPadding(dp(ctx, 18), dp(ctx, 2), dp(ctx, 18), dp(ctx, 8));

        LinearLayout row = new LinearLayout(ctx);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setClipToPadding(false);
        row.setClipChildren(false);

        for (int i = 0; i < items.size(); i++) {
            Models.CreatorProfile item = items.get(i);

            // <figure class="c" / "t">: flex: 0 0 112px; background: #fff; border-radius: 20px; padding: 12px 8px;
            LinearLayout figureCard = new LinearLayout(ctx);
            figureCard.setOrientation(LinearLayout.VERTICAL);
            figureCard.setGravity(Gravity.CENTER_HORIZONTAL);
            LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
                    dp(ctx, 112), ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i > 0) cardLp.setMarginStart(dp(ctx, 12));
            figureCard.setLayoutParams(cardLp);
            figureCard.setPadding(dp(ctx, 8), dp(ctx, 16), dp(ctx, 8), dp(ctx, 16));

            GradientDrawable cardBg = new GradientDrawable();
            cardBg.setCornerRadius(dp(ctx, 24));
            cardBg.setColor(Color.parseColor(isDark ? "#1A1430" : "#FFFFFF"));
            cardBg.setStroke(dp(ctx, 1), Color.parseColor(isDark ? "#2C2450" : "#EBE5FA"));
            figureCard.setBackground(cardBg);
            figureCard.setElevation(dp(ctx, 3));

            if (isTeacherRow) {
                // .t img { width: 76px; height: 76px; padding: 3px; border: 2px solid #8b46f6; border-radius: 50%; }
                FrameLayout purpleRing = new FrameLayout(ctx);
                int outerPx = dp(ctx, 76);
                purpleRing.setLayoutParams(new LinearLayout.LayoutParams(outerPx, outerPx));
                int padPx = dp(ctx, 4);
                purpleRing.setPadding(padPx, padPx, padPx, padPx);
                GradientDrawable ringDrawable = new GradientDrawable();
                ringDrawable.setShape(GradientDrawable.OVAL);
                ringDrawable.setColor(Color.TRANSPARENT);
                ringDrawable.setStroke(dp(ctx, 2), Color.parseColor("#8B46F6"));
                purpleRing.setBackground(ringDrawable);

                FrameLayout innerAvatar = buildCircularCreatorBadge(ctx, item, 68);
                innerAvatar.setLayoutParams(new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                purpleRing.addView(innerAvatar);
                figureCard.addView(purpleRing);
            } else {
                FrameLayout badgeView = buildCircularCreatorBadge(ctx, item, 76);
                figureCard.addView(badgeView);
            }

            // <figcaption>
            TextView nameTv = new TextView(ctx);
            LinearLayout.LayoutParams nameLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            nameLp.topMargin = dp(ctx, 8);
            nameTv.setLayoutParams(nameLp);
            nameTv.setGravity(Gravity.CENTER);
            nameTv.setMaxLines(2);
            nameTv.setMinLines(2);
            nameTv.setEllipsize(TextUtils.TruncateAt.END);
            nameTv.setLineSpacing(0f, 1.12f);
            nameTv.setText(item.name != null ? item.name : "");
            nameTv.setTextColor(Color.parseColor(isDark ? "#F5F3FF" : "#17122E"));
            nameTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            if (fontBold != null) {
                nameTv.setTypeface(fontBold);
            } else {
                nameTv.setTypeface(Typeface.DEFAULT_BOLD);
            }
            figureCard.addView(nameTv);

            figureCard.setOnClickListener(v -> {
                Intent intent = new Intent(ctx, CreatorCoursesActivity.class);
                intent.putExtra("slug", item.slug);
                intent.putExtra("name", item.name);
                intent.putExtra("kind", item.kind);
                ctx.startActivity(intent);
            });

            row.addView(figureCard);
        }

        hsv.addView(row);
        parent.addView(hsv);
    }

    public static FrameLayout buildCircularCreatorBadge(
            Context ctx,
            Models.CreatorProfile item,
            int sizeDp
    ) {
        int px = dp(ctx, sizeDp);
        FrameLayout circle = new FrameLayout(ctx);
        circle.setLayoutParams(new LinearLayout.LayoutParams(px, px));

        boolean isCreator = "CREATOR".equalsIgnoreCase(item.kind);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);

        int fillColor = Color.parseColor("#F5F2FF");
        if (!isCreator && item.badgeBg != null && item.badgeBg.startsWith("#")) {
            try {
                fillColor = Color.parseColor(item.badgeBg);
            } catch (Exception ignored) {
                fillColor = Color.parseColor("#EDE9FE");
            }
        }
        bg.setColor(fillColor);
        bg.setStroke(dp(ctx, 1), Color.parseColor("#1F6A1FE8"));
        circle.setBackground(bg);

        if (item.avatarUrl != null && !item.avatarUrl.trim().isEmpty()) {
            ImageView iv = new ImageView(ctx);
            iv.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            Glide.with(ctx)
                    .load(ApiClient.resolveUrl(item.avatarUrl))
                    .transform(new CircleCrop())
                    .into(iv);
            circle.addView(iv);
            return circle;
        }

        TextView label = new TextView(ctx);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        label.setLayoutParams(lp);
        label.setGravity(Gravity.CENTER);
        Typeface fontBold = ResourcesCompat.getFont(ctx, R.font.plus_jakarta_sans_extrabold);
        label.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);

        String slug = item.slug != null ? item.slug.toLowerCase() : "";
        if ("acs".equals(slug)) {
            label.setText("ACS");
            label.setTextColor(Color.parseColor("#17122E"));
            label.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeDp * 0.24f);
        } else if ("udvash".equals(slug) || "udvas".equals(slug)) {
            label.setText("Udvash");
            label.setTextColor(Color.parseColor("#DC2626"));
            label.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeDp * 0.19f);
        } else if ("redwans-method".equals(slug)) {
            label.setText("RM");
            label.setTextColor(Color.parseColor("#0284C7"));
            label.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeDp * 0.26f);
        } else if ("fahads-tutorial".equals(slug)) {
            label.setText("FT");
            label.setTextColor(Color.parseColor("#059669"));
            label.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeDp * 0.26f);
        } else if ("10ms".equals(slug)) {
            label.setText("10MS");
            label.setTextColor(Color.parseColor("#E11D48"));
            label.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeDp * 0.22f);
        } else if (slug.contains("hulken")) {
            label.setText("H");
            label.setTextColor(Color.parseColor("#6A1FE8"));
            label.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeDp * 0.28f);
        } else {
            String initials = extractInitials(item.name);
            label.setText(initials);
            int txtColor = Color.parseColor("#4C1BB8");
            if ("#0F2460".equalsIgnoreCase(item.badgeBg) || "#1E3A8A".equalsIgnoreCase(item.badgeBg)) {
                txtColor = Color.WHITE;
            } else if (item.accentColor != null && item.accentColor.startsWith("#")) {
                try {
                    txtColor = Color.parseColor(item.accentColor);
                } catch (Exception ignored) {
                }
            }
            label.setTextColor(txtColor);
            label.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeDp * 0.24f);
        }

        circle.addView(label);
        return circle;
    }

    private static String extractInitials(String name) {
        if (name == null || name.trim().isEmpty()) return "LX";
        String[] parts = name.trim().split("\\s+");
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (p.endsWith(".")) continue;
            if (!p.isEmpty()) {
                sb.append(Character.toUpperCase(p.charAt(0)));
                if (sb.length() >= 2) break;
            }
        }
        return sb.length() > 0 ? sb.toString() : name.substring(0, 1).toUpperCase();
    }

    private static Models.CreatorsDirectoryResponse buildFallbackDirectory() {
        Models.CreatorsDirectoryResponse d = new Models.CreatorsDirectoryResponse();
        d.creators = new ArrayList<>();
        d.creators.add(makeItem("acs", "Acs", "CREATOR", "#FFFFFF", "#6A1FE8"));
        d.creators.add(makeItem("acs-future-school", "Acs Future School", "CREATOR", "#FFFFFF", "#0284C7"));
        d.creators.add(makeItem("fahads-tutorial", "Fahad's Tutorial", "CREATOR", "#FFFFFF", "#059669"));
        d.creators.add(makeItem("redwans-method", "Redwan's Method", "CREATOR", "#FFFFFF", "#0284C7"));
        d.creators.add(makeItem("hulkenstein", "HulkenStein", "CREATOR", "#FFFFFF", "#7C3AED"));

        d.teachers = new ArrayList<>();
        d.teachers.add(makeItem("abhi-datta-tushar", "Abhi Datta Tushar", "TEACHER", "#EDE9FE", "#4C1BB8"));
        d.teachers.add(makeItem("kazi-rakibul-hasan", "Kazi Rakibul Hasan", "TEACHER", "#F1F5F9", "#7F1D1D"));
        d.teachers.add(makeItem("fahad-hussain", "Fahad Hussain", "TEACHER", "#E0F2FE", "#0369A1"));
        return d;
    }

    private static Models.CreatorProfile makeItem(
            String slug,
            String name,
            String kind,
            String badgeBg,
            String accentColor
    ) {
        Models.CreatorProfile p = new Models.CreatorProfile();
        p.slug = slug;
        p.name = name;
        p.kind = kind;
        p.badgeBg = badgeBg;
        p.accentColor = accentColor;
        return p;
    }

    private static int dp(Context ctx, float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, ctx.getResources().getDisplayMetrics()));
    }
}
