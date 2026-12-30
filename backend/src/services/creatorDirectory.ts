import { prisma } from '../lib/prisma';
import { deleteStorageObject, writeSmallJsonFirstFit } from '../lib/r2';
import { invalidateCatalogEdgeCache } from '../lib/edgeCache';

export interface ParsedCreatorProfile {
  id: string;
  kind: 'CREATOR' | 'TEACHER';
  name: string;
  slug: string;
  subtitle: string | null;
  bio: string | null;
  avatarUrl: string | null;
  badgeBg: string;
  accentColor: string;
  keywords: string[];
  courseIds: string[];
  categoryId: string | null;
  showOnHome: boolean;
  isActive: boolean;
  sortOrder: number;
  storageKey: string | null;
}

export interface CourseForAttribution {
  id: string;
  title?: string | null;
  subtitle?: string | null;
  instructorName?: string | null;
  instructorTitle?: string | null;
  tags?: string[];
  totalLessons?: number;
  category?: {
    id?: string | null;
    slug?: string | null;
    name?: string | null;
  } | null;
}

export function slugifyCreator(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 72) || `profile-${Date.now().toString(36)}`
  );
}

export function normalizeCreatorPlatformKey(
  slug?: string | null,
  name?: string | null
): string | null {
  const s = (slug || '').trim().toLowerCase();
  const n = (name || '').trim().toLowerCase();
  if (!s && !n) return null;
  if (s === 'academic' || s === 'general' || n === 'academic' || n === 'general') {
    return null;
  }
  // Check "ACS Future School" BEFORE "ACS" so "acs-future-school*" never collides with "acs"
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
  if (
    s === '10ms' ||
    s.startsWith('10ms-') ||
    n.includes('10ms') ||
    n.includes('10 minute') ||
    n.includes('ten minute')
  ) {
    return '10ms';
  }
  if (s === 'udvas' || s === 'udvash' || s.startsWith('udvas') || n.includes('udvas')) {
    return 'udvash';
  }
  return s || slugifyCreator(n);
}

const DEFAULT_CREATOR_SEEDS = [
  {
    slug: 'acs',
    categorySlug: 'acs',
    name: 'ACS',
    subtitle: 'Structured academic mastery & HSC/Admission tracks',
    badgeBg: '#FFFFFF',
    accentColor: '#38BDF8',
    keywords: ['acs', 'apars'],
    sortOrder: 1,
  },
  {
    slug: 'acs-future-school',
    categorySlug: 'acs-future-school',
    name: 'ACS Future School',
    subtitle: 'SSC & Junior academic excellence programs by ACS Future School',
    badgeBg: '#FFFFFF',
    accentColor: '#0284C7',
    keywords: ['acs future school', 'future school'],
    sortOrder: 2,
  },
  {
    slug: 'fahads-tutorial',
    categorySlug: 'fahads-tutorial',
    name: "Fahad's Tutorial",
    subtitle: 'Concept-first lessons & academic mastery tracks',
    badgeBg: '#FFFFFF',
    accentColor: '#059669',
    keywords: ['fahad', "fahad's"],
    sortOrder: 3,
  },
  {
    slug: 'redwans-method',
    categorySlug: 'redwans-method',
    name: "Redwan's Method",
    subtitle: 'Focused problem-solving & exam strategy tracks',
    badgeBg: '#FFFFFF',
    accentColor: '#0284C7',
    keywords: ['redwan', "redwan's"],
    sortOrder: 4,
  },
  {
    slug: 'hulkenstein',
    categorySlug: 'hulkenistain',
    name: 'Hulkenstein',
    subtitle: 'High-impact science, math & admission preparation',
    badgeBg: '#FFFFFF',
    accentColor: '#7C3AED',
    keywords: ['hulkenstein', 'hulkenistain', 'hulken'],
    sortOrder: 5,
  },
  {
    slug: '10ms',
    categorySlug: '10ms',
    name: '10MS',
    subtitle: '10 Minute School academic & skill courses',
    badgeBg: '#FFFFFF',
    accentColor: '#E11D48',
    keywords: ['10ms', '10 minute', 'ten minute'],
    sortOrder: 6,
  },
  {
    slug: 'udvash',
    categorySlug: 'udvas',
    name: 'Udvash',
    subtitle: 'Board & admission preparation programs',
    badgeBg: '#FFFFFF',
    accentColor: '#EF4444',
    keywords: ['udvash', 'udvas'],
    sortOrder: 7,
  },
];

