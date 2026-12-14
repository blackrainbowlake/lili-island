import type {
  AiGenerateRequest,
  AiGenerateResponse,
  ExternalSyncResponse,
  ImportQuestionsResponse,
  NextQuestionResponse,
  QuestionItem,
  QuestionOption,
  QuestionSource,
  QuestionType,
  Stage,
  Subject,
  VisualCue,
} from '../../shared/types.js';
import {
  HttpError,
  PurrDb,
  SUBJECTS,
  isStage,
  isSubject,
  validateQuestion,
} from './db.js';
import { DEMO_EXTERNAL_FEED_QUESTIONS, SEED_GRADE1_QUESTIONS } from './seed-grade1.js';

/* ------------------------------------------------------------------ */
/* 通用小工具                                                          */
/* ------------------------------------------------------------------ */

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  return fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return fallback;
}

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function uniqueId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeSubject(value: unknown): Subject | null {
  return isSubject(value) ? value : null;
}

function normalizeStage(value: unknown): Stage | null {
  if (isStage(value)) return value;
  const parsed = Number(value);
  return isStage(parsed) ? parsed : null;
}

const QUESTION_TYPE_BY_SUBJECT: Record<Subject, QuestionType> = {
  math: 'choice',
  chinese: 'hanzi_pick',
  english: 'word_pic',
};

/* ------------------------------------------------------------------ */
/* 1. 加权多题源选题                                                   */
/* ------------------------------------------------------------------ */

/** 当前学科可参与抽题的题源（启用 + 支持该学科 + 有已审核题目）。 */
function eligibleSources(db: PurrDb, subject: Subject): Array<{ source: QuestionSource; count: number }> {
  return db
    .listSources()
    .filter((source) => source.enabled && source.subjects.includes(subject))
    .map((source) => ({
      source,
      count: db.findQuestionsByStage(subject, 1, { sourceIds: [source.id] }).length
        + db.findQuestionsByStage(subject, 2, { sourceIds: [source.id] }).length
        + db.findQuestionsByStage(subject, 3, { sourceIds: [source.id] }).length
        + db.findQuestionsByStage(subject, 4, { sourceIds: [source.id] }).length,
    }))
    .filter((entry) => entry.count > 0);
}

/** 按 weight 加权挑一个题源。 */
function weightedSource(entries: Array<{ source: QuestionSource }>): QuestionSource {
  const total = entries.reduce((sum, entry) => sum + Math.max(1, entry.source.weight), 0);
  let ticket = Math.random() * total;
  for (const entry of entries) {
    ticket -= Math.max(1, entry.source.weight);
    if (ticket <= 0) return entry.source;
  }
  return entries[entries.length - 1].source;
}

/**
 * 阶段兜底顺序：当前阶段 → 低一阶 → 高一阶 → 再远的阶段。
 * 这样某一阶段题目被家长删空时，孩子依然有题可做。
 */
function stageFallbackOrder(stage: Stage): Stage[] {
  const order: Stage[] = [stage];
  for (let distance = 1; distance <= 3; distance += 1) {
    const down = stage - distance;
    const up = stage + distance;
    if (down >= 1) order.push(down as Stage);
    if (up <= 4) order.push(up as Stage);
  }
  return order;
}

function excludeRecent(questions: QuestionItem[], recentIds: string[]): QuestionItem[] {
  if (!recentIds.length) return questions;
  const recent = new Set(recentIds);
  const filtered = questions.filter((question) => !recent.has(question.id));
  return filtered.length ? filtered : questions;
}

/** 题库耗尽时的温和提示语。 */
function catPromptFor(subject: Subject, stage: Stage): string {
  const subjectName = { math: '数学', chinese: '语文', english: '英语' }[subject];
  return `小狸把${subjectName}第 ${stage} 阶的小鱼干都摆好啦，选一个答案试试吧～`;
}

export interface SelectQuestionOptions {
  mode?: 'normal' | 'review';
  mistakeChance?: number;
}

export function selectNextQuestion(
  db: PurrDb,
  subject: Subject,
  options: SelectQuestionOptions = {},
): NextQuestionResponse {
  const mode = options.mode ?? 'normal';
  const settings = db.getSettings();
  const activeStage = settings.activeStages[subject];
  const progress = db.getDailyProgress(subject);

  if (mode !== 'review' && progress.reachedLimit) {
    return {
      question: null,
      isReviewMistake: false,
      reachedDailyLimit: true,
      remainingToday: 0,
      activeStage,
      catPrompt: '今天的小鱼干已经攒够啦，明天再来陪小狸玩吧～',
    };
  }

  /* ---------- 复习模式：优先错题 ---------- */
  if (mode === 'review') {
    const picked = db.pickMistakeQuestion(subject);
    if (picked) {
      return {
        question: picked.question,
        isReviewMistake: true,
        reachedDailyLimit: false,
        remainingToday: progress.remaining,
        activeStage,
        catPrompt: '这道题上次差一点点，我们再一起看看它吧～',
      };
    }
  }

  /* ---------- 普通模式：25% 穿插错题 ---------- */
  const mistakeChance = options.mistakeChance ?? 0.25;
  if (mode === 'normal' && progress.pendingMistakes > 0 && Math.random() < mistakeChance) {
    const picked = db.pickMistakeQuestion(subject);
    if (picked) {
      return {
        question: picked.question,
        isReviewMistake: true,
        reachedDailyLimit: false,
        remainingToday: progress.remaining,
        activeStage,
        catPrompt: '小狸从贝壳里翻出一道老朋友，我们再试一次好不好？',
      };
    }
  }

  /* ---------- 加权抽题 ---------- */
  const sources = eligibleSources(db, subject);
  const recentIds = db.recentQuestionIds(14);

  if (sources.length) {
    // 先按当前阶段，多轮尝试不同题源；某阶段全空时再兜底到相邻阶段。
    for (const stage of stageFallbackOrder(activeStage)) {
      const candidates: Array<{ source: QuestionSource; pool: QuestionItem[] }> = [];
      for (const entry of sources) {
        const pool = excludeRecent(
          db.findQuestionsByStage(subject, stage, { sourceIds: [entry.source.id] }),
          recentIds,
        );
        if (pool.length) candidates.push({ source: entry.source, pool });
      }
      if (!candidates.length) continue;

      const chosen = weightedSource(candidates);
      const pool = candidates.find((candidate) => candidate.source.id === chosen.id)!.pool;
      return {
        question: pickRandom(pool),
        isReviewMistake: false,
        reachedDailyLimit: false,
        remainingToday: progress.remaining,
        activeStage,
        catPrompt: catPromptFor(subject, stage),
      };
    }
  }

  /* ---------- 兜底：内置题库直接查（防止题源被误关） ---------- */
  for (const stage of stageFallbackOrder(activeStage)) {
    const pool = excludeRecent(db.findQuestionsByStage(subject, stage), recentIds);
    if (pool.length) {
      return {
        question: pickRandom(pool),
        isReviewMistake: false,
        reachedDailyLimit: false,
        remainingToday: progress.remaining,
        activeStage,
        catPrompt: catPromptFor(subject, stage),
      };
    }
  }

  return {
    question: null,
    isReviewMistake: false,
    reachedDailyLimit: false,
    remainingToday: progress.remaining,
    activeStage,
    catPrompt: '这个学科的题库还是空的，请家长在小狸的宝箱里加几道题吧。',
  };
}

