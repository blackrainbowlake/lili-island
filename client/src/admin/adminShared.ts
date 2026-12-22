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
    1: '一上基础夯实：10 以内加减混合、数的分合、立体图形、序数',
    2: '一上核心易错：11~20 认识、20 以内凑十进位加、五星排队与页码',
    3: '一下同步进阶：平面图形拼组、20 以内破十退位减、100 以内数感、人民币',
    4: '一下五星拔高：100 以内进退位笔算、移多补少、锯木头、错中求解',
  },
  chinese: {
    1: '一上拼音与识字：平翘舌/前后鼻音/jqx 易错、对韵歌、日月明',
    2: '一上课文与易错：雪地小画家、反义词、量词、易错笔顺、多音字',
    3: '一下同步进阶：青字族形声字、姓氏歌、8 首必背古诗、形近字辨析',
    4: '一下五星拓展：日积月累、AABB 叠词、把字句、连词成句、微阅读',
  },
  english: {
    1: '人教一上 U1–U3：School/Face/Animals 核心词、Phonics 与找不同类',
    2: '人教一上 U4–U6：Numbers/Colours/Fruit、英语算术、跨学科混色',
    3: '人教一下 U1–U6：Classroom/Room/Toys/Food/Drink/Clothes 同步词',
    4: '一下五星交际：in/on/under 方位推理、情景问答、猜谜与微阅读',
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
