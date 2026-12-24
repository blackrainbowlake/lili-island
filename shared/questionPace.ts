import type { CompanionId, QuestionItem, QuestionPace } from './types.js';

export interface CompanionInfo {
  id: CompanionId;
  name: string;
  emoji: string;
  title: string;
  perk: string;
  accent: string;
}

export const COMPANION_CATALOG: CompanionInfo[] = [
  {
    id: 'crab_buddy',
    name: '泡泡蟹',
    emoji: '🦀',
    title: '数学码头小帮手',
    perk: '每次答对额外掉 +1 枚幸运金币',
    accent: '#ff7b54',
  },
  {
    id: 'seagull_buddy',
    name: '信使鸥',
    emoji: '🕊️',
    title: '英语海港送信员',
    perk: '英语泡泡拼词时自动温柔高亮下一个字母提示',
    accent: '#4aa3df',
  },
  {
    id: 'turtle_buddy',
    name: '慢慢龟',
    emoji: '🐢',
    title: '思考护盾守护神',
    perk: '保卫小鱼干塔防中，调皮小怪移动速度降低 18%',
    accent: '#42b883',
  },
  {
    id: 'starfish_buddy',
    name: '幸运星',
    emoji: '⭐',
    title: '海岛寻宝幸运星',
    perk: '通关开宝箱时额外赠送 1 份小鱼干给小狸',
    accent: '#f5b82e',
  },
];

export const COMPANION_IDS: CompanionId[] = COMPANION_CATALOG.map((item) => item.id);

export function getCompanionInfo(id: CompanionId | null | undefined): CompanionInfo | null {
  if (!id) return null;
  return COMPANION_CATALOG.find((item) => item.id === id) ?? null;
}

const THINK_TAG_RE = /(五星|思维|拔高|应用|规律|推理|排序|阅读|综合|挑战|进阶)/;
const FAST_TAG_RE = /(基础夯实|口算|文具|动物|颜色|数字|问候|基础)/;

/**
 * Classifies a question into fast-recall, steady, or deep-thinking pace.
 * Deep-thinking (5-star) questions never rush the child with timers.
 */
export function classifyQuestionPace(question: Pick<QuestionItem, 'stage' | 'questionType' | 'prompt' | 'knowledgeTag' | 'pace'>): QuestionPace {
  if (question.pace) return question.pace;

  const tag = question.knowledgeTag || '';
  const promptLen = (question.prompt || '').replace(/【[^】]*】/g, '').trim().length;

  if (THINK_TAG_RE.test(tag)) return 'think';
  if (question.stage >= 3 && promptLen >= 26) return 'think';
  if (question.questionType === 'poem_fill' && question.stage >= 3) return 'think';
  if (question.questionType === 'dialogue' && question.stage >= 3) return 'think';

  if (
    FAST_TAG_RE.test(tag) &&
    promptLen <= 26 &&
    question.stage <= 2
  ) {
    return 'fast';
  }
  if (
    (question.questionType === 'word_pic' ||
      question.questionType === 'phonics' ||
      question.questionType === 'fish_catch') &&
    promptLen <= 22 &&
    question.stage <= 2
  ) {
    return 'fast';
  }

  return 'medium';
}

export function getPaceMeta(pace: QuestionPace): {
  label: string;
  emoji: string;
  desc: string;
  color: string;
} {
  if (pace === 'think') {
    return {
      label: '五星思考题',
      emoji: '🧠',
      desc: '慢慢想不着急，答对有双倍惊喜！',
      color: '#8b5cf6',
    };
  }
  if (pace === 'fast') {
    return {
      label: '快答小能手',
      emoji: '⚡',
      desc: '轻松秒答，冲连击拿大奖！',
      color: '#f59e0b',
    };
  }
  return {
    label: '细心观察题',
    emoji: '🌤️',
    desc: '仔细看看小线索，稳稳答对～',
    color: '#10b981',
  };
}

/**
 * Extracts a clean 3–8 letter English target word from an English vocabulary question
 * so the kid can play the "tap letter bubbles to spell" mini-interaction.
 */
export function extractSpellingWord(question: QuestionItem): string | null {
  if (question.subject !== 'english') return null;
  if (question.questionType === 'dialogue') return null;

  const candidates: string[] = [];

  if (question.visualCue?.data) {
    const data = question.visualCue.data;
    for (const key of ['word', 'label', 'title', 'text']) {
      const value = data[key];
      if (typeof value === 'string') candidates.push(value);
    }
  }

  // Quoted word in prompt, e.g. `"pencil"` or `"ruler"`
  const quoted = question.prompt.match(/"([A-Za-z]{3,8})"/);
  if (quoted?.[1]) candidates.push(quoted[1]);

  // First clean word in audioText (e.g. "pencil. Show me your pencil.")
  const audioFirst = question.audioText.trim().match(/^([A-Za-z]{3,8})(?:[.,!?\s]|$)/);
  if (audioFirst?.[1]) candidates.push(audioFirst[1]);

  // Correct option label if it's a single English word
  const correctOpt = question.options.find((opt) => opt.id === question.answer);
  if (correctOpt) {
    const optWord = correctOpt.label.trim().match(/^([A-Za-z]{3,8})$/);
    if (optWord?.[1]) candidates.push(optWord[1]);
  }

  const STOP_WORDS = new Set([
    'the', 'and', 'for', 'you', 'are', 'this', 'that', 'what', 'how', 'open', 'close', 'show', 'have', 'unit',
  ]);

  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (/^[A-Za-z]{3,8}$/.test(trimmed)) {
      const lower = trimmed.toLowerCase();
      if (!STOP_WORDS.has(lower)) return lower;
    }
  }
  return null;
}
