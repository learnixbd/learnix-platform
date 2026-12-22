import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { CheckCircle2, XCircle, MinusCircle, Award, BarChart3, ArrowLeft } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell } from 'recharts';
import { apiFetch } from '../lib/api';
import { MathText } from '../components/MathText';

interface ExamResultPayload {
  scheduled: boolean;
  message?: string;
  attempt: {
    id: string;
    status: string;
    score: number;
    maxScore: number;
    accuracyPercent: number;
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
    negativeDeducted: number;
    passed: boolean;
    analytics: {
      scorePercent: number;
      topics: Array<{ topic: string; accuracy: number; correct: number; total: number }>;
    };
  };
  exam: {
    id: string;
    title: string;
    examType: string;
    subject: string;
    passingPercent: number;
  };
  review: Array<{
    id: string;
    prompt: string;
    options: Array<{ id: string; text: string }>;
    correctOption: string;
    selectedOption: string | null;
    isCorrect: boolean;
    marksAwarded: number;
    maxMarks: number;
    topic: string;
    explanation: string;
  }>;
}

export const ExamResultPage: React.FC = () => {
  const { attemptId } = useParams<{ attemptId: string }>();
  const [data, setData] = useState<ExamResultPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!attemptId) return;
    apiFetch<ExamResultPayload>(`/exams/attempts/${attemptId}/result`)
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [attemptId]);

  if (loading || !data) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 space-y-6">
        <div className="h-56 rounded-3xl skeleton-shimmer" />
        <div className="h-80 rounded-3xl skeleton-shimmer" />
      </div>
    );
  }

  const { attempt, exam, review } = data;
  const pct = attempt.maxScore > 0 ? Math.round((attempt.score / attempt.maxScore) * 100) : 0;

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8 pb-20 space-y-8">
      <Link to="/exams" className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Back to Examination Center
      </Link>

      {/* Score Hero */}
      <section className="glass-card rounded-3xl p-8 grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
        <div className="md:col-span-2 space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider border border-white/15 bg-white/5">
            <Award className={`h-4 w-4 ${attempt.passed ? 'text-emerald-400' : 'text-amber-400'}`} />
            <span className={attempt.passed ? 'text-emerald-300' : 'text-amber-300'}>
              {attempt.passed ? 'Passed Certification Threshold' : 'Needs Review'}
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">{exam.title}</h1>
          <p className="text-sm text-slate-400">
            Status: {attempt.status.replace('_', ' ')} · Passing Requirement: {exam.passingPercent}%
            {attempt.negativeDeducted > 0 ? ` · Negative Marks Deducted: -${attempt.negativeDeducted}` : ''}
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3">
            <div className="rounded-2xl bg-[#080d22] p-3.5 border border-white/5">
              <div className="text-xs text-slate-400">Score</div>
              <div className="font-display text-xl font-extrabold text-white">
                {attempt.score}/{attempt.maxScore}
              </div>
            </div>
            <div className="rounded-2xl bg-[#080d22] p-3.5 border border-white/5">
              <div className="text-xs text-slate-400">Accuracy</div>
              <div className="font-display text-xl font-extrabold text-violet-300">
                {attempt.accuracyPercent}%
              </div>
            </div>
            <div className="rounded-2xl bg-[#080d22] p-3.5 border border-white/5">
              <div className="text-xs text-slate-400">Correct</div>
              <div className="font-display text-xl font-extrabold text-emerald-400">
                {attempt.correctCount}
              </div>
            </div>
            <div className="rounded-2xl bg-[#080d22] p-3.5 border border-white/5">
              <div className="text-xs text-slate-400">Incorrect</div>
              <div className="font-display text-xl font-extrabold text-rose-400">
                {attempt.incorrectCount}
              </div>
            </div>
          </div>
        </div>

        {/* Circular Score Badge */}
        <div className="flex flex-col items-center justify-center">
          <div className="relative flex h-36 w-36 items-center justify-center rounded-full bg-gradient-to-tr from-indigo-600/30 via-violet-600/30 to-blue-500/30 border-4 border-violet-500/50 shadow-2xl">
            <div className="text-center">
              <div className="font-display text-4xl font-extrabold text-white">{pct}%</div>
              <div className="text-[11px] uppercase tracking-wider text-violet-200">Overall</div>
            </div>
          </div>
        </div>
      </section>

      {/* Topic Performance Analytics Chart */}
      {attempt.analytics?.topics?.length > 0 && (
        <section className="glass-card rounded-3xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-violet-400" />
            <h2 className="font-display text-xl font-bold text-white">Topic Performance Analytics</h2>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={attempt.analytics.topics} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                <XAxis dataKey="topic" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={12} domain={[0, 100]} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0b1129',
                    borderColor: 'rgba(139,92,246,0.35)',
                    borderRadius: 12,
                  }}
                />
                <Bar dataKey="accuracy" radius={[8, 8, 0, 0]}>
                  {attempt.analytics.topics.map((entry, idx) => (
                    <Cell key={idx} fill={entry.accuracy >= 60 ? '#7c3aed' : '#f43f5e'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Detailed Answer Explanations */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-bold text-white">Detailed Answer Explanations</h2>
        {review.map((item, idx) => (
          <div key={item.id} className="glass-card rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                {item.selectedOption === null ? (
                  <MinusCircle className="h-5 w-5 text-slate-400 shrink-0 mt-0.5" />
                ) : item.isCorrect ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <span className="text-xs font-semibold text-violet-300">
                    Question {idx + 1} · {item.topic}
                  </span>
                  <h3 className="font-display text-base font-bold text-white mt-0.5">
                    <MathText text={item.prompt} />
                  </h3>
                </div>
              </div>
              <span
                className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold ${
                  item.marksAwarded > 0
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : item.marksAwarded < 0
                    ? 'bg-rose-500/20 text-rose-300'
                    : 'bg-white/10 text-slate-300'
                }`}
              >
                {item.marksAwarded > 0 ? `+${item.marksAwarded}` : item.marksAwarded} / {item.maxMarks}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {item.options.map((opt) => {
                const isCorrectOpt = opt.id === item.correctOption;
                const isUserOpt = opt.id === item.selectedOption;
                let cls = 'border-white/10 bg-[#080d22] text-slate-300';
                if (isCorrectOpt) cls = 'border-emerald-400/60 bg-emerald-500/15 text-emerald-100';
                else if (isUserOpt && !isCorrectOpt) cls = 'border-rose-400/60 bg-rose-500/15 text-rose-100';
                return (
                  <div key={opt.id} className={`rounded-xl border px-3.5 py-2.5 text-xs ${cls}`}>
                    <MathText text={opt.text} />
                  </div>
                );
              })}
            </div>

            <div className="rounded-xl bg-indigo-950/50 border border-indigo-500/20 p-3.5 text-xs text-slate-200 leading-relaxed">
              <strong className="text-violet-300">Explanation: </strong>
              <MathText text={item.explanation} />
            </div>
          </div>
        ))}
      </section>
    </div>
  );
};
