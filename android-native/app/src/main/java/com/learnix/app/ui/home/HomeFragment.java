package com.learnix.app.ui.home;

import android.content.Context;
import android.content.Intent;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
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
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.bumptech.glide.Glide;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.course.CourseDetailActivity;
import com.learnix.app.ui.notifications.NotificationsActivity;

import java.util.ArrayList;
import java.util.List;

public class HomeFragment extends Fragment {
    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private LinearLayout errorBox;
    private TextView tvError;
    private LinearLayout feedContainer;
    private LinearLayout sectionSearch;
    private TextView tvSearchHeader;
    private View homeHeaderDefault;
    private View homeHeaderSearchRow;
    private EditText etSearch;

    private FrameLayout heroCard;
    private ImageView ivHeroCover;
    private TextView tvHeroBadge, tvHeroTitle, tvHeroMeta;

    private LinearLayout sectionRecentlyAdded, platformSectionsContainer, sectionContinue, sectionPopular;
    private CourseCardAdapter recentlyAddedAdapter, continueAdapter, popularAdapter, searchAdapter;
    private CategoryChipAdapter categoryAdapter;

    private String currentBatch = "";
    private String currentQuery = "";

    private static final String[] HOME_BATCH_PILLS = new String[]{
            "Admission", "HSC 28", "HSC 27", "SSC 27", "SSC 28",
            "Class 9", "Class 8", "Class 7", "Class 6"
    };

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_home, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        // Apply exact status bar + display cutout safe area to top bar
        UiInsets.applyTopInset(view.findViewById(R.id.homeTopBar));

        swipeRefresh = view.findViewById(R.id.homeSwipeRefresh);
        progressBar = view.findViewById(R.id.homeProgress);
        errorBox = view.findViewById(R.id.homeErrorBox);
        tvError = view.findViewById(R.id.tvHomeError);
        Button btnRetry = view.findViewById(R.id.btnHomeRetry);
        feedContainer = view.findViewById(R.id.homeFeedContainer);
        sectionSearch = view.findViewById(R.id.sectionSearch);
        tvSearchHeader = view.findViewById(R.id.tvSearchHeader);
        homeHeaderDefault = view.findViewById(R.id.homeHeaderDefault);
        homeHeaderSearchRow = view.findViewById(R.id.homeHeaderSearchRow);
        etSearch = view.findViewById(R.id.etSearch);

        heroCard = view.findViewById(R.id.heroCard);
        ivHeroCover = view.findViewById(R.id.ivHeroCover);
        tvHeroBadge = view.findViewById(R.id.tvHeroBadge);
        tvHeroTitle = view.findViewById(R.id.tvHeroTitle);
        tvHeroMeta = view.findViewById(R.id.tvHeroMeta);

        sectionRecentlyAdded = view.findViewById(R.id.sectionRecentlyAdded);
        platformSectionsContainer = view.findViewById(R.id.platformSectionsContainer);
        sectionContinue = view.findViewById(R.id.sectionContinue);
        sectionPopular = view.findViewById(R.id.sectionPopular);

        RecyclerView rvCategories = view.findViewById(R.id.rvCategories);
        rvCategories.setLayoutManager(new LinearLayoutManager(requireContext(), LinearLayoutManager.HORIZONTAL, false));
        categoryAdapter = new CategoryChipAdapter(batch -> {
            currentBatch = batch != null ? batch : "";
            if (currentQuery.isEmpty()) {
                sectionSearch.setVisibility(View.GONE);
                feedContainer.setVisibility(View.VISIBLE);
                loadHome();
            } else {
                runSearch();
            }
        });
        rvCategories.setAdapter(categoryAdapter);
        List<Models.Category> batchChips = new ArrayList<>();
        for (String b : HOME_BATCH_PILLS) {
            Models.Category c = new Models.Category();
            c.id = b;
            c.name = b;
            c.slug = b;
            batchChips.add(c);
        }
        categoryAdapter.setCategories(batchChips);

        recentlyAddedAdapter = setupHorizontalList(view.findViewById(R.id.rvRecentlyAdded));
        continueAdapter = setupHorizontalList(view.findViewById(R.id.rvContinue));
        popularAdapter = setupHorizontalList(view.findViewById(R.id.rvPopular));

        RecyclerView rvSearch = view.findViewById(R.id.rvSearchResults);
        rvSearch.setLayoutManager(new LinearLayoutManager(requireContext()));
        rvSearch.setNestedScrollingEnabled(false);
        searchAdapter = new CourseCardAdapter(true, this::openCourse);
        rvSearch.setAdapter(searchAdapter);

