import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type {
  AccessoryId,
  AnswerSubmitRequest,
  AnswerSubmitResponse,
  ArcadeChestRequest,
  ArcadeChestResponse,
  CompanionId,
  DecorId,
  EggHatchEvent,
  ImportQuestionsResponse,
  LearningStatsResponse,
  MistakeRecord,
  ParentSettings,
  PetState,
  QuestionItem,
  QuestionOption,
  QuestionSource,
  QuestionSourceType,
  QuestionType,
  ShopCatalogItem,
  SnackId,
  Stage,
  Subject,
  SubjectDailyProgress,
  VisualCue,
} from '../../shared/types.js';
import { COMPANION_CATALOG, COMPANION_IDS } from '../../shared/questionPace.js';
import { SHOP_CATALOG, getShopItem } from './shop.js';
import {
  BUILTIN_SOURCE_ID,
  BUILTIN_SOURCE_NAME,
  SEED_GRADE1_QUESTIONS,
} from './seed-grade1.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 默认数据库位置：server/data/purr-island.sqlite */
export function resolveDefaultDbPath(): string {
  return path.resolve(__dirname, '../data/purr-island.sqlite');
}

export const SUBJECTS: Subject[] = ['math', 'chinese', 'english'];
export const STAGES: Stage[] = [1, 2, 3, 4];
export const QUESTION_TYPES: QuestionType[] = [
  'fish_catch',
  'chest_open',
  'pinyin_match',
  'hanzi_pick',
  'poem_fill',
  'phonics',
  'word_pic',
  'dialogue',
  'choice',
];

/** 带 HTTP 状态码的业务错误，index.ts 统一转换成 JSON 响应。 */
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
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

function asBool(value: unknown): boolean {
  return asNumber(value, 0) !== 0;
}

/** 把任意值安全地当成普通对象读字段（JSON 里可能是 null / 数组 / 标量）。 */
function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || raw.trim() === '') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function isSubject(value: unknown): value is Subject {
  return typeof value === 'string' && (SUBJECTS as string[]).includes(value);
}

export function isStage(value: unknown): value is Stage {
  const parsed = typeof value === 'number' ? value : Number(value);
  return parsed === 1 || parsed === 2 || parsed === 3 || parsed === 4;
}

/** 本地时区当天 00:00 的 ISO 字符串（answer_logs.created_at 用 ISO 存）。 */
export function startOfTodayIso(now = new Date()): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
}

export function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function localDayRange(offsetDays: number, now = new Date()): { startIso: string; endIso: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays + 1);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

/* ------------------------------------------------------------------ */
/* 默认数据                                                            */
/* ------------------------------------------------------------------ */

export const DEFAULT_PIN = '1234';

export function defaultParentSettings(): ParentSettings {
  return {
    pinCode: DEFAULT_PIN,
    dailyLimits: { math: 8, chinese: 8, english: 8 },
    activeStages: { math: 2, chinese: 2, english: 2 },
    adaptiveDifficulty: true,
    ttsMode: 'browser',
    ttsRate: 0.9,
    aiTtsConfig: {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'tts-1',
      voiceZh: 'alloy',
      voiceEn: 'alloy',
    },
    gradeProfile: '小学一年级上（第3个月）',
  };
}

export function defaultPetState(): PetState {
  return {
    catName: '小狸',
    hunger: 80,
    mood: 85,
    intimacy: 20,
    level: 1,
    coins: 40,
    activeAccessory: 'acc_scarf',
    ownedAccessories: ['none', 'acc_scarf'],
    ownedDecors: [],
    placedDecors: [],
    snacks: { dried_fish: 2, cat_can: 1, catnip_treat: 1 },
    streakDays: 1,
    totalCorrect: 0,
    gardenGrowth: 1,
    harborLights: 1,
    mysteryEggs: 1,
    eggProgress: 0,
    companions: [],
    activeCompanion: null,
  };
}

export function defaultQuestionSources(): QuestionSource[] {
  const createdAt = '2025-01-01T00:00:00.000Z';
  return [
    {
      id: BUILTIN_SOURCE_ID,
      name: BUILTIN_SOURCE_NAME,
      type: 'builtin',
      subjects: ['math', 'chinese', 'english'],
      enabled: true,
      weight: 70,
      config: {},
      lastSyncedAt: null,
      createdAt,
    },
    {
      id: 'src_custom_parent',
      name: '家长自定义与导入题库',
      type: 'custom',
      subjects: ['math', 'chinese', 'english'],
      enabled: true,
      weight: 100,
      config: {},
      lastSyncedAt: null,
      createdAt,
    },
    {
      id: 'src_ai_dynamic',
      name: 'AI 智能动态出题',
      type: 'ai',
      subjects: ['math', 'chinese', 'english'],
      enabled: false,
      weight: 80,
      config: { providerFormat: 'openai', model: 'gpt-4o-mini', autoApprove: false },
      lastSyncedAt: null,
      createdAt,
    },
    {
      id: 'src_external_demo',
      name: '外部题库 URL 订阅',
      type: 'external_url',
      subjects: ['math', 'chinese', 'english'],
      enabled: false,
      weight: 60,
      config: { externalUrl: 'http://127.0.0.1:3001/api/demo-external-feed' },
      lastSyncedAt: null,
      createdAt,
    },
  ];
}

const DEFAULT_SOURCE_IDS = new Set(defaultQuestionSources().map((source) => source.id));

/* ------------------------------------------------------------------ */
/* 题库行 <-> QuestionItem                                              */
/* ------------------------------------------------------------------ */

interface QuestionRow {
  id: unknown;
  subject: unknown;
  stage: unknown;
  question_type: unknown;
  prompt: unknown;
  audio_text: unknown;
  audio_lang: unknown;
  options_json: unknown;
  answer: unknown;
  hint: unknown;
  explanation: unknown;
  knowledge_tag: unknown;
  visual_cue_json: unknown;
  source_id: unknown;
  source_type: unknown;
  source_name: unknown;
  approved: unknown;
  created_at: unknown;
}

function rowToQuestion(row: QuestionRow): QuestionItem {
  const options = parseJson<QuestionOption[]>(row.options_json, []);
  const visualCue = parseJson<VisualCue | null>(row.visual_cue_json, null);
  const question: QuestionItem = {
    id: asString(row.id),
    subject: asString(row.subject) as Subject,
    stage: asNumber(row.stage, 1) as Stage,
    questionType: asString(row.question_type, 'choice') as QuestionType,
    prompt: asString(row.prompt),
    audioText: asString(row.audio_text),
    audioLang: asString(row.audio_lang, 'zh-CN') === 'en-US' ? 'en-US' : 'zh-CN',
    options,
    answer: asString(row.answer),
    hint: asString(row.hint),
    knowledgeTag: asString(row.knowledge_tag),
    sourceId: asString(row.source_id),
    approved: asBool(row.approved),
    createdAt: asString(row.created_at),
  };
  const explanation = asString(row.explanation);
  if (explanation) question.explanation = explanation;
  if (visualCue) question.visualCue = visualCue;
  const sourceType = asString(row.source_type);
  if (sourceType) question.sourceType = sourceType as QuestionSourceType;
  const sourceName = asString(row.source_name);
  if (sourceName) question.sourceName = sourceName;
  return question;
}

interface SourceRow {
  id: unknown;
  name: unknown;
  type: unknown;
  subjects_json: unknown;
  enabled: unknown;
  weight: unknown;
  config_json: unknown;
  last_synced_at: unknown;
  created_at: unknown;
  question_count?: unknown;
}

function rowToSource(row: SourceRow): QuestionSource {
  return {
    id: asString(row.id),
    name: asString(row.name),
    type: asString(row.type, 'custom') as QuestionSourceType,
    subjects: parseJson<Subject[]>(row.subjects_json, ['math', 'chinese', 'english']),
    enabled: asBool(row.enabled),
    weight: asNumber(row.weight, 50),
    config: parseJson<QuestionSource['config']>(row.config_json, {}),
    questionCount: asNumber(row.question_count, 0),
    lastSyncedAt: asString(row.last_synced_at) || null,
    createdAt: asString(row.created_at),
  };
}

