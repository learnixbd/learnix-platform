import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  Download,
  Award,
  Bell,
  FileCheck2,
  TrendingUp,
  Smartphone,
  Trash2,
  Settings,
} from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip } from 'recharts';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface DashboardData {
  stats: {
    enrolledCourses: number;
    completedLessons: number;
    downloadedLessons: number;
    examsTaken: number;
    averageExamScore: number;
    averageCourseProgress: number;
    certificatesEarned: number;
  };
  enrolledCourses: Array<{
    enrollmentId: string;
    courseId: string;
    slug: string;
    title: string;
    thumbnailUrl: string;
    instructorName: string;
    categoryName: string;
    progressPercent: number;
    completedLessons: number;
    totalLessons: number;
  }>;
  downloads: Array<{
    id: string;
    lessonId: string;
    lessonTitle: string;
    courseTitle: string;
    expiresAt: string;
  }>;
  examHistory: Array<{
    id: string;
    examId: string;
    examTitle: string;
    examType: string;
    score: number;
    maxScore: number;
    accuracyPercent: number;
    passed: boolean;
    submittedAt: string;
  }>;
  upcomingExams: Array<{
    id: string;
    title: string;
    examType: string;
    durationMinutes: number;
    questionCount: number;
  }>;
  certificates: Array<{
    id: string;
    certificateCode: string;
    issuedAt: string;
    course: { title: string; slug: string; instructorName: string };
  }>;
  notifications: Array<{
    id: string;
    title: string;
    message: string;
    type: string;
    isRead: boolean;
    createdAt: string;
  }>;
}

interface DeviceSession {
  id: string;
  deviceId: string;
  deviceName: string;
  ipAddress: string | null;
  lastActiveAt: string;
  isCurrent: boolean;
}

