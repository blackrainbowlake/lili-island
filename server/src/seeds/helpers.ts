import type { QuestionItem, QuestionOption, VisualCue } from '../../../shared/types.js';

export const BUILTIN_SOURCE_ID = 'src_builtin_g1';
export const BUILTIN_SOURCE_NAME = '内置·新人教版五星学霸同步题库';
export const SEED_CREATED_AT = '2025-09-01T00:00:00.000Z';

export type SeedQuestion = Omit<
  QuestionItem,
  'sourceId' | 'sourceType' | 'sourceName' | 'approved' | 'createdAt'
>;

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seed(question: SeedQuestion): QuestionItem {
  // 对语文与英语选项做基于题目 id 的确定性洗牌，确保正确选项均匀分布在 o1~o4，避免孩子摸出“总选第一个”规律。
  let options = question.options;
  let answer = question.answer;
  if (question.subject !== 'math' && options.length > 1) {
    const correctOrig = options.find((opt) => opt.id === answer);
    const copy = options.map((opt) => ({ ...opt }));
    let state = hashString(question.id);
    for (let i = copy.length - 1; i > 0; i -= 1) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const j = state % (i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    options = copy.map((opt, idx) => ({ ...opt, id: `o${idx + 1}` }));
    const newCorrectIdx = copy.findIndex((opt) => opt.label === correctOrig?.label);
    if (newCorrectIdx >= 0) {
      answer = `o${newCorrectIdx + 1}`;
    }
  }

  return {
    ...question,
    options,
    answer,
    sourceId: BUILTIN_SOURCE_ID,
    sourceType: 'builtin',
    sourceName: BUILTIN_SOURCE_NAME,
    approved: true,
    createdAt: SEED_CREATED_AT,
  };
}

export interface OptSpec {
  label: string;
  sublabel?: string;
  emoji?: string;
  audioText?: string;
}

export function makeOptions(
  specs: OptSpec[],
  correctIndex: number,
): { options: QuestionOption[]; answer: string } {
  const options: QuestionOption[] = specs.map((spec, index) => {
    const option: QuestionOption = { id: `o${index + 1}`, label: spec.label };
    if (spec.sublabel) option.sublabel = spec.sublabel;
    if (spec.emoji) option.emoji = spec.emoji;
    if (spec.audioText) option.audioText = spec.audioText;
    return option;
  });
  return { options, answer: `o${correctIndex + 1}` };
}

export function numberOptions(
  labels: Array<string | number>,
  correctIndex: number,
): { options: QuestionOption[]; answer: string } {
  return makeOptions(
    labels.map((label) => ({ label: String(label) })),
    correctIndex,
  );
}

export function rods(
  a: number,
  b: number,
  op: '+' | '-' | '>' | '<' | '=',
  total: number,
): VisualCue {
  const tens = Math.floor(Math.max(0, total) / 10);
  return {
    kind: 'rods',
    data: {
      a,
      b,
      op,
      count: Math.max(1, total),
      tens,
      ones: Math.max(0, total) - tens * 10,
    },
  };
}

export function tenFrame(a: number, b: number): VisualCue {
  return { kind: 'ten_frame', data: { a, b, emoji: '🐟', label: '凑十法：先凑成 10' } };
}

export function clock(hour: number, minute = 0): VisualCue {
  return { kind: 'clock', data: { hour, minute, label: '看看钟表是几时？' } };
}

export function shape(shapeName: 'cube' | 'sphere' | 'cylinder' | 'cuboid'): VisualCue {
  return { kind: 'shape', data: { shape: shapeName } };
}

export function pinyin(
  initial: string,
  final: string,
  word: string,
  emoji: string,
  syllable: string,
  tone: number,
): VisualCue {
  return {
    kind: 'pinyin',
    data: { initial, final, word, emoji, syllable, hanzi: word, tone },
  };
}

export function poem(
  title: string,
  author: string,
  lineBefore: string,
  lineAfter: string,
  lines: string[],
  highlight: number,
): VisualCue {
  return {
    kind: 'poem',
    data: { title, author, lineBefore, lineAfter, lines, highlight },
  };
}

export function phonics(
  letter: string,
  word: string,
  emoji: string,
  translation: string,
): VisualCue {
  return { kind: 'phonics', data: { letter, word, emoji, translation } };
}

export function emojiCard(emoji: string, labelHint: string, sub?: string): VisualCue {
  const data: VisualCue['data'] = { emoji, labelHint, label: labelHint };
  if (sub) data.sub = sub;
  return { kind: 'emoji_card', data };
}
