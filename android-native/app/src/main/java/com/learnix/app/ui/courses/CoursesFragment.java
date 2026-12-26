package com.learnix.app.ui.courses;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.GridLayoutManager;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.bumptech.glide.Glide;
import com.bumptech.glide.load.engine.DiskCacheStrategy;
import com.bumptech.glide.load.resource.bitmap.CenterCrop;
import com.bumptech.glide.load.resource.bitmap.RoundedCorners;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.course.CourseDetailActivity;
import com.learnix.app.ui.course.CourseEnrollActivity;
import com.learnix.app.ui.course.CreatorsSectionHelper;
import com.learnix.app.ui.notifications.NotificationsActivity;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Courses Page (Android App):
 * - Top Header: App Logo + learnix Wordmark + Search + Notifications
 * - Below Top Bar: Small neat Batch pill (e.g. SSC 27)
 * - Section 1 ("My Enrolled Courses"): Refined compact title + Wide 16:9 Banners scrolling horizontally RIGHT
 *   (prioritizing TK Ad-Free enrolled courses), zero prices.
 * - Section 2 ("<Batch> Courses"): Compact 2-column grid with JUST image & short title, zero prices.
 *   First click on unenrolled course opens 3-option CourseEnrollActivity (7D Trial / Ads / TK).
 */
public class CoursesFragment extends Fragment {
    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private TextView tvBatchBadge;

    private View headerDefault, headerSearchRow;
    private EditText etSearch;

    private View sectionMyEnrolled, sectionBatchCourses;
    private TextView tvMyEnrolledCount, tvBatchSectionHeader, tvBatchSectionCount;
    private RecyclerView rvEnrolledHorizontal, rvBatchGrid;

    private EnrolledBannerAdapter enrolledAdapter;
    private CompactBatchTileAdapter batchTileAdapter;

    private String studentBatch = "SSC 27";
    private String currentQuery = "";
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
        UiInsets.applyTopInset(view.findViewById(R.id.coursesTopBar));

        swipeRefresh = view.findViewById(R.id.coursesSwipe);
        progressBar = view.findViewById(R.id.coursesProgress);
        tvEmpty = view.findViewById(R.id.tvCoursesEmpty);
        tvBatchBadge = view.findViewById(R.id.tvCoursesBatchBadge);

        headerDefault = view.findViewById(R.id.coursesHeaderDefault);
        headerSearchRow = view.findViewById(R.id.coursesHeaderSearchRow);
        etSearch = view.findViewById(R.id.etCoursesSearch);

        sectionMyEnrolled = view.findViewById(R.id.sectionMyEnrolled);
        sectionBatchCourses = view.findViewById(R.id.sectionBatchCourses);
        tvMyEnrolledCount = view.findViewById(R.id.tvMyEnrolledCount);
        tvBatchSectionHeader = view.findViewById(R.id.tvBatchSectionHeader);
        tvBatchSectionCount = view.findViewById(R.id.tvBatchSectionCount);
        rvEnrolledHorizontal = view.findViewById(R.id.rvEnrolledHorizontal);
        rvBatchGrid = view.findViewById(R.id.rvBatchGrid);

        // Horizontal wide banners scrolling right for My Enrolled Courses
        rvEnrolledHorizontal.setLayoutManager(
                new LinearLayoutManager(requireContext(), LinearLayoutManager.HORIZONTAL, false)
        );
        enrolledAdapter = new EnrolledBannerAdapter(this::handleCourseTap);
        rvEnrolledHorizontal.setAdapter(enrolledAdapter);

        // Compact 2-column grid (just image + short title) for Student's Batch Courses
        rvBatchGrid.setLayoutManager(new GridLayoutManager(requireContext(), 2));
        rvBatchGrid.setNestedScrollingEnabled(false);
        batchTileAdapter = new CompactBatchTileAdapter(this::handleCourseTap);
        rvBatchGrid.setAdapter(batchTileAdapter);

        View btnNotif = view.findViewById(R.id.btnCoursesNotifications);
        if (btnNotif != null) {
            btnNotif.setOnClickListener(v ->
                    startActivity(new Intent(requireContext(), NotificationsActivity.class)));
        }

