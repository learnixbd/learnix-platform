package com.learnix.app.ui.home;

import android.util.TypedValue;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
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

/**
 * Clean price-free course card adapter for Home rows & search results.
 * Displays zero prices or discount tags below cards; first click opens 3-option enrollment.
 */
public class CourseCardAdapter extends RecyclerView.Adapter<CourseCardAdapter.VH> {
    public interface OnCourseClickListener {
        void onCourseClick(Models.CourseCard course);
    }

    private final List<Models.CourseCard> items = new ArrayList<>();
    private final OnCourseClickListener listener;
    private final boolean fullWidth;
    private final boolean compactRecent;

    public CourseCardAdapter(boolean fullWidth, OnCourseClickListener listener) {
        this(fullWidth, false, listener);
    }

    public CourseCardAdapter(boolean fullWidth, boolean compactRecent, OnCourseClickListener listener) {
        this.fullWidth = fullWidth;
        this.compactRecent = compactRecent;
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
        float density = parent.getResources().getDisplayMetrics().density;

        VH holder = new VH(v);
        if (fullWidth) {
            RecyclerView.LayoutParams lp = new RecyclerView.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
            );
            lp.bottomMargin = Math.round(13 * density);
            v.setLayoutParams(lp);
            ViewGroup.LayoutParams thumbLp = holder.frameThumb.getLayoutParams();
            thumbLp.height = Math.round(176 * density);
            holder.frameThumb.setLayoutParams(thumbLp);
            holder.tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        } else if (compactRecent) {
            RecyclerView.LayoutParams lp = new RecyclerView.LayoutParams(
                    Math.round(212 * density),
                    ViewGroup.LayoutParams.WRAP_CONTENT
            );
            lp.setMarginEnd(Math.round(11 * density));
            v.setLayoutParams(lp);
            ViewGroup.LayoutParams thumbLp = holder.frameThumb.getLayoutParams();
            thumbLp.height = Math.round(114 * density);
            holder.frameThumb.setLayoutParams(thumbLp);
            int pad = Math.round(9.5f * density);
            holder.layoutBody.setPadding(pad, pad, pad, pad);
            holder.tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
            holder.tvTitle.setMaxLines(1);
        } else {
            RecyclerView.LayoutParams lp = new RecyclerView.LayoutParams(
                    Math.round(294 * density),
                    ViewGroup.LayoutParams.WRAP_CONTENT
            );
            lp.setMarginEnd(Math.round(13 * density));
            v.setLayoutParams(lp);
            ViewGroup.LayoutParams thumbLp = holder.frameThumb.getLayoutParams();
            thumbLp.height = Math.round(160 * density);
            holder.frameThumb.setLayoutParams(thumbLp);
            holder.tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
            holder.tvTitle.setMaxLines(1);
        }
        return holder;
    }

    @Override
    public void onBindViewHolder(@NonNull VH h, int position) {
        Models.CourseCard c = items.get(position);
        h.tvTitle.setText(c.title);
        h.tvInstructor.setText(c.instructorName != null ? c.instructorName : "Learnix Faculty");
        String batchPrefix = (c.batchName != null && !c.batchName.isEmpty()) ? (c.batchName + " · ") : "";
        h.tvMeta.setText(batchPrefix + c.totalLessons + " lessons · " + Models.formatDuration(c.totalDurationSec));

        // Never show prices or discount percentages on Home/Course cards
        h.tvDiscount.setVisibility(View.GONE);
        if (h.rowPricing != null) h.rowPricing.setVisibility(View.GONE);

        if (c.isEnrolled) {
            h.tvBadge.setVisibility(View.VISIBLE);
            h.tvBadge.setText(c.trialActive ? "7D TRIAL" : (c.adsEnabled ? "ACTIVE" : "AD-FREE"));
            h.tvBadge.setBackgroundResource(R.drawable.bg_badge_free);
            h.tvBadge.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.accent_emerald));
        } else {
            h.tvBadge.setVisibility(View.GONE);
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
        FrameLayout frameThumb;
        LinearLayout layoutBody;
        View rowPricing;
        ImageView ivThumb;
        TextView tvDiscount, tvBadge, tvTitle, tvInstructor, tvMeta;
        ProgressBar pbProgress;

        VH(@NonNull View itemView) {
            super(itemView);
            frameThumb = itemView.findViewById(R.id.frameCourseThumb);
            layoutBody = itemView.findViewById(R.id.layoutCourseBody);
            rowPricing = itemView.findViewById(R.id.rowCoursePricing);
            ivThumb = itemView.findViewById(R.id.ivCourseThumb);
            tvDiscount = itemView.findViewById(R.id.tvCourseDiscount);
            tvBadge = itemView.findViewById(R.id.tvCourseBadge);
            tvTitle = itemView.findViewById(R.id.tvCourseTitle);
            tvInstructor = itemView.findViewById(R.id.tvCourseInstructor);
            tvMeta = itemView.findViewById(R.id.tvCourseMeta);
            pbProgress = itemView.findViewById(R.id.pbCourseProgress);
        }
    }
}
