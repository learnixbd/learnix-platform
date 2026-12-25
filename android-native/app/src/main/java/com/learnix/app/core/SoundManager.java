package com.learnix.app.core;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Manages Learnix App Settings (Language, Sound On/Off, Correct & Wrong Answer Sound Presets)
 * and synthesizes clean harmonic UI tones via PCM AudioTrack without relying on system ringtones.
 */
public final class SoundManager {
    private static final String PREFS = "learnix_app_settings_v1";
    private static final String KEY_LANGUAGE = "app_language"; // "bn" | "en"
    private static final String KEY_SOUND_ENABLED = "sound_enabled";
    private static final String KEY_CORRECT_PRESET = "correct_sound_preset";
    private static final String KEY_WRONG_PRESET = "wrong_sound_preset";

    public static final String[] PRESETS = {"New", "Classic", "Soft", "Off"};

    private static final ExecutorService AUDIO_EXEC = Executors.newSingleThreadExecutor();

    private SoundManager() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static String getLanguage(Context ctx) {
        String val = prefs(ctx).getString(KEY_LANGUAGE, "bn");
        return "en".equalsIgnoreCase(val) ? "en" : "bn";
    }

    public static void setLanguage(Context ctx, String lang) {
        prefs(ctx).edit().putString(KEY_LANGUAGE, "en".equalsIgnoreCase(lang) ? "en" : "bn").apply();
    }

    public static boolean isSoundEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_SOUND_ENABLED, true);
    }

    public static void setSoundEnabled(Context ctx, boolean enabled) {
        prefs(ctx).edit().putBoolean(KEY_SOUND_ENABLED, enabled).apply();
    }

    public static String getCorrectPreset(Context ctx) {
        return sanitizePreset(prefs(ctx).getString(KEY_CORRECT_PRESET, "New"));
    }

    public static void setCorrectPreset(Context ctx, String preset) {
        prefs(ctx).edit().putString(KEY_CORRECT_PRESET, sanitizePreset(preset)).apply();
    }

    public static String getWrongPreset(Context ctx) {
        return sanitizePreset(prefs(ctx).getString(KEY_WRONG_PRESET, "New"));
    }

    public static void setWrongPreset(Context ctx, String preset) {
        prefs(ctx).edit().putString(KEY_WRONG_PRESET, sanitizePreset(preset)).apply();
    }

    private static String sanitizePreset(String p) {
        if ("Classic".equalsIgnoreCase(p)) return "Classic";
        if ("Soft".equalsIgnoreCase(p)) return "Soft";
        if ("Off".equalsIgnoreCase(p)) return "Off";
        return "New";
    }

    public static void playCorrect(Context ctx) {
        if (!isSoundEnabled(ctx)) return;
        playCorrectPreview(getCorrectPreset(ctx));
    }

    public static void playWrong(Context ctx) {
        if (!isSoundEnabled(ctx)) return;
        playWrongPreview(getWrongPreset(ctx));
    }

    public static void playSoftTap(Context ctx) {
        if (!isSoundEnabled(ctx)) return;
        playCorrectPreview("Soft");
    }

    public static void playCorrectPreview(String preset) {
        final String p = sanitizePreset(preset);
        if ("Off".equals(p)) return;
        AUDIO_EXEC.execute(() -> {
            if ("New".equals(p)) {
                playDualTone(587.33, 880.0, 95, 160, 0.28);
            } else if ("Classic".equals(p)) {
                playTripleTone(523.25, 659.25, 783.99, 75, 0.26);
            } else {
                playSingleTone(659.25, 140, 0.18);
            }
        });
    }

    public static void playWrongPreview(String preset) {
        final String p = sanitizePreset(preset);
        if ("Off".equals(p)) return;
        AUDIO_EXEC.execute(() -> {
            if ("New".equals(p)) {
                playDualTone(329.63, 246.94, 105, 175, 0.26);
            } else if ("Classic".equals(p)) {
                playDualTone(293.66, 207.65, 115, 185, 0.26);
            } else {
                playSingleTone(261.63, 145, 0.18);
            }
        });
    }

    private static void playSingleTone(double freq, int durMs, double amp) {
        int sr = 22050;
        int totalSamples = (sr * durMs) / 1000;
        short[] pcm = new short[totalSamples];
        fillSineEnvelope(pcm, 0, totalSamples, sr, freq, amp);
        writeStaticTrack(pcm, sr);
    }

    private static void playDualTone(double f1, double f2, int dur1Ms, int dur2Ms, double amp) {
        int sr = 22050;
        int n1 = (sr * dur1Ms) / 1000;
        int n2 = (sr * dur2Ms) / 1000;
        short[] pcm = new short[n1 + n2];
        fillSineEnvelope(pcm, 0, n1, sr, f1, amp);
        fillSineEnvelope(pcm, n1, n2, sr, f2, amp);
        writeStaticTrack(pcm, sr);
    }

    private static void playTripleTone(double f1, double f2, double f3, int stepMs, double amp) {
        int sr = 22050;
        int n = (sr * stepMs) / 1000;
        int nLast = (sr * (stepMs + 70)) / 1000;
        short[] pcm = new short[n + n + nLast];
        fillSineEnvelope(pcm, 0, n, sr, f1, amp);
        fillSineEnvelope(pcm, n, n, sr, f2, amp);
        fillSineEnvelope(pcm, n * 2, nLast, sr, f3, amp);
        writeStaticTrack(pcm, sr);
    }

    private static void fillSineEnvelope(short[] buf, int offset, int count, int sr, double freq, double peakAmp) {
        int attack = Math.max(1, Math.min(count / 5, (sr * 10) / 1000));
        for (int i = 0; i < count; i++) {
            double env;
            if (i < attack) {
                env = (double) i / attack;
            } else {
                double progress = (double) (i - attack) / Math.max(1, count - attack);
                env = Math.pow(1.0 - progress, 1.8);
            }
            double sample = Math.sin(2.0 * Math.PI * freq * i / sr) * peakAmp * env;
            buf[offset + i] = (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, (int) (sample * 32767)));
        }
    }

    private static void writeStaticTrack(short[] pcm, int sampleRate) {
        AudioTrack track = null;
        try {
            int byteSize = pcm.length * 2;
            track = new AudioTrack.Builder()
                    .setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build())
                    .setAudioFormat(new AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(sampleRate)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build())
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .setBufferSizeInBytes(Math.max(byteSize, 1024))
                    .build();
            track.write(pcm, 0, pcm.length);
            track.play();
            long sleepMs = (pcm.length * 1000L) / sampleRate + 35L;
            Thread.sleep(sleepMs);
        } catch (Throwable ignored) {
        } finally {
            if (track != null) {
                try {
                    track.stop();
                } catch (Throwable ignored) {}
                try {
                    track.release();
                } catch (Throwable ignored) {}
            }
        }
    }
}
