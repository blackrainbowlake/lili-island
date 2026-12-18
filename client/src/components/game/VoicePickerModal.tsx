import React, { useEffect, useState } from 'react';
import { Check, Sparkles, Volume2, X } from 'lucide-react';
import { api } from '../../api';
import type { NeuralVoiceOption } from '../../api';
import { soundEngine } from '../../audio/soundEngine';

export interface VoicePickerModalProps {
  onClose: () => void;
  onVoiceChanged?: (message: string) => void;
}

const FALLBACK_VOICES: NeuralVoiceOption[] = [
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

export const VoicePickerModal: React.FC<VoicePickerModalProps> = ({
  onClose,
  onVoiceChanged,
}) => {
  const [voices, setVoices] = useState<NeuralVoiceOption[]>(FALLBACK_VOICES);
  const [tab, setTab] = useState<'zh-CN' | 'en-US'>('zh-CN');
  const [selectedZh, setSelectedZh] = useState(() => soundEngine.getSettings().neuralVoiceZh);
  const [selectedEn, setSelectedEn] = useState(() => soundEngine.getSettings().neuralVoiceEn);
  const [rate, setRate] = useState(() => soundEngine.getSettings().ttsRate);
  const [playingId, setPlayingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getNeuralVoices()
      .then((res) => {
        if (active && res.voices?.length) setVoices(res.voices);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const visibleVoices = voices.filter((v) => v.lang === tab);
  const activeVoiceId = tab === 'zh-CN' ? selectedZh : selectedEn;

  const handleSelectAndPreview = (voice: NeuralVoiceOption) => {
    soundEngine.unlock();
    soundEngine.playClick();
    if (voice.lang === 'zh-CN') {
      setSelectedZh(voice.id);
      soundEngine.setNeuralVoice('zh-CN', voice.id);
    } else {
      setSelectedEn(voice.id);
      soundEngine.setNeuralVoice('en-US', voice.id);
    }
    setPlayingId(voice.id);
    soundEngine.previewNeuralVoice(voice.id, voice.lang, voice.sampleText, rate);
    onVoiceChanged?.(`已切换为「${voice.name} · ${voice.tag}」自然语音`);
    window.setTimeout(() => {
      setPlayingId((cur) => (cur === voice.id ? null : cur));
    }, 1800);
  };

  const handleRateChange = (nextRate: number) => {
    setRate(nextRate);
    soundEngine.configure({ ttsRate: nextRate });
  };

  return (
    <div className="vp-backdrop" role="dialog" aria-modal="true" aria-label="挑选呼噜岛伴学声音">
      <div className="vp-modal">
        <div className="vp-head">
          <div>
            <h2 className="vp-title">
              <Sparkles size={18} /> 挑选小狸伴学声音
            </h2>
            <p className="vp-sub">真人感神经网络语音（免费免配置），点击任意音色即可立即试听并切换</p>
          </div>
          <button type="button" className="vp-close" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="vp-controls">
          <div className="vp-tabs">
            <button
              type="button"
              className={`vp-tab ${tab === 'zh-CN' ? 'active' : ''}`}
              onClick={() => setTab('zh-CN')}
            >
              🇨🇳 中文音色（6 款）
            </button>
            <button
              type="button"
              className={`vp-tab ${tab === 'en-US' ? 'active' : ''}`}
              onClick={() => setTab('en-US')}
            >
              🇬🇧 英文音色（4 款）
            </button>
          </div>

          <div className="vp-rate">
            <span>语速</span>
            {[0.85, 0.95, 1.05].map((r) => (
              <button
                key={r}
                type="button"
                className={`vp-rate-chip ${Math.abs(rate - r) < 0.04 ? 'active' : ''}`}
                onClick={() => handleRateChange(r)}
              >
                {r === 0.85 ? '慢一点' : r === 0.95 ? '自然' : '轻快'}
              </button>
            ))}
          </div>
        </div>

        <div className="vp-grid">
          {visibleVoices.map((voice) => {
            const isSelected = voice.id === activeVoiceId;
            const isPlaying = voice.id === playingId;
            return (
              <button
                key={voice.id}
                type="button"
                className={`vp-card ${isSelected ? 'selected' : ''}`}
                onClick={() => handleSelectAndPreview(voice)}
              >
                <div className="vp-card-top">
                  <span className="vp-emoji" aria-hidden="true">
                    {voice.emoji}
                  </span>
                  <div className="vp-card-title-wrap">
                    <span className="vp-name">{voice.name}</span>
                    <span className="vp-tag">{voice.tag}</span>
                  </div>
                  <span className={`vp-badge ${isSelected ? 'selected' : ''}`}>
                    {isPlaying ? (
                      <Volume2 size={14} />
                    ) : isSelected ? (
                      <Check size={14} strokeWidth={3} />
                    ) : (
                      <Volume2 size={14} />
                    )}
                    <span>{isPlaying ? '试听中' : isSelected ? '使用中' : '试听'}</span>
                  </span>
                </div>
                <p className="vp-desc">{voice.desc}</p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default VoicePickerModal;
