import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { resolveR2Target } from '../lib/r2';
import {
  detectDocumentFormatLabel,
  resolveAndSealDocument,
} from '../lib/secureDocService';
import { isNativeAndroidClient } from '../lib/bsaSecurity';
import {
  EffectiveEnrollmentState,
  EnrollmentTier,
  isPaidActiveEnrollment,
  resolveDiscountPercent,
  resolveEffectiveEnrollmentState,
  resolveOriginalPriceCents,
  resolvePaidPriceCents,
} from '../lib/courseAds';
import { optionalAuth, requireAuth, AuthRequest } from '../middleware/auth';
import {
  getOrComputeCatalogCache,
  getMediaFromEdgeCache,
  primeMediaEdgeCache,
  sendEdgeCachedJson,
} from '../lib/edgeCache';
import { resolveMediaContentType } from '../lib/hlsCdn';
import {
  doesCourseBelongToCreator,
  doesCourseBelongToTeacher,
  getAllCreatorDirectoryEntries,
  normalizeCreatorPlatformKey,
  ParsedCreatorProfile,
  slugifyCreator,
} from '../services/creatorDirectory';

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
    progressPercent: enrollment?.progressPercent ?? 0,
    completedLessons: enrollment?.completedLessons ?? 0,
  };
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
  if (!haystack) return false;

  const hasExactPhrase = (phrase: string): boolean => {
    const clean = phrase.trim().replace(/\s+/g, ' ');
    if (!clean) return false;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*');
    return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(haystack);
  };

  // Strict exam+year matching (e.g. "HSC 28" ONLY matches HSC 28 / HSC 2028, NEVER HSC 27 via "Class 11/12" or "SSC 26" via "Class 10")
  const yrMatch = target.match(/^(hsc|ssc|dakhil|alim)\s*(?:20)?(\d{2})$/);
  if (yrMatch) {
    const examGroup = yrMatch[1] === 'dakhil' ? 'ssc' : yrMatch[1] === 'alim' ? 'hsc' : yrMatch[1];
    const yy = yrMatch[2];
    const yearPatterns = [
      `${examGroup} ${yy}`,
      `${examGroup}${yy}`,
      `${examGroup} 20${yy}`,
      `${examGroup}20${yy}`,
      `${examGroup} batch ${yy}`,
      `${examGroup} batch 20${yy}`,
    ];
    return yearPatterns.some(hasExactPhrase);
  }

  const classMatch = target.match(/^class\s*(\d{1,2})$/);
  if (classMatch) {
    return hasExactPhrase(`class ${classMatch[1]}`) || hasExactPhrase(`class${classMatch[1]}`);
  }

  return hasExactPhrase(target);
}

async function loadCachedPublishedCatalog() {
  return getOrComputeCatalogCache('catalog:base-v1', 60_000, async () => {
    const [directory, categories, courses] = await Promise.all([
      getAllCreatorDirectoryEntries(false),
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
    ]);
    return { directory, categories, courses };
  });
}