const DEFAULT_TEACHER_SEEDS = [
  {
    slug: 'abhi-datta-tushar',
    name: 'Abhi Datta Tushar',
    subtitle: 'Physics & Engineering Instructor',
    badgeBg: '#E2E8F0',
    accentColor: '#1E3A8A',
    keywords: ['abhi datta', 'abhi', 'tushar'],
    sortOrder: 1,
  },
  {
    slug: 'kazi-rakibul-hasan',
    name: 'Kazi Rakibul Hasan',
    subtitle: 'Mathematics & Academic Mentor',
    badgeBg: '#F1F5F9',
    accentColor: '#7F1D1D',
    keywords: ['kazi rakibul', 'rakibul hasan'],
    sortOrder: 2,
  },
  {
    slug: 'suhaib-sinan-aohin',
    name: 'Suhaib Sinan Aohin',
    subtitle: 'Science & Problem Solving Mentor',
    badgeBg: '#E0F2FE',
    accentColor: '#0369A1',
    keywords: ['suhaib', 'sinan', 'aohin'],
    sortOrder: 3,
  },
  {
    slug: 'dipit-saha',
    name: 'Dipit Saha',
    subtitle: 'Chemistry & Admission Instructor',
    badgeBg: '#FEF08A',
    accentColor: '#854D0E',
    keywords: ['dipit saha', 'dipit'],
    sortOrder: 4,
  },
  {
    slug: 'dr-fahad-ibna-mahfuz',
    name: 'Dr. Fahad Ibna Mahfuz',
    subtitle: 'Biology & Medical Educator',
    badgeBg: '#FED7AA',
    accentColor: '#7C2D12',
    keywords: ['fahad ibna', 'mahfuz'],
    sortOrder: 5,
  },
  {
    slug: 'mottasin-pahlovi',
    name: 'Mottasin Pahlovi',
    subtitle: 'Mathematics & Science Educator',
    badgeBg: '#DBEAFE',
    accentColor: '#1D4ED8',
    keywords: ['mottasin', 'pahlovi'],
    sortOrder: 6,
  },
  {
    slug: 'al-fahim',
    name: 'Al Fahim',
    subtitle: 'Academic Strategy & Revision Mentor',
    badgeBg: '#1E3A8A',
    accentColor: '#60A5FA',
    keywords: ['al fahim'],
    sortOrder: 7,
  },
];

function safeParseStringArray(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((v) => String(v || '').trim()).filter(Boolean);
    }
  } catch {
    // ignore invalid json
  }
  return [];
}

export function mapCreatorRow(row: {
  id: string;
  kind: string;
  name: string;
  slug: string;
  subtitle: string | null;
  bio: string | null;
  avatarUrl: string | null;
  badgeBg: string;
  accentColor: string;
  keywordsJson: string;
  courseIdsJson: string;
  categoryId: string | null;
  showOnHome: boolean;
  isActive: boolean;
  sortOrder: number;
  storageKey: string | null;
}): ParsedCreatorProfile {
  return {
    id: row.id,
    kind: row.kind === 'TEACHER' ? 'TEACHER' : 'CREATOR',
    name: row.name,
    slug: row.slug,
    subtitle: row.subtitle,
    bio: row.bio,
    avatarUrl: row.avatarUrl,
    badgeBg: row.badgeBg || '#FFFFFF',
    accentColor: row.accentColor || '#1570EF',
    keywords: safeParseStringArray(row.keywordsJson),
    courseIds: safeParseStringArray(row.courseIdsJson),
    categoryId: row.categoryId,
    showOnHome: row.showOnHome,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    storageKey: row.storageKey,
  };
}

let directoryInitPromise: Promise<void> | null = null;
let directoryInitialized = false;

/**
 * Seeds initial Creator Platforms & Teachers once (never resurrects deleted items),
 * and ensures every Creator Platform is linked with its Category.
 */
