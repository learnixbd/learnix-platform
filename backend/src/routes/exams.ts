import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { optionalAuth, requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function finalizeAttempt(attemptId: string, status: 'SUBMITTED' | 'AUTO_SUBMITTED') {
  const attempt = await prisma.examAttempt.findUnique({
    where: { id: attemptId },
    include: {
      exam: { include: { questions: true } },
      answers: true,
    },
  });

  if (!attempt) throw Object.assign(new Error('Exam attempt not found'), { status: 404 });
  if (attempt.status !== 'IN_PROGRESS') return attempt;

  const answerMap = new Map(attempt.answers.map((a) => [a.questionId, a]));
  let score = 0;
  let maxScore = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let negativeDeducted = 0;

  const topicStats: Record<string, { total: number; correct: number; marks: number; maxMarks: number }> = {};

  const answerUpdates = [];

  for (const q of attempt.exam.questions) {
    maxScore += q.marks;
    if (!topicStats[q.topic]) {
      topicStats[q.topic] = { total: 0, correct: 0, marks: 0, maxMarks: 0 };
    }
    topicStats[q.topic].total += 1;
    topicStats[q.topic].maxMarks += q.marks;

    const ans = answerMap.get(q.id);
    if (!ans || !ans.selectedOption) {
      unansweredCount += 1;
      continue;
    }

    const isCorrect = ans.selectedOption === q.correctOption;
    let marksAwarded = 0;
    if (isCorrect) {
      correctCount += 1;
      marksAwarded = q.marks;
      score += q.marks;
      topicStats[q.topic].correct += 1;
      topicStats[q.topic].marks += q.marks;
    } else {
      incorrectCount += 1;
      const penalty = attempt.exam.negativeMarking || 0;
      marksAwarded = -penalty;
      score -= penalty;
      negativeDeducted += penalty;
      topicStats[q.topic].marks -= penalty;
    }

    answerUpdates.push(
      prisma.examAnswer.update({
        where: { id: ans.id },
        data: { isCorrect, marksAwarded },
      })
    );
  }

  const finalScore = Math.max(0, Number(score.toFixed(2)));
  const totalQuestions = attempt.exam.questions.length;
  const accuracyPercent =
    correctCount + incorrectCount > 0
      ? Number(((correctCount / (correctCount + incorrectCount)) * 100).toFixed(1))
      : 0;
  const scorePercent = maxScore > 0 ? (finalScore / maxScore) * 100 : 0;
  const passed = scorePercent >= attempt.exam.passingPercent;

  const analytics = {
    totalQuestions,
    scorePercent: Number(scorePercent.toFixed(1)),
    topics: Object.entries(topicStats).map(([topic, s]) => ({
      topic,
      total: s.total,
      correct: s.correct,
      accuracy: s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0,
      marks: Number(Math.max(0, s.marks).toFixed(2)),
      maxMarks: s.maxMarks,
    })),
  };

  await prisma.$transaction([
    ...answerUpdates,
    prisma.examAttempt.update({
      where: { id: attempt.id },
      data: {
        status,
        submittedAt: new Date(),
        score: finalScore,
        maxScore,
        accuracyPercent,
        correctCount,
        incorrectCount,
        unansweredCount,
        negativeDeducted: Number(negativeDeducted.toFixed(2)),
        passed,
        analyticsJson: JSON.stringify(analytics),
      },
    }),
  ]);

  return prisma.examAttempt.findUnique({
    where: { id: attempt.id },
    include: { exam: { include: { questions: true } }, answers: true },
  });
}

router.get('/', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const type = (req.query.type as string)?.trim() || '';
    const subject = (req.query.subject as string)?.trim() || '';

    const exams = await prisma.exam.findMany({
      where: {
        isPublished: true,
        ...(type ? { examType: type } : {}),
        ...(subject ? { subject } : {}),
      },
      include: {
        course: { select: { id: true, title: true, slug: true } },
        _count: { select: { questions: true, attempts: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const userBestByExam = new Map<string, { bestScore: number; maxScore: number; passed: boolean; attempts: number }>();
    if (req.user) {
      const attempts = await prisma.examAttempt.findMany({
        where: { userId: req.user.sub, status: { not: 'IN_PROGRESS' } },
      });
      for (const a of attempts) {
        const cur = userBestByExam.get(a.examId);
        if (!cur) {
          userBestByExam.set(a.examId, {
            bestScore: a.score,
            maxScore: a.maxScore,
            passed: a.passed,
            attempts: 1,
          });
        } else {
          userBestByExam.set(a.examId, {
            bestScore: Math.max(cur.bestScore, a.score),
            maxScore: a.maxScore,
            passed: cur.passed || a.passed,
            attempts: cur.attempts + 1,
          });
        }
      }
    }

    return res.json({
      exams: exams.map((ex) => ({
        id: ex.id,
        title: ex.title,
        description: ex.description,
        examType: ex.examType,
        subject: ex.subject,
        course: ex.course,
        durationMinutes: ex.durationMinutes,
        totalMarks: ex.totalMarks,
        passingPercent: ex.passingPercent,
        negativeMarking: ex.negativeMarking,
        resultMode: ex.resultMode,
        scheduledStartAt: ex.scheduledStartAt,
        questionCount: ex._count.questions,
        totalAttempts: ex._count.attempts,
        userStats: userBestByExam.get(ex.id) || null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/history', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const attempts = await prisma.examAttempt.findMany({
      where: { userId: req.user!.sub, status: { not: 'IN_PROGRESS' } },
      include: { exam: { select: { id: true, title: true, examType: true, subject: true } } },
      orderBy: { submittedAt: 'desc' },
    });
    return res.json({ attempts });
  } catch (err) {
    next(err);
  }
});

router.post('/:examId/start', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const exam = await prisma.exam.findUnique({
      where: { id: String(req.params.examId) },
      include: { questions: { orderBy: { sortOrder: 'asc' } } },
    });

    if (!exam || !exam.isPublished) {
      return res.status(404).json({ error: 'Exam not found' });
    }
    if (exam.questions.length === 0) {
      return res.status(400).json({ error: 'This exam has no questions configured yet' });
    }

    // Resume existing active attempt if not expired
    const existing = await prisma.examAttempt.findFirst({
      where: { examId: exam.id, userId: req.user!.sub, status: 'IN_PROGRESS' },
      include: { answers: true },
    });

    if (existing) {
      if (existing.expiresAt <= new Date()) {
        await finalizeAttempt(existing.id, 'AUTO_SUBMITTED');
      } else {
        const qOrder: string[] = JSON.parse(existing.questionOrderJson);
        const optOrders: Record<string, string[]> = JSON.parse(existing.optionOrdersJson);
        const qMap = new Map(exam.questions.map((q) => [q.id, q]));
        const ansMap = new Map(existing.answers.map((a) => [a.questionId, a]));

        return res.json({
          attemptId: existing.id,
          exam: {
            id: exam.id,
            title: exam.title,
            examType: exam.examType,
            durationMinutes: exam.durationMinutes,
            negativeMarking: exam.negativeMarking,
            passingPercent: exam.passingPercent,
          },
          startedAt: existing.startedAt,
          expiresAt: existing.expiresAt,
          questions: qOrder.map((qid) => {
            const q = qMap.get(qid)!;
            const rawOpts: Array<{ id: string; text: string }> = JSON.parse(q.optionsJson);
            const orderedIds = optOrders[qid] || rawOpts.map((o) => o.id);
            const optMap = new Map(rawOpts.map((o) => [o.id, o]));
            const saved = ansMap.get(qid);
            return {
              id: q.id,
              prompt: q.prompt,
              marks: q.marks,
              topic: q.topic,
              difficulty: q.difficulty,
              options: orderedIds.map((oid) => optMap.get(oid)!).filter(Boolean),
              selectedOption: saved?.selectedOption || null,
              markedForReview: saved?.markedForReview || false,
            };
          }),
        });
      }
    }

    const orderedQuestions = exam.randomizeQuestions
      ? shuffleArray(exam.questions)
      : exam.questions;
    const questionOrder = orderedQuestions.map((q) => q.id);
    const optionOrders: Record<string, string[]> = {};

    const serializedQuestions = orderedQuestions.map((q) => {
      const rawOpts: Array<{ id: string; text: string }> = JSON.parse(q.optionsJson);
      const opts = exam.randomizeOptions ? shuffleArray(rawOpts) : rawOpts;
      optionOrders[q.id] = opts.map((o) => o.id);
      return {
        id: q.id,
        prompt: q.prompt,
        marks: q.marks,
        topic: q.topic,
        difficulty: q.difficulty,
        options: opts,
        selectedOption: null,
        markedForReview: false,
      };
    });

    const startedAt = new Date();
    const expiresAt = new Date(startedAt.getTime() + exam.durationMinutes * 60 * 1000);

    const attempt = await prisma.examAttempt.create({
      data: {
        examId: exam.id,
        userId: req.user!.sub,
        questionOrderJson: JSON.stringify(questionOrder),
        optionOrdersJson: JSON.stringify(optionOrders),
        startedAt,
        expiresAt,
      },
    });

    return res.status(201).json({
      attemptId: attempt.id,
      exam: {
        id: exam.id,
        title: exam.title,
        examType: exam.examType,
        durationMinutes: exam.durationMinutes,
        negativeMarking: exam.negativeMarking,
        passingPercent: exam.passingPercent,
      },
      startedAt,
      expiresAt,
      questions: serializedQuestions,
    });
  } catch (err) {
    next(err);
  }
});

router.put('/attempts/:attemptId/answer', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({
        questionId: z.string().min(1),
        selectedOption: z.string().nullable().optional(),
        markedForReview: z.boolean().optional(),
      })
      .parse(req.body);

    const attempt = await prisma.examAttempt.findUnique({ where: { id: String(req.params.attemptId) } });
    if (!attempt || attempt.userId !== req.user!.sub) {
      return res.status(404).json({ error: 'Exam attempt not found' });
    }

    if (attempt.status !== 'IN_PROGRESS') {
      return res.status(400).json({ error: 'Attempt already submitted' });
    }

    if (attempt.expiresAt <= new Date()) {
      await finalizeAttempt(attempt.id, 'AUTO_SUBMITTED');
      return res.status(410).json({ error: 'Time expired. Exam has been automatically submitted.', autoSubmitted: true });
    }

    const answer = await prisma.examAnswer.upsert({
      where: { attemptId_questionId: { attemptId: attempt.id, questionId: data.questionId } },
      update: {
        ...(data.selectedOption !== undefined ? { selectedOption: data.selectedOption } : {}),
        ...(data.markedForReview !== undefined ? { markedForReview: data.markedForReview } : {}),
      },
      create: {
        attemptId: attempt.id,
        questionId: data.questionId,
        selectedOption: data.selectedOption ?? null,
        markedForReview: data.markedForReview ?? false,
      },
    });

    return res.json({ answer });
  } catch (err) {
    next(err);
  }
});

router.post('/attempts/:attemptId/submit', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const attempt = await prisma.examAttempt.findUnique({ where: { id: String(req.params.attemptId) } });
    if (!attempt || attempt.userId !== req.user!.sub) {
      return res.status(404).json({ error: 'Exam attempt not found' });
    }

    const isExpired = attempt.expiresAt <= new Date();
    const finalized = await finalizeAttempt(
      attempt.id,
      isExpired ? 'AUTO_SUBMITTED' : 'SUBMITTED'
    );

    return res.json({ attemptId: finalized!.id, status: finalized!.status });
  } catch (err) {
    next(err);
  }
});

router.get('/attempts/:attemptId/result', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: String(req.params.attemptId) },
      include: {
        exam: { include: { questions: true } },
        answers: true,
      },
    });

    if (!attempt || (attempt.userId !== req.user!.sub && req.user!.role !== 'ADMIN')) {
      return res.status(404).json({ error: 'Result not found' });
    }

    if (attempt.status === 'IN_PROGRESS') {
      return res.status(400).json({ error: 'Exam attempt has not been submitted yet' });
    }

    if (
      attempt.exam.resultMode === 'SCHEDULED' &&
      attempt.exam.resultPublishAt &&
      attempt.exam.resultPublishAt > new Date() &&
      req.user!.role !== 'ADMIN'
    ) {
      return res.json({
        scheduled: true,
        resultPublishAt: attempt.exam.resultPublishAt,
        message: 'Results will be released at the scheduled publish time.',
      });
    }

    const qOrder: string[] = JSON.parse(attempt.questionOrderJson);
    const qMap = new Map(attempt.exam.questions.map((q) => [q.id, q]));
    const ansMap = new Map(attempt.answers.map((a) => [a.questionId, a]));

    const review = qOrder.map((qid) => {
      const q = qMap.get(qid)!;
      const ans = ansMap.get(qid);
      return {
        id: q.id,
        prompt: q.prompt,
        options: JSON.parse(q.optionsJson),
        correctOption: q.correctOption,
        selectedOption: ans?.selectedOption || null,
        isCorrect: ans?.isCorrect ?? false,
        marksAwarded: ans?.marksAwarded ?? 0,
        maxMarks: q.marks,
        topic: q.topic,
        difficulty: q.difficulty,
        explanation: q.explanation,
      };
    });

    return res.json({
      scheduled: false,
      attempt: {
        id: attempt.id,
        status: attempt.status,
        startedAt: attempt.startedAt,
        submittedAt: attempt.submittedAt,
        score: attempt.score,
        maxScore: attempt.maxScore,
        accuracyPercent: attempt.accuracyPercent,
        correctCount: attempt.correctCount,
        incorrectCount: attempt.incorrectCount,
        unansweredCount: attempt.unansweredCount,
        negativeDeducted: attempt.negativeDeducted,
        passed: attempt.passed,
        analytics: JSON.parse(attempt.analyticsJson || '{}'),
      },
      exam: {
        id: attempt.exam.id,
        title: attempt.exam.title,
        examType: attempt.exam.examType,
        subject: attempt.exam.subject,
        passingPercent: attempt.exam.passingPercent,
        negativeMarking: attempt.exam.negativeMarking,
      },
      review,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
