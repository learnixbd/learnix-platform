package com.learnix.app.ui.notifications;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.PopupMenu;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;

import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/**
 * Clean Bangla Notifications screen matching exact loading skeleton + empty state design.
 * - Top bar: Back | Centered নোটিফিকেশনস | Settings Gear
 * - Loading: 8-row shimmer skeleton list
 * - Empty: Stacked cards illustration + "তোমার নোটিফিকেশনস ও আপডেট এইখানে দেখতে পাবে।"
 * - Live backend data only (zero fake notifications)
 */
public class NotificationsActivity extends AppCompatActivity {

    private SwipeRefreshLayout swipeRefresh;
    private View skeletonContainer;
    private View skeletonList;
    private RecyclerView rvNotifications;
    private View emptyState;
    private ObjectAnimator skeletonPulse;

    private NotificationAdapter adapter;

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_notifications);

        UiInsets.setupEdgeToEdge(this);
        UiInsets.applyTopInset(findViewById(R.id.notifTopBar));

        swipeRefresh = findViewById(R.id.notifSwipeRefresh);
        skeletonContainer = findViewById(R.id.notifSkeletonContainer);
        skeletonList = findViewById(R.id.notifSkeletonList);
        rvNotifications = findViewById(R.id.rvNotifications);
        emptyState = findViewById(R.id.notifEmptyState);

        rvNotifications.setLayoutManager(new LinearLayoutManager(this));
        adapter = new NotificationAdapter();
        rvNotifications.setAdapter(adapter);

        boolean isDark = ThemeManager.isDarkMode(this);
        float d = getResources().getDisplayMetrics().density;

        View topBar = findViewById(R.id.notifTopBar);
        if (topBar != null) {
            GradientDrawable thBg = new GradientDrawable();
            thBg.setColor(Color.parseColor(isDark ? "#F21A1430" : "#F2FFFFFF"));
            float r26 = 26f * d;
            thBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r26, r26, r26, r26});
            topBar.setBackground(thBg);
            topBar.setElevation(6f * d);
        }

        ImageButton btnBack = findViewById(R.id.btnNotifBack);
        GradientDrawable backBg = new GradientDrawable();
        backBg.setCornerRadius(15f * d);
        backBg.setColor(Color.parseColor(isDark ? "#1A1430" : "#FFFFFF"));
        backBg.setStroke(Math.max(1, Math.round(d)), Color.parseColor(isDark ? "#2E2452" : "#ECE7F8"));
        btnBack.setBackground(backBg);
        btnBack.setColorFilter(ContextCompat.getColor(this, R.color.text_primary));
        btnBack.setOnClickListener(v -> finish());

        View emptyIconBox = findViewById(R.id.flNotifEmptyIconBox);
        if (emptyIconBox != null) {
            GradientDrawable ebBg = new GradientDrawable();
            ebBg.setCornerRadius(34f * d);
            ebBg.setColor(Color.parseColor(isDark ? "#2A204D" : "#EFE7FF"));
            emptyIconBox.setBackground(ebBg);
        }
        ImageView ivEmptyBell = findViewById(R.id.ivNotifEmptyBell);
        if (ivEmptyBell != null) {
            ivEmptyBell.setColorFilter(Color.parseColor(isDark ? "#C4B5FD" : "#5B16D0"));
        }

        ImageButton btnSettings = findViewById(R.id.btnNotifSettings);
        btnSettings.setColorFilter(ContextCompat.getColor(this, R.color.text_muted));
        btnSettings.setOnClickListener(v -> {
            PopupMenu menu = new PopupMenu(this, btnSettings);
            menu.getMenu().add(0, 1, 0, "Mark all as read");
            menu.setOnMenuItemClickListener(item -> {
                if (item.getItemId() == 1) {
                    markAllAsRead();
                    return true;
                }
                return false;
            });
            menu.show();
        });

        swipeRefresh.setColorSchemeColors(Color.parseColor("#6A1FE8"));
        swipeRefresh.setOnRefreshListener(this::loadNotifications);

        skeletonPulse = ObjectAnimator.ofFloat(skeletonList, "alpha", 1f, 0.45f);
        skeletonPulse.setDuration(750);
        skeletonPulse.setRepeatMode(ValueAnimator.REVERSE);
        skeletonPulse.setRepeatCount(ValueAnimator.INFINITE);

        loadNotifications();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (skeletonPulse != null) {
            skeletonPulse.cancel();
        }
    }

    private void showLoadingState() {
        skeletonContainer.setVisibility(View.VISIBLE);
        rvNotifications.setVisibility(View.GONE);
        emptyState.setVisibility(View.GONE);
        if (skeletonPulse != null && !skeletonPulse.isRunning()) {
            skeletonPulse.start();
        }
    }

    private void stopSkeletonAnim() {
        if (skeletonPulse != null && skeletonPulse.isRunning()) {
            skeletonPulse.cancel();
            skeletonList.setAlpha(1f);
        }
        skeletonContainer.setVisibility(View.GONE);
    }

    private void showEmptyState() {
        stopSkeletonAnim();
        rvNotifications.setVisibility(View.GONE);
        emptyState.setVisibility(View.VISIBLE);
    }

    private void showListState(List<Models.NotificationItem> items) {
        stopSkeletonAnim();
        emptyState.setVisibility(View.GONE);
        rvNotifications.setVisibility(View.VISIBLE);
        adapter.setItems(items);
    }

    private void loadNotifications() {
        if (!ApiClient.isLoggedIn()) {
            swipeRefresh.setRefreshing(false);
            showEmptyState();
            return;
        }

        if (!swipeRefresh.isRefreshing()) {
            showLoadingState();
        }

        ApiClient.get("/student/notifications", Models.NotificationsResponse.class,
                new ApiClient.Callback<Models.NotificationsResponse>() {
                    @Override
                    public void onSuccess(Models.NotificationsResponse data) {
                        swipeRefresh.setRefreshing(false);
                        List<Models.NotificationItem> list = (data != null && data.notifications != null)
                                ? data.notifications
                                : new ArrayList<>();
                        if (list.isEmpty()) {
                            showEmptyState();
                        } else {
                            showListState(list);
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        swipeRefresh.setRefreshing(false);
                        showEmptyState();
                    }
                });
    }

    private void markAllAsRead() {
        if (!ApiClient.isLoggedIn()) return;
        ApiClient.post("/student/notifications/read-all", null, Object.class, new ApiClient.Callback<Object>() {
            @Override
            public void onSuccess(Object data) {
                Toast.makeText(NotificationsActivity.this, "All notifications marked as read", Toast.LENGTH_SHORT).show();
                loadNotifications();
            }

            @Override
            public void onError(String message, int statusCode) {
                Toast.makeText(NotificationsActivity.this, message, Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void markOneAsRead(Models.NotificationItem item) {
        if (item == null || item.isRead) return;
        item.isRead = true;
        adapter.notifyDataSetChanged();
        ApiClient.patch("/student/notifications/" + item.id + "/read", null, Object.class, new ApiClient.Callback<Object>() {
            @Override public void onSuccess(Object data) {}
            @Override public void onError(String message, int statusCode) {}
        });
    }

    private void deleteOne(Models.NotificationItem item) {
        if (item == null) return;
        ApiClient.delete("/student/notifications/" + item.id, Object.class, new ApiClient.Callback<Object>() {
            @Override
            public void onSuccess(Object data) {
                loadNotifications();
            }

            @Override
            public void onError(String message, int statusCode) {
                Toast.makeText(NotificationsActivity.this, message, Toast.LENGTH_SHORT).show();
            }
        });
    }

    private static long parseIsoMillis(String iso) {
        if (iso == null || iso.isEmpty()) return System.currentTimeMillis();
        String[] patterns = {
                "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
                "yyyy-MM-dd'T'HH:mm:ss'Z'"
        };
        for (String p : patterns) {
            try {
                SimpleDateFormat sdf = new SimpleDateFormat(p, Locale.US);
                sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
                Date d = sdf.parse(iso);
                if (d != null) return d.getTime();
            } catch (ParseException ignored) {
            }
        }
        return System.currentTimeMillis();
    }

    private static String formatRelativeTime(String iso) {
        long diffSec = Math.max(0L, (System.currentTimeMillis() - parseIsoMillis(iso)) / 1000L);
        if (diffSec < 60) return "Just now";
        long mins = diffSec / 60;
        if (mins < 60) return mins + "m ago";
        long hrs = mins / 60;
        if (hrs < 24) return hrs + "h ago";
        long days = hrs / 24;
        return days + "d ago";
    }

    private class NotificationAdapter extends RecyclerView.Adapter<ItemVH> {
        private final List<Models.NotificationItem> items = new ArrayList<>();

        void setItems(List<Models.NotificationItem> next) {
            items.clear();
            if (next != null) items.addAll(next);
            notifyDataSetChanged();
        }

        @NonNull
        @Override
        public ItemVH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_notification, parent, false);
            return new ItemVH(v);
        }

        @Override
        public void onBindViewHolder(@NonNull ItemVH vh, int position) {
            Models.NotificationItem n = items.get(position);
            boolean isDark = ThemeManager.isDarkMode(NotificationsActivity.this);
            float d = getResources().getDisplayMetrics().density;

            GradientDrawable cardBg = new GradientDrawable();
            cardBg.setCornerRadius(22f * d);
            cardBg.setColor(Color.parseColor(isDark ? "#1A1430" : "#FFFFFF"));
            cardBg.setStroke(Math.max(1, Math.round(d)), Color.parseColor(isDark ? "#2E2452" : "#ECE7F8"));
            vh.cardRoot.setBackground(cardBg);
            vh.cardRoot.setElevation(2f * d);

            GradientDrawable iconBg = new GradientDrawable();
            iconBg.setCornerRadius(15f * d);
            iconBg.setColor(Color.parseColor(isDark ? "#2A204D" : "#EFE7FF"));
            vh.iconBox.setBackground(iconBg);

            GradientDrawable delBg = new GradientDrawable();
            delBg.setCornerRadius(12f * d);
            delBg.setColor(Color.parseColor(isDark ? "#241C42" : "#F4F1FB"));
            vh.btnMore.setBackground(delBg);
            vh.btnMore.setColorFilter(Color.parseColor(isDark ? "#C4B5FD" : "#6B6585"));

            vh.dot.setVisibility(n.isRead ? View.INVISIBLE : View.VISIBLE);
            vh.tvTitle.setText(n.title != null ? n.title : "Learnix");
            vh.tvMessage.setText(n.message != null ? n.message : "");
            vh.tvTime.setText(formatRelativeTime(n.createdAt));

            String t = n.type != null ? n.type.toUpperCase(Locale.US) : "";
            if ("EXAM".equals(t)) {
                vh.ivIcon.setImageResource(R.drawable.ic_exams);
            } else if ("COURSE".equals(t)) {
                vh.ivIcon.setImageResource(R.drawable.ic_nav_courses);
            } else {
                vh.ivIcon.setImageResource(R.drawable.ic_home_redesign_bell);
            }
            vh.ivIcon.setColorFilter(Color.parseColor(isDark ? "#C4B5FD" : "#5B16D0"));

            vh.itemView.setOnClickListener(v -> markOneAsRead(n));
            vh.btnMore.setOnClickListener(v -> deleteOne(n));
        }

        @Override
        public int getItemCount() {
            return items.size();
        }
    }

    private static class ItemVH extends RecyclerView.ViewHolder {
        final View cardRoot;
        final FrameLayout iconBox;
        final View dot;
        final ImageView ivIcon;
        final TextView tvTitle;
        final TextView tvMessage;
        final TextView tvTime;
        final ImageButton btnMore;

        ItemVH(@NonNull View itemView) {
            super(itemView);
            cardRoot = itemView.findViewById(R.id.notifCardRoot);
            iconBox = itemView.findViewById(R.id.flNotifIconBox);
            dot = itemView.findViewById(R.id.viewUnreadDot);
            ivIcon = itemView.findViewById(R.id.ivNotifIcon);
            tvTitle = itemView.findViewById(R.id.tvNotifTitle);
            tvMessage = itemView.findViewById(R.id.tvNotifMessage);
            tvTime = itemView.findViewById(R.id.tvNotifTime);
            btnMore = itemView.findViewById(R.id.btnNotifItemMore);
        }
    }
}
