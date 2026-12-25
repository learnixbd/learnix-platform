import { useCallback, useEffect, useState } from 'react';

export type SoundPreset = 'New' | 'Classic' | 'Soft' | 'Off';

export interface LearnixSoundPrefs {
  enabled: boolean;
  correctSound: SoundPreset;
  wrongSound: SoundPreset;
}

const STORAGE_KEY = 'learnix_sound_prefs_v1';
const EVENT_NAME = 'learnix:sound-prefs-changed';

const DEFAULT_PREFS: LearnixSoundPrefs = {
  enabled: true,
  correctSound: 'New',
  wrongSound: 'New',
};

export function getSoundPrefs(): LearnixSoundPrefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    const validPreset = (v: unknown): SoundPreset =>
      v === 'New' || v === 'Classic' || v === 'Soft' || v === 'Off' ? v : 'New';
    return {
      enabled: typeof parsed?.enabled === 'boolean' ? parsed.enabled : true,
      correctSound: validPreset(parsed?.correctSound),
      wrongSound: validPreset(parsed?.wrongSound),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveSoundPrefs(next: Partial<LearnixSoundPrefs>): LearnixSoundPrefs {
  const merged: LearnixSoundPrefs = {
    ...getSoundPrefs(),
    ...next,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: merged }));
    } catch {
      // ignore storage quota errors
    }
  }
  return merged;
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType,
  peakGain: number
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playCorrectSound(overridePreset?: SoundPreset): void {
  const prefs = getSoundPrefs();
  if (!overridePreset && !prefs.enabled) return;
  const preset = overridePreset ?? prefs.correctSound;
  if (preset === 'Off') return;

  const ctx = getAudioContext();
  if (!ctx) return;

  if (preset === 'New') {
    scheduleTone(ctx, 587.33, 0, 0.14, 'sine', 0.16);
    scheduleTone(ctx, 880.0, 0.075, 0.22, 'sine', 0.18);
  } else if (preset === 'Classic') {
    scheduleTone(ctx, 523.25, 0, 0.11, 'triangle', 0.15);
    scheduleTone(ctx, 659.25, 0.07, 0.11, 'triangle', 0.15);
    scheduleTone(ctx, 783.99, 0.14, 0.2, 'triangle', 0.17);
  } else if (preset === 'Soft') {
    scheduleTone(ctx, 659.25, 0, 0.18, 'sine', 0.11);
  }
}

export function playWrongSound(overridePreset?: SoundPreset): void {
  const prefs = getSoundPrefs();
  if (!overridePreset && !prefs.enabled) return;
  const preset = overridePreset ?? prefs.wrongSound;
  if (preset === 'Off') return;

  const ctx = getAudioContext();
  if (!ctx) return;

  if (preset === 'New') {
    scheduleTone(ctx, 329.63, 0, 0.13, 'triangle', 0.15);
    scheduleTone(ctx, 246.94, 0.09, 0.22, 'triangle', 0.16);
  } else if (preset === 'Classic') {
    scheduleTone(ctx, 293.66, 0, 0.14, 'sawtooth', 0.08);
    scheduleTone(ctx, 207.65, 0.11, 0.22, 'sawtooth', 0.09);
  } else if (preset === 'Soft') {
    scheduleTone(ctx, 261.63, 0, 0.17, 'sine', 0.11);
  }
}

export function useLearnixSoundPrefs(): [
  LearnixSoundPrefs,
  (patch: Partial<LearnixSoundPrefs>) => void
] {
  const [prefs, setPrefs] = useState<LearnixSoundPrefs>(() => getSoundPrefs());

  useEffect(() => {
    const handler = () => setPrefs(getSoundPrefs());
    window.addEventListener(EVENT_NAME, handler);
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener(EVENT_NAME, handler);
      window.removeEventListener('storage', handler);
    };
  }, []);

  const update = useCallback((patch: Partial<LearnixSoundPrefs>) => {
    const next = saveSoundPrefs(patch);
    setPrefs(next);
  }, []);

  return [prefs, update];
}