/* ------------------------------------------------------------------ */
/* 2. CSV / JSON 批量导入                                              */
/* ------------------------------------------------------------------ */

export interface CsvTable {
  headers: string[];
  rows: string[][];
}

/** 支持引号、转义引号与字段内换行的最小 CSV 解析器。 */
export function parseCsv(text: string): CsvTable {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index];
    if (inQuotes) {
      if (char === '"') {
        if (clean[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    // 只有字段开头（还没读到内容）的引号才是「引用开始」，
    // 字段中间的引号按普通字符处理，避免 Excel 导出的怪数据把逗号吃掉。
    if (char === '"' && field === '') {
      inQuotes = true;
      continue;
    }
    if (char === ',') {
      row.push(field);
      field = '';
      continue;
    }
    if (char === '\r') continue;
    if (char === '\n') {
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      continue;
    }
    field += char;
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);

  if (!rows.length) return { headers: [], rows: [] };
  const headers = rows[0].map((header) => header.trim().toLowerCase());
  return { headers, rows: rows.slice(1) };
}

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export const CSV_COLUMNS = [
  'id',
  'subject',
  'stage',
  'questionType',
  'prompt',
  'audioText',
  'audioLang',
  'optionA',
  'optionB',
  'optionC',
  'optionD',
  'answerIndex',
  'hint',
  'explanation',
  'knowledgeTag',
  'visualCue',
] as const;

function rowToQuestion(
  cells: Record<string, string>,
  source: QuestionSource,
  rowNumber: number,
): QuestionItem {
  const subject = normalizeSubject(cells.subject);
  if (!subject) throw new Error(`第 ${rowNumber} 行：subject 必须是 math / chinese / english`);
  const stage = normalizeStage(cells.stage);
  if (!stage) throw new Error(`第 ${rowNumber} 行：stage 必须是 1-4`);

  const optionLabels = [cells.optiona, cells.optionb, cells.optionc, cells.optiond]
    .map((label) => (label ?? '').trim())
    .filter(Boolean);
  if (optionLabels.length < 2) {
    throw new Error(`第 ${rowNumber} 行：至少需要 optionA / optionB 两个选项`);
  }

  const options: QuestionOption[] = optionLabels.map((label, index) => ({
    id: `o${index + 1}`,
    label,
  }));

  let answer: string;
  const answerIndex = asNumber(cells.answerindex, 0);
  if (answerIndex >= 1 && answerIndex <= options.length) {
    answer = options[answerIndex - 1].id;
  } else if (cells.answer && options.some((option) => option.id === cells.answer)) {
    answer = cells.answer;
  } else {
    throw new Error(`第 ${rowNumber} 行：answerIndex 需要是 1-${options.length}`);
  }

  const questionType = (
    cells.questiontype && cells.questiontype.trim() ? cells.questiontype.trim() : QUESTION_TYPE_BY_SUBJECT[subject]
  ) as QuestionType;

  let visualCue: VisualCue | null = null;
  if (cells.visualcue && cells.visualcue.trim()) {
    try {
      visualCue = JSON.parse(cells.visualcue) as VisualCue;
    } catch {
      throw new Error(`第 ${rowNumber} 行：visualCue 不是合法 JSON`);
    }
  }

  const question: QuestionItem = {
    id: cells.id && cells.id.trim() ? cells.id.trim() : uniqueId('import'),
    subject,
    stage,
    questionType,
    prompt: (cells.prompt ?? '').trim(),
    audioText: (cells.audiotext ?? '').trim() || (cells.prompt ?? '').trim(),
    audioLang: (cells.audiolang ?? '').trim() === 'en-US' ? 'en-US' : 'zh-CN',
    options,
    answer,
    hint: (cells.hint ?? '').trim() || '再读一遍题目，小狸相信你可以的。',
    explanation: (cells.explanation ?? '').trim(),
    knowledgeTag: (cells.knowledgetag ?? '').trim() || '家长导入',
    visualCue,
    sourceId: source.id,
    sourceType: source.type,
    sourceName: source.name,
    approved: true,
    createdAt: new Date().toISOString(),
  };
  validateQuestion(question);
  return question;
}

/** 把任意 JSON 形状的条目整理成 QuestionItem。 */
export function coerceQuestionItem(
  raw: unknown,
  source: QuestionSource,
  index: number,
): QuestionItem {
  if (!raw || typeof raw !== 'object') throw new Error(`第 ${index + 1} 条：不是对象`);
  const record = raw as Record<string, unknown>;
  const subject = normalizeSubject(record.subject);
  if (!subject) throw new Error(`第 ${index + 1} 条：subject 不合法`);
  const stage = normalizeStage(record.stage);
  if (!stage) throw new Error(`第 ${index + 1} 条：stage 不合法`);

  const rawOptions = record.options;
  if (!Array.isArray(rawOptions) || rawOptions.length < 2) {
    throw new Error(`第 ${index + 1} 条：options 至少要有 2 项`);
  }
  const options: QuestionOption[] = rawOptions.map((option, optionIndex) => {
    if (typeof option === 'string') {
      return { id: `o${optionIndex + 1}`, label: option };
    }
    if (option && typeof option === 'object') {
      const item = option as Record<string, unknown>;
      const label = asString(item.label).trim();
      if (!label) throw new Error(`第 ${index + 1} 条：选项 ${optionIndex + 1} 缺少 label`);
      const normalized: QuestionOption = {
        id: asString(item.id).trim() || `o${optionIndex + 1}`,
        label,
      };
      const sublabel = asString(item.sublabel).trim();
      if (sublabel) normalized.sublabel = sublabel;
      const emoji = asString(item.emoji).trim();
      if (emoji) normalized.emoji = emoji;
      const audioText = asString(item.audioText).trim();
      if (audioText) normalized.audioText = audioText;
      return normalized;
    }
    throw new Error(`第 ${index + 1} 条：选项 ${optionIndex + 1} 不合法`);
  });

  // answer 支持三种写法：选项 id、选项 label、从 1 开始的序号。
  const answerRaw = record.answer;
  let answer = asString(answerRaw).trim();
  if (!answer || !options.some((option) => option.id === answer)) {
    const numericAnswer = typeof answerRaw === 'number' ? answerRaw : Number.NaN;
    const asIndex = Number.isFinite(numericAnswer)
      ? numericAnswer
      : asNumber(answerRaw, 0);
    const byLabel = options.find((option) => option.label === answer);
    const explicitIndex = asNumber(record.answerIndex, 0);
    if (asIndex >= 1 && asIndex <= options.length) {
      answer = options[asIndex - 1].id;
    } else if (byLabel) {
      answer = byLabel.id;
    } else if (explicitIndex >= 1 && explicitIndex <= options.length) {
      answer = options[explicitIndex - 1].id;
    } else {
      throw new Error(`第 ${index + 1} 条：answer 没有匹配任何选项`);
    }
  }

  const questionType = (
    asString(record.questionType).trim() || QUESTION_TYPE_BY_SUBJECT[subject]
  ) as QuestionType;

  const visualCue =
    record.visualCue && typeof record.visualCue === 'object'
      ? (record.visualCue as VisualCue)
      : null;

  const prompt = asString(record.prompt).trim();
  const question: QuestionItem = {
    id: asString(record.id).trim() || uniqueId('import'),
    subject,
    stage,
    questionType,
    prompt,
    audioText: asString(record.audioText).trim() || prompt,
    audioLang: asString(record.audioLang).trim() === 'en-US' ? 'en-US' : 'zh-CN',
    options,
    answer,
    hint: asString(record.hint).trim() || '再读一遍题目，小狸相信你可以的。',
    explanation: asString(record.explanation).trim(),
    knowledgeTag: asString(record.knowledgeTag).trim() || '家长导入',
    visualCue,
    sourceId: source.id,
    sourceType: source.type,
    sourceName: source.name,
    approved: record.approved === false ? false : true,
    createdAt: asString(record.createdAt).trim() || new Date().toISOString(),
  };
  validateQuestion(question);
  return question;
}

export function importQuestions(
  db: PurrDb,
  payload: string,
  format: 'json' | 'csv',
  sourceId?: string,
): ImportQuestionsResponse {
  const resolvedSourceId = sourceId && sourceId.trim() ? sourceId.trim() : 'src_custom_parent';
  const source = db.getSource(resolvedSourceId);
  if (!source) throw new HttpError(400, '导入目标题源不存在');

  if (!payload || !payload.trim()) {
    return { importedCount: 0, skippedCount: 0, errors: ['导入内容为空'] };
  }

  const questions: QuestionItem[] = [];
  const errors: string[] = [];
  let skippedCount = 0;

  if (format === 'csv') {
    const table = parseCsv(payload);
    if (!table.headers.length) {
      return { importedCount: 0, skippedCount: 0, errors: ['CSV 内容为空'] };
    }
    const missing = ['subject', 'stage', 'prompt', 'optiona', 'answerindex'].filter(
      (column) => !table.headers.includes(column),
    );
    if (missing.length) {
      return {
        importedCount: 0,
        skippedCount: 0,
        errors: [`CSV 缺少必要列：${missing.join(', ')}`],
      };
    }
    table.rows.forEach((cells, rowIndex) => {
      const record: Record<string, string> = {};
      table.headers.forEach((header, columnIndex) => {
        record[header] = cells[columnIndex] ?? '';
      });
      try {
        questions.push(rowToQuestion(record, source, rowIndex + 2));
      } catch (error) {
        skippedCount += 1;
        errors.push(error instanceof Error ? error.message : String(error));
      }
    });
  } else {
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch (error) {
      return {
        importedCount: 0,
        skippedCount: 0,
        errors: [`JSON 解析失败：${error instanceof Error ? error.message : String(error)}`],
      };
    }
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown }).questions)
        ? ((parsed as { questions: unknown[] }).questions as unknown[])
        : null;
    if (!list) {
      return {
        importedCount: 0,
        skippedCount: 0,
        errors: ['JSON 需要是题目数组，或 { "questions": [...] }'],
      };
    }
    list.forEach((raw, index) => {
      try {
        questions.push(coerceQuestionItem(raw, source, index));
      } catch (error) {
        skippedCount += 1;
        errors.push(error instanceof Error ? error.message : String(error));
      }
    });
  }

  const inserted = db.insertImportedQuestions(questions, { skipExisting: true });
  return {
    importedCount: inserted.importedCount,
    skippedCount: skippedCount + inserted.skippedCount,
    errors: [...errors, ...inserted.errors],
  };
}

