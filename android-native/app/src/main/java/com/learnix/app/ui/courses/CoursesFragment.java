package com.learnix.app.ui.courses;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Rect;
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
import androidx.recyclerview.widget.GridLayoutManager;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.PagerSnapHelper;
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
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 1:1 Pixel-Exact `#courses` implementation matching `Learnix_home_redesign.html`:
 * - Sticky `.th`: Left `24sp` ExtraBold `আমার কোর্স` + right `<em class="tg">SSC 27</em>` (`#EFE7FF` / `#5B16D0`)
 * - `.er > .mc`: Horizontal snap-scrolling royal-purple (`#180B38` + `#6D35D8` glow, `26dp` radius, `#3D2A6E` border)
 *   enrolled course card (`100%` width if single, `92%` width if multiple) with 16:9 cover, gold `<small>✓ এনরোল করা</small>`,
 *   `22sp` white title, Bangla lesson count `১৭টি লেসন`, `5dp` gold gradient progress bar (`#F5D477 -> #FFE9AD`),
 *   and full-width white `16dp`-rounded `#3B118F` CTA `▶ ক্লাস চালিয়ে যাও`.
 * - `<h2>আরও কোর্স <small>Nটি</small></h2>` + 2-column `.sg > .pc` grid (`18dp` radius, `1dp` `#E9E3F8` border,
 *   16:9 image, `12.5sp` Bold title + `26dp` rounded-`9dp` purple gradient `›` box).
 */
public class CoursesFragment extends Fragment {
    private static final String[] BN_DIGITS = {"০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"};

    private boolean isDarkTheme = false;
    private Typeface fontBold;
    private Typeface fontExtraBold;
    private Typeface fontBnMedium;
    private Typeface fontBnBold;

    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private TextView tvBatchBadge;

    private RecyclerView rvMyEnrolled;
    private EnrolledCarouselAdapter enrolledAdapter;
    private TextView tvBatchSectionHeader;
    private TextView tvBatchCountPill;
    private RecyclerView rvBatchGrid;
    private TwoColBatchCourseAdapter batchGridAdapter;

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
        fontBnMedium = ResourcesCompat.getFont(ctx, R.font.hind_siliguri_medium);
        fontBnBold = ResourcesCompat.getFont(ctx, R.font.hind_siliguri_bold);

        View topBar = view.findViewById(R.id.coursesTopBar);
        topBar.setBackgroundColor(Color.parseColor(isDarkTheme ? "#0D0919" : "#F7F5FC"));
        UiInsets.applyTopInset(topBar);
        view.findViewById(R.id.coursesRootLayout).setBackgroundColor(
                Color.parseColor(isDarkTheme ? "#0D0919" : "#F7F5FC")
        );

        swipeRefresh = view.findViewById(R.id.coursesSwipe);
        progressBar = view.findViewById(R.id.coursesProgress);
        tvEmpty = view.findViewById(R.id.tvCoursesEmpty);
        tvBatchBadge = view.findViewById(R.id.tvCoursesBatchBadge);

        rvMyEnrolled = view.findViewById(R.id.rvMyEnrolled);
        tvBatchSectionHeader = view.findViewById(R.id.tvBatchSectionHeader);
        tvBatchCountPill = view.findViewById(R.id.tvBatchCountPill);
        rvBatchGrid = view.findViewById(R.id.rvBatchGrid);

        // .tg { font-size: 12px; font-weight: 700; color: #5b16d0; background: #efe7ff; border-radius: 20px; padding: 6px 12px }
        GradientDrawable tgBg = new GradientDrawable();
        tgBg.setCornerRadius(dp(20));
        tgBg.setColor(Color.parseColor(isDarkTheme ? "#2E2257" : "#EFE7FF"));
        tvBatchBadge.setBackground(tgBg);
        tvBatchBadge.setTextColor(Color.parseColor(isDarkTheme ? "#DDD6FE" : "#5B16D0"));

