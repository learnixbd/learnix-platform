package com.learnix.app.ui.home;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.recyclerview.widget.RecyclerView;

import com.learnix.app.R;
import com.learnix.app.data.Models;

import java.util.ArrayList;
import java.util.List;

public class CategoryChipAdapter extends RecyclerView.Adapter<CategoryChipAdapter.VH> {
    public interface OnCategorySelected {
        void onSelect(String categorySlug);
    }

    private final List<Models.Category> categories = new ArrayList<>();
    private String selectedSlug = "";
    private final OnCategorySelected listener;

    public CategoryChipAdapter(OnCategorySelected listener) {
        this.listener = listener;
    }

    public void setCategories(List<Models.Category> list) {
        categories.clear();
        Models.Category all = new Models.Category();
        all.slug = "";
        all.name = "All Courses";
        categories.add(all);
        if (list != null) categories.addAll(list);
        notifyDataSetChanged();
    }

    @NonNull
    @Override
    public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_category_chip, parent, false);
        return new VH(v);
    }

    @Override
    public void onBindViewHolder(@NonNull VH h, int position) {
        Models.Category cat = categories.get(position);
        boolean active = selectedSlug.equals(cat.slug);
        h.tvChip.setText(cat.name);
        if (active) {
            h.tvChip.setBackgroundResource(R.drawable.bg_gradient_primary);
            h.tvChip.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.white));
        } else {
            h.tvChip.setBackgroundResource(R.drawable.bg_card_surface);
            h.tvChip.setTextColor(ContextCompat.getColor(h.itemView.getContext(), R.color.text_secondary));
        }
        h.tvChip.setOnClickListener(v -> {
            selectedSlug = cat.slug;
            notifyDataSetChanged();
            if (listener != null) listener.onSelect(cat.slug);
        });
    }

    @Override
    public int getItemCount() {
        return categories.size();
    }

    static class VH extends RecyclerView.ViewHolder {
        TextView tvChip;
        VH(@NonNull View itemView) {
            super(itemView);
            tvChip = itemView.findViewById(R.id.tvCategoryChip);
        }
    }
}