/* ------------------------------------------------------------------ */
/* 数据库                                                              */
/* ------------------------------------------------------------------ */

export interface AnswerOutcome {
  response: AnswerSubmitResponse;
  question: QuestionItem;
}

export class PurrDb {
  readonly db: DatabaseSync;
  readonly filePath: string;

  constructor(dbPath: string = process.env.PURR_DB_PATH || resolveDefaultDbPath()) {
    this.filePath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedDefaults();
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* 已关闭时忽略 */
    }
  }

  /* ----------------------------- schema ----------------------------- */

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS pet_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS parent_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS question_sources (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        subjects_json TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        weight INTEGER NOT NULL DEFAULT 50,
        config_json TEXT NOT NULL DEFAULT '{}',
        last_synced_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS questions (
        id TEXT PRIMARY KEY,
        subject TEXT NOT NULL,
        stage INTEGER NOT NULL,
        question_type TEXT NOT NULL,
        prompt TEXT NOT NULL,
        audio_text TEXT NOT NULL DEFAULT '',
        audio_lang TEXT NOT NULL DEFAULT 'zh-CN',
        options_json TEXT NOT NULL DEFAULT '[]',
        answer TEXT NOT NULL,
        hint TEXT NOT NULL DEFAULT '',
        explanation TEXT NOT NULL DEFAULT '',
        knowledge_tag TEXT NOT NULL DEFAULT '',
        visual_cue_json TEXT,
        source_id TEXT NOT NULL,
        source_type TEXT,
        source_name TEXT,
        approved INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_questions_subject_stage
        ON questions (subject, stage, approved);
      CREATE INDEX IF NOT EXISTS idx_questions_source ON questions (source_id);

      CREATE TABLE IF NOT EXISTS answer_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        question_id TEXT NOT NULL,
        subject TEXT NOT NULL,
        stage INTEGER NOT NULL,
        selected_option_id TEXT NOT NULL,
        correct INTEGER NOT NULL,
        attempt_number INTEGER NOT NULL DEFAULT 1,
        is_review INTEGER NOT NULL DEFAULT 0,
        coins INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_answer_logs_created ON answer_logs (created_at);
      CREATE INDEX IF NOT EXISTS idx_answer_logs_subject ON answer_logs (subject, created_at);

      CREATE TABLE IF NOT EXISTS mistakes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        question_id TEXT NOT NULL UNIQUE,
        subject TEXT NOT NULL,
        stage INTEGER NOT NULL,
        prompt TEXT NOT NULL,
        knowledge_tag TEXT NOT NULL DEFAULT '',
        wrong_count INTEGER NOT NULL DEFAULT 1,
        mastered INTEGER NOT NULL DEFAULT 0,
        last_wrong_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_mistakes_subject
        ON mistakes (subject, mastered);

      CREATE TABLE IF NOT EXISTS app_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  private seedDefaults(): void {
    const now = new Date().toISOString();

    const petRow = this.db.prepare('SELECT data FROM pet_state WHERE id = 1').get();
    if (!petRow) {
      this.db
        .prepare('INSERT INTO pet_state (id, data, updated_at) VALUES (1, ?, ?)')
        .run(JSON.stringify(defaultPetState()), now);
    }

    const settingsRow = this.db.prepare('SELECT data FROM parent_settings WHERE id = 1').get();
    if (!settingsRow) {
      this.db
        .prepare('INSERT INTO parent_settings (id, data, updated_at) VALUES (1, ?, ?)')
        .run(JSON.stringify(defaultParentSettings()), now);
    }

    const insertSource = this.db.prepare(`
      INSERT OR IGNORE INTO question_sources
        (id, name, type, subjects_json, enabled, weight, config_json, last_synced_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const source of defaultQuestionSources()) {
      insertSource.run(
        source.id,
        source.name,
        source.type,
        JSON.stringify(source.subjects),
        source.enabled ? 1 : 0,
        source.weight,
        JSON.stringify(source.config),
        source.lastSyncedAt ?? null,
        source.createdAt,
      );
    }

    // 内置题库迁移：升级至「2024–2025 新人教版五星学霸同步题库（240 题）」
    // 只替换内置题源（src_builtin_g1），完全保留孩子进度、金币与家长自建/AI/外部题目。
    if (!this.getAppState('seeded_builtin_v2_renjiao_5star')) {
      const transaction = () => {
        this.db
          .prepare('UPDATE question_sources SET name = ? WHERE id = ?')
          .run(BUILTIN_SOURCE_NAME, BUILTIN_SOURCE_ID);
        this.db.prepare('DELETE FROM questions WHERE source_id = ?').run(BUILTIN_SOURCE_ID);
        for (const question of SEED_GRADE1_QUESTIONS) {
          this.upsertQuestionRow(question, { overwrite: true });
        }
        // 清理已不存在的旧内置错题孤儿记录，避免错题本出现空壳条目
        this.db
          .prepare('DELETE FROM mistakes WHERE question_id NOT IN (SELECT id FROM questions)')
          .run();
      };
      this.runInTransaction(transaction);
      const stamp = new Date().toISOString();
      this.setAppState('seeded_builtin_v1', stamp);
      this.setAppState('seeded_builtin_v2_renjiao_5star', stamp);
    }
  }

  /* --------------------------- app_state ---------------------------- */

  getAppState(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM app_state WHERE key = ?').get(key);
    return row ? asString(row.value) : null;
  }

  setAppState(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO app_state (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value);
  }

  getAppJson<T>(key: string, fallback: T): T {
    return parseJson<T>(this.getAppState(key), fallback);
  }

  setAppJson(key: string, value: unknown): void {
    this.setAppState(key, JSON.stringify(value));
  }

  runInTransaction(fn: () => void): void {
    this.db.exec('BEGIN');
    try {
      fn();
      this.db.exec('COMMIT');
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw error;
    }
  }

  /* --------------------------- pet_state ---------------------------- */

  getPet(): PetState {
    const row = this.db.prepare('SELECT data FROM pet_state WHERE id = 1').get();
    const base = defaultPetState();
    // 逐字段读取而不是展开 Partial<PetState>，避免可选字段把必填字段污染成 undefined。
    const stored = parseJson<Record<string, unknown>>(row?.data, {});

    const num = (key: keyof PetState, fallback: number): number => {
      const value = stored[key];
      return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    };
    const arr = <T>(key: keyof PetState, fallback: T[]): T[] => {
      const value = stored[key];
      return Array.isArray(value) ? (value as T[]) : fallback;
    };

    const rawSnacks = stored.snacks;
    const snacks: Record<SnackId, number> = { ...base.snacks };
    if (rawSnacks && typeof rawSnacks === 'object') {
      for (const [snackId, count] of Object.entries(rawSnacks as Record<string, unknown>)) {
        if (typeof count === 'number' && Number.isFinite(count)) {
          snacks[snackId as SnackId] = count;
        }
      }
    }

    const catName = stored.catName;
    const activeAccessory = stored.activeAccessory;

    return {
      catName: typeof catName === 'string' && catName.trim() ? catName : base.catName,
      hunger: num('hunger', base.hunger),
      mood: num('mood', base.mood),
      intimacy: num('intimacy', base.intimacy),
      level: num('level', base.level),
      coins: num('coins', base.coins),
      activeAccessory: (typeof activeAccessory === 'string'
        ? activeAccessory
        : base.activeAccessory) as AccessoryId,
      ownedAccessories: arr<AccessoryId>('ownedAccessories', base.ownedAccessories),
      ownedDecors: arr<DecorId>('ownedDecors', base.ownedDecors),
      placedDecors: arr<DecorId>('placedDecors', base.placedDecors),
      snacks,
      streakDays: num('streakDays', base.streakDays),
      totalCorrect: num('totalCorrect', base.totalCorrect),
      gardenGrowth: num('gardenGrowth', base.gardenGrowth),
      harborLights: num('harborLights', base.harborLights),
      mysteryEggs: num('mysteryEggs', base.mysteryEggs ?? 1),
      eggProgress: num('eggProgress', base.eggProgress ?? 0),
      companions: arr<CompanionId>('companions', base.companions ?? []).filter((id) =>
        COMPANION_IDS.includes(id),
      ),
      activeCompanion:
        typeof stored.activeCompanion === 'string' &&
        COMPANION_IDS.includes(stored.activeCompanion as CompanionId)
          ? (stored.activeCompanion as CompanionId)
          : null,
    };
  }

  savePet(pet: PetState): PetState {
    const normalized: PetState = {
      ...pet,
      hunger: clamp(Math.round(pet.hunger), 0, 100),
      mood: clamp(Math.round(pet.mood), 0, 100),
      intimacy: Math.max(0, Math.round(pet.intimacy)),
      coins: Math.max(0, Math.round(pet.coins)),
      level: clamp(Math.round(pet.level), 1, 99),
      gardenGrowth: clamp(Math.round(pet.gardenGrowth), 0, 6),
      harborLights: clamp(Math.round(pet.harborLights), 0, 6),
      streakDays: Math.max(1, Math.round(pet.streakDays)),
      totalCorrect: Math.max(0, Math.round(pet.totalCorrect)),
      mysteryEggs: clamp(Math.round(pet.mysteryEggs ?? 0), 0, 99),
      eggProgress: clamp(Math.round(pet.eggProgress ?? 0), 0, 5),
      companions: Array.from(new Set(pet.companions ?? [])).filter((id) =>
        COMPANION_IDS.includes(id),
      ),
      activeCompanion:
        pet.activeCompanion && COMPANION_IDS.includes(pet.activeCompanion)
          ? pet.activeCompanion
          : null,
    };
    this.db
      .prepare(
        `INSERT INTO pet_state (id, data, updated_at) VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      )
      .run(JSON.stringify(normalized), new Date().toISOString());
    return normalized;
  }

  updatePet(mutator: (pet: PetState) => void): PetState {
    const pet = this.getPet();
    mutator(pet);
    return this.savePet(pet);
  }

  /* ------------------------- parent_settings ------------------------ */

  getSettings(): ParentSettings {
    const row = this.db.prepare('SELECT data FROM parent_settings WHERE id = 1').get();
    const base = defaultParentSettings();
    const stored = parseJson<Record<string, unknown>>(row?.data, {});

    const stageOf = (value: unknown, fallback: Stage): Stage => {
      const parsed = typeof value === 'number' ? value : Number(value);
      return isStage(parsed) ? (parsed as Stage) : fallback;
    };
    const limitOf = (value: unknown, fallback: number): number => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? clamp(Math.round(parsed), 1, 60) : fallback;
    };

    const dailyLimits = asRecord(stored.dailyLimits);
    const activeStages = asRecord(stored.activeStages);
    const aiTtsConfig = asRecord(stored.aiTtsConfig);

    const rate = Number(stored.ttsRate);

    return {
      pinCode: typeof stored.pinCode === 'string' ? stored.pinCode : base.pinCode,
      dailyLimits: {
        math: limitOf(dailyLimits.math, base.dailyLimits.math),
        chinese: limitOf(dailyLimits.chinese, base.dailyLimits.chinese),
        english: limitOf(dailyLimits.english, base.dailyLimits.english),
      },
      activeStages: {
        math: stageOf(activeStages.math, base.activeStages.math),
        chinese: stageOf(activeStages.chinese, base.activeStages.chinese),
        english: stageOf(activeStages.english, base.activeStages.english),
      },
      adaptiveDifficulty:
        typeof stored.adaptiveDifficulty === 'boolean'
          ? stored.adaptiveDifficulty
          : base.adaptiveDifficulty,
      ttsMode: stored.ttsMode === 'ai_tts' ? 'ai_tts' : 'browser',
      ttsRate: Number.isFinite(rate) ? clamp(rate, 0.6, 1.3) : base.ttsRate,
      aiTtsConfig: {
        baseUrl:
          typeof aiTtsConfig.baseUrl === 'string' && aiTtsConfig.baseUrl
            ? aiTtsConfig.baseUrl
            : base.aiTtsConfig.baseUrl,
        apiKey: typeof aiTtsConfig.apiKey === 'string' ? aiTtsConfig.apiKey : '',
        model:
          typeof aiTtsConfig.model === 'string' && aiTtsConfig.model
            ? aiTtsConfig.model
            : base.aiTtsConfig.model,
        voiceZh:
          typeof aiTtsConfig.voiceZh === 'string' && aiTtsConfig.voiceZh
            ? aiTtsConfig.voiceZh
            : base.aiTtsConfig.voiceZh,
        voiceEn:
          typeof aiTtsConfig.voiceEn === 'string' && aiTtsConfig.voiceEn
            ? aiTtsConfig.voiceEn
            : base.aiTtsConfig.voiceEn,
      },
      gradeProfile:
        typeof stored.gradeProfile === 'string' && stored.gradeProfile
          ? stored.gradeProfile
          : base.gradeProfile,
    };
  }

  saveSettings(settings: ParentSettings): ParentSettings {
    /** 前端可能把 stage / limit 传成字符串，这里统一收成数字。 */
    const toStage = (value: unknown, fallback: Stage): Stage => {
      const parsed = typeof value === 'number' ? value : Number(value);
      return isStage(parsed) ? (parsed as Stage) : fallback;
    };
    const toLimit = (value: unknown, fallback: number): number => {
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) return fallback;
      return clamp(Math.round(parsed), 1, 60);
    };
    const rate = Number(settings.ttsRate);
    const normalized: ParentSettings = {
      ...settings,
      ttsRate: Number.isFinite(rate) ? clamp(rate, 0.6, 1.3) : 0.9,
      dailyLimits: {
        math: toLimit(settings.dailyLimits?.math, 8),
        chinese: toLimit(settings.dailyLimits?.chinese, 8),
        english: toLimit(settings.dailyLimits?.english, 8),
      },
      activeStages: {
        math: toStage(settings.activeStages?.math, 2),
        chinese: toStage(settings.activeStages?.chinese, 2),
        english: toStage(settings.activeStages?.english, 2),
      },
      ttsMode: settings.ttsMode === 'ai_tts' ? 'ai_tts' : 'browser',
      adaptiveDifficulty: Boolean(settings.adaptiveDifficulty),
      pinCode: /^\d{4}$/.test(settings.pinCode) ? settings.pinCode : DEFAULT_PIN,
    };
    this.db
      .prepare(
        `INSERT INTO parent_settings (id, data, updated_at) VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      )
      .run(JSON.stringify(normalized), new Date().toISOString());
    return normalized;
  }

  updateSettings(patch: Partial<ParentSettings>): ParentSettings {
    const current = this.getSettings();
    const next: ParentSettings = {
      pinCode: patch.pinCode ?? current.pinCode,
      dailyLimits: { ...current.dailyLimits, ...(patch.dailyLimits ?? {}) },
      activeStages: { ...current.activeStages, ...(patch.activeStages ?? {}) },
      adaptiveDifficulty: patch.adaptiveDifficulty ?? current.adaptiveDifficulty,
      ttsMode: patch.ttsMode ?? current.ttsMode,
      ttsRate: patch.ttsRate ?? current.ttsRate,
      aiTtsConfig: { ...current.aiTtsConfig, ...(patch.aiTtsConfig ?? {}) },
      gradeProfile: patch.gradeProfile ?? current.gradeProfile,
    };
    return this.saveSettings(next);
  }

  /** 家长后台不需要拿到 PIN 明文。 */
  getPublicSettings(): Omit<ParentSettings, 'pinCode'> & { hasCustomPin: boolean } {
    const { pinCode, ...rest } = this.getSettings();
    return { ...rest, hasCustomPin: pinCode !== DEFAULT_PIN };
  }

  verifyPin(pin: string | undefined): boolean {
    const settings = this.getSettings();
    if (!pin) return false;
    return pin.trim() === settings.pinCode;
  }

  /* --------------------------- 题源 CRUD ---------------------------- */

  listSources(): QuestionSource[] {
    const rows = this.db
      .prepare(
        `SELECT s.*, (SELECT COUNT(*) FROM questions q WHERE q.source_id = s.id) AS question_count
         FROM question_sources s
         ORDER BY s.created_at ASC, s.id ASC`,
      )
      .all();
    return rows.map((row) => rowToSource(row as unknown as SourceRow));
  }

  getSource(sourceId: string): QuestionSource | null {
    const row = this.db
      .prepare(
        `SELECT s.*, (SELECT COUNT(*) FROM questions q WHERE q.source_id = s.id) AS question_count
         FROM question_sources s WHERE s.id = ?`,
      )
      .get(sourceId);
    return row ? rowToSource(row as unknown as SourceRow) : null;
  }

  createSource(input: Partial<QuestionSource>): QuestionSource {
    const now = new Date().toISOString();
    const id =
      typeof input.id === 'string' && input.id.trim()
        ? input.id.trim()
        : `src_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    if (this.getSource(id)) {
      throw new HttpError(409, `题源 ${id} 已存在`);
    }
    const source: QuestionSource = {
      id,
      name: typeof input.name === 'string' && input.name.trim() ? input.name.trim() : '新的题源',
      type: (input.type ?? 'custom') as QuestionSourceType,
      subjects:
        Array.isArray(input.subjects) && input.subjects.length
          ? input.subjects.filter(isSubject)
          : ['math', 'chinese', 'english'],
      enabled: input.enabled ?? true,
      weight: clamp(Math.round(Number(input.weight) || 50), 1, 100),
      config: input.config ?? {},
      lastSyncedAt: null,
      createdAt: now,
    };
    this.db
      .prepare(
        `INSERT INTO question_sources
          (id, name, type, subjects_json, enabled, weight, config_json, last_synced_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        source.id,
        source.name,
        source.type,
        JSON.stringify(source.subjects),
        source.enabled ? 1 : 0,
        source.weight,
        JSON.stringify(source.config),
        null,
        source.createdAt,
      );
    return this.getSource(id)!;
  }

  updateSource(sourceId: string, patch: Partial<QuestionSource>): QuestionSource {
    const current = this.getSource(sourceId);
    if (!current) throw new HttpError(404, '题源不存在');
    const next: QuestionSource = {
      ...current,
      ...patch,
      id: current.id,
      createdAt: current.createdAt,
      config: { ...current.config, ...(patch.config ?? {}) },
      subjects:
        Array.isArray(patch.subjects) && patch.subjects.length
          ? patch.subjects.filter(isSubject)
          : current.subjects,
      weight:
        patch.weight === undefined ? current.weight : clamp(Math.round(Number(patch.weight) || 50), 1, 100),
    };
    this.db
      .prepare(
        `UPDATE question_sources
         SET name = ?, type = ?, subjects_json = ?, enabled = ?, weight = ?,
             config_json = ?, last_synced_at = ?
         WHERE id = ?`,
      )
      .run(
        next.name,
        next.type,
        JSON.stringify(next.subjects),
        next.enabled ? 1 : 0,
        next.weight,
        JSON.stringify(next.config),
        next.lastSyncedAt ?? null,
        next.id,
      );
    return this.getSource(sourceId)!;
  }

  deleteSource(sourceId: string): void {
    if (DEFAULT_SOURCE_IDS.has(sourceId)) {
      throw new HttpError(400, '内置题源不能删除，可以先把它停用');
    }
    const existing = this.getSource(sourceId);
    if (!existing) throw new HttpError(404, '题源不存在');
    this.runInTransaction(() => {
      this.db.prepare('DELETE FROM questions WHERE source_id = ?').run(sourceId);
      this.db.prepare('DELETE FROM question_sources WHERE id = ?').run(sourceId);
    });
  }

  markSourceSynced(sourceId: string, at: string): void {
    this.db.prepare('UPDATE question_sources SET last_synced_at = ? WHERE id = ?').run(at, sourceId);
  }

  /* --------------------------- 题目 CRUD ---------------------------- */

  private upsertQuestionRow(question: QuestionItem, options: { overwrite: boolean }): void {
    const sql = options.overwrite
      ? `INSERT INTO questions
          (id, subject, stage, question_type, prompt, audio_text, audio_lang, options_json,
           answer, hint, explanation, knowledge_tag, visual_cue_json, source_id, source_type,
           source_name, approved, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           subject = excluded.subject,
           stage = excluded.stage,
           question_type = excluded.question_type,
           prompt = excluded.prompt,
           audio_text = excluded.audio_text,
           audio_lang = excluded.audio_lang,
           options_json = excluded.options_json,
           answer = excluded.answer,
           hint = excluded.hint,
           explanation = excluded.explanation,
           knowledge_tag = excluded.knowledge_tag,
           visual_cue_json = excluded.visual_cue_json,
           source_id = excluded.source_id,
           source_type = excluded.source_type,
           source_name = excluded.source_name,
           approved = excluded.approved`
      : `INSERT OR IGNORE INTO questions
          (id, subject, stage, question_type, prompt, audio_text, audio_lang, options_json,
           answer, hint, explanation, knowledge_tag, visual_cue_json, source_id, source_type,
           source_name, approved, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    this.db
      .prepare(sql)
      .run(
        question.id,
        question.subject,
        question.stage,
        question.questionType,
        question.prompt,
        question.audioText ?? '',
        question.audioLang ?? 'zh-CN',
        JSON.stringify(question.options ?? []),
        question.answer,
        question.hint ?? '',
        question.explanation ?? '',
        question.knowledgeTag ?? '',
        question.visualCue ? JSON.stringify(question.visualCue) : null,
        question.sourceId,
        question.sourceType ?? null,
        question.sourceName ?? null,
        question.approved ? 1 : 0,
        question.createdAt || new Date().toISOString(),
      );
  }

  upsertQuestion(question: QuestionItem, options: { overwrite?: boolean } = {}): QuestionItem {
    this.upsertQuestionRow(question, { overwrite: options.overwrite ?? true });
    return this.getQuestion(question.id)!;
  }

  createQuestion(input: Partial<QuestionItem>): QuestionItem {
    const now = new Date().toISOString();
    const sourceId =
      typeof input.sourceId === 'string' && input.sourceId.trim()
        ? input.sourceId.trim()
        : 'src_custom_parent';
    const source = this.getSource(sourceId);
    const id =
      typeof input.id === 'string' && input.id.trim()
        ? input.id.trim()
        : `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    if (this.getQuestion(id)) {
      throw new HttpError(409, `题目 ${id} 已存在`);
    }
    const question: QuestionItem = {
      id,
      subject: (isSubject(input.subject) ? input.subject : 'math') as Subject,
      stage: (isStage(input.stage) ? input.stage : 1) as Stage,
      questionType: (QUESTION_TYPES.includes(input.questionType as QuestionType)
        ? input.questionType
        : 'choice') as QuestionType,
      prompt: typeof input.prompt === 'string' ? input.prompt : '',
      audioText: typeof input.audioText === 'string' ? input.audioText : '',
      audioLang: input.audioLang === 'en-US' ? 'en-US' : 'zh-CN',
      options: Array.isArray(input.options) ? input.options : [],
      answer: typeof input.answer === 'string' ? input.answer : '',
      hint: typeof input.hint === 'string' ? input.hint : '',
      explanation: typeof input.explanation === 'string' ? input.explanation : '',
      knowledgeTag: typeof input.knowledgeTag === 'string' ? input.knowledgeTag : '家长自定义',
      visualCue: input.visualCue ?? null,
      sourceId,
      sourceType: (source?.type ?? 'custom') as QuestionSourceType,
      sourceName: source?.name ?? '家长自定义与导入题库',
      approved: input.approved ?? true,
      createdAt: typeof input.createdAt === 'string' && input.createdAt ? input.createdAt : now,
    };
    validateQuestion(question);
    this.upsertQuestionRow(question, { overwrite: true });
    return this.getQuestion(id)!;
  }

  updateQuestion(id: string, patch: Partial<QuestionItem>): QuestionItem {
    const current = this.getQuestion(id);
    if (!current) throw new HttpError(404, '题目不存在');

    const next: QuestionItem = {
      id: current.id,
      createdAt: current.createdAt,
      subject: isSubject(patch.subject) ? patch.subject : current.subject,
      stage: isStage(patch.stage) ? (Number(patch.stage) as Stage) : current.stage,
      questionType: QUESTION_TYPES.includes(patch.questionType as QuestionType)
        ? (patch.questionType as QuestionType)
        : current.questionType,
      prompt: typeof patch.prompt === 'string' ? patch.prompt : current.prompt,
      audioText: typeof patch.audioText === 'string' ? patch.audioText : current.audioText,
      audioLang:
        patch.audioLang === 'en-US'
          ? 'en-US'
          : patch.audioLang === 'zh-CN'
            ? 'zh-CN'
            : current.audioLang,
      options:
        Array.isArray(patch.options) && patch.options.length ? patch.options : current.options,
      answer: typeof patch.answer === 'string' ? patch.answer : current.answer,
      hint: typeof patch.hint === 'string' ? patch.hint : current.hint,
      explanation:
        typeof patch.explanation === 'string' ? patch.explanation : current.explanation,
      knowledgeTag:
        typeof patch.knowledgeTag === 'string' ? patch.knowledgeTag : current.knowledgeTag,
      visualCue: patch.visualCue === undefined ? current.visualCue : patch.visualCue,
      sourceId: current.sourceId,
      sourceType: current.sourceType,
      sourceName: current.sourceName,
      approved: typeof patch.approved === 'boolean' ? patch.approved : current.approved,
    };

    if (patch.sourceId && patch.sourceId !== current.sourceId) {
      const source = this.getSource(patch.sourceId);
      if (!source) throw new HttpError(400, '指定的题源不存在');
      next.sourceId = source.id;
      next.sourceType = source.type;
      next.sourceName = source.name;
    }
    validateQuestion(next);
    this.upsertQuestionRow(next, { overwrite: true });
    return this.getQuestion(id)!;
  }

  deleteQuestion(id: string): void {
    const existing = this.getQuestion(id);
    if (!existing) throw new HttpError(404, '题目不存在');
    this.runInTransaction(() => {
      this.db.prepare('DELETE FROM questions WHERE id = ?').run(id);
      this.db.prepare('DELETE FROM mistakes WHERE question_id = ?').run(id);
    });
  }

  getQuestion(id: string): QuestionItem | null {
    const row = this.db.prepare('SELECT * FROM questions WHERE id = ?').get(id);
    return row ? rowToQuestion(row as unknown as QuestionRow) : null;
  }

  listQuestions(query: {
    subject?: string;
    stage?: string | number;
    sourceId?: string;
    search?: string;
    approved?: string | boolean;
    limit?: number;
  }): { items: QuestionItem[]; total: number } {
    const where: string[] = [];
    const params: Array<string | number> = [];

    if (query.subject && isSubject(query.subject)) {
      where.push('subject = ?');
      params.push(query.subject);
    }
    if (query.stage !== undefined && query.stage !== '' && isStage(query.stage)) {
      where.push('stage = ?');
      params.push(Number(query.stage));
    }
    if (query.sourceId) {
      where.push('source_id = ?');
      params.push(query.sourceId);
    }
    if (query.search && query.search.trim()) {
      where.push('(prompt LIKE ? OR knowledge_tag LIKE ? OR id LIKE ?)');
      const like = `%${query.search.trim()}%`;
      params.push(like, like, like);
    }
    if (query.approved !== undefined && query.approved !== '') {
      const approved =
        query.approved === true || query.approved === 'true' || query.approved === '1';
      where.push('approved = ?');
      params.push(approved ? 1 : 0);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const totalRow = this.db
      .prepare(`SELECT COUNT(*) AS total FROM questions ${whereSql}`)
      .get(...params);
    const total = asNumber(totalRow?.total, 0);
    const limit = clamp(Math.round(Number(query.limit) || 100), 1, 1000);
    const rows = this.db
      .prepare(
        `SELECT * FROM questions ${whereSql}
         ORDER BY subject ASC, stage ASC, created_at ASC, id ASC
         LIMIT ?`,
      )
      .all(...params, limit);
    return { items: rows.map((row) => rowToQuestion(row as unknown as QuestionRow)), total };
  }

  /** 按学科 + 阶段取候选池（供选题器使用）。 */
  findQuestionsByStage(
    subject: Subject,
    stage: Stage,
    options: { approvedOnly?: boolean; sourceIds?: string[] } = {},
  ): QuestionItem[] {
    const where = ['subject = ?', 'stage = ?'];
    const params: Array<string | number> = [subject, stage];
    if (options.approvedOnly !== false) where.push('approved = 1');
    if (options.sourceIds && options.sourceIds.length) {
      where.push(`source_id IN (${options.sourceIds.map(() => '?').join(',')})`);
      params.push(...options.sourceIds);
    }
    const rows = this.db
      .prepare(`SELECT * FROM questions WHERE ${where.join(' AND ')}`)
      .all(...params);
    return rows.map((row) => rowToQuestion(row as unknown as QuestionRow));
  }

  countQuestionsBySource(sourceId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS total FROM questions WHERE source_id = ?')
      .get(sourceId);
    return asNumber(row?.total, 0);
  }

  /** 最近答过的题目 id（用于避免连续重复出题）。 */
  recentQuestionIds(limit = 12): string[] {
    const rows = this.db
      .prepare(
        `SELECT question_id FROM answer_logs
         ORDER BY id DESC LIMIT ?`,
      )
      .all(clamp(limit, 1, 100));
    return rows.map((row) => asString(row.question_id));
  }

  /* --------------------------- 错题队列 ----------------------------- */

  recordMistake(question: QuestionItem, at = new Date().toISOString()): void {
    const existing = this.db
      .prepare('SELECT id, wrong_count FROM mistakes WHERE question_id = ?')
      .get(question.id);
    if (existing) {
      this.db
        .prepare(
          `UPDATE mistakes
           SET wrong_count = wrong_count + 1, mastered = 0, last_wrong_at = ?,
               prompt = ?, knowledge_tag = ?, subject = ?, stage = ?
           WHERE question_id = ?`,
        )
        .run(at, question.prompt, question.knowledgeTag, question.subject, question.stage, question.id);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO mistakes
          (question_id, subject, stage, prompt, knowledge_tag, wrong_count, mastered, last_wrong_at)
         VALUES (?, ?, ?, ?, ?, 1, 0, ?)`,
      )
      .run(question.id, question.subject, question.stage, question.prompt, question.knowledgeTag, at);
  }

  markMistakeMastered(questionId: string): boolean {
    const result = this.db
      .prepare('UPDATE mistakes SET mastered = 1 WHERE question_id = ? AND mastered = 0')
      .run(questionId);
    return Number(result.changes) > 0;
  }

  setMistakeMasteredById(id: number, mastered: boolean): void {
    this.db.prepare('UPDATE mistakes SET mastered = ? WHERE id = ?').run(mastered ? 1 : 0, id);
  }

  getMistakes(options: { subject?: Subject; mastered?: boolean; limit?: number } = {}): MistakeRecord[] {
    const where: string[] = [];
    const params: Array<string | number> = [];
    if (options.subject) {
      where.push('subject = ?');
      params.push(options.subject);
    }
    if (options.mastered !== undefined) {
      where.push('mastered = ?');
      params.push(options.mastered ? 1 : 0);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const limit = clamp(Math.round(Number(options.limit) || 100), 1, 500);
    const rows = this.db
      .prepare(
        `SELECT * FROM mistakes ${whereSql}
         ORDER BY mastered ASC, last_wrong_at DESC, id DESC LIMIT ?`,
      )
      .all(...params, limit);
    return rows.map((row) => ({
      id: asNumber(row.id),
      questionId: asString(row.question_id),
      subject: asString(row.subject) as Subject,
      stage: asNumber(row.stage, 1) as Stage,
      prompt: asString(row.prompt),
      knowledgeTag: asString(row.knowledge_tag),
      wrongCount: asNumber(row.wrong_count, 1),
      mastered: asBool(row.mastered),
      lastWrongAt: asString(row.last_wrong_at),
    }));
  }

  /** 待复习错题（未掌握），按最近答错时间倒序。 */
  getMistakeQueue(subject?: Subject, limit = 20): MistakeRecord[] {
    return this.getMistakes({ subject, mastered: false, limit });
  }

  countPendingMistakes(subject: Subject): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS total FROM mistakes WHERE subject = ? AND mastered = 0')
      .get(subject);
    return asNumber(row?.total, 0);
  }

  /** 从错题队列里抽一道，返回对应的 QuestionItem。 */
  pickMistakeQuestion(subject: Subject): { question: QuestionItem; mistake: MistakeRecord } | null {
    const queue = this.getMistakeQueue(subject, 30);
    for (const mistake of queue) {
      const question = this.getQuestion(mistake.questionId);
      if (question && question.approved) return { question, mistake };
    }
    return null;
  }

  /* --------------------------- 每日进度 ---------------------------- */

  countCompletedToday(subject: Subject): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(DISTINCT question_id) AS total FROM answer_logs
         WHERE subject = ? AND created_at >= ?`,
      )
      .get(subject, startOfTodayIso());
    return asNumber(row?.total, 0);
  }

  countCorrectToday(subject: Subject): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(DISTINCT question_id) AS total FROM answer_logs
         WHERE subject = ? AND correct = 1 AND created_at >= ?`,
      )
      .get(subject, startOfTodayIso());
    return asNumber(row?.total, 0);
  }

  getDailyProgress(subject: Subject): SubjectDailyProgress {
    const settings = this.getSettings();
    const limit = settings.dailyLimits[subject];
    const completedToday = this.countCompletedToday(subject);
    return {
      subject,
      completedToday,
      correctToday: this.countCorrectToday(subject),
      limit,
      remaining: Math.max(0, limit - completedToday),
      reachedLimit: completedToday >= limit,
      activeStage: settings.activeStages[subject],
      pendingMistakes: this.countPendingMistakes(subject),
    };
  }

  getAllDailyProgress(): Record<Subject, SubjectDailyProgress> {
    return {
      math: this.getDailyProgress('math'),
      chinese: this.getDailyProgress('chinese'),
      english: this.getDailyProgress('english'),
    };
  }

  /* ------------------------ 自适应难度连击 ------------------------- */

  getAdaptiveStreak(subject: Subject): { correctStreak: number; wrongStreak: number } {
    const all = this.getAppJson<Record<string, { correctStreak: number; wrongStreak: number }>>(
      'adaptive_streaks',
      {},
    );
    return all[subject] ?? { correctStreak: 0, wrongStreak: 0 };
  }

  private saveAdaptiveStreak(
    subject: Subject,
    streak: { correctStreak: number; wrongStreak: number },
  ): void {
    const all = this.getAppJson<Record<string, { correctStreak: number; wrongStreak: number }>>(
      'adaptive_streaks',
      {},
    );
    all[subject] = streak;
    this.setAppJson('adaptive_streaks', all);
  }

  /**
   * 记录一次作答结果，返回是否需要调整阶段。
   * 规则：连续 5 题首次答对升一阶（最高 4）；连续 2 题答错降一阶（最低 1）。
   */
  registerAnswerOutcome(
    subject: Subject,
    firstTryCorrect: boolean,
  ): { subject: Subject; previousStage: Stage; newStage: Stage; reason: 'level_up' | 'gentle_down' } | null {
    const settings = this.getSettings();
    const streak = this.getAdaptiveStreak(subject);
    const previousStage = settings.activeStages[subject];

    /** 只改当前学科的阶段，其他学科保持原样。 */
    const setStage = (newStage: Stage): void => {
      const nextStages: Record<Subject, Stage> = {
        math: settings.activeStages.math,
        chinese: settings.activeStages.chinese,
        english: settings.activeStages.english,
      };
      nextStages[subject] = newStage;
      this.updateSettings({ activeStages: nextStages });
    };

    if (firstTryCorrect) {
      streak.correctStreak += 1;
      streak.wrongStreak = 0;
      this.saveAdaptiveStreak(subject, streak);
      if (!settings.adaptiveDifficulty) return null;
      if (streak.correctStreak >= 5) {
        this.saveAdaptiveStreak(subject, { correctStreak: 0, wrongStreak: 0 });
        if (previousStage < 4) {
          const newStage = (previousStage + 1) as Stage;
          setStage(newStage);
          return { subject, previousStage, newStage, reason: 'level_up' };
        }
      }
      return null;
    }

    streak.wrongStreak += 1;
    streak.correctStreak = 0;
    this.saveAdaptiveStreak(subject, streak);
    if (!settings.adaptiveDifficulty) return null;
    if (streak.wrongStreak >= 2) {
      this.saveAdaptiveStreak(subject, { correctStreak: 0, wrongStreak: 0 });
      if (previousStage > 1) {
        const newStage = (previousStage - 1) as Stage;
        setStage(newStage);
        return { subject, previousStage, newStage, reason: 'gentle_down' };
      }
    }
    return null;
  }

  /* --------------------------- 答题流程 ---------------------------- */

  logAnswer(input: {
    question: QuestionItem;
    selectedOptionId: string;
    correct: boolean;
    attemptNumber: number;
    isReview: boolean;
    coins: number;
    at?: string;
  }): void {
    this.db
      .prepare(
        `INSERT INTO answer_logs
          (question_id, subject, stage, selected_option_id, correct, attempt_number,
           is_review, coins, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.question.id,
        input.question.subject,
        input.question.stage,
        input.selectedOptionId,
        input.correct ? 1 : 0,
        input.attemptNumber,
        input.isReview ? 1 : 0,
        input.coins,
        input.at ?? new Date().toISOString(),
      );
  }

  applyAnswer(request: AnswerSubmitRequest): AnswerOutcome {
    const question = this.getQuestion(request.questionId);
    if (!question) throw new HttpError(404, '这道题找不到了，换一道试试吧');

    const attemptNumber = Math.max(1, Math.round(Number(request.attemptNumber) || 1));
    const selected = question.options.find((option) => option.id === request.selectedOptionId);
    if (!selected) throw new HttpError(400, '请选择一个答案');

    const correct = request.selectedOptionId === question.answer;
    const firstTry = attemptNumber <= 1;
    const now = new Date().toISOString();

    let coins = 0;
    let intimacy = 0;
    let mood = 0;

    if (correct) {
      coins = firstTry ? 12 : 6;
      intimacy = firstTry ? 15 : 8;
      mood = firstTry ? 6 : 3;
      this.markMistakeMastered(question.id);
    } else {
      this.recordMistake(question, now);
    }

    this.logAnswer({
      question,
      selectedOptionId: request.selectedOptionId,
      correct,
      attemptNumber,
      isReview: Boolean(request.isReviewMistake),
      coins,
      at: now,
    });

    let eggEvent: EggHatchEvent | null = null;

    const pet = this.updatePet((current) => {
      if (correct) {
        const crabBonus = current.activeCompanion === 'crab_buddy' ? 1 : 0;
        coins += crabBonus;
        current.coins += coins;
        current.intimacy += intimacy;
        current.mood = clamp(current.mood + mood, 0, 100);
        current.totalCorrect += 1;
        current.level = clamp(1 + Math.floor(current.totalCorrect / 10), 1, 99);
        if (question.subject === 'chinese') {
          current.gardenGrowth = clamp(current.gardenGrowth + 1, 0, 6);
        } else if (question.subject === 'english') {
          current.harborLights = clamp(current.harborLights + 1, 0, 6);
        }

        const eggs = current.mysteryEggs ?? 0;
        if (eggs > 0) {
          const nextProgress = (current.eggProgress ?? 0) + 1;
          if (nextProgress >= 5) {
            current.mysteryEggs = Math.max(0, eggs - 1);
            current.eggProgress = 0;
            const owned = new Set(current.companions ?? []);
            const locked = COMPANION_IDS.filter((id) => !owned.has(id));
            if (locked.length > 0) {
              const hatched = locked[0]!;
              current.companions = [...owned, hatched];
              if (!current.activeCompanion) current.activeCompanion = hatched;
              const info = COMPANION_CATALOG.find((c) => c.id === hatched);
              eggEvent = {
                eggProgress: 5,
                eggTarget: 5,
                hatchedCompanion: hatched,
                message: `咔嚓！神秘海岛蛋破壳啦，${info?.emoji ?? '🐾'} ${info?.name ?? '新伙伴'}加入呼噜岛！`,
              };
            } else {
              current.snacks.cat_can = (current.snacks.cat_can ?? 0) + 1;
              current.intimacy += 12;
              eggEvent = {
                eggProgress: 5,
                eggTarget: 5,
                bonusSnack: 'cat_can',
                message: '咔嚓！彩蛋开出了一罐豪华猫罐头，小狸开心坏啦！',
              };
            }
          } else {
            current.eggProgress = nextProgress;
            eggEvent = {
              eggProgress: nextProgress,
              eggTarget: 5,
            };
          }
        }
      } else {
        current.mood = clamp(current.mood - 2, 0, 100);
      }
    });

    // 只有「第一次作答」才计入自适应连击：提示后的重试不是新的错题。
    const stageChanged =
      attemptNumber <= 1 ? this.registerAnswerOutcome(question.subject, correct) : null;
    const dailyProgress = this.getAllDailyProgress();
    const catName = pet.catName || '小狸';

    const response: AnswerSubmitResponse = {
      correct,
      correctOptionId: question.answer,
      catMessage: correct
        ? firstTry
          ? `太棒啦！${catName}把这条小鱼干送给你～`
          : `答对啦！${catName}一直陪着你，慢慢来也很好。`
        : `没关系呀，${catName}陪你一起再看看这道题。`,
      rewards: { coins, intimacy, mood },
      pet,
      dailyProgress,
      stageChanged: stageChanged ?? null,
      eggEvent,
    };
    if (!correct) {
      response.hint = question.hint || '再仔细看看，答案就藏在题目里。';
      if (question.explanation) response.explanation = question.explanation;
    } else if (question.explanation) {
      response.explanation = question.explanation;
    }
    return { response, question };
  }

  /* ---------------------------- 统计 ------------------------------ */

  getStats(): LearningStatsResponse {
    const settings = this.getSettings();
    const totalAttempts = asNumber(
      this.db.prepare('SELECT COUNT(*) AS total FROM answer_logs').get()?.total,
      0,
    );
    const totalCorrect = asNumber(
      this.db.prepare('SELECT COUNT(*) AS total FROM answer_logs WHERE correct = 1').get()?.total,
      0,
    );
    const todayTotal = asNumber(
      this.db
        .prepare('SELECT COUNT(DISTINCT question_id) AS total FROM answer_logs WHERE created_at >= ?')
        .get(startOfTodayIso())?.total,
      0,
    );
    const unmastered = asNumber(
      this.db.prepare('SELECT COUNT(*) AS total FROM mistakes WHERE mastered = 0').get()?.total,
      0,
    );

    const bySubject = {} as LearningStatsResponse['bySubject'];
    for (const subject of SUBJECTS) {
      const attempts = asNumber(
        this.db.prepare('SELECT COUNT(*) AS total FROM answer_logs WHERE subject = ?').get(subject)
          ?.total,
        0,
      );
      const correct = asNumber(
        this.db
          .prepare('SELECT COUNT(*) AS total FROM answer_logs WHERE subject = ? AND correct = 1')
          .get(subject)?.total,
        0,
      );
      const weakRows = this.db
        .prepare(
          `SELECT knowledge_tag AS tag, SUM(wrong_count) AS wrong_count
           FROM mistakes
           WHERE subject = ? AND knowledge_tag <> ''
           GROUP BY knowledge_tag
           ORDER BY wrong_count DESC
           LIMIT 3`,
        )
        .all(subject);
      bySubject[subject] = {
        attempts,
        correct,
        accuracy: attempts > 0 ? Number((correct / attempts).toFixed(3)) : 0,
        todayCount: this.countCompletedToday(subject),
        limit: settings.dailyLimits[subject],
        activeStage: settings.activeStages[subject],
        weakTags: weakRows.map((row) => ({
          tag: asString(row.tag),
          wrongCount: asNumber(row.wrong_count, 0),
        })),
      };
    }

    const recentDays: LearningStatsResponse['recentDays'] = [];
    const today = new Date();
    for (let offset = -6; offset <= 0; offset += 1) {
      const { startIso, endIso } = localDayRange(offset, today);
      const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);

      const countFor = (
        subject: Subject,
        options: { distinct?: boolean; onlyCorrect?: boolean } = {},
      ): number => {
        const head = options.distinct ? 'COUNT(DISTINCT question_id)' : 'COUNT(*)';
        const tail = options.onlyCorrect ? 'AND correct = 1' : '';
        return asNumber(
          this.db
            .prepare(
              `SELECT ${head} AS total FROM answer_logs
               WHERE subject = ? AND created_at >= ? AND created_at < ? ${tail}`,
            )
            .get(subject, startIso, endIso)?.total,
          0,
        );
      };

      const math = countFor('math', { distinct: true });
      const chinese = countFor('chinese', { distinct: true });
      const english = countFor('english', { distinct: true });
      const dayAttempts = countFor('math') + countFor('chinese') + countFor('english');
      const dayCorrect =
        countFor('math', { onlyCorrect: true }) +
        countFor('chinese', { onlyCorrect: true }) +
        countFor('english', { onlyCorrect: true });

      recentDays.push({
        date: localDateKey(day),
        math,
        chinese,
        english,
        accuracy: dayAttempts > 0 ? Number((dayCorrect / dayAttempts).toFixed(3)) : 0,
      });
    }

    return {
      summary: {
        totalAttempts,
        totalCorrect,
        overallAccuracy: totalAttempts > 0 ? Number((totalCorrect / totalAttempts).toFixed(3)) : 0,
        todayTotal,
        unmasteredMistakes: unmastered,
      },
      bySubject,
      recentDays,
      mistakes: this.getMistakes({ limit: 100 }),
    };
  }

  /* ---------------------------- 商店 ------------------------------ */

  buyItem(itemId: string): { pet: PetState; message: string; item: ShopCatalogItem } {
    const item = getShopItem(itemId);
    if (!item) throw new HttpError(404, '商店里没有这件东西');
    const pet = this.getPet();
    if (pet.coins < item.price) {
      throw new HttpError(400, `金币还差 ${item.price - pet.coins} 枚，再答对几道题就可以啦`);
    }
    if (item.category === 'accessory' && pet.ownedAccessories.includes(item.id as AccessoryId)) {
      throw new HttpError(400, '这件配饰已经在衣柜里啦');
    }
    if (item.category === 'decor' && pet.ownedDecors.includes(item.id as DecorId)) {
      throw new HttpError(400, '这件装饰已经在岛上了');
    }

    const updated = this.updatePet((current) => {
      current.coins -= item.price;
      if (item.category === 'snack') {
        const snackId = item.id as SnackId;
        current.snacks[snackId] = (current.snacks[snackId] ?? 0) + 1;
      } else if (item.category === 'accessory') {
        current.ownedAccessories.push(item.id as AccessoryId);
        current.activeAccessory = item.id as AccessoryId;
      } else {
        current.ownedDecors.push(item.id as DecorId);
      }
    });

    const message =
      item.category === 'snack'
        ? `买到了${item.name}，放进小狸的小仓库啦。`
        : item.category === 'accessory'
          ? `买到了${item.name}，已经帮小狸戴上啦。`
          : `买到了${item.name}，快去小岛上摆一摆吧。`;
    return { pet: updated, message, item };
  }

  equipAccessory(accessoryId: AccessoryId): PetState {
    if (accessoryId !== 'none' && !SHOP_CATALOG.some((item) => item.id === accessoryId)) {
      throw new HttpError(404, '没有这件配饰');
    }
    const pet = this.getPet();
    if (accessoryId !== 'none' && !pet.ownedAccessories.includes(accessoryId)) {
      throw new HttpError(400, '还没有这件配饰，先去商店看看吧');
    }
    return this.updatePet((current) => {
      current.activeAccessory = accessoryId;
    });
  }

  toggleDecor(decorId: DecorId): PetState {
    const pet = this.getPet();
    if (!pet.ownedDecors.includes(decorId)) {
      throw new HttpError(400, '还没有这件装饰，先去商店看看吧');
    }
    return this.updatePet((current) => {
      const placed = current.placedDecors.includes(decorId);
      current.placedDecors = placed
        ? current.placedDecors.filter((id) => id !== decorId)
        : [...current.placedDecors, decorId];
    });
  }

  interactPet(
    action: 'pet' | 'feather_wand' | 'yarn_ball' | 'feed',
    snackId?: SnackId,
  ): { pet: PetState; catMessage: string } {
    const pet = this.getPet();
    const catName = pet.catName || '小狸';

    if (action === 'feed') {
      const resolved: SnackId = snackId ?? 'dried_fish';
      const item = getShopItem(resolved);
      if (!item || item.category !== 'snack') throw new HttpError(400, '这个零食不存在');
      if ((pet.snacks[resolved] ?? 0) <= 0) {
        throw new HttpError(400, '这个零食吃完啦，去商店再买一个吧');
      }
      const updated = this.updatePet((current) => {
        current.snacks[resolved] = Math.max(0, (current.snacks[resolved] ?? 0) - 1);
        current.hunger = clamp(current.hunger + (item.hungerBoost ?? 0), 0, 100);
        current.mood = clamp(current.mood + (item.moodBoost ?? 0), 0, 100);
        current.intimacy += item.intimacyBoost ?? 0;
      });
      return {
        pet: updated,
        catMessage: `${catName}把${item.name}吃得干干净净，蹭了蹭你的手心～`,
      };
    }

    type PlayAction = 'pet' | 'feather_wand' | 'yarn_ball';
    const config: Record<PlayAction, { mood: number; intimacy: number; message: string }> = {
      pet: { mood: 2, intimacy: 3, message: `${catName}眯起眼睛，发出呼噜呼噜的声音。` },
      feather_wand: { mood: 5, intimacy: 4, message: `${catName}追着羽毛跳来跳去，尾巴翘得高高的。` },
      yarn_ball: { mood: 6, intimacy: 5, message: `${catName}把毛线球滚成一小团，玩得停不下来。` },
    };
    const chosen = config[action as PlayAction];
    if (!chosen) throw new HttpError(400, '小狸不知道该怎么玩这个');

    const updated = this.updatePet((current) => {
      current.mood = clamp(current.mood + chosen.mood, 0, 100);
      current.intimacy += chosen.intimacy;
    });
    return { pet: updated, catMessage: chosen.message };
  }

  /* ------------------------- 导入 / 外部同步 ----------------------- */

  /**
   * 把一批「未定 id 的题目」写库；已存在的 id 跳过。
   * 返回导入 / 跳过数量与逐条错误。
   */
  insertImportedQuestions(
    questions: QuestionItem[],
    options: { skipExisting?: boolean } = {},
  ): ImportQuestionsResponse {
    const errors: string[] = [];
    let importedCount = 0;
    let skippedCount = 0;

    this.runInTransaction(() => {
      for (const question of questions) {
        try {
          validateQuestion(question);
          if (this.getQuestion(question.id)) {
            if (options.skipExisting !== false) {
              skippedCount += 1;
              continue;
            }
          }
          this.upsertQuestionRow(question, { overwrite: false });
          importedCount += 1;
        } catch (error) {
          skippedCount += 1;
          errors.push(
            `${question.id || '(无 id)'}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    });

    return { importedCount, skippedCount, errors };
  }

  claimArcadeChest(request: ArcadeChestRequest): ArcadeChestResponse {
    const validGames = ['fishing', 'lilypad_bridge', 'snack_merge', 'fish_defense'];
    if (!validGames.includes(request.gameId)) {
      throw new HttpError(400, '不支持的小游戏类型');
    }
    if (!isSubject(request.subject)) {
      throw new HttpError(400, 'subject 必须是 math / chinese / english');
    }

    const streakBonus = Math.min(15, Math.max(0, Math.round(request.perfectStreak ?? 0)) * 2);
    const coins = 24 + streakBonus;
    const intimacy = 18;
    const eggsAwarded = 1;
    let bonusSnack: SnackId | undefined;

    const pet = this.updatePet((current) => {
      current.coins += coins;
      current.intimacy += intimacy;
      current.mood = clamp(current.mood + 10, 0, 100);
      current.mysteryEggs = clamp((current.mysteryEggs ?? 0) + eggsAwarded, 0, 99);
      if (current.activeCompanion === 'starfish_buddy') {
        bonusSnack = 'dried_fish';
        current.snacks.dried_fish = (current.snacks.dried_fish ?? 0) + 1;
      }
    });

    const catName = pet.catName || '小狸';
    const snackNote = bonusSnack ? '，幸运星还偷偷多塞了一包小鱼干！' : '！';
    return {
      coins,
      intimacy,
      eggsAwarded,
      bonusSnack,
      message: `大宝箱打开啦！${catName}收到了 +${coins} 金币和 1 颗神秘海岛蛋${snackNote}`,
      pet,
    };
  }

  selectCompanion(companionId: CompanionId | null): PetState {
    if (companionId === null) {
      return this.updatePet((current) => {
        current.activeCompanion = null;
      });
    }
    if (!COMPANION_IDS.includes(companionId)) {
      throw new HttpError(400, '未知的海岛小伙伴');
    }
    const pet = this.getPet();
    if (!(pet.companions ?? []).includes(companionId)) {
      throw new HttpError(400, '这位小伙伴还在蛋壳里睡觉呢，继续答题孵化它吧');
    }
    return this.updatePet((current) => {
      current.activeCompanion = companionId;
    });
  }
}

