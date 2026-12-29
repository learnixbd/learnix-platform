package com.learnix.app.ui.vault;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ClipDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageButton;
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

import com.bumptech.glide.Glide;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.OfflineDownloadService;
import com.learnix.app.core.OfflineVaultManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.ui.MainActivity;
import com.learnix.app.ui.player.VideoPlayerActivity;
import com.learnix.app.ui.widget.AnimatedDownloadRingView;

import java.io.File;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public class VaultFragment extends Fragment {
    private TextView tvStorage;
    private LinearLayout emptyBox;
    private LinearLayout offlineNoticeBanner;
    private LinearLayout activeDownloadsSection;
    private VaultAdapter adapter;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;

    private static final class ActiveCardRefs {
        View root;
        ImageView ivThumb;
        String loadedThumbKey;
        AnimatedDownloadRingView ringView;
        TextView tvTitle;
        TextView tvQualityPill;
        TextView tvStatusMeta;
        ProgressBar progressBar;
        ImageButton btnCancel;
    }

    private final Map<String, ActiveCardRefs> activeCardViews = new HashMap<>();

    private final OfflineDownloadService.Observer downloadObserver = new OfflineDownloadService.Observer() {
        @Override
        public void onDownloadsChanged(List<OfflineDownloadService.DownloadTaskState> activeTasks) {
            if (!isAdded() || getContext() == null) return;
            renderActiveDownloads(activeTasks);
            updateEmptyStateVisibility(activeTasks);
        }

        @Override
        public void onTaskCompleted(String lessonId, OfflineVaultManager.VaultEntry entry) {
            if (!isAdded() || getContext() == null) return;
            refreshVault();
        }
    };

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_vault, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        UiInsets.applyTopInset(view.findViewById(R.id.vaultTopBar));

        Context ctx = requireContext();
        boolean isDark = ThemeManager.isDarkMode(ctx);

        View topBar = view.findViewById(R.id.vaultTopBar);
        if (topBar != null) {
            GradientDrawable thBg = new GradientDrawable();
            thBg.setColor(Color.parseColor(isDark ? "#F21A1430" : "#F2FFFFFF"));
            float r26 = dp(26);
            thBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r26, r26, r26, r26});
            topBar.setBackground(thBg);
            topBar.setElevation(dp(6));
        }

        ImageButton btnBack = view.findViewById(R.id.btnVaultBack);
        if (btnBack != null) {
            GradientDrawable backBg = new GradientDrawable();
            backBg.setCornerRadius(dp(15));
            backBg.setColor(Color.parseColor(isDark ? "#1A1430" : "#FFFFFF"));
            backBg.setStroke(dp(1), Color.parseColor(isDark ? "#2E2452" : "#ECE7F8"));
            btnBack.setBackground(backBg);
            btnBack.setColorFilter(ContextCompat.getColor(ctx, R.color.text_primary));
            btnBack.setOnClickListener(v -> {
                if (getActivity() instanceof MainActivity) {
                    ((MainActivity) getActivity()).navigateToHome();
                } else if (getActivity() != null) {
                    getActivity().onBackPressed();
                }
            });
        }

        tvStorage = view.findViewById(R.id.tvVaultStorage);
        if (tvStorage != null) {
            GradientDrawable stBg = new GradientDrawable();
            stBg.setCornerRadius(dp(20));
            stBg.setColor(Color.parseColor(isDark ? "#2E2257" : "#EFE7FF"));
            tvStorage.setBackground(stBg);
            tvStorage.setTextColor(Color.parseColor(isDark ? "#DDD6FE" : "#5B16D0"));
        }

        View flEmptyIcon = view.findViewById(R.id.flVaultEmptyIcon);
        if (flEmptyIcon != null) {
            GradientDrawable eiBg = new GradientDrawable();
            eiBg.setCornerRadius(dp(34));
            eiBg.setColor(Color.parseColor(isDark ? "#2A204D" : "#EFE7FF"));
            flEmptyIcon.setBackground(eiBg);
        }

        View btnExplore = view.findViewById(R.id.btnVaultExploreCourses);
        if (btnExplore != null) {
            GradientDrawable ctaBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#8B46F6"), Color.parseColor("#4C1BB8")}
            );
            ctaBg.setCornerRadius(dp(17));
            btnExplore.setBackground(ctaBg);
            btnExplore.setOnClickListener(v -> {
                if (getActivity() instanceof MainActivity) {
                    ((MainActivity) getActivity()).navigateToHome();
                }
            });
        }

        emptyBox = view.findViewById(R.id.vaultEmptyBox);
        offlineNoticeBanner = view.findViewById(R.id.offlineNoticeBanner);
        activeDownloadsSection = view.findViewById(R.id.activeDownloadsSection);

        RecyclerView rv = view.findViewById(R.id.rvVault);
        rv.setLayoutManager(new LinearLayoutManager(requireContext()));

        adapter = new VaultAdapter(new VaultAdapter.Listener() {
            @Override
            public void onPlay(OfflineVaultManager.VaultEntry entry) {
                Intent i = new Intent(requireContext(), VideoPlayerActivity.class);
                i.putExtra("lessonId", entry.lessonId);
                i.putExtra("lessonTitle", entry.lessonTitle);
                i.putExtra("offlineFileName", entry.fileName);
                startActivity(i);
            }

            @Override
            public void onDelete(OfflineVaultManager.VaultEntry entry) {
                OfflineVaultManager.deleteEntry(requireContext(), entry.lessonId);
                refreshVault();
            }
        });
        rv.setAdapter(adapter);
        refreshVault();
        renderActiveDownloads(OfflineDownloadService.getActiveTasksSnapshot());
        updateOfflineBanner();
    }

    @Override
    public void onStart() {
        super.onStart();
        OfflineDownloadService.addObserver(downloadObserver);
        renderActiveDownloads(OfflineDownloadService.getActiveTasksSnapshot());
        registerNetworkMonitor();
    }

    @Override
    public void onStop() {
        OfflineDownloadService.removeObserver(downloadObserver);
        unregisterNetworkMonitor();
        super.onStop();
    }

    @Override
    public void onResume() {
        super.onResume();
        refreshVault();
        renderActiveDownloads(OfflineDownloadService.getActiveTasksSnapshot());
        updateOfflineBanner();
    }

    private int dp(int val) {
        return Math.round(val * getResources().getDisplayMetrics().density);
    }

    private static String formatDurationBadge(int sec, String fallbackQuality) {
        if (sec <= 0) {
            return (fallbackQuality != null && !fallbackQuality.isEmpty()) ? fallbackQuality : "HD";
        }
        int h = sec / 3600;
        int m = (sec % 3600) / 60;
        int s = sec % 60;
        if (h > 0) {
            return String.format(Locale.US, "%d:%02d:%02d", h, m, s);
        }
        return String.format(Locale.US, "%d:%02d", m, s);
    }

    private Drawable buildAnimatedGradientProgressDrawable() {
        boolean isDark = getContext() != null && ThemeManager.isDarkMode(getContext());
        GradientDrawable track = new GradientDrawable();
        track.setCornerRadius(dp(9));
        track.setColor(Color.parseColor(isDark ? "#2E2257" : "#EEE8FB"));

        GradientDrawable fill = new GradientDrawable(
                GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{
                        Color.parseColor("#9155F7"),
                        Color.parseColor("#4C1BB8")
                }
        );
        fill.setCornerRadius(dp(9));
        ClipDrawable clipFill = new ClipDrawable(fill, Gravity.START, ClipDrawable.HORIZONTAL);

        LayerDrawable layers = new LayerDrawable(new Drawable[]{track, clipFill});
        layers.setId(0, android.R.id.background);
        layers.setId(1, android.R.id.progress);
        return layers;
    }

    private ActiveCardRefs createActiveCardView(@NonNull Context ctx, @NonNull String lessonId) {
        ActiveCardRefs refs = new ActiveCardRefs();
        boolean isDark = ThemeManager.isDarkMode(ctx);

        LinearLayout card = new LinearLayout(ctx);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setPadding(dp(14), dp(14), dp(14), dp(14));
        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        cardLp.bottomMargin = dp(12);
        card.setLayoutParams(cardLp);

        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.parseColor(isDark ? "#1A1430" : "#FFFFFF"));
        cardBg.setCornerRadius(dp(22));
        cardBg.setStroke(dp(1), Color.parseColor(isDark ? "#2E2452" : "#ECE7F8"));
        card.setBackground(cardBg);
        card.setElevation(dp(2));

        // 1:1 .dl img: 96dp x 56dp rounded-14dp Thumbnail
        FrameLayout thumbBox = new FrameLayout(ctx);
        LinearLayout.LayoutParams tbLp = new LinearLayout.LayoutParams(dp(96), dp(56));
        tbLp.setMarginEnd(dp(12));
        thumbBox.setLayoutParams(tbLp);
        GradientDrawable tbBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#2A0E6E"), Color.parseColor("#6A1FE8")}
        );
        tbBg.setCornerRadius(dp(14));
        thumbBox.setBackground(tbBg);
        thumbBox.setClipToOutline(true);

        ImageView ivThumb = new ImageView(ctx);
        ivThumb.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        ivThumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
        thumbBox.addView(ivThumb);

        View dimOverlay = new View(ctx);
        dimOverlay.setBackgroundColor(Color.parseColor("#55000000"));
        thumbBox.addView(dimOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        AnimatedDownloadRingView ring = new AnimatedDownloadRingView(ctx);
        FrameLayout.LayoutParams ringLp = new FrameLayout.LayoutParams(dp(30), dp(30), Gravity.CENTER);
        ring.setLayoutParams(ringLp);
        thumbBox.addView(ring);

        card.addView(thumbBox);

        // Middle Column
        LinearLayout mid = new LinearLayout(ctx);
        mid.setOrientation(LinearLayout.VERTICAL);
        mid.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        // Top row: Title + #EFE7FF/#5B16D0 Quality Pill
        LinearLayout titleRow = new LinearLayout(ctx);
        titleRow.setOrientation(LinearLayout.HORIZONTAL);
        titleRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView tvTitle = new TextView(ctx);
        tvTitle.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        tvTitle.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
        tvTitle.setTextSize(14f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setMaxLines(1);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        titleRow.addView(tvTitle);

        TextView tvQuality = new TextView(ctx);
        GradientDrawable qBg = new GradientDrawable();
        qBg.setColor(Color.parseColor(isDark ? "#2E2257" : "#EFE7FF"));
        qBg.setCornerRadius(dp(8));
        tvQuality.setBackground(qBg);
        tvQuality.setTextColor(Color.parseColor(isDark ? "#DDD6FE" : "#5B16D0"));
        tvQuality.setTextSize(10f);
        tvQuality.setTypeface(null, Typeface.BOLD);
        tvQuality.setPadding(dp(7), dp(2), dp(7), dp(2));
        LinearLayout.LayoutParams qLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        qLp.setMarginStart(dp(8));
        tvQuality.setLayoutParams(qLp);
        titleRow.addView(tvQuality);

        mid.addView(titleRow);

        TextView tvMeta = new TextView(ctx);
        tvMeta.setTextColor(ContextCompat.getColor(ctx, R.color.text_muted));
        tvMeta.setTextSize(11f);
        LinearLayout.LayoutParams metaLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        metaLp.topMargin = dp(4);
        tvMeta.setLayoutParams(metaLp);
        mid.addView(tvMeta);

        // 7dp rounded-9dp purple gradient progress bar (.pg)
        ProgressBar pb = new ProgressBar(ctx, null, android.R.attr.progressBarStyleHorizontal);
        pb.setMax(100);
        pb.setProgressDrawable(buildAnimatedGradientProgressDrawable());
        LinearLayout.LayoutParams pbLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(7)
        );
        pbLp.topMargin = dp(8);
        pb.setLayoutParams(pbLp);
        mid.addView(pb);

        card.addView(mid);

        // 34dp x 34dp rounded-12dp #F4F1FB × Cancel button
        ImageButton btnCancel = new ImageButton(ctx);
        LinearLayout.LayoutParams cancelLp = new LinearLayout.LayoutParams(dp(34), dp(34));
        cancelLp.setMarginStart(dp(10));
        btnCancel.setLayoutParams(cancelLp);
        btnCancel.setImageResource(R.drawable.ic_close);
        btnCancel.setColorFilter(Color.parseColor(isDark ? "#C4B5FD" : "#6B6585"));
        GradientDrawable cxBg = new GradientDrawable();
        cxBg.setCornerRadius(dp(12));
        cxBg.setColor(Color.parseColor(isDark ? "#241C42" : "#F4F1FB"));
        btnCancel.setBackground(cxBg);
        btnCancel.setPadding(dp(8), dp(8), dp(8), dp(8));
        btnCancel.setOnClickListener(v -> OfflineDownloadService.cancelDownload(ctx, lessonId));
        card.addView(btnCancel);

        card.setAlpha(0f);
        card.setTranslationY(dp(8));
        card.animate().alpha(1f).translationY(0f).setDuration(220).start();

        refs.root = card;
        refs.ivThumb = ivThumb;
        refs.ringView = ring;
        refs.tvTitle = tvTitle;
        refs.tvQualityPill = tvQuality;
        refs.tvStatusMeta = tvMeta;
        refs.progressBar = pb;
        refs.btnCancel = btnCancel;
        return refs;
    }

    private void renderActiveDownloads(List<OfflineDownloadService.DownloadTaskState> tasks) {
        if (activeDownloadsSection == null || getContext() == null) return;
        Context ctx = getContext();

        if (tasks == null || tasks.isEmpty()) {
            activeCardViews.clear();
            activeDownloadsSection.removeAllViews();
            activeDownloadsSection.setVisibility(View.GONE);
            return;
        }

        activeDownloadsSection.setVisibility(View.VISIBLE);

        List<String> toRemove = new ArrayList<>();
        for (String existingId : activeCardViews.keySet()) {
            boolean stillPresent = false;
            for (OfflineDownloadService.DownloadTaskState s : tasks) {
                if (existingId.equals(s.lessonId)) {
                    stillPresent = true;
                    break;
                }
            }
            if (!stillPresent) {
                toRemove.add(existingId);
            }
        }
        for (String remId : toRemove) {
            ActiveCardRefs old = activeCardViews.remove(remId);
            if (old != null && old.root != null) {
                activeDownloadsSection.removeView(old.root);
            }
        }

        for (OfflineDownloadService.DownloadTaskState task : tasks) {
            if (task.lessonId == null) continue;
            ActiveCardRefs refs = activeCardViews.get(task.lessonId);
            if (refs == null) {
                refs = createActiveCardView(ctx, task.lessonId);
                activeCardViews.put(task.lessonId, refs);
                activeDownloadsSection.addView(refs.root);
            }

            refs.tvTitle.setText(task.lessonTitle != null ? task.lessonTitle : "Lesson");
            refs.tvQualityPill.setText(task.qualityLabel != null ? task.qualityLabel : "720p");

            String thumbKey = task.thumbFileName != null ? ("local:" + task.thumbFileName) : task.thumbnailUrl;
            if (thumbKey != null && !thumbKey.isEmpty() && !thumbKey.equals(refs.loadedThumbKey)) {
                refs.loadedThumbKey = thumbKey;
                if (task.thumbFileName != null) {
                    File localThumb = new File(OfflineVaultManager.getVaultDir(ctx), task.thumbFileName);
                    if (localThumb.exists()) {
                        Glide.with(ctx).load(localThumb).centerCrop().into(refs.ivThumb);
                    } else if (task.thumbnailUrl != null) {
                        Glide.with(ctx).load(ApiClient.resolveUrl(task.thumbnailUrl)).centerCrop().into(refs.ivThumb);
                    }
                } else if (task.thumbnailUrl != null) {
                    Glide.with(ctx).load(ApiClient.resolveUrl(task.thumbnailUrl)).centerCrop().into(refs.ivThumb);
                }
            }

            int pct = Math.max(0, Math.min(100, task.progressPercent));
            refs.ringView.setStateAndProgress(AnimatedDownloadRingView.STATE_DOWNLOADING, pct);
            refs.progressBar.setProgress(Math.max(4, pct));

            StringBuilder meta = new StringBuilder();
            if (task.status == OfflineDownloadService.Status.QUEUED || task.status == OfflineDownloadService.Status.STARTING) {
                meta.append("Preparing background stream...");
            } else {
                meta.append(pct).append("%");
                if (task.downloadedBytes > 0) {
                    meta.append(" · ").append(OfflineDownloadService.formatBytes(task.downloadedBytes));
                    if (task.totalBytes >= task.downloadedBytes && task.totalBytes > 0) {
                        meta.append(" / ").append(OfflineDownloadService.formatBytes(task.totalBytes));
                    }
                }
                if (task.speedBytesPerSec > 8_000L) {
                    meta.append(" · ").append(OfflineDownloadService.formatBytes(task.speedBytesPerSec)).append("/s");
                }
            }
            refs.tvStatusMeta.setText(meta.toString());
        }
    }

    private void registerNetworkMonitor() {
        Context ctx = getContext();
        if (ctx == null) return;
        connectivityManager = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (connectivityManager == null) return;

        updateOfflineBanner();
        networkCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(@NonNull Network network) {
                postUpdateOfflineBanner();
            }

            @Override
            public void onLost(@NonNull Network network) {
                postUpdateOfflineBanner();
            }

            @Override
            public void onCapabilitiesChanged(@NonNull Network network, @NonNull NetworkCapabilities caps) {
                postUpdateOfflineBanner();
            }
        };

        try {
            NetworkRequest req = new NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build();
            connectivityManager.registerNetworkCallback(req, networkCallback);
        } catch (Exception ignored) {
        }
    }

    private void unregisterNetworkMonitor() {
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {
            }
            networkCallback = null;
        }
    }

    private void postUpdateOfflineBanner() {
        if (getActivity() != null) {
            getActivity().runOnUiThread(this::updateOfflineBanner);
        }
    }

    private void updateOfflineBanner() {
        if (offlineNoticeBanner == null || getContext() == null) return;
        boolean online = isDeviceOnline(getContext());
        offlineNoticeBanner.setVisibility(online ? View.GONE : View.VISIBLE);
    }

    private boolean isDeviceOnline(@NonNull Context ctx) {
        ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return true;
        Network active = cm.getActiveNetwork();
        if (active == null) return false;
        NetworkCapabilities caps = cm.getNetworkCapabilities(active);
        return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private void updateEmptyStateVisibility(List<OfflineDownloadService.DownloadTaskState> activeTasks) {
        if (emptyBox == null || adapter == null) return;
        boolean hasSaved = adapter.getItemCount() > 0;
        boolean hasActive = activeTasks != null && !activeTasks.isEmpty();
        emptyBox.setVisibility((hasSaved || hasActive) ? View.GONE : View.VISIBLE);
    }

    private void refreshVault() {
        if (getContext() == null) return;
        List<OfflineVaultManager.VaultEntry> entries = OfflineVaultManager.listEntries(getContext());
        double mb = OfflineVaultManager.getTotalVaultBytes(getContext()) / (1024.0 * 1024.0);
        if (entries.isEmpty()) {
            tvStorage.setVisibility(View.GONE);
        } else {
            tvStorage.setText(String.format(Locale.US, "%.1f MB", mb));
            tvStorage.setVisibility(View.VISIBLE);
        }
        adapter.setItems(entries);
        updateEmptyStateVisibility(OfflineDownloadService.getActiveTasksSnapshot());
    }

    private static class VaultAdapter extends RecyclerView.Adapter<VaultAdapter.VH> {
        interface Listener {
            void onPlay(OfflineVaultManager.VaultEntry entry);
            void onDelete(OfflineVaultManager.VaultEntry entry);
        }

        private final List<OfflineVaultManager.VaultEntry> items = new ArrayList<>();
        private final Listener listener;

        VaultAdapter(Listener listener) { this.listener = listener; }

        void setItems(List<OfflineVaultManager.VaultEntry> list) {
            items.clear();
            if (list != null) items.addAll(list);
            notifyDataSetChanged();
        }

        @NonNull
        @Override
        public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            return new VH(LayoutInflater.from(parent.getContext()).inflate(R.layout.item_vault_row, parent, false));
        }

        @Override
        public void onBindViewHolder(@NonNull VH h, int position) {
            OfflineVaultManager.VaultEntry e = items.get(position);
            Context ctx = h.itemView.getContext();
            float density = ctx.getResources().getDisplayMetrics().density;
            boolean isDark = ThemeManager.isDarkMode(ctx);

            // 1:1 .bx.dl rounded-22dp white card with 1dp #ECE7F8 border
            GradientDrawable rowBg = new GradientDrawable();
            rowBg.setCornerRadius(22f * density);
            rowBg.setColor(Color.parseColor(isDark ? "#1A1430" : "#FFFFFF"));
            rowBg.setStroke(Math.max(1, Math.round(density)), Color.parseColor(isDark ? "#2E2452" : "#ECE7F8"));
            h.rowRoot.setBackground(rowBg);
            h.rowRoot.setElevation(2f * density);

            // Style rounded-14dp 16:9 thumbnail frame
            GradientDrawable thumbBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#2A0E6E"), Color.parseColor("#6A1FE8")}
            );
            thumbBg.setCornerRadius(14f * density);
            h.thumbFrame.setBackground(thumbBg);
            h.thumbFrame.setClipToOutline(true);

            // Style subtle center play overlay circle
            GradientDrawable playBg = new GradientDrawable();
            playBg.setShape(GradientDrawable.OVAL);
            playBg.setColor(Color.parseColor("#99000000"));
            h.ivPlayOverlay.setBackground(playBg);
            h.ivPlayOverlay.setColorFilter(Color.WHITE);

            // Style bottom-right YouTube-style duration pill
            GradientDrawable durBg = new GradientDrawable();
            durBg.setCornerRadius(5f * density);
            durBg.setColor(Color.parseColor("#CC000000"));
            h.tvDurationBadge.setBackground(durBg);
            h.tvDurationBadge.setText(formatDurationBadge(e.durationSec, e.qualityLabel));

            // Load persisted local offline thumbnail file first (works 100% offline in Airplane Mode!)
            File localThumb = OfflineVaultManager.getThumbnailFile(ctx, e);
            if (localThumb != null && localThumb.exists()) {
                Glide.with(ctx)
                        .load(localThumb)
                        .centerCrop()
                        .placeholder(R.drawable.ic_learnix_logo)
                        .into(h.ivThumb);
            } else if (e.thumbnailUrl != null && !e.thumbnailUrl.trim().isEmpty()) {
                Glide.with(ctx)
                        .load(ApiClient.resolveUrl(e.thumbnailUrl))
                        .centerCrop()
                        .placeholder(R.drawable.ic_learnix_logo)
                        .into(h.ivThumb);
            } else {
                h.ivThumb.setImageResource(R.drawable.ic_learnix_logo);
            }

            h.doneBadge.setStateAndProgress(AnimatedDownloadRingView.STATE_COMPLETED, 100);
            h.tvTitle.setText(e.lessonTitle != null ? e.lessonTitle : "Downloaded Lesson");
            h.tvCourse.setText(e.courseTitle != null && !e.courseTitle.isEmpty() ? e.courseTitle : "Learnix");

            String q = (e.qualityLabel != null && !e.qualityLabel.isEmpty()) ? e.qualityLabel : "HD";
            String sizeText = OfflineDownloadService.formatBytes(e.fileSizeBytes);
            h.tvMeta.setText(q + " · " + sizeText);

            View.OnClickListener playClick = v -> listener.onPlay(e);
            h.rowRoot.setOnClickListener(playClick);
            h.thumbFrame.setOnClickListener(playClick);

            GradientDrawable delBg = new GradientDrawable();
            delBg.setCornerRadius(12f * density);
            delBg.setColor(Color.parseColor(isDark ? "#241C42" : "#F4F1FB"));
            h.btnDelete.setBackground(delBg);
            h.btnDelete.setColorFilter(Color.parseColor(isDark ? "#C4B5FD" : "#6B6585"));
            h.btnDelete.setOnClickListener(v -> listener.onDelete(e));
        }

        @Override
        public int getItemCount() { return items.size(); }

        static class VH extends RecyclerView.ViewHolder {
            View rowRoot;
            FrameLayout thumbFrame;
            ImageView ivThumb, ivPlayOverlay;
            TextView tvDurationBadge, tvTitle, tvCourse, tvMeta;
            AnimatedDownloadRingView doneBadge;
            ImageButton btnDelete;

            VH(@NonNull View v) {
                super(v);
                rowRoot = v.findViewById(R.id.vaultRowRoot);
                thumbFrame = v.findViewById(R.id.vaultThumbFrame);
                ivThumb = v.findViewById(R.id.ivVaultThumb);
                ivPlayOverlay = v.findViewById(R.id.ivVaultPlayOverlay);
                tvDurationBadge = v.findViewById(R.id.tvVaultDurationBadge);
                tvTitle = v.findViewById(R.id.tvVaultTitle);
                tvCourse = v.findViewById(R.id.tvVaultCourse);
                tvMeta = v.findViewById(R.id.tvVaultMeta);
                doneBadge = v.findViewById(R.id.vaultDoneBadge);
                btnDelete = v.findViewById(R.id.btnVaultDelete);
            }
        }
    }
}
