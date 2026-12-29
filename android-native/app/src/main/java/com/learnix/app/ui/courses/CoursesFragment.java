package com.learnix.app.ui.courses;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.cardview.widget.CardView;
import androidx.core.content.res.ResourcesCompat;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.bumptech.glide.Glide;
import com.bumptech.glide.load.engine.DiskCacheStrategy;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.course.CourseDetailActivity;
import com.learnix.app.ui.course.CourseEnrollActivity;
import com.learnix.app.ui.course.CreatorsSectionHelper;

import java.util.ArrayList;
import java.util.List;

/**
 * 1:1 Pixel-Exact `#courses` implementation matching `Learnix home redesign.html`:
 * - `.th`: Left `আমার কোর্স` + right `<em class="tg">SSC 27</em>` (`#EFE7FF` bg, `#5B16D0` Bold `12sp`, `20dp` radius)
 * - `.en`: Deep-purple (`#1B1038`) `26dp`-rounded enrolled course hero card with 16:9 full artwork,
 *   `<small>✓ ENROLLED</small>` (`#6EE7B7`), white ExtraBold title, `5dp` `#A770FF` progress bar,
 *   and `46dp` circular purple-gradient (`#9155F7 -> #4C1BB8`) `▶` play button
 * - `<h3><Batch> Courses · N</h3>` + vertical single-column `#courses .gc` horizontal cards
 *   (`18dp` radius, `10dp` padding, `1dp` `#ECE7F8` border, left `44%` `12dp`-rounded 16:9 cover, right `14sp` Bold title)
 */
public class CoursesFragment extends Fragment {
    private boolean isDarkTheme = false;
    private Typeface fontBold;
    private Typeface fontExtraBold;

    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private TextView tvBatchBadge;

    private LinearLayout sectionMyEnrolled;
    private TextView tvBatchSectionHeader;
    private RecyclerView rvBatchGrid;
    private CompactHorizontalCourseAdapter batchTileAdapter;

    private String studentBatch = "SSC 27";
    private List<Models.CourseCard> enrolledList = new ArrayList<>();
    private List<Models.CourseCard> batchList = new ArrayList<>();
    private int pendingRequests = 0;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_courses, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        Context ctx = requireContext();
        isDarkTheme = ThemeManager.isDarkMode(ctx);
        fontBold = ResourcesCompat.getFont(ctx, R.font.plus_jakarta_sans_bold);
        fontExtraBold = ResourcesCompat.getFont(ctx, R.font.plus_jakarta_sans_extrabold);

        UiInsets.applyTopInset(view.findViewById(R.id.coursesTopBar));

        swipeRefresh = view.findViewById(R.id.coursesSwipe);
        progressBar = view.findViewById(R.id.coursesProgress);
        tvEmpty = view.findViewById(R.id.tvCoursesEmpty);
        tvBatchBadge = view.findViewById(R.id.tvCoursesBatchBadge);

        sectionMyEnrolled = view.findViewById(R.id.sectionMyEnrolled);
        tvBatchSectionHeader = view.findViewById(R.id.tvBatchSectionHeader);
        rvBatchGrid = view.findViewById(R.id.rvBatchGrid);

        // .tg { font-size: 12px; font-weight: 700; color: #5b16d0; background: #efe7ff; border-radius: 20px; padding: 6px 12px }
        GradientDrawable tgBg = new GradientDrawable();
        tgBg.setCornerRadius(dp(20));
        tgBg.setColor(Color.parseColor(isDarkTheme ? "#2E2257" : "#EFE7FF"));
        tvBatchBadge.setBackground(tgBg);
        tvBatchBadge.setTextColor(Color.parseColor(isDarkTheme ? "#DDD6FE" : "#5B16D0"));

        rvBatchGrid.setLayoutManager(new LinearLayoutManager(ctx));
        rvBatchGrid.setNestedScrollingEnabled(false);
        batchTileAdapter = new CompactHorizontalCourseAdapter(this::handleCourseTap);
        rvBatchGrid.setAdapter(batchTileAdapter);

