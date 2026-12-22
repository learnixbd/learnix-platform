import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Clock, Flag, ChevronLeft, ChevronRight, Send, AlertCircle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';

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

export const TakeExamPage: React.FC = () => {
  const { examId, attemptId } = useParams<{ examId?: string; attemptId?: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [session, setSession] = useState<StartExamPayload | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSec, setRemainingSec] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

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
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to start exam'));
  }, [examId, attemptId, user, navigate]);

  const submitExam = useCallback(async () => {
    if (!session || submitting) return;
    setSubmitting(true);
    try {
      await apiFetch(`/exams/attempts/${session.attemptId}/submit`, { method: 'POST' });
      navigate(`/exams/results/${session.attemptId}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed');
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

  const saveAnswer = async (questionId: string, selectedOption?: string | null, markedForReview?: boolean) => {
    if (!session) return;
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

  if (error) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center space-y-4">
        <AlertCircle className="mx-auto h-10 w-10 text-rose-400" />
        <p className="text-lg font-bold text-white">{error}</p>
        <button
          onClick={() => navigate('/exams')}
          className="learnix-gradient-btn rounded-xl px-5 py-2.5 text-sm font-semibold text-white"
        >
          Back to Exams
        </button>
      </div>
    );
  }

  if (!session || questions.length === 0) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 space-y-4">
        <div className="h-14 rounded-2xl skeleton-shimmer" />
        <div className="h-96 rounded-2xl skeleton-shimmer" />
      </div>
    );
  }

  const activeQ = questions[currentIndex];
  const answeredCount = questions.filter((q) => q.selectedOption).length;
  const reviewCount = questions.filter((q) => q.markedForReview).length;

  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const lowTime = remainingSec < 120;

  return (
    <div className="min-h-screen bg-[#050816] pb-16">
      {/* Distraction-Free Top Exam Bar */}
      <div className="sticky top-0 z-40 border-b border-indigo-500/20 bg-[#080d22]/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-violet-300">
              {session.exam.examType.replace('_', ' ')} · Question {currentIndex + 1} of {questions.length}
            </div>
            <h1 className="font-display text-base sm:text-lg font-bold text-white truncate">
              {session.exam.title}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 font-mono text-sm font-bold ${
                lowTime
                  ? 'border-rose-500/50 bg-rose-500/15 text-rose-300 animate-pulse'
                  : 'border-indigo-500/30 bg-[#0d1430] text-violet-200'
              }`}
            >
              <Clock className="h-4 w-4" />
              {mins.toString().padStart(2, '0')}:{secs.toString().padStart(2, '0')}
            </div>

            <button
              onClick={() => setConfirmOpen(true)}
              className="learnix-gradient-btn flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold text-white"
            >
              <Send className="h-3.5 w-3.5" />
              Submit
            </button>
          </div>
        </div>
      </div>

      {/* Main Workspace */}
      <div className="mx-auto max-w-6xl px-4 py-8 grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Question Card */}
        <div className="lg:col-span-3 glass-card rounded-3xl p-6 sm:p-8 flex flex-col justify-between space-y-8">
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-violet-600/25 px-2.5 py-1 text-xs font-bold text-violet-200">
                  Q{currentIndex + 1}
                </span>
                <span className="rounded-lg bg-white/5 px-2.5 py-1 text-xs text-slate-300">
                  {activeQ.topic}
                </span>
                <span className="rounded-lg bg-white/5 px-2.5 py-1 text-xs text-slate-400">
                  +{activeQ.marks} marks
                  {session.exam.negativeMarking > 0 ? ` / -${session.exam.negativeMarking}` : ''}
                </span>
              </div>

              <button
                onClick={() => saveAnswer(activeQ.id, undefined, !activeQ.markedForReview)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeQ.markedForReview
                    ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                    : 'border-white/10 text-slate-300 hover:bg-white/5'
                }`}
              >
                <Flag className="h-3.5 w-3.5" />
                {activeQ.markedForReview ? 'Marked for Review' : 'Mark for Review'}
              </button>
            </div>

            <h2 className="font-display text-xl sm:text-2xl font-semibold text-white leading-relaxed">
              {activeQ.prompt}
            </h2>

            <div className="space-y-3">
              {activeQ.options.map((opt, idx) => {
                const selected = activeQ.selectedOption === opt.id;
                const letter = String.fromCharCode(65 + idx);
                return (
                  <button
                    key={opt.id}
                    onClick={() => saveAnswer(activeQ.id, opt.id, undefined)}
                    className={`flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-all ${
                      selected
                        ? 'border-violet-400 bg-violet-600/20 text-white shadow-lg shadow-violet-600/15'
                        : 'border-indigo-500/20 bg-[#080d22]/80 text-slate-200 hover:border-indigo-400/40 hover:bg-white/[0.03]'
                    }`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${
                        selected ? 'bg-violet-500 text-white' : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      {letter}
                    </span>
                    <span className="text-sm sm:text-base">{opt.text}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-5 border-t border-white/10">
            <button
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              disabled={currentIndex === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-white/5 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" /> Previous
            </button>

            {activeQ.selectedOption && (
              <button
                onClick={() => saveAnswer(activeQ.id, null, undefined)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Clear Selection
              </button>
            )}

            <button
              onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
              disabled={currentIndex === questions.length - 1}
              className="learnix-gradient-btn inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Question Palette */}
        <aside className="glass-card rounded-3xl p-5 space-y-5 h-fit">
          <div>
            <h3 className="font-display text-sm font-bold text-white">Question Navigator</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {answeredCount}/{questions.length} answered · {reviewCount} flagged
            </p>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {questions.map((q, idx) => {
              const isCurrent = idx === currentIndex;
              let style = 'border-white/10 bg-[#080d22] text-slate-300';
              if (q.markedForReview) style = 'border-amber-400/60 bg-amber-500/20 text-amber-200';
              else if (q.selectedOption) style = 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200';
              return (
                <button
                  key={q.id}
                  onClick={() => setCurrentIndex(idx)}
                  className={`h-10 rounded-xl border text-xs font-bold transition-all ${style} ${
                    isCurrent ? 'ring-2 ring-violet-400 scale-105' : ''
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5 pt-3 border-t border-white/10 text-[11px] text-slate-400">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded bg-emerald-500/40 border border-emerald-400/60" /> Answered
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded bg-amber-500/40 border border-amber-400/60" /> Marked for Review
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded bg-[#080d22] border border-white/20" /> Unanswered
            </div>
          </div>
        </aside>
      </div>

      {/* Submit Confirmation Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="glass-card max-w-md w-full rounded-3xl p-6 space-y-5">
            <h3 className="font-display text-xl font-bold text-white">Submit Examination?</h3>
            <p className="text-sm text-slate-300">
              You have answered <strong className="text-white">{answeredCount}</strong> of{' '}
              <strong className="text-white">{questions.length}</strong> questions ({reviewCount} marked for review).
              Once submitted, answers cannot be modified.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setConfirmOpen(false)}
                className="rounded-xl border border-white/15 px-4 py-2 text-sm text-slate-300 hover:bg-white/5"
              >
                Continue Test
              </button>
              <button
                onClick={submitExam}
                disabled={submitting}
                className="learnix-gradient-btn rounded-xl px-5 py-2 text-sm font-semibold text-white"
              >
                {submitting ? 'Grading...' : 'Confirm Submit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
