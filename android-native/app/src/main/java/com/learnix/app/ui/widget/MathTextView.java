package com.learnix.app.ui.widget;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.util.AttributeSet;
import android.util.TypedValue;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.util.regex.Pattern;

/**
 * Hybrid Native + Offline KaTeX MathTextView.
 * - Plain text (no LaTeX) renders via native TextView at 120fps with zero WebView overhead.
 * - Text containing LaTeX ($...$, $$...$$, \(...\), \[...\], or bare commands like \frac, \sqrt)
 *   renders via an inline transparent WebView powered by bundled offline KaTeX assets.
 */
public class MathTextView extends FrameLayout {

    private static final Pattern LATEX_DETECT_PATTERN = Pattern.compile(
            "\\$\\$[\\s\\S]+?\\$\\$"
                    + "|\\\\\\[[\\s\\S]+?\\\\\\]"
                    + "|\\\\\\([\\s\\S]+?\\\\\\)"
                    + "|\\$(?:\\\\.|[^$\\\\])+\\$"
                    + "|\\\\(?:frac|sqrt|sum|int|lim|sin|cos|tan|log|ln|alpha|beta|gamma|delta|theta|lambda|mu|pi|sigma|omega|Delta|Sigma|Omega|times|div|pm|mp|leq|geq|le|ge|neq|ne|approx|equiv|infty|rightarrow|leftarrow|Rightarrow|Leftarrow|vec|bar|hat|overline|underline|cdot|circ|angle|triangle|perp|parallel|subset|subseteq|cup|cap|in|notin|forall|exists|partial|nabla|binom|text|mathrm|mathbf|begin)\\b"
    );

    private TextView nativeTextView;
    private WebView mathWebView;

    private int textColor = Color.parseColor("#0F172A");
    private float textSizeSp = 15f;
    private boolean isBold = false;
    private boolean passThroughTouch = false;

    private String lastSignature = null;

    public MathTextView(@NonNull Context context) {
        super(context);
        init(context);
    }

    public MathTextView(@NonNull Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        init(context);
    }

    public MathTextView(@NonNull Context context, @Nullable AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init(context);
    }

