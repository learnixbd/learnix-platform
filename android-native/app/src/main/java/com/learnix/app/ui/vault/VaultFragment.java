package com.learnix.app.ui.vault;

import android.content.Intent;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.learnix.app.R;
import com.learnix.app.core.OfflineVaultManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.ui.player.VideoPlayerActivity;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public class VaultFragment extends Fragment {
    private TextView tvStorage;
    private LinearLayout emptyBox;
    private VaultAdapter adapter;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_vault, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        UiInsets.applyTopInset(view.findViewById(R.id.vaultTopBar));

        tvStorage = view.findViewById(R.id.tvVaultStorage);
        emptyBox = view.findViewById(R.id.vaultEmptyBox);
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
    }

    @Override
    public void onResume() {
        super.onResume();
        refreshVault();
    }

    private void refreshVault() {
        List<OfflineVaultManager.VaultEntry> entries = OfflineVaultManager.listEntries(requireContext());
        double mb = OfflineVaultManager.getTotalVaultBytes(requireContext()) / (1024.0 * 1024.0);
        tvStorage.setText(String.format(Locale.US, "Android KeyStore AES-256-GCM Encrypted · %.1f MB used", mb));
        adapter.setItems(entries);
        emptyBox.setVisibility(entries.isEmpty() ? View.VISIBLE : View.GONE);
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
            h.tvTitle.setText(e.lessonTitle);
            double mb = e.fileSizeBytes / (1024.0 * 1024.0);
            h.tvCourse.setText(e.courseTitle + String.format(Locale.US, " · %.1f MB", mb));
            h.btnPlay.setOnClickListener(v -> listener.onPlay(e));
            h.btnDelete.setOnClickListener(v -> listener.onDelete(e));
        }

        @Override
        public int getItemCount() { return items.size(); }

        static class VH extends RecyclerView.ViewHolder {
            TextView tvTitle, tvCourse, btnPlay;
            ImageButton btnDelete;
            VH(@NonNull View v) {
                super(v);
                tvTitle = v.findViewById(R.id.tvVaultTitle);
                tvCourse = v.findViewById(R.id.tvVaultCourse);
                btnPlay = v.findViewById(R.id.btnVaultPlay);
                btnDelete = v.findViewById(R.id.btnVaultDelete);
            }
        }
    }
}