/** 下载用的 CSV / JSON 模板（含 3 道示例题）。 */
export function getImportTemplate(format: 'json' | 'csv'): {
  body: string;
  contentType: string;
  filename: string;
} {
  const samples = SEED_GRADE1_QUESTIONS.filter((question) =>
    ['g1_math_s2_01', 'g1_chinese_s2_06', 'g1_english_s2_07'].includes(question.id),
  );
  if (format === 'json') {
    const payload = {
      name: '小狸的呼噜岛 · 小学一年级题库导入模板',
      instructions:
        'questions 数组内每条题目的 id 可省略（会自动生成）；answer 必须等于某个 options[].id，也可以写 answerIndex（从 1 开始）。',
      questions: samples.map((question) => ({
        id: question.id,
        subject: question.subject,
        stage: question.stage,
        questionType: question.questionType,
        prompt: question.prompt,
        audioText: question.audioText,
        audioLang: question.audioLang,
        options: question.options,
        answer: question.answer,
        hint: question.hint,
        explanation: question.explanation,
        knowledgeTag: question.knowledgeTag,
        visualCue: question.visualCue ?? null,
        approved: true,
      })),
    };
    return {
      body: JSON.stringify(payload, null, 2),
      contentType: 'application/json; charset=utf-8',
      filename: 'purr-island-grade1-template.json',
    };
  }

  const lines: string[] = [CSV_COLUMNS.join(',')];
  for (const question of samples) {
    const cells = [
      question.id,
      question.subject,
      String(question.stage),
      question.questionType,
      question.prompt,
      question.audioText,
      question.audioLang,
      question.options[0]?.label ?? '',
      question.options[1]?.label ?? '',
      question.options[2]?.label ?? '',
      question.options[3]?.label ?? '',
      String(question.options.findIndex((option) => option.id === question.answer) + 1),
      question.hint,
      question.explanation ?? '',
      question.knowledgeTag,
      question.visualCue ? JSON.stringify(question.visualCue) : '',
    ];
    lines.push(cells.map((cell) => csvEscape(String(cell))).join(','));
  }
  return {
    body: `\uFEFF${lines.join('\r\n')}\r\n`,
    contentType: 'text/csv; charset=utf-8',
    filename: 'purr-island-grade1-template.csv',
  };
}