        View btnSearch = view.findViewById(R.id.btnCoursesSearch);
        if (btnSearch != null) {
            btnSearch.setOnClickListener(v -> openSearchBar());
        }

        View btnCloseSearch = view.findViewById(R.id.btnCloseCoursesSearch);
        if (btnCloseSearch != null) {
            btnCloseSearch.setOnClickListener(v -> closeSearchBar());
        }

        etSearch.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_SEARCH) {
                currentQuery = etSearch.getText().toString().trim();
                loadStudentCourses();
                return true;
            }
            return false;
        });

        etSearch.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable s) {
                String next = s != null ? s.toString().trim() : "";
                if (!next.equals(currentQuery)) {
                    currentQuery = next;
                    loadStudentCourses();
                }
            }
        });

        swipeRefresh.setOnRefreshListener(this::loadStudentCourses);
        LinearLayout creatorsContainer = view.findViewById(R.id.coursesCreatorsContainer);
        if (creatorsContainer != null) {
            CreatorsSectionHelper.populateInto(requireContext(), creatorsContainer);
        }
        refreshHeaderAndLoad();
    }

    @Override
    public void onResume() {
        super.onResume();
        refreshHeaderAndLoad();
    }

    private void openSearchBar() {
        headerDefault.setVisibility(View.GONE);
        headerSearchRow.setVisibility(View.VISIBLE);
        etSearch.requestFocus();
        InputMethodManager imm = (InputMethodManager) requireContext().getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) {
            imm.showSoftInput(etSearch, InputMethodManager.SHOW_IMPLICIT);
        }
    }

    private void closeSearchBar() {
        etSearch.setText("");
        currentQuery = "";
        headerSearchRow.setVisibility(View.GONE);
        headerDefault.setVisibility(View.VISIBLE);
        InputMethodManager imm = (InputMethodManager) requireContext().getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) {
            imm.hideSoftInputFromWindow(etSearch.getWindowToken(), 0);
        }
        loadStudentCourses();
    }

    private void handleCourseTap(Models.CourseCard course) {
        if (course == null || course.slug == null) return;
        if (course.isEnrolled) {
            Intent i = new Intent(requireContext(), CourseDetailActivity.class);
            i.putExtra("slug", course.slug);
            i.putExtra("title", course.title);
            startActivity(i);
        } else {
            // First-time tap on unenrolled course opens 3-option Enrollment Screen (7D Trial, Ads, TK)
            Intent i = new Intent(requireContext(), CourseEnrollActivity.class);
            i.putExtra("slug", course.slug);
            i.putExtra("title", course.title);
            startActivity(i);
        }
        if (getActivity() != null) {
            getActivity().overridePendingTransition(R.anim.theme_fade_in, R.anim.theme_fade_out);
        }
    }

    private void refreshHeaderAndLoad() {
        String resolved = resolveStudentBatch();
        studentBatch = (resolved == null || resolved.isEmpty()) ? "SSC 27" : resolved;
        tvBatchBadge.setText(studentBatch);
        tvBatchSectionHeader.setText(studentBatch + " Courses");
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

        String qParam = currentQuery.isEmpty() ? "" : ("&q=" + Uri.encode(currentQuery));

        ApiClient.get("/courses?enrolled=true" + qParam, Models.CoursesSearchResponse.class, new ApiClient.Callback<Models.CoursesSearchResponse>() {
            @Override
            public void onSuccess(Models.CoursesSearchResponse data) {
                enrolledList = (data != null && data.courses != null) ? new ArrayList<>(data.courses) : new ArrayList<>();
                // Sort TK Ad-Free enrolled courses first, then active 7D trial, then Free enrolled
                Collections.sort(enrolledList, (a, b) -> Integer.compare(tierRank(a), tierRank(b)));
                onPartLoaded();
            }

            @Override
            public void onError(String message, int statusCode) {
                enrolledList = new ArrayList<>();
                onPartLoaded();
            }
        });

        String batchPath = "/courses?batch=" + Uri.encode(studentBatch) + qParam;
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

    private static int tierRank(Models.CourseCard c) {
        if (c == null) return 3;
        if ("PAID_AD_FREE".equalsIgnoreCase(c.enrollmentTier) || (!c.adsEnabled && !c.trialActive)) return 0;
        if (c.trialActive) return 1;
        return 2;
    }

    private void onPartLoaded() {
        pendingRequests--;
        if (pendingRequests > 0 || !isAdded()) return;
        progressBar.setVisibility(View.GONE);
        swipeRefresh.setRefreshing(false);

        if (enrolledList.isEmpty()) {
            sectionMyEnrolled.setVisibility(View.GONE);
        } else {
            sectionMyEnrolled.setVisibility(View.VISIBLE);
            tvMyEnrolledCount.setText(String.valueOf(enrolledList.size()));
            enrolledAdapter.submit(enrolledList);
        }

        tvBatchSectionCount.setText(String.valueOf(batchList.size()));
        batchTileAdapter.submit(batchList);

        if (batchList.isEmpty()) {
            tvEmpty.setText("No courses published for " + studentBatch + " yet.");
            tvEmpty.setVisibility(View.VISIBLE);
        } else {
            tvEmpty.setVisibility(View.GONE);
        }
    }

    interface OnCourseTap {
        void onTap(Models.CourseCard course);
    }

    // =========================================================================
    // 1. Wide Horizontal Banner Adapter for "My Enrolled Courses" (Scrolling Right)
    // =========================================================================
    private static class EnrolledBannerAdapter extends RecyclerView.Adapter<EnrolledBannerAdapter.BannerVH> {
        private final List<Models.CourseCard> items = new ArrayList<>();
        private final OnCourseTap onTap;

        EnrolledBannerAdapter(OnCourseTap onTap) {
            this.onTap = onTap;
        }

        void submit(List<Models.CourseCard> list) {
            items.clear();
            if (list != null) items.addAll(list);
            notifyDataSetChanged();
        }

        @NonNull
        @Override
        public BannerVH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            Context ctx = parent.getContext();
            float d = ctx.getResources().getDisplayMetrics().density;

            FrameLayout card = new FrameLayout(ctx);
            RecyclerView.LayoutParams lp = new RecyclerView.LayoutParams(
                    Math.round(284 * d),
                    Math.round(158 * d)
            );
            lp.setMarginEnd(Math.round(12 * d));
            card.setLayoutParams(lp);
            GradientDrawable frameBg = new GradientDrawable();
            frameBg.setColor(ContextCompat.getColor(ctx, R.color.bg_surface_elevated));
            frameBg.setCornerRadius(16 * d);
            frameBg.setStroke(Math.round(1 * d), ContextCompat.getColor(ctx, R.color.bg_card_stroke));
            card.setBackground(frameBg);
            card.setClipToOutline(true);

            ImageView ivThumb = new ImageView(ctx);
            ivThumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
            card.addView(ivThumb, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));

            // Bottom dark scrim for clean title legibility
            View scrim = new View(ctx);
            GradientDrawable scrimBg = new GradientDrawable(
                    GradientDrawable.Orientation.BOTTOM_TOP,
                    new int[]{Color.parseColor("#D9060918"), Color.parseColor("#4D060918"), Color.TRANSPARENT}
            );
            scrim.setBackground(scrimBg);
            card.addView(scrim, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));

            // Top-left status pill
            TextView tvBadge = new TextView(ctx);
            tvBadge.setTextColor(Color.WHITE);
            tvBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f);
            tvBadge.setTypeface(null, Typeface.BOLD);
            int ph = Math.round(9 * d);
            int pv = Math.round(3.5f * d);
            tvBadge.setPadding(ph, pv, ph, pv);
            GradientDrawable badgeBg = new GradientDrawable();
            badgeBg.setColor(Color.parseColor("#E6059669"));
            badgeBg.setCornerRadius(999f);
            tvBadge.setBackground(badgeBg);
            FrameLayout.LayoutParams blp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.TOP | Gravity.START
            );
            int m = Math.round(10 * d);
            blp.setMargins(m, m, m, m);
            card.addView(tvBadge, blp);

            // Bottom title + play circle row
            LinearLayout bottomRow = new LinearLayout(ctx);
            bottomRow.setOrientation(LinearLayout.HORIZONTAL);
            bottomRow.setGravity(Gravity.CENTER_VERTICAL);
            int bp = Math.round(12 * d);
            bottomRow.setPadding(bp, bp, bp, bp);
            FrameLayout.LayoutParams brlp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.BOTTOM
            );

            TextView tvTitle = new TextView(ctx);
            tvTitle.setTextColor(Color.WHITE);
            tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            tvTitle.setTypeface(null, Typeface.BOLD);
            tvTitle.setMaxLines(1);
            tvTitle.setEllipsize(TextUtils.TruncateAt.END);
            LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f
            );
            tlp.setMarginEnd(Math.round(8 * d));
            bottomRow.addView(tvTitle, tlp);

            FrameLayout playBtn = new FrameLayout(ctx);
            GradientDrawable playBg = new GradientDrawable();
            playBg.setShape(GradientDrawable.OVAL);
            playBg.setColor(Color.parseColor("#1570EF"));
            playBtn.setBackground(playBg);
            ImageView ivPlay = new ImageView(ctx);
            ivPlay.setImageResource(R.drawable.ic_play);
            int pPad = Math.round(8 * d);
            ivPlay.setPadding(pPad, pPad, pPad, pPad);
            playBtn.addView(ivPlay, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));
            int pSize = Math.round(32 * d);
            bottomRow.addView(playBtn, new LinearLayout.LayoutParams(pSize, pSize));
            card.addView(bottomRow, brlp);

            // Thin bottom progress bar
            ProgressBar pb = new ProgressBar(ctx, null, android.R.attr.progressBarStyleHorizontal);
            pb.setMax(100);
            FrameLayout.LayoutParams pblp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Math.round(3 * d),
                    Gravity.BOTTOM
            );
            card.addView(pb, pblp);

            return new BannerVH(card, ivThumb, tvBadge, tvTitle, pb, Math.round(16 * d));
        }

        @Override
        public void onBindViewHolder(@NonNull BannerVH h, int position) {
            Models.CourseCard c = items.get(position);
            h.tvTitle.setText(c.title);

            boolean isPaidAdFree = "PAID_AD_FREE".equalsIgnoreCase(c.enrollmentTier) || (!c.adsEnabled && !c.trialActive);
            h.tvBadge.setText(isPaidAdFree ? "✓ AD-FREE" : (c.trialActive ? "7D TRIAL" : "ACTIVE"));

            if (c.progressPercent > 0) {
                h.pb.setVisibility(View.VISIBLE);
                h.pb.setProgress(c.progressPercent);
            } else {
                h.pb.setVisibility(View.GONE);
            }

            String imgUrl = ApiClient.resolveUrl(c.thumbnailUrl != null ? c.thumbnailUrl : c.coverUrl);
            Glide.with(h.itemView.getContext())
                    .load(imgUrl)
                    .diskCacheStrategy(DiskCacheStrategy.ALL)
                    .transform(new CenterCrop(), new RoundedCorners(h.radiusPx))
                    .placeholder(R.color.bg_surface_elevated)
                    .into(h.ivThumb);

            h.itemView.setOnClickListener(v -> onTap.onTap(c));
        }

        @Override
        public int getItemCount() {
            return items.size();
        }

        static class BannerVH extends RecyclerView.ViewHolder {
            final ImageView ivThumb;
            final TextView tvBadge, tvTitle;
            final ProgressBar pb;
            final int radiusPx;

            BannerVH(@NonNull View itemView, ImageView ivThumb, TextView tvBadge, TextView tvTitle, ProgressBar pb, int radiusPx) {
                super(itemView);
                this.ivThumb = ivThumb;
                this.tvBadge = tvBadge;
                this.tvTitle = tvTitle;
                this.pb = pb;
                this.radiusPx = radiusPx;
            }
        }
    }

    // =========================================================================
    // 2. Compact 2-Column Batch Tile Adapter (JUST Image + Short Title, No Prices)
    // =========================================================================
    private static class CompactBatchTileAdapter extends RecyclerView.Adapter<CompactBatchTileAdapter.TileVH> {
        private final List<Models.CourseCard> items = new ArrayList<>();
        private final OnCourseTap onTap;

        CompactBatchTileAdapter(OnCourseTap onTap) {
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
            float d = ctx.getResources().getDisplayMetrics().density;

            LinearLayout root = new LinearLayout(ctx);
            root.setOrientation(LinearLayout.VERTICAL);
            GridLayoutManager.LayoutParams lp = new GridLayoutManager.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
            );
            int gap = Math.round(5 * d);
            lp.setMargins(gap, 0, gap, Math.round(14 * d));
            root.setLayoutParams(lp);

            FrameLayout thumbFrame = new FrameLayout(ctx);
            LinearLayout.LayoutParams tflp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Math.round(96 * d)
            );
            thumbFrame.setLayoutParams(tflp);
            GradientDrawable thumbBg = new GradientDrawable();
            thumbBg.setColor(ContextCompat.getColor(ctx, R.color.bg_surface_elevated));
            thumbBg.setCornerRadius(12 * d);
            thumbBg.setStroke(Math.round(1 * d), ContextCompat.getColor(ctx, R.color.bg_card_stroke));
            thumbFrame.setBackground(thumbBg);
            thumbFrame.setClipToOutline(true);

            ImageView ivThumb = new ImageView(ctx);
            ivThumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
            thumbFrame.addView(ivThumb, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));

            TextView tvActiveDot = new TextView(ctx);
            tvActiveDot.setText("✓");
            tvActiveDot.setTextColor(Color.WHITE);
            tvActiveDot.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9.5f);
            tvActiveDot.setTypeface(null, Typeface.BOLD);
            tvActiveDot.setGravity(Gravity.CENTER);
            GradientDrawable dotBg = new GradientDrawable();
            dotBg.setShape(GradientDrawable.OVAL);
            dotBg.setColor(Color.parseColor("#059669"));
            tvActiveDot.setBackground(dotBg);
            int dotSize = Math.round(18 * d);
            FrameLayout.LayoutParams dlp = new FrameLayout.LayoutParams(dotSize, dotSize, Gravity.TOP | Gravity.END);
            int dm = Math.round(6 * d);
            dlp.setMargins(dm, dm, dm, dm);
            thumbFrame.addView(tvActiveDot, dlp);
            root.addView(thumbFrame);

            TextView tvTitle = new TextView(ctx);
            tvTitle.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
            tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
            tvTitle.setTypeface(null, Typeface.BOLD);
            tvTitle.setMaxLines(1);
            tvTitle.setEllipsize(TextUtils.TruncateAt.END);
            tvTitle.setPadding(Math.round(2 * d), Math.round(6 * d), Math.round(2 * d), 0);
            root.addView(tvTitle, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
            ));

            return new TileVH(root, ivThumb, tvActiveDot, tvTitle, Math.round(12 * d));
        }

        @Override
        public void onBindViewHolder(@NonNull TileVH h, int position) {
            Models.CourseCard c = items.get(position);
            h.tvTitle.setText(c.title);
            h.tvActiveDot.setVisibility(c.isEnrolled ? View.VISIBLE : View.GONE);

            String imgUrl = ApiClient.resolveUrl(c.thumbnailUrl != null ? c.thumbnailUrl : c.coverUrl);
            Glide.with(h.itemView.getContext())
                    .load(imgUrl)
                    .diskCacheStrategy(DiskCacheStrategy.ALL)
                    .transform(new CenterCrop(), new RoundedCorners(h.radiusPx))
                    .placeholder(R.color.bg_surface_elevated)
                    .into(h.ivThumb);

            h.itemView.setOnClickListener(v -> onTap.onTap(c));
        }

        @Override
        public int getItemCount() {
            return items.size();
        }

        static class TileVH extends RecyclerView.ViewHolder {
            final ImageView ivThumb;
            final TextView tvActiveDot;
            final TextView tvTitle;
            final int radiusPx;

            TileVH(@NonNull View itemView, ImageView ivThumb, TextView tvActiveDot, TextView tvTitle, int radiusPx) {
                super(itemView);
                this.ivThumb = ivThumb;
                this.tvActiveDot = tvActiveDot;
                this.tvTitle = tvTitle;
                this.radiusPx = radiusPx;
            }
        }
    }
}
