package com.learnix.app.ui.home;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.recyclerview.widget.RecyclerView;

import com.bumptech.glide.Glide;
import com.bumptech.glide.load.engine.DiskCacheStrategy;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.data.Models;

import java.util.ArrayList;
import java.util.List;

public class CourseCardAdapter extends RecyclerView.Adapter<CourseCardAdapter.VH> {
    public interface OnCourseClickListener {
        void onCourseClick(Models.CourseCard course);
    }

    private final List<Models.CourseCard> items = new ArrayList<>();
    private final OnCourseClickListener listener;
    private final boolean fullWidth;

    public CourseCardAdapter(boolean fullWidth, OnCourseClickListener listener) {
        this.fullWidth = fullWidth;
        this.listener = listener;
    }

    public void setItems(List<Models.CourseCard> newItems) {
        items.clear();
        if (newItems != null) items.addAll(newItems);
        notifyDataSetChanged();
    }

    @NonNull
    @Override
    public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_course_card, parent, false);
        if (fullWidth) {
            RecyclerView.LayoutParams lp = new RecyclerView.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
            );
            lp.bottomMargin = (int) (12 * parent.getResources().getDisplayMetrics().density);
            v.setLayoutParams(lp);
        }
        return new VH(v);
    }

    @Override
    public void onBindViewHolder(@NonNull VH h, int position) {
        Models.CourseCard c = items.get(position);
        h.tvTitle.setText(c.title);
        h.tvInstructor.setText(c.instructorName != null ? c.instructorName : "Learnix Faculty");
        h.tvMeta.setText(c.totalLessons + " lessons · " + Models.formatDuration(c.totalDurationSec));
        int resolvedPaid = c.paidPriceCents > 0 ? c.paidPriceCents : (c.priceCents > 0 ? c.priceCents : 49900);
        if (c.isEnrolled) {
            if (c.trialActive) {
                h.tvPrice.setText("7-Day Trial");
                h.tvBadge.setText("7D TRIAL");
            } else {
                h.tvPrice.setText(c.adsEnabled ? "Free Plan" : "Ad-Free");
                h.tvBadge.setText(c.adsEnabled ? "ENROLLED" : "AD-FREE");
            }
            h.tvBadge.setBackgroundResource(R.drawable.bg_badge_free);
            h.tvBadge.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.accent_emerald));
        } else {
            h.tvPrice.setText(Models.formatPrice(resolvedPaid) + " / Free");
            h.tvBadge.setText("FREE / TK");
            h.tvBadge.setBackgroundResource(R.drawable.bg_badge_premium);
            h.tvBadge.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.brand_violet));
        }

        if (c.isEnrolled && c.progressPercent > 0) {
            h.pbProgress.setVisibility(View.VISIBLE);
            h.pbProgress.setProgress(c.progressPercent);
        } else {
            h.pbProgress.setVisibility(View.GONE);
        }

        String imgUrl = ApiClient.resolveUrl(c.thumbnailUrl != null ? c.thumbnailUrl : c.coverUrl);
        Glide.with(h.itemView.getContext())
                .load(imgUrl)
                .diskCacheStrategy(DiskCacheStrategy.ALL)
                .dontAnimate()
                .centerCrop()
                .placeholder(R.color.bg_surface_elevated)
                .into(h.ivThumb);

        h.itemView.setOnClickListener(v -> {
            if (listener != null) listener.onCourseClick(c);
        });
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class VH extends RecyclerView.ViewHolder {
        ImageView ivThumb;
        TextView tvBadge, tvTitle, tvInstructor, tvMeta, tvPrice;
        ProgressBar pbProgress;

        VH(@NonNull View itemView) {
            super(itemView);
            ivThumb = itemView.findViewById(R.id.ivCourseThumb);
            tvBadge = itemView.findViewById(R.id.tvCourseBadge);
            tvTitle = itemView.findViewById(R.id.tvCourseTitle);
            tvInstructor = itemView.findViewById(R.id.tvCourseInstructor);
            tvMeta = itemView.findViewById(R.id.tvCourseMeta);
            tvPrice = itemView.findViewById(R.id.tvCoursePrice);
            pbProgress = itemView.findViewById(R.id.pbCourseProgress);
        }
    }
}
