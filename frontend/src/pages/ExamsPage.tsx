import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, FileCheck2, Award, AlertTriangle, CheckCircle2, Play, Search } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface ExamSummary {
  id: string;
  title: string;
  description: string;
  examType: string;
  subject: string;
  durationMinutes: number;
  totalMarks: number;
  passingPercent: number;
  negativeMarking: number;
  questionCount: number;
  totalAttempts: number;
  userStats: { bestScore: number; maxScore: number; passed: boolean; attempts: number } | null;
}

const EXAM_FILTERS = [
  { key: '', label: 'All Exams' },
  { key: 'CHAPTER', label: 'Chapter-wise' },
  { key: 'MODEL', label: 'Model Tests' },
  { key: 'PRACTICE', label: 'Practice' },
  { key: 'SUBJECT', label: 'Subject-wise' },
  { key: 'FULL_LENGTH', label: 'Full-Length' },
];

export const ExamsPage: React.FC = () => {
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [typeFilter, setTypeFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs = typeFilter ? `?type=${typeFilter}` : '';
    apiFetch<{ exams: ExamSummary[] }>(`/exams${qs}`)
      .then((res) => setExams(res.exams))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [typeFilter]);

  const subjects = useMemo(() => {
    const set = new Set<string>();
    exams.forEach((e) => {
      if (e.subject) set.add(e.subject);
    });
    return Array.from(set).sort();
  }, [exams]);

  const filteredExams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return exams.filter((ex) => {
      if (subjectFilter && ex.subject !== subjectFilter) return false;
      if (!q) return true;
      return (
        ex.title.toLowerCase().includes(q) ||
        ex.subject.toLowerCase().includes(q) ||
        ex.description.toLowerCase().includes(q)
      );
    });
  }, [exams, subjectFilter, searchQuery]);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 pb-20 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold text-white">Examination Center</h1>
          <p className="text-sm text-slate-400 mt-1">
            Class 10 (SSC Batch 2027) &amp; timed MCQ assessments with randomized questions, auto-submission, and detailed analytics.
          </p>
        </div>

        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
          {EXAM_FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setTypeFilter(f.key)}
              className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-all ${
                typeFilter === f.key
                  ? 'bg-violet-600 text-white shadow-lg shadow-violet-600/30'
                  : 'border border-indigo-500/20 bg-[#0d1430] text-slate-300 hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Search & Subject Filter Bar */}
      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chapter, subject, or SSC 2027 topic..."
            className="w-full rounded-xl border border-indigo-500/20 bg-[#0d1430] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
          />
        </div>

        {subjects.length > 0 && (
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
            <button
              onClick={() => setSubjectFilter('')}
              className={`shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all ${
                subjectFilter === ''
                  ? 'bg-indigo-500/30 border border-indigo-400/50 text-white'
                  : 'border border-white/10 bg-white/[0.03] text-slate-300 hover:text-white'
              }`}
            >
              All Subjects ({exams.length})
            </button>
            {subjects.map((subj) => {
              const count = exams.filter((e) => e.subject === subj).length;
              return (
                <button
                  key={subj}
                  onClick={() => setSubjectFilter(subj)}
                  className={`shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all ${
                    subjectFilter === subj
                      ? 'bg-indigo-500/30 border border-indigo-400/50 text-white'
                      : 'border border-white/10 bg-white/[0.03] text-slate-300 hover:text-white'
                  }`}
                >
                  {subj} ({count})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-64 rounded-2xl skeleton-shimmer" />
          ))}
        </div>
      ) : filteredExams.length === 0 ? (
        <div className="glass-panel rounded-2xl p-12 text-center">
          <p className="font-display text-lg font-bold text-white">No exams found in this category</p>
          <p className="text-sm text-slate-400 mt-1">Try clearing your search or selecting "All Subjects".</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredExams.map((ex) => (
            <div
              key={ex.id}
              className="glass-card rounded-2xl p-6 flex flex-col justify-between space-y-5 hover:border-violet-400/40 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-indigo-500/20 border border-indigo-400/25 px-3 py-0.5 text-[11px] font-semibold text-indigo-200">
                    {ex.examType.replace('_', ' ')}
                  </span>
                  <span className="text-xs font-medium text-violet-300">{ex.subject}</span>
                </div>

                <h2 className="font-display text-lg font-bold text-white leading-snug">{ex.title}</h2>
                <p className="text-xs text-slate-400 leading-relaxed line-clamp-3">{ex.description}</p>

                <div className="grid grid-cols-2 gap-2 pt-2 text-xs text-slate-300">
                  <div className="flex items-center gap-1.5 rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                    <Clock className="h-3.5 w-3.5 text-violet-400" />
                    {ex.durationMinutes} Minutes
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                    <FileCheck2 className="h-3.5 w-3.5 text-indigo-400" />
                    {ex.questionCount} Questions
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                    <Award className="h-3.5 w-3.5 text-amber-400" />
                    {ex.totalMarks} Marks ({ex.passingPercent}% pass)
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                    {ex.negativeMarking > 0 ? `-${ex.negativeMarking} Neg.` : 'No Neg. Mark'}
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-white/10 space-y-3">
                {ex.userStats && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1 text-emerald-400 font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Best: {ex.userStats.bestScore}/{ex.userStats.maxScore}
                    </span>
                    <span className="text-slate-400">{ex.userStats.attempts} attempts</span>
                  </div>
                )}

                <Link
                  to={`/exams/${ex.id}/take`}
                  className="learnix-gradient-btn flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {ex.userStats ? 'Retake Exam' : 'Start Timed Exam'}
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
