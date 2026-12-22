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
            "HSC 28",
            "HSC 27",
            "SSC 27",
            "SSC 28",
            "Class 9",
            "Class 8",
            "Class 7",
            "Class 6",
            "Admission"
    );

    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private TextView tvPageTitle;
    private TextView btnModeCourses, btnModeExams;
    private RecyclerView rvBatchPills, rvCourses, rvExams;
    private BatchPillAdapter batchPillAdapter;
    private CourseCardAdapter coursesAdapter;
    private ExamsAdapter examsAdapter;
    private boolean showingExams = false;
    private String selectedBatch = "All";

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
        btnModeCourses = view.findViewById(R.id.btnModeCourses);
        btnModeExams = view.findViewById(R.id.btnModeExams);
        rvBatchPills = view.findViewById(R.id.rvBatchPills);
        rvCourses = view.findViewById(R.id.rvCoursesList);
        rvExams = view.findViewById(R.id.rvCoursesExamsList);

        rvBatchPills.setLayoutManager(new LinearLayoutManager(requireContext(), LinearLayoutManager.HORIZONTAL, false));
        batchPillAdapter = new BatchPillAdapter(BATCH_PILLS, batch -> {
            selectedBatch = batch;
            if (!showingExams) {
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

        rvExams.setLayoutManager(new LinearLayoutManager(requireContext()));
        examsAdapter = new ExamsAdapter(exam -> {
            if (!ApiClient.isLoggedIn()) {
                startActivity(new Intent(requireContext(), AuthActivity.class));
                return;
            }
            Intent i = new Intent(requireContext(), TakeExamActivity.class);
            i.putExtra("examId", exam.id);
            i.putExtra("examTitle", exam.title);
            startActivity(i);
        });
        rvExams.setAdapter(examsAdapter);

        btnModeCourses.setOnClickListener(v -> setMode(false));
        btnModeExams.setOnClickListener(v -> setMode(true));
        swipeRefresh.setOnRefreshListener(this::loadCurrentMode);

        setMode(false);
    }

    private void setMode(boolean exams) {
        showingExams = exams;
        tvPageTitle.setText(exams ? "Exams" : "All Courses");

        btnModeCourses.setBackgroundResource(exams ? 0 : R.drawable.bg_nav_active_pill);
        btnModeCourses.setTextColor(exams ? Color.parseColor("#64748B") : Color.parseColor("#4F46E5"));
        btnModeCourses.setTypeface(null, exams ? Typeface.NORMAL : Typeface.BOLD);

        btnModeExams.setBackgroundResource(exams ? R.drawable.bg_nav_active_pill : 0);
        btnModeExams.setTextColor(exams ? Color.parseColor("#4F46E5") : Color.parseColor("#64748B"));
        btnModeExams.setTypeface(null, exams ? Typeface.BOLD : Typeface.NORMAL);

        rvBatchPills.setVisibility(exams ? View.GONE : View.VISIBLE);
        rvCourses.setVisibility(exams ? View.GONE : View.VISIBLE);
        rvExams.setVisibility(exams ? View.VISIBLE : View.GONE);
        loadCurrentMode();
    }

    private void loadCurrentMode() {
        if (showingExams) {
            loadExams();
        } else {
            loadCourses();
        }
    }

    private void loadCourses() {
        if (!swipeRefresh.isRefreshing()) progressBar.setVisibility(View.VISIBLE);
        tvEmpty.setVisibility(View.GONE);

        String path = "/courses";
        if (selectedBatch != null && !"All".equalsIgnoreCase(selectedBatch)) {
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
                if (selectedBatch != null && !"All".equalsIgnoreCase(selectedBatch)) {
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

    private void loadExams() {
        if (!swipeRefresh.isRefreshing()) progressBar.setVisibility(View.VISIBLE);
        tvEmpty.setVisibility(View.GONE);

        ApiClient.get("/exams", Models.ExamsListResponse.class, new ApiClient.Callback<Models.ExamsListResponse>() {
            @Override
            public void onSuccess(Models.ExamsListResponse data) {
                if (!isAdded()) return;
                progressBar.setVisibility(View.GONE);
                swipeRefresh.setRefreshing(false);
                List<Models.ExamSummary> list = data != null ? data.exams : null;
                examsAdapter.setItems(list);
                tvEmpty.setText("No exams available right now.");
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