/* ------------------------------------------------------------------ */
/* 3. AI 动态出题                                                      */
/* ------------------------------------------------------------------ */

const SUBJECT_LABEL: Record<Subject, string> = {
  math: '数学',
  chinese: '语文',
  english: '英语',
};

function buildAiPrompt(request: AiGenerateRequest): string {
  const subject = SUBJECT_LABEL[request.subject];
  return [
    '你是中国小学一年级（人教版/统编版）的资深教研老师，正在为一款儿童教育游戏出题。',
    `学科：${subject}；难度阶段：第 ${request.stage} 阶（1 最简单，4 为拓展）；需要出 ${request.count} 道题。`,
    request.topicHint ? `额外知识点提示：${request.topicHint}` : '',
    request.focusWeakPoints ? '请重点针对孩子最近容易错的同类知识点。' : '',
    '要求：',
    '1. 只返回 JSON，不要任何解释文字或 Markdown 代码块。',
    '2. JSON 形状：{"questions":[{"prompt":"题干","audioText":"朗读文本","audioLang":"zh-CN 或 en-US","options":[{"id":"o1","label":"选项"}],"answer":"o1","hint":"温和的提示","explanation":"讲解","knowledgeTag":"知识点","visualCue":null}]}',
    '3. 每题必须有 3-4 个选项，answer 必须等于其中一个选项 id。',
    '4. 语言温暖、儿童友好，错误提示不能出现“错了/笨”等打击性措辞。',
    '5. 数学题避免超纲（一年级以内）；英语题请给英文题干并把 audioLang 设为 en-US。',
  ]
    .filter(Boolean)
    .join('\n');
}

interface AiProviderConfig {
  providerFormat: 'openai' | 'gemini';
  baseUrl: string;
  apiKey: string;
  model: string;
}

function resolveAiConfig(source: QuestionSource): AiProviderConfig {
  const config: QuestionSource['config'] = source.config ?? {};
  const providerFormat = config.providerFormat === 'gemini' ? 'gemini' : 'openai';
  const defaultBase =
    providerFormat === 'gemini'
      ? 'https://generativelanguage.googleapis.com/v1beta'
      : 'https://api.openai.com/v1';
  return {
    providerFormat,
    baseUrl: (config.baseUrl || defaultBase).replace(/\/+$/, ''),
    apiKey: (config.apiKey || '').trim(),
    model: config.model || (providerFormat === 'gemini' ? 'gemini-2.0-flash' : 'gpt-4o-mini'),
  };
}

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

function extractQuestionsArray(raw: string): unknown[] | null {
  const text = stripCodeFence(raw);
  const tryParse = (candidate: string): unknown[] | null => {
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown[] }).questions)) {
        return (parsed as { questions: unknown[] }).questions;
      }
      return null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(text);
  if (direct) return direct;
  // 模型偶尔会多说几句：抓第一个 { 到最后一个 } 再试。
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) return tryParse(text.slice(start, end + 1));
  const arrayStart = text.indexOf('[');
  const arrayEnd = text.lastIndexOf(']');
  if (arrayStart >= 0 && arrayEnd > arrayStart) return tryParse(text.slice(arrayStart, arrayEnd + 1));
  return null;
}

