import type { Response, NextFunction } from 'express';
import type { AuthRequest } from '../middleware/auth';
import { checkLessonAccess } from '../lib/lessonAccess';
import { serializeLessonTeacher } from '../lib/lessonTeacher';
import { prisma } from '../lib/prisma';

// Refresh display metadata without issuing a new playback session or touching its timeline.
export async function getLessonTeacherMetadata(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const lessonId = String(req.params.lessonId);
    const access = await checkLessonAccess(lessonId, req.user);
    if (!access.allowed || !access.lesson) {
      return res.status(access.status).json({ error: access.reason });
    }
    const teacher = access.lesson.teacherProfileId
      ? await prisma.creatorProfile.findFirst({ where: { id: access.lesson.teacherProfileId, kind: 'TEACHER' } })
      : null;
    return res.json({ lessonId, teacherProfileId: teacher?.id || null, teacher: serializeLessonTeacher(teacher) });
  } catch (error) {
    next(error);
  }
}
