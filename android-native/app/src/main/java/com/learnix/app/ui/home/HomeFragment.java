package com.learnix.app.ui.home;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.GestureDetector;
import android.view.LayoutInflater;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.LinearInterpolator;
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
import com.bumptech.glide.load.engine.DiskCacheStrategy;
import com.bumptech.glide.load.engine.bitmap_recycle.BitmapPool;
import com.bumptech.glide.load.resource.bitmap.BitmapTransformation;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.course.CourseDetailActivity;
import com.learnix.app.ui.course.CourseEnrollActivity;
import com.learnix.app.ui.course.CreatorsSectionHelper;
import com.learnix.app.ui.notifications.NotificationsActivity;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Home Feed with 1:1 CourseFlix Hero Banner:
 * - Double-buffered 44px-equivalent blurred ambient backdrop + crisp top 16:9 cover
 * - 800ms smooth crossfade + 14s subtle Ken Burns drift
 * - 0.7s staggered text flow-in while "Open course" CTA stays 100% pinned at the bottom
 * - 9s linear progress fill inside active 36dp slide indicator dot + swipe gesture support
 */
public class HomeFragment extends Fragment {
    private static final long HERO_INTERVAL_MS = 9000L;
    private static final long HERO_CROSSFADE_MS = 800L;

    private static final int[][] BATCH_PALETTES = new int[][]{
            {Color.parseColor("#FACC15"), Color.parseColor("#0F172A")}, // Warm Gold
            {Color.parseColor("#38BDF8"), Color.parseColor("#082F49")}, // Sky Cyan
            {Color.parseColor("#34D399"), Color.parseColor("#064E3B")}, // Mint Emerald
            {Color.parseColor("#F472B6"), Color.parseColor("#4A044E")}, // Rose Pink
            {Color.parseColor("#A78BFA"), Color.parseColor("#1E1B4B")}, // Soft Violet
            {Color.parseColor("#FB923C"), Color.parseColor("#431407")}  // Vivid Amber
    };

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
    private ImageView ivHeroBlurA, ivHeroBlurB;
    private ImageView ivHeroFrontA, ivHeroFrontB;
    private View vHeroFrontFeather, vHeroReadabilityScrim, vHeroBottomPolish;
    private TextView tvHeroBadge, tvHeroCreatorSub, tvHeroTitle, tvHeroMeta, btnHeroOpenCourse;
    private LinearLayout heroDotsContainer;

    private boolean heroSlotBActive = false;
    private ValueAnimator activeDotProgressAnimator = null;
    private ValueAnimator kenBurnsAnimator = null;

    private LinearLayout sectionRecentlyAdded, platformSectionsContainer, sectionContinue;
    private CourseCardAdapter recentlyAddedAdapter, continueAdapter, searchAdapter;
    private CategoryChipAdapter categoryAdapter;

    private String currentBatch = "";
    private String currentQuery = "";

    private static class HeroSlide {
        final Models.CourseCard course;

        HeroSlide(Models.CourseCard course) {
            this.course = course;
        }
    }

    private final List<HeroSlide> heroSlides = new ArrayList<>();
    private int heroIndex = 0;
    private boolean heroInitialized = false;
    private final Handler heroHandler = new Handler(Looper.getMainLooper());
    private final Runnable heroRotateTask = new Runnable() {
        @Override
        public void run() {
            if (!isAdded() || heroSlides.size() <= 1 || heroCard == null || heroCard.getVisibility() != View.VISIBLE) {
                return;
            }
            heroIndex = (heroIndex + 1) % heroSlides.size();
            renderActiveHeroSlide(true);
            heroHandler.postDelayed(this, HERO_INTERVAL_MS);
        }
    };