async function callOpenAi(config: AiProviderConfig, prompt: string): Promise<string> {
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.7,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: '你只输出 JSON。' },
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`OpenAI 兼容接口返回 ${response.status}`);
  }
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error('OpenAI 兼容接口没有返回内容');
  return content;
}

async function callGemini(config: AiProviderConfig, prompt: string): Promise<string> {
  const url = `${config.baseUrl}/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.7, responseMimeType: 'application/json' },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`Gemini 接口返回 ${response.status}`);
  }
  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('');
  if (!text) throw new Error('Gemini 接口没有返回内容');
  return text;
}

/* ------------------------- 离线示范题生成 ------------------------- */

interface MockSpec {
  prompt: string;
  audioText: string;
  options: string[];
  answerIndex: number;
  hint: string;
  explanation: string;
  knowledgeTag: string;
  visualCue?: VisualCue | null;
  audioLang?: 'zh-CN' | 'en-US';
}

function mockMath(stage: Stage): MockSpec[] {
  if (stage <= 1) {
    return [
      {
        prompt: '小猫钓了 4 条鱼，又钓了 5 条，一共几条鱼？',
        audioText: '小猫钓了四条鱼，又钓了五条，一共几条鱼？',
        options: ['8', '9', '10', '11'],
        answerIndex: 2,
        hint: '从 4 开始往后数 5 个：5、6、7、8、9。',
        explanation: '4 + 5 = 9，一共 9 条鱼。',
        knowledgeTag: '10以内加法',
        visualCue: { kind: 'rods', data: { a: 4, b: 5, op: '+', count: 9, tens: 0, ones: 9 } },
      },
      {
        prompt: '8 - 3 等于几？',
        audioText: '八减三等于几？',
        options: ['4', '5', '6', '7'],
        answerIndex: 2,
        hint: '从 8 往前数 3 个：7、6、5。',
        explanation: '8 - 3 = 5。',
        knowledgeTag: '10以内减法',
        visualCue: { kind: 'rods', data: { a: 8, b: 3, op: '-', count: 5, tens: 0, ones: 5 } },
      },
    ];
  }
  if (stage === 2) {
    return [
      {
        prompt: '9 + 5 等于几？',
        audioText: '九加五等于几？',
        options: ['13', '14', '15', '16'],
        answerIndex: 2,
        hint: '9 差 1 凑成 10，把 5 分成 1 和 4：10 + 4 = 14。',
        explanation: '凑十法：9 + 5 = 9 + 1 + 4 = 10 + 4 = 14。',
        knowledgeTag: '20以内进位加法',
        visualCue: { kind: 'ten_frame', data: { a: 9, b: 5, emoji: '🐟' } },
      },
      {
        prompt: '1 个十和 8 个一合起来是多少？',
        audioText: '一个十和八个一合起来是多少？',
        options: ['8', '18', '81', '108'],
        answerIndex: 2,
        hint: '1 个十是 10，再加 8 个一。',
        explanation: '10 + 8 = 18。',
        knowledgeTag: '11-20各数的组成',
        visualCue: { kind: 'rods', data: { count: 18, tens: 1, ones: 8 } },
      },
      {
        prompt: '分针指着 12，时针指着 6，是几点？',
        audioText: '分针指着十二，时针指着六，是几点？',
        options: ['6:00', '12:00', '5:00', '7:00'],
        answerIndex: 1,
        hint: '分针指 12 就是整点，看时针指着几。',
        explanation: '分针指 12、时针指 6，是 6 点整。',
        knowledgeTag: '认识整时',
        visualCue: { kind: 'clock', data: { hour: 6, minute: 0 } },
      },
    ];
  }
  if (stage === 3) {
    return [
      {
        prompt: '15 - 7 等于几？',
        audioText: '十五减七等于几？',
        options: ['6', '7', '8', '9'],
        answerIndex: 3,
        hint: '15 分成 10 和 5，10 - 7 = 3，再算 3 + 5。',
        explanation: '破十法：15 - 7 = 10 - 7 + 5 = 3 + 5 = 8。',
        knowledgeTag: '20以内退位减法',
        visualCue: { kind: 'rods', data: { a: 15, b: 7, op: '-', count: 8, tens: 0, ones: 8 } },
      },
      {
        prompt: '50 + 30 等于多少？',
        audioText: '五十加三十等于多少？',
        options: ['70', '80', '90', '20'],
        answerIndex: 2,
        hint: '5 个十加 3 个十，一共 8 个十。',
        explanation: '5 个十 + 3 个十 = 8 个十 = 80。',
        knowledgeTag: '整十数加法',
        visualCue: { kind: 'rods', data: { count: 80, tens: 8, ones: 0 } },
      },
    ];
  }
  return [
    {
      prompt: '36 + 27 等于多少？',
      audioText: '三十六加二十七等于多少？',
      options: ['53', '63', '73', '513'],
      answerIndex: 2,
      hint: '6 + 7 = 13，个位写 3 进 1；十位 3 + 2 + 1 = 6。',
      explanation: '36 + 27 = 63。',
      knowledgeTag: '100以内进位加法',
      visualCue: { kind: 'rods', data: { count: 63, tens: 6, ones: 3 } },
    },
    {
      prompt: '4 × 3 等于多少？',
      audioText: '四乘三等于多少？',
      options: ['7', '12', '14', '16'],
      answerIndex: 2,
      hint: '4 + 4 + 4 = 12。',
      explanation: '4 × 3 = 4 + 4 + 4 = 12。',
      knowledgeTag: '乘法启蒙',
      visualCue: { kind: 'rods', data: { count: 12, tens: 1, ones: 2 } },
    },
  ];
}

function mockChinese(stage: Stage): MockSpec[] {
  if (stage <= 1) {
    return [
      {
        prompt: '声母 p 和韵母 a 拼在一起，读什么？',
        audioText: '声母坡和韵母啊拼在一起，读什么？',
        options: ['pa', 'ba', 'ma', 'ta'],
        answerIndex: 1,
        hint: '双唇闭紧再送气：p—a—pa。',
        explanation: 'p + a = pa。',
        knowledgeTag: '两拼音节',
        visualCue: { kind: 'pinyin', data: { initial: 'p', final: 'a', word: '爬', emoji: '🧗', syllable: 'pá' } },
      },
    ];
  }
  if (stage === 2) {
    return [
      {
        prompt: '“冷”的反义词是哪个字？',
        audioText: '冷的反义词是哪个字？',
        options: ['热', '暖', '凉', '冰'],
        answerIndex: 1,
        hint: '冬天冷，夏天……',
        explanation: '“冷”和“热”是一对反义词。',
        knowledgeTag: '反义词',
      },
      {
        prompt: '一（　）马。括号里填哪个量词？',
        audioText: '一什么马？括号里填哪个量词？',
        options: ['匹', '只', '头', '颗'],
        answerIndex: 1,
        hint: '我们常说“一匹马”。',
        explanation: '马用“匹”作量词：一匹马。',
        knowledgeTag: '量词搭配',
        visualCue: { kind: 'emoji_card', data: { emoji: '🐴', labelHint: '一 匹 马' } },
      },
    ];
  }
  if (stage === 3) {
    return [
      {
        prompt: '《春晓》里，“夜来风雨声”的下一句是什么？',
        audioText: '春晓里，夜来风雨声的下一句是什么？',
        options: ['花落知多少', '处处闻啼鸟', '春眠不觉晓', '低头思故乡'],
        answerIndex: 1,
        hint: '风吹雨打之后，地上落了很多花瓣。',
        explanation: '《春晓》：春眠不觉晓，处处闻啼鸟。夜来风雨声，花落知多少。',
        knowledgeTag: '古诗《春晓》',
        visualCue: {
          kind: 'poem',
          data: {
            title: '春晓',
            author: '孟浩然',
            lineBefore: '夜来风雨声，',
            lineAfter: '花落知多少。',
            lines: ['春眠不觉晓，', '处处闻啼鸟。', '夜来风雨声，', '＿＿＿＿＿＿。'],
            highlight: 3,
          },
        },
      },
    ];
  }
  return [
    {
      prompt: '看拼音选词语：tài yáng 是哪个词？',
      audioText: '看拼音选词语：太 阳，是哪个词？',
      options: ['太阳', '大阳', '太洋', '抬阳'],
      answerIndex: 1,
      hint: '“阳”左边是双耳旁，右边是“日”。',
      explanation: 'tài yáng 写作“太阳”。',
      knowledgeTag: '看拼音写词语',
      visualCue: { kind: 'emoji_card', data: { emoji: '☀️', labelHint: 'tài yáng' } },
    },
    {
      prompt: '“仔细”的近义词是哪个词？',
      audioText: '仔细的近义词是哪个词？',
      options: ['认真', '马虎', '着急', '安静'],
      answerIndex: 1,
      hint: '做事很用心、很认真，就是仔细。',
      explanation: '“仔细”和“认真”意思相近。',
      knowledgeTag: '近义词',
    },
  ];
}

function mockEnglish(stage: Stage): MockSpec[] {
  if (stage <= 1) {
    return [
      {
        prompt: 'The word "map" starts with which letter? 单词 map 以哪个字母开头？',
        audioText: 'The word map starts with which letter?',
        options: ['m', 'n', 'p', 'w'],
        answerIndex: 1,
        hint: 'm-m-map，双唇闭合发出鼻音。',
        explanation: 'map 以字母 m 开头，m 发 /m/。',
        knowledgeTag: 'Phonics 首音',
        audioLang: 'en-US',
        visualCue: { kind: 'phonics', data: { letter: 'M', word: 'map', emoji: '🗺️', translation: '地图' } },
      },
    ];
  }
  if (stage === 2) {
    return [
      {
        prompt: 'What is "orange" in Chinese? “orange” 是什么？',
        audioText: 'What is orange in Chinese?',
        options: ['橙子', '苹果', '香蕉', '葡萄'],
        answerIndex: 1,
        hint: '圆圆的、酸酸甜甜的水果，也是橙色的意思。',
        explanation: 'orange 是橙子（也可以表示橙色）。',
        knowledgeTag: '水果食物',
        audioLang: 'en-US',
        visualCue: { kind: 'emoji_card', data: { emoji: '🍊', labelHint: 'orange' } },
      },
      {
        prompt: 'What is "foot" in Chinese? “foot” 是身体哪个部位？',
        audioText: 'What is foot in Chinese?',
        options: ['脚', '手', '头', '眼睛'],
        answerIndex: 1,
        hint: '走路、跑步要用的部位。',
        explanation: 'foot 是脚。',
        knowledgeTag: '身体部位',
        audioLang: 'en-US',
        visualCue: { kind: 'emoji_card', data: { emoji: '🦶', labelHint: 'foot' } },
      },
    ];
  }
  if (stage === 3) {
    return [
      {
        prompt: '“How many cats?” 图里有 4 只猫，该怎么回答？',
        audioText: 'How many cats? There are four cats. How do you answer?',
        options: ['Four.', 'Blue.', "It's a cat.", 'Thank you.'],
        answerIndex: 1,
        hint: 'How many 问数量，回答用数字。',
        explanation: 'How many cats? — Four. 四只猫。',
        knowledgeTag: '情景对话·数量',
        audioLang: 'en-US',
        visualCue: { kind: 'emoji_card', data: { emoji: '🐱🐱🐱🐱', labelHint: 'How many cats?' } },
      },
    ];
  }
  return [
    {
      prompt: 'What does "run" mean? “run” 是什么意思？',
      audioText: 'What does run mean?',
      options: ['跑', '跳', '游泳', '唱歌'],
      answerIndex: 1,
      hint: '比赛时在跑道上做的动作。',
      explanation: 'run 是“跑”。',
      knowledgeTag: '动作词',
      audioLang: 'en-US',
      visualCue: { kind: 'emoji_card', data: { emoji: '🏃', labelHint: 'run' } },
    },
    {
      prompt: 'The cat is ___ the house. 小猫在房子里面，填什么？',
      audioText: 'The cat is in the house. Which word is missing?',
      options: ['in', 'on', 'under', 'of'],
      answerIndex: 1,
      hint: '在……里面用 in。',
      explanation: 'in 表示“在……里面”。',
      knowledgeTag: '方位词 in',
      audioLang: 'en-US',
      visualCue: { kind: 'emoji_card', data: { emoji: '🐱🏠', labelHint: 'The cat is ___ the house.' } },
    },
  ];
}

function mockSpecs(subject: Subject, stage: Stage): MockSpec[] {
  if (subject === 'math') return mockMath(stage);
  if (subject === 'chinese') return mockChinese(stage);
  return mockEnglish(stage);
}

/**
 * 离线示范题：没有 apiKey 或请求失败时使用。
 * 生成的题目结构与真实 AI 输出完全一致，家长可以立刻走完「预览 → 审核 → 入库」流程。
 */
export function buildMockGeneratedQuestions(
  request: AiGenerateRequest,
  source: QuestionSource,
  count: number,
  suffix = '',
): QuestionItem[] {
  const specs = mockSpecs(request.subject, request.stage);
  const questions: QuestionItem[] = [];
  for (let index = 0; index < count; index += 1) {
    const spec = specs[index % specs.length];
    const options: QuestionOption[] = spec.options.map((label, optionIndex) => ({
      id: `o${optionIndex + 1}`,
      label,
    }));
    const knowledgeTag = request.topicHint
      ? `${spec.knowledgeTag}·${request.topicHint}`
      : spec.knowledgeTag;
    const question: QuestionItem = {
      id: uniqueId(`ai_${request.subject}_s${request.stage}${suffix ? `_${suffix}` : ''}`),
      subject: request.subject,
      stage: request.stage,
      questionType: QUESTION_TYPE_BY_SUBJECT[request.subject],
      prompt: spec.prompt,
      audioText: spec.audioText,
      audioLang: spec.audioLang ?? (request.subject === 'english' ? 'en-US' : 'zh-CN'),
      options,
      answer: options[spec.answerIndex - 1].id,
      hint: spec.hint,
      explanation: spec.explanation,
      knowledgeTag,
      visualCue: spec.visualCue ?? null,
      sourceId: source.id,
      sourceType: source.type,
      sourceName: source.name,
      approved: false,
      createdAt: new Date().toISOString(),
    };
    questions.push(question);
  }
  return questions;
}

function fallbackMessage(request: AiGenerateRequest, reason: string): string {
  return [
    `已为你生成 ${request.count} 道${SUBJECT_LABEL[request.subject]}第 ${request.stage} 阶的示范题（离线内置模板）。`,
    reason,
    '可以在预览里直接修改或审核入库，配置好 API Key 后就会自动改用真实 AI 出题。',
  ].join(' ');
}

/**
 * AI 动态出题。
 * - 有 apiKey：调用 OpenAI 兼容 /chat/completions 或 Gemini generateContent
 * - 无 apiKey 或请求失败：优雅回退到内置的一年级示范题（usedFallbackMock: true）
 */
export async function generateAiQuestions(
  db: PurrDb,
  sourceId: string,
  request: AiGenerateRequest,
): Promise<AiGenerateResponse> {
  const source = db.getSource(sourceId);
  if (!source) throw new HttpError(404, '题源不存在');

  const subject = normalizeSubject(request.subject);
  if (!subject) throw new HttpError(400, 'subject 必须是 math / chinese / english');
  const stage = normalizeStage(request.stage);
  if (!stage) throw new HttpError(400, 'stage 必须是 1-4');
  const count = Math.min(20, Math.max(1, Math.round(asNumber(request.count, 3))));

  const normalizedRequest: AiGenerateRequest = {
    ...request,
    sourceId,
    subject,
    stage,
    count,
  };

  const config = resolveAiConfig(source);
  let generated: QuestionItem[] = [];
  let usedFallbackMock = false;
  let message = '';
  let failureReason = '';

  if (!config.apiKey) {
    usedFallbackMock = true;
    failureReason = '（当前题源还没有配置 API Key，所以先用内置示范题）';
  } else {
    try {
      const prompt = buildAiPrompt(normalizedRequest);
      const raw =
        config.providerFormat === 'gemini'
          ? await callGemini(config, prompt)
          : await callOpenAi(config, prompt);
      const list = extractQuestionsArray(raw);
      if (!list || !list.length) throw new Error('AI 返回的内容不是预期的 JSON 题目数组');
      const skipped: string[] = [];
      list.slice(0, count).forEach((item, index) => {
        try {
          // AI 有时会漏掉 subject / stage / audioLang，这里补上请求里的值再校验。
          const base = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
          const question = coerceQuestionItem(
            {
              ...base,
              subject: base.subject ?? subject,
              stage: base.stage ?? stage,
              audioLang:
                base.audioLang ??
                (subject === 'english' ? 'en-US' : 'zh-CN'),
            },
            source,
            index,
          );
          generated.push({
            ...question,
            id: uniqueId(`ai_${subject}_s${stage}`),
            subject,
            stage,
            approved: source.config.autoApprove === true,
            sourceId: source.id,
            sourceType: source.type,
            sourceName: source.name,
          });
        } catch (error) {
          skipped.push(error instanceof Error ? error.message : String(error));
        }
      });
      if (!generated.length) {
        throw new Error(`AI 返回的题目都不合法：${skipped.slice(0, 3).join('；')}`);
      }
      message = `AI 已生成 ${generated.length} 道${SUBJECT_LABEL[subject]}题，等待你审核后入库。`;
    } catch (error) {
      usedFallbackMock = true;
      failureReason = `（调用 AI 失败：${error instanceof Error ? error.message : String(error)}，已改用内置示范题）`;
    }
  }

  if (usedFallbackMock) {
    generated = buildMockGeneratedQuestions(normalizedRequest, source, count);
    message = fallbackMessage(normalizedRequest, failureReason);
  }

  let savedCount = 0;
  if (request.saveDirectly && generated.length) {
    const result = db.insertImportedQuestions(
      generated.map((question) => ({
        ...question,
        approved: true,
        sourceId: source.id,
        sourceType: source.type,
        sourceName: source.name,
      })),
      { skipExisting: true },
    );
    savedCount = result.importedCount;
    message += ` 已直接保存 ${savedCount} 道题到「${source.name}」。`;
  }

  return { generated, savedCount, usedFallbackMock, message };
}

/* ------------------------------------------------------------------ */
/* 4. 外部 URL 题库同步                                                */
/* ------------------------------------------------------------------ */

function normalizeExternalQuestion(
  raw: unknown,
  source: QuestionSource,
  index: number,
): QuestionItem {
  const question = coerceQuestionItem(raw, source, index);
  return {
    ...question,
    approved: true,
    sourceId: source.id,
    sourceType: source.type,
    sourceName: source.name,
  };
}

/**
 * 从 `source.config.externalUrl` 拉取 JSON 题库，校验后写入 questions，
 * 并把 `lastSyncedAt` 更新为本次同步时间。
 */
export async function syncExternalSource(db: PurrDb, sourceId: string): Promise<ExternalSyncResponse> {
  const source = db.getSource(sourceId);
  if (!source) throw new HttpError(404, '题源不存在');
  if (source.type !== 'external_url') {
    throw new HttpError(400, '只有 external_url 类型的题源支持 URL 同步');
  }
  const url = source.config.externalUrl?.trim();
  if (!url) throw new HttpError(400, '这个题源还没有配置 externalUrl');

  let headers: Record<string, string> = { Accept: 'application/json' };
  if (source.config.headersJson) {
    try {
      headers = { ...headers, ...(JSON.parse(source.config.headersJson) as Record<string, string>) };
    } catch {
      throw new HttpError(400, 'headersJson 不是合法的 JSON');
    }
  }

  let payload: unknown = null;
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) {
      throw new HttpError(502, `外部题库返回 HTTP ${response.status}`);
    }
    payload = await response.json();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(
      502,
      `无法访问外部题库 URL：${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { questions?: unknown[] }).questions)
      ? ((payload as { questions: unknown[] }).questions as unknown[])
      : null;
  if (!list) {
    throw new HttpError(400, '外部题库 JSON 需要是数组，或 { "questions": [...] }');
  }

  const questions: QuestionItem[] = [];
  const errors: string[] = [];
  list.forEach((raw, index) => {
    try {
      questions.push(normalizeExternalQuestion(raw, source, index));
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  });

  if (!questions.length) {
    throw new HttpError(
      400,
      `外部题库没有可用题目${errors.length ? `：${errors.slice(0, 3).join('；')}` : ''}`,
    );
  }

  const inserted = db.insertImportedQuestions(questions, { skipExisting: true });
  const syncedAt = new Date().toISOString();
  db.markSourceSynced(source.id, syncedAt);

  const syncedCount = inserted.importedCount;
  const skipped = inserted.skippedCount;
  return {
    syncedCount,
    sourceName: source.name,
    url,
    message:
      skipped > 0
        ? `已从外部题库同步 ${syncedCount} 道新题，跳过 ${skipped} 道重复或不合法的题。`
        : `已从外部题库同步 ${syncedCount} 道新题。`,
  };
}

