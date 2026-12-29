package com.learnix.app.ui.profile;

import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.GridLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

public class AvatarEditorActivity extends AppCompatActivity {

    private static final String[][] TABS = {
            {"hair", "HAIR"},
            {"facialHair", "FACIAL HAIR"},
            {"beard", "BEARD"},
            {"glasses", "GLASSES"},
            {"shirt", "SHIRT"},
            {"pets", "PETS"},
            {"accessory", "ACCESSORY 1"},
            {"hats", "HATS"},
            {"background", "BACKGROUND"}
    };

    private AvatarConfig cfg;
    private LearnixAvatarView previewView;
    private View previewBg;
    private LinearLayout tabRow;
    private LinearLayout sectionsContainer;
    private ScrollView sectionScroll;
    private Button btnConfirm;

    private String activeTab = "hair";
    private final Map<String, View> sectionViews = new LinkedHashMap<>();
    private final Map<String, TextView> tabLabels = new HashMap<>();
    private final Map<String, View> tabIndicators = new HashMap<>();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_avatar_editor);

        UiInsets.setupEdgeToEdge(this);
        UiInsets.applyTopInset(findViewById(R.id.avatarTopBar));
        UiInsets.applyBottomInset(findViewById(R.id.avatarBottomBar));

        Models.User u = ApiClient.getCachedUser();
        cfg = AvatarConfig.parse(u != null ? u.avatarUrl : null);

        previewView = findViewById(R.id.avatarPreviewView);
        previewBg = findViewById(R.id.avatarPreviewBg);
        tabRow = findViewById(R.id.avatarTabRow);
        sectionsContainer = findViewById(R.id.avatarSectionsContainer);
        sectionScroll = findViewById(R.id.avatarSectionScroll);
        btnConfirm = findViewById(R.id.btnAvatarConfirm);

        findViewById(R.id.btnAvatarBack).setOnClickListener(v -> finish());
        btnConfirm.setOnClickListener(v -> saveAvatar());

        buildTabs();
        rebuildAll();
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void buildTabs() {
        tabRow.removeAllViews();
        for (String[] tab : TABS) {
            final String key = tab[0];
            final String title = tab[1];

            LinearLayout item = new LinearLayout(this);
            item.setOrientation(LinearLayout.VERTICAL);
            item.setGravity(Gravity.CENTER_HORIZONTAL);
            item.setPadding(dp(14), dp(12), dp(14), 0);

            TextView tv = new TextView(this);
            tv.setText(title);
            tv.setTextSize(12f);
            tv.setTypeface(null, Typeface.BOLD);
            item.addView(tv);

            View indicator = new View(this);
            LinearLayout.LayoutParams indLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3));
            indLp.topMargin = dp(10);
            indicator.setLayoutParams(indLp);
            item.addView(indicator);

            item.setOnClickListener(v -> {
                activeTab = key;
                updateTabHighlight();
                View target = sectionViews.get(key);
                if (target != null) {
                    sectionScroll.smoothScrollTo(0, target.getTop());
                }
            });

            tabLabels.put(key, tv);
            tabIndicators.put(key, indicator);
            tabRow.addView(item);
        }
        updateTabHighlight();
    }

    private void updateTabHighlight() {
        boolean dark = ThemeManager.isDarkMode(this);
        int purple = Color.parseColor(dark ? "#C4B5FD" : "#6A1FE8");
        int muted = ContextCompat.getColor(this, R.color.text_muted);
        for (String[] tab : TABS) {
            String key = tab[0];
            boolean selected = key.equals(activeTab);
            TextView tv = tabLabels.get(key);
            View ind = tabIndicators.get(key);
            if (tv != null) tv.setTextColor(selected ? purple : muted);
            if (ind != null) ind.setBackgroundColor(selected ? purple : Color.TRANSPARENT);
        }
    }

    private void updatePreview() {
        previewView.setAvatarConfig(cfg);
        try {
            previewBg.setBackgroundColor(Color.parseColor(cfg.bgColor));
        } catch (Exception ignored) {
        }
    }

    private void rebuildAll() {
        updatePreview();
        sectionsContainer.removeAllViews();
        sectionViews.clear();

        // 1. HAIR
        LinearLayout sHair = createSection("hair", "চুলের");
        addColorPicker(sHair, AvatarConfig.HAIR_COLORS, cfg.hairColor, c -> {
            cfg.hairColor = c;
            rebuildAll();
        });
        addOptionGrid(sHair, "hair", 16, cfg.hair, cfg.hairColor, idx -> {
            cfg.hair = idx;
            rebuildAll();
        });

        // 2. FACIAL HAIR
        LinearLayout sFacial = createSection("facialHair", "দাড়ি-গোঁফের");
        addColorPicker(sFacial, AvatarConfig.HAIR_COLORS, cfg.facialHairColor, c -> {
            cfg.facialHairColor = c;
            rebuildAll();
        });
        addOptionGrid(sFacial, "facialHair", 4, cfg.facialHair, cfg.facialHairColor, idx -> {
            cfg.facialHair = idx;
            rebuildAll();
        });

        // 3. BEARD
        LinearLayout sBeard = createSection("beard", "দাড়ির");
        addColorPicker(sBeard, AvatarConfig.HAIR_COLORS, cfg.beardColor, c -> {
            cfg.beardColor = c;
            rebuildAll();
        });
        addOptionGrid(sBeard, "beard", 6, cfg.beard, cfg.beardColor, idx -> {
            cfg.beard = idx;
            rebuildAll();
        });

        // 4. GLASSES
        LinearLayout sGlasses = createSection("glasses", "চশমার");
        addColorPicker(sGlasses, AvatarConfig.GLASSES_COLORS, cfg.glassesColor, c -> {
            cfg.glassesColor = c;
            rebuildAll();
        });
        addOptionGrid(sGlasses, "glasses", 12, cfg.glasses, cfg.glassesColor, idx -> {
            cfg.glasses = idx;
            rebuildAll();
        });

        // 5. SHIRT
        LinearLayout sShirt = createSection("shirt", "জামার");
        addColorPicker(sShirt, AvatarConfig.SHIRT_COLORS, cfg.shirtColor, c -> {
            cfg.shirtColor = c;
            rebuildAll();
        });

        // 6. PETS
        LinearLayout sPets = createSection("pets", "Pets");
        addOptionGrid(sPets, "pet", 3, cfg.pet, "#111827", idx -> {
            cfg.pet = idx;
            rebuildAll();
        });

        // 7. ACCESSORY 1
        LinearLayout sAcc = createSection("accessory", "এক্সেসরি ১");
        addOptionGrid(sAcc, "accessory", 4, cfg.accessory, "#111827", idx -> {
            cfg.accessory = idx;
            rebuildAll();
        });

        // 8. HATS
        LinearLayout sHats = createSection("hats", "টুপি");
        addOptionGrid(sHats, "hat", 15, cfg.hat, "#111827", idx -> {
            cfg.hat = idx;
            rebuildAll();
        });

        // 9. BACKGROUND
        LinearLayout sBg = createSection("background", "ব্যাকগ্রাউন্ড");
        addColorPicker(sBg, AvatarConfig.BG_COLORS, cfg.bgColor, c -> {
            cfg.bgColor = c;
            rebuildAll();
        });
    }

    private LinearLayout createSection(String key, String title) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(24);
        box.setLayoutParams(lp);

        TextView tvTitle = new TextView(this);
        tvTitle.setText(title);
        tvTitle.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvTitle.setTextSize(17f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        box.addView(tvTitle);

        sectionViews.put(key, box);
        sectionsContainer.addView(box);
        return box;
    }

    private interface ColorCallback {
        void onPick(String hex);
    }

    private interface IndexCallback {
        void onPick(int idx);
    }

    private void addColorPicker(LinearLayout parent, String[] colors, String selected, ColorCallback cb) {
        TextView sub = new TextView(this);
        sub.setText("রঙ নির্বাচন করো");
        sub.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
        sub.setTextSize(13f);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(8);
        subLp.bottomMargin = dp(10);
        sub.setLayoutParams(subLp);
        parent.addView(sub);

        GridLayout grid = new GridLayout(this);
        grid.setColumnCount(6);
        grid.setUseDefaultMargins(false);

        int boxSize = dp(46);
        int margin = dp(6);
        for (String hex : colors) {
            boolean active = hex.equalsIgnoreCase(selected);
            View swatch = new View(this);
            GradientDrawable bg = new GradientDrawable();
            bg.setCornerRadius(dp(12));
            bg.setColor(Color.parseColor(hex));
            bg.setStroke(active ? dp(3) : dp(1), active ? Color.parseColor("#6A1FE8") : Color.parseColor("#E4DEF4"));
            swatch.setBackground(bg);

            GridLayout.LayoutParams glp = new GridLayout.LayoutParams();
            glp.width = boxSize;
            glp.height = boxSize;
            glp.setMargins(0, 0, margin * 2, margin * 2);
            swatch.setLayoutParams(glp);
            swatch.setOnClickListener(v -> cb.onPick(hex));
            grid.addView(swatch);
        }
        parent.addView(grid);
    }

    private void addOptionGrid(LinearLayout parent, String category, int count, int selected, String color, IndexCallback cb) {
        TextView sub = new TextView(this);
        sub.setText("আকার নির্বাচন করো");
        sub.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
        sub.setTextSize(13f);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(12);
        subLp.bottomMargin = dp(10);
        sub.setLayoutParams(subLp);
        parent.addView(sub);

        GridLayout grid = new GridLayout(this);
        grid.setColumnCount(4);

        int screenW = getResources().getDisplayMetrics().widthPixels;
        int cellSize = (screenW - dp(32) - dp(30)) / 4;

        for (int i = 0; i < count; i++) {
            final int idx = i;
            boolean active = (i == selected);

            boolean dark = ThemeManager.isDarkMode(this);
            FrameLayout card = new FrameLayout(this);
            GradientDrawable bg = new GradientDrawable();
            bg.setCornerRadius(dp(14));
            bg.setColor(active
                    ? Color.parseColor(dark ? "#2A204D" : "#EFE7FF")
                    : ContextCompat.getColor(this, R.color.bg_surface));
            bg.setStroke(active ? dp(2) : dp(1),
                    active
                            ? Color.parseColor(dark ? "#A770FF" : "#6A1FE8")
                            : ContextCompat.getColor(this, R.color.bg_card_stroke));
            card.setBackground(bg);

            LearnixAvatarView thumb = new LearnixAvatarView(this);
            thumb.setThumbPreview(category, idx, color);
            FrameLayout.LayoutParams tlp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            tlp.setMargins(dp(8), dp(8), dp(8), dp(8));
            card.addView(thumb, tlp);

            GridLayout.LayoutParams glp = new GridLayout.LayoutParams();
            glp.width = cellSize;
            glp.height = cellSize;
            glp.setMargins(dp(3), dp(4), dp(3), dp(4));
            card.setLayoutParams(glp);
            card.setOnClickListener(v -> cb.onPick(idx));
            grid.addView(card);
        }
        parent.addView(grid);
    }

    private void saveAvatar() {
        btnConfirm.setEnabled(false);
        btnConfirm.setText("সেভ হচ্ছে...");

        Map<String, Object> body = new HashMap<>();
        body.put("avatarUrl", cfg.serialize());

        ApiClient.patch("/auth/me", body, Models.MeResponse.class, new ApiClient.Callback<Models.MeResponse>() {
            @Override
            public void onSuccess(Models.MeResponse data) {
                if (data != null && data.user != null) {
                    ApiClient.saveSession(data.user, null);
                }
                Toast.makeText(AvatarEditorActivity.this, "অ্যাভাটার আপডেট হয়েছে", Toast.LENGTH_SHORT).show();
                setResult(RESULT_OK);
                finish();
            }

            @Override
            public void onError(String message, int statusCode) {
                btnConfirm.setEnabled(true);
                btnConfirm.setText("কনফার্ম করো");
                Toast.makeText(AvatarEditorActivity.this,
                        message != null ? message : "অ্যাভাটার সেভ করা যায়নি", Toast.LENGTH_LONG).show();
            }
        });
    }
}
