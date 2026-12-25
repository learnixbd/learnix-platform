import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Clock,
  Flag,
  Send,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  RotateCcw,
  ListChecks,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { MathText } from '../components/MathText';
import { playCorrectSound } from '../lib/soundEffects';

interface ExamQuestion {
  id: string;
  prompt: string;
  marks: number;
  topic: string;
  difficulty: string;
  options: Array<{ id: string; text: string }>;
  selectedOption: string | null;
  markedForReview: boolean;
}

interface StartExamPayload {
  attemptId: string;
  exam: {
    id: string;
    title: string;
    examType: string;
    durationMinutes: number;
    negativeMarking: number;
    passingPercent: number;
  };
  expiresAt: string;
  questions: ExamQuestion[];
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const BN_OPTION_LABELS = ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ'];

function toBn(val: number | string): string {
  return String(val).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export const TakeExamPage: React.FC = () => {
  const { examId, attemptId } = useParams<{ examId?: string; attemptId?: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [session, setSession] = useState<StartExamPayload | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [remainingSec, setRemainingSec] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [showNavDrawer, setShowNavDrawer] = useState(false);

  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (!user) {
      navigate('/auth');
      return;
    }
    if (!examId && !attemptId) return;

    const req = attemptId
      ? apiFetch<StartExamPayload>(`/exams/attempts/${attemptId}/resume`)
      : apiFetch<StartExamPayload>(`/exams/${examId}/start`, { method: 'POST' });

    req
      .then((res) => {
        setSession(res);
        setQuestions(res.questions);
        const diff = Math.max(0, Math.floor((new Date(res.expiresAt).getTime() - Date.now()) / 1000));
        setRemainingSec(diff);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'পরীক্ষা লোড করা যায়নি'));
  }, [examId, attemptId, user, navigate]);

  const submitExam = useCallback(async () => {
    if (!session || submitting) return;
    setSubmitting(true);
    try {
      await apiFetch(`/exams/attempts/${session.attemptId}/submit`, { method: 'POST' });
      navigate(`/exams/results/${session.attemptId}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সাবমিট করা যায়নি');
      setSubmitting(false);
    }
  }, [session, submitting, navigate]);

  // Countdown timer with automatic submission on expiry
  useEffect(() => {
    if (!session) return;
    if (remainingSec <= 0) {
      submitExam();
      return;
    }
    const t = window.setInterval(() => {
      setRemainingSec((s) => {
        if (s <= 1) {
          window.clearInterval(t);
          submitExam();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [session, remainingSec === 0, submitExam]);

  const saveAnswer = async (
    questionId: string,
    selectedOption?: string | null,
    markedForReview?: boolean
  ) => {
    if (!session) return;
    if (selectedOption) {
      playCorrectSound('Soft');
    }
    setQuestions((prev) =>
      prev.map((q) =>
        q.id === questionId
          ? {
              ...q,
              ...(selectedOption !== undefined ? { selectedOption } : {}),
              ...(markedForReview !== undefined ? { markedForReview } : {}),
            }
          : q
      )
    );

    try {
      await apiFetch(`/exams/attempts/${session.attemptId}/answer`, {
        method: 'PUT',
        body: JSON.stringify({ questionId, selectedOption, markedForReview }),
      });
    } catch (err) {
      if (err instanceof Error && err.message.includes('Time expired')) {
        navigate(`/exams/results/${session.attemptId}`, { replace: true });
      }
    }
  };

  const scrollToQuestion = (qId: string) => {
    const el = cardRefs.current[qId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setShowNavDrawer(false);
  };

  if (error) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm space-y-4">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h2 className="text-lg font-extrabold text-slate-900">পরীক্ষা লোড করা যায়নি</h2>
          <p className="text-sm text-slate-600">{error}</p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              onClick={() => navigate('/exams')}
              className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100"
            >
              ফিরে যান
            </button>
            <button
              onClick={() => window.location.reload()}
              className="rounded-xl bg-[#4F46E5] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#4338CA]"
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!session || questions.length === 0) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] py-8 px-4">
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="h-16 rounded-2xl bg-slate-200/80 animate-pulse" />
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-52 rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
              <div className="h-5 w-32 rounded-full bg-slate-200/80 animate-pulse" />
              <div className="h-6 w-4/5 rounded bg-slate-200/80 animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="h-12 rounded-xl bg-slate-100 animate-pulse" />
                <div className="h-12 rounded-xl bg-slate-100 animate-pulse" />
                <div className="h-12 rounded-xl bg-slate-100 animate-pulse" />
                <div className="h-12 rounded-xl bg-slate-100 animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const answeredCount = questions.filter((q) => q.selectedOption).length;
  const reviewCount = questions.filter((q) => q.markedForReview).length;
  const progressPct = Math.round((answeredCount / questions.length) * 100);

  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const lowTime = remainingSec < 120;

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-28 text-slate-900">
      {/* Sticky Exam Top Bar (Chorcha-style single-page exam header) */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-xl shadow-xs">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => navigate('/exams')}
              title="Back to Exams"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {session.exam.title}
              </h1>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs font-semibold text-slate-500">
                <span>
                  উত্তরিত: <strong className="text-emerald-600">{toBn(answeredCount)}</strong> / {toBn(questions.length)}
                </span>
                {session.exam.negativeMarking > 0 && (
                  <>
                    <span>•</span>
                    <span className="text-rose-600">নেগেটিভ -{toBn(session.exam.negativeMarking)}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Mobile Quick Jump Toggle */}
            <button
              onClick={() => setShowNavDrawer((v) => !v)}
              className="lg:hidden flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <ListChecks className="h-4 w-4 text-[#4F46E5]" />
              <span>{toBn(answeredCount)}/{toBn(questions.length)}</span>
            </button>

            {/* Live Countdown Timer */}
            <div
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 font-mono text-xs sm:text-sm font-extrabold ${
                lowTime
                  ? 'border-rose-300 bg-rose-50 text-rose-600 animate-pulse'
                  : 'border-indigo-200 bg-indigo-50 text-[#4F46E5]'
              }`}
            >
              <Clock className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span>
                {mins.toString().padStart(2, '0')}:{secs.toString().padStart(2, '0')}
              </span>
            </div>

            {/* Submit Button */}
            <button
              onClick={() => setConfirmOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 sm:px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-sm transition-colors"
            >
              <Send className="h-3.5 w-3.5" />
              <span>সাবমিট</span>
            </button>
          </div>
        </div>

        {/* Thin Progress Bar */}
        <div className="h-1 w-full bg-slate-100">
          <div
            className="h-full bg-gradient-to-r from-[#4F46E5] to-emerald-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Mobile Quick Jump Grid Drawer */}
        {showNavDrawer && (
          <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-3 shadow-md">
            <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
              {questions.map((q, idx) => {
                let cls = 'border-slate-200 bg-slate-50 text-slate-700';
                if (q.markedForReview) cls = 'border-amber-300 bg-amber-50 text-amber-800';
                else if (q.selectedOption) cls = 'border-emerald-400 bg-emerald-500 text-white';
                return (
                  <button
                    key={q.id}
                    onClick={() => scrollToQuestion(q.id)}
                    className={`h-8 w-8 rounded-lg border text-xs font-bold transition-transform active:scale-95 ${cls}`}
                  >
                    {toBn(idx + 1)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {/* Main Single-Page All-Questions Layout */}
      <div className="mx-auto max-w-6xl px-4 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* All Questions Paper Column */}
        <main className="lg:col-span-8 xl:col-span-9 space-y-5">
          {questions.map((q, qIdx) => {
            const isAnswered = Boolean(q.selectedOption);
            return (
              <article
                key={q.id}
                ref={(el) => {
                  cardRefs.current[q.id] = el;
                }}
                className={`rounded-2xl border bg-white p-5 sm:p-6 shadow-xs transition-colors ${
                  q.markedForReview
                    ? 'border-amber-300 ring-1 ring-amber-200/70'
                    : isAnswered
                    ? 'border-emerald-200'
                    : 'border-slate-200'
                }`}
              >
                {/* Question Meta Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-full bg-indigo-50 border border-indigo-200 px-3 py-0.5 text-xs font-extrabold text-[#4F46E5]">
                      প্রশ্ন {toBn(qIdx + 1)}
                    </span>
                    {q.topic && q.topic !== 'General' && (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                        {q.topic}
                      </span>
                    )}
                    <span className="rounded-full bg-slate-50 border border-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500">
                      মান +{toBn(q.marks)}
                      {session.exam.negativeMarking > 0 ? ` / -${toBn(session.exam.negativeMarking)}` : ''}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {isAnswered && (
                      <button
                        type="button"
                        onClick={() => saveAnswer(q.id, null, undefined)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
                      >
                        <RotateCcw className="h-3 w-3" />
                        মুছুন
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => saveAnswer(q.id, undefined, !q.markedForReview)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
                        q.markedForReview
                          ? 'border-amber-300 bg-amber-50 text-amber-700'
                          : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      <Flag className="h-3 w-3" />
                      {q.markedForReview ? 'রিভিউতে আছে' : 'রিভিউ'}
                    </button>
                  </div>
                </div>

                {/* Question Prompt with Full LaTeX Support */}
                <h2 className="text-base sm:text-[17px] font-bold text-slate-900 leading-relaxed mb-4">
                  <MathText text={q.prompt} />
                </h2>

                {/* MCQ Options (Chorcha-style clean cards with Bengali circular badges) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {q.options.map((opt, optIdx) => {
                    const selected = q.selectedOption === opt.id;
                    const label = BN_OPTION_LABELS[optIdx] || String.fromCharCode(65 + optIdx);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => saveAnswer(q.id, opt.id, undefined)}
                        className={`group flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-all ${
                          selected
                            ? 'border-[#4F46E5] bg-indigo-50/80 text-slate-900 ring-1 ring-[#4F46E5]/30 shadow-xs'
                            : 'border-slate-200 bg-slate-50/60 text-slate-800 hover:border-indigo-300 hover:bg-white'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold transition-colors ${
                            selected
                              ? 'bg-[#4F46E5] text-white'
                              : 'border border-slate-300 bg-white text-slate-700 group-hover:border-indigo-400 group-hover:text-[#4F46E5]'
                          }`}
                        >
                          {label}
                        </span>
                        <span className="pt-0.5 text-sm sm:text-[15px] leading-snug font-medium">
                          <MathText text={opt.text} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </article>
            );
          })}

          {/* End-of-Paper Submit Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">সব প্রশ্ন দেখা শেষ?</h3>
                <p className="text-xs sm:text-sm text-slate-500">
                  আপনি {toBn(questions.length)} টির মধ্যে {toBn(answeredCount)} টি প্রশ্নের উত্তর দিয়েছেন
                  {reviewCount > 0 ? ` (${toBn(reviewCount)} টি রিভিউতে)` : ''}।
                </p>
              </div>
            </div>
            <button
              onClick={() => setConfirmOpen(true)}
              className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-6 py-3 text-sm font-bold text-white shadow-sm transition-colors"
            >
              <Send className="h-4 w-4" />
              পরীক্ষা সাবমিট করুন
            </button>
          </div>
        </main>

        {/* Desktop Sticky Question Navigator Sidebar */}
        <aside className="hidden lg:block lg:col-span-4 xl:col-span-3 sticky top-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div>
            <h3 className="font-display text-sm font-extrabold text-slate-900">প্রশ্ন নেভিগেটর</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {toBn(answeredCount)}/{toBn(questions.length)} উত্তরিত • {toBn(reviewCount)} রিভিউ
            </p>
          </div>

          <div className="grid grid-cols-5 gap-2 max-h-[52vh] overflow-y-auto pr-1">
            {questions.map((q, idx) => {
              let style = 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300';
              if (q.markedForReview) style = 'border-amber-300 bg-amber-50 text-amber-800';
              else if (q.selectedOption) style = 'border-emerald-500 bg-emerald-500 text-white';
              return (
                <button
                  key={q.id}
                  onClick={() => scrollToQuestion(q.id)}
                  className={`h-9 rounded-xl border text-xs font-bold transition-all active:scale-95 ${style}`}
                >
                  {toBn(idx + 1)}
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5 pt-3 border-t border-slate-100 text-[11px] font-semibold text-slate-500">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded bg-emerald-500" /> উত্তর দেওয়া হয়েছে
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded bg-amber-100 border border-amber-400" /> রিভিউয়ের জন্য চিহ্নিত
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded bg-slate-50 border border-slate-300" /> উত্তর বাকি
            </div>
          </div>

          <button
            onClick={() => setConfirmOpen(true)}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 py-2.5 text-sm font-bold text-white shadow-sm transition-colors"
          >
            <Send className="h-4 w-4" />
            সাবমিট করুন
          </button>
        </aside>
      </div>

      {/* Submit Confirmation Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5">
            <h3 className="font-display text-xl font-extrabold text-slate-900">পরীক্ষা সাবমিট করবেন?</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              আপনি মোট <strong className="text-slate-900">{toBn(questions.length)}</strong> টি প্রশ্নের মধ্যে{' '}
              <strong className="text-emerald-600">{toBn(answeredCount)}</strong> টির উত্তর দিয়েছেন
              {reviewCount > 0 ? ` এবং ${toBn(reviewCount)} টি রিভিউতে রেখেছেন` : ''}। সাবমিট করার পর উত্তর পরিবর্তন করা যাবে না।
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setConfirmOpen(false)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100"
              >
                ফিরে যান
              </button>
              <button
                onClick={submitExam}
                disabled={submitting}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60"
              >
                {submitting ? 'মূল্যায়ন হচ্ছে...' : 'নিশ্চিত সাবমিট'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