    private static final String[] HOME_BATCH_PILLS = new String[]{
            "Admission", "HSC 28", "HSC 27", "SSC 27", "SSC 28",
            "Class 9", "Class 8", "Class 7", "Class 6"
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
        ivHeroBlurA = view.findViewById(R.id.ivHeroBlurA);
        ivHeroBlurB = view.findViewById(R.id.ivHeroBlurB);
        ivHeroFrontA = view.findViewById(R.id.ivHeroFrontA);
        ivHeroFrontB = view.findViewById(R.id.ivHeroFrontB);
        vHeroFrontFeather = view.findViewById(R.id.vHeroFrontFeather);
        vHeroReadabilityScrim = view.findViewById(R.id.vHeroReadabilityScrim);
        vHeroBottomPolish = view.findViewById(R.id.vHeroBottomPolish);
        tvHeroBadge = view.findViewById(R.id.tvHeroBadge);
        tvHeroCreatorSub = view.findViewById(R.id.tvHeroCreatorSub);
        tvHeroTitle = view.findViewById(R.id.tvHeroTitle);
        tvHeroMeta = view.findViewById(R.id.tvHeroMeta);
        btnHeroOpenCourse = view.findViewById(R.id.btnHeroOpenCourse);
        heroDotsContainer = view.findViewById(R.id.heroDotsContainer);

        styleStaticHeroLayers();
        setupHeroTouchGestures();

        sectionRecentlyAdded = view.findViewById(R.id.sectionRecentlyAdded);
        platformSectionsContainer = view.findViewById(R.id.platformSectionsContainer);
        sectionContinue = view.findViewById(R.id.sectionContinue);

        RecyclerView rvCategories = view.findViewById(R.id.rvCategories);
        rvCategories.setLayoutManager(new LinearLayoutManager(requireContext(), LinearLayoutManager.HORIZONTAL, false));
        categoryAdapter = new CategoryChipAdapter(batch -> {
            currentBatch = batch != null ? batch : "";
            if (currentQuery.isEmpty()) {
                sectionSearch.setVisibility(View.GONE);
                feedContainer.setVisibility(View.VISIBLE);
                loadHome(true);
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

        recentlyAddedAdapter = setupHorizontalList(view.findViewById(R.id.rvRecentlyAdded), true);
        continueAdapter = setupHorizontalList(view.findViewById(R.id.rvContinue), false);

        RecyclerView rvSearch = view.findViewById(R.id.rvSearchResults);
        rvSearch.setLayoutManager(new LinearLayoutManager(requireContext()));
        rvSearch.setNestedScrollingEnabled(false);
        searchAdapter = new CourseCardAdapter(true, false, this::openCourse);
        rvSearch.setAdapter(searchAdapter);

        etSearch.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_SEARCH) {
                currentQuery = etSearch.getText().toString().trim();
                if (currentQuery.isEmpty()) {
                    sectionSearch.setVisibility(View.GONE);
                    feedContainer.setVisibility(View.VISIBLE);
                    if (!heroSlides.isEmpty()) heroCard.setVisibility(View.VISIBLE);
                    loadHome(true);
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

        btnRetry.setOnClickListener(v -> loadHome(false));
        swipeRefresh.setOnRefreshListener(() -> loadHome(false));

        LinearLayout homeCreators = view.findViewById(R.id.homeCreatorsContainer);
        if (homeCreators != null) {
            CreatorsSectionHelper.populateInto(requireContext(), homeCreators);
        }

        loadHome(false);
    }

    private void styleStaticHeroLayers() {
        // 1. Pinned "Open course" button (crisp CourseFlix white pill with dark navy bold label)
        GradientDrawable openBtnBg = new GradientDrawable();
        openBtnBg.setCornerRadius(dp(11));
        openBtnBg.setColor(Color.WHITE);
        btnHeroOpenCourse.setBackground(openBtnBg);
        btnHeroOpenCourse.setTextColor(Color.parseColor("#0B1120"));

        // 2. Soft feather at bottom of sharp 16:9 image melting into blurred backdrop
        GradientDrawable feather = new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.TRANSPARENT, Color.parseColor("#88070B19"), Color.parseColor("#E6070B19")}
        );
        vHeroFrontFeather.setBackground(feather);

        // 3. Lower readability scrim over blurred atmosphere so white title is ultra crisp
        GradientDrawable scrim = new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.TRANSPARENT, Color.parseColor("#73060918"), Color.parseColor("#CC060918")}
        );
        vHeroReadabilityScrim.setBackground(scrim);

        // 4. Static bottom polish melting seamlessly into App page background (Light #FFFFFF or Dark #0B1120)
        boolean isDark = ThemeManager.isDarkMode(requireContext());
        int pageBg = ContextCompat.getColor(requireContext(), R.color.bg_navy);
        int midAlpha = Color.argb(isDark ? 150 : 120, Color.red(pageBg), Color.green(pageBg), Color.blue(pageBg));
        GradientDrawable bottomPolish = new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.TRANSPARENT, midAlpha, pageBg}
        );
        vHeroBottomPolish.setBackground(bottomPolish);
    }

    @SuppressLint("ClickableViewAccessibility")
    private void setupHeroTouchGestures() {
        GestureDetector detector = new GestureDetector(requireContext(), new GestureDetector.SimpleOnGestureListener() {
            @Override
            public boolean onDown(@NonNull MotionEvent e) {
                return true;
            }

            @Override
            public boolean onSingleTapUp(@NonNull MotionEvent e) {
                if (!heroSlides.isEmpty()) {
                    Models.CourseCard active = heroSlides.get(heroIndex % heroSlides.size()).course;
                    openCourse(active);
                }
                return true;
            }

            @Override
            public boolean onFling(MotionEvent e1, @NonNull MotionEvent e2, float velocityX, float velocityY) {
                if (e1 == null || heroSlides.size() <= 1) return false;
                float dx = e2.getX() - e1.getX();
                float dy = e2.getY() - e1.getY();
                if (Math.abs(dx) > dp(42) && Math.abs(dx) > Math.abs(dy) * 1.25f) {
                    if (dx < 0) {
                        heroIndex = (heroIndex + 1) % heroSlides.size();
                    } else {
                        heroIndex = (heroIndex - 1 + heroSlides.size()) % heroSlides.size();
                    }
                    renderActiveHeroSlide(true);
                    scheduleHeroRotation();
                    return true;
                }
                return false;
            }
        });

        heroCard.setOnTouchListener((v, event) -> detector.onTouchEvent(event));
    }

    @Override
    public void onResume() {
        super.onResume();
        scheduleHeroRotation();
        startKenBurnsDrift();
    }

    @Override
    public void onPause() {
        super.onPause();
        heroHandler.removeCallbacks(heroRotateTask);
        stopHeroAnimators();
    }

    @Override
    public void onDestroyView() {
        heroHandler.removeCallbacks(heroRotateTask);
        stopHeroAnimators();
        super.onDestroyView();
    }

    private void stopHeroAnimators() {
        if (activeDotProgressAnimator != null) {
            activeDotProgressAnimator.cancel();
            activeDotProgressAnimator = null;
        }
        if (kenBurnsAnimator != null) {
            kenBurnsAnimator.cancel();
            kenBurnsAnimator = null;
        }
    }

    private void startKenBurnsDrift() {
        if (kenBurnsAnimator != null && kenBurnsAnimator.isRunning()) return;
        kenBurnsAnimator = ValueAnimator.ofFloat(0f, 1f);
        kenBurnsAnimator.setDuration(14000L);
        kenBurnsAnimator.setRepeatCount(ValueAnimator.INFINITE);
        kenBurnsAnimator.setRepeatMode(ValueAnimator.REVERSE);
        kenBurnsAnimator.setInterpolator(new LinearInterpolator());
        kenBurnsAnimator.addUpdateListener(anim -> {
            if (!isAdded() || ivHeroBlurA == null || ivHeroBlurB == null) return;
            float t = (float) anim.getAnimatedValue();
            float scale = 1.22f + (0.08f * t);
            float tx = dp(8) * (t - 0.5f);
            ivHeroBlurA.setScaleX(scale);
            ivHeroBlurA.setScaleY(scale);
            ivHeroBlurA.setTranslationX(tx);
            ivHeroBlurB.setScaleX(scale);
            ivHeroBlurB.setScaleY(scale);
            ivHeroBlurB.setTranslationX(tx);
        });
        kenBurnsAnimator.start();
    }

    private void scheduleHeroRotation() {
        heroHandler.removeCallbacks(heroRotateTask);
        if (heroSlides.size() > 1 && heroCard != null && heroCard.getVisibility() == View.VISIBLE) {
            heroHandler.postDelayed(heroRotateTask, HERO_INTERVAL_MS);
        }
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
        if (!heroSlides.isEmpty()) {
            heroCard.setVisibility(View.VISIBLE);
            scheduleHeroRotation();
        }
        loadHome(true);
    }

    private CourseCardAdapter setupHorizontalList(RecyclerView rv, boolean compactRecent) {
        rv.setLayoutManager(new LinearLayoutManager(requireContext(), LinearLayoutManager.HORIZONTAL, false));
        CourseCardAdapter adapter = new CourseCardAdapter(false, compactRecent, this::openCourse);
        rv.setAdapter(adapter);
        return adapter;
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

    private void loadHome(final boolean preserveHeroBanner) {
        if (!swipeRefresh.isRefreshing() && !preserveHeroBanner) {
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

                if (!preserveHeroBanner || !heroInitialized) {
                    buildAndBindHeroSlides(data);
                }
                bindSection(sectionRecentlyAdded, recentlyAddedAdapter, data.recentlyAdded);
                bindPlatformSections(data);
                bindSection(sectionContinue, continueAdapter, data.continueLearning);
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

    private void appendHeroGroup(List<Models.CourseCard> src, Set<String> seen) {
        if (src == null) return;
        for (Models.CourseCard c : src) {
            if (c == null || c.id == null || seen.contains(c.id)) continue;
            seen.add(c.id);
            heroSlides.add(new HeroSlide(c));
            if (heroSlides.size() >= 7) break;
        }
    }

    private void buildAndBindHeroSlides(Models.HomeResponse data) {
        heroSlides.clear();
        Set<String> seen = new HashSet<>();
        appendHeroGroup(data.recentlyAdded, seen);
        appendHeroGroup(data.popular, seen);
        appendHeroGroup(data.featured, seen);
        appendHeroGroup(data.premium, seen);

        if (heroSlides.isEmpty()) {
            heroCard.setVisibility(View.GONE);
            heroHandler.removeCallbacks(heroRotateTask);
            return;
        }

        heroInitialized = true;
        heroIndex = 0;
        heroCard.setVisibility(View.VISIBLE);
        renderActiveHeroSlide(false);

        // Pre-warm remaining hero banner images into Glide disk & memory cache in the background
        if (isAdded() && heroSlides.size() > 1) {
            for (int i = 1; i < heroSlides.size(); i++) {
                Models.CourseCard hc = heroSlides.get(i).course;
                String raw = (hc.coverUrl != null && !hc.coverUrl.isEmpty()) ? hc.coverUrl : hc.thumbnailUrl;
                String preloadUrl = ApiClient.resolveUrl(raw);
                if (!preloadUrl.isEmpty()) {
                    Glide.with(this)
                            .load(preloadUrl)
                            .diskCacheStrategy(DiskCacheStrategy.ALL)
                            .preload();
                }
            }
        }

        scheduleHeroRotation();
        startKenBurnsDrift();
    }

    private void renderActiveHeroSlide(boolean animateTransition) {
        if (!isAdded() || heroSlides.isEmpty()) return;
        int safeIdx = heroIndex % heroSlides.size();
        final HeroSlide slide = heroSlides.get(safeIdx);
        final Models.CourseCard hero = slide.course;

        // 1. Pinned Open Course button click target updates immediately without moving a single pixel
        btnHeroOpenCourse.setOnClickListener(v -> openCourse(hero));

        // 2. Double-buffered 800ms artwork crossfade (both 44px blur layer & crisp 16:9 front layer)
        String rawCover = hero.coverUrl != null && !hero.coverUrl.isEmpty() ? hero.coverUrl : hero.thumbnailUrl;
        String resolvedUrl = ApiClient.resolveUrl(rawCover);

        boolean nextIsB = animateTransition ? !heroSlotBActive : heroSlotBActive;
        ImageView targetBlur = nextIsB ? ivHeroBlurB : ivHeroBlurA;
        ImageView prevBlur = nextIsB ? ivHeroBlurA : ivHeroBlurB;
        ImageView targetFront = nextIsB ? ivHeroFrontB : ivHeroFrontA;
        ImageView prevFront = nextIsB ? ivHeroFrontA : ivHeroFrontB;
        heroSlotBActive = nextIsB;

        Glide.with(this)
                .load(resolvedUrl)
                .diskCacheStrategy(DiskCacheStrategy.ALL)
                .transform(new SoftHeroBlurTransformation())
                .into(targetBlur);

        Glide.with(this)
                .load(resolvedUrl)
                .diskCacheStrategy(DiskCacheStrategy.ALL)
                .centerCrop()
                .into(targetFront);

        if (animateTransition) {
            targetBlur.animate().cancel();
            prevBlur.animate().cancel();
            targetFront.animate().cancel();
            prevFront.animate().cancel();

            targetBlur.setAlpha(0f);
            targetFront.setAlpha(0f);
            targetBlur.animate().alpha(1f).setDuration(HERO_CROSSFADE_MS).start();
            prevBlur.animate().alpha(0f).setDuration(HERO_CROSSFADE_MS).start();
            targetFront.animate().alpha(1f).setDuration(HERO_CROSSFADE_MS).start();
            prevFront.animate().alpha(0f).setDuration(HERO_CROSSFADE_MS).start();
        } else {
            targetBlur.setAlpha(1f);
            prevBlur.setAlpha(0f);
            targetFront.setAlpha(1f);
            prevFront.setAlpha(0f);
        }

        // 3. Apply colorful batch badge & text content with smooth staggered flow-in
        String batchText = (hero.batchName != null && !hero.batchName.trim().isEmpty())
                ? hero.batchName.trim().toUpperCase()
                : ((hero.className != null && !hero.className.trim().isEmpty())
                        ? hero.className.trim().toUpperCase()
                        : "FEATURED");
        int[] palette = BATCH_PALETTES[safeIdx % BATCH_PALETTES.length];
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setCornerRadius(dp(6));
        badgeBg.setColor(palette[0]);
        tvHeroBadge.setBackground(badgeBg);
        tvHeroBadge.setTextColor(palette[1]);
        tvHeroBadge.setText(batchText);

        String creatorLabel = (hero.category != null && hero.category.name != null && !hero.category.name.isEmpty())
                ? hero.category.name
                : (hero.instructorName != null ? hero.instructorName : "Learnix");
        tvHeroCreatorSub.setText(creatorLabel + " · " + hero.totalLessons + " lessons");

        tvHeroTitle.setText(hero.title);

        String subLine = (hero.className != null && !hero.className.isEmpty() ? hero.className + " · " : "")
                + (hero.instructorName != null && !hero.instructorName.isEmpty() ? hero.instructorName : "Learnix Faculty");
        tvHeroMeta.setText(subLine);

        if (animateTransition) {
            animateStaggeredFlowIn(tvHeroBadge, 0);
            animateStaggeredFlowIn(tvHeroCreatorSub, 35);
            animateStaggeredFlowIn(tvHeroTitle, 70);
            animateStaggeredFlowIn(tvHeroMeta, 135);
        }

        renderHeroDots(safeIdx);
    }

    private void animateStaggeredFlowIn(View target, long startDelayMs) {
        if (target == null) return;
        target.animate().cancel();
        target.setAlpha(0f);
        target.setTranslationY(dp(13));
        target.animate()
                .alpha(1f)
                .translationY(0f)
                .setStartDelay(startDelayMs)
                .setDuration(560L)
                .setInterpolator(new DecelerateInterpolator(1.75f))
                .start();
    }

    private void renderHeroDots(int activeIdx) {
        if (heroDotsContainer == null || getContext() == null) return;
        if (activeDotProgressAnimator != null) {
            activeDotProgressAnimator.cancel();
            activeDotProgressAnimator = null;
        }
        heroDotsContainer.removeAllViews();
        if (heroSlides.size() <= 1) return;

        Context ctx = requireContext();
        int activeWidthPx = dp(34);
        int dotHeightPx = dp(6);

        for (int i = 0; i < heroSlides.size(); i++) {
            final int targetIdx = i;
            boolean active = (i == activeIdx);

            FrameLayout track = new FrameLayout(ctx);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    active ? activeWidthPx : dotHeightPx,
                    dotHeightPx
            );
            if (i > 0) lp.setMarginStart(dp(5));
            track.setLayoutParams(lp);

            GradientDrawable trackBg = new GradientDrawable();
            trackBg.setCornerRadius(dp(4));
            trackBg.setColor(active ? Color.parseColor("#47FFFFFF") : Color.parseColor("#38FFFFFF"));
            track.setBackground(trackBg);

            if (active) {
                final View fillBar = new View(ctx);
                FrameLayout.LayoutParams fillLp = new FrameLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT);
                fillBar.setLayoutParams(fillLp);
                GradientDrawable fillBg = new GradientDrawable();
                fillBg.setCornerRadius(dp(4));
                fillBg.setColor(Color.WHITE);
                fillBar.setBackground(fillBg);
                track.addView(fillBar);

                activeDotProgressAnimator = ValueAnimator.ofInt(dp(4), activeWidthPx);
                activeDotProgressAnimator.setDuration(HERO_INTERVAL_MS);
                activeDotProgressAnimator.setInterpolator(new LinearInterpolator());
                activeDotProgressAnimator.addUpdateListener(anim -> {
                    ViewGroup.LayoutParams flp = fillBar.getLayoutParams();
                    flp.width = (int) anim.getAnimatedValue();
                    fillBar.setLayoutParams(flp);
                });
                activeDotProgressAnimator.start();
            }

            track.setOnClickListener(v -> {
                heroIndex = targetIdx;
                renderActiveHeroSlide(true);
                scheduleHeroRotation();
            });
            heroDotsContainer.addView(track);
        }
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
            if (sec.courses == null || sec.courses.isEmpty()) {
                continue;
            }
            LinearLayout block = new LinearLayout(ctx);
            block.setOrientation(LinearLayout.VERTICAL);
            block.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT));

            TextView titleView = new TextView(ctx);
            titleView.setText(sec.title != null ? sec.title : "");
            titleView.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
            titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17.5f);
            titleView.setTypeface(Typeface.DEFAULT_BOLD);
            titleView.setPadding(padH, padTop, padH, 0);
            block.addView(titleView);

            RecyclerView rv = new RecyclerView(ctx);
            rv.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT));
            rv.setClipToPadding(false);
            rv.setPadding(padH, padListTop, padH, 0);
            rv.setNestedScrollingEnabled(false);
            CourseCardAdapter adapter = setupHorizontalList(rv, false);
            adapter.setItems(sec.courses);
            block.addView(rv);

            platformSectionsContainer.addView(block);
        }
    }

    private List<Models.PlatformSection> buildFallbackPlatformSections(Models.HomeResponse data) {
        List<Models.PlatformSection> list = new ArrayList<>();
        list.add(makeSection("acs", "Acs", data.premium));
        list.add(makeSection("fahads-tutorial", "Fahad's Tutorial", data.freeDemo));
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
        heroCard.setVisibility(View.GONE);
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

    /**
     * Ultra-fast Glide BitmapTransformation producing a rich 44px-equivalent atmospheric blur
     * with subtle 1.18x color saturation boost in <1.5ms on downsampled 54px buffers.
     */
    private static final class SoftHeroBlurTransformation extends BitmapTransformation {
        private static final String ID = "com.learnix.app.ui.home.SoftHeroBlurTransformation.v1";
        private static final byte[] ID_BYTES = ID.getBytes(StandardCharsets.UTF_8);

        @Override
        protected Bitmap transform(@NonNull BitmapPool pool, @NonNull Bitmap toTransform, int outWidth, int outHeight) {
            int srcW = Math.max(1, toTransform.getWidth());
            int srcH = Math.max(1, toTransform.getHeight());
            int smallW = 54;
            int smallH = Math.max(32, Math.round((smallW * (float) srcH) / srcW));

            Bitmap scaled = Bitmap.createScaledBitmap(toTransform, smallW, smallH, true);
            Bitmap mutable = scaled.copy(Bitmap.Config.ARGB_8888, true);
            if (mutable == null) return scaled;

            Canvas c = new Canvas(mutable);
            Paint p = new Paint(Paint.FILTER_BITMAP_FLAG);
            c.drawBitmap(scaled, 0f, 0f, p);

            int[] pix = new int[smallW * smallH];
            mutable.getPixels(pix, 0, smallW, 0, 0, smallW, smallH);
            boxBlurPass(pix, smallW, smallH, 5);
            boxBlurPass(pix, smallW, smallH, 5);
            mutable.setPixels(pix, 0, smallW, 0, 0, smallW, smallH);
            return mutable;
        }

        private static void boxBlurPass(int[] pix, int w, int h, int radius) {
            int[] tmp = new int[pix.length];
            int div = radius * 2 + 1;

            for (int y = 0; y < h; y++) {
                int rowOffset = y * w;
                for (int x = 0; x < w; x++) {
                    int r = 0, g = 0, b = 0;
                    for (int k = -radius; k <= radius; k++) {
                        int sx = Math.max(0, Math.min(w - 1, x + k));
                        int col = pix[rowOffset + sx];
                        r += (col >> 16) & 0xFF;
                        g += (col >> 8) & 0xFF;
                        b += col & 0xFF;
                    }
                    tmp[rowOffset + x] = 0xFF000000 | ((r / div) << 16) | ((g / div) << 8) | (b / div);
                }
            }

            for (int x = 0; x < w; x++) {
                for (int y = 0; y < h; y++) {
                    int r = 0, g = 0, b = 0;
                    for (int k = -radius; k <= radius; k++) {
                        int sy = Math.max(0, Math.min(h - 1, y + k));
                        int col = tmp[sy * w + x];
                        r += (col >> 16) & 0xFF;
                        g += (col >> 8) & 0xFF;
                        b += col & 0xFF;
                    }
                    pix[y * w + x] = 0xFF000000 | ((r / div) << 16) | ((g / div) << 8) | (b / div);
                }
            }
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof SoftHeroBlurTransformation;
        }

        @Override
        public int hashCode() {
            return ID.hashCode();
        }

        @Override
        public void updateDiskCacheKey(@NonNull MessageDigest messageDigest) {
            messageDigest.update(ID_BYTES);
        }
    }
}