export async function ensureCreatorDirectoryInitialized(): Promise<void> {
  if (directoryInitialized) return;
  if (directoryInitPromise) return directoryInitPromise;

  directoryInitPromise = (async () => {
    try {
      const seedMarker = await prisma.systemMeta.findUnique({
        where: { key: 'creator_directory_seeded_v1' },
      });

      if (!seedMarker) {
        let existingCategories = await prisma.category.findMany({
          orderBy: { sortOrder: 'asc' },
        });

        // Ensure core platform categories exist first
        for (const seed of DEFAULT_CREATOR_SEEDS) {
          const seedKey = normalizeCreatorPlatformKey(seed.slug, seed.name);
          let matchedCat = existingCategories.find(
            (c) => normalizeCreatorPlatformKey(c.slug, c.name) === seedKey
          );

          if (!matchedCat) {
            matchedCat = await prisma.category.create({
              data: {
                name: seed.name,
                slug: seed.categorySlug,
                description: seed.subtitle,
                sortOrder: seed.sortOrder,
              },
            });
            existingCategories.push(matchedCat);
          }

          await prisma.creatorProfile.upsert({
            where: { slug: seed.slug },
            update: {
              categoryId: matchedCat.id,
            },
            create: {
              kind: 'CREATOR',
              name: matchedCat.name || seed.name,
              slug: seed.slug,
              subtitle: matchedCat.description || seed.subtitle,
              avatarUrl: matchedCat.icon || null,
              badgeBg: seed.badgeBg,
              accentColor: seed.accentColor,
              keywordsJson: JSON.stringify(seed.keywords),
              courseIdsJson: '[]',
              categoryId: matchedCat.id,
              showOnHome: true,
              isActive: true,
              sortOrder: seed.sortOrder,
            },
          });
        }

        // Also adopt any custom non-Academic categories already in DB
        existingCategories = await prisma.category.findMany({ orderBy: { sortOrder: 'asc' } });
        const linkedCatIds = new Set(
          (await prisma.creatorProfile.findMany({ where: { kind: 'CREATOR' } }))
            .map((r) => r.categoryId)
            .filter(Boolean)
        );
        let nextCreatorOrder = DEFAULT_CREATOR_SEEDS.length + 1;

        for (const cat of existingCategories) {
          const catKey = normalizeCreatorPlatformKey(cat.slug, cat.name);
          if (!catKey || linkedCatIds.has(cat.id)) continue;

          const baseSlug = slugifyCreator(cat.slug || cat.name);
          const slugExists = await prisma.creatorProfile.findUnique({ where: { slug: baseSlug } });
          const finalSlug = slugExists ? `${baseSlug}-${cat.id.slice(-4)}` : baseSlug;

          await prisma.creatorProfile.create({
            data: {
              kind: 'CREATOR',
              name: cat.name,
              slug: finalSlug,
              subtitle: cat.description || `Courses published under ${cat.name}`,
              avatarUrl: cat.icon || null,
              badgeBg: '#FFFFFF',
              accentColor: '#1570EF',
              keywordsJson: JSON.stringify([cat.name.toLowerCase()]),
              courseIdsJson: '[]',
              categoryId: cat.id,
              showOnHome: true,
              isActive: true,
              sortOrder: nextCreatorOrder++,
            },
          });
        }

        // Seed default Teachers
        for (const t of DEFAULT_TEACHER_SEEDS) {
          await prisma.creatorProfile.upsert({
            where: { slug: t.slug },
            update: {},
            create: {
              kind: 'TEACHER',
              name: t.name,
              slug: t.slug,
              subtitle: t.subtitle,
              badgeBg: t.badgeBg,
              accentColor: t.accentColor,
              keywordsJson: JSON.stringify(t.keywords),
              courseIdsJson: '[]',
              showOnHome: false,
              isActive: true,
              sortOrder: t.sortOrder,
            },
          });
        }

        await prisma.systemMeta.upsert({
          where: { key: 'creator_directory_seeded_v1' },
          update: { value: new Date().toISOString() },
          create: { key: 'creator_directory_seeded_v1', value: new Date().toISOString() },
        });
      }

      directoryInitialized = true;
    } catch (err) {
      console.warn('[CreatorDirectory] Initialization warning:', err);
    } finally {
      directoryInitPromise = null;
    }
  })();

  return directoryInitPromise;
}