        swipeRefresh.setColorSchemeColors(Color.parseColor("#6A1FE8"));
        swipeRefresh.setOnRefreshListener(this::loadStudentCourses);

        LinearLayout creatorsContainer = view.findViewById(R.id.coursesCreatorsContainer);
        if (creatorsContainer != null) {
            CreatorsSectionHelper.populateInto(ctx, creatorsContainer);
        }
        refreshHeaderAndLoad();
    }

    @Override
    public void onResume() {
        super.onResume();
        refreshHeaderAndLoad();
    }

    private void handleCourseTap(Models.CourseCard course) {
        if (course == null || course.slug == null) return;
        Intent i = new Intent(
                requireContext(),
                course.isEnrolled ? CourseDetailActivity.class : CourseEnrollActivity.class
        );
        i.putExtra("slug", course.slug);
        i.putExtra("title", course.title);
        startActivity(i);
        if (getActivity() != null) {
            getActivity().overridePendingTransition(R.anim.theme_fade_in, R.anim.theme_fade_out);
        }
    }

    private void refreshHeaderAndLoad() {
        String resolved = resolveStudentBatch();
        studentBatch = (resolved == null || resolved.isEmpty()) ? "SSC 27" : resolved;
        tvBatchBadge.setText(studentBatch);
        tvBatchSectionHeader.setText(studentBatch + " Courses · " + batchList.size());
        loadStudentCourses();
    }

    private String normalizeAcademicString(String raw) {
        if (raw == null) return "";
        String bnDigits = "০১২৩৪৫৬৭৮৯";
        String s = raw;
        for (int i = 0; i < bnDigits.length(); i++) {
            s = s.replace(bnDigits.charAt(i), (char) ('0' + i));
        }
        s = s.replace("এসএসসি", " ssc ")
                .replace("দাখিল", " ssc ")
                .replace("এইচএসসি", " hsc ")
                .replace("আলিম", " hsc ")
                .replace("অ্যাডমিশন", " admission ")
                .replace("ভর্তি", " admission ")
                .replace("নবম", " class 9 ")
                .replace("অষ্টম", " class 8 ")
                .replace("সপ্তম", " class 7 ")
                .replace("ষষ্ঠ", " class 6 ")
                .replace("পঞ্চম", " class 5 ")
                .replace("ক্লাস", " class ");
        return s.toLowerCase().replaceAll("[^a-z0-9]+", " ").trim();
    }

    private String resolveStudentBatch() {
        Models.User user = ApiClient.getCachedUser();
        if (user == null) return "SSC 27";

        String bioBatch = "";
        if (user.bio != null && !user.bio.trim().isEmpty()) {
            try {
                JsonObject obj = JsonParser.parseString(user.bio).getAsJsonObject();
                if (obj.has("batch") && !obj.get("batch").isJsonNull()) {
                    bioBatch = obj.get("batch").getAsString();
                }
            } catch (Exception ignored) {
            }
        }

        Models.AcademicProfile p = user.academicProfile;
        String raw = (p != null ? ((p.batch != null ? p.batch : "") + " "
                + (p.level != null ? p.level : "") + " "
                + (p.stream != null ? p.stream : "")) : "") + " " + bioBatch;

        String c = normalizeAcademicString(raw);
        if (c.isEmpty()) return "SSC 27";
        if (c.contains("admission")) return "Admission";
        if ((c.contains("hsc") || c.contains("alim")) && (c.contains("28") || c.contains("2028"))) return "HSC 28";
        if ((c.contains("hsc") || c.contains("alim")) && (c.contains("27") || c.contains("2027"))) return "HSC 27";
        if ((c.contains("hsc") || c.contains("alim")) && (c.contains("26") || c.contains("2026"))) return "HSC 26";
        if ((c.contains("ssc") || c.contains("dakhil")) && (c.contains("28") || c.contains("2028"))) return "SSC 28";
        if ((c.contains("ssc") || c.contains("dakhil")) && (c.contains("27") || c.contains("2027"))) return "SSC 27";
        if ((c.contains("ssc") || c.contains("dakhil")) && (c.contains("26") || c.contains("2026"))) return "SSC 26";
        if (c.contains("class 9")) return "Class 9";
        if (c.contains("class 8")) return "Class 8";
        if (c.contains("class 7")) return "Class 7";
        if (c.contains("class 6")) return "Class 6";
        if (c.contains("class 5")) return "Class 5";
        if (c.contains("hsc")) return "HSC 27";
        if (c.contains("ssc")) return "SSC 27";
        return "SSC 27";
    }

    private void loadStudentCourses() {
        if (!swipeRefresh.isRefreshing() && enrolledList.isEmpty() && batchList.isEmpty()) {
            progressBar.setVisibility(View.VISIBLE);
        }
        tvEmpty.setVisibility(View.GONE);
        pendingRequests = 2;

        ApiClient.get("/courses?enrolled=true", Models.CoursesSearchResponse.class, new ApiClient.Callback<Models.CoursesSearchResponse>() {
            @Override
            public void onSuccess(Models.CoursesSearchResponse data) {
                enrolledList = (data != null && data.courses != null) ? new ArrayList<>(data.courses) : new ArrayList<>();
                onPartLoaded();
            }

            @Override
            public void onError(String message, int statusCode) {
                enrolledList = new ArrayList<>();
                onPartLoaded();
            }
        });

        String batchPath = "/courses?batch=" + Uri.encode(studentBatch);
        ApiClient.get(batchPath, Models.CoursesSearchResponse.class, new ApiClient.Callback<Models.CoursesSearchResponse>() {
            @Override
            public void onSuccess(Models.CoursesSearchResponse data) {
                batchList = (data != null && data.courses != null) ? data.courses : new ArrayList<>();
                onPartLoaded();
            }

            @Override
            public void onError(String message, int statusCode) {
                batchList = new ArrayList<>();
                onPartLoaded();
            }
        });
    }

    private void onPartLoaded() {
        pendingRequests--;
        if (pendingRequests > 0 || !isAdded()) return;
        progressBar.setVisibility(View.GONE);
        swipeRefresh.setRefreshing(false);

        renderEnrolledHeroCards();

        tvBatchSectionHeader.setText(studentBatch + " Courses · " + batchList.size());
        batchTileAdapter.submit(batchList);

        if (batchList.isEmpty()) {
            tvEmpty.setText("No courses published for " + studentBatch + " yet.");
            tvEmpty.setVisibility(View.VISIBLE);
        } else {
            tvEmpty.setVisibility(View.GONE);
        }
    }

    private void renderEnrolledHeroCards() {
        sectionMyEnrolled.removeAllViews();
        if (enrolledList.isEmpty() || getContext() == null) {
            sectionMyEnrolled.setVisibility(View.GONE);
            return;
        }
        sectionMyEnrolled.setVisibility(View.VISIBLE);
        Context ctx = requireContext();
        int cardW = Math.max(dp(260), ctx.getResources().getDisplayMetrics().widthPixels - dp(36));
        int coverH = Math.round(cardW * 9f / 16f);

        for (int i = 0; i < enrolledList.size(); i++) {
            final Models.CourseCard c = enrolledList.get(i);

            // .en { border-radius: 26px; overflow: hidden; background: #1b1038; color: #fff }
            CardView enCard = new CardView(ctx);
            LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i > 0) cardLp.topMargin = dp(14);
            enCard.setLayoutParams(cardLp);
            enCard.setRadius(dp(26));
            enCard.setCardElevation(dp(5));
            enCard.setCardBackgroundColor(Color.parseColor("#1B1038"));

            LinearLayout col = new LinearLayout(ctx);
            col.setOrientation(LinearLayout.VERTICAL);
            col.setBackgroundColor(Color.parseColor("#1B1038"));

            ImageView ivCover = new ImageView(ctx);
            ivCover.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, coverH));
            ivCover.setScaleType(ImageView.ScaleType.CENTER_CROP);
            String rawImg = (c.coverUrl != null && !c.coverUrl.isEmpty()) ? c.coverUrl : c.thumbnailUrl;
            Glide.with(this)
                    .load(ApiClient.resolveUrl(rawImg))
                    .diskCacheStrategy(DiskCacheStrategy.ALL)
                    .centerCrop()
                    .into(ivCover);
            col.addView(ivCover);

            // .en > div { display: flex; align-items: center; gap: 12px; padding: 14px 16px }
            LinearLayout bottomRow = new LinearLayout(ctx);
            bottomRow.setOrientation(LinearLayout.HORIZONTAL);
            bottomRow.setGravity(Gravity.CENTER_VERTICAL);
            bottomRow.setPadding(dp(16), dp(14), dp(16), dp(15));

            LinearLayout leftCol = new LinearLayout(ctx);
            leftCol.setOrientation(LinearLayout.VERTICAL);
            LinearLayout.LayoutParams lcLp = new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            lcLp.setMarginEnd(dp(12));
            leftCol.setLayoutParams(lcLp);

            TextView tvTag = new TextView(ctx);
            tvTag.setText("✓ ENROLLED");
            tvTag.setTextColor(Color.parseColor("#6EE7B7"));
            tvTag.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
            tvTag.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
            leftCol.addView(tvTag);

            TextView tvTitle = new TextView(ctx);
            LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            tLp.topMargin = dp(2);
            tvTitle.setLayoutParams(tLp);
            tvTitle.setText(c.title != null ? c.title : "");
            tvTitle.setTextColor(Color.WHITE);
            tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16.5f);
            tvTitle.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
            tvTitle.setMaxLines(2);
            tvTitle.setEllipsize(TextUtils.TruncateAt.END);
            leftCol.addView(tvTitle);

            // .en s { height: 5px; background: #ffffff26; border-radius: 9px; margin-top: 8px }
            FrameLayout track = new FrameLayout(ctx);
            LinearLayout.LayoutParams trLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(5));
            trLp.topMargin = dp(8);
            track.setLayoutParams(trLp);
            GradientDrawable trackBg = new GradientDrawable();
            trackBg.setCornerRadius(dp(9));
            trackBg.setColor(Color.parseColor("#26FFFFFF"));
            track.setBackground(trackBg);

            final int pct = Math.max(8, Math.min(100, c.progressPercent > 0 ? c.progressPercent : 8));
            View fill = new View(ctx);
            GradientDrawable fillBg = new GradientDrawable();
            fillBg.setCornerRadius(dp(9));
            fillBg.setColor(Color.parseColor("#A770FF"));
            fill.setBackground(fillBg);
            track.addView(fill, new FrameLayout.LayoutParams(dp(24), ViewGroup.LayoutParams.MATCH_PARENT));
            track.post(() -> {
                int w = track.getWidth();
                if (w > 0) {
                    ViewGroup.LayoutParams flp = fill.getLayoutParams();
                    flp.width = Math.max(dp(14), Math.round(w * (pct / 100f)));
                    fill.setLayoutParams(flp);
                }
            });
            leftCol.addView(track);
            bottomRow.addView(leftCol);

            // .en i { width: 46px; height: 46px; border-radius: 50%; background: linear-gradient(135deg, #9155f7, #4c1bb8) }
            TextView playCircle = new TextView(ctx);
            playCircle.setLayoutParams(new LinearLayout.LayoutParams(dp(46), dp(46)));
            playCircle.setGravity(Gravity.CENTER);
            playCircle.setText("▶");
            playCircle.setTextColor(Color.WHITE);
            playCircle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
            GradientDrawable playBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#9155F7"), Color.parseColor("#4C1BB8")}
            );
            playBg.setShape(GradientDrawable.OVAL);
            playCircle.setBackground(playBg);
            bottomRow.addView(playCircle);

            col.addView(bottomRow);
            enCard.addView(col);
            enCard.setOnClickListener(v -> handleCourseTap(c));
            sectionMyEnrolled.addView(enCard);
        }
    }

    interface OnCourseTap {
        void onTap(Models.CourseCard course);
    }

    // 1:1 `#courses .gc` single-column horizontal compact card (`44%` 12dp-rounded 16:9 image + 14sp Bold title)
    private final class CompactHorizontalCourseAdapter extends RecyclerView.Adapter<CompactHorizontalCourseAdapter.TileVH> {
        private final List<Models.CourseCard> items = new ArrayList<>();
        private final OnCourseTap onTap;

        CompactHorizontalCourseAdapter(OnCourseTap onTap) {
            this.onTap = onTap;
        }

        void submit(List<Models.CourseCard> list) {
            items.clear();
            if (list != null) items.addAll(list);
            notifyDataSetChanged();
        }

        @NonNull
        @Override
        public TileVH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            Context ctx = parent.getContext();
            int fullW = Math.max(dp(260), ctx.getResources().getDisplayMetrics().widthPixels - dp(36));
            int thumbW = Math.round((fullW - dp(22)) * 0.44f);
            int thumbH = Math.round(thumbW * 9f / 16f);

            LinearLayout row = new LinearLayout(ctx);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(dp(10), dp(10), dp(12), dp(10));
            RecyclerView.LayoutParams lp = new RecyclerView.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = dp(12);
            row.setLayoutParams(lp);

            GradientDrawable bg = new GradientDrawable();
            bg.setCornerRadius(dp(18));
            bg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
            bg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8"));
            row.setBackground(bg);
            row.setElevation(dp(2));

            CardView thumbCard = new CardView(ctx);
            LinearLayout.LayoutParams tcLp = new LinearLayout.LayoutParams(thumbW, thumbH);
            tcLp.setMarginEnd(dp(12));
            thumbCard.setLayoutParams(tcLp);
            thumbCard.setRadius(dp(12));
            thumbCard.setCardElevation(0f);
            thumbCard.setCardBackgroundColor(Color.parseColor(isDarkTheme ? "#241C42" : "#F4F0FD"));

            ImageView ivThumb = new ImageView(ctx);
            ivThumb.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            ivThumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
            thumbCard.addView(ivThumb);
            row.addView(thumbCard);

            TextView tvTitle = new TextView(ctx);
            tvTitle.setLayoutParams(new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            tvTitle.setTextColor(Color.parseColor(isDarkTheme ? "#F5F3FF" : "#17122E"));
            tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
            tvTitle.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
            tvTitle.setMaxLines(2);
            tvTitle.setEllipsize(TextUtils.TruncateAt.END);
            row.addView(tvTitle);

            return new TileVH(row, ivThumb, tvTitle);
        }

        @Override
        public void onBindViewHolder(@NonNull TileVH h, int position) {
            Models.CourseCard c = items.get(position);
            h.tvTitle.setText(c.title != null ? c.title : "");
            String rawImg = (c.coverUrl != null && !c.coverUrl.isEmpty()) ? c.coverUrl : c.thumbnailUrl;
            Glide.with(h.itemView.getContext())
                    .load(ApiClient.resolveUrl(rawImg))
                    .diskCacheStrategy(DiskCacheStrategy.ALL)
                    .centerCrop()
                    .into(h.ivThumb);
            h.itemView.setOnClickListener(v -> onTap.onTap(c));
        }

        @Override
        public int getItemCount() {
            return items.size();
        }

        final class TileVH extends RecyclerView.ViewHolder {
            final ImageView ivThumb;
            final TextView tvTitle;

            TileVH(@NonNull View itemView, ImageView ivThumb, TextView tvTitle) {
                super(itemView);
                this.ivThumb = ivThumb;
                this.tvTitle = tvTitle;
            }
        }
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