router.get('/home', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const batch = (req.query.batch as string)?.trim() || '';

    const [baseCatalog, upcomingExams] = await Promise.all([
      loadCachedPublishedCatalog(),
      req.user
        ? prisma.exam.findMany({
            where: { isPublished: true },
            include: { _count: { select: { questions: true } } },
            orderBy: { scheduledStartAt: 'asc' },
            take: 6,
          })
        : Promise.resolve([]),
    ]);

    const { directory, categories, courses } = baseCatalog.data;

    const enrollmentMap = new Map<
      string,
      { progressPercent: number; completedLessons: number; state: EffectiveEnrollmentState }
    >();
    let continueLearning: Array<ReturnType<typeof formatCourseCard> & { lastLessonId?: string }> = [];

    if (req.user) {
      const isAdminUser = req.user.role === 'ADMIN';
      const nowMs = Date.now();
      const [enrollments, recentProgress] = await Promise.all([
        prisma.enrollment.findMany({
          where: { userId: req.user.sub, status: 'ACTIVE' },
          orderBy: { lastAccessedAt: 'desc' },
        }),
        prisma.playbackProgress.findMany({
          where: { userId: req.user.sub },
          include: { lesson: { include: { chapter: true } } },
          orderBy: { lastWatchedAt: 'desc' },
        }),
      ]);
      for (const e of enrollments) {
        if (!isAdminUser && !isPaidActiveEnrollment(e)) continue;
        enrollmentMap.set(e.courseId, {
          progressPercent: e.progressPercent,
          completedLessons: e.completedLessons,
          state: resolveEffectiveEnrollmentState({ accessTier: 'PAID_AD_FREE' }, nowMs),
        });
      }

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

    // Build dynamic Home Page Creator Platform Sections directly from Admin-managed Creator Profiles
    const homeCreatorTracks: ParsedCreatorProfile[] = directory.creators.filter((cp) => cp.showOnHome);
    const coveredCategoryIds = new Set(
      directory.creators.map((cp) => cp.categoryId).filter((v): v is string => Boolean(v))
    );
    const coveredPlatformKeys = new Set(
      directory.creators
        .map((cp) => normalizeCreatorPlatformKey(cp.slug, cp.name))
        .filter((v): v is string => Boolean(v))
    );

    // Include any newly auto-created non-Academic DB category that doesn't have a CreatorProfile row yet
    for (const cat of categories) {
      const catKey = normalizeCreatorPlatformKey(cat.slug, cat.name);
      if (catKey && !coveredCategoryIds.has(cat.id) && !coveredPlatformKeys.has(catKey)) {
        coveredPlatformKeys.add(catKey);
        homeCreatorTracks.push({
          id: cat.id,
          kind: 'CREATOR',
          name: cat.name,
          slug: cat.slug,
          subtitle: cat.description || `Courses published under ${cat.name}`,
          bio: null,
          avatarUrl: cat.icon || null,
          badgeBg: '#FFFFFF',
          accentColor: '#1570EF',
          keywords: [cat.name.toLowerCase()],
          courseIds: [],
          categoryId: cat.id,
          showOnHome: true,
          isActive: true,
          sortOrder: 999,
          storageKey: null,
        });
      }
    }

    const platformSections = homeCreatorTracks.map((track) => ({
      slug: track.slug,
      title: track.name,
      subtitle: track.subtitle || undefined,
      avatarUrl: track.avatarUrl || null,
      courses: formatted.filter((c) => doesCourseBelongToCreator(c, track)),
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

    return sendEdgeCachedJson(
      req,
      res,
      {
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
      },
      {
        isPublic: !req.user,
        browserMaxAgeSec: 25,
        edgeMaxAgeSec: 120,
        swrSec: 600,
        cacheHit: baseCatalog.hit,
      }
    );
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

    const baseCatalog = await loadCachedPublishedCatalog();
    const sortedCourses = [...baseCatalog.data.courses]
      .filter((c) => {
        if (category && c.category?.slug !== category) return false;
        if (tier === 'free' && c.isPremium) return false;
        if (tier === 'premium' && !c.isPremium) return false;
        if (level && c.level !== level) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
        return b.ratingAvg - a.ratingAvg;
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

    let result = sortedCourses.map((c) => formatCourseCard(c, enrollmentMap));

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

    return sendEdgeCachedJson(
      req,
      res,
      { courses: result },
      {
        isPublic: !req.user && !enrolledOnly,
        browserMaxAgeSec: 25,
        edgeMaxAgeSec: 120,
        swrSec: 600,
        cacheHit: baseCatalog.hit,
      }
    );
  } catch (err) {
    next(err);
  }
});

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

router.get('/creators', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const cached = await getOrComputeCatalogCache('creators:directory-v1', 60_000, async () => {
      const base = await loadCachedPublishedCatalog();
      const { directory, categories, courses } = base.data;
      const formatted = courses.map((c) => formatCourseCard(c));

      const creatorProfiles: ParsedCreatorProfile[] = [...directory.creators];
      const coveredCatIds = new Set(
        creatorProfiles.map((cp) => cp.categoryId).filter((v): v is string => Boolean(v))
      );
      const coveredKeys = new Set(
        creatorProfiles
          .map((cp) => normalizeCreatorPlatformKey(cp.slug, cp.name))
          .filter((v): v is string => Boolean(v))
      );

      for (const cat of categories) {
        const catKey = normalizeCreatorPlatformKey(cat.slug, cat.name);
        if (catKey && !coveredCatIds.has(cat.id) && !coveredKeys.has(catKey)) {
          coveredKeys.add(catKey);
          creatorProfiles.push({
            id: cat.id,
            kind: 'CREATOR',
            name: cat.name,
            slug: cat.slug,
            subtitle: cat.description || null,
            bio: null,
            avatarUrl: cat.icon || null,
            badgeBg: '#FFFFFF',
            accentColor: '#1570EF',
            keywords: [cat.name.toLowerCase()],
            courseIds: [],
            categoryId: cat.id,
            showOnHome: true,
            isActive: true,
            sortOrder: 999,
            storageKey: null,
          });
        }
      }

      const creators = creatorProfiles.map((cp) => {
        const matched = formatted.filter((c) => doesCourseBelongToCreator(c, cp));
        const totalLessons = matched.reduce((sum, c) => sum + c.totalLessons, 0);
        return {
          id: cp.id,
          slug: cp.slug,
          name: cp.name,
          subtitle: cp.subtitle,
          bio: cp.bio,
          kind: 'CREATOR' as const,
          avatarUrl: cp.avatarUrl,
          badgeBg: cp.badgeBg,
          accentColor: cp.accentColor,
          courseCount: matched.length,
          totalLessons,
        };
      });

      const teachers = directory.teachers.map((tp) => {
        const matched = formatted.filter((c) => doesCourseBelongToTeacher(c, tp));
        const totalLessons = matched.reduce((sum, c) => sum + c.totalLessons, 0);
        return {
          id: tp.id,
          slug: tp.slug,
          name: tp.name,
          subtitle: tp.subtitle,
          bio: tp.bio,
          kind: 'TEACHER' as const,
          avatarUrl: tp.avatarUrl,
          badgeBg: tp.badgeBg,
          accentColor: tp.accentColor,
          courseCount: matched.length,
          totalLessons,
        };
      });

      return { creators, teachers };
    });

    return sendEdgeCachedJson(req, res, cached.data, {
      isPublic: true,
      browserMaxAgeSec: 30,
      edgeMaxAgeSec: 180,
      swrSec: 600,
      cacheHit: cached.hit,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/creators/:creatorSlug', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const rawSlug = String(req.params.creatorSlug || '').trim().toLowerCase();
    const baseCatalog = await loadCachedPublishedCatalog();
    const { directory, categories, courses } = baseCatalog.data;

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

    const sortedRaw = [...courses].sort((a, b) => {
      if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
      return b.createdAt.getTime() - a.createdAt.getTime();
    });
    const formatted = sortedRaw.map((c) => formatCourseCard(c, enrollmentMap));

    const normalizedSlugKey = normalizeCreatorPlatformKey(rawSlug, null);

    let profile: ParsedCreatorProfile | null =
      directory.creators.find(
        (cp) =>
          cp.slug === rawSlug ||
          (normalizedSlugKey &&
            normalizeCreatorPlatformKey(cp.slug, cp.name) === normalizedSlugKey)
      ) ||
      directory.teachers.find((tp) => tp.slug === rawSlug) ||
      null;

    if (!profile) {
      const matchingCat = categories.find(
        (cat) =>
          cat.slug === rawSlug ||
          (normalizedSlugKey &&
            normalizeCreatorPlatformKey(cat.slug, cat.name) === normalizedSlugKey)
      );
      if (matchingCat) {
        profile = {
          id: matchingCat.id,
          kind: 'CREATOR',
          name: matchingCat.name,
          slug: matchingCat.slug,
          subtitle: matchingCat.description || null,
          bio: null,
          avatarUrl: matchingCat.icon || null,
          badgeBg: '#FFFFFF',
          accentColor: '#1570EF',
          keywords: [matchingCat.name.toLowerCase()],
          courseIds: [],
          categoryId: matchingCat.id,
          showOnHome: true,
          isActive: true,
          sortOrder: 0,
          storageKey: null,
        };
      }
    }

    if (!profile) {
      for (const rawCourse of courses) {
        const inst = (rawCourse.instructorName || '').trim();
        if (inst && slugifyCreator(inst) === rawSlug) {
          profile = {
            id: rawSlug,
            kind: 'TEACHER',
            name: inst,
            slug: rawSlug,
            subtitle: rawCourse.instructorTitle || null,
            bio: rawCourse.instructorBio || null,
            avatarUrl: rawCourse.instructorAvatar || null,
            badgeBg: '#E2E8F0',
            accentColor: '#1E293B',
            keywords: [inst.toLowerCase()],
            courseIds: [],
            categoryId: null,
            showOnHome: false,
            isActive: true,
            sortOrder: 0,
            storageKey: null,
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
        id: rawSlug,
        kind: 'CREATOR',
        name: fallbackName || 'Creator',
        slug: rawSlug,
        subtitle: null,
        bio: null,
        avatarUrl: null,
        badgeBg: '#FFFFFF',
        accentColor: '#1570EF',
        keywords: [rawSlug.replace(/-/g, ' ')],
        courseIds: [],
        categoryId: null,
        showOnHome: false,
        isActive: true,
        sortOrder: 0,
        storageKey: null,
      };
    }

    const matchedCourses = formatted.filter((c) =>
      profile!.kind === 'CREATOR'
        ? doesCourseBelongToCreator(c, profile!)
        : doesCourseBelongToTeacher(c, profile!)
    );

    const batchSet = new Set<string>();
    for (const c of matchedCourses) {
      const b = normalizeDisplayBatch(c);
      if (b) batchSet.add(b);
    }

    const totalLessons = matchedCourses.reduce((sum, c) => sum + c.totalLessons, 0);

    return sendEdgeCachedJson(
      req,
      res,
      {
        creator: {
          id: profile.id,
          slug: profile.slug,
          name: profile.name,
          subtitle: profile.subtitle,
          bio: profile.bio,
          kind: profile.kind,
          avatarUrl: profile.avatarUrl || null,
          badgeBg: profile.badgeBg,
          accentColor: profile.accentColor,
          courseCount: matchedCourses.length,
          totalLessons,
          batches: Array.from(batchSet),
        },
        courses: matchedCourses,
      },
      {
        isPublic: !req.user,
        browserMaxAgeSec: 25,
        edgeMaxAgeSec: 120,
        swrSec: 600,
        cacheHit: baseCatalog.hit,
      }
    );
  } catch (err) {
    next(err);
  }
});

// Public immutable media proxy strictly for thumbnails, creator/teacher avatars & note resources (never private videos)
router.get('/media', async (req, res, next) => {
  try {
    const key = String(req.query.key || '').trim();
    if (!key || key.includes('..') || key.includes('\\')) {
      return res.status(400).json({ error: 'Invalid media key' });
    }
    const target = resolveR2Target(key);
    const lowerRaw = target.rawKey.toLowerCase();
    const isPrivateOrExecutable =
      lowerRaw.includes('/videos/') ||
      lowerRaw.startsWith('releases/') ||
      lowerRaw.startsWith('system/') ||
      /\.(mp4|m3u8|ts|m4s|cmfv|cmfa|key|apk|pdf|docx|doc|pptx|xlsx|zip|rar)$/i.test(lowerRaw);

    const allowed =
      !isPrivateOrExecutable &&
      ((target.rawKey.startsWith('courses/') &&
        (target.rawKey.includes('/thumbnails/') ||
          target.rawKey.includes('/covers/') ||
          target.rawKey.includes('/resources/'))) ||
        target.rawKey.startsWith('creators/') ||
        target.rawKey.startsWith('teachers/'));

    if (!allowed) {
      return res.status(403).json({
        error:
          'Direct file access or external downloading is disabled. Open slides and handouts inside Learnix Secure Reader.',
      });
    }

    const edgeCacheControl =
      'public, max-age=31536000, s-maxage=31536000, immutable, stale-while-revalidate=86400';
    res.setHeader('Cache-Control', edgeCacheControl);
    res.setHeader('CDN-Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Cloudflare-CDN-Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

    // 1. Sub-millisecond RAM Edge Buffer Cache Check
    const cachedMedia = getMediaFromEdgeCache(key);
    if (cachedMedia) {
      res.setHeader('ETag', cachedMedia.etag);
      res.setHeader('X-Learnix-Edge-Cache', 'HIT');
      if (req.headers['if-none-match'] === cachedMedia.etag) {
        return res.status(304).end();
      }
      res.setHeader('Content-Type', cachedMedia.contentType);
      res.setHeader('Content-Length', String(cachedMedia.byteLength));
      return res.status(200).send(cachedMedia.buffer);
    }

    res.setHeader('X-Learnix-Edge-Cache', 'MISS');

    if (target.client) {
      const obj = await target.client.send(
        new GetObjectCommand({ Bucket: target.bucketName, Key: target.rawKey })
      );
      const contentType =
        obj.ContentType || resolveMediaContentType(target.rawKey, 'application/octet-stream');
      const contentLen = Number(obj.ContentLength || 0);

      res.setHeader('Content-Type', contentType);
      if (contentLen > 0) res.setHeader('Content-Length', String(contentLen));
      if (obj.ETag) {
        res.setHeader('ETag', obj.ETag);
        if (req.headers['if-none-match'] === obj.ETag) {
          return res.status(304).end();
        }
      }

      // Cache small public images/avatars (<= 2 MB) in LRU RAM so subsequent requests serve in <1ms
      const isSmallImage = contentType.startsWith('image/') && contentLen > 0 && contentLen <= 2 * 1024 * 1024;
      if (isSmallImage && obj.Body && typeof (obj.Body as any).transformToByteArray === 'function') {
        const bytes = await (obj.Body as any).transformToByteArray();
        const buf = Buffer.from(bytes);
        const primed = primeMediaEdgeCache(key, buf, contentType);
        if (primed) res.setHeader('ETag', primed.etag);
        return res.status(200).send(buf);
      }

      if (obj.Body && typeof (obj.Body as any).pipe === 'function') {
        (obj.Body as NodeJS.ReadableStream).pipe(res);
        return;
      }
      if (obj.Body && typeof (obj.Body as any).transformToByteArray === 'function') {
        const bytes = await (obj.Body as any).transformToByteArray();
        const buf = Buffer.from(bytes);
        if (contentType.startsWith('image/')) {
          primeMediaEdgeCache(key, buf, contentType);
        }
        return res.send(buf);
      }
      return res.status(404).json({ error: 'Media not found' });
    }

    const localPath = path.join(env.localStorageDir, target.rawKey);
    if (!fs.existsSync(localPath)) {
      return res.status(404).json({ error: 'Media not found' });
    }
    const stat = fs.statSync(localPath);
    const localMime = resolveMediaContentType(target.rawKey, 'application/octet-stream');
    if (localMime.startsWith('image/') && stat.size <= 2 * 1024 * 1024) {
      const buf = fs.readFileSync(localPath);
      const primed = primeMediaEdgeCache(key, buf, localMime);
      if (primed) res.setHeader('ETag', primed.etag);
      res.setHeader('Content-Type', localMime);
      return res.status(200).send(buf);
    }
    return res.sendFile(localPath);
  } catch (err) {
    next(err);
  }
});

// Encrypted in-app document reader stream (PDF / DOCX / Slides / Practice Sheets) — zero raw download URL
router.get('/notes/:noteId/secure-doc', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const noteId = String(req.params.noteId || '').trim();
    const note = await prisma.courseNote.findUnique({
      where: { id: noteId },
      include: {
        chapter: {
          select: {
            id: true,
            lessons: { where: { isDemo: true, isPublished: true }, select: { id: true }, take: 1 },
          },
        },
      },
    });

    if (!note || !note.fileUrl) {
      return res.status(404).json({ error: 'Document not found' });
    }

    const user = req.user!;
    let hasAccess = user.role === 'ADMIN';
    if (!hasAccess) {
      const enrollment = await prisma.enrollment.findUnique({
        where: { userId_courseId: { userId: user.sub, courseId: note.courseId } },
      });
      if (isPaidActiveEnrollment(enrollment)) {
        hasAccess = true;
      } else if (note.chapter && note.chapter.lessons.length > 0) {
        hasAccess = true;
      }
    }

    if (!hasAccess) {
      return res.status(403).json({
        error: 'Enroll in this course to read class slides and practice sheets.',
      });
    }

    const userRow = await prisma.user.findUnique({
      where: { id: user.sub },
      select: { email: true, fullName: true },
    });
    const watermark = `${userRow?.fullName || 'Student'} · ${userRow?.email || user.sub}`;

    const sealed = await resolveAndSealDocument({
      fileUrl: note.fileUrl,
      title: note.title,
      watermark,
    });

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(sealed.length));
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(sealed);
  } catch (err) {
    next(err);
  }
});

router.get(
  '/lessons/:lessonId/resources/:resIdx/secure-doc',
  requireAuth,
  async (req: AuthRequest, res, next) => {
    try {
      const lessonId = String(req.params.lessonId || '').trim();
      const resIdx = Number(req.params.resIdx);
      if (!Number.isInteger(resIdx) || resIdx < 0) {
        return res.status(400).json({ error: 'Invalid resource index' });
      }

      const lesson = await prisma.lesson.findUnique({
        where: { id: lessonId },
        include: { chapter: { select: { courseId: true } } },
      });
      if (!lesson) {
        return res.status(404).json({ error: 'Lesson not found' });
      }

      const user = req.user!;
      let hasAccess = user.role === 'ADMIN' || lesson.isDemo;
      if (!hasAccess) {
        const enrollment = await prisma.enrollment.findUnique({
          where: { userId_courseId: { userId: user.sub, courseId: lesson.chapter.courseId } },
        });
        hasAccess = isPaidActiveEnrollment(enrollment);
      }
      if (!hasAccess) {
        return res.status(403).json({ error: 'Enroll in this course to open lecture slides.' });
      }

      const resources = JSON.parse(lesson.resourcesJson || '[]');
      const targetRes = Array.isArray(resources) ? resources[resIdx] : null;
      const rawUrl =
        typeof targetRes?.fileUrl === 'string'
          ? targetRes.fileUrl
          : typeof targetRes?.url === 'string'
            ? targetRes.url
            : '';
      if (!rawUrl) {
        return res.status(404).json({ error: 'Resource document not found' });
      }

      const userRow = await prisma.user.findUnique({
        where: { id: user.sub },
        select: { email: true, fullName: true },
      });
      const watermark = `${userRow?.fullName || 'Student'} · ${userRow?.email || user.sub}`;

      const sealed = await resolveAndSealDocument({
        fileUrl: rawUrl,
        title: String(targetRes?.title || targetRes?.name || lesson.title),
        watermark,
      });

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', String(sealed.length));
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(200).send(sealed);
    } catch (err) {
      next(err);
    }
  }
);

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
        _count: {
          select: { enrollments: true },
        },
      },
    });

    if (!course || (!course.isPublished && req.user?.role !== 'ADMIN')) {
      return res.status(404).json({ error: 'Course not found' });
    }

    let isEnrolled = false;
    let enrollmentState: EffectiveEnrollmentState | null = null;
    let enrollmentProgress = 0;
    const progressByLesson = new Map<string, { positionSec: number; completed: boolean }>();

    if (req.user) {
      const enrollment = await prisma.enrollment.findUnique({
        where: { userId_courseId: { userId: req.user.sub, courseId: course.id } },
      });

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
        enrollmentCount: course._count.enrollments,
        ratingAvg: course.ratingAvg,
        ratingCount: course.ratingCount,
        features: JSON.parse(course.featuresJson || '[]'),
        tags: JSON.parse(course.tagsJson || '[]'),
        isEnrolled,
        enrollmentTier,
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
            docFormat: detectDocumentFormatLabel(n.fileUrl),
            fileUrl: isEnrolled && n.fileUrl ? `/api/courses/notes/${n.id}/secure-doc` : null,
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
          docFormat: detectDocumentFormatLabel(n.fileUrl),
          fileUrl: isEnrolled && n.fileUrl ? `/api/courses/notes/${n.id}/secure-doc` : null,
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
