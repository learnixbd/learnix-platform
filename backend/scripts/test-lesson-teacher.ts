import assert from 'node:assert/strict';
import { getLessonTeacherMetadata } from '../src/routes/lessonMetadata';
import { prisma } from '../src/lib/prisma';
import { invalidateCatalogEdgeCache } from '../src/lib/edgeCache';

// Exercise the real metadata handler and access logic with an in-memory database.
// No server, production database, stream ticket, or playback session is created.
const handler = getLessonTeacherMetadata as any;
let lesson: any = { id: 'lesson-fixture', isPublished: true, isDemo: true, teacherProfileId: 'teacher-a',
  chapter: { course: { id: 'course-fixture', title: 'Physics Course', chapters: [] } } };
const teachers: Record<string, any> = {
  'teacher-a': { id: 'teacher-a', name: 'Teacher A', subtitle: 'Physics', avatarUrl: '/a.jpg', slug: 'teacher-a' },
  'teacher-b': { id: 'teacher-b', name: 'Teacher B', subtitle: null, avatarUrl: null, slug: 'teacher-b' },
};
let enrollment: any = null;
const originalLesson = prisma.lesson.findUnique;
const originalTeacher = prisma.creatorProfile.findFirst;
const originalEnrollment = prisma.enrollment.findUnique;
(prisma.lesson as any).findUnique = async () => structuredClone(lesson);
(prisma.creatorProfile as any).findFirst = async ({ where }: any) => teachers[where.id] || null;
(prisma.enrollment as any).findUnique = async () => enrollment;

async function read(user?: { sub: string; role: string }) {
  const response: any = { statusCode: 200, headers: {}, body: undefined,
    setHeader(name: string, value: string) { this.headers[name] = value; },
    status(code: number) { this.statusCode = code; return this; },
    json(body: unknown) { this.body = body; return this; } };
  let error: unknown;
  await handler({ params: { lessonId: 'lesson-fixture' }, user }, response, (value: unknown) => { error = value; });
  if (error) throw error;
  assert.equal(response.headers['Cache-Control'], 'private, no-store');
  return response;
}
async function main() {
  try {
    invalidateCatalogEdgeCache();
    let result = await read();
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.teacher.name, 'Teacher A');
    assert.equal(result.body.teacher.slug, 'teacher-a');
    assert.deepEqual(Object.keys(result.body).sort(), ['lessonId', 'teacher', 'teacherProfileId']);
    assert.equal(result.body.playback, undefined, 'Refresh must not replace streaming credentials');

    lesson.teacherProfileId = 'teacher-b';
    invalidateCatalogEdgeCache(); // Same invalidation used after successful admin mutations.
    result = await read();
    assert.equal(result.body.teacherProfileId, 'teacher-b');
    assert.equal(result.body.teacher.name, 'Teacher B');
    assert.equal(result.body.teacher.title, 'Instructor');
    assert.equal(result.body.teacher.avatarUrl, null, 'Old teacher photo must be cleared');

    lesson.teacherProfileId = null;
    invalidateCatalogEdgeCache();
    result = await read();
    assert.equal(result.body.teacher, null);
    assert.equal(result.body.teacherProfileId, null);

    lesson.isDemo = false;
    lesson.teacherProfileId = 'teacher-a';
    invalidateCatalogEdgeCache();
    result = await read();
    assert.equal(result.statusCode, 401);
    assert.equal(result.body.teacher, undefined);
    result = await read({ sub: 'student-fixture', role: 'STUDENT' });
    assert.equal(result.statusCode, 403);
    assert.equal(result.body.teacher, undefined);
    result = await read({ sub: 'admin-fixture', role: 'ADMIN' });
    assert.equal(result.statusCode, 200);

    lesson.isPublished = false;
    invalidateCatalogEdgeCache();
    result = await read({ sub: 'admin-fixture', role: 'ADMIN' });
    assert.equal(result.statusCode, 404);
    assert.equal(result.body.teacher, undefined);
    lesson = null;
    invalidateCatalogEdgeCache();
    assert.equal((await read()).statusCode, 404);
    console.log('Teacher metadata: reassignment, removal, no-store, response isolation, and access checks passed.');
  } finally {
    (prisma.lesson as any).findUnique = originalLesson;
    (prisma.creatorProfile as any).findFirst = originalTeacher;
    (prisma.enrollment as any).findUnique = originalEnrollment;
    invalidateCatalogEdgeCache();
    await prisma.$disconnect();
  }
}
main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
