package com.learnix.app.ui;

import android.animation.AnimatorSet;
import android.animation.ObjectAnimator;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.animation.OvershootInterpolator;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;

public class SplashActivity extends AppCompatActivity {
    private boolean navigated = false;
    private boolean updateBlocked = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        setContentView(R.layout.activity_splash);
        UiInsets.applyAllSystemBarInsets(findViewById(R.id.splashRoot));

        View glow = findViewById(R.id.splashGlow);
        View logoGroup = findViewById(R.id.splashLogoGroup);
        TextView tvStatus = findViewById(R.id.splashStatus);

        logoGroup.setScaleX(0.75f);
        logoGroup.setScaleY(0.75f);

        AnimatorSet set = new AnimatorSet();
        set.playTogether(
                ObjectAnimator.ofFloat(logoGroup, View.ALPHA, 0f, 1f),
                ObjectAnimator.ofFloat(logoGroup, View.SCALE_X, 0.75f, 1f),
                ObjectAnimator.ofFloat(logoGroup, View.SCALE_Y, 0.75f, 1f),
                ObjectAnimator.ofFloat(glow, View.ALPHA, 0f, 0.95f)
        );
        set.setDuration(750);
        set.setInterpolator(new OvershootInterpolator(1.1f));
        set.start();

        // Check mandatory APK update before entering the app
        ApiClient.get("/app/version", Models.AppVersionResponse.class, new ApiClient.Callback<Models.AppVersionResponse>() {
            @Override
            public void onSuccess(Models.AppVersionResponse data) {
                if (data != null && ForceUpdateManager.isUpdateRequired(data.release)) {
                    updateBlocked = true;
                    tvStatus.setText("Update available");
                    ForceUpdateManager.showUnclosableDialog(SplashActivity.this, data.release);
                    return;
                }
                proceedToMainDelayed();
            }

            @Override
            public void onError(String message, int statusCode) {
                if (statusCode == 426) {
                    updateBlocked = true;
                    return;
                }
                proceedToMainDelayed();
            }
        });

        // Safety fallback so splash never stalls on slow network
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            if (!navigated && !updateBlocked) {
                goMain();
            }
        }, 2800);
    }

    private void proceedToMainDelayed() {
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            if (!navigated && !updateBlocked) {
                goMain();
            }
        }, 900);
    }

    private void goMain() {
        if (navigated || isFinishing()) return;
        navigated = true;
        Intent next;
        if (ApiClient.isLoggedIn()) {
            next = new Intent(this, MainActivity.class);
        } else {
            next = new Intent(this, com.learnix.app.ui.auth.AuthActivity.class);
            next.putExtra(com.learnix.app.ui.auth.AuthActivity.EXTRA_FORCE_GATE, true);
        }
        startActivity(next);
        overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out);
        finish();
    }
}
