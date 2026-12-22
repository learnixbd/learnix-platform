import crypto from 'crypto';
import { prisma } from '../lib/prisma';

const DEFAULT_QBANK_API_BASE = 'https://krishnodiaraisaobayedhighschool.site/api/qbank/export';

const SUBJECT_MAP: Record<string, string> = {
  'bangla-1': 'Bangla 1st Paper',
  'bangla-2': 'Bangla 2nd Paper',
  'english-1': 'English 1st Paper',
  'english-2': 'English 2nd Paper',
  'general-math': 'General Math',
  'higher-math': 'Higher Math',
  physics: 'Physics',
  chemistry: 'Chemistry',
  biology: 'Biology',
  ict: 'ICT',
  bgs: 'Bangladesh & Global Studies',
  religion: 'Religion & Moral Education',
};

export function stripBatchSuffix(label: string): string {
  return label
    .replace(/\s*\((?:SSC|HSC)\s*20?\d{2}\)\s*$/i, '')
    .replace(/\s*[—–-]\s*(?:SSC|HSC)\s*20?\d{2}\s*$/i, '')
    .trim();
}

const SUBJECT_SLUGS = Object.keys(SUBJECT_MAP);
const OPTION_IDS = ['A', 'B', 'C', 'D', 'E', 'F'];

interface RawMcq {
  id?: string;
  q?: string;
  img?: string;
  tag?: string;
  opts?: string[];
  ans?: number;
  exp?: string;
}

interface RawTopicEntry {
  key?: string;
  sub?: string;
  sec?: string;
  topic?: string;
  mcqTimeMin?: number;
  mcqCount?: number;
  mcqs?: RawMcq[];
}

export interface QbankSyncState {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  currentSubject: string | null;
  completedSubjects: string[];
  totalSubjects: number;
  examsImported: number;
  questionsImported: number;
  skippedInvalid: number;
  lastError: string | null;
}

const syncState: QbankSyncState = {
  running: false,
  startedAt: null,
  finishedAt: null,
  currentSubject: null,
  completedSubjects: [],
  totalSubjects: SUBJECT_SLUGS.length,
  examsImported: 0,
  questionsImported: 0,
  skippedInvalid: 0,
  lastError: null,
};

export function getQbankSyncState(): QbankSyncState {
  return { ...syncState, completedSubjects: [...syncState.completedSubjects] };
}

function deterministicExamId(sub: string, topicKey: string): string {
  const hash = crypto.createHash('sha256').update(topicKey).digest('hex').slice(0, 12);
  return `ssc2027_${sub.replace(/[^a-z0-9]/gi, '_')}_${hash}`;
}

function cleanLatexForDisplay(text: string): string {
  if (!text) return '';
  return text
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\circ/g, '°')
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\pm/g, '±')
    .replace(/\\leq/g, '≤')
    .replace(/\\geq/g, '≥')
    .replace(/\\neq/g, '≠')
    .replace(/\\approx/g, '≈')
    .replace(/\\infty/g, '∞')
    .replace(/\\pi/g, 'π')
    .replace(/\\theta/g, 'θ')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\gamma/g, 'γ')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\Omega/g, 'Ω')
    .replace(/\\mu/g, 'μ')
    .replace(/\\lambda/g, 'λ')
    .replace(/\\rightarrow/g, '→')
    .replace(/\\leftarrow/g, '←')
    .replace(/\\Rightarrow/g, '⇒')
    .replace(/\\\(|\\\)/g, '')
    .trim();
}

async function fetchSubjectMcqs(
  apiBase: string,
  apiKey: string,
  sub: string
): Promise<Record<string, RawTopicEntry>> {
  const url = `${apiBase}?key=${encodeURIComponent(apiKey)}&sub=${encodeURIComponent(sub)}&type=mcq`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch subject ${sub}: HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    ok?: boolean;
    topics?: Record<string, RawTopicEntry> | RawTopicEntry[];
  };
  if (!data.ok || !data.topics) {
    throw new Error(`Invalid response payload for subject ${sub}`);
  }
  if (Array.isArray(data.topics)) {
    const map: Record<string, RawTopicEntry> = {};
    for (const item of data.topics) {
      const k = item.key || `${sub}::${item.topic || 'Untitled'}`;
      map[k] = item;
    }
    return map;
  }
  return data.topics;
}

