import type { TtsMode } from '../../../shared/types';
import { api } from '../api';

/**
 * Dual-track audio engine for 小狸的呼噜岛.
 *
 * - Speech: tries cloud TTS (`POST /api/tts/speak`) when the parent chose
 *   `ai_tts`, then falls back to the browser `speechSynthesis` voice.
 * - SFX: fully procedural Web Audio API sounds (no mp3 assets needed).
 */

export interface SoundEngineSettings {
  ttsMode: TtsMode;
  ttsRate: number;
  enabled: boolean;
  volume: number;
  preferNeural: boolean;
  neuralVoiceZh: string;
  neuralVoiceEn: string;
}

const VOICE_STORAGE_KEY = 'purr_island_neural_voices_v1';

function readStoredVoices(): { zh: string; en: string } {
  const defaults = { zh: 'zh-CN-XiaoyiNeural', en: 'en-US-AnaNeural' };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(VOICE_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as { zh?: string; en?: string };
    return {
      zh: typeof parsed.zh === 'string' && parsed.zh ? parsed.zh : defaults.zh,
      en: typeof parsed.en === 'string' && parsed.en ? parsed.en : defaults.en,
    };
  } catch {
    return defaults;
  }
}

const initialVoices = readStoredVoices();

const DEFAULT_SETTINGS: SoundEngineSettings = {
  ttsMode: 'browser',
  ttsRate: 0.94,
  enabled: true,
  volume: 0.78,
  preferNeural: true,
  neuralVoiceZh: initialVoices.zh,
  neuralVoiceEn: initialVoices.en,
};

const ZH_VOICE_HINTS = [
  'xiaoxiao',
  'xiaoyi',
  'tingting',
  'yaoyao',
  'huihui',
  'meijia',
  'mei-jia',
  'google 普通话',
  'chinese',
  '中文',
];
const EN_VOICE_HINTS = [
  'samantha',
  'aria',
  'jenny',
  'zira',
  'google us english',
  'google uk english female',
  'english',
];

