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

import androidx.core.content.ContextCompat;

import com.bumptech.glide.Glide;
import com.bumptech.glide.load.resource.bitmap.CircleCrop;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.data.Models;

import java.util.ArrayList;
import java.util.List;

/**
 * Shared native Android renderer for the "Creators" and "Teachers" circular horizontal rows
 * shown on both HomeFragment and CoursesFragment. Tapping any avatar opens CreatorCoursesActivity.
 */
public final class CreatorsSectionHelper {
    private static Models.CreatorsDirectoryResponse cachedDirectory = null;

    private CreatorsSectionHelper() {}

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
                        // Keep clean fallback avatars
                    }
                });
    }

    private static void renderRows(Context ctx, LinearLayout container, Models.CreatorsDirectoryResponse dir) {
        container.removeAllViews();
        if (dir == null) return;

        if (dir.creators != null && !dir.creators.isEmpty()) {
            addHorizontalAvatarSection(ctx, container, "Creators", dir.creators);
        }
        if (dir.teachers != null && !dir.teachers.isEmpty()) {
            addHorizontalAvatarSection(ctx, container, "Teachers", dir.teachers);
        }
    }

    private static void addHorizontalAvatarSection(
            Context ctx,
            LinearLayout parent,
            String sectionTitle,
            List<Models.CreatorProfile> items
    ) {
        TextView header = new TextView(ctx);
        header.setText(sectionTitle);
        header.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
        header.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f);
        header.setTypeface(Typeface.DEFAULT_BOLD);
        header.setPadding(dp(ctx, 16), dp(ctx, 18), dp(ctx, 16), dp(ctx, 10));
        parent.addView(header);

        HorizontalScrollView hsv = new HorizontalScrollView(ctx);
        hsv.setHorizontalScrollBarEnabled(false);
        hsv.setClipToPadding(false);
        hsv.setPadding(dp(ctx, 16), 0, dp(ctx, 16), dp(ctx, 4));

        LinearLayout row = new LinearLayout(ctx);
        row.setOrientation(LinearLayout.HORIZONTAL);

        for (int i = 0; i < items.size(); i++) {
            Models.CreatorProfile item = items.get(i);
            LinearLayout cell = new LinearLayout(ctx);
            cell.setOrientation(LinearLayout.VERTICAL);
            cell.setGravity(Gravity.CENTER_HORIZONTAL);
            LinearLayout.LayoutParams cellLp = new LinearLayout.LayoutParams(
                    dp(ctx, 90), ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i > 0) cellLp.setMarginStart(dp(ctx, 12));
            cell.setLayoutParams(cellLp);

            FrameLayout badgeView = buildCircularCreatorBadge(ctx, item, 76);
            cell.addView(badgeView);

            TextView nameTv = new TextView(ctx);
            LinearLayout.LayoutParams nameLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            nameLp.topMargin = dp(ctx, 7);
            nameTv.setLayoutParams(nameLp);
            nameTv.setGravity(Gravity.CENTER);
            nameTv.setMaxLines(2);
            nameTv.setEllipsize(TextUtils.TruncateAt.END);
            nameTv.setText(item.name != null ? item.name : "");
            nameTv.setTextColor(ContextCompat.getColor(ctx, R.color.text_secondary));
            nameTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            nameTv.setTypeface(Typeface.DEFAULT_BOLD);
            cell.addView(nameTv);

            cell.setOnClickListener(v -> {
                Intent intent = new Intent(ctx, CreatorCoursesActivity.class);
                intent.putExtra("slug", item.slug);
                intent.putExtra("name", item.name);
                intent.putExtra("kind", item.kind);
                ctx.startActivity(intent);
            });

            row.addView(cell);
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

        int fillColor = Color.WHITE;
        if (!isCreator && item.badgeBg != null && item.badgeBg.startsWith("#")) {
            try {
                fillColor = Color.parseColor(item.badgeBg);
            } catch (Exception ignored) {
                fillColor = Color.parseColor("#E2E8F0");
            }
        }
        bg.setColor(fillColor);
        bg.setStroke(dp(ctx, 1), Color.parseColor("#2694A3B8"));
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
        label.setTypeface(Typeface.DEFAULT_BOLD);

        String slug = item.slug != null ? item.slug.toLowerCase() : "";
        if ("acs".equals(slug)) {
            label.setText("ACS");
            label.setTextColor(Color.parseColor("#0F172A"));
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
            label.setTextColor(Color.parseColor("#7C3AED"));
            label.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeDp * 0.28f);
        } else {
            String initials = extractInitials(item.name);
            label.setText(initials);
            int txtColor = Color.parseColor("#0F172A");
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
        d.creators.add(makeItem("acs", "ACS", "CREATOR", "#FFFFFF", "#0284C7"));
        d.creators.add(makeItem("udvash", "Udvash", "CREATOR", "#FFFFFF", "#DC2626"));
        d.creators.add(makeItem("redwans-method", "Redwan's Method", "CREATOR", "#FFFFFF", "#0284C7"));
        d.creators.add(makeItem("fahads-tutorial", "Fahad's Tutorial", "CREATOR", "#FFFFFF", "#059669"));
        d.creators.add(makeItem("10ms", "10MS", "CREATOR", "#FFFFFF", "#E11D48"));
        d.creators.add(makeItem("hulkenstein", "Hulkenstein", "CREATOR", "#FFFFFF", "#7C3AED"));

        d.teachers = new ArrayList<>();
        d.teachers.add(makeItem("abhi-datta-tushar", "Abhi Datta Tushar", "TEACHER", "#E2E8F0", "#1E3A8A"));
        d.teachers.add(makeItem("kazi-rakibul-hasan", "Kazi Rakibul Hasan", "TEACHER", "#F1F5F9", "#7F1D1D"));
        d.teachers.add(makeItem("suhaib-sinan-aohin", "Suhaib Sinan Aohin", "TEACHER", "#E0F2FE", "#0369A1"));
        d.teachers.add(makeItem("dipit-saha", "Dipit Saha", "TEACHER", "#FEF08A", "#854D0E"));
        d.teachers.add(makeItem("dr-fahad-ibna-mahfuz", "Dr. Fahad Ibna Mahfuz", "TEACHER", "#FED7AA", "#7C2D12"));
        d.teachers.add(makeItem("mottasin-pahlovi", "Mottasin Pahlovi", "TEACHER", "#DBEAFE", "#1D4ED8"));
        d.teachers.add(makeItem("al-fahim", "Al Fahim", "TEACHER", "#1E3A8A", "#FFFFFF"));
        return d;
    }

    private static Models.CreatorProfile makeItem(String slug, String name, String kind, String bg, String accent) {
        Models.CreatorProfile p = new Models.CreatorProfile();
        p.slug = slug;
        p.name = name;
        p.kind = kind;
        p.badgeBg = bg;
        p.accentColor = accent;
        return p;
    }

    private static int dp(Context ctx, float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, ctx.getResources().getDisplayMetrics()));
    }
}
