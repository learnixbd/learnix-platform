import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckSquare, Eye, EyeOff, Lightbulb, Search } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { MathText } from '../components/MathText';
import { playCorrectSound, playWrongSound } from '../lib/soundEffects';

interface StudyOption {
  id: string;
  text: string;
}

interface StudyQuestion {
  id: string;
  number: number;
  prompt: string;
  options: StudyOption[];
  correctOption: string;
  correctAnswerText: string;
  explanation: string;
  marks: number;
  chapterName: string;
  topic: string;
  questionType: string;
  difficulty: string;
}

interface StudyResponse {
  exam: {
    id: string;
    title: string;
    description: string;
    subject: string;
    chapterName: string | null;
    examType: string;
    questionFormat: string;
    sourceTag: string;
    durationMinutes: number;
    totalMarks: number;
    questionCount: number;
  };
  questions: StudyQuestion[];
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const BN_OPTION_LABELS = ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ'];

function toBnNumber(num: number | string): string {
  return String(num).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function getQuestionBadge(q: StudyQuestion): string {
  const marksBn = toBnNumber(Number.isInteger(q.marks) ? q.marks : q.marks.toFixed(1));
  const qt = (q.questionType || 'MCQ').toUpperCase();
  if (qt === 'KA' || qt === 'KA_VANDAR') return `ক নং • জ্ঞানমূলক • মান ${marksBn}`;
  if (qt === 'KHA' || qt === 'KHA_VANDAR') return `খ নং • অনুধাবনমূলক • মান ${marksBn}`;
  if (qt === 'CQ') return `সৃজনশীল • মান ${marksBn}`;
  if (qt === 'WRITTEN') return `লিখিত • মান ${marksBn}`;
  const topicPart = q.topic && q.topic !== 'General' ? ` • ${q.topic}` : '';
  return `বহুনির্বাচনী${topicPart} • মান ${marksBn}`;
}

export const QuestionBankStudyPage: React.FC = () => {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();

  const [data, setData] = useState<StudyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [pickedOptions, setPickedOptions] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!examId) return;
    setLoading(true);
    setError('');
    apiFetch<StudyResponse>(`/exams/${examId}/study`)
      .then((res) => {
        setData(res);
        setRevealedIds({});
        setPickedOptions({});
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'প্রশ্নব্যাংক লোড করা যায়নি'))
      .finally(() => setLoading(false));
  }, [examId]);

  const filteredQuestions = useMemo(() => {
    const list = data?.questions || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.prompt.toLowerCase().includes(q) ||
        item.correctAnswerText.toLowerCase().includes(q) ||
        item.explanation.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q) ||
        item.options.some((o) => o.text.toLowerCase().includes(q))
    );
  }, [data, search]);

  const allRevealed =
    filteredQuestions.length > 0 && filteredQuestions.every((q) => Boolean(revealedIds[q.id]));

  const toggleOne = (id: string) => {
    setRevealedIds((prev) => {
      const nextVal = !prev[id];
      if (nextVal) playCorrectSound();
      return { ...prev, [id]: nextVal };
    });
  };

  const handlePickOption = (q: StudyQuestion, optId: string) => {
    setPickedOptions((prev) => ({ ...prev, [q.id]: optId }));
    setRevealedIds((prev) => ({ ...prev, [q.id]: true }));
    if (optId === q.correctOption) {
      playCorrectSound();
    } else {
      playWrongSound();
    }
  };

  const toggleAll = () => {
    if (allRevealed) {
      setRevealedIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const q of filteredQuestions) next[q.id] = true;
      setRevealedIds(next);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] py-6 pb-24">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 space-y-5">
        {/* Top Navigation & Header Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              onClick={() => navigate('/exams')}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              প্রশ্নব্যাংকে ফিরে যান
            </button>

            {filteredQuestions.length > 0 && (
              <button
                onClick={toggleAll}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors ${
                  allRevealed
                    ? 'bg-[#1E293B] text-white hover:bg-[#0F172A]'
                    : 'border border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE]'
                }`}
              >
                {allRevealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                {allRevealed ? 'সব উত্তর লুকান' : 'সব উত্তর দেখুন'}
              </button>
            )}
          </div>

          {data?.exam && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-0.5 text-xs font-bold text-[#1D4ED8]">
                  {data.exam.subject}
                </span>
                {data.exam.chapterName && (
                  <span className="rounded-full border border-slate-200 bg-slate-100 px-3 py-0.5 text-xs font-semibold text-slate-700">
                    {data.exam.chapterName}
                  </span>
                )}
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-0.5 text-xs font-bold text-emerald-700">
                  মোট {toBnNumber(data.exam.questionCount)} টি প্রশ্ন
                </span>
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900">
                {data.exam.title}
              </h1>
            </div>
          )}

          {/* Search inside question bank */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="এই অধ্যায়ের প্রশ্ন বা উত্তর খুঁজুন..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* Questions Paper */}
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-6">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="space-y-3 border-b border-dashed border-slate-200 pb-6 last:border-b-0">
                <div className="h-6 w-44 rounded-full bg-slate-100 animate-pulse" />
                <div className="h-5 w-4/5 rounded bg-slate-100 animate-pulse" />
                <div className="h-9 w-40 rounded-lg bg-slate-100 animate-pulse" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center space-y-3">
            <p className="text-sm font-bold text-rose-700">{error}</p>
            <Link
              to="/exams"
              className="inline-flex rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
            >
              প্রশ্নব্যাংকে ফিরে যান
            </Link>
          </div>
        ) : filteredQuestions.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
            <p className="text-base font-bold text-slate-800">কোনো প্রশ্ন পাওয়া যায়নি</p>
            <p className="text-xs text-slate-500">সার্চ শব্দ পরিবর্তন করে আবার চেষ্টা করুন।</p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white px-5 py-6 sm:px-8 sm:py-8 shadow-sm">
            {filteredQuestions.map((q) => {
              const isRevealed = Boolean(revealedIds[q.id]);
              const matchedIdx = q.options.findIndex((o) => o.id === q.correctOption);
              const matchedLabel = matchedIdx >= 0 ? BN_OPTION_LABELS[matchedIdx] || q.correctOption : '';
              const showExplanationSeparately =
                Boolean(q.explanation) &&
                q.explanation.trim() !== q.correctAnswerText.trim();

              return (
                <article
                  key={q.id}
                  className="border-b border-dashed border-slate-300 pb-6 mb-6 last:border-b-0 last:pb-0 last:mb-0"
                >
                  {/* Top Blue Pill Badge */}
                  <div className="mb-3">
                    <span className="inline-flex items-center rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-1 text-xs font-bold text-[#1D4ED8]">
                      {getQuestionBadge(q)}
                    </span>
                  </div>

                  {/* Question Prompt + Source Tag */}
                  <h2 className="text-base sm:text-[17px] font-bold leading-relaxed text-slate-900">
                    <span className="mr-1.5">{toBnNumber(q.number)}।</span>
                    <MathText text={q.prompt} />
                    {data?.exam.sourceTag && (
                      <span className="ml-2 text-sm font-medium text-slate-500">
                        [{data.exam.sourceTag}]
                      </span>
                    )}
                  </h2>

                  {/* MCQ Options (if any) */}
                  {q.options.length > 0 && (
                    <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {q.options.map((opt, idx) => {
                        const pickedId = pickedOptions[q.id];
                        const isPicked = pickedId === opt.id;
                        const isCorrectOpt = (isRevealed || Boolean(pickedId)) && opt.id === q.correctOption;
                        const isWrongPicked = isPicked && opt.id !== q.correctOption;
                        const label = BN_OPTION_LABELS[idx] || String(idx + 1);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handlePickOption(q, opt.id)}
                            className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors ${
                              isCorrectOpt
                                ? 'border-emerald-400 bg-emerald-50 font-semibold text-emerald-950'
                                : isWrongPicked
                                ? 'border-rose-400 bg-rose-50 font-semibold text-rose-950'
                                : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:border-slate-300 hover:bg-slate-100/70'
                            }`}
                          >
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                isCorrectOpt
                                  ? 'bg-emerald-600 text-white'
                                  : isWrongPicked
                                  ? 'bg-rose-600 text-white'
                                  : 'border border-slate-300 bg-white text-slate-700'
                              }`}
                            >
                              {label}
                            </span>
                            <span className="pt-0.5 leading-snug">
                              <MathText text={opt.text} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Toggle Answer Button (matches screenshot) */}
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => toggleOne(q.id)}
                      className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-bold transition-all ${
                        isRevealed
                          ? 'bg-[#1E293B] text-white hover:bg-[#0F172A] shadow-sm'
                          : 'border border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE]'
                      }`}
                    >
                      {isRevealed ? (
                        <>
                          <EyeOff className="h-4 w-4" />
                          উত্তর লুকান
                        </>
                      ) : (
                        <>
                          <Lightbulb className="h-4 w-4 text-amber-500" />
                          উত্তর ও ব্যাখ্যা দেখুন
                        </>
                      )}
                    </button>
                  </div>

                  {/* Expanded Ideal Answer Card (warm ivory box with blue left bar) */}
                  {isRevealed && (
                    <div className="mt-3.5 rounded-r-xl rounded-l-sm border-l-4 border-[#1D4ED8] bg-[#F8F6EE] px-4 py-3.5 sm:px-5 sm:py-4 space-y-2">
                      <div className="flex items-center gap-2 text-sm font-extrabold text-[#1D4ED8]">
                        <CheckSquare className="h-4 w-4 text-emerald-600" />
                        <span>আদর্শ উত্তর:</span>
                      </div>

                      {q.correctAnswerText && (
                        <p className="text-sm sm:text-[15px] leading-relaxed font-medium text-slate-900">
                          {matchedLabel ? `(${matchedLabel}) ` : ''}
                          <MathText text={q.correctAnswerText} />
                        </p>
                      )}

                      {showExplanationSeparately && (
                        <div className="pt-1.5 border-t border-slate-200/80 text-xs sm:text-sm leading-relaxed text-slate-700">
                          <span className="font-bold text-slate-900">ব্যাখ্যা: </span>
                          <MathText text={q.explanation} />
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
