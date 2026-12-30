package com.learnix.app.ui.home;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.Editable;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.cardview.widget.CardView;
import androidx.core.content.res.ResourcesCompat;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.PagerSnapHelper;
import androidx.recyclerview.widget.RecyclerView;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.bumptech.glide.Glide;
import com.bumptech.glide.load.engine.DiskCacheStrategy;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.MainActivity;
import com.learnix.app.ui.course.CourseDetailActivity;
import com.learnix.app.ui.course.CourseEnrollActivity;
import com.learnix.app.ui.course.CreatorCoursesActivity;
import com.learnix.app.ui.course.CreatorsSectionHelper;
import com.learnix.app.ui.notifications.NotificationsActivity;
import com.learnix.app.ui.player.VideoPlayerActivity;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 1:1 Pixel-Exact Native Implementation of `Learnix home redesign.html`:
 * - Rounded bottom-26dp white header with 46dp purple-shadow brand logo, Outfit 29sp "Learn" + purple-gradient "ix",
 *   and 42dp rounded-14dp Search & Notification buttons
 * - Deep-purple (#1D1538) rounded-24dp snap-scrolling Hero Carousel (.sl) with 16:9 full artwork,
 *   title, subtitle, white "Open course →" pill, expanding 22dp #6A1FE8 dot indicator, and 3s auto-scroll (5s touch hold)
 * - Horizontal batch filter chips ("All Courses", "Admission", "HSC 28", "HSC 27", "SSC 27", "SSC 26", ...)
 * - "Recently Added" + Creator Platform horizontal sections with "See all" action and 84%-width rounded-22dp course cards (.k)
 * - "Continue Learning" rounded-24dp showcase card with full-width purple gradient "Continue →" button (.go)
 * - "Creators" & "Teachers" rounded-20dp white figure cards with purple teacher rings
 */
public class HomeFragment extends Fragment {
    private static final long HERO_AUTO_SCROLL_MS = 3000L;
    private static final long HERO_TOUCH_HOLD_MS = 5000L;
    private static volatile boolean sContinueRefreshNeeded = false;

    public static void markContinueDirty() {
        sContinueRefreshNeeded = true;
    }

    private static final String[] HOME_BATCH_CHIPS = new String[]{
            "All Courses", "Admission", "HSC 28", "HSC 27", "SSC 27", "SSC 26",
            "SSC 28", "Class 9", "Class 8", "Class 7", "Class 6"
    };

    private boolean isDarkTheme = false;
    private Typeface fontMedium;
    private Typeface fontBold;
    private Typeface fontExtraBold;

    private View homeRootLayout;
    private View homeTopBar;
    private View homeHeaderDefault;
    private View homeHeaderSearchRow;
    private EditText etSearch;
    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private LinearLayout errorBox;
    private TextView tvError;
    private LinearLayout feedContainer;
    private TextView tvEmptyFilterCourses;
    private LinearLayout llDynamicCourseSections;
    private LinearLayout llBatchChipsRow;

    private RecyclerView rvHeroCarousel;
    private LinearLayoutManager heroLayoutManager;
    private HeroSlideAdapter heroAdapter;
    private LinearLayout heroDotsContainer;

    private LinearLayout sectionContinueCard;
    private TextView tvContinueHeading;
    private CardView cvContinueLearning;
    private ImageView ivContinueBanner;
    private TextView tvContinueTitle;
    private TextView tvContinueSubtitle;
    private TextView btnContinueGo;

    private LinearLayout sectionSearch;
    private TextView tvSearchHeader;
    private LinearLayout llSearchResultsList;

    private final List<Models.CourseCard> heroCourses = new ArrayList<>();
    private int currentHeroPos = 0;
    private boolean heroInitialized = false;
    private long lastHeroTouchUptimeMs = 0L;

    private String selectedChip = "All Courses";
    private String currentQuery = "";
    private String[] activeBatchChips = HOME_BATCH_CHIPS;
    private long activeHeroAutoScrollMs = HERO_AUTO_SCROLL_MS;
    private boolean cfgHeroCarouselEnabled = true;
    private boolean cfgRecentlyAddedEnabled = true;
    private boolean cfgContinueLearningEnabled = true;
    private Models.HomeResponse lastHomeData = null;

    private final Handler heroHandler = new Handler(Looper.getMainLooper());
    private final Runnable heroAutoTick = new Runnable() {
        @Override
        public void run() {
            if (!isAdded() || !cfgHeroCarouselEnabled || rvHeroCarousel == null || heroCourses.size() <= 1) return;
            if (rvHeroCarousel.getVisibility() == View.VISIBLE
                    && (SystemClock.uptimeMillis() - lastHeroTouchUptimeMs) > HERO_TOUCH_HOLD_MS) {
                int next = (currentHeroPos + 1) % heroCourses.size();
                rvHeroCarousel.smoothScrollToPosition(next);
            }
            heroHandler.postDelayed(this, activeHeroAutoScrollMs);
        }
    };

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_home, container, false);
    }

    @SuppressLint("ClickableViewAccessibility")
    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);

        Context ctx = requireContext();
        isDarkTheme = ThemeManager.isDarkMode(ctx);
        fontMedium = ResourcesCompat.getFont(ctx, R.font.plus_jakarta_sans_medium);
        fontBold = ResourcesCompat.getFont(ctx, R.font.plus_jakarta_sans_bold);
        fontExtraBold = ResourcesCompat.getFont(ctx, R.font.plus_jakarta_sans_extrabold);

        homeRootLayout = view.findViewById(R.id.homeRootLayout);
        homeTopBar = view.findViewById(R.id.homeTopBar);
        UiInsets.applyTopInset(homeTopBar);

        homeHeaderDefault = view.findViewById(R.id.homeHeaderDefault);
        homeHeaderSearchRow = view.findViewById(R.id.homeHeaderSearchRow);
        etSearch = view.findViewById(R.id.etSearch);
        swipeRefresh = view.findViewById(R.id.homeSwipeRefresh);
        progressBar = view.findViewById(R.id.homeProgress);
        errorBox = view.findViewById(R.id.homeErrorBox);
        tvError = view.findViewById(R.id.tvHomeError);
        Button btnRetry = view.findViewById(R.id.btnHomeRetry);

        feedContainer = view.findViewById(R.id.homeFeedContainer);
        tvEmptyFilterCourses = view.findViewById(R.id.tvEmptyFilterCourses);
        llDynamicCourseSections = view.findViewById(R.id.llDynamicCourseSections);
        llBatchChipsRow = view.findViewById(R.id.llBatchChipsRow);

        rvHeroCarousel = view.findViewById(R.id.rvHeroCarousel);
        heroDotsContainer = view.findViewById(R.id.heroDotsContainer);

        sectionContinueCard = view.findViewById(R.id.sectionContinueCard);
        tvContinueHeading = view.findViewById(R.id.tvContinueHeading);
        cvContinueLearning = view.findViewById(R.id.cvContinueLearning);
        ivContinueBanner = view.findViewById(R.id.ivContinueBanner);
        tvContinueTitle = view.findViewById(R.id.tvContinueTitle);
        tvContinueSubtitle = view.findViewById(R.id.tvContinueSubtitle);
        btnContinueGo = view.findViewById(R.id.btnContinueGo);

        sectionSearch = view.findViewById(R.id.sectionSearch);
        tvSearchHeader = view.findViewById(R.id.tvSearchHeader);
        llSearchResultsList = view.findViewById(R.id.llSearchResultsList);

        styleHeaderAndThemeSurfaces(view);
        setupHeroCarousel();
        renderBatchFilterChips();

        ImageButton btnSearch = view.findViewById(R.id.btnHeaderSearch);
        ImageButton btnNotifications = view.findViewById(R.id.btnHeaderNotifications);
        View btnCloseSearch = view.findViewById(R.id.btnCloseHomeSearch);

        btnSearch.setOnClickListener(v -> openSearchBar());
        btnNotifications.setOnClickListener(v ->
                startActivity(new Intent(requireContext(), NotificationsActivity.class)));
        btnCloseSearch.setOnClickListener(v -> closeSearchBar());

        etSearch.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_SEARCH) {
                currentQuery = etSearch.getText().toString().trim();
                runSearch();
                return true;
            }
            return false;
        });

        etSearch.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable s) {
                if (homeHeaderSearchRow.getVisibility() == View.VISIBLE) {
                    currentQuery = s != null ? s.toString().trim() : "";
                    runSearch();
                }
            }
        });

        swipeRefresh.setColorSchemeColors(Color.parseColor("#6A1FE8"));
        swipeRefresh.setOnRefreshListener(() -> loadHome(false));
        btnRetry.setOnClickListener(v -> loadHome(false));

        LinearLayout homeCreators = view.findViewById(R.id.homeCreatorsContainer);
        if (homeCreators != null) {
            CreatorsSectionHelper.populateInto(requireContext(), homeCreators);
        }

        loadPlatformConfig(homeCreators);
        loadHome(false);
    }

    private void loadPlatformConfig(@Nullable final LinearLayout homeCreators) {
        ApiClient.get("/app/platform-config", Models.PlatformConfigResponse.class, new ApiClient.Callback<Models.PlatformConfigResponse>() {
            @Override
            public void onSuccess(Models.PlatformConfigResponse res) {
                if (!isAdded() || res == null || res.config == null) return;
                Models.PlatformConfig cfg = res.config;
                cfgHeroCarouselEnabled = cfg.heroCarouselEnabled;
                cfgRecentlyAddedEnabled = cfg.recentlyAddedEnabled;
                cfgContinueLearningEnabled = cfg.continueLearningEnabled;
                if (cfg.heroAutoSlideSec >= 2) {
                    activeHeroAutoScrollMs = cfg.heroAutoSlideSec * 1000L;
                }
                if (cfg.batchFilterPills != null && !cfg.batchFilterPills.isEmpty()) {
                    List<String> pills = new ArrayList<>();
                    pills.add("All Courses");
                    for (String p : cfg.batchFilterPills) {
                        if (p != null && !p.trim().isEmpty() && !"All Courses".equalsIgnoreCase(p.trim())) {
                            pills.add(p.trim());
                        }
                    }
                    activeBatchChips = pills.toArray(new String[0]);
                    renderBatchFilterChips();
                }
                if (homeCreators != null && getContext() != null) {
                    CreatorsSectionHelper.applyPlatformVisibility(getContext(), homeCreators, cfg.creatorsRowEnabled, cfg.teachersRowEnabled);
                }
                if (!cfgHeroCarouselEnabled) {
                    rvHeroCarousel.setVisibility(View.GONE);
                    heroDotsContainer.setVisibility(View.GONE);
                    heroHandler.removeCallbacks(heroAutoTick);
                } else if (lastHomeData != null && heroCourses.isEmpty()) {
                    bindHeroSlides(lastHomeData);
                }
                if (lastHomeData != null) {
                    bindCourseSections(lastHomeData);
                    bindContinueLearningCard(lastHomeData);
                }
            }

            @Override
            public void onError(String message, int statusCode) {
            }
        });
    }

    private void styleHeaderAndThemeSurfaces(View root) {
        int pageBg = Color.parseColor(isDarkTheme ? "#0D0919" : "#F7F5FC");
        int primaryText = Color.parseColor(isDarkTheme ? "#EFECFA" : "#17122E");
        int subText = Color.parseColor(isDarkTheme ? "#B3A8E6" : "#756F8C");

        homeRootLayout.setBackgroundColor(pageBg);

        // Header: border-radius: 0 0 26px 26px; solid opaque card surface so scroll never bleeds under status bar
        GradientDrawable headerBg = new GradientDrawable();
        headerBg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        float r26 = dp(26);
        headerBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r26, r26, r26, r26});
        homeTopBar.setBackground(headerBg);

        ImageView ivBrandWordmark = root.findViewById(R.id.ivHomeBrandWordmark);
        if (ivBrandWordmark != null) {
            ivBrandWordmark.setImageResource(
                    isDarkTheme ? R.drawable.ic_learnix_wordmark_dark : R.drawable.ic_learnix_wordmark_light
            );
        }

        // .ib { width: 42px; height: 42px; border-radius: 14px; background: #fff }
        ImageButton btnSearch = root.findViewById(R.id.btnHeaderSearch);
        ImageButton btnBell = root.findViewById(R.id.btnHeaderNotifications);
        styleHeaderIconBox(btnSearch, primaryText);
        styleHeaderIconBox(btnBell, primaryText);

        View searchWrap = root.findViewById(R.id.llHomeSearchInputWrap);
        GradientDrawable searchBg = new GradientDrawable();
        searchBg.setCornerRadius(dp(16));
        searchBg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        searchBg.setStroke(Math.max(1, dp(1.5f)), Color.parseColor(isDarkTheme ? "#382D63" : "#DDD3F7"));
        searchWrap.setBackground(searchBg);
        etSearch.setTextColor(primaryText);
        etSearch.setHintTextColor(subText);

        TextView tvSearchTitle = root.findViewById(R.id.tvHomeSearchBarTitle);
        if (tvSearchTitle != null) {
            tvSearchTitle.setTextColor(primaryText);
        }

        ImageButton btnCloseSearch = root.findViewById(R.id.btnCloseHomeSearch);
        GradientDrawable backBg = new GradientDrawable();
        backBg.setCornerRadius(dp(15));
        backBg.setColor(Color.parseColor(isDarkTheme ? "#241C42" : "#FFFFFF"));
        backBg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#35295E" : "#ECE7F8"));
        btnCloseSearch.setBackground(backBg);
        btnCloseSearch.setColorFilter(primaryText);

        // Continue Learning Compact 42% / 58% Card & .go purple gradient button
        tvContinueHeading.setTextColor(primaryText);
        cvContinueLearning.setCardBackgroundColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        View continueInner = root.findViewById(R.id.llContinueCardInner);
        if (continueInner != null) {
            GradientDrawable ciBg = new GradientDrawable();
            ciBg.setCornerRadius(dp(24));
            ciBg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
            ciBg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2C2450" : "#EBE5FA"));
            continueInner.setBackground(ciBg);
        }
        tvContinueTitle.setTextColor(primaryText);
        tvContinueSubtitle.setTextColor(subText);

        GradientDrawable goBtnBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#8B46F6"), Color.parseColor("#4C1BB8")}
        );
        goBtnBg.setCornerRadius(dp(12));
        btnContinueGo.setBackground(goBtnBg);

        tvSearchHeader.setTextColor(primaryText);
        tvError.setTextColor(primaryText);
    }

    private void styleHeaderIconBox(ImageButton btn, int iconTint) {
        GradientDrawable ibBg = new GradientDrawable();
        ibBg.setCornerRadius(dp(14));
        ibBg.setColor(Color.parseColor(isDarkTheme ? "#241C42" : "#FFFFFF"));
        ibBg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#35295E" : "#142D1460"));
        btn.setBackground(ibBg);
        btn.setColorFilter(iconTint);
    }

    @SuppressLint("ClickableViewAccessibility")
    private void setupHeroCarousel() {
        heroLayoutManager = new LinearLayoutManager(requireContext(), LinearLayoutManager.HORIZONTAL, false);
        rvHeroCarousel.setLayoutManager(heroLayoutManager);
        PagerSnapHelper snapHelper = new PagerSnapHelper();
        snapHelper.attachToRecyclerView(rvHeroCarousel);

        heroAdapter = new HeroSlideAdapter();
        rvHeroCarousel.setAdapter(heroAdapter);

        rvHeroCarousel.setOnTouchListener((v, event) -> {
            int act = event.getActionMasked();
            if (act == MotionEvent.ACTION_DOWN || act == MotionEvent.ACTION_MOVE) {
                lastHeroTouchUptimeMs = SystemClock.uptimeMillis();
            }
            return false;
        });

        rvHeroCarousel.addOnScrollListener(new RecyclerView.OnScrollListener() {
            @Override
            public void onScrollStateChanged(@NonNull RecyclerView recyclerView, int newState) {
                if (newState == RecyclerView.SCROLL_STATE_DRAGGING) {
                    lastHeroTouchUptimeMs = SystemClock.uptimeMillis();
                }
                if (newState == RecyclerView.SCROLL_STATE_IDLE) {
                    View snapped = snapHelper.findSnapView(heroLayoutManager);
                    if (snapped != null) {
                        int pos = heroLayoutManager.getPosition(snapped);
                        if (pos >= 0 && pos < heroCourses.size() && pos != currentHeroPos) {
                            currentHeroPos = pos;
                            renderHeroDots(currentHeroPos);
                        }
                    }
                }
            }

            @Override
            public void onScrolled(@NonNull RecyclerView recyclerView, int dx, int dy) {
                int first = heroLayoutManager.findFirstCompletelyVisibleItemPosition();
                if (first >= 0 && first < heroCourses.size() && first != currentHeroPos) {
                    currentHeroPos = first;
                    renderHeroDots(currentHeroPos);
                }
            }
        });
    }

    private void renderBatchFilterChips() {
        if (llBatchChipsRow == null || getContext() == null) return;
        llBatchChipsRow.removeAllViews();
        Context ctx = requireContext();

        for (int i = 0; i < activeBatchChips.length; i++) {
            final String chipLabel = activeBatchChips[i];
            boolean active = chipLabel.equalsIgnoreCase(selectedChip);

            TextView pill = new TextView(ctx);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
            );
            if (i > 0) lp.setMarginStart(dp(10));
            pill.setLayoutParams(lp);
            pill.setPadding(dp(18), dp(10), dp(18), dp(10));
            pill.setText(chipLabel);
            pill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            pill.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);

            if (active) {
                GradientDrawable onBg = new GradientDrawable(
                        GradientDrawable.Orientation.TL_BR,
                        new int[]{Color.parseColor("#8B46F6"), Color.parseColor("#4C1BB8")}
                );
                onBg.setCornerRadius(dp(30));
                pill.setBackground(onBg);
                pill.setTextColor(Color.WHITE);
            } else {
                GradientDrawable offBg = new GradientDrawable();
                offBg.setCornerRadius(dp(30));
                offBg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
                offBg.setStroke(Math.max(1, dp(1.5f)), Color.parseColor(isDarkTheme ? "#342A59" : "#E4DEF4"));
                pill.setBackground(offBg);
                pill.setTextColor(Color.parseColor(isDarkTheme ? "#D4CEEB" : "#4B4566"));
            }

            pill.setOnClickListener(v -> {
                if (chipLabel.equalsIgnoreCase(selectedChip)) return;
                selectedChip = chipLabel;
                renderBatchFilterChips();
                if (currentQuery.isEmpty()) {
                    loadHome(true);
                } else {
                    runSearch();
                }
            });

            llBatchChipsRow.addView(pill);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        scheduleHeroAutoScroll();
        if (heroInitialized && (sContinueRefreshNeeded || ApiClient.isLoggedIn())) {
            sContinueRefreshNeeded = false;
            loadHome(true);
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        heroHandler.removeCallbacks(heroAutoTick);
    }

    @Override
    public void onDestroyView() {
        heroHandler.removeCallbacks(heroAutoTick);
        super.onDestroyView();
    }

    private void scheduleHeroAutoScroll() {
        heroHandler.removeCallbacks(heroAutoTick);
        if (cfgHeroCarouselEnabled && heroCourses.size() > 1 && rvHeroCarousel != null && rvHeroCarousel.getVisibility() == View.VISIBLE) {
            heroHandler.postDelayed(heroAutoTick, activeHeroAutoScrollMs);
        }
    }

    private void openSearchBar() {
        homeHeaderDefault.setVisibility(View.GONE);
        homeHeaderSearchRow.setVisibility(View.VISIBLE);
        View chipsView = getView() != null ? getView().findViewById(R.id.hsvBatchChips) : null;
        if (chipsView != null) chipsView.setVisibility(View.GONE);
        rvHeroCarousel.setVisibility(View.GONE);
        heroDotsContainer.setVisibility(View.GONE);
        feedContainer.setVisibility(View.GONE);
        sectionSearch.setVisibility(View.VISIBLE);
        etSearch.requestFocus();
        InputMethodManager imm = (InputMethodManager) requireContext().getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) {
            imm.showSoftInput(etSearch, InputMethodManager.SHOW_IMPLICIT);
        }
        runSearch();
    }

    private void closeSearchBar() {
        homeHeaderSearchRow.setVisibility(View.GONE);
        homeHeaderDefault.setVisibility(View.VISIBLE);
        etSearch.setText("");
        currentQuery = "";
        View chipsView = getView() != null ? getView().findViewById(R.id.hsvBatchChips) : null;
        if (chipsView != null) chipsView.setVisibility(View.VISIBLE);
        InputMethodManager imm = (InputMethodManager) requireContext().getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) {
            imm.hideSoftInputFromWindow(etSearch.getWindowToken(), 0);
        }
        sectionSearch.setVisibility(View.GONE);
        feedContainer.setVisibility(View.VISIBLE);
        if (!heroCourses.isEmpty()) {
            rvHeroCarousel.setVisibility(View.VISIBLE);
            heroDotsContainer.setVisibility(heroCourses.size() > 1 ? View.VISIBLE : View.GONE);
            scheduleHeroAutoScroll();
        }
        loadHome(true);
    }

    private void openCourse(Models.CourseCard course) {
        if (course == null || course.slug == null) return;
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
    }

    private String getEffectiveBatchParam() {
        if (selectedChip == null || "All Courses".equalsIgnoreCase(selectedChip)) {
            return "";
        }
        return selectedChip.trim();
    }

    private void loadHome(final boolean preserveHero) {
        if (!swipeRefresh.isRefreshing() && !preserveHero) {
            progressBar.setVisibility(View.VISIBLE);
        }
        errorBox.setVisibility(View.GONE);

        String batchParam = getEffectiveBatchParam();
        String endpoint = batchParam.isEmpty()
                ? "/courses/home"
                : "/courses/home?batch=" + Uri.encode(batchParam);

        ApiClient.get(endpoint, Models.HomeResponse.class, new ApiClient.Callback<Models.HomeResponse>() {
            @Override
            public void onSuccess(Models.HomeResponse data) {
                if (!isAdded()) return;
                progressBar.setVisibility(View.GONE);
                swipeRefresh.setRefreshing(false);
                if (data == null) return;
                lastHomeData = data;

                if (!preserveHero || !heroInitialized) {
                    bindHeroSlides(data);
                }
                bindCourseSections(data);
                bindContinueLearningCard(data);
            }

            @Override
            public void onError(String message, int statusCode) {
                if (!isAdded()) return;
                progressBar.setVisibility(View.GONE);
                swipeRefresh.setRefreshing(false);
                tvError.setText(message != null ? message : "Unable to load courses.");
                errorBox.setVisibility(View.VISIBLE);
            }
        });
    }

    private void collectUniqueHeroCourses(List<Models.CourseCard> list, Set<String> seen) {
        if (list == null) return;
        for (Models.CourseCard c : list) {
            if (c == null || c.id == null || seen.contains(c.id)) continue;
            seen.add(c.id);
            heroCourses.add(c);
            if (heroCourses.size() >= 6) break;
        }
    }

    private void bindHeroSlides(Models.HomeResponse data) {
        heroCourses.clear();
        Set<String> seen = new HashSet<>();
        collectUniqueHeroCourses(data.recentlyAdded, seen);
        collectUniqueHeroCourses(data.featured, seen);
        collectUniqueHeroCourses(data.popular, seen);
        collectUniqueHeroCourses(data.premium, seen);
        if (data.platformSections != null) {
            for (Models.PlatformSection sec : data.platformSections) {
                if (sec != null) collectUniqueHeroCourses(sec.courses, seen);
                if (heroCourses.size() >= 6) break;
            }
        }

        if (!cfgHeroCarouselEnabled || heroCourses.isEmpty()) {
            rvHeroCarousel.setVisibility(View.GONE);
            heroDotsContainer.setVisibility(View.GONE);
            heroHandler.removeCallbacks(heroAutoTick);
            return;
        }

        heroInitialized = true;
        currentHeroPos = 0;
        rvHeroCarousel.setVisibility(View.VISIBLE);
        heroAdapter.notifyDataSetChanged();
        rvHeroCarousel.scrollToPosition(0);

        heroDotsContainer.setVisibility(heroCourses.size() > 1 ? View.VISIBLE : View.GONE);
        renderHeroDots(0);
        scheduleHeroAutoScroll();
    }

    private void renderHeroDots(int activeIndex) {
        if (heroDotsContainer == null || getContext() == null) return;
        heroDotsContainer.removeAllViews();
        if (heroCourses.size() <= 1) return;

        Context ctx = requireContext();
        for (int i = 0; i < heroCourses.size(); i++) {
            final int targetIdx = i;
            boolean active = (i == activeIndex);

            View dot = new View(ctx);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    dp(active ? 22 : 7),
                    dp(7)
            );
            if (i > 0) lp.setMarginStart(dp(6));
            dot.setLayoutParams(lp);

            GradientDrawable bg = new GradientDrawable();
            bg.setCornerRadius(dp(9));
            bg.setColor(Color.parseColor(active
                    ? "#6A1FE8"
                    : (isDarkTheme ? "#3A2F5F" : "#CFC6E8")));
            dot.setBackground(bg);

            dot.setOnClickListener(v -> {
                lastHeroTouchUptimeMs = SystemClock.uptimeMillis();
                currentHeroPos = targetIdx;
                rvHeroCarousel.smoothScrollToPosition(targetIdx);
                renderHeroDots(targetIdx);
            });
            heroDotsContainer.addView(dot);
        }
    }

    private static String formatCourseMetaLine(Models.CourseCard c) {
        List<String> parts = new ArrayList<>(3);
        String instructor = null;
        if (c.teachers != null && !c.teachers.isEmpty()) {
            List<String> tNames = new ArrayList<>();
            for (Models.CourseTeacher t : c.teachers) {
                if (t != null && t.name != null && !t.name.trim().isEmpty()) {
                    tNames.add(t.name.trim());
                }
            }
            if (!tNames.isEmpty()) {
                instructor = TextUtils.join(", ", tNames);
            }
        }
        if (instructor == null || instructor.isEmpty()) {
            instructor = (c.instructorName != null && !c.instructorName.trim().isEmpty())
                    ? c.instructorName.trim()
                    : "Learnix Academic Team";
        }
        parts.add(instructor);

        String batch = (c.batchName != null && !c.batchName.trim().isEmpty())
                ? c.batchName.trim()
                : ((c.className != null && !c.className.trim().isEmpty()) ? c.className.trim() : "");
        if (!batch.isEmpty()) {
            parts.add(batch);
        }
        if (c.totalLessons > 0) {
            parts.add(c.totalLessons + (c.totalLessons == 1 ? " lesson" : " lessons"));
        }
        return TextUtils.join(" · ", parts);
    }

    private void bindCourseSections(Models.HomeResponse data) {
        if (llDynamicCourseSections == null || getContext() == null) return;
        llDynamicCourseSections.removeAllViews();

        int renderedSectionCount = 0;

        // 1. Recently Added
        if (cfgRecentlyAddedEnabled && data.recentlyAdded != null && !data.recentlyAdded.isEmpty()) {
            addHorizontalCourseSection("Recently Added", null, data.recentlyAdded);
            renderedSectionCount++;
        }

        // 2. Creator Platform Sections (Acs, Acs Future School, Fahad's Tutorial, Redwan's Method, HulkenStein, etc.)
        List<Models.PlatformSection> sections = data.platformSections;
        if (sections != null) {
            for (Models.PlatformSection sec : sections) {
                if (sec == null || sec.courses == null || sec.courses.isEmpty()) continue;
                String secTitle = (sec.title != null && !sec.title.trim().isEmpty()) ? sec.title.trim() : "Featured";
                addHorizontalCourseSection(secTitle, sec.slug, sec.courses);
                renderedSectionCount++;
            }
        }

        tvEmptyFilterCourses.setVisibility(renderedSectionCount == 0 ? View.VISIBLE : View.GONE);
    }

    private void addHorizontalCourseSection(
            String sectionTitle,
            @Nullable String creatorSlug,
            List<Models.CourseCard> courses
    ) {
        Context ctx = requireContext();
        int screenWidth = ctx.getResources().getDisplayMetrics().widthPixels;
        int contentWidth = Math.max(dp(260), screenWidth - dp(36));
        int cardWidth = courses.size() == 1 ? Math.round(contentWidth * 0.84f) : Math.round(contentWidth * 0.84f);
        int coverHeight = Math.round(cardWidth * 9f / 16f);

        LinearLayout sectionWrap = new LinearLayout(ctx);
        sectionWrap.setOrientation(LinearLayout.VERTICAL);
        sectionWrap.setClipChildren(false);
        sectionWrap.setClipToPadding(false);

        // <h2>Title <small>See all</small></h2>
        LinearLayout headerRow = new LinearLayout(ctx);
        headerRow.setOrientation(LinearLayout.HORIZONTAL);
        headerRow.setGravity(Gravity.CENTER_VERTICAL);
        headerRow.setPadding(dp(18), dp(24), dp(18), dp(12));

        TextView titleTv = new TextView(ctx);
        titleTv.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        titleTv.setText(sectionTitle);
        titleTv.setTextColor(Color.parseColor(isDarkTheme ? "#EFECFA" : "#17122E"));
        titleTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19f);
        titleTv.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        headerRow.addView(titleTv);

        TextView seeAllTv = new TextView(ctx);
        seeAllTv.setText("See all");
        seeAllTv.setTextColor(Color.parseColor(isDarkTheme ? "#C4B5FD" : "#6A1FE8"));
        seeAllTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        seeAllTv.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
        seeAllTv.setPadding(dp(11), dp(5), dp(11), dp(5));
        GradientDrawable seeAllPill = new GradientDrawable();
        seeAllPill.setCornerRadius(dp(30));
        seeAllPill.setColor(Color.parseColor(isDarkTheme ? "#2A204D" : "#EFE8FF"));
        seeAllTv.setBackground(seeAllPill);
        seeAllTv.setOnClickListener(v -> {
            if (creatorSlug != null && !creatorSlug.trim().isEmpty()) {
                Intent intent = new Intent(ctx, CreatorCoursesActivity.class);
                intent.putExtra("slug", creatorSlug);
                intent.putExtra("name", sectionTitle);
                intent.putExtra("kind", "CREATOR");
                startActivity(intent);
            } else if (getActivity() instanceof MainActivity) {
                ((MainActivity) getActivity()).navigateToCourses();
            }
        });
        headerRow.addView(seeAllTv);
        sectionWrap.addView(headerRow);

        // <div class="row">
        HorizontalScrollView hsv = new HorizontalScrollView(ctx);
        hsv.setHorizontalScrollBarEnabled(false);
        hsv.setOverScrollMode(View.OVER_SCROLL_NEVER);
        hsv.setClipToPadding(false);
        hsv.setClipChildren(false);
        hsv.setPadding(dp(18), dp(2), dp(18), dp(8));

        LinearLayout row = new LinearLayout(ctx);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setClipToPadding(false);
        row.setClipChildren(false);

        for (int i = 0; i < courses.size(); i++) {
            final Models.CourseCard course = courses.get(i);
            CardView card = buildRedesignCourseCard(ctx, course, cardWidth, coverHeight);
            LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
                    cardWidth, ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i > 0) cardLp.setMarginStart(dp(12));
            card.setLayoutParams(cardLp);
            row.addView(card);
        }

        hsv.addView(row);
        sectionWrap.addView(hsv);
        llDynamicCourseSections.addView(sectionWrap);
    }

    private CardView buildRedesignCourseCard(
            Context ctx,
            Models.CourseCard course,
            int cardWidth,
            int coverHeight
    ) {
        // main .k { border-radius: 24px; overflow: hidden; border: 1px solid #ebe5fa; box-shadow: 0 14px 28px #3b178014; background: #fff }
        CardView card = new CardView(ctx);
        card.setRadius(dp(24));
        card.setCardElevation(dp(4));
        card.setCardBackgroundColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));

        LinearLayout inner = new LinearLayout(ctx);
        inner.setOrientation(LinearLayout.VERTICAL);
        inner.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        GradientDrawable kBorder = new GradientDrawable();
        kBorder.setCornerRadius(dp(24));
        kBorder.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        kBorder.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2C2450" : "#EBE5FA"));
        inner.setBackground(kBorder);

        ImageView iv = new ImageView(ctx);
        iv.setLayoutParams(new LinearLayout.LayoutParams(cardWidth, coverHeight));
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        String rawImg = (course.coverUrl != null && !course.coverUrl.isEmpty())
                ? course.coverUrl
                : course.thumbnailUrl;
        Glide.with(this)
                .load(ApiClient.resolveUrl(rawImg))
                .diskCacheStrategy(DiskCacheStrategy.ALL)
                .centerCrop()
                .into(iv);
        inner.addView(iv);

        LinearLayout metaBox = new LinearLayout(ctx);
        metaBox.setOrientation(LinearLayout.VERTICAL);
        metaBox.setPadding(dp(14), dp(12), dp(14), dp(13));

        TextView titleTv = new TextView(ctx);
        titleTv.setText(course.title != null ? course.title : "");
        titleTv.setTextColor(Color.parseColor(isDarkTheme ? "#F5F3FF" : "#17122E"));
        titleTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        titleTv.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        titleTv.setMaxLines(2);
        titleTv.setEllipsize(TextUtils.TruncateAt.END);
        metaBox.addView(titleTv);

        TextView subTv = new TextView(ctx);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(4);
        subTv.setLayoutParams(subLp);
        subTv.setText(formatCourseMetaLine(course));
        subTv.setTextColor(Color.parseColor(isDarkTheme ? "#A59EC2" : "#756F8C"));
        subTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        subTv.setTypeface(fontMedium != null ? fontMedium : Typeface.DEFAULT);
        subTv.setMaxLines(1);
        subTv.setEllipsize(TextUtils.TruncateAt.END);
        metaBox.addView(subTv);

        inner.addView(metaBox);
        card.addView(inner);
        card.setOnClickListener(v -> openCourse(course));
        return card;
    }

    private void bindContinueLearningCard(Models.HomeResponse data) {
        if (!cfgContinueLearningEnabled || !ApiClient.isLoggedIn() || data == null
                || data.continueLearning == null || data.continueLearning.isEmpty()) {
            sectionContinueCard.setVisibility(View.GONE);
            return;
        }
        Models.CourseCard target = null;
        for (Models.CourseCard c : data.continueLearning) {
            if (c != null && c.isEnrolled && c.lastLessonId != null && !c.lastLessonId.trim().isEmpty()) {
                target = c;
                break;
            }
        }

        if (target == null) {
            sectionContinueCard.setVisibility(View.GONE);
            return;
        }

        final Models.CourseCard activeCourse = target;
        sectionContinueCard.setVisibility(View.VISIBLE);

        int fullCardW = Math.max(dp(260), requireContext().getResources().getDisplayMetrics().widthPixels - dp(36));
        int thumbW = Math.round((fullCardW - dp(20)) * 0.42f);
        int thumbH = Math.round(thumbW * 9f / 16f);
        View thumbWrap = getView() != null ? getView().findViewById(R.id.cvContinueThumbWrap) : null;
        if (thumbWrap != null) {
            ViewGroup.LayoutParams wLp = thumbWrap.getLayoutParams();
            wLp.width = thumbW;
            wLp.height = thumbH;
            thumbWrap.setLayoutParams(wLp);
        }

        String rawImg = (activeCourse.coverUrl != null && !activeCourse.coverUrl.isEmpty())
                ? activeCourse.coverUrl
                : activeCourse.thumbnailUrl;
        Glide.with(this)
                .load(ApiClient.resolveUrl(rawImg))
                .diskCacheStrategy(DiskCacheStrategy.ALL)
                .centerCrop()
                .into(ivContinueBanner);

        tvContinueTitle.setText(activeCourse.title != null ? activeCourse.title : "");
        if (activeCourse.lastLessonTitle != null && !activeCourse.lastLessonTitle.trim().isEmpty()) {
            tvContinueSubtitle.setText(activeCourse.lastLessonTitle.trim());
        } else {
            tvContinueSubtitle.setText(formatCourseMetaLine(activeCourse));
        }
        btnContinueGo.setText("Continue →");

        cvContinueLearning.setOnClickListener(v -> openCourse(activeCourse));
        btnContinueGo.setOnClickListener(v -> {
            if (activeCourse.lastLessonId != null && !activeCourse.lastLessonId.trim().isEmpty()) {
                Intent pi = new Intent(requireContext(), VideoPlayerActivity.class);
                pi.putExtra("lessonId", activeCourse.lastLessonId.trim());
                if (activeCourse.lastLessonTitle != null && !activeCourse.lastLessonTitle.trim().isEmpty()) {
                    pi.putExtra("lessonTitle", activeCourse.lastLessonTitle.trim());
                }
                startActivity(pi);
            } else {
                openCourse(activeCourse);
            }
        });
    }

    private View buildCompactSearchCourseCard(Context ctx, Models.CourseCard course) {
        // #search .gc: display:flex; align-items:center; padding:10px; gap:12px; border-radius:18px; border:1px solid #ece7f8
        LinearLayout row = new LinearLayout(ctx);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(10), dp(10), dp(12), dp(10));

        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(18));
        bg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        bg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8"));
        row.setBackground(bg);
        row.setElevation(dp(2));

        int fullW = Math.max(dp(260), ctx.getResources().getDisplayMetrics().widthPixels - dp(36));
        int thumbW = Math.round((fullW - dp(22)) * 0.44f);
        int thumbH = Math.round(thumbW * 9f / 16f);

        CardView thumbWrap = new CardView(ctx);
        LinearLayout.LayoutParams twLp = new LinearLayout.LayoutParams(thumbW, thumbH);
        twLp.setMarginEnd(dp(12));
        thumbWrap.setLayoutParams(twLp);
        thumbWrap.setRadius(dp(12));
        thumbWrap.setCardElevation(0f);
        thumbWrap.setCardBackgroundColor(Color.parseColor(isDarkTheme ? "#241C42" : "#F4F0FD"));

        ImageView iv = new ImageView(ctx);
        iv.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        String rawImg = (course.coverUrl != null && !course.coverUrl.isEmpty()) ? course.coverUrl : course.thumbnailUrl;
        Glide.with(this)
                .load(ApiClient.resolveUrl(rawImg))
                .diskCacheStrategy(DiskCacheStrategy.ALL)
                .centerCrop()
                .into(iv);
        thumbWrap.addView(iv);
        row.addView(thumbWrap);

        TextView tvTitle = new TextView(ctx);
        tvTitle.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        tvTitle.setText(course.title != null ? course.title : "");
        tvTitle.setTextColor(Color.parseColor(isDarkTheme ? "#F5F3FF" : "#17122E"));
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        tvTitle.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
        tvTitle.setMaxLines(2);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        row.addView(tvTitle);

        row.setOnClickListener(v -> openCourse(course));
        return row;
    }

    private void runSearch() {
        StringBuilder ep = new StringBuilder("/courses?");
        if (!currentQuery.isEmpty()) {
            ep.append("q=").append(Uri.encode(currentQuery)).append("&");
        }
        String batchParam = getEffectiveBatchParam();
        if (!batchParam.isEmpty()) {
            ep.append("batch=").append(Uri.encode(batchParam));
        }

        progressBar.setVisibility(View.VISIBLE);
        rvHeroCarousel.setVisibility(View.GONE);
        heroDotsContainer.setVisibility(View.GONE);

        ApiClient.get(ep.toString(), Models.CoursesSearchResponse.class, new ApiClient.Callback<Models.CoursesSearchResponse>() {
            @Override
            public void onSuccess(Models.CoursesSearchResponse data) {
                if (!isAdded() || homeHeaderSearchRow.getVisibility() != View.VISIBLE) return;
                progressBar.setVisibility(View.GONE);
                feedContainer.setVisibility(View.GONE);
                sectionSearch.setVisibility(View.VISIBLE);

                List<Models.CourseCard> results = (data != null && data.courses != null)
                        ? data.courses
                        : new ArrayList<>();
                tvSearchHeader.setVisibility(results.isEmpty() ? View.VISIBLE : View.GONE);
                tvSearchHeader.setText(results.isEmpty() ? "কোনো কোর্স পাওয়া যায়নি" : "");
                llSearchResultsList.removeAllViews();

                Context ctx = requireContext();
                for (int i = 0; i < results.size(); i++) {
                    View card = buildCompactSearchCourseCard(ctx, results.get(i));
                    LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                    if (i > 0) lp.topMargin = dp(12);
                    card.setLayoutParams(lp);
                    llSearchResultsList.addView(card);
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                if (!isAdded()) return;
                progressBar.setVisibility(View.GONE);
                tvError.setText(message != null ? message : "Search failed.");
                errorBox.setVisibility(View.VISIBLE);
            }
        });
    }

    /**
     * 1:1 Hero Slide Adapter matching `.sl` in `Learnix home redesign.html`:
     * - Rounded 24dp card with `#1D1538` deep purple background
     * - Top 16:9 full course image
     * - `padding: 14dp 16dp` content block with 18sp ExtraBold white title, 12sp `#C9C2E4` meta,
     *   and white 12dp-rounded `#4C1BB8` `"Open course →"` CTA button
     */
    private final class HeroSlideAdapter extends RecyclerView.Adapter<HeroSlideViewHolder> {
        @NonNull
        @Override
        public HeroSlideViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            Context ctx = parent.getContext();
            int screenW = ctx.getResources().getDisplayMetrics().widthPixels;
            int cardW = Math.max(dp(260), screenW - dp(36));
            int imgH = Math.round(cardW * 9f / 16f);

            FrameLayout pageWrap = new FrameLayout(ctx);
            pageWrap.setLayoutParams(new RecyclerView.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
            ));
            pageWrap.setPadding(dp(18), dp(2), dp(18), dp(4));
            pageWrap.setClipToPadding(false);

            CardView slCard = new CardView(ctx);
            slCard.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
            ));
            slCard.setRadius(dp(28));
            slCard.setCardElevation(dp(6));
            slCard.setCardBackgroundColor(Color.parseColor("#1D0E44"));

            LinearLayout col = new LinearLayout(ctx);
            col.setOrientation(LinearLayout.VERTICAL);
            GradientDrawable slGrad = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#2B1464"), Color.parseColor("#140830")}
            );
            col.setBackground(slGrad);

            ImageView ivCover = new ImageView(ctx);
            ivCover.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, imgH));
            ivCover.setScaleType(ImageView.ScaleType.CENTER_CROP);
            col.addView(ivCover);

            LinearLayout copyBox = new LinearLayout(ctx);
            copyBox.setOrientation(LinearLayout.VERTICAL);
            copyBox.setPadding(dp(16), dp(14), dp(16), dp(15));

            TextView tvTitle = new TextView(ctx);
            tvTitle.setTextColor(Color.WHITE);
            tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f);
            tvTitle.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
            tvTitle.setMaxLines(2);
            tvTitle.setEllipsize(TextUtils.TruncateAt.END);
            copyBox.addView(tvTitle);

            TextView tvSub = new TextView(ctx);
            LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            subLp.topMargin = dp(4);
            tvSub.setLayoutParams(subLp);
            tvSub.setTextColor(Color.parseColor("#C9C2E4"));
            tvSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            tvSub.setTypeface(fontMedium != null ? fontMedium : Typeface.DEFAULT);
            tvSub.setMaxLines(1);
            tvSub.setEllipsize(TextUtils.TruncateAt.END);
            copyBox.addView(tvSub);

            TextView btnOpen = new TextView(ctx);
            LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            btnLp.topMargin = dp(10);
            btnOpen.setLayoutParams(btnLp);
            btnOpen.setGravity(Gravity.CENTER);
            btnOpen.setPadding(dp(18), dp(13), dp(18), dp(13));
            GradientDrawable btnBg = new GradientDrawable();
            btnBg.setCornerRadius(dp(15));
            btnBg.setColor(Color.WHITE);
            btnOpen.setBackground(btnBg);
            btnOpen.setText("Open course →");
            btnOpen.setTextColor(Color.parseColor("#2A0E6E"));
            btnOpen.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
            btnOpen.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
            copyBox.addView(btnOpen);

            col.addView(copyBox);
            slCard.addView(col);
            pageWrap.addView(slCard);

            return new HeroSlideViewHolder(pageWrap, slCard, ivCover, tvTitle, tvSub, btnOpen);
        }

        @Override
        public void onBindViewHolder(@NonNull HeroSlideViewHolder holder, int position) {
            final Models.CourseCard c = heroCourses.get(position);
            String rawImg = (c.coverUrl != null && !c.coverUrl.isEmpty()) ? c.coverUrl : c.thumbnailUrl;
            Glide.with(HomeFragment.this)
                    .load(ApiClient.resolveUrl(rawImg))
                    .diskCacheStrategy(DiskCacheStrategy.ALL)
                    .centerCrop()
                    .into(holder.ivCover);

            holder.tvTitle.setText(c.title != null ? c.title : "");
            holder.tvSub.setText(formatCourseMetaLine(c));

            View.OnClickListener openAction = v -> openCourse(c);
            holder.slCard.setOnClickListener(openAction);
            holder.btnOpen.setOnClickListener(openAction);
        }

        @Override
        public int getItemCount() {
            return heroCourses.size();
        }
    }

    private static final class HeroSlideViewHolder extends RecyclerView.ViewHolder {
        final CardView slCard;
        final ImageView ivCover;
        final TextView tvTitle;
        final TextView tvSub;
        final TextView btnOpen;

        HeroSlideViewHolder(
                @NonNull View itemView,
                CardView slCard,
                ImageView ivCover,
                TextView tvTitle,
                TextView tvSub,
                TextView btnOpen
        ) {
            super(itemView);
            this.slCard = slCard;
            this.ivCover = ivCover;
            this.tvTitle = tvTitle;
            this.tvSub = tvSub;
            this.btnOpen = btnOpen;
        }
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