        // h2 small count pill
        GradientDrawable cntBg = new GradientDrawable();
        cntBg.setCornerRadius(dp(30));
        cntBg.setColor(Color.parseColor(isDarkTheme ? "#2A204D" : "#EFE8FF"));
        tvBatchCountPill.setBackground(cntBg);
        tvBatchCountPill.setTextColor(Color.parseColor(isDarkTheme ? "#C4B5FD" : "#6A1FE8"));

        // Horizontal Snap Carousel (.er > .mc)
        rvMyEnrolled.setLayoutManager(new LinearLayoutManager(ctx, LinearLayoutManager.HORIZONTAL, false));
        PagerSnapHelper snapHelper = new PagerSnapHelper();
        snapHelper.attachToRecyclerView(rvMyEnrolled);
        enrolledAdapter = new EnrolledCarouselAdapter(this::handleCourseTap);
        rvMyEnrolled.setAdapter(enrolledAdapter);

        // 2-Column Batch Courses Grid (.sg > .pc)
        rvBatchGrid.setLayoutManager(new GridLayoutManager(ctx, 2));
        rvBatchGrid.setNestedScrollingEnabled(false);
        final int halfGap = dp(6);
        rvBatchGrid.addItemDecoration(new RecyclerView.ItemDecoration() {
            @Override
            public void getItemOffsets(@NonNull Rect outRect, @NonNull View itemView, @NonNull RecyclerView parent, @NonNull RecyclerView.State state) {
                int pos = parent.getChildAdapterPosition(itemView);
                if (pos < 0) return;
                int col = pos % 2;
                outRect.left = (col == 0) ? 0 : halfGap;
                outRect.right = (col == 0) ? halfGap : 0;
                outRect.bottom = dp(12);
            }
        });
        batchGridAdapter = new TwoColBatchCourseAdapter(this::handleCourseTap);
        rvBatchGrid.setAdapter(batchGridAdapter);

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

    private static String toBn(int num) {
        String s = String.valueOf(Math.max(0, num));
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') sb.append(BN_DIGITS[c - '0']);
            else sb.append(c);
        }
        return sb.toString();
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
        tvBatchSectionHeader.setText("আরও কোর্স");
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

        if (enrolledList.isEmpty()) {
            rvMyEnrolled.setVisibility(View.GONE);
        } else {
            rvMyEnrolled.setVisibility(View.VISIBLE);
            enrolledAdapter.submit(enrolledList);
        }

        Set<String> enrolledIds = new HashSet<>();
        for (Models.CourseCard ec : enrolledList) {
            if (ec != null && ec.id != null) enrolledIds.add(ec.id);
        }

        List<Models.CourseCard> moreCourses = new ArrayList<>();
        for (Models.CourseCard bc : batchList) {
            if (bc != null && (bc.id == null || !enrolledIds.contains(bc.id))) {
                moreCourses.add(bc);
            }
        }
        if (moreCourses.isEmpty() && !batchList.isEmpty() && enrolledList.isEmpty()) {
            moreCourses.addAll(batchList);
        }

        tvBatchSectionHeader.setText("আরও কোর্স");
        tvBatchCountPill.setText(toBn(moreCourses.size()) + "টি");
        batchGridAdapter.submit(moreCourses);

