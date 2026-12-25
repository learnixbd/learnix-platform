package com.learnix.app.ui.courses;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
import android.widget.ImageView;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.GridLayoutManager;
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
 * Displays ONLY the logged-in student's Enrolled Courses and Premium Courses for their
 * exact academic profile (Class & Batch) in a sleek 2-column compact card grid.
 * No "All Courses" tab or cross-batch clutter.
 */
public class CoursesFragment extends Fragment {
    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private TextView tvPageTitle, tvSubtitle, tvBatchBadge;
    private RecyclerView rvCourses;
    private MiniCourseSectionAdapter sectionAdapter;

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

        sectionAdapter = new MiniCourseSectionAdapter(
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

        GridLayoutManager glm = new GridLayoutManager(requireContext(), 2);
        glm.setSpanSizeLookup(new GridLayoutManager.SpanSizeLookup() {
            @Override
            public int getSpanSize(int position) {
                return sectionAdapter.isHeader(position) ? 2 : 1;
            }
        });
        rvCourses.setLayoutManager(glm);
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
        tvPageTitle.setText(studentBatch + " Courses");
        tvSubtitle.setText("Enrolled & Premium courses for your " + studentBatch + " profile");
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

    private static class MiniCourseSectionAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        private static final int TYPE_HEADER = 0;
        private static final int TYPE_COURSE = 1;

        interface OnCardClick { void onClick(Models.CourseCard course); }

        static class RowItem {
            final boolean header;
            final String headerTitle;
            final int headerCount;
            final Models.CourseCard course;

            RowItem(String headerTitle, int headerCount) {
                this.header = true;
                this.headerTitle = headerTitle;
                this.headerCount = headerCount;
                this.course = null;
            }

            RowItem(Models.CourseCard course) {
                this.header = false;
                this.headerTitle = null;
                this.headerCount = 0;
                this.course = course;
            }
        }

        private final List<RowItem> rows = new ArrayList<>();
        private final OnCardClick onCardClick;
        private final OnCardClick onActionClick;
        private int lastAnimatedPos = -1;

        MiniCourseSectionAdapter(OnCardClick onCardClick, OnCardClick onActionClick) {
            this.onCardClick = onCardClick;
            this.onActionClick = onActionClick;
        }

        boolean isHeader(int position) {
            return position >= 0 && position < rows.size() && rows.get(position).header;
        }

        void submitSections(List<Models.CourseCard> enrolled, List<Models.CourseCard> premium, String batchLabel) {
            rows.clear();
            lastAnimatedPos = -1;
            if (enrolled != null && !enrolled.isEmpty()) {
                rows.add(new RowItem("My Enrolled Courses", enrolled.size()));
                for (Models.CourseCard c : enrolled) {
                    rows.add(new RowItem(c));
                }
            }
            if (premium != null && !premium.isEmpty()) {
                rows.add(new RowItem("Premium Courses · " + batchLabel, premium.size()));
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
            return new MiniCardVH(inf.inflate(R.layout.item_course_card_mini, parent, false));
        }

        @Override
        public void onBindViewHolder(@NonNull RecyclerView.ViewHolder holder, int position) {
            RowItem item = rows.get(position);
            if (holder instanceof HeaderVH) {
                HeaderVH h = (HeaderVH) holder;
                h.tvTitle.setText(item.headerTitle);
                h.tvCount.setText(String.valueOf(item.headerCount));
                return;
            }

            MiniCardVH h = (MiniCardVH) holder;
            Models.CourseCard c = item.course;
            h.tvTitle.setText(c.title);
            h.tvInstructor.setText(c.instructorName != null ? c.instructorName : "Learnix Faculty");
            h.tvMeta.setText(c.totalLessons + " lessons · " + Models.formatDuration(c.totalDurationSec));

            String catName = (c.category != null && c.category.name != null && !c.category.name.isEmpty())
                    ? c.category.name
                    : "PREMIUM";
            h.tvBadge.setText(catName.toUpperCase());

            int resolvedPaid = c.paidPriceCents > 0 ? c.paidPriceCents : (c.priceCents > 0 ? c.priceCents : 49900);
            if (c.isEnrolled) {
                h.tvPrice.setText(c.adsEnabled ? "Free Plan" : "Ad-Free");
                h.btnAction.setText("Watch");
                h.btnAction.setBackgroundResource(R.drawable.bg_badge_free);
                h.btnAction.setTextColor(androidx.core.content.ContextCompat.getColor(h.itemView.getContext(), R.color.accent_emerald));
                if (c.progressPercent > 0) {
                    h.pbProgress.setVisibility(View.VISIBLE);
                    h.pbProgress.setProgress(c.progressPercent);
                } else {
                    h.pbProgress.setVisibility(View.GONE);
                }
            } else {
                h.tvPrice.setText(Models.formatPrice(resolvedPaid) + " / Free");
                h.btnAction.setText("Enroll");
                h.btnAction.setBackgroundResource(R.drawable.bg_gradient_primary);
                h.btnAction.setTextColor(androidx.core.content.ContextCompat.getColor(h.itemView.getContext(), R.color.white));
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

            if (position > lastAnimatedPos && position < 14) {
                lastAnimatedPos = position;
                h.itemView.setAlpha(0f);
                h.itemView.setTranslationY(18f);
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
            final TextView tvTitle, tvCount;
            HeaderVH(@NonNull View v) {
                super(v);
                tvTitle = v.findViewById(R.id.tvSectionTitle);
                tvCount = v.findViewById(R.id.tvSectionCount);
            }
        }

        static class MiniCardVH extends RecyclerView.ViewHolder {
            final ImageView ivThumb;
            final TextView tvBadge, tvTitle, tvInstructor, tvMeta, tvPrice, btnMini;
            final TextView btnAction;
            final ProgressBar pbProgress;

            MiniCardVH(@NonNull View v) {
                super(v);
                ivThumb = v.findViewById(R.id.ivMiniThumb);
                tvBadge = v.findViewById(R.id.tvMiniBadge);
                tvTitle = v.findViewById(R.id.tvMiniTitle);
                tvInstructor = v.findViewById(R.id.tvMiniInstructor);
                tvMeta = v.findViewById(R.id.tvMiniMeta);
                tvPrice = v.findViewById(R.id.tvMiniPrice);
                btnMini = v.findViewById(R.id.btnMiniAction);
                btnAction = btnMini;
                pbProgress = v.findViewById(R.id.pbMiniProgress);
            }
        }
    }
}