type AudioContextCtor = new () => AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const candidate = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return candidate.AudioContext ?? candidate.webkitAudioContext ?? null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private settings: SoundEngineSettings = { ...DEFAULT_SETTINGS };
  private voices: SpeechSynthesisVoice[] = [];
  private currentAudio: HTMLAudioElement | null = null;
  private currentObjectUrl: string | null = null;
  private speakToken = 0;
  private unlocked = false;

  constructor() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.refreshVoices();
      window.speechSynthesis.addEventListener('voiceschanged', this.refreshVoices);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Lifecycle                                                         */
  /* ---------------------------------------------------------------- */

  configure(patch: Partial<SoundEngineSettings>): void {
    this.settings = { ...this.settings, ...patch };
    if (this.master) {
      this.master.gain.value = this.settings.enabled ? this.settings.volume : 0;
    }
    if (!this.settings.enabled) this.stopSpeaking();
  }

  getSettings(): SoundEngineSettings {
    return { ...this.settings };
  }

  isEnabled(): boolean {
    return this.settings.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.settings.enabled = enabled;
    if (this.master) this.master.gain.value = enabled ? this.settings.volume : 0;
    if (!enabled) this.stopSpeaking();
  }

  setVolume(volume: number): void {
    this.settings.volume = clamp(volume, 0, 1);
    if (this.master && this.settings.enabled) this.master.gain.value = this.settings.volume;
  }

  /** Must be called from a user gesture (pointerdown) on iOS/iPadOS. */
  unlock(): void {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return;
    if (!this.ctx) {
      try {
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.settings.enabled ? this.settings.volume : 0;
        this.master.connect(this.ctx.destination);
      } catch {
        this.ctx = null;
        this.master = null;
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    this.unlocked = true;
    // Warm the voice list (Chrome returns [] until first synthesis).
    this.refreshVoices();
  }

  private ensureContext(): AudioContext | null {
    if (!this.ctx) this.unlock();
    if (!this.ctx || !this.master) return null;
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    return this.ctx;
  }

  /* ---------------------------------------------------------------- */
  /* Procedural instruments                                            */
  /* ---------------------------------------------------------------- */

  private tone(options: {
    freq: number;
    toFreq?: number;
    duration: number;
    type?: OscillatorType;
    gain?: number;
    delay?: number;
    filterHz?: number;
    attack?: number;
  }): void {
    if (!this.settings.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;

    const {
      freq,
      toFreq,
      duration,
      type = 'sine',
      gain = 0.1,
      delay = 0,
      filterHz,
      attack = 0.015,
    } = options;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (toFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, toFreq), start + duration);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gain, start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    let head: AudioNode = osc;
    if (filterHz) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterHz;
      filter.Q.value = 0.7;
      osc.connect(filter);
      head = filter;
    }
    head.connect(env);
    env.connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }

  private noiseBurst(options: {
    duration: number;
    gain?: number;
    fromHz: number;
    toHz: number;
    type?: BiquadFilterType;
    delay?: number;
  }): void {
    if (!this.settings.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;

    const { duration, gain = 0.16, fromHz, toHz, type = 'bandpass', delay = 0 } = options;
    const start = ctx.currentTime + delay;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = 0.9;
    filter.frequency.setValueAtTime(fromHz, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, toHz), start + duration);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gain, start + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    src.start(start);
    src.stop(start + duration + 0.02);
  }

  /** Soft rumbling purr — low triangle + 23 Hz amplitude wobble. */
  playPurr(): void {
    if (!this.settings.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;

    const start = ctx.currentTime;
    const duration = 1.25;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(52, start);
    osc.frequency.linearRampToValueAtTime(45, start + duration);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = 104;

    const wobble = ctx.createOscillator();
    wobble.type = 'sine';
    wobble.frequency.value = 23;
    const wobbleDepth = ctx.createGain();
    wobbleDepth.gain.value = 0.05;

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.linearRampToValueAtTime(0.12, start + 0.18);
    amp.gain.setValueAtTime(0.12, start + duration - 0.35);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 380;
    filter.Q.value = 1.1;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.35;

    wobble.connect(wobbleDepth);
    wobbleDepth.connect(amp.gain);

    osc.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    filter.connect(amp);
    amp.connect(this.master);

    osc.start(start);
    sub.start(start);
    wobble.start(start);
    osc.stop(start + duration + 0.05);
    sub.stop(start + duration + 0.05);
    wobble.stop(start + duration + 0.05);
  }

  /** Cute rising/falling meow. */
  playMeow(): void {
    if (!this.settings.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;

    const start = ctx.currentTime;
    const duration = 0.52;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(470, start);
    osc.frequency.exponentialRampToValueAtTime(830, start + 0.14);
    osc.frequency.exponentialRampToValueAtTime(610, start + 0.3);
    osc.frequency.exponentialRampToValueAtTime(360, start + duration);

    const vibrato = ctx.createOscillator();
    vibrato.type = 'sine';
    vibrato.frequency.value = 7;
    const vibratoDepth = ctx.createGain();
    vibratoDepth.gain.value = 10;
    vibrato.connect(vibratoDepth);
    vibratoDepth.connect(osc.frequency);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2100;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(0.085, start + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    osc.start(start);
    vibrato.start(start);
    osc.stop(start + duration + 0.05);
    vibrato.stop(start + duration + 0.05);
  }

  playSplash(): void {
    this.noiseBurst({ duration: 0.42, fromHz: 1900, toHz: 320, gain: 0.12 });
    this.tone({ freq: 340, toFreq: 170, duration: 0.24, type: 'sine', gain: 0.06 });
  }

  playCoin(): void {
    this.tone({ freq: 1318.5, duration: 0.09, type: 'sine', gain: 0.09 });
    this.tone({ freq: 1760, duration: 0.18, type: 'sine', gain: 0.075, delay: 0.08 });
    this.tone({ freq: 2637, duration: 0.1, type: 'sine', gain: 0.03, delay: 0.08 });
  }

  playSuccess(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, index) => {
      this.tone({
        freq,
        duration: 0.34,
        type: 'triangle',
        gain: 0.085,
        delay: index * 0.095,
        filterHz: 3200,
      });
    });
    this.tone({ freq: 2093, duration: 0.2, type: 'sine', gain: 0.03, delay: 0.42 });
  }

  /** Soft, non-scary "try again" cue: two warm descending notes, no buzz. */
  playGentleHint(): void {
    this.tone({ freq: 392, duration: 0.24, type: 'sine', gain: 0.06, filterHz: 1200 });
    this.tone({ freq: 329.63, duration: 0.3, type: 'sine', gain: 0.05, delay: 0.17, filterHz: 1100 });
  }

  playClick(): void {
    this.tone({ freq: 980, duration: 0.05, type: 'sine', gain: 0.045, attack: 0.005 });
  }

  playReward(): void {
    this.playSuccess();
    this.playCoin();
  }

  /** Pentatonic rising chime that scales up with consecutive correct answers. */
  playComboNote(streak: number): void {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66];
    const idx = clamp(Math.max(1, streak) - 1, 0, scale.length - 1);
    const freq = scale[idx]!;
    this.tone({ freq, duration: 0.22, type: 'triangle', gain: 0.11, filterHz: 3600 });
    this.tone({ freq: freq * 1.5, duration: 0.18, type: 'sine', gain: 0.055, delay: 0.055 });
    if (streak >= 3) {
      this.tone({ freq: freq * 2, duration: 0.24, type: 'sine', gain: 0.045, delay: 0.11 });
    }
  }

  /** Tactile bubble pop for English letter spelling tiles. */
  playBubblePop(step = 0): void {
    const base = 420 * Math.pow(1.09, clamp(step, 0, 10));
    this.tone({ freq: base, toFreq: base * 1.65, duration: 0.09, type: 'sine', gain: 0.1, attack: 0.004 });
    this.tone({ freq: base * 2, duration: 0.07, type: 'triangle', gain: 0.04, delay: 0.03 });
  }

  /** Elastic merge thump + sparkle for Snack Merge game. */
  playMergePop(tier = 1): void {
    const root = 260 + clamp(tier, 0, 7) * 55;
    this.tone({ freq: root * 0.7, toFreq: root * 1.4, duration: 0.15, type: 'triangle', gain: 0.12 });
    this.tone({ freq: root * 2, duration: 0.22, type: 'sine', gain: 0.06, delay: 0.07 });
  }

  /** Cute paw-bubble cannon shot for Fish Defense. */
  playCannonPew(): void {
    this.tone({ freq: 740, toFreq: 280, duration: 0.14, type: 'triangle', gain: 0.09, attack: 0.005 });
    this.noiseBurst({ duration: 0.08, fromHz: 2400, toHz: 900, gain: 0.06, delay: 0.02 });
  }

  /** Bouncy lilypad splash for Lilypad Bridge. */
  playLilypadBounce(): void {
    this.tone({ freq: 310, toFreq: 620, duration: 0.16, type: 'sine', gain: 0.1, attack: 0.008 });
    this.noiseBurst({ duration: 0.14, fromHz: 1400, toHz: 420, gain: 0.06, delay: 0.06 });
  }

  /** Grand celebratory arpeggio when opening an arcade treasure chest. */
  playChestOpen(): void {
    const arpeggio = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
    arpeggio.forEach((freq, i) => {
      this.tone({ freq, duration: 0.36, type: 'triangle', gain: 0.095, delay: i * 0.075, filterHz: 4200 });
    });
  }

  /** Egg crackle + magical hatch fanfare. */
  playEggHatch(): void {
    this.noiseBurst({ duration: 0.1, fromHz: 3200, toHz: 1100, gain: 0.08 });
    this.noiseBurst({ duration: 0.12, fromHz: 2800, toHz: 900, gain: 0.08, delay: 0.14 });
    [587.33, 739.99, 880, 1174.66].forEach((freq, i) => {
      this.tone({ freq, duration: 0.38, type: 'sine', gain: 0.09, delay: 0.28 + i * 0.085 });
    });
  }

  /* ---------------------------------------------------------------- */
  /* Speech                                                            */
  /* ---------------------------------------------------------------- */

  setNeuralVoice(lang: 'zh-CN' | 'en-US', voiceId: string): void {
    if (lang === 'en-US') {
      this.settings.neuralVoiceEn = voiceId;
    } else {
      this.settings.neuralVoiceZh = voiceId;
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          VOICE_STORAGE_KEY,
          JSON.stringify({ zh: this.settings.neuralVoiceZh, en: this.settings.neuralVoiceEn }),
        );
      } catch {
        /* ignore storage errors */
      }
    }
  }

  previewNeuralVoice(
    voiceId: string,
    lang: 'zh-CN' | 'en-US',
    sampleText: string,
    rateOverride?: number,
  ): void {
    const trimmed = sampleText.trim();
    if (!trimmed) return;
    const token = (this.speakToken += 1);
    this.stopPlayback();
    const rate = clamp(rateOverride ?? this.settings.ttsRate, 0.65, 1.3);
    api
      .synthesizeNeuralSpeech(trimmed, lang, voiceId, rate)
      .then((blob) => {
        if (token !== this.speakToken) return;
        if (blob) {
          this.playBlob(blob);
        } else {
          this.speakWithBrowser(trimmed, lang, rate);
        }
      })
      .catch(() => {
        if (token === this.speakToken) this.speakWithBrowser(trimmed, lang, rate);
      });
  }

  speak(text: string, lang: 'zh-CN' | 'en-US', options?: { rate?: number }): void {
    const trimmed = text.trim();
    if (!trimmed || !this.settings.enabled) return;

    const token = (this.speakToken += 1);
    this.stopPlayback();

    const rate = clamp(options?.rate ?? this.settings.ttsRate, 0.65, 1.3);
    const neuralVoice =
      lang === 'en-US' ? this.settings.neuralVoiceEn : this.settings.neuralVoiceZh;

    const tryNeuralOrBrowser = () => {
      if (!this.settings.preferNeural) {
        this.speakWithBrowser(trimmed, lang, rate);
        return;
      }
      api
        .synthesizeNeuralSpeech(trimmed, lang, neuralVoice, rate)
        .then((blob) => {
          if (token !== this.speakToken) return;
          if (blob) {
            this.playBlob(blob);
          } else {
            this.speakWithBrowser(trimmed, lang, rate);
          }
        })
        .catch(() => {
          if (token === this.speakToken) this.speakWithBrowser(trimmed, lang, rate);
        });
    };

    if (this.settings.ttsMode === 'ai_tts') {
      api
        .synthesizeSpeech(trimmed, lang)
        .then((blob) => {
          if (token !== this.speakToken) return;
          if (blob) {
            this.playBlob(blob);
          } else {
            tryNeuralOrBrowser();
          }
        })
        .catch(() => {
          if (token === this.speakToken) tryNeuralOrBrowser();
        });
      return;
    }

    tryNeuralOrBrowser();
  }

  stopSpeaking(): void {
    this.speakToken += 1;
    this.stopPlayback();
  }

  destroy(): void {
    this.stopSpeaking();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.removeEventListener('voiceschanged', this.refreshVoices);
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
      this.master = null;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Internals                                                         */
  /* ---------------------------------------------------------------- */

  private refreshVoices = (): void => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    this.voices = window.speechSynthesis.getVoices();
  };

  private pickVoice(lang: 'zh-CN' | 'en-US'): SpeechSynthesisVoice | null {
    if (!this.voices.length) this.refreshVoices();
    if (!this.voices.length) return null;

    const prefix = lang.toLowerCase().slice(0, 2);
    const hints = prefix === 'zh' ? ZH_VOICE_HINTS : EN_VOICE_HINTS;
    const matching = this.voices.filter((voice) => voice.lang.toLowerCase().startsWith(prefix));
    if (!matching.length) return null;

    for (const hint of hints) {
      const found = matching.find((voice) => voice.name.toLowerCase().includes(hint));
      if (found) return found;
    }
    return matching.find((voice) => voice.localService) ?? matching[0];
  }

  private speakWithBrowser(text: string, lang: 'zh-CN' | 'en-US', rateOverride?: number): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = clamp(rateOverride ?? this.settings.ttsRate, 0.5, 1.5);
    utterance.pitch = lang === 'zh-CN' ? 1.08 : 1.0;
    utterance.volume = clamp(this.settings.volume, 0, 1);

    const voice = this.pickVoice(lang);
    if (voice) utterance.voice = voice;

    // Safari occasionally drops the first utterance after cancel().
    window.setTimeout(() => {
      try {
        synth.speak(utterance);
      } catch {
        /* speech synthesis unavailable */
      }
    }, 30);
  }

  private playBlob(blob: Blob): void {
    this.releaseAudio();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = clamp(this.settings.volume, 0, 1);
    audio.onended = () => this.releaseAudio();
    audio.onerror = () => this.releaseAudio();
    this.currentAudio = audio;
    this.currentObjectUrl = url;
    void audio.play().catch(() => {
      this.releaseAudio();
    });
  }

  private releaseAudio(): void {
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.onended = null;
      this.currentAudio.onerror = null;
      this.currentAudio = null;
    }
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }
  }

  private stopPlayback(): void {
    this.releaseAudio();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
  }
}

/** App-wide singleton — one AudioContext for the whole island. */
export const soundEngine = new SoundEngine();

export default soundEngine;
