import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { resolveR2Target } from '../lib/r2';
import { isNativeAndroidClient } from '../lib/bsaSecurity';
import {
  EffectiveEnrollmentState,
  EnrollmentTier,
  FREE_TRIAL_DURATION_DAYS,
  isPaidActiveEnrollment,
  resolveDiscountPercent,
  resolveEffectiveEnrollmentState,
  resolveOriginalPriceCents,
  resolvePaidPriceCents,
} from '../lib/courseAds';
import { optionalAuth, requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();

function formatCourseCard(
  course: {
    id: string;
    slug: string;
    title: string;
    subtitle: string;
    thumbnailUrl: string;
    coverUrl: string;
    instructorName: string;
    instructorTitle: string;
    className?: string | null;
    batchName?: string | null;
    level: string;
    priceCents: number;
    originalCents: number | null;
    isPremium: boolean;
    isFeatured: boolean;
    isPopular: boolean;
    totalDurationSec: number;
    ratingAvg: number;
    ratingCount: number;
    tagsJson: string;
    category: { id: string; name: string; slug: string; icon: string | null };
    chapters: Array<{ lessons: Array<{ id: string; isDemo: boolean }> }>;
    _count?: { enrollments?: number };
  },
  enrollmentMap?: Map<
    string,
    { progressPercent: number; completedLessons: number; state: EffectiveEnrollmentState }
  >
) {
  const totalLessons = course.chapters.reduce((sum, ch) => sum + ch.lessons.length, 0);
  const demoLessons = course.chapters.reduce(
    (sum, ch) => sum + ch.lessons.filter((l) => l.isDemo).length,
    0
  );
  const enrollment = enrollmentMap?.get(course.id);
  const paidPriceCents = resolvePaidPriceCents(course);
  const originalCents = resolveOriginalPriceCents(course, paidPriceCents);
  const discountPercent = resolveDiscountPercent(paidPriceCents, originalCents);
  const enrollmentCount = course._count?.enrollments ?? 0;
  const enrollmentTier: EnrollmentTier | null = enrollment ? enrollment.state.effectiveTier : null;
  const adsEnabled = Boolean(enrollment && enrollment.state.adsEnabled);
  const canUpgradeAdFree = Boolean(enrollment && enrollment.state.canUpgradeAdFree);

  return {
    id: course.id,
    slug: course.slug,
    title: course.title,
    subtitle: course.subtitle,
    thumbnailUrl: course.thumbnailUrl,
    coverUrl: course.coverUrl,
    instructorName: course.instructorName,
    instructorTitle: course.instructorTitle,
    className: course.className || null,
    batchName: course.batchName || null,
    level: course.level,
    priceCents: paidPriceCents,
    paidPriceCents,
    allowFreeEnrollment: false,
    originalCents,
    discountPercent,
    enrollmentCount,
    isPremium: true,
    isFeatured: course.isFeatured,
    isPopular: course.isPopular,
    totalDurationSec: course.totalDurationSec,
    totalLessons,
    demoLessons,
    ratingAvg: course.ratingAvg,
    ratingCount: course.ratingCount,
    tags: JSON.parse(course.tagsJson || '[]'),
    category: course.category,
    isEnrolled: Boolean(enrollment),
    enrollmentTier,
    adsEnabled: false,
    canUpgradeAdFree: false,
    trialActive: false,
    trialExpired: false,
    trialExpiresAt: null,
    trialRemainingSec: 0,
    progressPercent: enrollment?.progressPercent ?? 0,
    completedLessons: enrollment?.completedLessons ?? 0,
  };
}

const PLATFORM_TRACKS = [
  {
    key: 'acs',
    slug: 'acs',
    title: 'Acs',
    subtitle: 'Structured academic mastery & HSC/Admission tracks',
    sortOrder: 1,
  },
  {
    key: 'acs-future-school',
    slug: 'acs-future-school',
    title: 'Acs Future School',
    subtitle: 'SSC & Junior academic excellence programs by ACS Future School',
    sortOrder: 2,
  },
  {
    key: 'fahads-tutorial',
    slug: 'fahads-tutorial',
    title: "Fahad's Tutorial",
    subtitle: 'Concept-first lessons & academic mastery tracks',
    sortOrder: 3,
  },
  {
    key: 'redwans-method',
    slug: 'redwans-method',
    title: "Redwan's Method",
    subtitle: 'Focused problem-solving & exam strategy tracks',
    sortOrder: 4,
  },
  {
    key: 'hulkenstein',
    slug: 'hulkenistain',
    title: 'Hulkenistain',
    subtitle: 'High-impact science, math & admission preparation',
    sortOrder: 5,
  },
  {
    key: '10ms',
    slug: '10ms',
    title: '10MS',
    subtitle: '10 Minute School academic & skill courses',
    sortOrder: 6,
  },
  {
    key: 'udvash',
    slug: 'udvas',
    title: 'Udvas',
    subtitle: 'Board & admission preparation programs',
    sortOrder: 7,
  },
];

function normalizeCreatorPlatformKey(slug?: string | null, name?: string | null): string | null {
  const s = (slug || '').trim().toLowerCase();
  const n = (name || '').trim().toLowerCase();
  if (!s && !n) return null;
  if (s === 'academic' || s === 'general' || n === 'academic' || n === 'general') {
    return null;
  }
  // Check "Acs Future School" BEFORE "Acs" so "acs-future-school*" never collides with "acs"
  if (
    s === 'acs-future-school' ||
    s.startsWith('acs-future-school-') ||
    n.includes('future school') ||
    /\bafs\b/.test(n)
  ) {
    return 'acs-future-school';
  }
  if (s === 'acs' || n === 'acs' || n === 'apars' || n === 'apars classroom') {
    return 'acs';
  }
  if (s === 'fahads-tutorial' || s.startsWith('fahads-tutorial-') || n.includes('fahad')) {
    return 'fahads-tutorial';
  }
  if (s === 'redwans-method' || s.startsWith('redwans-method-') || n.includes('redwan')) {
    return 'redwans-method';
  }
  if (
    s === 'hulkenistain' ||
    s === 'hulkenstein' ||
    s.startsWith('hulken') ||
    n.includes('hulken')
  ) {
    return 'hulkenstein';
  }
  if (s === '10ms' || s.startsWith('10ms-') || n.includes('10ms') || n.includes('10 minute') || n.includes('ten minute')) {
    return '10ms';
  }
  if (s === 'udvas' || s === 'udvash' || s.startsWith('udvas') || n.includes('udvas')) {
    return 'udvash';
  }
  return s || slugifyCreatorName(n);
}

function resolveCourseCreatorKey(c: {
  category?: { slug?: string | null; name?: string | null } | null;
  instructorName?: string | null;
  title?: string | null;
}): string | null {
  // 1. Authoritative match: if the course is assigned to a specific Creator/Platform category, honor it exclusively
  const fromCategory = normalizeCreatorPlatformKey(c.category?.slug, c.category?.name);
  if (fromCategory) return fromCategory;

  // 2. Fallback only when a course sits under the generic "Academic" category
  const probe = `${c.instructorName || ''} ${c.title || ''}`.toLowerCase();
  if (probe.includes('future school') || /\bafs\b/.test(probe)) return 'acs-future-school';
  if (/\b(acs|apars)\b/.test(probe)) return 'acs';
  if (/\bfahad'?s?\b/.test(probe)) return 'fahads-tutorial';
  if (/\bredwan'?s?\b/.test(probe)) return 'redwans-method';
  if (/\bhulken/.test(probe)) return 'hulkenstein';
  if (/\b10\s*ms\b|10 minute/.test(probe)) return '10ms';
  if (/\budvash?\b/.test(probe)) return 'udvash';
  return null;
}

let platformCategoriesEnsured = false;

async function ensurePlatformCategories(): Promise<void> {
  if (platformCategoriesEnsured) return;
  try {
    for (const track of PLATFORM_TRACKS) {
      const existing =
        track.key === 'acs-future-school'
          ? await prisma.category.findFirst({
              where: {
                OR: [
                  { slug: track.slug },
                  { slug: { startsWith: 'acs-future-school-' } },
                  { name: { equals: track.title, mode: 'insensitive' } },
                ],
              },
            })
          : await prisma.category.findUnique({ where: { slug: track.slug } });

      if (existing) {
        await prisma.category.update({
          where: { id: existing.id },
          data: { sortOrder: track.sortOrder },
        });
      } else {
        await prisma.category.create({
          data: {
            name: track.title,
            slug: track.slug,
            description: track.subtitle,
            sortOrder: track.sortOrder,
          },
        });
      }
    }
    platformCategoriesEnsured = true;
  } catch (err) {
    console.warn('Could not ensure platform categories:', err);
  }
}

function normalizeAcademicText(raw: string): string {
  const bnDigits = '০১২৩৪৫৬৭৮৯';
  let out = raw;
  for (let i = 0; i < bnDigits.length; i++) {
    out = out.split(bnDigits[i]).join(String(i));
  }
  return out
    .replace(/এসএসসি|দাখিল/g, ' ssc ')
    .replace(/এইচএসসি|আলিম/g, ' hsc ')
    .replace(/অ্যাডমিশন|ভর্তি/g, ' admission ')
    .replace(/নবম/g, ' class 9 ')
    .replace(/অষ্টম/g, ' class 8 ')
    .replace(/সপ্তম/g, ' class 7 ')
    .replace(/ষষ্ঠ/g, ' class 6 ')
    .replace(/পঞ্চম/g, ' class 5 ')
    .replace(/ক্লাস/g, ' class ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function matchesBatchFilter(
  c: {
    batchName?: string | null;
    className?: string | null;
    title?: string | null;
    subtitle?: string | null;
    category?: { name?: string | null } | null;
    tags?: unknown;
  },
  batch: string
): boolean {
  if (!batch || batch.toLowerCase() === 'all') return true;
  const target = normalizeAcademicText(batch);
  if (!target) return true;
  const tokens = new Set<string>([target, target.replace(/\s+/g, '')]);
  const yrMatch = target.match(/^(hsc|ssc|dakhil|alim)\s*(?:20)?(\d{2})$/);
  if (yrMatch) {
    const examGroup = yrMatch[1] === 'dakhil' ? 'ssc' : yrMatch[1] === 'alim' ? 'hsc' : yrMatch[1];
    const yy = yrMatch[2];
    tokens.add(`${examGroup} ${yy}`);
    tokens.add(`${examGroup}${yy}`);
    tokens.add(`${examGroup} 20${yy}`);
    tokens.add(`${examGroup}20${yy}`);
    tokens.add(`${examGroup} batch 20${yy}`);
    if (examGroup === 'ssc') {
      tokens.add('class 10');
      tokens.add('class10');
    }
    if (examGroup === 'hsc') {
      tokens.add('class 11');
      tokens.add('class 12');
    }
  }
  const classMatch = target.match(/^class\s*(\d+)$/);
  if (classMatch) {
    tokens.add(`class ${classMatch[1]}`);
    tokens.add(`class${classMatch[1]}`);
  }
  const haystack = normalizeAcademicText(
    [
      c.batchName || '',
      c.className || '',
      c.title || '',
      c.subtitle || '',
      c.category?.name || '',
      ...(Array.isArray(c.tags) ? c.tags : []),
    ].join(' ')
  );
  const compact = haystack.replace(/\s+/g, '');
  for (const t of tokens) {
    if (haystack.includes(t) || compact.includes(t.replace(/\s+/g, ''))) {
      return true;
    }
  }
  return false;
}

router.get('/home', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    await ensurePlatformCategories();
    const batch = (req.query.batch as string)?.trim() || '';

    const [categories, courses, upcomingExams] = await Promise.all([
      prisma.category.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.course.findMany({
        where: { isPublished: true },
        include: {
          category: true,
          chapters: { select: { lessons: { select: { id: true, isDemo: true } } } },
          _count: { select: { enrollments: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      req.user
        ? prisma.exam.findMany({
            where: { isPublished: true },
            include: { _count: { select: { questions: true } } },
            orderBy: { scheduledStartAt: 'asc' },
            take: 6,
          })
        : Promise.resolve([]),
    ]);

    const enrollmentMap = new Map<
      string,
      { progressPercent: number; completedLessons: number; state: EffectiveEnrollmentState }
    >();
    let continueLearning: Array<ReturnType<typeof formatCourseCard> & { lastLessonId?: string }> = [];

    if (req.user) {
      const isAdminUser = req.user.role === 'ADMIN';
      const nowMs = Date.now();
      const enrollments = await prisma.enrollment.findMany({
        where: { userId: req.user.sub, status: 'ACTIVE' },
        orderBy: { lastAccessedAt: 'desc' },
      });
      for (const e of enrollments) {
        if (!isAdminUser && !isPaidActiveEnrollment(e)) continue;
        enrollmentMap.set(e.courseId, {
          progressPercent: e.progressPercent,
          completedLessons: e.completedLessons,
          state: resolveEffectiveEnrollmentState({ accessTier: 'PAID_AD_FREE' }, nowMs),
        });
      }

      const recentProgress = await prisma.playbackProgress.findMany({
        where: { userId: req.user.sub },
        include: { lesson: { include: { chapter: true } } },
        orderBy: { lastWatchedAt: 'desc' },
      });
      const lastLessonByCourse = new Map<string, string>();
      for (const p of recentProgress) {
        const cid = p.lesson.chapter.courseId;
        if (!lastLessonByCourse.has(cid)) lastLessonByCourse.set(cid, p.lessonId);
      }

      continueLearning = courses
        .filter((c) => enrollmentMap.has(c.id))
        .map((c) => ({
          ...formatCourseCard(c, enrollmentMap),
          lastLessonId: lastLessonByCourse.get(c.id),
        }));
    }

    const allFormatted = courses.map((c) => formatCourseCard(c, enrollmentMap));
    const formatted =
      batch && batch.toLowerCase() !== 'all'
        ? allFormatted.filter((c) => matchesBatchFilter(c, batch))
        : allFormatted;
    const freeDemoList = formatted.filter((c) => !c.isPremium || c.demoLessons > 0);
    const premiumList = formatted.filter((c) => c.isPremium);

    // Build strict, non-overlapping creator platform sections (including any custom creator categories in DB)
    const sectionTrackList: Array<{ key: string; slug: string; title: string; subtitle: string }> =
      PLATFORM_TRACKS.map((t) => ({
        key: t.key,
        slug: t.slug,
        title: t.title,
        subtitle: t.subtitle,
      }));
    const knownKeys = new Set(sectionTrackList.map((t) => t.key));
    for (const cat of categories) {
      const catKey = normalizeCreatorPlatformKey(cat.slug, cat.name);
      if (catKey && !knownKeys.has(catKey)) {
        knownKeys.add(catKey);
        sectionTrackList.push({
          key: catKey,
          slug: cat.slug,
          title: cat.name,
          subtitle: cat.description || `Courses published under ${cat.name}`,
        });
      }
    }

    const platformSections = sectionTrackList.map((track) => ({
      slug: track.slug,
      title: track.title,
      subtitle: track.subtitle,
      courses: formatted.filter((c) => resolveCourseCreatorKey(c) === track.key),
    }));

    const mostPurchasedList = [...formatted]
      .sort((a, b) => {
        if (b.enrollmentCount !== a.enrollmentCount) {
          return b.enrollmentCount - a.enrollmentCount;
        }
        if (a.isPopular !== b.isPopular) {
          return a.isPopular ? -1 : 1;
        }
        return b.ratingAvg - a.ratingAvg;
      })
      .slice(0, 8);

    return res.json({
      categories,
      featured: formatted.filter((c) => c.isFeatured),
      continueLearning,
      popular: mostPurchasedList,
      recentlyAdded: formatted.slice(0, 8),
      recommended: [...formatted].sort((a, b) => b.ratingAvg - a.ratingAvg).slice(0, 6),
      freeDemo: freeDemoList,
      premium: premiumList,
      platformSections,
      upcomingExams: upcomingExams.map((ex) => ({
        id: ex.id,
        title: ex.title,
        description: ex.description,
        examType: ex.examType,
        subject: ex.subject,
        durationMinutes: ex.durationMinutes,
        totalMarks: ex.totalMarks,
        negativeMarking: ex.negativeMarking,
        questionCount: ex._count.questions,
        scheduledStartAt: ex.scheduledStartAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const q = (req.query.q as string)?.trim() || '';
    const category = (req.query.category as string)?.trim() || '';
    const rawTier = (req.query.tier as string)?.trim() || ''; // free | premium
    const rawFree = (req.query.free as string)?.trim() || '';
    const tier =
      rawTier || (rawFree === 'true' ? 'free' : rawFree === 'false' ? 'premium' : '');
    const level = (req.query.level as string)?.trim() || '';
    const batch = (req.query.batch as string)?.trim() || '';
    const enrolledOnly = String(req.query.enrolled || '').toLowerCase() === 'true';

    const courses = await prisma.course.findMany({
      where: {
        isPublished: true,
        ...(category ? { category: { slug: category } } : {}),
        ...(tier === 'free' ? { isPremium: false } : {}),
        ...(tier === 'premium' ? { isPremium: true } : {}),
        ...(level ? { level } : {}),
      },
      include: {
        category: true,
        chapters: { select: { lessons: { select: { id: true, isDemo: true } } } },
        _count: { select: { enrollments: true } },
      },
      orderBy: [{ isFeatured: 'desc' }, { ratingAvg: 'desc' }],
    });

    const enrollmentMap = new Map<
      string,
      { progressPercent: number; completedLessons: number; state: EffectiveEnrollmentState }
    >();
    if (req.user) {
      const isAdminUser = req.user.role === 'ADMIN';
      const nowMs = Date.now();
      const enrollments = await prisma.enrollment.findMany({
        where: { userId: req.user.sub, status: 'ACTIVE' },
      });
      for (const e of enrollments) {
        if (!isAdminUser && !isPaidActiveEnrollment(e)) continue;
        enrollmentMap.set(e.courseId, {
          progressPercent: e.progressPercent,
          completedLessons: e.completedLessons,
          state: resolveEffectiveEnrollmentState({ accessTier: 'PAID_AD_FREE' }, nowMs),
        });
      }
    }

    let result = courses.map((c) => formatCourseCard(c, enrollmentMap));

    if (enrolledOnly) {
      result = result.filter((c) => c.isEnrolled);
    }

    if (batch && batch.toLowerCase() !== 'all') {
      result = result.filter((c) => matchesBatchFilter(c, batch));
    }

    if (q) {
      const lower = q.toLowerCase();
      result = result.filter(
        (c) =>
          c.title.toLowerCase().includes(lower) ||
          c.subtitle.toLowerCase().includes(lower) ||
          c.instructorName.toLowerCase().includes(lower) ||
          (c.batchName || '').toLowerCase().includes(lower) ||
          (c.className || '').toLowerCase().includes(lower) ||
          c.category.name.toLowerCase().includes(lower) ||
          c.tags.some((t: string) => t.toLowerCase().includes(lower))
      );
    }

    return res.json({ courses: result });
  } catch (err) {
    next(err);
  }
});

// Creators & Teachers catalog + dedicated creator detail lookup (shared by Web & Android)
const CREATOR_PROFILES = [
  {
    key: 'acs',
    slug: 'acs',
    name: 'ACS',
    kind: 'CREATOR' as const,
    keywords: ['acs', 'apars'],
    badgeBg: '#FFFFFF',
    accentColor: '#38BDF8',
  },
  {
    key: 'acs-future-school',
    slug: 'acs-future-school',
    name: 'ACS Future School',
    kind: 'CREATOR' as const,
    keywords: ['acs future school', 'future school'],
    badgeBg: '#FFFFFF',
    accentColor: '#0284C7',
  },
  {
    key: 'udvash',
    slug: 'udvash',
    name: 'Udvash',
    kind: 'CREATOR' as const,
    keywords: ['udvas', 'udvash'],
    badgeBg: '#FFFFFF',
    accentColor: '#EF4444',
  },
  {
    key: 'redwans-method',
    slug: 'redwans-method',
    name: "Redwan's Method",
    kind: 'CREATOR' as const,
    keywords: ['redwan', "redwan's"],
    badgeBg: '#FFFFFF',
    accentColor: '#0284C7',
  },
  {
    key: 'fahads-tutorial',
    slug: 'fahads-tutorial',
    name: "Fahad's Tutorial",
    kind: 'CREATOR' as const,
    keywords: ['fahad', "fahad's"],
    badgeBg: '#FFFFFF',
    accentColor: '#059669',
  },
  {
    key: '10ms',
    slug: '10ms',
    name: '10MS',
    kind: 'CREATOR' as const,
    keywords: ['10ms', '10 minute', 'ten minute'],
    badgeBg: '#FFFFFF',
    accentColor: '#E11D48',
  },
  {
    key: 'hulkenstein',
    slug: 'hulkenstein',
    name: 'Hulkenstein',
    kind: 'CREATOR' as const,
    keywords: ['hulkenistain', 'hulkenstein', 'hulken'],
    badgeBg: '#FFFFFF',
    accentColor: '#7C3AED',
  },
];

const TEACHER_PROFILES = [
  {
    slug: 'abhi-datta-tushar',
    name: 'Abhi Datta Tushar',
    kind: 'TEACHER' as const,
    keywords: ['abhi datta', 'abhi', 'tushar'],
    badgeBg: '#E2E8F0',
    accentColor: '#1E3A8A',
  },
  {
    slug: 'kazi-rakibul-hasan',
    name: 'Kazi Rakibul Hasan',
    kind: 'TEACHER' as const,
    keywords: ['kazi rakibul', 'rakibul hasan'],
    badgeBg: '#F1F5F9',
    accentColor: '#7F1D1D',
  },
  {
    slug: 'suhaib-sinan-aohin',
    name: 'Suhaib Sinan Aohin',
    kind: 'TEACHER' as const,
    keywords: ['suhaib', 'sinan', 'aohin'],
    badgeBg: '#E0F2FE',
    accentColor: '#0369A1',
  },
  {
    slug: 'dipit-saha',
    name: 'Dipit Saha',
    kind: 'TEACHER' as const,
    keywords: ['dipit saha', 'dipit'],
    badgeBg: '#FEF08A',
    accentColor: '#854D0E',
  },
  {
    slug: 'dr-fahad-ibna-mahfuz',
    name: 'Dr. Fahad Ibna Mahfuz',
    kind: 'TEACHER' as const,
    keywords: ['fahad ibna', 'mahfuz'],
    badgeBg: '#FED7AA',
    accentColor: '#7C2D12',
  },
  {
    slug: 'mottasin-pahlovi',
    name: 'Mottasin Pahlovi',
    kind: 'TEACHER' as const,
    keywords: ['mottasin', 'pahlovi'],
    badgeBg: '#DBEAFE',
    accentColor: '#1D4ED8',
  },
  {
    slug: 'al-fahim',
    name: 'Al Fahim',
    kind: 'TEACHER' as const,
    keywords: ['al fahim'],
    badgeBg: '#1E3A8A',
    accentColor: '#60A5FA',
  },
];

function slugifyCreatorName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeDisplayBatch(course: {
  batchName?: string | null;
  className?: string | null;
  title?: string | null;
}): string | null {
  const raw = (course.batchName || course.className || '').trim();
  const fmt = (s: string) =>
    s
      .replace(/\b(SSC|HSC)[\s'-]*20(\d{2})\b/i, (_, p1, p2) => `${p1.toUpperCase()} ${p2}`)
      .replace(/\b(SSC|HSC)[\s'-]*(\d{2})\b/i, (_, p1, p2) => `${p1.toUpperCase()} ${p2}`)
      .trim();
  if (raw) return fmt(raw).toUpperCase();
  const m = (course.title || '').match(/\b(HSC|SSC)[\s'-]*(?:20)?(\d{2})\b/i);
  if (m) return `${m[1].toUpperCase()} ${m[2]}`;
  const cm = (course.title || '').match(/\bClass[\s-]*(\d{1,2})\b/i);
  if (cm) return `CLASS ${cm[1]}`;
  if (/admission/i.test(course.title || '')) return 'ADMISSION';
  return null;
}

function courseMatchesProfile(
  c: ReturnType<typeof formatCourseCard>,
  profile: { key?: string; slug: string; name: string; kind: 'CREATOR' | 'TEACHER'; keywords: string[] }
): boolean {
  if (profile.kind === 'CREATOR') {
    const targetKey = profile.key || normalizeCreatorPlatformKey(profile.slug, profile.name) || profile.slug;
    return resolveCourseCreatorKey(c) === targetKey;
  }

  const haystack = [
    c.instructorName || '',
    c.instructorTitle || '',
    c.title || '',
    c.subtitle || '',
    ...(Array.isArray(c.tags) ? c.tags : []),
  ]
    .join(' ')
    .toLowerCase();
  return profile.keywords.some((kw) => haystack.includes(kw.toLowerCase()));
}

router.get('/creators', optionalAuth, async (_req: AuthRequest, res, next) => {
  try {
    const [categories, courses] = await Promise.all([
      prisma.category.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.course.findMany({
        where: { isPublished: true },
        include: {
          category: true,
          chapters: { select: { lessons: { select: { id: true, isDemo: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const formatted = courses.map((c) => formatCourseCard(c));

    // Include any custom Creator Categories from DB alongside the curated creator list
    const creatorList = [...CREATOR_PROFILES];
    const knownCreatorKeys = new Set(creatorList.map((cp) => cp.key));
    for (const cat of categories) {
      const catKey = normalizeCreatorPlatformKey(cat.slug, cat.name);
      if (catKey && !knownCreatorKeys.has(catKey)) {
        knownCreatorKeys.add(catKey);
        creatorList.push({
          key: catKey,
          slug: cat.slug,
          name: cat.name,
          kind: 'CREATOR',
          keywords: [cat.name.toLowerCase()],
          badgeBg: '#FFFFFF',
          accentColor: '#1570EF',
        });
      }
    }

    // Dynamically include any distinct real course instructors alongside curated teachers
    const teacherMap = new Map(TEACHER_PROFILES.map((t) => [t.slug, { ...t, avatarUrl: null as string | null }]));
    for (const rawCourse of courses) {
      const inst = (rawCourse.instructorName || '').trim();
      if (
        !inst ||
        /learnix|faculty|academic team|editorial|admin/i.test(inst) ||
        creatorList.some((cp) => cp.name.toLowerCase() === inst.toLowerCase())
      ) {
        continue;
      }
      const s = slugifyCreatorName(inst);
      if (s && !teacherMap.has(s)) {
        teacherMap.set(s, {
          slug: s,
          name: inst,
          kind: 'TEACHER',
          keywords: [inst.toLowerCase()],
          badgeBg: '#E2E8F0',
          accentColor: '#1E293B',
          avatarUrl: rawCourse.instructorAvatar || null,
        });
      } else if (s && teacherMap.has(s) && rawCourse.instructorAvatar) {
        teacherMap.get(s)!.avatarUrl = rawCourse.instructorAvatar;
      }
    }

    const creators = creatorList.map((cp) => {
      const matched = formatted.filter((c) => courseMatchesProfile(c, cp));
      const totalLessons = matched.reduce((sum, c) => sum + c.totalLessons, 0);
      return {
        slug: cp.slug,
        name: cp.name,
        kind: cp.kind,
        badgeBg: cp.badgeBg,
        accentColor: cp.accentColor,
        courseCount: matched.length,
        totalLessons,
      };
    });

    const teachers = Array.from(teacherMap.values()).map((tp) => {
      const matched = formatted.filter((c) => courseMatchesProfile(c, tp));
      const totalLessons = matched.reduce((sum, c) => sum + c.totalLessons, 0);
      return {
        slug: tp.slug,
        name: tp.name,
        kind: tp.kind,
        avatarUrl: tp.avatarUrl,
        badgeBg: tp.badgeBg,
        accentColor: tp.accentColor,
        courseCount: matched.length,
        totalLessons,
      };
    });

    return res.json({ creators, teachers });
  } catch (err) {
    next(err);
  }
});

router.get('/creators/:creatorSlug', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const rawSlug = String(req.params.creatorSlug || '').trim().toLowerCase();
    const courses = await prisma.course.findMany({
      where: { isPublished: true },
      include: {
        category: true,
        chapters: { select: { lessons: { select: { id: true, isDemo: true } } } },
        _count: { select: { enrollments: true } },
      },
      orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
    });

    const enrollmentMap = new Map<
      string,
      { progressPercent: number; completedLessons: number; state: EffectiveEnrollmentState }
    >();
    if (req.user) {
      const isAdminUser = req.user.role === 'ADMIN';
      const enrollments = await prisma.enrollment.findMany({
        where: { userId: req.user.sub, status: 'ACTIVE' },
      });
      for (const e of enrollments) {
        if (!isAdminUser && !isPaidActiveEnrollment(e)) continue;
        enrollmentMap.set(e.courseId, {
          progressPercent: e.progressPercent,
          completedLessons: e.completedLessons,
          state: resolveEffectiveEnrollmentState({ accessTier: 'PAID_AD_FREE' }),
        });
      }
    }

    const formatted = courses.map((c) => formatCourseCard(c, enrollmentMap));

    const normalizedSlugKey = normalizeCreatorPlatformKey(rawSlug, null);

    let profile: {
      key?: string;
      slug: string;
      name: string;
      kind: 'CREATOR' | 'TEACHER';
      keywords: string[];
      badgeBg: string;
      accentColor: string;
      avatarUrl?: string | null;
    } | null =
      CREATOR_PROFILES.find(
        (cp) => cp.slug === rawSlug || (normalizedSlugKey && cp.key === normalizedSlugKey)
      ) ||
      TEACHER_PROFILES.find((tp) => tp.slug === rawSlug) ||
      null;

    if (!profile) {
      const matchingCat = await prisma.category.findFirst({
        where: { slug: rawSlug },
      });
      if (matchingCat) {
        profile = {
          key: normalizeCreatorPlatformKey(matchingCat.slug, matchingCat.name) || matchingCat.slug,
          slug: matchingCat.slug,
          name: matchingCat.name,
          kind: 'CREATOR',
          keywords: [matchingCat.name.toLowerCase()],
          badgeBg: '#FFFFFF',
          accentColor: '#1570EF',
        };
      }
    }

    if (!profile) {
      for (const rawCourse of courses) {
        const inst = (rawCourse.instructorName || '').trim();
        if (inst && slugifyCreatorName(inst) === rawSlug) {
          profile = {
            slug: rawSlug,
            name: inst,
            kind: 'TEACHER',
            keywords: [inst.toLowerCase()],
            badgeBg: '#E2E8F0',
            accentColor: '#1E293B',
            avatarUrl: rawCourse.instructorAvatar || null,
          };
          break;
        }
      }
    }

    if (!profile) {
      const fallbackName = rawSlug
        .split('-')
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
        .join(' ');
      profile = {
        slug: rawSlug,
        name: fallbackName || 'Creator',
        kind: 'CREATOR',
        keywords: [rawSlug.replace(/-/g, ' ')],
        badgeBg: '#FFFFFF',
        accentColor: '#1570EF',
      };
    }

    const matchedCourses = formatted.filter((c) => courseMatchesProfile(c, profile!));
    const batchSet = new Set<string>();
    for (const c of matchedCourses) {
      const b = normalizeDisplayBatch(c);
      if (b) batchSet.add(b);
    }

    const totalLessons = matchedCourses.reduce((sum, c) => sum + c.totalLessons, 0);

    return res.json({
      creator: {
        slug: profile.slug,
        name: profile.name,
        kind: profile.kind,
        avatarUrl: profile.avatarUrl || null,
        badgeBg: profile.badgeBg,
        accentColor: profile.accentColor,
        courseCount: matchedCourses.length,
        totalLessons,
        batches: Array.from(batchSet),
      },
      courses: matchedCourses,
    });
  } catch (err) {
    next(err);
  }
});

// Public immutable media proxy strictly for course thumbnails & note resources (never private videos)
router.get('/media', async (req, res, next) => {
  try {
    const key = String(req.query.key || '').trim();
    if (!key || key.includes('..')) {
      return res.status(400).json({ error: 'Invalid media key' });
    }
    const target = resolveR2Target(key);
    const allowed =
      target.rawKey.startsWith('courses/') &&
      (target.rawKey.includes('/thumbnails/') || target.rawKey.includes('/resources/'));
    if (!allowed) {
      return res.status(403).json({ error: 'Media access forbidden' });
    }

    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

    if (target.client) {
      const obj = await target.client.send(
        new GetObjectCommand({ Bucket: target.bucketName, Key: target.rawKey })
      );
      if (obj.ContentType) res.setHeader('Content-Type', obj.ContentType);
      if (obj.ContentLength) res.setHeader('Content-Length', String(obj.ContentLength));
      if (obj.Body && typeof (obj.Body as any).pipe === 'function') {
        (obj.Body as NodeJS.ReadableStream).pipe(res);
        return;
      }
      if (obj.Body && typeof (obj.Body as any).transformToByteArray === 'function') {
        const bytes = await (obj.Body as any).transformToByteArray();
        return res.send(Buffer.from(bytes));
      }
      return res.status(404).json({ error: 'Media not found' });
    }

    const localPath = path.join(env.localStorageDir, target.rawKey);
    if (!fs.existsSync(localPath)) {
      return res.status(404).json({ error: 'Media not found' });
    }
    return res.sendFile(localPath);
  } catch (err) {
    next(err);
  }
});

router.get('/:slug', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const course = await prisma.course.findUnique({
      where: { slug: String(req.params.slug) },
      include: {
        category: true,
        subjects: {
          orderBy: { sortOrder: 'asc' },
          include: {
            chapters: {
              orderBy: { sortOrder: 'asc' },
              include: {
                lessons: {
                  where: { isPublished: true },
                  orderBy: [{ lectureNumber: 'asc' }, { sortOrder: 'asc' }],
                  include: {
                    videoAsset: {
                      select: {
                        processingStatus: true,
                        qualitiesJson: true,
                        subtitlesJson: true,
                        fileSizeBytes: true,
                      },
                    },
                  },
                },
              },
            },
            notes: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] },
            exams: {
              where: { isPublished: true },
              orderBy: { createdAt: 'desc' },
              include: { _count: { select: { questions: true } } },
            },
          },
        },
        chapters: {
          orderBy: { sortOrder: 'asc' },
          include: {
            lessons: {
              where: { isPublished: true },
              orderBy: [{ lectureNumber: 'asc' }, { sortOrder: 'asc' }],
              include: {
                videoAsset: {
                  select: {
                    processingStatus: true,
                    qualitiesJson: true,
                    subtitlesJson: true,
                    fileSizeBytes: true,
                  },
                },
              },
            },
          },
        },
        notes: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] },
        reviews: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          include: {
            user: { select: { id: true, fullName: true, avatarUrl: true } },
          },
        },
        exams: {
          where: { isPublished: true },
          include: { _count: { select: { questions: true } } },
        },
      },
    });

    if (!course || (!course.isPublished && req.user?.role !== 'ADMIN')) {
      return res.status(404).json({ error: 'Course not found' });
    }

    let isEnrolled = false;
    let enrollmentState: EffectiveEnrollmentState | null = null;
    let enrollmentProgress = 0;
    let userHasUsedTrial = false;
    const progressByLesson = new Map<string, { positionSec: number; completed: boolean }>();

    if (req.user) {
      const [enrollment, usedRegistryRow, usedTrialEnrollment] = await Promise.all([
        prisma.enrollment.findUnique({
          where: { userId_courseId: { userId: req.user.sub, courseId: course.id } },
        }),
        prisma.hardwareTrialRegistry.findFirst({
          where: {
            OR: [
              { firstUserId: req.user.sub },
              ...(req.user.deviceKeyHash ? [{ boundDeviceKeyHash: req.user.deviceKeyHash }] : []),
            ],
          },
          select: { id: true },
        }),
        prisma.enrollment.findFirst({
          where: { userId: req.user.sub, trialExpiresAt: { not: null } },
          select: { id: true },
        }),
      ]);

      userHasUsedTrial = Boolean(usedRegistryRow || usedTrialEnrollment);

      if (req.user.role === 'ADMIN') {
        isEnrolled = true;
        enrollmentState = resolveEffectiveEnrollmentState({ accessTier: 'PAID_AD_FREE' });
        enrollmentProgress = enrollment?.progressPercent ?? 0;
      } else if (isPaidActiveEnrollment(enrollment)) {
        isEnrolled = true;
        enrollmentState = resolveEffectiveEnrollmentState(enrollment!);
        enrollmentProgress = enrollment!.progressPercent;
      }

      const lessonIds = course.chapters.flatMap((ch) => ch.lessons.map((l) => l.id));
      const progresses = await prisma.playbackProgress.findMany({
        where: { userId: req.user.sub, lessonId: { in: lessonIds } },
      });
      for (const p of progresses) {
        progressByLesson.set(p.lessonId, { positionSec: p.positionSec, completed: p.completed });
      }
    }

    const totalLessons = course.chapters.reduce((sum, ch) => sum + ch.lessons.length, 0);
    const paidPriceCents = resolvePaidPriceCents(course);
    const resolvedOrigCents = resolveOriginalPriceCents(course, paidPriceCents);
    const discountPercent = resolveDiscountPercent(paidPriceCents, resolvedOrigCents);
    const enrollmentTier: EnrollmentTier | null = enrollmentState ? enrollmentState.effectiveTier : null;
    const adsEnabled = false;
    const canUpgradeAdFree = false;
    const nativeApp = isNativeAndroidClient(req);
    const entryAd = null;

    return res.json({
      course: {
        id: course.id,
        slug: course.slug,
        title: course.title,
        subtitle: course.subtitle,
        description: course.description,
        thumbnailUrl: course.thumbnailUrl,
        coverUrl: course.coverUrl,
        instructorName: course.instructorName,
        instructorTitle: course.instructorTitle,
        instructorAvatar: course.instructorAvatar,
        instructorBio: course.instructorBio,
        category: course.category,
        className: course.className || null,
        batchName: course.batchName || null,
        level: course.level,
        language: course.language,
        priceCents: paidPriceCents,
        paidPriceCents,
        allowFreeEnrollment: false,
        originalCents: resolvedOrigCents,
        discountPercent,
        isPremium: true,
        totalDurationSec: course.totalDurationSec,
        totalLessons,
        ratingAvg: course.ratingAvg,
        ratingCount: course.ratingCount,
        features: JSON.parse(course.featuresJson || '[]'),
        tags: JSON.parse(course.tagsJson || '[]'),
        isEnrolled,
        enrollmentTier,
        adsEnabled,
        canUpgradeAdFree,
        trialActive: enrollmentState?.trialActive ?? false,
        trialExpired: enrollmentState?.trialExpired ?? false,
        trialExpiresAt: enrollmentState?.trialExpiresAt ?? null,
        trialRemainingSec: enrollmentState?.trialRemainingSec ?? 0,
        trialAvailableOnPlatform: nativeApp,
        trialDays: FREE_TRIAL_DURATION_DAYS,
        userHasUsedTrial,
        entryAd,
        progressPercent: enrollmentProgress,
        subjects: course.subjects.map((sub) => ({
          id: sub.id,
          name: sub.name,
          sortOrder: sub.sortOrder,
          chapters: sub.chapters.map((ch) => ({
            id: ch.id,
            title: ch.title,
            description: ch.description,
            sortOrder: ch.sortOrder,
            lessons: ch.lessons.map((l) => {
              const canWatch = Boolean(l.isDemo || isEnrolled);
              const prog = progressByLesson.get(l.id);
              return {
                id: l.id,
                title: l.title,
                description: l.description,
                topic: l.topic || null,
                lectureNumber: l.lectureNumber,
                thumbnailUrl: l.thumbnailUrl || null,
                durationSec: l.durationSec,
                isDemo: l.isDemo,
                allowDownload: isNativeAndroidClient(req) && l.allowDownload && canWatch,
                canWatch,
                resources: canWatch ? JSON.parse(l.resourcesJson || '[]') : [],
                videoStatus: l.videoAsset?.processingStatus || 'READY',
                fileSizeBytes: l.videoAsset?.fileSizeBytes || 0,
                positionSec: prog?.positionSec ?? 0,
                completed: prog?.completed ?? false,
              };
            }),
          })),
          notes: sub.notes.map((n) => ({
            id: n.id,
            title: n.title,
            topic: n.topic || null,
            description: n.description || null,
            chapterId: n.chapterId || null,
            fileUrl: isEnrolled ? n.fileUrl || null : null,
            content: isEnrolled ? n.content || null : null,
            locked: !isEnrolled,
          })),
          exams: sub.exams.map((ex) => ({
            id: ex.id,
            title: ex.title,
            examType: ex.examType,
            durationMinutes: ex.durationMinutes,
            totalMarks: ex.totalMarks,
            questionCount: ex._count.questions,
          })),
        })),
        chapters: course.chapters.map((ch) => ({
          id: ch.id,
          subjectId: ch.subjectId || null,
          title: ch.title,
          description: ch.description,
          sortOrder: ch.sortOrder,
          lessons: ch.lessons.map((l) => {
            const canWatch = Boolean(l.isDemo || isEnrolled);
            const prog = progressByLesson.get(l.id);
            return {
              id: l.id,
              title: l.title,
              description: l.description,
              topic: l.topic || null,
              lectureNumber: l.lectureNumber,
              thumbnailUrl: l.thumbnailUrl || null,
              durationSec: l.durationSec,
              isDemo: l.isDemo,
              allowDownload: isNativeAndroidClient(req) && l.allowDownload && canWatch,
              canWatch,
              resources: canWatch ? JSON.parse(l.resourcesJson || '[]') : [],
              videoStatus: l.videoAsset?.processingStatus || 'READY',
              fileSizeBytes: l.videoAsset?.fileSizeBytes || 0,
              positionSec: prog?.positionSec ?? 0,
              completed: prog?.completed ?? false,
            };
          }),
        })),
        notes: course.notes.map((n) => ({
          id: n.id,
          subjectId: n.subjectId || null,
          chapterId: n.chapterId || null,
          title: n.title,
          topic: n.topic || null,
          description: n.description || null,
          fileUrl: isEnrolled ? n.fileUrl || null : null,
          content: isEnrolled ? n.content || null : null,
          locked: !isEnrolled,
        })),
        reviews: course.reviews,
        exams: course.exams.map((ex) => ({
          id: ex.id,
          title: ex.title,
          examType: ex.examType,
          durationMinutes: ex.durationMinutes,
          totalMarks: ex.totalMarks,
          questionCount: ex._count.questions,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:courseId/reviews', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({ rating: z.number().int().min(1).max(5), comment: z.string().min(5).max(1000) })
      .parse(req.body);

    const courseId = String(req.params.courseId);
    const review = await prisma.courseReview.upsert({
      where: { courseId_userId: { courseId, userId: req.user!.sub } },
      update: { rating: data.rating, comment: data.comment.trim() },
      create: {
        courseId,
        userId: req.user!.sub,
        rating: data.rating,
        comment: data.comment.trim(),
      },
      include: { user: { select: { id: true, fullName: true, avatarUrl: true } } },
    });

    const agg = await prisma.courseReview.aggregate({
      where: { courseId },
      _avg: { rating: true },
      _count: { rating: true },
    });

    await prisma.course.update({
      where: { id: courseId },
      data: {
        ratingAvg: Number((agg._avg.rating || 5).toFixed(1)),
        ratingCount: agg._count.rating,
      },
    });

    return res.status(201).json({ review });
  } catch (err) {
    next(err);
  }
});

export default router;
