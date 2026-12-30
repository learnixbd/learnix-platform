import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { isPaidActiveEnrollment, resolvePaidPriceCents } from '../lib/courseAds';
import { requireAuth, AuthRequest } from '../middleware/auth';
import { stripBatchSuffix } from '../services/qbankImporter';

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

router.get('/', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const type = (req.query.type as string)?.trim() || '';
    const subject = (req.query.subject as string)?.trim() || '';
    const className = (req.query.className as string)?.trim() || '';
    const groupName = (req.query.groupName as string)?.trim() || '';
    const batchName = (req.query.batchName as string)?.trim() || '';

    const exams = await prisma.exam.findMany({
      where: {
        isPublished: true,
        ...(type ? { examType: type } : {}),
        ...(subject ? { subject } : {}),
        ...(className ? { className } : {}),
        ...(groupName ? { groupName } : {}),
        ...(batchName ? { batchName } : {}),
      },
      include: {
        course: { select: { id: true, title: true, slug: true } },
        _count: { select: { questions: true, attempts: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const userBestByExam = new Map<string, { bestScore: number; maxScore: number; passed: boolean; attempts: number }>();
    const attempts = await prisma.examAttempt.findMany({
      where: { userId: req.user!.sub, status: { not: 'IN_PROGRESS' } },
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

    return res.json({
      exams: exams.map((ex) => ({
        id: ex.id,
        title: stripBatchSuffix(ex.title),
        description: ex.description,
        examType: ex.examType,
        subject: stripBatchSuffix(ex.subject),
        className: ex.className || 'Class 10',
        groupName: ex.groupName || 'Science',
        batchName: ex.batchName || 'SSC 27',
        chapterName: ex.chapterName,
        questionFormat: ex.questionFormat,
        sourceTag: ex.sourceTag,
        isLive: ex.isLive,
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

// Bounded 120s in-memory snapshot cache for published Question Bank structure (eliminates ~80MB per-request Prisma allocations)
interface CachedQbExamRow {
  id: string;
  title: string;
  description: string;
  examType: string;
  subject: string;
  className: string;
  groupName: string;
  batchName: string;
  chapterName: string | null;
  questionFormat: string;
  sourceTag: string;
  isLive: boolean;
  durationMinutes: number;
  totalMarks: number;
  passingPercent: number;
  negativeMarking: number;
  questions: Array<{
    id: string;
    chapterName: string;
    topic: string;
    questionType: string;
    marks: number;
  }>;
  _count: { questions: number; attempts: number };
}

const qbSnapshotCache = new Map<string, { expiresAt: number; rows: CachedQbExamRow[] }>();

export function invalidateQuestionBankCache(): void {
  qbSnapshotCache.clear();
}

async function loadCachedPublishedQbExams(
  className: string,
  groupName: string,
  batchName: string
): Promise<CachedQbExamRow[]> {
  const key = `${className}|${groupName}|${batchName}`;
  const now = Date.now();
  const hit = qbSnapshotCache.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.rows;
  }
  const rows = await prisma.exam.findMany({
    where: {
      isPublished: true,
      ...(className ? { className } : {}),
      ...(groupName ? { groupName } : {}),
      ...(batchName ? { batchName } : {}),
    },
    include: {
      questions: {
        select: {
          id: true,
          chapterName: true,
          topic: true,
          questionType: true,
          marks: true,
        },
      },
      _count: { select: { questions: true, attempts: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
  if (qbSnapshotCache.size >= 4) {
    const oldest = qbSnapshotCache.keys().next().value;
    if (oldest) qbSnapshotCache.delete(oldest);
  }
  qbSnapshotCache.set(key, { expiresAt: now + 120_000, rows });
  return rows;
}

// Personalized Question Bank & Subject -> Chapter -> Topic Tree (Login Required)
router.get('/question-bank', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const userId = req.user!.sub;
    const className = (req.query.className as string)?.trim() || '';
    const groupName = (req.query.groupName as string)?.trim() || '';
    const batchName = (req.query.batchName as string)?.trim() || '';

    const [exams, userAttempts, userAnswers] = await Promise.all([
      loadCachedPublishedQbExams(className, groupName, batchName),
      prisma.examAttempt.findMany({
        where: { userId, status: { not: 'IN_PROGRESS' } },
        orderBy: { submittedAt: 'desc' },
      }),
      prisma.examAnswer.findMany({
        where: {
          attempt: { userId, status: { not: 'IN_PROGRESS' } },
          selectedOption: { not: null },
        },
        select: {
          questionId: true,
          isCorrect: true,
        },
      }),
    ]);

    const solvedQuestionIds = new Set<string>();
    const wrongQuestionIds = new Set<string>();
    for (const ans of userAnswers) {
      solvedQuestionIds.add(ans.questionId);
      if (ans.isCorrect === false) {
        wrongQuestionIds.add(ans.questionId);
      }
    }

    const userBestByExam = new Map<string, { bestScore: number; maxScore: number; passed: boolean; attempts: number }>();
    let totalPoints = 0;
    const activeDays = new Set<string>();
    for (const a of userAttempts) {
      totalPoints += Math.max(0, a.score);
      if (a.submittedAt) {
        activeDays.add(a.submittedAt.toISOString().slice(0, 10));
      }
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

    interface TopicNode {
      name: string;
      totalQuestions: number;
      solvedQuestions: number;
      wrongQuestions: number;
    }
    interface ChapterNode {
      name: string;
      totalQuestions: number;
      solvedQuestions: number;
      wrongQuestions: number;
      topicsMap: Map<string, TopicNode>;
    }
    interface SubjectNode {
      name: string;
      totalQuestions: number;
      solvedQuestions: number;
      wrongQuestions: number;
      formats: Record<string, number>;
      chaptersMap: Map<string, ChapterNode>;
      exams: Array<{
        id: string;
        title: string;
        description: string;
        examType: string;
        questionFormat: string;
        sourceTag: string;
        chapterName: string | null;
        isLive: boolean;
        durationMinutes: number;
        totalMarks: number;
        passingPercent: number;
        negativeMarking: number;
        questionCount: number;
        userStats: { bestScore: number; maxScore: number; passed: boolean; attempts: number } | null;
      }>;
    }

    const subjectsMap = new Map<string, SubjectNode>();
    const modelTests: Array<{
      id: string;
      title: string;
      description: string;
      subject: string;
      isLive: boolean;
      durationMinutes: number;
      questionCount: number;
      totalMarks: number;
      userStats: { bestScore: number; maxScore: number; passed: boolean; attempts: number } | null;
    }> = [];

    const classesSet = new Set<string>();
    const groupsSet = new Set<string>();
    const batchesSet = new Set<string>();

    for (const ex of exams) {
      const cleanTitle = stripBatchSuffix(ex.title);
      const cleanSubject = stripBatchSuffix(ex.subject || 'General') || 'General';
      const exClass = ex.className || 'Class 10';
      const exGroup = ex.groupName || 'Science';
      const exBatch = ex.batchName || 'SSC 27';
      classesSet.add(exClass);
      groupsSet.add(exGroup);
      batchesSet.add(exBatch);

      const exSummary = {
        id: ex.id,
        title: cleanTitle,
        description: ex.description,
        examType: ex.examType,
        questionFormat: ex.questionFormat || 'MCQ',
        sourceTag: ex.sourceTag || 'BOARD',
        className: exClass,
        groupName: exGroup,
        batchName: exBatch,
        chapterName: ex.chapterName,
        isLive: ex.isLive || ex.examType === 'MODEL',
        durationMinutes: ex.durationMinutes,
        totalMarks: ex.totalMarks,
        passingPercent: ex.passingPercent,
        negativeMarking: ex.negativeMarking,
        questionCount: ex._count.questions,
        userStats: userBestByExam.get(ex.id) || null,
      };

      if (ex.examType === 'MODEL' || ex.isLive) {
        modelTests.push({
          id: ex.id,
          title: cleanTitle,
          description: ex.description,
          subject: cleanSubject,
          isLive: true,
          durationMinutes: ex.durationMinutes,
          questionCount: ex._count.questions,
          totalMarks: ex.totalMarks,
          userStats: exSummary.userStats,
        });
      }

      const subjectName = cleanSubject;
      let subj = subjectsMap.get(subjectName);
      if (!subj) {
        subj = {
          name: subjectName,
          totalQuestions: 0,
          solvedQuestions: 0,
          wrongQuestions: 0,
          formats: { MCQ: 0, CQ: 0, KA_VANDAR: 0, KHA_VANDAR: 0, WRITTEN: 0 },
          chaptersMap: new Map(),
          exams: [],
        };
        subjectsMap.set(subjectName, subj);
      }

      subj.exams.push(exSummary);
      const fmtKey = exSummary.questionFormat in subj.formats ? exSummary.questionFormat : 'MCQ';
      subj.formats[fmtKey] += 1;

      for (const q of ex.questions) {
        const isSolved = solvedQuestionIds.has(q.id);
        const isWrong = wrongQuestionIds.has(q.id);

        subj.totalQuestions += 1;
        if (isSolved) subj.solvedQuestions += 1;
        if (isWrong) subj.wrongQuestions += 1;

        const chapterLabel =
          q.chapterName && q.chapterName !== 'General'
            ? q.chapterName.trim()
            : ex.chapterName?.trim() || (q.topic && q.topic !== 'General' ? q.topic.trim() : ex.title.trim());

        let chap = subj.chaptersMap.get(chapterLabel);
        if (!chap) {
          chap = {
            name: chapterLabel,
            totalQuestions: 0,
            solvedQuestions: 0,
            wrongQuestions: 0,
            topicsMap: new Map(),
          };
          subj.chaptersMap.set(chapterLabel, chap);
        }
        chap.totalQuestions += 1;
        if (isSolved) chap.solvedQuestions += 1;
        if (isWrong) chap.wrongQuestions += 1;

        const topicLabel = (q.topic || chapterLabel).trim();
        let top = chap.topicsMap.get(topicLabel);
        if (!top) {
          top = { name: topicLabel, totalQuestions: 0, solvedQuestions: 0, wrongQuestions: 0 };
          chap.topicsMap.set(topicLabel, top);
        }
        top.totalQuestions += 1;
        if (isSolved) top.solvedQuestions += 1;
        if (isWrong) top.wrongQuestions += 1;
      }
    }

    const subjects = Array.from(subjectsMap.values()).map((s) => ({
      name: s.name,
      totalQuestions: s.totalQuestions,
      solvedQuestions: s.solvedQuestions,
      wrongQuestions: s.wrongQuestions,
      formats: s.formats,
      exams: s.exams,
      chapters: Array.from(s.chaptersMap.values()).map((c) => ({
        name: c.name,
        totalQuestions: c.totalQuestions,
        solvedQuestions: c.solvedQuestions,
        wrongQuestions: c.wrongQuestions,
        topics: Array.from(c.topicsMap.values()),
      })),
    }));

    return res.json({
      userSummary: {
        streakDays: activeDays.size,
        points: Number(totalPoints.toFixed(1)),
        totalSolved: solvedQuestionIds.size,
        totalAttempts: userAttempts.length,
      },
      classification: {
        className: className || 'Class 10',
        groupName: groupName || 'Science',
        batchName: batchName || 'SSC 27',
        availableClasses: Array.from(classesSet),
        availableGroups: Array.from(groupsSet),
        availableBatches: Array.from(batchesSet),
      },
      modelTests,
      subjects,
    });
  } catch (err) {
    next(err);
  }
});

// Question Bank Study Reader: returns full questions, answers & explanations for reading/practice (Login Required)
router.get('/:examId/study', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const examId = String(req.params.examId);
    const exam = await prisma.exam.findFirst({
      where: { id: examId, isPublished: true },
      include: {
        questions: {
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        },
      },
    });

    if (!exam) {
      return res.status(404).json({ error: 'Question bank set not found' });
    }

    const questions = exam.questions.map((q, idx) => {
      let options: Array<{ id: string; text: string }> = [];
      try {
        const parsed = JSON.parse(q.optionsJson || '[]');
        if (Array.isArray(parsed)) {
          options = parsed
            .filter((o) => o && typeof o.text === 'string')
            .map((o) => ({ id: String(o.id || ''), text: String(o.text) }));
        }
      } catch {
        options = [];
      }

      const matchedOpt = options.find((o) => o.id === q.correctOption);
      const correctAnswerText = matchedOpt ? matchedOpt.text : q.correctOption || '';

      return {
        id: q.id,
        number: idx + 1,
        prompt: q.prompt,
        options,
        correctOption: q.correctOption,
        correctAnswerText,
        explanation: q.explanation || '',
        marks: q.marks,
        chapterName: q.chapterName || exam.chapterName || 'General',
        topic: q.topic || 'General',
        questionType: q.questionType || exam.questionFormat || 'MCQ',
        difficulty: q.difficulty || 'Medium',
      };
    });

    return res.json({
      exam: {
        id: exam.id,
        title: stripBatchSuffix(exam.title),
        description: exam.description,
        subject: stripBatchSuffix(exam.subject),
        className: exam.className || 'Class 10',
        groupName: exam.groupName || 'Science',
        batchName: exam.batchName || 'SSC 27',
        chapterName: exam.chapterName,
        examType: exam.examType,
        questionFormat: exam.questionFormat || 'MCQ',
        sourceTag: exam.sourceTag || 'BOARD',
        durationMinutes: exam.durationMinutes,
        totalMarks: exam.totalMarks,
        questionCount: questions.length,
      },
      questions,
    });
  } catch (err) {
    next(err);
  }
});

// Real Student Exam Leaderboard (DB-side aggregation for zero memory overhead)
router.get('/leaderboard', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const userId = req.user!.sub;
    const [grouped, meUser] = await Promise.all([
      prisma.examAttempt.groupBy({
        by: ['userId'],
        where: { status: { not: 'IN_PROGRESS' } },
        _sum: { score: true, correctCount: true },
        _count: { id: true },
      }),
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, fullName: true, avatarUrl: true },
      }),
    ]);

    const scoreByUser = new Map<string, { points: number; solved: number; attempts: number }>();
    for (const row of grouped) {
      scoreByUser.set(row.userId, {
        points: Number(Math.max(0, Number(row._sum.score || 0)).toFixed(2)),
        solved: Number(row._sum.correctCount || 0),
        attempts: Number(row._count.id || 0),
      });
    }
    if (!scoreByUser.has(userId)) {
      scoreByUser.set(userId, { points: 0, solved: 0, attempts: 0 });
    }

    const sortedIds = Array.from(scoreByUser.entries())
      .sort((a, b) => b[1].points - a[1].points || b[1].solved - a[1].solved)
      .map(([uid]) => uid);

    const myIndex = Math.max(0, sortedIds.indexOf(userId));
    const topIds = Array.from(new Set([...sortedIds.slice(0, 25), userId]));
    const users = await prisma.user.findMany({
      where: { id: { in: topIds } },
      select: { id: true, fullName: true, avatarUrl: true },
    });
    const userMap = new Map(users.map((u) => [u.id, u]));

    const entries = sortedIds.slice(0, 25).map((uid, idx) => {
      const u = userMap.get(uid);
      const st = scoreByUser.get(uid)!;
      const isMe = uid === userId;
      return {
        rank: idx + 1,
        userId: uid,
        name: u?.fullName?.trim() || (isMe ? meUser?.fullName || 'শিক্ষার্থী' : 'শিক্ষার্থী'),
        avatarUrl: u?.avatarUrl || null,
        points: st.points,
        solved: st.solved,
        attempts: st.attempts,
        isMe,
      };
    });

    const myStats = scoreByUser.get(userId)!;
    const prevPoints = myIndex > 0 ? scoreByUser.get(sortedIds[myIndex - 1])?.points ?? myStats.points : myStats.points;
    const pointsToNext = myIndex > 0 ? Number(Math.max(0, prevPoints - myStats.points).toFixed(2)) : 0;

    return res.json({
      myRank: myIndex + 1,
      myPoints: myStats.points,
      mySolved: myStats.solved,
      pointsToNext,
      totalParticipants: sortedIds.length,
      entries,
    });
  } catch (err) {
    next(err);
  }
});

// Multi-Chapter Question Bank Study Reader (Subject + Selected Chapters + Format)
router.post('/study-chapters', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({
        subject: z.string().min(1),
        chapters: z.array(z.string()).default([]),
        questionFormat: z.enum(['MCQ', 'CQ', 'KA_VANDAR', 'KHA_VANDAR', 'WRITTEN']).default('MCQ'),
        limit: z.number().int().min(1).max(120).default(60),
      })
      .parse(req.body);

    const baseSub = stripBatchSuffix(data.subject);
    const subjectCandidates = Array.from(
      new Set([data.subject, baseSub, `${baseSub} (SSC 2027)`, `${baseSub} (SSC 27)`])
    );

    const candidateExams = await prisma.exam.findMany({
      where: {
        isPublished: true,
        subject: { in: subjectCandidates },
      },
      include: {
        questions: {
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        },
      },
    });

    const allowedChapters = new Set(data.chapters.map((c) => c.trim()).filter(Boolean));
    const out: Array<{
      id: string;
      number: number;
      prompt: string;
      options: Array<{ id: string; text: string }>;
      correctOption: string;
      correctAnswerText: string;
      explanation: string;
      chapterName: string;
      topic: string;
      questionType: string;
    }> = [];

    for (const ex of candidateExams) {
      for (const q of ex.questions) {
        const chapterLabel =
          q.chapterName && q.chapterName !== 'General'
            ? q.chapterName.trim()
            : ex.chapterName?.trim() || (q.topic && q.topic !== 'General' ? q.topic.trim() : ex.title.trim());

        if (
          allowedChapters.size > 0 &&
          !allowedChapters.has(chapterLabel) &&
          !allowedChapters.has((q.topic || '').trim())
        ) {
          continue;
        }

        let options: Array<{ id: string; text: string }> = [];
        try {
          const parsed = JSON.parse(q.optionsJson || '[]');
          if (Array.isArray(parsed)) {
            options = parsed
              .filter((o) => o && typeof o.text === 'string')
              .map((o) => ({ id: String(o.id || ''), text: String(o.text) }));
          }
        } catch {
          options = [];
        }
        const matchedOpt = options.find((o) => o.id === q.correctOption);
        const correctAnswerText = matchedOpt ? matchedOpt.text : q.correctOption || '';

        out.push({
          id: q.id,
          number: out.length + 1,
          prompt: q.prompt,
          options,
          correctOption: q.correctOption,
          correctAnswerText,
          explanation: q.explanation || '',
          chapterName: chapterLabel,
          topic: q.topic || 'General',
          questionType: q.questionType || ex.questionFormat || 'MCQ',
        });
        if (out.length >= data.limit) break;
      }
      if (out.length >= data.limit) break;
    }

    return res.json({
      subject: baseSub,
      questionFormat: data.questionFormat,
      totalReturned: out.length,
      questions: out,
    });
  } catch (err) {
    next(err);
  }
});

// Create a personalized Mock Exam / Quick Practice attempt from selected subjects/chapters/topics
router.post('/custom-attempt', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({
        mode: z.enum(['MOCK', 'QUICK_PRACTICE']).default('MOCK'),
        selections: z
          .array(
            z.object({
              subject: z.string().min(1),
              chapters: z.array(z.string()).default([]),
            })
          )
          .min(1),
        questionType: z.enum(['MCQ', 'CQ', 'KA_VANDAR', 'KHA_VANDAR', 'WRITTEN']).default('MCQ'),
        questionCount: z.number().int().min(1).max(100).default(25),
        durationMinutes: z.number().int().min(1).max(180).default(25),
        negativeMarking: z.number().min(0).max(1).optional(),
        onlyWrong: z.boolean().default(false),
      })
      .parse(req.body);

    const userId = req.user!.sub;
    const selectedSubjects = data.selections.map((s) => stripBatchSuffix(s.subject));
    const subjectCandidates = Array.from(
      new Set([
        ...selectedSubjects,
        ...selectedSubjects.map((s) => `${s} (SSC 2027)`),
        ...selectedSubjects.map((s) => `${s} (SSC 27)`),
      ])
    );

    const candidateExams = await prisma.exam.findMany({
      where: {
        isPublished: true,
        subject: { in: subjectCandidates },
      },
      include: { questions: true },
    });

    let wrongIds: Set<string> | null = null;
    if (data.onlyWrong) {
      const wrongs = await prisma.examAnswer.findMany({
        where: { attempt: { userId, status: { not: 'IN_PROGRESS' } }, isCorrect: false },
        select: { questionId: true },
      });
      wrongIds = new Set(wrongs.map((w) => w.questionId));
    }

    const chapterFilterBySubject = new Map<string, Set<string>>();
    for (const sel of data.selections) {
      if (sel.chapters.length > 0) {
        const cleanSub = stripBatchSuffix(sel.subject);
        chapterFilterBySubject.set(sel.subject, new Set(sel.chapters));
        chapterFilterBySubject.set(cleanSub, new Set(sel.chapters));
      }
    }

    const pool: Array<{
      prompt: string;
      optionsJson: string;
      correctOption: string;
      explanation: string;
      marks: number;
      chapterName: string;
      topic: string;
      questionType: string;
      difficulty: string;
    }> = [];

    for (const ex of candidateExams) {
      const allowedChapters =
        chapterFilterBySubject.get(ex.subject) ||
        chapterFilterBySubject.get(stripBatchSuffix(ex.subject));
      for (const q of ex.questions) {
        if (wrongIds && !wrongIds.has(q.id)) continue;
        const chapterLabel =
          q.chapterName && q.chapterName !== 'General'
            ? q.chapterName.trim()
            : ex.chapterName?.trim() || (q.topic && q.topic !== 'General' ? q.topic.trim() : ex.title.trim());

        if (allowedChapters && allowedChapters.size > 0 && !allowedChapters.has(chapterLabel) && !allowedChapters.has(q.topic)) {
          continue;
        }
        pool.push({
          prompt: q.prompt,
          optionsJson: q.optionsJson,
          correctOption: q.correctOption,
          explanation: q.explanation,
          marks: q.marks,
          chapterName: chapterLabel,
          topic: q.topic,
          questionType: q.questionType,
          difficulty: q.difficulty,
        });
      }
    }

    if (pool.length === 0) {
      return res.status(400).json({
        error: data.onlyWrong
          ? 'সিলেক্টেড টপিকে কোনো পূর্বের ভুল করা প্রশ্ন পাওয়া যায়নি।'
          : 'সিলেক্টেড বিষয় বা টপিকে এই ধরনের কোনো প্রশ্ন পাওয়া যায়নি।',
      });
    }

    const chosen = shuffleArray(pool).slice(0, Math.min(data.questionCount, pool.length));
    const totalMarks = chosen.reduce((sum, q) => sum + q.marks, 0);
    const subjectTitle = selectedSubjects.slice(0, 2).join(', ') + (selectedSubjects.length > 2 ? ` +${selectedSubjects.length - 2}` : '');
    const examTitle =
      data.mode === 'QUICK_PRACTICE'
        ? `দ্রুত প্র্যাকটিস — ${subjectTitle}`
        : `মক পরীক্ষা — ${subjectTitle}`;

    // Create private personalized exam (isPublished: false so it never leaks to other users)
    const customExam = await prisma.exam.create({
      data: {
        title: examTitle,
        description: `Personalized ${data.mode === 'MOCK' ? 'Mock Exam' : 'Quick Practice'} (${chosen.length} questions)`,
        examType: data.mode === 'MOCK' ? 'MODEL' : 'PRACTICE',
        subject: selectedSubjects[0],
        questionFormat: data.questionType,
        sourceTag: 'MODEL',
        durationMinutes: data.durationMinutes,
        totalMarks,
        passingPercent: 60,
        negativeMarking:
          typeof data.negativeMarking === 'number'
            ? data.negativeMarking
            : data.mode === 'MOCK'
              ? 0.25
              : 0,
        randomizeQuestions: true,
        randomizeOptions: true,
        isPublished: false,
        questions: {
          create: chosen.map((q, idx) => ({
            prompt: q.prompt,
            optionsJson: q.optionsJson,
            correctOption: q.correctOption,
            explanation: q.explanation,
            marks: q.marks,
            chapterName: q.chapterName,
            topic: q.topic,
            questionType: q.questionType,
            difficulty: q.difficulty,
            sortOrder: idx + 1,
          })),
        },
      },
      include: { questions: { orderBy: { sortOrder: 'asc' } } },
    });

    const optionOrders: Record<string, string[]> = {};
    const serializedQuestions = customExam.questions.map((q) => {
      const rawOpts: Array<{ id: string; text: string }> = JSON.parse(q.optionsJson);
      const opts = shuffleArray(rawOpts);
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
    const expiresAt = new Date(startedAt.getTime() + customExam.durationMinutes * 60 * 1000);

    const attempt = await prisma.examAttempt.create({
      data: {
        examId: customExam.id,
        userId,
        questionOrderJson: JSON.stringify(customExam.questions.map((q) => q.id)),
        optionOrdersJson: JSON.stringify(optionOrders),
        startedAt,
        expiresAt,
      },
    });

    return res.status(201).json({
      attemptId: attempt.id,
      exam: {
        id: customExam.id,
        title: customExam.title,
        examType: customExam.examType,
        durationMinutes: customExam.durationMinutes,
        negativeMarking: customExam.negativeMarking,
        passingPercent: customExam.passingPercent,
      },
      startedAt,
      expiresAt,
      questions: serializedQuestions,
    });
  } catch (err) {
    next(err);
  }
});

// Resume any active attempt by attemptId (supports custom mock exams & standard exams)
router.get('/attempts/:attemptId/resume', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: String(req.params.attemptId) },
      include: {
        exam: { include: { questions: true } },
        answers: true,
      },
    });

    if (!attempt || attempt.userId !== req.user!.sub) {
      return res.status(404).json({ error: 'Exam attempt not found' });
    }
    if (attempt.status !== 'IN_PROGRESS') {
      return res.status(409).json({ error: 'Attempt already submitted', attemptId: attempt.id });
    }
    if (attempt.expiresAt <= new Date()) {
      await finalizeAttempt(attempt.id, 'AUTO_SUBMITTED');
      return res.status(410).json({ error: 'Time expired. Exam auto-submitted.', attemptId: attempt.id });
    }

    const qOrder: string[] = JSON.parse(attempt.questionOrderJson);
    const optOrders: Record<string, string[]> = JSON.parse(attempt.optionOrdersJson);
    const qMap = new Map(attempt.exam.questions.map((q) => [q.id, q]));
    const ansMap = new Map(attempt.answers.map((a) => [a.questionId, a]));

    return res.json({
      attemptId: attempt.id,
      exam: {
        id: attempt.exam.id,
        title: attempt.exam.title,
        examType: attempt.exam.examType,
        durationMinutes: attempt.exam.durationMinutes,
        negativeMarking: attempt.exam.negativeMarking,
        passingPercent: attempt.exam.passingPercent,
      },
      startedAt: attempt.startedAt,
      expiresAt: attempt.expiresAt,
      questions: qOrder
        .map((qid) => {
          const q = qMap.get(qid);
          if (!q) return null;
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
        })
        .filter(Boolean),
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

    // Enforce backend course enrollment check whenever an exam belongs to a paid course
    if (exam.courseId && req.user!.role !== 'ADMIN') {
      const parentCourse = await prisma.course.findUnique({
        where: { id: exam.courseId },
        select: { id: true, priceCents: true, originalCents: true, isPremium: true },
      });
      if (parentCourse && resolvePaidPriceCents(parentCourse) > 0) {
        const enrollment = await prisma.enrollment.findUnique({
          where: { userId_courseId: { userId: req.user!.sub, courseId: parentCourse.id } },
        });
        if (!isPaidActiveEnrollment(enrollment)) {
          return res.status(403).json({
            code: 'COURSE_ENROLLMENT_REQUIRED',
            error: 'Please enroll in this course to start course-exclusive exams.',
          });
        }
      }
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

// Single-roundtrip bulk answer save + submission + full result review for instant mobile Exam Hub completion
router.post('/attempts/:attemptId/submit-bulk', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({
        answers: z
          .array(
            z.object({
              questionId: z.string().min(1),
              selectedOption: z.string().nullable().optional(),
            })
          )
          .default([]),
      })
      .parse(req.body);

    const attemptId = String(req.params.attemptId);
    const attempt = await prisma.examAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt || attempt.userId !== req.user!.sub) {
      return res.status(404).json({ error: 'Exam attempt not found' });
    }

    if (attempt.status === 'IN_PROGRESS' && data.answers.length > 0) {
      await prisma.$transaction(
        data.answers.map((item) =>
          prisma.examAnswer.upsert({
            where: { attemptId_questionId: { attemptId, questionId: item.questionId } },
            update: { selectedOption: item.selectedOption ?? null },
            create: {
              attemptId,
              questionId: item.questionId,
              selectedOption: item.selectedOption ?? null,
              markedForReview: false,
            },
          })
        )
      );
    }

    const isExpired = attempt.expiresAt <= new Date();
    const finalized = await finalizeAttempt(attemptId, isExpired ? 'AUTO_SUBMITTED' : 'SUBMITTED');
    if (!finalized) {
      return res.status(404).json({ error: 'Exam attempt could not be finalized' });
    }

    const qOrder: string[] = JSON.parse(finalized.questionOrderJson);
    const qMap = new Map(finalized.exam.questions.map((q) => [q.id, q]));
    const ansMap = new Map(finalized.answers.map((a) => [a.questionId, a]));

    const review = qOrder
      .map((qid) => {
        const q = qMap.get(qid);
        if (!q) return null;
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
      })
      .filter(Boolean);

    return res.json({
      attempt: {
        id: finalized.id,
        status: finalized.status,
        score: finalized.score,
        maxScore: finalized.maxScore,
        accuracyPercent: finalized.accuracyPercent,
        correctCount: finalized.correctCount,
        incorrectCount: finalized.incorrectCount,
        unansweredCount: finalized.unansweredCount,
        negativeDeducted: finalized.negativeDeducted,
        passed: finalized.passed,
      },
      review,
    });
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
