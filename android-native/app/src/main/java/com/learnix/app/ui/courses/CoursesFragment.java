package com.learnix.app.ui.courses;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.AuthActivity;
import com.learnix.app.ui.course.CourseDetailActivity;
import com.learnix.app.ui.exams.TakeExamActivity;
import com.learnix.app.ui.home.CourseCardAdapter;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public class CoursesFragment extends Fragment {
    private static final List<String> BATCH_PILLS = Arrays.asList(
            "All",
            "Admission",
            "HSC 28",
            "HSC 27",
            "SSC 27",
            "SSC 28",
            "Class 9",
            "Class 8",
            "Class 7",
            "Class 6"
    );

    private static final int MODE_MY_CLASS = 0;
    private static final int MODE_PURCHASED = 1;
    private static final int MODE_ALL = 2;

    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private TextView tvPageTitle, tvSubtitle;
    private TextView btnModeMyClass, btnModePurchased, btnModeAll;
    private RecyclerView rvBatchPills, rvCourses;
    private BatchPillAdapter batchPillAdapter;
    private CourseCardAdapter coursesAdapter;
    private int currentMode = MODE_MY_CLASS;
    private String selectedBatch = "All";
    private String studentAcademicBatch = "";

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
        btnModeMyClass = view.findViewById(R.id.btnModeMyClass);
        btnModePurchased = view.findViewById(R.id.btnModePurchased);
        btnModeAll = view.findViewById(R.id.btnModeAll);
        rvBatchPills = view.findViewById(R.id.rvBatchPills);
        rvCourses = view.findViewById(R.id.rvCoursesList);

        studentAcademicBatch = resolveStudentBatch();

        rvBatchPills.setLayoutManager(new LinearLayoutManager(requireContext(), LinearLayoutManager.HORIZONTAL, false));
        batchPillAdapter = new BatchPillAdapter(BATCH_PILLS, batch -> {
            selectedBatch = batch;
            if (currentMode == MODE_ALL) {
                loadCourses();
            }
        });
        rvBatchPills.setAdapter(batchPillAdapter);

        rvCourses.setLayoutManager(new LinearLayoutManager(requireContext()));
        coursesAdapter = new CourseCardAdapter(true, course -> {
            Intent i = new Intent(requireContext(), CourseDetailActivity.class);
            i.putExtra("slug", course.slug);
            i.putExtra("title", course.title);
            startActivity(i);
        });
        rvCourses.setAdapter(coursesAdapter);

        btnModeMyClass.setOnClickListener(v -> setMode(MODE_MY_CLASS));
        btnModePurchased.setOnClickListener(v -> setMode(MODE_PURCHASED));
        btnModeAll.setOnClickListener(v -> setMode(MODE_ALL));
        swipeRefresh.setOnRefreshListener(this::loadCourses);

        setMode(studentAcademicBatch.isEmpty() ? MODE_ALL : MODE_MY_CLASS);
    }

    @Override
    public void onResume() {
        super.onResume();
        studentAcademicBatch = resolveStudentBatch();
        loadCourses();
    }

    private String resolveStudentBatch() {
        Models.User user = ApiClient.getCachedUser();
        if (user == null || user.academicProfile == null) return "";
        Models.AcademicProfile p = user.academicProfile;
        String combined = ((p.batch != null ? p.batch : "") + " "
                + (p.level != null ? p.level : "") + " "
                + (p.stream != null ? p.stream : "")).toLowerCase();
        if (combined.contains("admission")) return "Admission";
        if (combined.contains("hsc") && (combined.contains("28") || combined.contains("2028"))) return "HSC 28";
        if (combined.contains("hsc") && (combined.contains("27") || combined.contains("2027"))) return "HSC 27";
        if (combined.contains("ssc") && (combined.contains("27") || combined.contains("2027"))) return "SSC 27";
        if (combined.contains("ssc") && (combined.contains("28") || combined.contains("2028"))) return "SSC 28";
        if (combined.contains("class 9") || combined.contains("class9")) return "Class 9";
        if (combined.contains("class 8") || combined.contains("class8")) return "Class 8";
        if (combined.contains("class 7") || combined.contains("class7")) return "Class 7";
        if (combined.contains("class 6") || combined.contains("class6")) return "Class 6";
        if (p.batch != null && !p.batch.isEmpty()) return p.batch;
        if (p.level != null && !p.level.isEmpty()) return p.level;
        return p.stream != null ? p.stream : "";
    }

    private void styleModeBtn(TextView btn, boolean active) {
        btn.setBackgroundResource(active ? R.drawable.bg_nav_active_pill : 0);
        btn.setTextColor(active ? Color.parseColor("#4F46E5") : Color.parseColor("#64748B"));
        btn.setTypeface(null, active ? Typeface.BOLD : Typeface.NORMAL);
    }

    private void setMode(int mode) {
        currentMode = mode;
        styleModeBtn(btnModeMyClass, mode == MODE_MY_CLASS);
        styleModeBtn(btnModePurchased, mode == MODE_PURCHASED);
        styleModeBtn(btnModeAll, mode == MODE_ALL);

        if (mode == MODE_MY_CLASS) {
            tvPageTitle.setText(studentAcademicBatch.isEmpty() ? "My Academic Courses" : studentAcademicBatch + " Courses");
            tvSubtitle.setText(studentAcademicBatch.isEmpty()
                    ? "All platform courses for your academic profile"
                    : "All platforms (Acs, Fahad's Tutorial, Redwan's Method, Hulkenistain, 10MS & Udvas) for " + studentAcademicBatch);
            rvBatchPills.setVisibility(View.GONE);
        } else if (mode == MODE_PURCHASED) {
            tvPageTitle.setText("My Purchased Courses");
            tvSubtitle.setText("Courses you have bought & unlocked");
            rvBatchPills.setVisibility(View.GONE);
        } else {
            tvPageTitle.setText("All Courses");
            tvSubtitle.setText("Browse all batches and platforms");
            rvBatchPills.setVisibility(View.VISIBLE);
        }
        loadCourses();
    }

    private void loadCourses() {
        if (!swipeRefresh.isRefreshing()) progressBar.setVisibility(View.VISIBLE);
        tvEmpty.setVisibility(View.GONE);

        String path = "/courses";
        if (currentMode == MODE_PURCHASED) {
            path = "/courses?enrolled=true";
        } else if (currentMode == MODE_MY_CLASS && !studentAcademicBatch.isEmpty()) {
            path = "/courses?batch=" + Uri.encode(studentAcademicBatch);
        } else if (currentMode == MODE_ALL && selectedBatch != null && !"All".equalsIgnoreCase(selectedBatch)) {
            path = "/courses?batch=" + Uri.encode(selectedBatch);
        }

        ApiClient.get(path, Models.CoursesSearchResponse.class, new ApiClient.Callback<Models.CoursesSearchResponse>() {
            @Override
            public void onSuccess(Models.CoursesSearchResponse data) {
                if (!isAdded()) return;
                progressBar.setVisibility(View.GONE);
                swipeRefresh.setRefreshing(false);
                List<Models.CourseCard> list = data != null ? data.courses : null;
                coursesAdapter.setItems(list);
                if (currentMode == MODE_PURCHASED) {
                    tvEmpty.setText("No purchased courses yet. Tap any course and click Buy Now (৳0) to unlock instantly.");
                } else if (currentMode == MODE_MY_CLASS && !studentAcademicBatch.isEmpty()) {
                    tvEmpty.setText("No courses published for " + studentAcademicBatch + " yet.");
                } else if (selectedBatch != null && !"All".equalsIgnoreCase(selectedBatch)) {
                    tvEmpty.setText("No courses available for " + selectedBatch + " right now.");
                } else {
                    tvEmpty.setText("No courses published yet.");
                }
                tvEmpty.setVisibility(list == null || list.isEmpty() ? View.VISIBLE : View.GONE);
            }

            @Override
            public void onError(String message, int statusCode) {
                if (!isAdded()) return;
                progressBar.setVisibility(View.GONE);
                swipeRefresh.setRefreshing(false);
                tvEmpty.setText(message);
                tvEmpty.setVisibility(View.VISIBLE);
            }
        });
    }

    private static class BatchPillAdapter extends RecyclerView.Adapter<BatchPillAdapter.PillVH> {
        interface OnBatchSelected { void onSelect(String batch); }
        private final List<String> items;
        private final OnBatchSelected listener;
        private String selected = "All";

        BatchPillAdapter(List<String> items, OnBatchSelected listener) {
            this.items = items;
            this.listener = listener;
        }

        @NonNull
        @Override
        public PillVH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            float d = parent.getResources().getDisplayMetrics().density;
            TextView tv = new TextView(parent.getContext());
            RecyclerView.LayoutParams lp = new RecyclerView.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    (int) (38 * d));
            lp.setMarginEnd((int) (8 * d));
            tv.setLayoutParams(lp);
            tv.setGravity(Gravity.CENTER);
            tv.setMinWidth((int) (58 * d));
            tv.setPadding((int) (18 * d), 0, (int) (18 * d), 0);
            tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            tv.setTypeface(null, Typeface.BOLD);
            return new PillVH(tv);
        }

        @Override
        public void onBindViewHolder(@NonNull PillVH holder, int position) {
            String label = items.get(position);
            boolean active = label.equalsIgnoreCase(selected);
            holder.tv.setText(label);
            holder.tv.setBackgroundResource(active
                    ? R.drawable.bg_batch_pill_selected
                    : R.drawable.bg_batch_pill_default);
            holder.tv.setTextColor(active
                    ? Color.parseColor("#061021")
                    : ContextCompat.getColor(holder.tv.getContext(), R.color.text_primary));
            holder.tv.setOnClickListener(v -> {
                if (!label.equalsIgnoreCase(selected)) {
                    selected = label;
                    notifyDataSetChanged();
                    listener.onSelect(label);
                }
            });
        }

        @Override
        public int getItemCount() {
            return items.size();
        }

        static class PillVH extends RecyclerView.ViewHolder {
            final TextView tv;
            PillVH(@NonNull TextView tv) {
                super(tv);
                this.tv = tv;
            }
        }
    }

    private static class ExamsAdapter extends RecyclerView.Adapter<ExamsAdapter.VH> {
        interface OnStartListener { void onStart(Models.ExamSummary exam); }
        private final List<Models.ExamSummary> items = new ArrayList<>();
        private final OnStartListener listener;

        ExamsAdapter(OnStartListener listener) { this.listener = listener; }

        void setItems(List<Models.ExamSummary> list) {
            items.clear();
            if (list != null) items.addAll(list);
            notifyDataSetChanged();
        }

        @NonNull
        @Override
        public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_exam_card, parent, false);
            return new VH(v);
        }

        @Override
        public void onBindViewHolder(@NonNull VH h, int position) {
            Models.ExamSummary e = items.get(position);
            h.tvType.setText(e.examType != null ? e.examType : "EXAM");
            h.tvSubject.setText(e.subject != null ? e.subject : "General");
            h.tvTitle.setText(e.title);
            h.tvMeta.setText(e.durationMinutes + " min · " + e.questionCount + " questions · Negative: -" + e.negativeMarking);
            h.btnStart.setOnClickListener(v -> listener.onStart(e));
        }

        @Override
        public int getItemCount() { return items.size(); }

        static class VH extends RecyclerView.ViewHolder {
            TextView tvType, tvSubject, tvTitle, tvMeta;
            Button btnStart;
            VH(@NonNull View v) {
                super(v);
                tvType = v.findViewById(R.id.tvExamType);
                tvSubject = v.findViewById(R.id.tvExamSubject);
                tvTitle = v.findViewById(R.id.tvExamTitle);
                tvMeta = v.findViewById(R.id.tvExamMeta);
                btnStart = v.findViewById(R.id.btnStartExam);
            }
        }
    }
}
