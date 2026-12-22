package com.learnix.app.ui.home;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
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

    private LinearLayout sectionContinue, sectionPopular, sectionFreeDemo, sectionPremium;
    private CourseCardAdapter continueAdapter, popularAdapter, freeDemoAdapter, premiumAdapter, searchAdapter;
    private CategoryChipAdapter categoryAdapter;

    private String currentCategorySlug = "";
    private String currentQuery = "";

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

        sectionContinue = view.findViewById(R.id.sectionContinue);
        sectionPopular = view.findViewById(R.id.sectionPopular);
        sectionFreeDemo = view.findViewById(R.id.sectionFreeDemo);
        sectionPremium = view.findViewById(R.id.sectionPremium);

        RecyclerView rvCategories = view.findViewById(R.id.rvCategories);
        rvCategories.setLayoutManager(new LinearLayoutManager(requireContext(), LinearLayoutManager.HORIZONTAL, false));
        categoryAdapter = new CategoryChipAdapter(slug -> {
            currentCategorySlug = slug;
            if (slug.isEmpty() && currentQuery.isEmpty()) {
                sectionSearch.setVisibility(View.GONE);
                feedContainer.setVisibility(View.VISIBLE);
            } else {
                runSearch();
            }
        });
        rvCategories.setAdapter(categoryAdapter);

        continueAdapter = setupHorizontalList(view.findViewById(R.id.rvContinue));
        popularAdapter = setupHorizontalList(view.findViewById(R.id.rvPopular));
        freeDemoAdapter = setupHorizontalList(view.findViewById(R.id.rvFreeDemo));
        premiumAdapter = setupHorizontalList(view.findViewById(R.id.rvPremium));

        RecyclerView rvSearch = view.findViewById(R.id.rvSearchResults);
        rvSearch.setLayoutManager(new LinearLayoutManager(requireContext()));
        rvSearch.setNestedScrollingEnabled(false);
        searchAdapter = new CourseCardAdapter(true, this::openCourse);
        rvSearch.setAdapter(searchAdapter);

        etSearch.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_SEARCH) {
                currentQuery = etSearch.getText().toString().trim();
                if (currentQuery.isEmpty() && currentCategorySlug.isEmpty()) {
                    sectionSearch.setVisibility(View.GONE);
                    feedContainer.setVisibility(View.VISIBLE);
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
        if (currentCategorySlug.isEmpty()) {
            sectionSearch.setVisibility(View.GONE);
            feedContainer.setVisibility(View.VISIBLE);
        } else {
            runSearch();
        }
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

        ApiClient.get("/courses/home", Models.HomeResponse.class, new ApiClient.Callback<Models.HomeResponse>() {
            @Override
            public void onSuccess(Models.HomeResponse data) {
                if (!isAdded()) return;
                progressBar.setVisibility(View.GONE);
                swipeRefresh.setRefreshing(false);
                if (data == null) return;

                categoryAdapter.setCategories(data.categories);
                bindHero(data.featured);
                bindSection(sectionContinue, continueAdapter, data.continueLearning);
                bindSection(sectionPopular, popularAdapter, data.popular);
                bindSection(sectionFreeDemo, freeDemoAdapter, data.freeDemo);
                bindSection(sectionPremium, premiumAdapter, data.premium);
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

    private void runSearch() {
        StringBuilder ep = new StringBuilder("/courses?");
        if (!currentQuery.isEmpty()) {
            ep.append("q=").append(Uri.encode(currentQuery)).append("&");
        }
        if (!currentCategorySlug.isEmpty()) {
            ep.append("category=").append(Uri.encode(currentCategorySlug));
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
