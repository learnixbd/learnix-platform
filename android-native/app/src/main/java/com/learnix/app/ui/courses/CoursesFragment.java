package com.learnix.app.ui.courses;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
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
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.course.CourseDetailActivity;
import com.learnix.app.ui.course.CourseEnrollActivity;

import java.util.ArrayList;
import java.util.List;

/**
 * Displays the logged-in student's Enrolled Courses with a bold, eye-catching header banner
 * alongside wide 16:9 Premium Course cards tailored to their exact Class & Batch profile
 * with strikethrough original prices, real discounted prices, and % OFF badges.
 */
public class CoursesFragment extends Fragment {
    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private TextView tvPageTitle, tvSubtitle, tvBatchBadge;
    private RecyclerView rvCourses;
    private WideCourseSectionAdapter sectionAdapter;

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
        UiInsets.applyTopInset(view.findViewById(R.id.coursesTopBar));

        swipeRefresh = view.findViewById(R.id.coursesSwipe);
        progressBar = view.findViewById(R.id.coursesProgress);
        tvEmpty = view.findViewById(R.id.tvCoursesEmpty);
        tvPageTitle = view.findViewById(R.id.tvCoursesPageTitle);
        tvSubtitle = view.findViewById(R.id.tvCoursesSubtitle);
        tvBatchBadge = view.findViewById(R.id.tvCoursesBatchBadge);
        rvCourses = view.findViewById(R.id.rvCoursesList);

        sectionAdapter = new WideCourseSectionAdapter(
                course -> {
                    Intent i = new Intent(requireContext(), CourseDetailActivity.class);
                    i.putExtra("slug", course.slug);
                    i.putExtra("title", course.title);
                    startActivity(i);
                    requireActivity().overridePendingTransition(R.anim.theme_fade_in, R.anim.theme_fade_out);
                },
                course -> {
                    if (course.isEnrolled) {
                        Intent i = new Intent(requireContext(), CourseDetailActivity.class);
                        i.putExtra("slug", course.slug);
                        i.putExtra("title", course.title);
                        startActivity(i);
                    } else {
                        Intent i = new Intent(requireContext(), CourseEnrollActivity.class);
                        i.putExtra("slug", course.slug);
                        i.putExtra("title", course.title);
                        startActivity(i);
                    }
                    requireActivity().overridePendingTransition(R.anim.theme_fade_in, R.anim.theme_fade_out);
                }
        );

        rvCourses.setLayoutManager(new LinearLayoutManager(requireContext()));
        rvCourses.setItemViewCacheSize(16);
        rvCourses.setAdapter(sectionAdapter);

