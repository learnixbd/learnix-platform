import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const QBANK_API_BASE =
  process.env.QBANK_API_BASE ||
  'https://krishnodiaraisaobayedhighschool.site/api/qbank/export';
const QBANK_API_KEY = process.env.QBANK_API_KEY || '';
if (!QBANK_API_KEY) {
  throw new Error('Set QBANK_API_KEY environment variable before running this script.');
}

const SUBJECT_MAP: Record<string, string> = {
  'bangla-1': 'Bangla 1st Paper (SSC 2027)',
  'bangla-2': 'Bangla 2nd Paper (SSC 2027)',
  'english-1': 'English 1st Paper (SSC 2027)',
  'english-2': 'English 2nd Paper (SSC 2027)',
  'general-math': 'General Math (SSC 2027)',
  'higher-math': 'Higher Math (SSC 2027)',
  physics: 'Physics (SSC 2027)',
  chemistry: 'Chemistry (SSC 2027)',
  biology: 'Biology (SSC 2027)',
  ict: 'ICT (SSC 2027)',
  bgs: 'Bangladesh & Global Studies (SSC 2027)',
  religion: 'Religion & Moral Education (SSC 2027)',
};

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

async function fetchSubjectMcqs(sub: string): Promise<Record<string, RawTopicEntry>> {
  const url = `${QBANK_API_BASE}?key=${encodeURIComponent(QBANK_API_KEY)}&sub=${encodeURIComponent(sub)}&type=mcq`;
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

async function main() {
  console.log('=== Learnix SSC Batch 2027 (Class 10) Question Bank Importer ===');
  let totalExamsImported = 0;
  let totalQuestionsImported = 0;
  let totalSkippedInvalid = 0;

  for (const sub of SUBJECT_SLUGS) {
    const subjectLabel = SUBJECT_MAP[sub];
    console.log(`\nFetching subject: ${sub} (${subjectLabel})...`);
    const topicsMap = await fetchSubjectMcqs(sub);
    const entries = Object.entries(topicsMap);
    console.log(`  Found ${entries.length} chapters/topics in ${sub}.`);

    let subQuestions = 0;
    let subExams = 0;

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
          totalSkippedInvalid++;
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
        'Class 10 • SSC Batch 2027',
        subjectLabel,
        sectionName ? `Section: ${sectionName}` : '',
        `${validQuestions.length} Board & Practice MCQs`,
      ]
        .filter(Boolean)
        .join(' • ');

      // Upsert exam deterministically
      await prisma.exam.upsert({
        where: { id: examId },
        create: {
          id: examId,
          title: `${topicName} — SSC 2027`,
          description,
          examType: 'CHAPTER',
          subject: subjectLabel,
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
          title: `${topicName} — SSC 2027`,
          description,
          subject: subjectLabel,
          durationMinutes,
          totalMarks: validQuestions.length,
          passingPercent: 33,
          isPublished: true,
        },
      });

      // Replace questions cleanly if re-importing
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

      subExams++;
      subQuestions += validQuestions.length;
    }

    totalExamsImported += subExams;
    totalQuestionsImported += subQuestions;
    console.log(`  ✓ ${sub}: ${subExams} exams, ${subQuestions} MCQs imported.`);
  }

  console.log('\n=======================================================');
  console.log(`DONE! Total Exams: ${totalExamsImported}`);
  console.log(`Total MCQs Imported: ${totalQuestionsImported}`);
  console.log(`Skipped Invalid: ${totalSkippedInvalid}`);
  console.log('=======================================================');
}

main()
  .catch((err) => {
    console.error('IMPORT FAILED:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