        if (moreCourses.isEmpty() && enrolledList.isEmpty()) {
            tvEmpty.setText(studentBatch + " ব্যাচের জন্য নতুন কোর্স শীঘ্রই আসছে।");
            tvEmpty.setVisibility(View.VISIBLE);
        } else {
            tvEmpty.setVisibility(View.GONE);
        }
    }

    interface OnCourseTap {
        void onTap(Models.CourseCard course);
    }

    /**
     * 1:1 `.er > .mc` Enrolled Course Horizontal Snap Carousel Adapter:
     * - Single enrolled course -> `100%` content width (`screenW - 36dp`)
     * - Multiple enrolled courses -> `92%` content width with `12dp` gap
     * - Royal purple `#180B38 -> #3B187C` card, `26dp` radius, `#3D2A6E` border,
     *   gold `✓ এনরোল করা`, `22sp` ExtraBold title, Bangla lesson count, `5dp` gold progress bar,
     *   and full-width white `16dp`-rounded `▶ ক্লাস চালিয়ে যাও` button.
     */
    private final class EnrolledCarouselAdapter extends RecyclerView.Adapter<EnrolledCarouselAdapter.McVH> {
        private final List<Models.CourseCard> items = new ArrayList<>();
        private final OnCourseTap onTap;

        EnrolledCarouselAdapter(OnCourseTap onTap) {
            this.onTap = onTap;
        }

        void submit(List<Models.CourseCard> list) {
            items.clear();
            if (list != null) items.addAll(list);
            notifyDataSetChanged();
        }

        @NonNull
        @Override
        public McVH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            Context ctx = parent.getContext();

            CardView mcCard = new CardView(ctx);
            mcCard.setRadius(dp(26));
            mcCard.setCardElevation(dp(8));
            mcCard.setCardBackgroundColor(Color.parseColor("#180B38"));

            LinearLayout col = new LinearLayout(ctx);
            col.setOrientation(LinearLayout.VERTICAL);
            GradientDrawable mcBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#180B38"), Color.parseColor("#2A1163"), Color.parseColor("#471D9E")}
            );
            mcBg.setCornerRadius(dp(26));
            mcBg.setStroke(dp(1), Color.parseColor("#3D2A6E"));
            col.setBackground(mcBg);

            ImageView ivCover = new ImageView(ctx);
            ivCover.setScaleType(ImageView.ScaleType.CENTER_CROP);
            col.addView(ivCover, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(180)));

            LinearLayout body = new LinearLayout(ctx);
            body.setOrientation(LinearLayout.VERTICAL);
            body.setPadding(dp(18), dp(18), dp(18), dp(18));

            TextView tvTag = new TextView(ctx);
            tvTag.setText("✓ এনরোল করা");
            tvTag.setTextColor(Color.parseColor("#F5D477"));
            tvTag.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            tvTag.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            body.addView(tvTag);

            TextView tvTitle = new TextView(ctx);
            LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            tLp.topMargin = dp(6);
            tvTitle.setLayoutParams(tLp);
            tvTitle.setTextColor(Color.WHITE);
            tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 21f);
            tvTitle.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
            tvTitle.setMaxLines(2);
            tvTitle.setEllipsize(TextUtils.TruncateAt.END);
            body.addView(tvTitle);

            TextView tvLessons = new TextView(ctx);
            LinearLayout.LayoutParams lLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lLp.topMargin = dp(4);
            lLp.bottomMargin = dp(14);
            tvLessons.setLayoutParams(lLp);
            tvLessons.setTextColor(Color.parseColor("#CBBFEE"));
            tvLessons.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
            tvLessons.setTypeface(fontBnMedium != null ? fontBnMedium : Typeface.DEFAULT);
            body.addView(tvLessons);

            FrameLayout track = new FrameLayout(ctx);
            track.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(5)));
            GradientDrawable trackBg = new GradientDrawable();
            trackBg.setCornerRadius(dp(9));
            trackBg.setColor(Color.parseColor("#24FFFFFF"));
            track.setBackground(trackBg);

            View fill = new View(ctx);
            GradientDrawable fillBg = new GradientDrawable(
                    GradientDrawable.Orientation.LEFT_RIGHT,
                    new int[]{Color.parseColor("#F5D477"), Color.parseColor("#FFE9AD")}
            );
            fillBg.setCornerRadius(dp(9));
            fill.setBackground(fillBg);
            track.addView(fill, new FrameLayout.LayoutParams(dp(24), ViewGroup.LayoutParams.MATCH_PARENT));
            body.addView(track);

            TextView btnContinue = new TextView(ctx);
            LinearLayout.LayoutParams cLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            cLp.topMargin = dp(16);
            btnContinue.setLayoutParams(cLp);
            btnContinue.setGravity(Gravity.CENTER);
            btnContinue.setPadding(dp(14), dp(14), dp(14), dp(14));
            GradientDrawable ctaBg = new GradientDrawable();
            ctaBg.setCornerRadius(dp(16));
            ctaBg.setColor(Color.WHITE);
            btnContinue.setBackground(ctaBg);
            btnContinue.setText("▶ ক্লাস চালিয়ে যাও");
            btnContinue.setTextColor(Color.parseColor("#3B118F"));
            btnContinue.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
            btnContinue.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            body.addView(btnContinue);

            col.addView(body);
            mcCard.addView(col);
            return new McVH(mcCard, ivCover, tvTitle, tvLessons, track, fill, btnContinue);
        }

        @Override
        public void onBindViewHolder(@NonNull McVH holder, int position) {
            Context ctx = holder.itemView.getContext();
            final Models.CourseCard c = items.get(position);
            int contentW = Math.max(dp(260), ctx.getResources().getDisplayMetrics().widthPixels - dp(36));
            int cardW = items.size() <= 1 ? contentW : Math.round(contentW * 0.92f);
            int coverH = Math.round(cardW * 9f / 16f);

            RecyclerView.LayoutParams rlp = new RecyclerView.LayoutParams(
                    cardW, ViewGroup.LayoutParams.WRAP_CONTENT);
            rlp.rightMargin = (position < items.size() - 1) ? dp(12) : 0;
            holder.mcCard.setLayoutParams(rlp);

            ViewGroup.LayoutParams imgLp = holder.ivCover.getLayoutParams();
            imgLp.height = coverH;
            holder.ivCover.setLayoutParams(imgLp);

            String rawImg = (c.coverUrl != null && !c.coverUrl.isEmpty()) ? c.coverUrl : c.thumbnailUrl;
            Glide.with(CoursesFragment.this)
                    .load(ApiClient.resolveUrl(rawImg))
                    .diskCacheStrategy(DiskCacheStrategy.ALL)
                    .centerCrop()
                    .into(holder.ivCover);

            holder.tvTitle.setText(c.title != null ? c.title : "");
            if (c.totalLessons > 0) {
                holder.tvLessons.setText(toBn(c.totalLessons) + "টি লেসন");
            } else {
                holder.tvLessons.setText("লাইভ ও রেকর্ডেড ক্লাস");
            }

            final int pct = Math.max(8, Math.min(100, c.progressPercent > 0 ? c.progressPercent : 8));
            final int approxTrackW = Math.max(dp(120), cardW - dp(36));
            ViewGroup.LayoutParams flp = holder.fill.getLayoutParams();
            flp.width = Math.max(dp(14), Math.round(approxTrackW * (pct / 100f)));
            holder.fill.setLayoutParams(flp);

            View.OnClickListener click = v -> onTap.onTap(c);
            holder.mcCard.setOnClickListener(click);
            holder.btnContinue.setOnClickListener(click);
        }

        @Override
        public int getItemCount() {
            return items.size();
        }

        final class McVH extends RecyclerView.ViewHolder {
            final CardView mcCard;
            final ImageView ivCover;
            final TextView tvTitle;
            final TextView tvLessons;
            final FrameLayout track;
            final View fill;
            final TextView btnContinue;

            McVH(
                    @NonNull CardView mcCard,
                    ImageView ivCover,
                    TextView tvTitle,
                    TextView tvLessons,
                    FrameLayout track,
                    View fill,
                    TextView btnContinue
            ) {
                super(mcCard);
                this.mcCard = mcCard;
                this.ivCover = ivCover;
                this.tvTitle = tvTitle;
                this.tvLessons = tvLessons;
                this.track = track;
                this.fill = fill;
                this.btnContinue = btnContinue;
            }
        }
    }

    /**
     * 1:1 `.sg > .pc` 2-Column Batch Course Grid Card Adapter:
     * - `18dp` rounded card, `#FFFFFF` (dark `#1A1430`), `1dp` `#E9E3F8` (dark `#2C2450`) border
     * - Top 16:9 image
     * - Bottom `10dp 12dp` row with `12.5sp` Bold 2-line title + `26dp` rounded-`9dp` purple gradient `›` box
     */
    private final class TwoColBatchCourseAdapter extends RecyclerView.Adapter<TwoColBatchCourseAdapter.PcVH> {
        private final List<Models.CourseCard> items = new ArrayList<>();
        private final OnCourseTap onTap;

        TwoColBatchCourseAdapter(OnCourseTap onTap) {
            this.onTap = onTap;
        }

        void submit(List<Models.CourseCard> list) {
            items.clear();
            if (list != null) items.addAll(list);
            notifyDataSetChanged();
        }

        @NonNull
        @Override
        public PcVH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            Context ctx = parent.getContext();
            int contentW = Math.max(dp(260), ctx.getResources().getDisplayMetrics().widthPixels - dp(36));
            int colW = (contentW - dp(12)) / 2;
            int thumbH = Math.round(colW * 9f / 16f);

            CardView pcCard = new CardView(ctx);
            pcCard.setLayoutParams(new RecyclerView.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            pcCard.setRadius(dp(18));
            pcCard.setCardElevation(dp(3));
            pcCard.setCardBackgroundColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));

            LinearLayout col = new LinearLayout(ctx);
            col.setOrientation(LinearLayout.VERTICAL);
            GradientDrawable pcBg = new GradientDrawable();
            pcBg.setCornerRadius(dp(18));
            pcBg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
            pcBg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2C2450" : "#E9E3F8"));
            col.setBackground(pcBg);

            ImageView iv = new ImageView(ctx);
            iv.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, thumbH));
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            col.addView(iv);

            LinearLayout bottom = new LinearLayout(ctx);
            bottom.setOrientation(LinearLayout.HORIZONTAL);
            bottom.setGravity(Gravity.CENTER_VERTICAL);
            bottom.setPadding(dp(12), dp(10), dp(12), dp(10));

            TextView tvTitle = new TextView(ctx);
            LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            tLp.setMarginEnd(dp(6));
            tvTitle.setLayoutParams(tLp);
            tvTitle.setTextColor(Color.parseColor(isDarkTheme ? "#EFECFA" : "#17122E"));
            tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
            tvTitle.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
            tvTitle.setLineSpacing(0f, 1.15f);
            tvTitle.setMaxLines(2);
            tvTitle.setMinLines(2);
            tvTitle.setEllipsize(TextUtils.TruncateAt.END);
            bottom.addView(tvTitle);

            TextView chevBox = new TextView(ctx);
            chevBox.setLayoutParams(new LinearLayout.LayoutParams(dp(26), dp(26)));
            chevBox.setGravity(Gravity.CENTER);
            chevBox.setIncludeFontPadding(false);
            chevBox.setText("›");
            chevBox.setTextColor(Color.WHITE);
            chevBox.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f);
            chevBox.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
            GradientDrawable chBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#9155F7"), Color.parseColor("#4C1BB8")}
            );
            chBg.setCornerRadius(dp(9));
            chevBox.setBackground(chBg);
            bottom.addView(chevBox);

            col.addView(bottom);
            pcCard.addView(col);
            return new PcVH(pcCard, iv, tvTitle);
        }

        @Override
        public void onBindViewHolder(@NonNull PcVH holder, int position) {
            final Models.CourseCard c = items.get(position);
            String rawImg = (c.coverUrl != null && !c.coverUrl.isEmpty()) ? c.coverUrl : c.thumbnailUrl;
            Glide.with(CoursesFragment.this)
                    .load(ApiClient.resolveUrl(rawImg))
                    .diskCacheStrategy(DiskCacheStrategy.ALL)
                    .centerCrop()
                    .into(holder.iv);
            holder.tvTitle.setText(c.title != null ? c.title : "");
            holder.itemView.setOnClickListener(v -> onTap.onTap(c));
        }

        @Override
        public int getItemCount() {
            return items.size();
        }

        final class PcVH extends RecyclerView.ViewHolder {
            final ImageView iv;
            final TextView tvTitle;

            PcVH(@NonNull View itemView, ImageView iv, TextView tvTitle) {
                super(itemView);
                this.iv = iv;
                this.tvTitle = tvTitle;
            }
        }
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
