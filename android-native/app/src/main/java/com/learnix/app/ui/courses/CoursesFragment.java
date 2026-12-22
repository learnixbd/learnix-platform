package com.learnix.app.ui.courses;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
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
import java.util.List;

public class CoursesFragment extends Fragment {
    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private TextView btnModeCourses, btnModeExams;
    private RecyclerView rvCourses, rvExams;
    private CourseCardAdapter coursesAdapter;
    private ExamsAdapter examsAdapter;
    private boolean showingExams = false;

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
        btnModeCourses = view.findViewById(R.id.btnModeCourses);
        btnModeExams = view.findViewById(R.id.btnModeExams);
        rvCourses = view.findViewById(R.id.rvCoursesList);
        rvExams = view.findViewById(R.id.rvCoursesExamsList);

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
        btnModeCourses.setBackgroundResource(exams ? 0 : R.drawable.bg_nav_active_pill);
        btnModeCourses.setTextColor(exams ? Color.parseColor("#64748B") : Color.parseColor("#4F46E5"));
        btnModeCourses.setTypeface(null, exams ? Typeface.NORMAL : Typeface.BOLD);

        btnModeExams.setBackgroundResource(exams ? R.drawable.bg_nav_active_pill : 0);
        btnModeExams.setTextColor(exams ? Color.parseColor("#4F46E5") : Color.parseColor("#64748B"));
        btnModeExams.setTypeface(null, exams ? Typeface.BOLD : Typeface.NORMAL);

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

        ApiClient.get("/courses", Models.CoursesSearchResponse.class, new ApiClient.Callback<Models.CoursesSearchResponse>() {
            @Override
            public void onSuccess(Models.CoursesSearchResponse data) {
                if (!isAdded()) return;
                progressBar.setVisibility(View.GONE);
                swipeRefresh.setRefreshing(false);
                List<Models.CourseCard> list = data != null ? data.courses : null;
                coursesAdapter.setItems(list);
                tvEmpty.setText("No courses published yet.");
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