/* ------------------------------------------------------------------ */
/* 5. 演示外部题库                                                     */
/* ------------------------------------------------------------------ */

export function buildDemoExternalFeed(): {
  name: string;
  subject: string;
  version: number;
  generatedAt: string;
  questions: QuestionItem[];
} {
  return {
    name: '小狸的呼噜岛 · 外部示范题库',
    subject: 'mixed',
    version: 1,
    generatedAt: new Date().toISOString(),
    questions: DEMO_EXTERNAL_FEED_QUESTIONS.map((question) => ({
      ...question,
      sourceId: 'src_external_demo',
      sourceType: 'external_url',
      sourceName: '外部题库 URL 订阅',
      approved: true,
    })),
  };
}

/* ------------------------------------------------------------------ */
/* 6. 供 index.ts 使用的小聚合                                          */
/* ------------------------------------------------------------------ */

export function buildTodayGoalText(db: PurrDb): string {
  const progress = db.getAllDailyProgress();
  const parts: string[] = [];
  for (const subject of SUBJECTS) {
    const entry = progress[subject];
    if (entry.remaining > 0) {
      const label = { math: '数学', chinese: '语文', english: '英语' }[subject];
      parts.push(`${label} ${entry.remaining} 题`);
    }
  }
  if (!parts.length) return '今天的小鱼干都攒齐啦，去陪小狸散散步吧～';
  return `今天还可以做：${parts.join(' · ')}`;
}
