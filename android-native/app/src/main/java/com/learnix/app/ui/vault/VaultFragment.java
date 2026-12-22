package com.learnix.app.ui.vault;

import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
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
import com.learnix.app.ui.MainActivity;
import com.learnix.app.ui.player.VideoPlayerActivity;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public class VaultFragment extends Fragment {
    private TextView tvStorage;
    private LinearLayout emptyBox;
    private LinearLayout offlineNoticeBanner;
    private VaultAdapter adapter;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;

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
        updateOfflineBanner();
    }

    @Override
    public void onStart() {
        super.onStart();
        registerNetworkMonitor();
    }

    @Override
    public void onStop() {
        super.onStop();
        unregisterNetworkMonitor();
    }

    @Override
    public void onResume() {
        super.onResume();
        refreshVault();
        updateOfflineBanner();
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

    private void refreshVault() {
        if (getContext() == null) return;
        List<OfflineVaultManager.VaultEntry> entries = OfflineVaultManager.listEntries(getContext());
        double mb = OfflineVaultManager.getTotalVaultBytes(getContext()) / (1024.0 * 1024.0);
        if (entries.isEmpty()) {
            tvStorage.setVisibility(View.GONE);
            emptyBox.setVisibility(View.VISIBLE);
        } else {
            tvStorage.setText(String.format(Locale.US, "%.1f MB", mb));
            tvStorage.setVisibility(View.VISIBLE);
            emptyBox.setVisibility(View.GONE);
        }
        adapter.setItems(entries);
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