/* ------------------------------------------------------------------ */
/* 校验                                                                */
/* ------------------------------------------------------------------ */

export function validateQuestion(question: QuestionItem): void {
  if (!question.id || !question.id.trim()) throw new HttpError(400, '题目缺少 id');
  if (!isSubject(question.subject)) {
    throw new HttpError(400, 'subject 必须是 math / chinese / english');
  }
  if (!isStage(question.stage)) throw new HttpError(400, 'stage 必须是 1 / 2 / 3 / 4');
  if (!QUESTION_TYPES.includes(question.questionType)) {
    throw new HttpError(400, 'questionType 不合法');
  }
  if (!question.prompt || !question.prompt.trim()) throw new HttpError(400, 'prompt 不能为空');
  if (!Array.isArray(question.options) || question.options.length < 2) {
    throw new HttpError(400, '至少需要 2 个选项');
  }
  const ids = new Set<string>();
  for (const option of question.options) {
    if (!option || typeof option.id !== 'string' || !option.id.trim()) {
      throw new HttpError(400, '每个选项都需要 id');
    }
    if (typeof option.label !== 'string' || !option.label.trim()) {
      throw new HttpError(400, `选项 ${option.id} 缺少 label`);
    }
    if (ids.has(option.id)) throw new HttpError(400, `选项 id 重复：${option.id}`);
    ids.add(option.id);
  }
  if (!ids.has(question.answer)) throw new HttpError(400, 'answer 必须匹配某个选项 id');
  if (question.audioLang !== 'zh-CN' && question.audioLang !== 'en-US') {
    throw new HttpError(400, 'audioLang 必须是 zh-CN 或 en-US');
  }
}

/** 让「只给了 answerIndex（1 起）」的导入数据也能落成合法题目。 */
export function normalizeAnswerIndex(question: QuestionItem, answerIndex: number): QuestionItem {
  const option = question.options[answerIndex - 1];
  if (!option) throw new HttpError(400, 'answerIndex 超出选项范围');
  return { ...question, answer: option.id };
}

/** 供 index.ts / providers.ts 复用的数据库工厂。 */
export function createDatabase(dbPath?: string): PurrDb {
  return new PurrDb(dbPath);
}
