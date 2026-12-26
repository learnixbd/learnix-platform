import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { LearnixLogo, LearnixWordmark } from '../components/LearnixLogo';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { signInWithDeviceGoogle } from '../lib/googleAuth';
import { isNativeMobile } from '../lib/nativeSecurity';

export const AuthPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { login, loginWithGoogle, register } = useAuth();

  const [lang, setLang] = useState<'bn' | 'en'>('bn');
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(
    searchParams.get('mode') === 'register' || searchParams.get('mode') === 'signup'
      ? 'register'
      : 'login'
  );

  useEffect(() => {
    const m = searchParams.get('mode');
    if (m === 'register' || m === 'signup') {
      setMode('register');
    } else if (m === 'login') {
      setMode('login');
    }
  }, [searchParams]);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [showSupport, setShowSupport] = useState(false);
  const nativeApp = isNativeMobile();
  const incomingRef = (searchParams.get('ref') || '').trim().toUpperCase();
  const rawRedirect = searchParams.get('redirect') || '';
  const safeRedirect =
    rawRedirect.startsWith('/') && !rawRedirect.startsWith('//') && !rawRedirect.startsWith('/auth')
      ? rawRedirect
      : '';

  useEffect(() => {
    if (incomingRef) {
      try {
        localStorage.setItem('learnix_pending_ref', incomingRef);
      } catch {
        // ignore storage restrictions
      }
    }
  }, [incomingRef]);

  const isBn = lang === 'bn';

  const handleGoogleSignIn = async () => {
    setError('');
    setNotice('');
    setGoogleLoading(true);
    try {
      const idToken = await signInWithDeviceGoogle();
      const user = await loginWithGoogle(idToken);
      navigate(safeRedirect || (user.role === 'ADMIN' ? '/admin' : '/'), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const user = await login(email, password);
        navigate(safeRedirect || (user.role === 'ADMIN' ? '/admin' : '/'), { replace: true });
      } else if (mode === 'register') {
        await register(fullName, email, password);
        navigate(safeRedirect || '/', { replace: true });
      } else {
        const res = await apiFetch<{ message: string; devResetToken?: string }>('/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setNotice(
          res.devResetToken
            ? `${res.message} (Dev reset token: ${res.devResetToken})`
            : res.message
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-white text-[#111827] flex flex-col items-center px-6 pt-5 pb-8">
      <div className="w-full max-w-md flex flex-col flex-1">
        {/* Top Bar: Website Back Link (Guest Browsing) + Language Toggle (বাং | Eng) */}
        <div className="flex items-center justify-between">
          {!nativeApp ? (
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>{isBn ? 'হোমে ফিরে যাও' : 'Browse Website'}</span>
            </Link>
          ) : (
            <span />
          )}

          <div className="inline-flex items-center rounded-[10px] border border-[#E5E7EB] bg-[#F1F3F5] p-[3px]">
            <button
              type="button"
              onClick={() => setLang('bn')}
              className={`min-w-[46px] rounded-[8px] px-3 py-1.5 text-xs transition ${
                isBn
                  ? 'bg-white text-[#111827] font-bold shadow-sm border border-[#E2E8F0]'
                  : 'text-[#6B7280] font-medium'
              }`}
            >
              বাং
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`min-w-[46px] rounded-[8px] px-3 py-1.5 text-xs transition ${
                !isBn
                  ? 'bg-white text-[#111827] font-bold shadow-sm border border-[#E2E8F0]'
                  : 'text-[#6B7280] font-medium'
              }`}
            >
              Eng
            </button>
          </div>
        </div>

        {/* Center Brand Logo + Official Wordmark + Title */}
        <div className="mt-7 flex flex-col items-center text-center">
          <LearnixLogo size={72} />
          <LearnixWordmark height={22} isDark={false} className="mt-3" />
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827]">
            {mode === 'forgot'
              ? isBn
                ? 'পাসওয়ার্ড রিসেট'
                : 'Reset Password'
              : isBn
              ? 'লগইন/রেজিস্টার'
              : 'Login / Register'}
          </h1>
          {incomingRef && (
            <p className="mt-2 inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
              Referral Code: {incomingRef}
            </p>
          )}
        </div>

        {/* Email + Password Form (No Phone Number) */}
        <form onSubmit={handleSubmit} className="mt-8 space-y-4">
          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-[#374151]">
                {isBn ? 'পূর্ণ নাম' : 'Full Name'}
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={isBn ? 'তোমার নাম লেখো' : 'Enter your full name'}
                className="w-full h-[52px] rounded-xl border border-[#E2E8F0] bg-white px-4 text-[15px] text-[#111827] placeholder-[#9CA3AF] outline-none focus:border-[#0D7A48] transition"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-sm font-semibold text-[#374151]">
              {isBn ? 'ইমেইল' : 'Email'}
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full h-[52px] rounded-xl border border-[#E2E8F0] bg-white px-4 text-[15px] text-[#111827] placeholder-[#9CA3AF] outline-none focus:border-[#0D7A48] transition"
            />
          </div>

          {mode !== 'forgot' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-sm font-semibold text-[#374151]">
                  {isBn ? 'পাসওয়ার্ড' : 'Password'}
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setNotice('');
                      setMode('forgot');
                    }}
                    className="text-xs font-medium text-[#0D7A48] hover:underline"
                  >
                    {isBn ? 'পাসওয়ার্ড ভুলে গেছো?' : 'Forgot password?'}
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-[52px] rounded-xl border border-[#E2E8F0] bg-white pl-4 pr-12 text-[15px] text-[#111827] placeholder-[#9CA3AF] outline-none focus:border-[#0D7A48] transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#6B7280] hover:text-[#111827] transition"
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700">
              {notice}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || googleLoading}
            className="w-full h-[52px] rounded-xl bg-[#0D7A48] hover:bg-[#0A643B] active:scale-[0.99] text-white text-base font-bold transition disabled:opacity-60"
          >
            {submitting
              ? isBn
                ? 'অপেক্ষা করো...'
                : 'Please wait...'
              : mode === 'login'
              ? isBn
                ? 'এগিয়ে যাও'
                : 'Continue'
              : mode === 'register'
              ? isBn
                ? 'রেজিস্টার করো'
                : 'Create Account'
              : isBn
              ? 'রিসেট লিংক পাঠাও'
              : 'Send Reset Link'}
          </button>
        </form>

        {/* Divider + Google Sign-In */}
        {mode !== 'forgot' && (
          <>
            <div className="mt-7 border-t border-[#E5E7EB]" />
            <p className="mt-4 text-center text-sm text-[#374151]">Login / Registration with</p>
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={googleLoading || submitting}
              className="mt-3.5 flex w-full h-[52px] items-center justify-center gap-3 rounded-xl border border-[#E2E8F0] bg-white text-[#1F2937] text-base font-bold transition hover:bg-[#F9FAFB] active:scale-[0.99] disabled:opacity-60"
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.29v3.09A12 12 0 0 0 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.29a12 12 0 0 0 0 10.76l3.99-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.09c.95-2.84 3.6-4.96 6.72-4.96z"
                />
              </svg>
              <span>
                {googleLoading ? (isBn ? 'কানেক্ট হচ্ছে...' : 'Connecting...') : 'Google'}
              </span>
            </button>
          </>
        )}

        {/* Mode toggle underline link */}
        <div className="mt-6 text-center">
          <button
            type="button"
            onClick={() => {
              setError('');
              setNotice('');
              setMode(mode === 'login' ? 'register' : 'login');
            }}
            className="text-sm text-[#374151] underline underline-offset-4 hover:text-[#111827]"
          >
            {mode === 'login'
              ? isBn
                ? 'নতুন অ্যাকাউন্ট তৈরি করো'
                : 'Create a new account'
              : isBn
              ? 'ইতিমধ্যেই অ্যাকাউন্ট আছে? লগইন করো'
              : 'Already have an account? Sign in'}
          </button>
        </div>

        {/* Push support link to bottom */}
        <div className="flex-1 min-h-[32px]" />

        <div className="text-center pt-4">
          <button
            type="button"
            onClick={() => setShowSupport(true)}
            className="text-sm text-[#374151] underline underline-offset-4 hover:text-[#111827]"
          >
            {isBn ? 'সাহায্য দরকার? সাপোর্টে জানাও' : 'Need help? Contact support'}
          </button>
        </div>
      </div>

      {/* Support Dialog */}
      {showSupport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
          onClick={() => setShowSupport(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-[#E5E7EB]"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-bold text-[#111827]">{isBn ? 'সাপোর্ট' : 'Support'}</h2>
            <p className="mt-2 text-sm text-[#4B5563] whitespace-pre-line">
              {isBn
                ? 'Learnix হেল্প ডেস্ক\nইমেইল: support@learnix.app\nসময়: প্রতিদিন সকাল ৯টা - রাত ১০টা'
                : 'Learnix Help Desk\nEmail: support@learnix.app\nHours: Daily 9:00 AM - 10:00 PM'}
            </p>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowSupport(false)}
                className="rounded-xl bg-[#0D7A48] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0A643B]"
              >
                {isBn ? 'ঠিক আছে' : 'OK'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
