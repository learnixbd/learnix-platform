package com.learnix.app.ui.player;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.pdf.PdfRenderer;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;

/**
 * Built-in Protected PDF / DOCX / Slide Reader for Learnix Native Android.
 * - Enforces FLAG_SECURE (blocks screenshots & screen recording)
 * - Unseals authenticated LXDOC1 binary envelopes in RAM
 * - Renders PDF via native android.graphics.pdf.PdfRenderer (zero external PDF app / zero download button)
 * - Renders DOCX via network-isolated, copy-locked A4 sheet viewer
 * - Overlays diagonal student identity watermark
 */
public class SecureDocumentViewerActivity extends AppCompatActivity {
    public static final String EXTRA_ENDPOINT = "endpoint";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_SUBTITLE = "subtitle";
    public static final String EXTRA_DOC_FORMAT = "docFormat";

    private String endpoint;
    private String docTitle;
    private String docSubtitle;
    private String hintFormat;

    private boolean paperDarkMode = false;
    private float zoomScale = 1.0f;
    private String currentFormat = "PDF";
    private String unmaskedDocxHtml = null;
    private Bitmap unmaskedImageBitmap = null;

    private File ephemeralPdfFile = null;
    private ParcelFileDescriptor pdfPfd = null;
    private PdfRenderer pdfRenderer = null;
    private final Object pdfLock = new Object();

    private LinearLayout rootLayout;
    private TextView tvHeaderTitle;
    private TextView tvHeaderSub;
    private TextView tvZoomLabel;
    private TextView tvPageBadge;
    private TextView btnPaperThemeToggle;
    private ProgressBar loader;
    private LinearLayout errorBox;
    private TextView tvErrorMsg;
    private FrameLayout contentStage;
    private RecyclerView pdfRecycler;
    private PdfPageAdapter pdfAdapter;
    private WebView docxWebView;

    public static void open(
            Context context,
            String endpoint,
            String title,
            String subtitle,
            String docFormat
    ) {
        Intent i = new Intent(context, SecureDocumentViewerActivity.class);
        i.putExtra(EXTRA_ENDPOINT, endpoint);
        i.putExtra(EXTRA_TITLE, title != null ? title : "Class Material");
        i.putExtra(EXTRA_SUBTITLE, subtitle != null ? subtitle : "Protected Reader");
        i.putExtra(EXTRA_DOC_FORMAT, docFormat != null ? docFormat : "PDF");
        context.startActivity(i);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        paperDarkMode = ThemeManager.isDarkMode(this);

        endpoint = getIntent().getStringExtra(EXTRA_ENDPOINT);
        docTitle = getIntent().getStringExtra(EXTRA_TITLE);
        docSubtitle = getIntent().getStringExtra(EXTRA_SUBTITLE);
        hintFormat = getIntent().getStringExtra(EXTRA_DOC_FORMAT);

        if (endpoint == null || endpoint.trim().isEmpty()) {
            finish();
            return;
        }
        if (docTitle == null || docTitle.trim().isEmpty()) docTitle = "Protected Lecture Material";
        if (docSubtitle == null || docSubtitle.trim().isEmpty()) docSubtitle = "Learnix Secure Reader";

        buildUi();
        fetchAndOpenDocument();
    }