export const StudentDashboardPage: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [data, setData] = useState<DashboardData | null>(null);
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [tab, setTab] = useState<'overview' | 'exams' | 'certificates' | 'settings'>('overview');
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [saveMsg, setSaveMsg] = useState('');

  const loadAll = async () => {
    try {
      const [dash, sess] = await Promise.all([
        apiFetch<DashboardData>('/student/dashboard'),
        apiFetch<{ sessions: DeviceSession[] }>('/auth/sessions'),
      ]);
      setData(dash);
      setSessions(sess.sessions);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    if (!user) {
      navigate('/auth');
      return;
    }
    setFullName(user.fullName);
    setBio(user.bio || '');
    loadAll();
  }, [user, navigate]);

  const markAllRead = async () => {
    await apiFetch('/student/notifications/read-all', { method: 'POST' });
    await loadAll();
  };

  const revokeSession = async (sessionId: string) => {
    await apiFetch(`/auth/sessions/${sessionId}`, { method: 'DELETE' });
    await loadAll();
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveMsg('');
    await apiFetch('/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({ fullName, bio }),
    });
    await refreshUser();
    setSaveMsg('Profile updated.');
  };

  if (!data) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl skeleton-shimmer" />
          ))}
        </div>
        <div className="h-80 rounded-3xl skeleton-shimmer" />
      </div>
    );
  }

  const chartData =
    data.examHistory.length > 0
      ? [...data.examHistory].reverse().map((h, i) => ({
          name: `Test ${i + 1}`,
          score: h.maxScore > 0 ? Math.round((h.score / h.maxScore) * 100) : 0,
        }))
      : [
          { name: 'Week 1', score: 62 },
          { name: 'Week 2', score: 74 },
          { name: 'Week 3', score: 81 },
          { name: 'Current', score: data.stats.averageCourseProgress || 85 },
        ];

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 pb-20 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-violet-300">
            Student Command Center
          </p>
          <h1 className="font-display text-3xl font-extrabold text-white mt-1">
            Welcome back, {user?.fullName}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 rounded-2xl border border-indigo-500/20 bg-[#0d1430] p-1">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'exams', label: 'Exam History' },
            { id: 'certificates', label: 'Certificates' },
            { id: 'settings', label: 'Account & Devices' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                tab === t.id ? 'bg-violet-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Enrolled Courses', value: data.stats.enrolledCourses, icon: BookOpen, color: 'text-indigo-400' },
          { label: 'Completed Lessons', value: data.stats.completedLessons, icon: CheckCircle2, color: 'text-emerald-400' },
          { label: 'Average Exam Score', value: `${data.stats.averageExamScore}%`, icon: TrendingUp, color: 'text-violet-400' },
          { label: 'Certificates Earned', value: data.stats.certificatesEarned, icon: Award, color: 'text-amber-400' },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="glass-card rounded-2xl p-5 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-400">{kpi.label}</p>
                <p className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1">
                  {kpi.value}
                </p>
              </div>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/5">
                <Icon className={`h-5 w-5 ${kpi.color}`} />
              </div>
            </div>
          );
        })}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Enrolled Courses + Performance Chart */}
          <div className="lg:col-span-2 space-y-6">
            <div className="glass-card rounded-3xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-bold text-white">Enrolled Courses</h2>
                <Link to="/" className="text-xs font-semibold text-violet-300 hover:text-violet-200">
                  Browse More →
                </Link>
              </div>
              {data.enrolledCourses.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">No courses enrolled yet.</p>
              ) : (
                <div className="space-y-3">
                  {data.enrolledCourses.map((c) => (
                    <Link
                      key={c.enrollmentId}
                      to={`/courses/${c.slug}`}
                      className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-2xl border border-white/5 bg-[#080d22] p-3.5 hover:border-violet-400/40 transition-colors"
                    >
                      <img
                        src={c.thumbnailUrl}
                        alt={c.title}
                        className="h-20 w-full sm:w-32 rounded-xl object-cover shrink-0"
                      />
                      <div className="flex-1 min-w-0 space-y-2">
                        <div>
                          <span className="text-[11px] font-semibold text-violet-300">{c.categoryName}</span>
                          <h3 className="font-display text-sm font-bold text-white truncate">{c.title}</h3>
                          <p className="text-xs text-slate-400">{c.instructorName}</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="h-1.5 flex-1 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-400"
                              style={{ width: `${c.progressPercent}%` }}
                            />
                          </div>
                          <span className="text-xs font-semibold text-slate-300">
                            {Math.round(c.progressPercent)}%
                          </span>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {/* Learning Momentum Chart */}
            <div className="glass-card rounded-3xl p-6 space-y-4">
              <h2 className="font-display text-xl font-bold text-white">Performance Trajectory</h2>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <defs>
                      <linearGradient id="learnixArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#7c3aed" stopOpacity={0.5} />
                        <stop offset="95%" stopColor="#7c3aed" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} />
                    <YAxis stroke="#94a3b8" fontSize={12} domain={[0, 100]} unit="%" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0b1129',
                        borderColor: 'rgba(139,92,246,0.35)',
                        borderRadius: 12,
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="score"
                      stroke="#8b5cf6"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#learnixArea)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Right Column: Notifications + Downloads + Upcoming Exams */}
          <div className="space-y-6">
            <div className="glass-card rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-violet-400" />
                  <h3 className="font-display text-base font-bold text-white">Notifications</h3>
                </div>
                <button onClick={markAllRead} className="text-[11px] font-semibold text-violet-300">
                  Mark all read
                </button>
              </div>
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {data.notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`rounded-xl p-3 text-xs border ${
                      n.isRead
                        ? 'border-white/5 bg-white/[0.02] text-slate-400'
                        : 'border-violet-500/30 bg-violet-500/10 text-slate-200'
                    }`}
                  >
                    <div className="font-semibold text-white">{n.title}</div>
                    <p className="mt-0.5 leading-relaxed">{n.message}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="glass-card rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Download className="h-4 w-4 text-emerald-400" />
                  <h3 className="font-display text-base font-bold text-white">Offline Downloads</h3>
                </div>
                <Link to="/downloads" className="text-xs font-semibold text-violet-300">
                  Manage →
                </Link>
              </div>
              <p className="text-xs text-slate-400">
                {data.stats.downloadedLessons} active encrypted offline licenses on your account.
              </p>
            </div>

            <div className="glass-card rounded-3xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-indigo-400" />
                <h3 className="font-display text-base font-bold text-white">Upcoming Exams</h3>
              </div>
              <div className="space-y-2">
                {data.upcomingExams.slice(0, 3).map((ex) => (
                  <Link
                    key={ex.id}
                    to={`/exams/${ex.id}/take`}
                    className="block rounded-xl bg-[#080d22] border border-white/5 p-3 hover:border-violet-400/40"
                  >
                    <div className="text-xs font-semibold text-white truncate">{ex.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {ex.durationMinutes} min · {ex.questionCount} questions
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'exams' && (
        <div className="glass-card rounded-3xl p-6 space-y-4">
          <h2 className="font-display text-xl font-bold text-white">Examination History</h2>
          {data.examHistory.length === 0 ? (
            <p className="text-sm text-slate-400">You have not completed any exams yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-white/10 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="py-3 pr-4">Exam</th>
                    <th className="py-3 pr-4">Score</th>
                    <th className="py-3 pr-4">Accuracy</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3">Analytics</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {data.examHistory.map((a) => (
                    <tr key={a.id}>
                      <td className="py-3.5 pr-4 font-medium text-white">{a.examTitle}</td>
                      <td className="py-3.5 pr-4 text-slate-200">
                        {a.score} / {a.maxScore}
                      </td>
                      <td className="py-3.5 pr-4 text-violet-300">{a.accuracyPercent}%</td>
                      <td className="py-3.5 pr-4">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            a.passed
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {a.passed ? 'Passed' : 'Review'}
                        </span>
                      </td>
                      <td className="py-3.5">
                        <Link
                          to={`/exams/results/${a.id}`}
                          className="text-xs font-semibold text-violet-300 hover:text-violet-200"
                        >
                          View Report →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'certificates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {data.certificates.length === 0 ? (
            <div className="glass-panel rounded-3xl p-10 text-center md:col-span-2">
              <Award className="mx-auto h-10 w-10 text-violet-400" />
              <p className="mt-2 font-display text-lg font-bold text-white">No Certificates Yet</p>
              <p className="text-sm text-slate-400">Complete 100% of any enrolled course to unlock a verified certificate.</p>
            </div>
          ) : (
            data.certificates.map((cert) => (
              <div
                key={cert.id}
                className="relative overflow-hidden rounded-3xl border border-violet-500/35 bg-gradient-to-br from-[#121942] via-[#0c112d] to-[#1a1345] p-7 space-y-4 shadow-2xl"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-widest text-violet-300">
                    Learnix Verified Certificate
                  </span>
                  <Award className="h-6 w-6 text-amber-400" />
                </div>
                <div>
                  <p className="text-xs text-slate-400">Awarded to {user?.fullName}</p>
                  <h3 className="font-display text-xl font-extrabold text-white mt-1">
                    {cert.course.title}
                  </h3>
                  <p className="text-xs text-slate-300 mt-1">Instructor: {cert.course.instructorName}</p>
                </div>
                <div className="flex items-center justify-between pt-4 border-t border-white/10 text-xs">
                  <span className="font-mono text-violet-200">{cert.certificateCode}</span>
                  <button
                    onClick={() => window.print()}
                    className="rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1.5 font-semibold text-white"
                  >
                    Print / PDF
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={saveProfile} className="glass-card rounded-3xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Settings className="h-5 w-5 text-violet-400" />
              <h2 className="font-display text-lg font-bold text-white">Account Profile</h2>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Full Name</label>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3.5 py-2.5 text-sm text-white outline-none focus:border-violet-400"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Bio</label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3.5 py-2.5 text-sm text-white outline-none focus:border-violet-400"
              />
            </div>
            <button type="submit" className="learnix-gradient-btn rounded-xl px-5 py-2.5 text-sm font-semibold text-white">
              Save Changes
            </button>
            {saveMsg && <p className="text-xs text-emerald-400">{saveMsg}</p>}
          </form>

          <div className="glass-card rounded-3xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Smartphone className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-lg font-bold text-white">Active Device Sessions</h2>
            </div>
            <div className="space-y-3">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#080d22] p-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-white truncate">{s.deviceName}</span>
                      {s.isCurrent && (
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          Current
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Device ID: {s.deviceId.slice(0, 18)} · Active {new Date(s.lastActiveAt).toLocaleString()}
                    </p>
                  </div>
                  {!s.isCurrent && (
                    <button
                      onClick={() => revokeSession(s.id)}
                      className="rounded-lg border border-rose-500/30 p-2 text-rose-300 hover:bg-rose-500/15"
                      title="Revoke session"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
