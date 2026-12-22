package com.learnix.app.ui;

import android.os.Bundle;

import androidx.appcompat.app.AppCompatActivity;
import androidx.fragment.app.Fragment;

import com.google.android.material.bottomnavigation.BottomNavigationView;
import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.exams.ExamsFragment;
import com.learnix.app.ui.home.HomeFragment;
import com.learnix.app.ui.profile.ProfileFragment;
import com.learnix.app.ui.vault.VaultFragment;

public class MainActivity extends AppCompatActivity {
    private int currentTabId = R.id.nav_explore;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);

        setContentView(R.layout.activity_main);
        BottomNavigationView bottomNav = findViewById(R.id.bottomNav);
        UiInsets.applyBottomInset(bottomNav);

        bottomNav.setOnItemSelectedListener(item -> {
            int id = item.getItemId();
            if (id == currentTabId && getSupportFragmentManager().findFragmentById(R.id.fragmentContainer) != null) {
                return true;
            }
            currentTabId = id;
            switchFragment(id);
            return true;
        });

        if (savedInstanceState == null) {
            switchFragment(R.id.nav_explore);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        ForceUpdateManager.setCurrentActivity(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        checkMandatoryUpdate();
    }

    private void switchFragment(int tabId) {
        Fragment fragment;
        if (tabId == R.id.nav_exams) {
            fragment = new ExamsFragment();
        } else if (tabId == R.id.nav_vault) {
            fragment = new VaultFragment();
        } else if (tabId == R.id.nav_profile) {
            fragment = new ProfileFragment();
        } else {
            fragment = new HomeFragment();
        }

        getSupportFragmentManager()
                .beginTransaction()
                .replace(R.id.fragmentContainer, fragment)
                .commit();
    }

    private void checkMandatoryUpdate() {
        ApiClient.get("/app/version", Models.AppVersionResponse.class, new ApiClient.Callback<Models.AppVersionResponse>() {
            @Override
            public void onSuccess(Models.AppVersionResponse data) {
                if (data != null && ForceUpdateManager.isUpdateRequired(data.release)) {
                    ForceUpdateManager.showUnclosableDialog(MainActivity.this, data.release);
                }
            }

            @Override
            public void onError(String message, int statusCode) {
            }
        });
    }
}
