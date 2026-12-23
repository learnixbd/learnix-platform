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
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.learnix.app.R;
import com.learnix.app.core.OfflineDownloadService;
import com.learnix.app.core.OfflineVaultManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.ui.MainActivity;
import com.learnix.app.ui.player.VideoPlayerActivity;
import com.learnix.app.ui.widget.AnimatedDownloadRingView;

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

        ImageButton btnBack = view.findViewById(R.id.btnVaultBack);
        if (btnBack != null) {
            btnBack.setColorFilter(ContextCompat.getColor(requireContext(), R.color.text_primary));
            btnBack.setOnClickListener(v -> {
                if (getActivity() instanceof MainActivity) {
                    ((MainActivity) getActivity()).navigateToHome();
                } else if (getActivity() != null) {
                    getActivity().onBackPressed();
                }
            });
        }

        tvStorage = view.findViewById(R.id.tvVaultStorage);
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

    private Drawable buildAnimatedGradientProgressDrawable() {
        GradientDrawable track = new GradientDrawable();
        track.setCornerRadius(dp(6));
        track.setColor(Color.parseColor("#246366F1"));

        GradientDrawable fill = new GradientDrawable(
                GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{
                        Color.parseColor("#4F46E5"),
                        Color.parseColor("#7C3AED"),
                        Color.parseColor("#06B6D4")
                }
        );
        fill.setCornerRadius(dp(6));
        ClipDrawable clipFill = new ClipDrawable(fill, Gravity.START, ClipDrawable.HORIZONTAL);

        LayerDrawable layers = new LayerDrawable(new Drawable[]{track, clipFill});
        layers.setId(0, android.R.id.background);
        layers.setId(1, android.R.id.progress);
        return layers;
    }

    private ActiveCardRefs createActiveCardView(@NonNull Context ctx, @NonNull String lessonId) {
        ActiveCardRefs refs = new ActiveCardRefs();

        LinearLayout card = new LinearLayout(ctx);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setPadding(dp(14), dp(14), dp(12), dp(14));
        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        cardLp.bottomMargin = dp(10);
        card.setLayoutParams(cardLp);

        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(ContextCompat.getColor(ctx, R.color.bg_surface));
        cardBg.setCornerRadius(dp(16));
        cardBg.setStroke(dp(1), Color.parseColor("#406366F1"));
        card.setBackground(cardBg);

        // 60fps Animated Glowing Ring + Bouncing Arrow
        AnimatedDownloadRingView ring = new AnimatedDownloadRingView(ctx);
        LinearLayout.LayoutParams ringLp = new LinearLayout.LayoutParams(dp(44), dp(44));
        ringLp.setMarginEnd(dp(12));
        ring.setLayoutParams(ringLp);
        card.addView(ring);

        // Middle Column
        LinearLayout mid = new LinearLayout(ctx);
        mid.setOrientation(LinearLayout.VERTICAL);
        mid.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        // Top row: Title + Quality Pill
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
        qBg.setColor(Color.parseColor("#1F4F46E5"));
        qBg.setCornerRadius(dp(8));
        tvQuality.setBackground(qBg);
        tvQuality.setTextColor(ContextCompat.getColor(ctx, R.color.brand_indigo));
        tvQuality.setTextSize(10.5f);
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

        // Live meta line (e.g. "52% · 14.2 MB / 27.3 MB · 2.4 MB/s")
        TextView tvMeta = new TextView(ctx);
        tvMeta.setTextColor(ContextCompat.getColor(ctx, R.color.text_secondary));
        tvMeta.setTextSize(11.5f);
        LinearLayout.LayoutParams metaLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        metaLp.topMargin = dp(4);
        tvMeta.setLayoutParams(metaLp);
        mid.addView(tvMeta);

        // Sleek Gradient Progress Bar
        ProgressBar pb = new ProgressBar(ctx, null, android.R.attr.progressBarStyleHorizontal);
        pb.setMax(100);
        pb.setProgressDrawable(buildAnimatedGradientProgressDrawable());
        LinearLayout.LayoutParams pbLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(6)
        );
        pbLp.topMargin = dp(8);
        pb.setLayoutParams(pbLp);
        mid.addView(pb);

        card.addView(mid);

        // Cancel button
        ImageButton btnCancel = new ImageButton(ctx);
        LinearLayout.LayoutParams cancelLp = new LinearLayout.LayoutParams(dp(34), dp(34));
        cancelLp.setMarginStart(dp(10));
        btnCancel.setLayoutParams(cancelLp);
        btnCancel.setImageResource(R.drawable.ic_close);
        btnCancel.setColorFilter(ContextCompat.getColor(ctx, R.color.text_muted));
        btnCancel.setBackgroundResource(R.drawable.bg_input_field);
        btnCancel.setPadding(dp(8), dp(8), dp(8), dp(8));
        btnCancel.setOnClickListener(v -> OfflineDownloadService.cancelDownload(ctx, lessonId));
        card.addView(btnCancel);

        // Smooth pop-in entrance animation
        card.setAlpha(0f);
        card.setTranslationY(dp(8));
        card.animate().alpha(1f).translationY(0f).setDuration(220).start();

        refs.root = card;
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

        // Remove finished/cancelled cards no longer in active snapshot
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

        // Add or update cards in-place without flickering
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
            h.doneBadge.setStateAndProgress(AnimatedDownloadRingView.STATE_COMPLETED, 100);
            h.tvTitle.setText(e.lessonTitle);
            double mb = e.fileSizeBytes / (1024.0 * 1024.0);
            String q = (e.qualityLabel != null && !e.qualityLabel.isEmpty()) ? (" · " + e.qualityLabel) : "";
            h.tvCourse.setText(e.courseTitle + q + String.format(Locale.US, " · %.1f MB", mb));
            h.btnPlay.setOnClickListener(v -> listener.onPlay(e));
            h.btnDelete.setOnClickListener(v -> listener.onDelete(e));
        }

        @Override
        public int getItemCount() { return items.size(); }

        static class VH extends RecyclerView.ViewHolder {
            AnimatedDownloadRingView doneBadge;
            TextView tvTitle, tvCourse, btnPlay;
            ImageButton btnDelete;
            VH(@NonNull View v) {
                super(v);
                doneBadge = v.findViewById(R.id.vaultDoneBadge);
                tvTitle = v.findViewById(R.id.tvVaultTitle);
                tvCourse = v.findViewById(R.id.tvVaultCourse);
                btnPlay = v.findViewById(R.id.btnVaultPlay);
                btnDelete = v.findViewById(R.id.btnVaultDelete);
            }
        }
    }
}
