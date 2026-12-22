package com.learnix.app.ui.exams;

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

import java.util.ArrayList;
import java.util.List;

public class ExamsFragment extends Fragment {
    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private TextView tabQuestionBank, tabExamMode, tvHeaderSub;
    private ExamsAdapter adapter;
    private boolean isQuestionBankMode = true;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_exams, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        UiInsets.applyTopInset(view.findViewById(R.id.examsTopBar));

        swipeRefresh = view.findViewById(R.id.examsSwipe);
        progressBar = view.findViewById(R.id.examsProgress);
        tvEmpty = view.findViewById(R.id.tvExamsEmpty);
        tabQuestionBank = view.findViewById(R.id.tabQuestionBank);
        tabExamMode = view.findViewById(R.id.tabExamMode);
        tvHeaderSub = view.findViewById(R.id.tvExamsHeaderSub);

        RecyclerView rv = view.findViewById(R.id.rvExams);
        rv.setLayoutManager(new LinearLayoutManager(requireContext()));

        adapter = new ExamsAdapter(exam -> {
            if (!ApiClient.isLoggedIn()) {
                startActivity(new Intent(requireContext(), AuthActivity.class));
                return;
            }
            if (isQuestionBankMode) {
                Intent i = new Intent(requireContext(), QuestionBankStudyActivity.class);
                i.putExtra("examId", exam.id);
                i.putExtra("examTitle", exam.title);
                startActivity(i);
            } else {
                Intent i = new Intent(requireContext(), TakeExamActivity.class);
                i.putExtra("examId", exam.id);
                i.putExtra("examTitle", exam.title);
                startActivity(i);
            }
        });
        rv.setAdapter(adapter);

        tabQuestionBank.setOnClickListener(v -> switchMode(true));
        tabExamMode.setOnClickListener(v -> switchMode(false));

        swipeRefresh.setOnRefreshListener(this::loadExams);
        switchMode(true);
        loadExams();
    }

    private void switchMode(boolean questionBank) {
        isQuestionBankMode = questionBank;
        tabQuestionBank.setBackgroundResource(questionBank ? R.drawable.bg_nav_active_pill : 0);
        tabQuestionBank.setTextColor(questionBank ? Color.parseColor("#4F46E5") : Color.parseColor("#64748B"));
        tabQuestionBank.setTypeface(null, questionBank ? Typeface.BOLD : Typeface.NORMAL);

        tabExamMode.setBackgroundResource(questionBank ? 0 : R.drawable.bg_nav_active_pill);
        tabExamMode.setTextColor(questionBank ? Color.parseColor("#64748B") : Color.parseColor("#4F46E5"));
        tabExamMode.setTypeface(null, questionBank ? Typeface.NORMAL : Typeface.BOLD);

        if (tvHeaderSub != null) {
            tvHeaderSub.setText(questionBank
                    ? "প্রশ্নব্যাংক — প্রশ্ন ও আদর্শ উত্তর পড়ে প্রস্তুতি নিন"
                    : "পরীক্ষা — সময়সীমার মধ্যে লাইভ পরীক্ষা দিয়ে মূল্যায়ন করুন");
        }
        adapter.setQuestionBankMode(questionBank);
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
                adapter.setItems(list);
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
        interface OnActionListener { void onAction(Models.ExamSummary exam); }
        private final List<Models.ExamSummary> items = new ArrayList<>();
        private final OnActionListener listener;
        private boolean questionBankMode = true;

        ExamsAdapter(OnActionListener listener) { this.listener = listener; }

        void setItems(List<Models.ExamSummary> list) {
            items.clear();
            if (list != null) items.addAll(list);
            notifyDataSetChanged();
        }

        void setQuestionBankMode(boolean qbMode) {
            this.questionBankMode = qbMode;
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
            h.tvType.setText(questionBankMode
                    ? (e.questionFormat != null && !e.questionFormat.isEmpty() ? e.questionFormat : "প্রশ্নব্যাংক")
                    : (e.examType != null ? e.examType : "EXAM"));
            h.tvSubject.setText(e.subject != null ? e.subject : "General");
            h.tvTitle.setText(e.title);
            if (questionBankMode) {
                h.tvMeta.setText(e.questionCount + " টি প্রশ্ন • উত্তর ও ব্যাখ্যাসহ");
                h.btnStart.setText("প্রশ্ন ও উত্তর দেখুন");
            } else {
                h.tvMeta.setText(e.durationMinutes + " মিনিট • " + e.questionCount + " টি প্রশ্ন • নেগেটিভ: -" + e.negativeMarking);
                h.btnStart.setText("পরীক্ষা শুরু করুন");
            }
            h.btnStart.setOnClickListener(v -> listener.onAction(e));
            h.itemView.setOnClickListener(v -> listener.onAction(e));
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