export async function getAllCreatorDirectoryEntries(includeInactive = false): Promise<{
  creators: ParsedCreatorProfile[];
  teachers: ParsedCreatorProfile[];
}> {
  await ensureCreatorDirectoryInitialized();

  const rows = await prisma.creatorProfile.findMany({
    where: includeInactive ? {} : { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });

  const creators: ParsedCreatorProfile[] = [];
  const teachers: ParsedCreatorProfile[] = [];

  for (const r of rows) {
    const mapped = mapCreatorRow(r);
    if (mapped.kind === 'TEACHER') teachers.push(mapped);
    else creators.push(mapped);
  }

  return { creators, teachers };
}

/**
 * Strict, non-overlapping Creator Platform attribution:
 * 1. Direct Category ID match (`course.category.id === creator.categoryId`) wins 100% — even after renaming.
 * 2. Normalized platform key match on `course.category` (`acs-future-school` vs `acs` vs `fahads-tutorial`).
 * 3. Courses assigned to a non-generic category NEVER leak into another Creator Platform via title substrings.
 * 4. Generic `Academic` category courses fall back to explicit creator keywords.
 */
export function doesCourseBelongToCreator(
  course: CourseForAttribution,
  creator: ParsedCreatorProfile
): boolean {
  if (!course || !creator) return false;
  if (Array.isArray(creator.courseIds) && creator.courseIds.includes(course.id)) return true;

  if (creator.categoryId && course.category?.id && creator.categoryId === course.category.id) {
    return true;
  }

  const courseCatKey = normalizeCreatorPlatformKey(course.category?.slug, course.category?.name);
  const creatorKey = normalizeCreatorPlatformKey(creator.slug, creator.name);

  if (courseCatKey) {
    return Boolean(creatorKey && courseCatKey === creatorKey);
  }

  // Fallback ONLY for generic "Academic" category courses
  const probe = `${course.instructorName || ''} ${course.title || ''}`.toLowerCase();
  if (creatorKey === 'acs-future-school') {
    return probe.includes('future school') || /\bafs\b/.test(probe);
  }
  if (creatorKey === 'acs') {
    if (probe.includes('future school') || /\bafs\b/.test(probe)) return false;
    return /\b(acs|apars)\b/.test(probe);
  }

  return Array.isArray(creator.keywords)
    ? creator.keywords.some((kw) => kw && probe.includes(kw.toLowerCase()))
    : false;
}

/**
 * Teacher course matching:
 * 1. Explicit `courseIds` assigned by Admin in the Teacher Editor.
 * 2. Direct `instructorName` match.
 * 3. Configured Teacher keywords against instructor/title/subtitle/tags.
 */
export function doesCourseBelongToTeacher(
  course: CourseForAttribution,
  teacher: ParsedCreatorProfile
): boolean {
  if (!course || !teacher) return false;
  if (Array.isArray(teacher.courseIds) && teacher.courseIds.includes(course.id)) return true;

  const inst = (course.instructorName || '').trim().toLowerCase();
  const tName = (teacher.name || '').trim().toLowerCase();
  if (inst && tName && inst === tName) return true;

  if (!Array.isArray(teacher.keywords) || teacher.keywords.length === 0) return false;
  const haystack = [
    course.instructorName || '',
    course.instructorTitle || '',
    course.title || '',
    course.subtitle || '',
    ...(Array.isArray(course.tags) ? course.tags : []),
  ]
    .join(' ')
    .toLowerCase();

  return teacher.keywords.some((kw) => kw.length >= 3 && haystack.includes(kw.toLowerCase()));
}

/**
 * Extracts internal storage `objectKey` from `/api/courses/media?key=...` URLs so unused
 * avatars/logos can be cleaned up when replaced or deleted.
 */
export function extractMediaKeyFromUrl(url?: string | null): string | null {
  if (!url) return null;
  const idx = url.indexOf('/api/courses/media?key=');
  if (idx === -1) return null;
  const rawParam = url.slice(idx + '/api/courses/media?key='.length).split('&')[0];
  try {
    return decodeURIComponent(rawParam);
  } catch {
    return rawParam;
  }
}

export async function cleanupMediaUrlIfStored(url?: string | null): Promise<void> {
  const key = extractMediaKeyFromUrl(url);
  if (!key) return;
  if (key.startsWith('creators/') || key.startsWith('teachers/')) {
    await deleteStorageObject(key).catch(() => false);
  }
}

/**
 * Syncs the compact Creator & Teacher directory snapshot into the VERY FIRST storage pool
 * with free capacity (scanning Storage 1 -> Storage 7) and purges the hot edge cache.
 */
export async function syncCreatorDirectorySnapshotAndPurgeCache(): Promise<{
  storageKey: string | null;
  poolIndex: number | null;
}> {
  invalidateCatalogEdgeCache();

  try {
    const [rows, prevMeta] = await Promise.all([
      prisma.creatorProfile.findMany({
        orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }],
      }),
      prisma.systemMeta.findUnique({
        where: { key: 'creator_directory_storage_key' },
      }),
    ]);

    const snapshot = {
      version: 1,
      syncedAt: new Date().toISOString(),
      entries: rows.map(mapCreatorRow),
    };

    const stored = await writeSmallJsonFirstFit(
      'system/directory/creators-teachers.json',
      snapshot,
      prevMeta?.value || null
    );

    await prisma.systemMeta.upsert({
      where: { key: 'creator_directory_storage_key' },
      update: { value: stored.objectKey },
      create: { key: 'creator_directory_storage_key', value: stored.objectKey },
    });

    return { storageKey: stored.objectKey, poolIndex: stored.poolIndex };
  } catch (err) {
    console.warn('[CreatorDirectory] Storage snapshot sync warning:', err);
    return { storageKey: null, poolIndex: null };
  }
}