        etSearch.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_SEARCH) {
                currentQuery = etSearch.getText().toString().trim();
                if (currentQuery.isEmpty()) {
                    sectionSearch.setVisibility(View.GONE);
                    feedContainer.setVisibility(View.VISIBLE);
                    loadHome();
                } else {
                    runSearch();
                }
                return true;
            }
            return false;
        });

        View btnNotifications = view.findViewById(R.id.btnHeaderNotifications);
        if (btnNotifications != null) {
            btnNotifications.setOnClickListener(v ->
                    startActivity(new Intent(requireContext(), NotificationsActivity.class)));
        }

        View btnSearch = view.findViewById(R.id.btnHeaderSearch);
        if (btnSearch != null) {
            btnSearch.setOnClickListener(v -> openSearchBar());
        }

        View btnCloseSearch = view.findViewById(R.id.btnCloseHomeSearch);
        if (btnCloseSearch != null) {
            btnCloseSearch.setOnClickListener(v -> closeSearchBar());
        }

        btnRetry.setOnClickListener(v -> loadHome());
        swipeRefresh.setOnRefreshListener(this::loadHome);

        loadHome();
    }

    private void openSearchBar() {
        homeHeaderDefault.setVisibility(View.GONE);
        homeHeaderSearchRow.setVisibility(View.VISIBLE);
        etSearch.requestFocus();
        InputMethodManager imm = (InputMethodManager) requireContext().getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) {
            imm.showSoftInput(etSearch, InputMethodManager.SHOW_IMPLICIT);
        }
    }

    private void closeSearchBar() {
        etSearch.setText("");
        currentQuery = "";
        homeHeaderSearchRow.setVisibility(View.GONE);
        homeHeaderDefault.setVisibility(View.VISIBLE);
        InputMethodManager imm = (InputMethodManager) requireContext().getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) {
            imm.hideSoftInputFromWindow(etSearch.getWindowToken(), 0);
        }
        sectionSearch.setVisibility(View.GONE);
        feedContainer.setVisibility(View.VISIBLE);
        loadHome();
    }

    private CourseCardAdapter setupHorizontalList(RecyclerView rv) {
        rv.setLayoutManager(new LinearLayoutManager(requireContext(), LinearLayoutManager.HORIZONTAL, false));
        CourseCardAdapter adapter = new CourseCardAdapter(false, this::openCourse);
        rv.setAdapter(adapter);
        return adapter;
    }

    private void openCourse(Models.CourseCard course) {
        Intent i = new Intent(requireContext(), CourseDetailActivity.class);
        i.putExtra("slug", course.slug);
        i.putExtra("title", course.title);
        startActivity(i);
    }

    private void loadHome() {
        if (!swipeRefresh.isRefreshing()) {
            progressBar.setVisibility(View.VISIBLE);
        }
        errorBox.setVisibility(View.GONE);

        String endpoint = currentBatch.isEmpty()
                ? "/courses/home"
                : "/courses/home?batch=" + Uri.encode(currentBatch);

        ApiClient.get(endpoint, Models.HomeResponse.class, new ApiClient.Callback<Models.HomeResponse>() {
            @Override
            public void onSuccess(Models.HomeResponse data) {
                if (!isAdded()) return;
                progressBar.setVisibility(View.GONE);
                swipeRefresh.setRefreshing(false);
                if (data == null) return;

                bindHero(data.featured);
                bindSection(sectionRecentlyAdded, recentlyAddedAdapter, data.recentlyAdded);
                bindPlatformSections(data);
                bindSection(sectionContinue, continueAdapter, data.continueLearning);
                bindSection(sectionPopular, popularAdapter, data.popular);
            }

            @Override
            public void onError(String message, int statusCode) {
                if (!isAdded()) return;
                progressBar.setVisibility(View.GONE);
                swipeRefresh.setRefreshing(false);
                tvError.setText(message);
                errorBox.setVisibility(View.VISIBLE);
            }
        });
    }

    private void bindHero(List<Models.CourseCard> featured) {
        if (featured == null || featured.isEmpty()) {
            heroCard.setVisibility(View.GONE);
            return;
        }
        Models.CourseCard hero = featured.get(0);
        heroCard.setVisibility(View.VISIBLE);
        tvHeroBadge.setText(hero.isPremium ? "FEATURED PREMIUM" : "FEATURED FREE");
        tvHeroTitle.setText(hero.title);
        tvHeroMeta.setText(hero.instructorName + " · " + hero.totalLessons + " lessons · " + Models.formatPrice(hero.priceCents));
        Glide.with(this)
                .load(ApiClient.resolveUrl(hero.coverUrl != null ? hero.coverUrl : hero.thumbnailUrl))
                .centerCrop()
                .placeholder(R.color.bg_surface_elevated)
                .into(ivHeroCover);
        heroCard.setOnClickListener(v -> openCourse(hero));
    }

    private void bindSection(LinearLayout section, CourseCardAdapter adapter, List<Models.CourseCard> list) {
        if (list == null || list.isEmpty()) {
            section.setVisibility(View.GONE);
            return;
        }
        section.setVisibility(View.VISIBLE);
        adapter.setItems(list);
    }

    private void bindPlatformSections(Models.HomeResponse data) {
        if (platformSectionsContainer == null || getContext() == null) return;
        platformSectionsContainer.removeAllViews();

        List<Models.PlatformSection> sections = data.platformSections;
        if (sections == null || sections.isEmpty()) {
            sections = buildFallbackPlatformSections(data);
        }

        Context ctx = requireContext();
        int padH = dp(16);
        int padTop = dp(20);
        int padListTop = dp(10);

        for (Models.PlatformSection sec : sections) {
            LinearLayout block = new LinearLayout(ctx);
            block.setOrientation(LinearLayout.VERTICAL);
            block.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT));

            TextView titleView = new TextView(ctx);
            titleView.setText(sec.title != null ? sec.title : "");
            titleView.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
            titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
            titleView.setTypeface(Typeface.DEFAULT_BOLD);
            titleView.setPadding(padH, padTop, padH, 0);
            block.addView(titleView);

            if (sec.courses != null && !sec.courses.isEmpty()) {
                RecyclerView rv = new RecyclerView(ctx);
                rv.setLayoutParams(new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT));
                rv.setClipToPadding(false);
                rv.setPadding(padH, padListTop, padH, 0);
                rv.setNestedScrollingEnabled(false);
                CourseCardAdapter adapter = setupHorizontalList(rv);
                adapter.setItems(sec.courses);
                block.addView(rv);
            } else {
                TextView emptyPill = new TextView(ctx);
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT);
                lp.setMargins(padH, padListTop, padH, 0);
                emptyPill.setLayoutParams(lp);
                emptyPill.setBackgroundResource(R.drawable.bg_card_surface);
                emptyPill.setPadding(dp(14), dp(14), dp(14), dp(14));
                emptyPill.setText("Courses for " + (sec.title != null ? sec.title : "this track") + " coming soon.");
                emptyPill.setTextColor(ContextCompat.getColor(ctx, R.color.text_secondary));
                emptyPill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
                block.addView(emptyPill);
            }

            platformSectionsContainer.addView(block);
        }
    }

    private List<Models.PlatformSection> buildFallbackPlatformSections(Models.HomeResponse data) {
        List<Models.PlatformSection> list = new ArrayList<>();
        list.add(makeSection("acs", "Acs", data.premium));
        list.add(makeSection("fahads-tutorial", "Fahad's Tutorial", data.freeDemo));
        list.add(makeSection("redwans-method", "Redwan's Method", null));
        list.add(makeSection("hulkenistain", "Hulkenistain", null));
        list.add(makeSection("10ms", "10MS", null));
        list.add(makeSection("udvas", "Udvas", null));
        return list;
    }

    private Models.PlatformSection makeSection(String slug, String title, List<Models.CourseCard> courses) {
        Models.PlatformSection s = new Models.PlatformSection();
        s.slug = slug;
        s.title = title;
        s.courses = courses;
        return s;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void runSearch() {
        StringBuilder ep = new StringBuilder("/courses?");
        if (!currentQuery.isEmpty()) {
            ep.append("q=").append(Uri.encode(currentQuery)).append("&");
        }
        if (!currentBatch.isEmpty()) {
            ep.append("batch=").append(Uri.encode(currentBatch));
        }

        progressBar.setVisibility(View.VISIBLE);
        ApiClient.get(ep.toString(), Models.CoursesSearchResponse.class, new ApiClient.Callback<Models.CoursesSearchResponse>() {
            @Override
            public void onSuccess(Models.CoursesSearchResponse data) {
                if (!isAdded()) return;
                progressBar.setVisibility(View.GONE);
                feedContainer.setVisibility(View.GONE);
                sectionSearch.setVisibility(View.VISIBLE);
                int count = (data != null && data.courses != null) ? data.courses.size() : 0;
                tvSearchHeader.setText("Courses (" + count + ")");
                searchAdapter.setItems(data != null ? data.courses : null);
            }

            @Override
            public void onError(String message, int statusCode) {
                if (!isAdded()) return;
                progressBar.setVisibility(View.GONE);
                tvError.setText(message);
                errorBox.setVisibility(View.VISIBLE);
            }
        });
    }
}
