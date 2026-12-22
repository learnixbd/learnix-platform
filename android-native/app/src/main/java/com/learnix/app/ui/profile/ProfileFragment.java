package com.learnix.app.ui.profile;

import android.content.Intent;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;

import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.AuthActivity;
import com.learnix.app.ui.course.CourseDetailActivity;

public class ProfileFragment extends Fragment {
    private LinearLayout guestBox, contentBox, enrolledContainer;
    private TextView tvName, tvEmail, tvStatCourses, tvStatAvgScore;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_profile, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        UiInsets.applyTopInset(view.findViewById(R.id.profileTopBar));

        guestBox = view.findViewById(R.id.profileGuestBox);
        contentBox = view.findViewById(R.id.profileContentBox);
        enrolledContainer = view.findViewById(R.id.enrolledListContainer);
        tvName = view.findViewById(R.id.tvProfileName);
        tvEmail = view.findViewById(R.id.tvProfileEmail);
        tvStatCourses = view.findViewById(R.id.tvStatCourses);
        tvStatAvgScore = view.findViewById(R.id.tvStatAvgScore);

        Button btnLogin = view.findViewById(R.id.btnProfileLogin);
        Button btnLogout = view.findViewById(R.id.btnProfileLogout);

        btnLogin.setOnClickListener(v -> startActivity(new Intent(requireContext(), AuthActivity.class)));
        btnLogout.setOnClickListener(v -> logout());
    }

    @Override
    public void onResume() {
        super.onResume();
        refreshState();
    }

    private void refreshState() {
        Models.User user = ApiClient.getCachedUser();
        if (user == null) {
            guestBox.setVisibility(View.VISIBLE);
            contentBox.setVisibility(View.GONE);
            return;
        }
        guestBox.setVisibility(View.GONE);
        contentBox.setVisibility(View.VISIBLE);
        tvName.setText(user.fullName != null ? user.fullName : "Learnix Student");
        tvEmail.setText(user.email);

        ApiClient.get("/student/dashboard", Models.DashboardResponse.class, new ApiClient.Callback<Models.DashboardResponse>() {
            @Override
            public void onSuccess(Models.DashboardResponse data) {
                if (!isAdded() || data == null) return;
                if (data.stats != null) {
                    tvStatCourses.setText(String.valueOf(data.stats.enrolledCourses));
                    tvStatAvgScore.setText(data.stats.averageExamScore + "%");
                }
                enrolledContainer.removeAllViews();
                if (data.enrolledCourses == null || data.enrolledCourses.isEmpty()) {
                    TextView empty = new TextView(requireContext());
                    empty.setText("No enrolled courses yet. Explore courses from the Home tab.");
                    empty.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_secondary));
                    empty.setTextSize(13f);
                    enrolledContainer.addView(empty);
                } else {
                    for (Models.EnrolledCourseItem c : data.enrolledCourses) {
                        LinearLayout card = new LinearLayout(requireContext());
                        card.setOrientation(LinearLayout.VERTICAL);
                        card.setBackgroundResource(R.drawable.bg_card_surface);
                        card.setPadding(32, 26, 32, 26);
                        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                                LinearLayout.LayoutParams.MATCH_PARENT,
                                LinearLayout.LayoutParams.WRAP_CONTENT
                        );
                        lp.bottomMargin = 18;
                        card.setLayoutParams(lp);

                        TextView t = new TextView(requireContext());
                        t.setText(c.title);
                        t.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
                        t.setTextSize(14f);
                        card.addView(t);

                        TextView sub = new TextView(requireContext());
                        sub.setText(c.completedLessons + "/" + c.totalLessons + " lessons · " + c.progressPercent + "% complete");
                        sub.setTextColor(ContextCompat.getColor(requireContext(), R.color.brand_violet));
                        sub.setTextSize(12f);
                        sub.setPadding(0, 6, 0, 0);
                        card.addView(sub);

                        card.setOnClickListener(v -> {
                            Intent i = new Intent(requireContext(), CourseDetailActivity.class);
                            i.putExtra("slug", c.slug);
                            i.putExtra("title", c.title);
                            startActivity(i);
                        });
                        enrolledContainer.addView(card);
                    }
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                if (!isAdded()) return;
                if (statusCode == 401) {
                    ApiClient.clearSession();
                    refreshState();
                }
            }
        });
    }

    private void logout() {
        ApiClient.post("/auth/logout", null, Void.class, new ApiClient.Callback<Void>() {
            @Override
            public void onSuccess(Void data) {
                ApiClient.clearSession();
                if (isAdded()) {
                    Toast.makeText(requireContext(), "Signed out and device lock released.", Toast.LENGTH_SHORT).show();
                    refreshState();
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                ApiClient.clearSession();
                if (isAdded()) refreshState();
            }
        });
    }
}
