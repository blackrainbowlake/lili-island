import type { QuestionItem } from '../../shared/types.js';
import {
  BUILTIN_SOURCE_ID,
  BUILTIN_SOURCE_NAME,
  emojiCard,
  makeOptions,
  numberOptions,
  poem,
  rods,
  seed,
  tenFrame,
} from './seeds/helpers.js';
import { MATH_RENJIAO_5STAR } from './seeds/math-renjiao-5star.js';
import { CHINESE_TONGBIAN_5STAR } from './seeds/chinese-tongbian-5star.js';
import { ENGLISH_PEP_5STAR } from './seeds/english-pep-5star.js';

export { BUILTIN_SOURCE_ID, BUILTIN_SOURCE_NAME };

/**
 * 内置·新人教版五星学霸同步题库（共 240 题：语/数/英各 80 题，每阶段 20 题）
 * - 数学：2024–2025 新人教版一上后半期复习 + 一下同步 + 五星思维挑战
 * - 语文：2024–2025 新统编版一上后半期复习 + 一下同步 + 五星易错提优
 * - 英语：人教版 PEP 一年级起点 上册 U1–U6 + 下册 U1–U6 + 五星情景推理
 */
export const SEED_GRADE1_QUESTIONS: QuestionItem[] = [
  ...MATH_RENJIAO_5STAR,
  ...CHINESE_TONGBIAN_5STAR,
  ...ENGLISH_PEP_5STAR,
];

/**
 * `/api/demo-external-feed` 的外部同步示范题（语数英各 3 道，新人教版五星拓展）。
 */
