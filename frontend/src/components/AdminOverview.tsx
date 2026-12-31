import { ArrowRight, ArrowUpRight, BookOpen, CircleDollarSign, GraduationCap, Layers3, LockKeyhole, Plus, ReceiptText, Users, Video } from 'lucide-react';
import { formatPrice } from '../lib/api';
import type { WorkspaceTab } from './AdminWorkspace';
interface Props {
  isDark: boolean;
  metrics: { totalStudents: number; totalCourses: number; totalEnrollments: number; totalRevenueCents: number; totalTransactions: number };
  recentPayments: Array<{ id: string; finalCents: number; createdAt: string; user: { fullName: string; email: string }; course: { title: string } }>;
  recentAccessLogs: Array<{ id: string; action: string; granted: boolean; reason: string | null; createdAt: string; user?: { email: string } | null; lesson: { title: string } }>;
  courses: Array<{ title: string; isPublished: boolean }>;
  teacherCount: number;
  onNavigate: (tab: WorkspaceTab) => void;
  onCreateCourse: () => void;
}
const dateLabel = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
export const AdminOverview = ({ isDark, metrics, recentPayments, recentAccessLogs, courses, teacherCount, onNavigate, onCreateCourse }: Props) => {
  const published = courses.filter((course) => course.isPublished).length;
  const drafts = courses.length - published;
  const share = courses.length ? Math.round(published / courses.length * 100) : 0;
  const card = 'rounded-2xl border border-[var(--aw-border)] bg-[var(--aw-surface)]';
  const muted = 'text-[var(--aw-muted)]';
  const tiles = [
    { label: 'Total revenue', value: formatPrice(metrics.totalRevenueCents), detail: metrics.totalTransactions + ' recorded payments', icon: CircleDollarSign, tone: 'bg-violet-100 text-violet-600' },
    { label: 'Students', value: metrics.totalStudents.toLocaleString(), detail: 'Your learning community', icon: Users, tone: 'bg-sky-100 text-sky-600' },
    { label: 'Courses', value: metrics.totalCourses.toLocaleString(), detail: published + ' published in your library', icon: BookOpen, tone: 'bg-amber-100 text-amber-600' },
    { label: 'Enrollments', value: metrics.totalEnrollments.toLocaleString(), detail: 'Recorded course enrollments', icon: GraduationCap, tone: 'bg-emerald-100 text-emerald-600' },
  ];
  return <div className="space-y-5">
    <section className="relative overflow-hidden rounded-[22px] bg-[#202038] px-6 py-7 text-white sm:p-8">
      <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-44 size-96 rounded-full border-[55px] border-violet-300/[0.04]" />
      <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
        <div className="max-w-xl">
          <p className="mb-3 flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[.2em] text-violet-300"><Layers3 className="size-3.5" /> A space for great learning</p>
          <h2 className="text-2xl font-semibold leading-tight tracking-[-.7px] sm:text-[29px]">Your next great lesson starts here.</h2>
          <p className="mt-3 max-w-md text-xs leading-6 text-[#aaa7c0]">Bring your courses, teachers, and students together. Everything you need to keep learning moving.</p>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <button type="button" onClick={onCreateCourse} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-xs font-semibold text-[#343047] hover:bg-violet-50"><Plus className="size-4" /> Create a course</button>
            <button type="button" onClick={() => onNavigate('r2-upload')} className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-xs text-violet-100 hover:bg-white/10"><Video className="size-4" /> Upload a video</button>
          </div>
        </div>
        <div className="shrink-0 rounded-2xl border border-white/10 bg-white/[.035] p-5 lg:w-52">
          <p className="flex items-center justify-between text-[9px] uppercase tracking-widest text-[#b5afce]">Your faculty <GraduationCap className="size-4 text-violet-300" /></p>
          <p className="mt-4 text-4xl font-medium">{teacherCount}<span className="ml-2 text-xs font-normal text-[#aaa7c0]">teachers</span></p>
          <button onClick={() => onNavigate('creators')} className="mt-4 flex w-full items-center justify-between border-t border-white/10 pt-4 text-[11px] text-violet-200">Manage your people <ArrowUpRight className="size-3.5" /></button>
        </div>
      </div>
    </section>
    <section aria-label="Platform metrics" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {tiles.map(({ label, value, detail, icon: Icon, tone }) => <div key={label} className={card + ' p-4 sm:p-5'}>
        <div className="mb-5 flex items-center justify-between gap-2"><span className={'text-[11px] font-medium ' + muted}>{label}</span><span className={'grid size-8 shrink-0 place-items-center rounded-xl ' + tone}><Icon className="size-4" /></span></div>
        <p className="break-words text-[23px] font-semibold leading-tight tracking-[-.8px] sm:text-[27px]">{value}</p><p className={'mt-2 text-[10px] leading-5 ' + muted}>{detail}</p>
      </div>)}
    </section>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(260px,1fr)]">
      <section className={card + ' min-w-0 overflow-hidden'}>
        <div className="flex items-center justify-between gap-3 border-b border-[var(--aw-border)] px-5 py-5"><div><h2 className="text-sm font-semibold">Recent transactions</h2><p className={'mt-1 text-[11px] ' + muted}>The latest payments across your platform.</p></div><ReceiptText className="size-5 text-[var(--aw-accent)]" /></div>
        {recentPayments.length ? <div className="px-5">
          <div className={'hidden grid-cols-[minmax(0,1fr)_100px_55px] gap-3 py-3 text-[9px] uppercase tracking-wider sm:grid ' + muted}><span>Learner / course</span><span className="text-right">Amount</span><span className="text-right">Date</span></div>
          {recentPayments.slice(0, 6).map((payment) => <div key={payment.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-[var(--aw-border)] py-4 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_100px_55px]"><div className="min-w-0"><p className="truncate text-xs font-semibold">{payment.user.fullName || payment.user.email}</p><p className={'mt-1 truncate text-[10px] ' + muted}>{payment.course.title}</p></div><p className="text-right text-xs font-semibold tabular-nums">{formatPrice(payment.finalCents)}</p><time dateTime={payment.createdAt} className={'hidden text-right text-[10px] sm:block ' + muted}>{dateLabel(payment.createdAt)}</time></div>)}
        </div> : <div className={'px-6 py-16 text-center text-xs ' + muted}>Your recent payments will appear here.</div>}
      </section>
      <div className="space-y-5">
        <section className={card + ' p-5'}><div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Course readiness</h2><button type="button" aria-label="Manage courses" onClick={() => onNavigate('courses')} className="rounded-lg p-1 text-[var(--aw-accent)]"><ArrowUpRight className="size-4" /></button></div><div className="mt-5 flex items-end justify-between"><p><strong className="text-3xl font-semibold">{published}</strong><span className={'ml-2 text-[11px] ' + muted}>published courses</span></p><span className="text-xs text-[var(--aw-accent)]">{share}%</span></div><progress aria-label="Published share of course library" value={share} max={100} className="mt-4 h-2 w-full overflow-hidden rounded-full accent-violet-500" /><div className={'mt-3 flex justify-between text-[10px] ' + muted}><span>{published} published</span><span>{drafts} drafts</span></div></section>
        <section className={card + ' p-5'}><h2 className="mb-3 text-sm font-semibold">Useful shortcuts</h2>{[
          { title: 'Manage teachers', detail: 'People behind your lessons', icon: Users, tab: 'creators' as const },
          { title: 'Build an assessment', detail: 'Give learning a checkpoint', icon: GraduationCap, tab: 'exams' as const },
          { title: 'Student community', detail: 'Manage learners and access', icon: BookOpen, tab: 'students' as const },
        ].map(({ title, detail, icon: Icon, tab }) => <button key={tab} type="button" onClick={() => onNavigate(tab)} className="group flex w-full items-center gap-3 rounded-xl py-3 text-left"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--aw-soft)] text-[var(--aw-accent)]"><Icon className="size-4" /></span><span className="min-w-0 flex-1"><strong className="block text-[11px] font-semibold">{title}</strong><span className={'mt-1 block text-[10px] ' + muted}>{detail}</span></span><ArrowRight className={'size-3.5 transition-transform group-hover:translate-x-1 ' + muted} /></button>)}</section>
      </div>
    </div>
    <section className={card + ' overflow-hidden'}><div className="flex items-center justify-between border-b border-[var(--aw-border)] px-5 py-5"><div><h2 className="text-sm font-semibold">Learning access activity</h2><p className={'mt-1 text-[11px] ' + muted}>Recent lesson access records.</p></div><LockKeyhole className={'size-4 ' + muted} /></div>
      {recentAccessLogs.length ? <div className="grid gap-x-7 px-5 sm:grid-cols-2">{recentAccessLogs.slice(0, 6).map((log) => <div key={log.id} className="flex items-center gap-3 border-b border-[var(--aw-border)] py-4"><span className={'grid size-8 shrink-0 place-items-center rounded-full ' + (log.granted ? isDark ? 'bg-emerald-400/10 text-emerald-300' : 'bg-emerald-50 text-emerald-600' : isDark ? 'bg-amber-400/10 text-amber-300' : 'bg-amber-50 text-amber-600')}><LockKeyhole className="size-3.5" /></span><div className="min-w-0 flex-1"><p className="truncate text-[11px] font-semibold">{log.user?.email || 'Guest learner'}</p><p className={'mt-1 truncate text-[10px] ' + muted}>{log.granted ? 'Allowed' : 'Denied'} · {log.lesson.title}</p></div><time dateTime={log.createdAt} className={'shrink-0 text-[10px] ' + muted}>{dateLabel(log.createdAt)}</time></div>)}</div> : <div className={'px-6 py-12 text-center text-xs ' + muted}>Learning access records will appear here.</div>}
    </section>
  </div>;
};