async function runSync(apiBase: string, apiKey: string): Promise<void> {
  syncState.running = true;
  syncState.startedAt = new Date().toISOString();
  syncState.finishedAt = null;
  syncState.currentSubject = null;
  syncState.completedSubjects = [];
  syncState.examsImported = 0;
  syncState.questionsImported = 0;
  syncState.skippedInvalid = 0;
  syncState.lastError = null;

  try {
    console.log('[QBank] Starting SSC Batch 2027 (Class 10) Question Bank sync...');
    for (const sub of SUBJECT_SLUGS) {
      const subjectLabel = SUBJECT_MAP[sub];
      syncState.currentSubject = sub;
      const topicsMap = await fetchSubjectMcqs(apiBase, apiKey, sub);
      const entries = Object.entries(topicsMap);

      for (const [rawKey, entry] of entries) {
        const mcqs = Array.isArray(entry.mcqs) ? entry.mcqs : [];
        if (mcqs.length === 0) continue;

        const topicName = (entry.topic || rawKey.split('::')[1] || 'General Chapter').trim();
        const sectionName = (entry.sec || '').trim();
        const examId = deterministicExamId(sub, rawKey);

        const validQuestions: Array<{
          examId: string;
          prompt: string;
          optionsJson: string;
          correctOption: string;
          explanation: string;
          marks: number;
          topic: string;
          difficulty: string;
          sortOrder: number;
        }> = [];

        for (let i = 0; i < mcqs.length; i++) {
          const m = mcqs[i];
          const rawPrompt = cleanLatexForDisplay(String(m.q || ''));
          const rawOpts = Array.isArray(m.opts)
            ? m.opts.map((o) => cleanLatexForDisplay(String(o || '')))
            : [];

          if (!rawPrompt || rawOpts.length < 2) {
            syncState.skippedInvalid++;
            continue;
          }

          const ansIndex =
            typeof m.ans === 'number' && m.ans >= 0 && m.ans < rawOpts.length ? m.ans : 0;
          const correctOption = OPTION_IDS[ansIndex] || 'A';
          const tag = (m.tag || '').trim();
          const prompt = tag ? `${rawPrompt} [${tag}]` : rawPrompt;

          const options = rawOpts.slice(0, OPTION_IDS.length).map((text, idx) => ({
            id: OPTION_IDS[idx],
            text: text || `Option ${OPTION_IDS[idx]}`,
          }));

          const rawExp = cleanLatexForDisplay(String(m.exp || ''));
          const correctText = options[ansIndex]?.text || '';
          const explanation = rawExp
            ? rawExp
            : `সঠিক উত্তর: ${correctOption}) ${correctText}${tag ? ` (${tag})` : ''}`;

          validQuestions.push({
            examId,
            prompt,
            optionsJson: JSON.stringify(options),
            correctOption,
            explanation,
            marks: 1,
            topic: topicName,
            difficulty: 'Medium',
            sortOrder: validQuestions.length + 1,
          });
        }

        if (validQuestions.length === 0) continue;

        const durationMinutes = Math.max(
          entry.mcqTimeMin && entry.mcqTimeMin > 0 ? entry.mcqTimeMin : 25,
          Math.min(180, Math.ceil(validQuestions.length * 0.75))
        );

        const description = [
          'Class 10 • Science • SSC 27',
          subjectLabel,
          sectionName ? `Section: ${sectionName}` : '',
          `${validQuestions.length} Board & Practice MCQs`,
        ]
          .filter(Boolean)
          .join(' • ');

        await prisma.exam.upsert({
          where: { id: examId },
          create: {
            id: examId,
            title: topicName,
            description,
            examType: 'CHAPTER',
            subject: subjectLabel,
            className: 'Class 10',
            groupName: 'Science',
            batchName: 'SSC 27',
            durationMinutes,
            totalMarks: validQuestions.length,
            passingPercent: 33,
            negativeMarking: 0,
            randomizeQuestions: true,
            randomizeOptions: true,
            resultMode: 'INSTANT',
            isPublished: true,
          },
          update: {
            title: topicName,
            description,
            subject: subjectLabel,
            className: 'Class 10',
            groupName: 'Science',
            batchName: 'SSC 27',
            durationMinutes,
            totalMarks: validQuestions.length,
            passingPercent: 33,
            isPublished: true,
          },
        });

        const existingCount = await prisma.question.count({ where: { examId } });
        if (existingCount !== validQuestions.length) {
          if (existingCount > 0) {
            await prisma.question.deleteMany({ where: { examId } });
          }
          const BATCH_SIZE = 500;
          for (let b = 0; b < validQuestions.length; b += BATCH_SIZE) {
            await prisma.question.createMany({
              data: validQuestions.slice(b, b + BATCH_SIZE),
            });
          }
        }

        syncState.examsImported++;
        syncState.questionsImported += validQuestions.length;
      }

      syncState.completedSubjects.push(sub);
      console.log(
        `[QBank] Completed ${sub} (${syncState.completedSubjects.length}/${SUBJECT_SLUGS.length}) — total exams: ${syncState.examsImported}, MCQs: ${syncState.questionsImported}`
      );
    }
    console.log(
      `[QBank] Sync finished: ${syncState.examsImported} exams, ${syncState.questionsImported} MCQs.`
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    syncState.lastError = msg;
    console.error('[QBank] Sync failed:', msg);
  } finally {
    syncState.running = false;
    syncState.currentSubject = null;
    syncState.finishedAt = new Date().toISOString();
  }
}

export function startSsc2027QbankSync(options?: {
  apiBase?: string;
  apiKey?: string;
}): { started: boolean; state: QbankSyncState } {
  if (syncState.running) {
    return { started: false, state: getQbankSyncState() };
  }
  const apiBase = (options?.apiBase || process.env.QBANK_API_BASE || DEFAULT_QBANK_API_BASE).trim();
  const apiKey = (options?.apiKey || process.env.QBANK_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('QBANK_API_KEY is not configured');
  }
  void runSync(apiBase, apiKey);
  return { started: true, state: getQbankSyncState() };
}

export async function normalizeExistingQbankMetadata(): Promise<number> {
  let updated = 0;
  try {
    const exams = await prisma.exam.findMany({
      select: {
        id: true,
        title: true,
        subject: true,
        className: true,
        groupName: true,
        batchName: true,
      },
    });

    const ops = [];
    for (const ex of exams) {
      const cleanSubject = stripBatchSuffix(ex.subject || 'General') || ex.subject;
      const cleanTitle = stripBatchSuffix(ex.title || '') || ex.title;
      const nextClass = ex.className?.trim() || 'Class 10';
      const nextGroup = ex.groupName?.trim() || 'Science';
      const nextBatch = ex.batchName?.trim() || 'SSC 27';

      if (
        cleanSubject !== ex.subject ||
        cleanTitle !== ex.title ||
        nextClass !== ex.className ||
        nextGroup !== ex.groupName ||
        nextBatch !== ex.batchName
      ) {
        ops.push(
          prisma.exam.update({
            where: { id: ex.id },
            data: {
              subject: cleanSubject,
              title: cleanTitle,
              className: nextClass,
              groupName: nextGroup,
              batchName: nextBatch,
            },
          })
        );
      }
    }

    const CHUNK = 100;
    for (let i = 0; i < ops.length; i += CHUNK) {
      await prisma.$transaction(ops.slice(i, i + CHUNK));
    }
    updated = ops.length;
    if (updated > 0) {
      console.log(`[QBank] Normalized ${updated} exam records (removed SSC 2027 suffix, classified as Class 10 / Science / SSC 27).`);
    }
  } catch (err) {
    console.error('[QBank] Metadata normalization error:', err);
  }
  return updated;
}

export async function ensureSsc2027QbankSeededOnStartup(): Promise<void> {
  await normalizeExistingQbankMetadata();
  const apiKey = (process.env.QBANK_API_KEY || '').trim();
  if (!apiKey) return;
  try {
    const existingSscExams = await prisma.exam.count({
      where: { id: { startsWith: 'ssc2027_' } },
    });
    if (existingSscExams < 200) {
      console.log(
        `[QBank] Found ${existingSscExams} SSC 2027 exams on startup — launching background sync...`
      );
      startSsc2027QbankSync({ apiKey });
    }
  } catch (err) {
    console.error('[QBank] Startup check failed:', err);
  }
}