export const DEMO_EXTERNAL_FEED_QUESTIONS: QuestionItem[] = [
  seed({
    id: 'demo_ext_math_01',
    subject: 'math',
    stage: 2,
    questionType: 'fish_catch',
    prompt: '【五星拓展·凑十】9 + 7 等于几？',
    audioText: '九加七等于几？',
    audioLang: 'zh-CN',
    ...numberOptions([15, 16, 17, 14], 1),
    hint: '把 7 分成 1 和 6，9 + 1 = 10，10 + 6 = 16。',
    explanation: '凑十法：9 + 7 = 16。',
    knowledgeTag: '一上·五星拓展·20以内进位加',
    visualCue: tenFrame(9, 7),
  }),
  seed({
    id: 'demo_ext_math_02',
    subject: 'math',
    stage: 3,
    questionType: 'fish_catch',
    prompt: '【五星拓展·破十】17 - 9 等于几？',
    audioText: '十七减九等于几？',
    audioLang: 'zh-CN',
    ...numberOptions([7, 8, 9, 6], 1),
    hint: '十几减 9 等于几加 1：7 + 1 = 8！',
    explanation: '破十法：10 - 9 = 1，1 + 7 = 8。',
    knowledgeTag: '一下·五星拓展·20以内退位减',
    visualCue: rods(17, 9, '-', 8),
  }),
  seed({
    id: 'demo_ext_math_03',
    subject: 'math',
    stage: 4,
    questionType: 'fish_catch',
    prompt: '【五星拓展·排队】小朋友排成一队，小红前面有 6 人，后面有 7 人，这队一共几人？',
    audioText: '小红前面有六人，后面有七人，这队一共几人？',
    audioLang: 'zh-CN',
    ...numberOptions([13, 14, 12, 15], 1),
    hint: '别忘了算上小红自己：6 + 7 + 1！',
    explanation: '6 + 7 + 1 = 14（人）。',
    knowledgeTag: '一下·五星思维·排队求总数',
    visualCue: rods(6, 8, '+', 14),
  }),
  seed({
    id: 'demo_ext_chinese_01',
    subject: 'chinese',
    stage: 2,
    questionType: 'hanzi_pick',
    prompt: '【统编拓展·反义词】“开”的反义词是哪一个字？',
    audioText: '开的反义词是哪一个字？',
    audioLang: 'zh-CN',
    ...makeOptions([{ label: '关' }, { label: '大' }, { label: '上' }, { label: '来' }], 0),
    hint: '出门开门，进屋要记得关门！',
    explanation: '开—关是一对反义词。',
    knowledgeTag: '一上·基础夯实·反义词',
    visualCue: emojiCard('🚪', '开 ↔ ？'),
  }),
  seed({
    id: 'demo_ext_chinese_02',
    subject: 'chinese',
    stage: 3,
    questionType: 'poem_fill',
    prompt: '【统编拓展·咏鹅】“白毛浮绿水，红掌拨（ ）。”',
    audioText: '白毛浮绿水，红掌拨什么？',
    audioLang: 'zh-CN',
    ...makeOptions([{ label: '清波' }, { label: '碧波' }, { label: '清水' }, { label: '浪花' }], 0),
    hint: '骆宾王《咏鹅》最后一句：红掌拨清波！',
    explanation: '《咏鹅》（唐·骆宾王）：白毛浮绿水，红掌拨清波。',
    knowledgeTag: '一上·必背古诗《咏鹅》',
    visualCue: poem('咏鹅', '唐·骆宾王', '白毛浮绿水，', '', ['鹅，鹅，鹅，曲项向天歌。', '白毛浮绿水，红掌拨（  ）。'], 1),
  }),
  seed({
    id: 'demo_ext_chinese_03',
    subject: 'chinese',
    stage: 4,
    questionType: 'hanzi_pick',
    prompt: '【统编拓展·形近字】选字填空：写完作业要认真检查，不能漏掉一个（ ）！',
    audioText: '不能漏掉一个字，选出正确的字。',
    audioLang: 'zh-CN',
    ...makeOptions([{ label: '字' }, { label: '子' }, { label: '自' }, { label: '仔' }], 0),
    hint: '宝盖头下面一个“子”，表示汉字、写字！',
    explanation: '汉字、写字用“字”。',
    knowledgeTag: '一下·易错变式·同音字辨析',
    visualCue: emojiCard('✍️', '写__'),
  }),
  seed({
    id: 'demo_ext_english_01',
    subject: 'english',
    stage: 2,
    questionType: 'word_pic',
    prompt: '【PEP拓展·Colours】"purple" 是像葡萄一样浪漫的颜色，它是？',
    audioText: 'purple. Grapes are purple.',
    audioLang: 'en-US',
    ...makeOptions(
      [
        { label: '紫色', emoji: '💜' },
        { label: '粉色', emoji: '🩷' },
        { label: '黄色', emoji: '💛' },
        { label: '棕色', emoji: '🤎' },
      ],
      0,
    ),
    hint: '葡萄和薰衣草的颜色 purple！',
    explanation: 'purple = 紫色。',
    knowledgeTag: '一上U5·拓展词汇·Colours',
    visualCue: emojiCard('🍇', 'purple'),
  }),
  seed({
    id: 'demo_ext_english_02',
    subject: 'english',
    stage: 3,
    questionType: 'word_pic',
    prompt: '【PEP拓展·Food】"egg" 是早餐常吃的？',
    audioText: 'egg. Have an egg, please.',
    audioLang: 'en-US',
    ...makeOptions(
      [
        { label: '鸡蛋', emoji: '🥚' },
        { label: '面包', emoji: '🍞' },
        { label: '牛奶', emoji: '🥛' },
        { label: '苹果', emoji: '🍎' },
      ],
      0,
    ),
    hint: '圆滚滚、白壳或棕壳的鸡蛋 egg！',
    explanation: 'egg = 鸡蛋（注意前面用 an egg）。',
    knowledgeTag: '一下U4·基础夯实·Food食物',
    visualCue: emojiCard('🥚', 'an egg'),
  }),
  seed({
    id: 'demo_ext_english_03',
    subject: 'english',
    stage: 4,
    questionType: 'dialogue',
    prompt: '【PEP拓展·情景问答】放学回家告别同学，你应该说？',
    audioText: 'Goodbye! See you tomorrow!',
    audioLang: 'en-US',
    ...makeOptions(
      [
        { label: 'Goodbye! See you!' },
        { label: 'Good morning!' },
        { label: 'How many apples?' },
        { label: 'It is a desk.' },
      ],
      0,
    ),
    hint: '告别再见说 Goodbye 或 See you！',
    explanation: 'Goodbye! See you! = 再见！回头见！',
    knowledgeTag: '一下·基础夯实·日常交际',
    visualCue: emojiCard('👋🏫', '放学再见'),
  }),
];