    private void buildUi() {
        rootLayout = new LinearLayout(this);
        rootLayout.setOrientation(LinearLayout.VERTICAL);
        rootLayout.setBackgroundColor(Color.parseColor(paperDarkMode ? "#070B14" : "#EEF2F6"));

        // Top Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(ContextCompat.getColor(this, R.color.bg_navy));
        topBar.setPadding(dp(12), dp(10), dp(12), dp(10));
        UiInsets.applyTopInset(topBar);

        ImageButton btnBack = new ImageButton(this);
        btnBack.setLayoutParams(new LinearLayout.LayoutParams(dp(38), dp(38)));
        btnBack.setBackgroundResource(R.drawable.bg_input_field);
        btnBack.setPadding(dp(8), dp(8), dp(8), dp(8));
        btnBack.setImageResource(R.drawable.ic_back);
        btnBack.setOnClickListener(v -> finish());
        topBar.addView(btnBack);

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams tcLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        tcLp.setMarginStart(dp(11));
        tcLp.setMarginEnd(dp(8));
        titleCol.setLayoutParams(tcLp);

        tvHeaderTitle = new TextView(this);
        tvHeaderTitle.setText(docTitle);
        tvHeaderTitle.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvHeaderTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        tvHeaderTitle.setTypeface(Typeface.DEFAULT_BOLD);
        tvHeaderTitle.setMaxLines(1);
        tvHeaderTitle.setEllipsize(TextUtils.TruncateAt.END);
        titleCol.addView(tvHeaderTitle);

        tvHeaderSub = new TextView(this);
        tvHeaderSub.setText(docSubtitle + " · No Download");
        tvHeaderSub.setTextColor(Color.parseColor("#1570EF"));
        tvHeaderSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        tvHeaderSub.setTypeface(Typeface.DEFAULT_BOLD);
        tvHeaderSub.setMaxLines(1);
        tvHeaderSub.setEllipsize(TextUtils.TruncateAt.END);
        titleCol.addView(tvHeaderSub);
        topBar.addView(titleCol);

        btnPaperThemeToggle = makePillButton(paperDarkMode ? "Paper" : "Night", v -> {
            paperDarkMode = !paperDarkMode;
            btnPaperThemeToggle.setText(paperDarkMode ? "Paper" : "Night");
            rootLayout.setBackgroundColor(Color.parseColor(paperDarkMode ? "#070B14" : "#EEF2F6"));
            if ("DOCX".equalsIgnoreCase(currentFormat) && unmaskedDocxHtml != null) {
                renderDocxHtml(unmaskedDocxHtml);
            } else if (pdfAdapter != null) {
                pdfAdapter.notifyDataSetChanged();
            }
        });
        topBar.addView(btnPaperThemeToggle);

        rootLayout.addView(topBar);

        // Toolbar Strip: Page Count + Zoom Controls (- | 100% | +)
        LinearLayout controlStrip = new LinearLayout(this);
        controlStrip.setOrientation(LinearLayout.HORIZONTAL);
        controlStrip.setGravity(Gravity.CENTER_VERTICAL);
        controlStrip.setBackgroundColor(ContextCompat.getColor(this, R.color.bg_surface));
        controlStrip.setPadding(dp(14), dp(7), dp(14), dp(7));

        tvPageBadge = new TextView(this);
        tvPageBadge.setText("Protected Reader");
        tvPageBadge.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
        tvPageBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        tvPageBadge.setTypeface(Typeface.DEFAULT_BOLD);
        tvPageBadge.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        controlStrip.addView(tvPageBadge);

        TextView btnZoomOut = makePillButton("−", v -> adjustZoom(-0.20f));
        controlStrip.addView(btnZoomOut);

        tvZoomLabel = new TextView(this);
        tvZoomLabel.setText("100%");
        tvZoomLabel.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvZoomLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        tvZoomLabel.setTypeface(Typeface.DEFAULT_BOLD);
        tvZoomLabel.setPadding(dp(10), 0, dp(10), 0);
        controlStrip.addView(tvZoomLabel);

        TextView btnZoomIn = makePillButton("+", v -> adjustZoom(0.20f));
        controlStrip.addView(btnZoomIn);

        rootLayout.addView(controlStrip);

        View divider = new View(this);
        divider.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(1)));
        divider.setBackgroundColor(ContextCompat.getColor(this, R.color.bg_card_stroke));
        rootLayout.addView(divider);

        // Main Stage
        FrameLayout stageWrapper = new FrameLayout(this);
        stageWrapper.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        UiInsets.applyBottomInset(stageWrapper);

        contentStage = new FrameLayout(this);
        contentStage.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        stageWrapper.addView(contentStage);

        // Non-interactive diagonal watermark overlay
        WatermarkOverlayView watermarkView = new WatermarkOverlayView(this, buildWatermarkLabel());
        watermarkView.setClickable(false);
        watermarkView.setFocusable(false);
        stageWrapper.addView(watermarkView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        loader = new ProgressBar(this);
        FrameLayout.LayoutParams loaderLp = new FrameLayout.LayoutParams(
                dp(40), dp(40), Gravity.CENTER);
        loader.setLayoutParams(loaderLp);
        stageWrapper.addView(loader);

        errorBox = new LinearLayout(this);
        errorBox.setOrientation(LinearLayout.VERTICAL);
        errorBox.setGravity(Gravity.CENTER);
        errorBox.setPadding(dp(28), dp(28), dp(28), dp(28));
        errorBox.setVisibility(View.GONE);

        tvErrorMsg = new TextView(this);
        tvErrorMsg.setGravity(Gravity.CENTER);
        tvErrorMsg.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvErrorMsg.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        errorBox.addView(tvErrorMsg);

        TextView btnRetry = makePillButton("Try Again", v -> fetchAndOpenDocument());
        LinearLayout.LayoutParams rtLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(38));
        rtLp.topMargin = dp(14);
        btnRetry.setLayoutParams(rtLp);
        errorBox.addView(btnRetry);

        stageWrapper.addView(errorBox, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        rootLayout.addView(stageWrapper);
        setContentView(rootLayout);
    }

    private TextView makePillButton(String text, View.OnClickListener listener) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setGravity(Gravity.CENTER);
        tv.setPadding(dp(12), dp(6), dp(12), dp(6));
        tv.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(10));
        bg.setColor(ContextCompat.getColor(this, R.color.bg_surface_elevated));
        bg.setStroke(dp(1), ContextCompat.getColor(this, R.color.bg_card_stroke));
        tv.setBackground(bg);
        tv.setOnClickListener(listener);
        return tv;
    }

    private void adjustZoom(float delta) {
        zoomScale = Math.max(0.75f, Math.min(2.20f, zoomScale + delta));
        int pct = Math.round(zoomScale * 100f);
        tvZoomLabel.setText(pct + "%");
        if ("DOCX".equalsIgnoreCase(currentFormat) && docxWebView != null) {
            docxWebView.getSettings().setTextZoom(pct);
        } else if (pdfAdapter != null) {
            pdfAdapter.notifyDataSetChanged();
        } else if ("IMAGE".equalsIgnoreCase(currentFormat) && unmaskedImageBitmap != null) {
            renderProtectedImage(unmaskedImageBitmap);
        }
    }

    private String buildWatermarkLabel() {
        Models.User u = ApiClient.getCachedUser();
        if (u != null) {
            String who = (u.email != null && !u.email.isEmpty())
                    ? u.email
                    : (u.fullName != null ? u.fullName : "Student");
            return "LEARNIX PROTECTED · " + who;
        }
        return "LEARNIX PROTECTED READER";
    }

    private void fetchAndOpenDocument() {
        loader.setVisibility(View.VISIBLE);
        errorBox.setVisibility(View.GONE);
        contentStage.removeAllViews();

        ApiClient.getBytes(endpoint, new ApiClient.Callback<byte[]>() {
            @Override
            public void onSuccess(byte[] data) {
                ApiClient.runBackground(() -> processDocumentBytes(data));
            }

            @Override
            public void onError(String message, int statusCode) {
                loader.setVisibility(View.GONE);
                tvErrorMsg.setText(message != null ? message : "Unable to load protected document.");
                errorBox.setVisibility(View.VISIBLE);
            }
        });
    }

    private void processDocumentBytes(byte[] envelope) {
        try {
            if (envelope == null || envelope.length < 16) {
                throw new IllegalStateException("Document payload is empty.");
            }

            String format = hintFormat != null ? hintFormat.toUpperCase(Locale.US) : "PDF";
            String resolvedTitle = docTitle;
            byte[] rawPayload;

            // Check LXDOC1 magic header: 0x4C 0x58 0x44 0x4F 0x43 0x31
            boolean isLxDoc1 = envelope.length > 26
                    && envelope[0] == 'L'
                    && envelope[1] == 'X'
                    && envelope[2] == 'D'
                    && envelope[3] == 'O'
                    && envelope[4] == 'C'
                    && envelope[5] == '1';

            if (isLxDoc1) {
                byte[] seed = new byte[16];
                System.arraycopy(envelope, 6, seed, 0, 16);

                int metaLen = ((envelope[22] & 0xFF) << 24)
                        | ((envelope[23] & 0xFF) << 16)
                        | ((envelope[24] & 0xFF) << 8)
                        | (envelope[25] & 0xFF);
                if (metaLen < 2 || 26 + metaLen > envelope.length) {
                    throw new IllegalStateException("Corrupted LXDOC1 envelope header.");
                }

                int[] maskTable = new int[256];
                for (int i = 0; i < 256; i++) {
                    maskTable[i] = ((seed[i & 15] & 0xFF) * 131 + i * 17 + 0x5A) & 0xFF;
                }

                int bodyLen = envelope.length - 26;
                byte[] unmaskedBody = new byte[bodyLen];
                for (int i = 0; i < bodyLen; i++) {
                    unmaskedBody[i] = (byte) ((envelope[26 + i] & 0xFF) ^ maskTable[i & 255]);
                }

                String metaJson = new String(unmaskedBody, 0, metaLen, StandardCharsets.UTF_8);
                try {
                    JsonObject meta = JsonParser.parseString(metaJson).getAsJsonObject();
                    if (meta.has("kind") && !meta.get("kind").isJsonNull()) {
                        format = meta.get("kind").getAsString().toUpperCase(Locale.US);
                    } else if (meta.has("format") && !meta.get("format").isJsonNull()) {
                        format = meta.get("format").getAsString().toUpperCase(Locale.US);
                    }
                    if (meta.has("title") && !meta.get("title").isJsonNull()) {
                        String t = meta.get("title").getAsString().trim();
                        if (!t.isEmpty()) resolvedTitle = t;
                    }
                } catch (Exception ignored) {
                }

                int payloadLen = bodyLen - metaLen;
                rawPayload = new byte[payloadLen];
                System.arraycopy(unmaskedBody, metaLen, rawPayload, 0, payloadLen);
            } else {
                rawPayload = envelope;
                if (rawPayload.length >= 4
                        && rawPayload[0] == '%'
                        && rawPayload[1] == 'P'
                        && rawPayload[2] == 'D'
                        && rawPayload[3] == 'F') {
                    format = "PDF";
                }
            }

            final String finalFormat = format;
            final String finalTitle = resolvedTitle;

            if ("DOCX".equalsIgnoreCase(finalFormat)) {
                final String htmlBody = new String(rawPayload, StandardCharsets.UTF_8);
                ApiClient.runMain(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    currentFormat = "DOCX";
                    unmaskedDocxHtml = htmlBody;
                    tvHeaderTitle.setText(finalTitle);
                    tvHeaderSub.setText("Protected DOCX Reader · No Download");
                    tvPageBadge.setText("DOCX Lecture Sheet");
                    loader.setVisibility(View.GONE);
                    renderDocxHtml(htmlBody);
                });
                return;
            }

            if ("IMAGE".equalsIgnoreCase(finalFormat)) {
                final Bitmap bmp = BitmapFactory.decodeByteArray(rawPayload, 0, rawPayload.length);
                if (bmp == null) {
                    throw new IllegalStateException("Unable to decode slide image.");
                }
                ApiClient.runMain(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    currentFormat = "IMAGE";
                    unmaskedImageBitmap = bmp;
                    tvHeaderTitle.setText(finalTitle);
                    tvHeaderSub.setText("Protected Slide · No Download");
                    tvPageBadge.setText("1 Slide");
                    loader.setVisibility(View.GONE);
                    renderProtectedImage(bmp);
                });
                return;
            }

            // Default: Native PdfRenderer
            closePdfQuietly();
            File privCache = new File(getCacheDir(), ".lx_sdoc_" + UUID.randomUUID() + ".tmp");
            try (FileOutputStream fos = new FileOutputStream(privCache)) {
                fos.write(rawPayload);
                fos.flush();
            }
            ParcelFileDescriptor pfd = ParcelFileDescriptor.open(privCache, ParcelFileDescriptor.MODE_READ_ONLY);
            PdfRenderer renderer = new PdfRenderer(pfd);
            final int totalPages = renderer.getPageCount();

            synchronized (pdfLock) {
                ephemeralPdfFile = privCache;
                pdfPfd = pfd;
                pdfRenderer = renderer;
            }

            ApiClient.runMain(() -> {
                if (isFinishing() || isDestroyed()) return;
                currentFormat = "PDF";
                tvHeaderTitle.setText(finalTitle);
                tvHeaderSub.setText("Protected PDF Reader · No Download");
                tvPageBadge.setText(totalPages == 1 ? "1 Page" : ("Page 1 of " + totalPages));
                loader.setVisibility(View.GONE);
                mountPdfRecycler(totalPages);
            });
        } catch (Exception e) {
            ApiClient.runMain(() -> {
                if (isFinishing() || isDestroyed()) return;
                loader.setVisibility(View.GONE);
                tvErrorMsg.setText(e.getMessage() != null ? e.getMessage() : "Failed to render protected document.");
                errorBox.setVisibility(View.VISIBLE);
            });
        }
    }

    private void mountPdfRecycler(int totalPages) {
        contentStage.removeAllViews();
        pdfRecycler = new RecyclerView(this);
        pdfRecycler.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        pdfRecycler.setClipToPadding(false);
        pdfRecycler.setPadding(dp(10), dp(10), dp(10), dp(24));
        LinearLayoutManager lm = new LinearLayoutManager(this, LinearLayoutManager.VERTICAL, false);
        pdfRecycler.setLayoutManager(lm);

        pdfAdapter = new PdfPageAdapter(totalPages);
        pdfRecycler.setAdapter(pdfAdapter);
        pdfRecycler.addOnScrollListener(new RecyclerView.OnScrollListener() {
            @Override
            public void onScrolled(@NonNull RecyclerView rv, int dx, int dy) {
                int pos = lm.findFirstVisibleItemPosition();
                if (pos >= 0) {
                    tvPageBadge.setText("Page " + (pos + 1) + " of " + totalPages);
                }
            }
        });
        contentStage.addView(pdfRecycler);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void renderDocxHtml(String innerHtml) {
        contentStage.removeAllViews();
        docxWebView = new WebView(this);
        docxWebView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings ws = docxWebView.getSettings();
        ws.setJavaScriptEnabled(false);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setBlockNetworkLoads(true);
        ws.setSupportZoom(true);
        ws.setBuiltInZoomControls(true);
        ws.setDisplayZoomControls(false);
        ws.setTextZoom(Math.round(zoomScale * 100f));

        docxWebView.setLongClickable(false);
        docxWebView.setHapticFeedbackEnabled(false);
        docxWebView.setOnLongClickListener(v -> true);

        String bgOuter = paperDarkMode ? "#070B14" : "#EEF2F6";
        String bgSheet = paperDarkMode ? "#0F172A" : "#FFFFFF";
        String textMain = paperDarkMode ? "#E2E8F0" : "#0F172A";
        String borderCol = paperDarkMode ? "#1E293B" : "#CBD5E1";
        String headCol = paperDarkMode ? "#F8FAFC" : "#0B1324";

        String fullDoc = "<!DOCTYPE html><html><head><meta charset='utf-8'/>"
                + "<meta name='viewport' content='width=device-width,initial-scale=1.0,maximum-scale=3.0'/>"
                + "<style>"
                + "*{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;box-sizing:border-box;}"
                + "body{margin:0;padding:12px;background:" + bgOuter + ";color:" + textMain
                + ";font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Noto Sans Bengali',sans-serif;"
                + "line-height:1.72;font-size:15px;}"
                + ".sheet{background:" + bgSheet + ";border:1px solid " + borderCol
                + ";border-radius:14px;padding:20px 18px;box-shadow:0 8px 26px rgba(0,0,0,0.12);overflow-x:auto;}"
                + "h1,h2,h3,h4{color:" + headCol + ";line-height:1.35;margin-top:1.1em;margin-bottom:0.45em;}"
                + "p{margin:0.55em 0;}"
                + "table{width:100%;border-collapse:collapse;margin:14px 0;font-size:13.5px;}"
                + "th,td{border:1px solid " + borderCol + ";padding:8px 10px;text-align:left;vertical-align:top;}"
                + "img{max-width:100%;height:auto;border-radius:8px;pointer-events:none;}"
                + "a{color:#1570EF;text-decoration:none;pointer-events:none;}"
                + "</style></head><body oncontextmenu='return false;'>"
                + "<div class='sheet'>" + innerHtml + "</div></body></html>";

        docxWebView.setBackgroundColor(Color.parseColor(bgOuter));
        docxWebView.loadDataWithBaseURL("https://learnix.local/", fullDoc, "text/html", "UTF-8", null);
        contentStage.addView(docxWebView);
    }

    private void renderProtectedImage(Bitmap bmp) {
        contentStage.removeAllViews();
        ScrollView sv = new ScrollView(this);
        sv.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        sv.setPadding(dp(12), dp(12), dp(12), dp(24));
        sv.setClipToPadding(false);

        ImageView iv = new ImageView(this);
        int screenW = getResources().getDisplayMetrics().widthPixels - dp(24);
        int targetW = Math.round(screenW * zoomScale);
        int targetH = Math.round(((float) bmp.getHeight() / Math.max(1, bmp.getWidth())) * targetW);
        iv.setLayoutParams(new LinearLayout.LayoutParams(targetW, targetH));
        iv.setScaleType(ImageView.ScaleType.FIT_CENTER);
        iv.setImageBitmap(bmp);
        sv.addView(iv);
        contentStage.addView(sv);
    }

    private final class PdfPageAdapter extends RecyclerView.Adapter<PdfPageViewHolder> {
        private final int pageCount;

        PdfPageAdapter(int pageCount) {
            this.pageCount = pageCount;
        }

        @NonNull
        @Override
        public PdfPageViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            LinearLayout card = new LinearLayout(parent.getContext());
            card.setOrientation(LinearLayout.VERTICAL);
            RecyclerView.LayoutParams lp = new RecyclerView.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = dp(12);
            card.setLayoutParams(lp);
            card.setGravity(Gravity.CENTER_HORIZONTAL);

            ImageView ivPage = new ImageView(parent.getContext());
            ivPage.setAdjustViewBounds(true);
            ivPage.setScaleType(ImageView.ScaleType.FIT_CENTER);
            card.addView(ivPage, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

            TextView tvNum = new TextView(parent.getContext());
            tvNum.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
            tvNum.setPadding(0, dp(4), 0, dp(2));
            tvNum.setGravity(Gravity.CENTER);
            card.addView(tvNum);

            return new PdfPageViewHolder(card, ivPage, tvNum);
        }

        @Override
        public void onBindViewHolder(@NonNull PdfPageViewHolder holder, int position) {
            holder.boundPage = position;
            holder.tvPageNum.setText("Page " + (position + 1) + " / " + pageCount);
            holder.tvPageNum.setTextColor(Color.parseColor(paperDarkMode ? "#94A3B8" : "#64748B"));
            holder.ivPage.setImageBitmap(null);

            final int targetPage = position;
            final float scaleSnapshot = zoomScale;
            final boolean darkSnapshot = paperDarkMode;
            final int availWidth = Math.max(480, getResources().getDisplayMetrics().widthPixels - dp(20));

            ApiClient.runBackground(() -> {
                Bitmap rendered = renderSinglePdfPage(targetPage, availWidth, scaleSnapshot, darkSnapshot);
                if (rendered != null) {
                    ApiClient.runMain(() -> {
                        if (holder.boundPage == targetPage && !isFinishing() && !isDestroyed()) {
                            holder.ivPage.setImageBitmap(rendered);
                        }
                    });
                }
            });
        }

        @Override
        public int getItemCount() {
            return pageCount;
        }
    }

    private static final class PdfPageViewHolder extends RecyclerView.ViewHolder {
        final ImageView ivPage;
        final TextView tvPageNum;
        int boundPage = -1;

        PdfPageViewHolder(@NonNull View itemView, ImageView ivPage, TextView tvPageNum) {
            super(itemView);
            this.ivPage = ivPage;
            this.tvPageNum = tvPageNum;
        }
    }

    private Bitmap renderSinglePdfPage(int pageIndex, int baseWidthPx, float scale, boolean darkPaper) {
        synchronized (pdfLock) {
            if (pdfRenderer == null || pageIndex < 0 || pageIndex >= pdfRenderer.getPageCount()) {
                return null;
            }
            try (PdfRenderer.Page page = pdfRenderer.openPage(pageIndex)) {
                int renderW = Math.min(2600, Math.max(480, Math.round(baseWidthPx * Math.min(1.85f, scale * 1.25f))));
                int renderH = Math.max(1, Math.round(((float) page.getHeight() / Math.max(1, page.getWidth())) * renderW));

                Bitmap bmp = Bitmap.createBitmap(renderW, renderH, Bitmap.Config.ARGB_8888);
                bmp.eraseColor(darkPaper ? Color.parseColor("#F8FAFC") : Color.WHITE);
                page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                return bmp;
            } catch (Throwable ignored) {
                return null;
            }
        }
    }

    private static final class WatermarkOverlayView extends View {
        private final String label;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        WatermarkOverlayView(Context context, String label) {
            super(context);
            this.label = label;
            paint.setColor(Color.argb(26, 100, 116, 139));
            paint.setTextSize(TypedValue.applyDimension(
                    TypedValue.COMPLEX_UNIT_SP, 12f, context.getResources().getDisplayMetrics()));
            paint.setTypeface(Typeface.DEFAULT_BOLD);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;
            canvas.save();
            canvas.rotate(-24f, w / 2f, h / 2f);
            int stepX = Math.max(320, w / 2 + 80);
            int stepY = 240;
            for (int y = -h / 2; y < h * 3 / 2; y += stepY) {
                for (int x = -w / 2; x < w * 3 / 2; x += stepX) {
                    canvas.drawText(label, x, y, paint);
                }
            }
            canvas.restore();
        }
    }

    private void closePdfQuietly() {
        synchronized (pdfLock) {
            if (pdfRenderer != null) {
                try {
                    pdfRenderer.close();
                } catch (Throwable ignored) {
                }
                pdfRenderer = null;
            }
            if (pdfPfd != null) {
                try {
                    pdfPfd.close();
                } catch (Throwable ignored) {
                }
                pdfPfd = null;
            }
            if (ephemeralPdfFile != null && ephemeralPdfFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                ephemeralPdfFile.delete();
                ephemeralPdfFile = null;
            }
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        ForceUpdateManager.setCurrentActivity(this);
    }

    @Override
    protected void onDestroy() {
        if (docxWebView != null) {
            docxWebView.destroy();
            docxWebView = null;
        }
        closePdfQuietly();
        super.onDestroy();
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
