package com.learnix.app.ui.home;

import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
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
            // Recently Added section: compact smaller card & smaller title font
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
            holder.tvPrice.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
            holder.tvOrigPrice.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        } else {
            // Standard horizontal rows (Acs, Fahad's, Redwan's, Most Purchased, etc.): Large wide cards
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

        int resolvedPaid = Models.resolvePaidCents(c.paidPriceCents, c.priceCents, c.originalCents);
        int resolvedOrig = Models.resolveOriginalCents(c.originalCents, resolvedPaid);
        int discountPct = Models.resolveDiscountPercent(c.discountPercent, resolvedPaid, resolvedOrig);

        if (c.isEnrolled) {
            h.tvDiscount.setVisibility(View.GONE);
            h.tvOrigPrice.setVisibility(View.GONE);
            h.tvFreeHint.setVisibility(View.GONE);
            if (c.trialActive) {
                h.tvPrice.setText("7-Day Trial Active");
                h.tvBadge.setText("7D TRIAL");
            } else {
                h.tvPrice.setText(c.adsEnabled ? "Enrolled · Free Plan" : "Enrolled · Ad-Free");
                h.tvBadge.setText(c.adsEnabled ? "ENROLLED" : "AD-FREE");
            }
            h.tvPrice.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.accent_emerald));
            h.tvBadge.setBackgroundResource(R.drawable.bg_badge_free);
            h.tvBadge.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.accent_emerald));
        } else {
            h.tvPrice.setText(Models.formatPrice(resolvedPaid));
            h.tvPrice.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.text_primary));

            h.tvOrigPrice.setVisibility(View.VISIBLE);
            h.tvOrigPrice.setText(Models.formatPrice(resolvedOrig));
            h.tvOrigPrice.setPaintFlags(h.tvOrigPrice.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);

            h.tvFreeHint.setVisibility(View.VISIBLE);
            h.tvFreeHint.setText(compactRecent ? "Free/TK" : "or ৳0 Free");

            if (discountPct > 0) {
                h.tvDiscount.setVisibility(View.VISIBLE);
                h.tvDiscount.setText(discountPct + "% OFF");
                GradientDrawable discBg = new GradientDrawable(
                        GradientDrawable.Orientation.LEFT_RIGHT,
                        new int[]{Color.parseColor("#E11D48"), Color.parseColor("#F97316")}
                );
                discBg.setCornerRadius(999f);
                h.tvDiscount.setBackground(discBg);
            } else {
                h.tvDiscount.setVisibility(View.GONE);
            }

            h.tvBadge.setText("7D TRIAL / TK");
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
        FrameLayout frameThumb;
        LinearLayout layoutBody;
        ImageView ivThumb;
        TextView tvDiscount, tvBadge, tvTitle, tvInstructor, tvMeta, tvPrice, tvOrigPrice, tvFreeHint;
        ProgressBar pbProgress;

        VH(@NonNull View itemView) {
            super(itemView);
            frameThumb = itemView.findViewById(R.id.frameCourseThumb);
            layoutBody = itemView.findViewById(R.id.layoutCourseBody);
            ivThumb = itemView.findViewById(R.id.ivCourseThumb);
            tvDiscount = itemView.findViewById(R.id.tvCourseDiscount);
            tvBadge = itemView.findViewById(R.id.tvCourseBadge);
            tvTitle = itemView.findViewById(R.id.tvCourseTitle);
            tvInstructor = itemView.findViewById(R.id.tvCourseInstructor);
            tvMeta = itemView.findViewById(R.id.tvCourseMeta);
            tvPrice = itemView.findViewById(R.id.tvCoursePrice);
            tvOrigPrice = itemView.findViewById(R.id.tvCourseOrigPrice);
            tvFreeHint = itemView.findViewById(R.id.tvCourseFreeHint);
            pbProgress = itemView.findViewById(R.id.pbCourseProgress);
        }
    }
}
