import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export interface NeuralVoiceOption {
  id: string;
  name: string;
  tag: string;
  desc: string;
  emoji: string;
  lang: 'zh-CN' | 'en-US';
  sampleText: string;
}

export const NEURAL_VOICE_CATALOG: NeuralVoiceOption[] = [
  {
    id: 'zh-CN-XiaoyiNeural',
    name: '晓伊',
    tag: '活泼童趣 · 推荐',
    desc: '灵动俏皮，像动画片里的小狸伙伴',
    emoji: '🐱',
    lang: 'zh-CN',
    sampleText: '小朋友你好呀，我是小狸，我们一起去呼噜岛玩吧！',
  },
  {
    id: 'zh-CN-XiaoxiaoNeural',
    name: '晓晓',
    tag: '温柔姐姐',
    desc: '温暖柔和，读题讲故事特别亲切',
    emoji: '🌸',
    lang: 'zh-CN',
    sampleText: '别着急，慢慢想一想，小狸一直陪在你身边哦。',
  },
  {
    id: 'zh-CN-YunxiaNeural',
    name: '云夏',
    tag: '软萌童声',
    desc: '可爱卡通儿童声线，像同龄好朋友',
    emoji: '👦',
    lang: 'zh-CN',
    sampleText: '哇塞，你答对啦！小鱼干和小星星都送给你！',
  },
  {
    id: 'zh-CN-YunxiNeural',
    name: '云希',
    tag: '阳光哥哥',
    desc: '元气爽朗，适合闯关和互动鼓励',
    emoji: '☀️',
    lang: 'zh-CN',
    sampleText: '太厉害了！咱们一起去海边码头钓一条大鱼吧！',
  },
  {
    id: 'zh-CN-YunjianNeural',
    name: '云健',
    tag: '温暖爸爸',
    desc: '沉稳清晰，讲解知识点更有安全感',
    emoji: '🐻',
    lang: 'zh-CN',
    sampleText: '做得很好，每天进步一点点，你已经越来越棒啦。',
  },
  {
    id: 'zh-CN-liaoning-XiaobeiNeural',
    name: '晓北',
    tag: '趣味东北话',
    desc: '幽默亲切，逗小朋友开心的小彩蛋',
    emoji: '🥟',
    lang: 'zh-CN',
    sampleText: '哎呀妈呀，这也太聪明了吧，小狸都给你点赞！',
  },
  {
    id: 'en-US-AnaNeural',
    name: 'Ana',
    tag: '英语小女孩 · 推荐',
    desc: '真实美式儿童声线，启蒙超亲切',
    emoji: '👧',
    lang: 'en-US',
    sampleText: 'Hi friend! Welcome to Purr Island! Let us play and learn together!',
  },
  {
    id: 'en-US-JennyNeural',
    name: 'Jenny',
    tag: '温柔美音',
    desc: '清晰柔和，最适合一年级跟读单词',
    emoji: '🌼',
    lang: 'en-US',
    sampleText: 'Great job! Listen carefully and pick the right word.',
  },
  {
    id: 'en-US-AriaNeural',
    name: 'Aria',
    tag: '灵动美音',
    desc: '富有表现力，语调自然活泼',
    emoji: '✨',
    lang: 'en-US',
    sampleText: 'Awesome! You caught a shiny star on Purr Island!',
  },
  {
    id: 'en-GB-SoniaNeural',
    name: 'Sonia',
    tag: '甜美英音',
    desc: '优雅标准英伦发音，柔和悦耳',
    emoji: '🇬🇧',
    lang: 'en-US',
    sampleText: 'Hello there! Shall we explore the sunny island together?',
  },
];

const ALLOWED_VOICES = new Set(NEURAL_VOICE_CATALOG.map((v) => v.id));

export const DEFAULT_NEURAL_VOICE_ZH = 'zh-CN-XiaoyiNeural';
export const DEFAULT_NEURAL_VOICE_EN = 'en-US-AnaNeural';

// Small in-memory LRU cache so repeated prompts play with 0ms latency.
const MAX_CACHE_ITEMS = 120;
const audioCache = new Map<string, Buffer>();

function getCached(key: string): Buffer | null {
  const hit = audioCache.get(key);
  if (!hit) return null;
  audioCache.delete(key);
  audioCache.set(key, hit);
  return hit;
}

function setCached(key: string, buf: Buffer): void {
  if (audioCache.has(key)) audioCache.delete(key);
  audioCache.set(key, buf);
  if (audioCache.size > MAX_CACHE_ITEMS) {
    const oldest = audioCache.keys().next().value;
    if (oldest) audioCache.delete(oldest);
  }
}

function rateToEdgeString(rate: number): string {
  const clamped = Math.min(1.3, Math.max(0.65, Number.isFinite(rate) ? rate : 0.95));
  const pct = Math.round((clamped - 1) * 100);
  return pct >= 0 ? `+${pct}%` : `${pct}%`;
}

export async function synthesizeNeuralSpeech(params: {
  text: string;
  lang: 'zh-CN' | 'en-US';
  voice?: string;
  rate?: number;
}): Promise<Buffer> {
  const text = params.text.trim().slice(0, 400);
  const defaultVoice = params.lang === 'en-US' ? DEFAULT_NEURAL_VOICE_EN : DEFAULT_NEURAL_VOICE_ZH;
  const voice = params.voice && ALLOWED_VOICES.has(params.voice) ? params.voice : defaultVoice;
  const rateStr = rateToEdgeString(params.rate ?? 0.95);

  const cacheKey = `${voice}|${rateStr}|${text}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text, { rate: rateStr });
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Neural TTS timeout')), 12_000);
      audioStream.on('data', (chunk: Buffer | Uint8Array) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('end', () => {
        clearTimeout(timer);
        resolve();
      });
      audioStream.on('error', (err: Error) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    const buffer = Buffer.concat(chunks);
    if (buffer.length > 0) setCached(cacheKey, buffer);
    return buffer;
  } finally {
    try {
      tts.close();
    } catch {
      /* ignore close errors */
    }
  }
}
