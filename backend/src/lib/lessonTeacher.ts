import { toEdgeCachedMediaUrl } from './hlsCdn';

interface LessonTeacherRow {
  id: string;
  name: string;
  subtitle: string | null;
  avatarUrl: string | null;
  slug: string;
}

export function serializeLessonTeacher(teacher: LessonTeacherRow | null) {
  return teacher ? {
    id: teacher.id,
    name: teacher.name,
    title: teacher.subtitle || 'Instructor',
    avatarUrl: teacher.avatarUrl ? toEdgeCachedMediaUrl(teacher.avatarUrl) : null,
    slug: teacher.slug,
  } : null;
}
