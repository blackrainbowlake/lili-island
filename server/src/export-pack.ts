import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEED_GRADE1_QUESTIONS } from './seed-grade1.js';
import { PurrDb, resolveDefaultDbPath } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ids = new Set<string>();
const bySubject: Record<string, number> = { math: 0, chinese: 0, english: 0 };
const byStage: Record<string, number> = {};
const answerDist: Record<string, number> = { o1: 0, o2: 0, o3: 0, o4: 0 };

for (const q of SEED_GRADE1_QUESTIONS) {
  if (ids.has(q.id)) throw new Error(`Duplicate id: ${q.id}`);
  ids.add(q.id);
  bySubject[q.subject] = (bySubject[q.subject] ?? 0) + 1;
  const key = `${q.subject}_s${q.stage}`;
  byStage[key] = (byStage[key] ?? 0) + 1;
  if (!q.options.some((opt) => opt.id === q.answer)) {
    throw new Error(`Invalid answer for ${q.id}: ${q.answer}`);
  }
  answerDist[q.answer] = (answerDist[q.answer] ?? 0) + 1;
}

const outDir = path.resolve(__dirname, '../../question-packs');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'renjiao-grade1-5star.json');
fs.writeFileSync(
  outFile,
  JSON.stringify(
    {
      name: '2024-2025 新人教版数学 + 统编版语文 + 人教PEP一年级起点英语 · 五星学霸同步提优题库（240题）',
      version: '2.0.0',
      count: SEED_GRADE1_QUESTIONS.length,
      questions: SEED_GRADE1_QUESTIONS,
    },
    null,
    2,
  ),
  'utf8',
);

const db = new PurrDb(resolveDefaultDbPath());
const pet = db.getPet();
const builtinList = db.listQuestions({ sourceId: 'src_builtin_g1', limit: 500 });
db.close();

console.log(
  JSON.stringify(
    {
      total: SEED_GRADE1_QUESTIONS.length,
      bySubject,
      byStage,
      answerDist,
      exportedFile: outFile,
      liveDbBuiltinCount: builtinList.total,
      preservedPetCoins: pet.coins,
      preservedIntimacy: pet.intimacy,
    },
    null,
    2,
  ),
);