    private void init(Context context) {
        nativeTextView = new TextView(context);
        nativeTextView.setLayoutParams(new LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        nativeTextView.setTextColor(textColor);
        nativeTextView.setTextSize(TypedValue.COMPLEX_UNIT_SP, textSizeSp);
        nativeTextView.setLineSpacing(dp(3), 1.0f);
        addView(nativeTextView);
    }

    public void setTextColorInt(int color) {
        this.textColor = color;
        nativeTextView.setTextColor(color);
    }

    public void setTextSizeSp(float sp) {
        this.textSizeSp = sp;
        nativeTextView.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
    }

    public void setBold(boolean bold) {
        this.isBold = bold;
        nativeTextView.setTypeface(null, bold ? Typeface.BOLD : Typeface.NORMAL);
    }

    public void setPassThroughTouch(boolean passThrough) {
        this.passThroughTouch = passThrough;
    }

    public static boolean containsLatex(@Nullable String text) {
        if (text == null || text.isEmpty()) return false;
        return LATEX_DETECT_PATTERN.matcher(text).find();
    }

    public void setMathText(@Nullable String text) {
        String safeText = text == null ? "" : text;
        String sig = safeText + "|" + textColor + "|" + textSizeSp + "|" + isBold;
        if (sig.equals(lastSignature)) {
            return;
        }
        lastSignature = sig;

        if (!containsLatex(safeText)) {
            nativeTextView.setText(safeText);
            nativeTextView.setVisibility(View.VISIBLE);
            if (mathWebView != null) {
                mathWebView.setVisibility(View.GONE);
            }
            return;
        }

        nativeTextView.setVisibility(View.GONE);
        ensureWebView();
        mathWebView.setVisibility(View.VISIBLE);

        String hexColor = String.format("#%06X", (0xFFFFFF & textColor));
        String html = buildKatexHtml(safeText, hexColor, textSizeSp, isBold);
        mathWebView.loadDataWithBaseURL(
                "file:///android_asset/katex/",
                html,
                "text/html",
                "UTF-8",
                null
        );
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void ensureWebView() {
        if (mathWebView != null) return;
        mathWebView = new WebView(getContext()) {
            @Override
            public boolean onTouchEvent(MotionEvent event) {
                if (passThroughTouch) {
                    return false;
                }
                return super.onTouchEvent(event);
            }
        };
        mathWebView.setLayoutParams(new LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        mathWebView.setBackgroundColor(Color.TRANSPARENT);
        mathWebView.setVerticalScrollBarEnabled(false);
        mathWebView.setHorizontalScrollBarEnabled(false);
        mathWebView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        mathWebView.setFocusable(false);
        mathWebView.setFocusableInTouchMode(false);
        mathWebView.setLongClickable(false);
        mathWebView.setHapticFeedbackEnabled(false);

        WebSettings s = mathWebView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setLoadWithOverviewMode(false);
        s.setUseWideViewPort(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);

        addView(mathWebView);
    }

    @Override
    public boolean onInterceptTouchEvent(MotionEvent ev) {
        return passThroughTouch || super.onInterceptTouchEvent(ev);
    }

    private static String escapeJsString(String s) {
        StringBuilder sb = new StringBuilder(s.length() + 16);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '\\': sb.append("\\\\"); break;
                case '"': sb.append("\\\""); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                case '<': sb.append("\\u003C"); break;
                case '>': sb.append("\\u003E"); break;
                case '\u2028': sb.append("\\u2028"); break;
                case '\u2029': sb.append("\\u2029"); break;
                default: sb.append(c);
            }
        }
        return sb.toString();
    }

    private static String buildKatexHtml(String rawText, String hexColor, float sizeSp, boolean bold) {
        String escaped = escapeJsString(rawText);
        String weight = bold ? "700" : "500";
        return "<!DOCTYPE html><html><head><meta charset=\"utf-8\"/>"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no\"/>"
                + "<link rel=\"stylesheet\" href=\"katex.min.css\"/>"
                + "<style>"
                + "html,body{margin:0;padding:0;background:transparent;color:" + hexColor + ";"
                + "font-family:-apple-system,Roboto,'Noto Sans Bengali',sans-serif;"
                + "font-size:" + sizeSp + "px;font-weight:" + weight + ";line-height:1.55;"
                + "word-wrap:break-word;overflow-wrap:break-word;}"
                + ".katex{font-size:1.06em;}"
                + ".katex-display{margin:6px 0;overflow-x:auto;overflow-y:hidden;text-align:left;}"
                + "#out{white-space:pre-wrap;}"
                + "</style></head><body><div id=\"out\"></div>"
                + "<script src=\"katex.min.js\"></script>"
                + "<script>"
                + "(function(){"
                + "var input=\"" + escaped + "\";"
                + "var out=document.getElementById('out');"
                + "var rx=/(\\$\\$[\\s\\S]+?\\$\\$|\\\\\\[[\\s\\S]+?\\\\\\]|\\\\\\([\\s\\S]+?\\\\\\)|\\$(?:\\\\.|[^$\\\\])+\\$)/g;"
                + "var bareRx=/\\\\(?:frac|sqrt|sum|int|lim|sin|cos|tan|log|ln|alpha|beta|gamma|delta|theta|lambda|mu|pi|sigma|omega|Delta|Sigma|Omega|times|div|pm|mp|leq|geq|le|ge|neq|ne|approx|equiv|infty|rightarrow|leftarrow|Rightarrow|Leftarrow|vec|bar|hat|overline|underline|cdot|circ|angle|triangle|perp|parallel|subset|subseteq|cup|cap|in|notin|forall|exists|partial|nabla|binom|text|mathrm|mathbf|begin)\\b/;"
                + "function escHtml(t){return t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}"
                + "function renderMath(expr,disp){try{return katex.renderToString(expr,{displayMode:disp,throwOnError:false,strict:false,trust:false});}catch(e){return escHtml(expr);}}"
                + "var html='',last=0,m,found=false;"
                + "while((m=rx.exec(input))!==null){"
                + "found=true;"
                + "if(m.index>last) html+=escHtml(input.slice(last,m.index));"
                + "var raw=m[0];"
                + "if(raw.slice(0,2)==='$$'&&raw.slice(-2)==='$$') html+=renderMath(raw.slice(2,-2).trim(),true);"
                + "else if(raw.slice(0,2)==='\\\\['&&raw.slice(-2)==='\\\\]') html+=renderMath(raw.slice(2,-2).trim(),true);"
                + "else if(raw.slice(0,2)==='\\\\('&&raw.slice(-2)==='\\\\)') html+=renderMath(raw.slice(2,-2).trim(),false);"
                + "else if(raw[0]==='$'&&raw[raw.length-1]==='$') html+=renderMath(raw.slice(1,-1).trim(),false);"
                + "else html+=escHtml(raw);"
                + "last=m.index+raw.length;"
                + "}"
                + "if(last<input.length){"
                + "var tail=input.slice(last);"
                + "if(!found&&bareRx.test(tail)&&!/[\\u0980-\\u09FF]/.test(tail)) html+=renderMath(tail.trim(),false);"
                + "else html+=escHtml(tail);"
                + "}"
                + "out.innerHTML=html;"
                + "})();"
                + "</script></body></html>";
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