        swipeRefresh.setOnRefreshListener(this::loadStudentCourses);
        refreshHeaderAndLoad();
    }

    @Override
    public void onResume() {
        super.onResume();
        refreshHeaderAndLoad();
    }

    private void refreshHeaderAndLoad() {
        String resolved = resolveStudentBatch();
        studentBatch = (resolved == null || resolved.isEmpty()) ? "SSC 27" : resolved;
        tvBatchBadge.setText(studentBatch);
        tvPageTitle.setText("My Class & Courses");
        tvSubtitle.setText("Tailored exclusively to your " + studentBatch + " academic profile");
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
        if (!swipeRefresh.isRefreshing() && sectionAdapter.getItemCount() == 0) {
            progressBar.setVisibility(View.VISIBLE);
        }
        tvEmpty.setVisibility(View.GONE);
        pendingRequests = 2;

        ApiClient.get("/courses?enrolled=true", Models.CoursesSearchResponse.class, new ApiClient.Callback<Models.CoursesSearchResponse>() {
            @Override
            public void onSuccess(Models.CoursesSearchResponse data) {
                enrolledList = (data != null && data.courses != null) ? data.courses : new ArrayList<>();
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

        sectionAdapter.submitSections(enrolledList, batchList, studentBatch);
        if (enrolledList.isEmpty() && batchList.isEmpty()) {
            tvEmpty.setText("No courses published for " + studentBatch + " yet.");
            tvEmpty.setVisibility(View.VISIBLE);
        } else {
            tvEmpty.setVisibility(View.GONE);
        }
    }

    private static class WideCourseSectionAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        private static final int TYPE_HEADER = 0;
        private static final int TYPE_COURSE = 1;

        interface OnCardClick { void onClick(Models.CourseCard course); }

        static class RowItem {
            final boolean header;
            final boolean enrolledSpotlight;
            final String headerTitle;
            final String headerSub;
            final String countLabel;
            final Models.CourseCard course;

            RowItem(boolean enrolledSpotlight, String headerTitle, String headerSub, String countLabel) {
                this.header = true;
                this.enrolledSpotlight = enrolledSpotlight;
                this.headerTitle = headerTitle;
                this.headerSub = headerSub;
                this.countLabel = countLabel;
                this.course = null;
            }

            RowItem(Models.CourseCard course) {
                this.header = false;
                this.enrolledSpotlight = false;
                this.headerTitle = null;
                this.headerSub = null;
                this.countLabel = null;
                this.course = course;
            }
        }

        private final List<RowItem> rows = new ArrayList<>();
        private final OnCardClick onCardClick;
        private final OnCardClick onActionClick;
        private int lastAnimatedPos = -1;

        WideCourseSectionAdapter(OnCardClick onCardClick, OnCardClick onActionClick) {
            this.onCardClick = onCardClick;
            this.onActionClick = onActionClick;
        }

        void submitSections(List<Models.CourseCard> enrolled, List<Models.CourseCard> premium, String batchLabel) {
            rows.clear();
            lastAnimatedPos = -1;
            if (enrolled != null && !enrolled.isEmpty()) {
                rows.add(new RowItem(
                        true,
                        "My Enrolled Courses",
                        "Jump straight back into your active classes & notes",
                        enrolled.size() + " Active"
                ));
                for (Models.CourseCard c : enrolled) {
                    rows.add(new RowItem(c));
                }
            }
            if (premium != null && !premium.isEmpty()) {
                rows.add(new RowItem(
                        false,
                        "Premium Courses · " + batchLabel,
                        "Structured HD tracks with 7-Day Free Trial & Discount",
                        String.valueOf(premium.size())
                ));
                for (Models.CourseCard c : premium) {
                    rows.add(new RowItem(c));
                }
            }
            notifyDataSetChanged();
        }

        @Override
        public int getItemViewType(int position) {
            return rows.get(position).header ? TYPE_HEADER : TYPE_COURSE;
        }

        @NonNull
        @Override
        public RecyclerView.ViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            LayoutInflater inf = LayoutInflater.from(parent.getContext());
            if (viewType == TYPE_HEADER) {
                return new HeaderVH(inf.inflate(R.layout.item_courses_section_header, parent, false));
            }
            return new WideCardVH(inf.inflate(R.layout.item_course_card_mini, parent, false));
        }

        @Override
        public void onBindViewHolder(@NonNull RecyclerView.ViewHolder holder, int position) {
            RowItem item = rows.get(position);
            float density = holder.itemView.getResources().getDisplayMetrics().density;

            if (holder instanceof HeaderVH) {
                HeaderVH h = (HeaderVH) holder;
                h.tvTitle.setText(item.headerTitle);
                h.tvSub.setText(item.headerSub);
                h.tvCount.setText(item.countLabel);

                GradientDrawable cardBg = new GradientDrawable();
                cardBg.setCornerRadius(16f * density);
                GradientDrawable iconBg = new GradientDrawable();
                iconBg.setCornerRadius(10f * density);
                GradientDrawable countBg = new GradientDrawable();
                countBg.setCornerRadius(999f);

                if (item.enrolledSpotlight) {
                    h.tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20.5f);
                    cardBg.setColor(Color.parseColor("#1810B981"));
                    cardBg.setStroke(Math.round(1.5f * density), Color.parseColor("#5510B981"));
                    iconBg.setColor(Color.parseColor("#10B981"));
                    h.tvIcon.setText("✓");
                    countBg.setColor(Color.parseColor("#059669"));
                    h.tvSub.setTextColor(Color.parseColor("#10B981"));
                } else {
                    h.tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f);
                    cardBg.setColor(Color.parseColor("#144F46E5"));
                    cardBg.setStroke(Math.round(1f * density), Color.parseColor("#386366F1"));
                    iconBg.setColor(Color.parseColor("#4F46E5"));
                    h.tvIcon.setText("★");
                    countBg.setColor(Color.parseColor("#4F46E5"));
                    h.tvSub.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.text_secondary));
                }
                h.root.setBackground(cardBg);
                h.tvIcon.setBackground(iconBg);
                h.tvCount.setBackground(countBg);
                return;
            }

            WideCardVH h = (WideCardVH) holder;
            Models.CourseCard c = item.course;
            h.tvTitle.setText(c.title);
            h.tvInstructor.setText(c.instructorName != null ? c.instructorName : "Learnix Faculty");
            String batchPrefix = (c.batchName != null && !c.batchName.isEmpty()) ? (c.batchName + " · ") : "";
            h.tvMeta.setText(batchPrefix + c.totalLessons + " HD lessons · " + Models.formatDuration(c.totalDurationSec));

            String catName = (c.category != null && c.category.name != null && !c.category.name.isEmpty())
                    ? c.category.name
                    : "PREMIUM";
            h.tvBadge.setText(catName.toUpperCase());

            int resolvedPaid = Models.resolvePaidCents(c.paidPriceCents, c.priceCents, c.originalCents);
            int resolvedOrig = Models.resolveOriginalCents(c.originalCents, resolvedPaid);
            int discountPct = Models.resolveDiscountPercent(c.discountPercent, resolvedPaid, resolvedOrig);

            if (c.isEnrolled) {
                h.tvDiscount.setVisibility(View.GONE);
                h.tvOrigPrice.setVisibility(View.GONE);
                if (c.trialActive) {
                    h.tvPrice.setText("7-Day Trial Active");
                    h.tvSubPrice.setText("100% Ad-Free Mobile Trial");
                } else {
                    h.tvPrice.setText(c.adsEnabled ? "Enrolled (Free)" : "Enrolled (Ad-Free)");
                    h.tvSubPrice.setText(c.adsEnabled ? "Tap to watch · Upgrade anytime" : "Lifetime Zero Ads Active");
                }
                h.tvPrice.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.accent_emerald));
                h.btnAction.setText("Watch Now →");
                GradientDrawable watchBg = new GradientDrawable();
                watchBg.setCornerRadius(10f * density);
                watchBg.setColor(Color.parseColor("#059669"));
                h.btnAction.setBackground(watchBg);
                h.btnAction.setTextColor(Color.WHITE);

                if (c.progressPercent > 0) {
                    h.pbProgress.setVisibility(View.VISIBLE);
                    h.pbProgress.setProgress(c.progressPercent);
                } else {
                    h.pbProgress.setVisibility(View.GONE);
                }
            } else {
                h.tvPrice.setText(Models.formatPrice(resolvedPaid));
                h.tvPrice.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.text_primary));

                h.tvOrigPrice.setVisibility(View.VISIBLE);
                h.tvOrigPrice.setText(Models.formatPrice(resolvedOrig));
                h.tvOrigPrice.setPaintFlags(h.tvOrigPrice.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);

                h.tvSubPrice.setText("7-Day Free Trial · or ৳0 Free w/ Ads");

                if (discountPct > 0) {
                    h.tvDiscount.setVisibility(View.VISIBLE);
                    h.tvDiscount.setText(discountPct + "% OFF");
                    GradientDrawable discBg = new GradientDrawable(
                            GradientDrawable.Orientation.LEFT_RIGHT,
                            new int[]{Color.parseColor("#E11D48"), Color.parseColor("#F97316")}
                    );
                    discBg.setCornerRadius(999f);
                    h.tvDiscount.setBackground(discBg);
                } else {
                    h.tvDiscount.setVisibility(View.GONE);
                }

                h.btnAction.setText("Enroll →");
                h.btnAction.setBackgroundResource(R.drawable.bg_gradient_primary);
                h.btnAction.setTextColor(Color.WHITE);
                h.pbProgress.setVisibility(View.GONE);
            }

            String imgUrl = ApiClient.resolveUrl(c.thumbnailUrl != null ? c.thumbnailUrl : c.coverUrl);
            Glide.with(h.itemView.getContext())
                    .load(imgUrl)
                    .diskCacheStrategy(DiskCacheStrategy.ALL)
                    .dontAnimate()
                    .centerCrop()
                    .placeholder(R.color.bg_surface_elevated)
                    .into(h.ivThumb);

            h.itemView.setOnClickListener(v -> onCardClick.onClick(c));
            h.btnAction.setOnClickListener(v -> onActionClick.onClick(c));

            if (position > lastAnimatedPos && position < 10) {
                lastAnimatedPos = position;
                h.itemView.setAlpha(0f);
                h.itemView.setTranslationY(16f);
                h.itemView.animate()
                        .alpha(1f)
                        .translationY(0f)
                        .setDuration(180)
                        .setInterpolator(new DecelerateInterpolator())
                        .start();
            }
        }

        @Override
        public int getItemCount() {
            return rows.size();
        }

        static class HeaderVH extends RecyclerView.ViewHolder {
            final LinearLayout root;
            final TextView tvIcon, tvTitle, tvSub, tvCount;
            HeaderVH(@NonNull View v) {
                super(v);
                root = v.findViewById(R.id.layoutSectionHeaderCard);
                tvIcon = v.findViewById(R.id.tvSectionAccentIcon);
                tvTitle = v.findViewById(R.id.tvSectionTitle);
                tvSub = v.findViewById(R.id.tvSectionSub);
                tvCount = v.findViewById(R.id.tvSectionCount);
            }
        }

        static class WideCardVH extends RecyclerView.ViewHolder {
            final ImageView ivThumb;
            final TextView tvBadge, tvDiscount, tvTitle, tvInstructor, tvMeta, tvPrice, tvOrigPrice, tvSubPrice, btnAction;
            final ProgressBar pbProgress;

            WideCardVH(@NonNull View v) {
                super(v);
                ivThumb = v.findViewById(R.id.ivMiniThumb);
                tvBadge = v.findViewById(R.id.tvMiniBadge);
                tvDiscount = v.findViewById(R.id.tvMiniDiscount);
                tvTitle = v.findViewById(R.id.tvMiniTitle);
                tvInstructor = v.findViewById(R.id.tvMiniInstructor);
                tvMeta = v.findViewById(R.id.tvMiniMeta);
                tvPrice = v.findViewById(R.id.tvMiniPrice);
                tvOrigPrice = v.findViewById(R.id.tvMiniOrigPrice);
                tvSubPrice = v.findViewById(R.id.tvMiniSubPrice);
                btnAction = v.findViewById(R.id.btnMiniAction);
                pbProgress = v.findViewById(R.id.pbMiniProgress);
            }
        }
    }
}
