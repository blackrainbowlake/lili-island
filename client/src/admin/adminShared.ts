import type { QuestionSourceType, QuestionType, Stage, Subject } from '../../../shared/types';

/** Shared vocabulary for the parent console so every tab labels things alike. */

export const SUBJECTS: Subject[] = ['math', 'chinese', 'english'];

export const STAGES: Stage[] = [1, 2, 3, 4];

export type Tone = 'indigo' | 'teal' | 'amber' | 'rose' | 'violet' | 'slate';

export interface SubjectMeta {
  label: string;
  emoji: string;
  tone: Tone;
  color: string;
  short: string;
}

export const SUBJECT_META: Record<Subject, SubjectMeta> = {
  math: { label: '数学', emoji: '🔢', tone: 'indigo', color: '#6366f1', short: '数' },
  chinese: { label: '语文', emoji: '📖', tone: 'teal', color: '#14b8a6', short: '语' },
  english: { label: '英语', emoji: '🔤', tone: 'amber', color: '#f59e0b', short: '英' },
};

export function subjectLabel(subject: Subject): string {
  return SUBJECT_META[subject]?.label ?? subject;
}

/** Grade 1 curriculum description shown in the settings stage picker. */
export const STAGE_DETAIL: Record<Subject, Record<Stage, string>> = {
  math: {
    1: '一上起步：10 以内加减、数的组成、10 以内比较大小',
    2: '一上核心：20 以内凑十进位加、整时钟表、立体图形',
    3: '一下进阶：20 以内退位减、100 以内数感、平面图形',
    4: '一下拓展：100 以内加减、人民币认识、找规律',
  },
  chinese: {
    1: '一上起步：声母韵母拼读、看图识字、基础笔画',
    2: '一上核心：高频识字、反义词、量词、偏旁',
    3: '一下进阶：短文阅读、近义词、句子排序',
    4: '一下拓展：看图写话、古诗积累、多音字',
  },
  english: {
    1: '一年级起步：26 字母、问候语、课堂指令',
    2: '一年级核心词：颜色、数字、动物、水果、文具',
    3: '一下进阶：家庭成员、身体部位、动作词',
    4: '一下拓展：简单句型、自然拼读、情景对话',
  },
};

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  fish_catch: '钓鱼选词',
  chest_open: '开宝箱选择',
  pinyin_match: '拼音配对',
  hanzi_pick: '选字填空',
  poem_fill: '古诗补全',
  phonics: '自然拼读',
  word_pic: '看图选词',
  dialogue: '情景对话',
  choice: '通用选择题',
};

export const QUESTION_TYPES = Object.keys(QUESTION_TYPE_LABELS) as QuestionType[];

export interface SourceTypeMeta {
  label: string;
  emoji: string;
  hint: string;
  tone: Tone;
}

export const SOURCE_TYPE_META: Record<QuestionSourceType, SourceTypeMeta> = {
  builtin: {
    label: '内置题库',
    emoji: '🏝️',
    hint: '呼噜岛自带的一年级题库，会随课程阶段自动匹配',
    tone: 'indigo',
  },
  custom: {
    label: '自定义 / 导入',
    emoji: '🧩',
    hint: '家长手动录入、CSV / JSON 批量导入的题目',
    tone: 'teal',
  },
  ai: {
    label: 'AI 动态出题',
    emoji: '✨',
    hint: '按薄弱知识点实时生成新题，可先预览再入库',
    tone: 'violet',
  },
  external_url: {
    label: '外部 URL 订阅',
    emoji: '🔗',
    hint: '从远程 JSON 题库 URL 拉取并同步到本岛',
    tone: 'amber',
  },
};

export const CREATABLE_SOURCE_TYPES: QuestionSourceType[] = ['custom', 'ai', 'external_url'];

export const BUILTIN_SOURCE_ID = 'src_builtin_g1';

export const DEMO_EXTERNAL_FEED_URL = 'http://127.0.0.1:3001/api/demo-external-feed';

export type ToastKind = 'success' | 'error' | 'info';

export type NotifyFn = (text: string, kind?: ToastKind) => void;

export function formatDateTime(value?: string | null): string {
  if (!value) return '尚未同步';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '0%';
  return `${Math.round(value * 100)}%`;
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function errorMessage(caught: unknown, fallback: string): string {
  if (caught instanceof Error && caught.message) return caught.message;
  return fallback;
}
