import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AnswerSubmitResponse,
  ArcadeChestResponse,
  EggHatchEvent,
  PetState,
  QuestionItem,
  Subject,
  SubjectDailyProgress,
} from '../../../../shared/types';
import {
  classifyQuestionPace,
  extractSpellingWord,
  getCompanionInfo,
  getPaceMeta,
} from '../../../../shared/questionPace';
import { api, ApiError } from '../../api';
import type { SoundEngine } from '../../audio/soundEngine';
import { VisualAidCard } from '../game/VisualAidCard';
import { EnglishBubbleSpeller } from '../game/EnglishBubbleSpeller';
import { JuiceFeedbackOverlay } from '../game/JuiceFeedbackOverlay';
import type { JuiceBurst } from '../game/JuiceFeedbackOverlay';
import '../../styles/lilypadBridge.css';

export interface LilypadBridgeGameProps {
  subject: Subject;
  pet: PetState;
  progress?: SubjectDailyProgress;
  sound: SoundEngine;
  onClose: () => void;
  onBackToHub: () => void;
  onAnswered: (result: AnswerSubmitResponse) => void;
  onPetUpdate: (pet: PetState) => void;
}

const TARGET_STEPS = 5;

const SUBJECT_LABELS: Record<Subject, string> = {
  math: '🔢 数学',
  chinese: '📖 语文',
  english: '🔤 英语',
};

export const LilypadBridgeGame: React.FC<LilypadBridgeGameProps> = ({
  subject,
  pet,
  progress,
  sound,
  onClose,
  onBackToHub,
  onAnswered,
  onPetUpdate,
}) => {
  const [step, setStep] = useState(0);
  const [goldenSteps, setGoldenSteps] = useState<number[]>([]);
  const [question, setQuestion] = useState<QuestionItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [reachedLimit, setReachedLimit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [wrongId, setWrongId] = useState<string | null>(null);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [useSpeller, setUseSpeller] = useState(true);
  const [burst, setBurst] = useState<JuiceBurst | null>(null);
  const [eggEvent, setEggEvent] = useState<EggHatchEvent | null>(null);
  const [chestReward, setChestReward] = useState<ArcadeChestResponse | null>(null);
  const [hopping, setHopping] = useState(false);

  const mountedRef = useRef(true);
  const reqIdRef = useRef(0);
  const burstIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sound.stopSpeaking();
    };
  }, [sound]);

  const loadNext = useCallback(async () => {
    const token = (reqIdRef.current += 1);
    setLoading(true);
    setError(null);
    setHint(null);
    setWrongId(null);
    setAttempt(1);
    setSubmitting(false);

    try {
      const res = await api.getNextQuestion(subject, 'normal');
      if (!mountedRef.current || token !== reqIdRef.current) return;
      if (res.reachedDailyLimit) {
        setReachedLimit(true);
        setQuestion(null);
        return;
      }
      setReachedLimit(false);
      setQuestion(res.question);
      if (res.question) {
        const spoken = res.question.audioText || res.question.prompt;
        window.setTimeout(() => {
          if (mountedRef.current && token === reqIdRef.current) {
            sound.speak(spoken, res.question?.audioLang ?? 'zh-CN');
          }
        }, 220);
      }
    } catch (caught) {
      if (!mountedRef.current || token !== reqIdRef.current) return;
      setError(caught instanceof ApiError ? caught.message : '小荷叶暂时迷路了，再试一次吧～');
    } finally {
      if (mountedRef.current && token === reqIdRef.current) setLoading(false);
    }
  }, [subject, sound]);

  useEffect(() => {
    void loadNext();
  }, [loadNext]);

  const pace = useMemo(
    () => (question ? classifyQuestionPace(question) : 'medium'),
    [question],
  );
  const paceMeta = useMemo(() => getPaceMeta(pace), [pace]);
  const spellingWord = useMemo(
    () => (question ? extractSpellingWord(question) : null),
    [question],
  );
  const activeCompanion = getCompanionInfo(pet.activeCompanion);

  const fireBurst = (text: string, subtext: string | undefined, nextStreak: number, accent?: string) => {
    burstIdRef.current += 1;
    setBurst({ id: burstIdRef.current, text, subtext, streak: nextStreak, accent });
    window.setTimeout(() => {
      if (mountedRef.current) setBurst((curr) => (curr?.id === burstIdRef.current ? null : curr));
    }, 1000);
  };

  const handleCorrectFlow = async (res: AnswerSubmitResponse) => {
    const nextStreak = streak + 1;
    setStreak(nextStreak);
    setBestStreak((prev) => Math.max(prev, nextStreak));

    sound.stopSpeaking();
    sound.playComboNote(nextStreak);
    sound.playLilypadBounce();

    const stepGain = pace === 'think' ? 2 : 1;
    const nextStep = Math.min(TARGET_STEPS, step + stepGain);
    setHopping(true);
    if (pace === 'think') {
      setGoldenSteps((prev) => Array.from(new Set([...prev, step + 1, nextStep])));
    }
    setStep(nextStep);
    window.setTimeout(() => {
      if (mountedRef.current) setHopping(false);
    }, 520);

    fireBurst(
      pace === 'think' ? '✨ 金色荷花超级跳 +2 步!' : `🪙 +${res.rewards.coins} 金币`,
      res.explanation ? res.explanation.slice(0, 26) : undefined,
      nextStreak,
      pace === 'think' ? '#f59e0b' : '#22c55e',
    );

    if (res.eggEvent && (res.eggEvent.hatchedCompanion || res.eggEvent.bonusSnack)) {
      sound.playEggHatch();
      setEggEvent(res.eggEvent);
    }

    if (nextStep >= TARGET_STEPS) {
      try {
        const chest = await api.claimArcadeChest({
          gameId: 'lilypad_bridge',
          subject,
          perfectStreak: Math.max(bestStreak, nextStreak),
        });
        if (!mountedRef.current) return;
        onPetUpdate(chest.pet);
        sound.playChestOpen();
        sound.speak(chest.message, 'zh-CN');
        setChestReward(chest);
      } catch {
        /* ignore chest error */
      }
      return;
    }

    window.setTimeout(() => {
      if (mountedRef.current) void loadNext();
    }, 880);
  };

  const submitOption = async (optionId: string) => {
    if (!question || submitting || chestReward) return;
    setSubmitting(true);
    setHint(null);

    try {
      const res = await api.submitAnswer({
        questionId: question.id,
        selectedOptionId: optionId,
        attemptNumber: attempt,
        isReviewMistake: false,
      });
      if (!mountedRef.current) return;
      onAnswered(res);

      if (res.correct) {
        await handleCorrectFlow(res);
      } else {
        setAttempt((a) => a + 1);
        setStreak(0);
        setWrongId(optionId);
        setHint(res.hint ?? question.hint ?? '没关系，再仔细看看线索哦～');
        sound.playGentleHint();
        sound.speak(res.catMessage || '没关系，小狸陪你慢慢想～', 'zh-CN');
        window.setTimeout(() => {
          if (mountedRef.current) setWrongId(null);
        }, 650);
      }
    } catch (caught) {
      if (!mountedRef.current) return;
      setHint(caught instanceof ApiError ? caught.message : '网络打了个盹，再点一次吧～');
      sound.playGentleHint();
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  const resetRound = () => {
    sound.playClick();
    setStep(0);
    setGoldenSteps([]);
    setChestReward(null);
    void loadNext();
  };

  const eggs = pet.mysteryEggs ?? 0;
  const eggProgress = pet.eggProgress ?? 0;
  const showSpeller = Boolean(spellingWord && useSpeller && question?.subject === 'english');

  return (
    <div className="arcade-shell lilypad-shell">
      <header className="arcade-topbar">
        <div className="arcade-topbar-left">
          <button type="button" className="arcade-btn" onClick={onBackToHub}>
            ← 游乐场
          </button>
          <button type="button" className="arcade-btn" onClick={onClose}>
            🏝️ 回小岛
          </button>
          <span className="arcade-stat-chip">🪷 搭荷叶桥 · {SUBJECT_LABELS[subject]}</span>
        </div>

        <div className="arcade-topbar-right">
          {activeCompanion && (
            <span className="arcade-stat-chip" title={activeCompanion.perk}>
              {activeCompanion.emoji} {activeCompanion.name}
            </span>
          )}
          <span className="arcade-stat-chip">🪙 {pet.coins}</span>
          <span className="arcade-stat-chip">
            🥚 {eggs} ({eggProgress}/5)
          </span>
          {streak >= 2 && <span className="arcade-stat-chip">🔥 {streak}连击</span>}
          {progress && (
            <span className="arcade-stat-chip">
              今日 {progress.completedToday}/{progress.limit}
            </span>
          )}
        </div>
      </header>

      {/* River & Lilypad Bridge Stage */}
      <section className="lilypad-river-stage" aria-label="荷叶桥进度">
        <div className="river-bank left-bank">
          <div className={`cat-hopper ${hopping ? 'hop' : ''}`} style={{ opacity: step === 0 ? 1 : 0.25 }}>
            <img src="/images/cat_portrait.jpg" alt="小狸" />
            <span>出发点</span>
          </div>
        </div>

        <div className="river-stones">
          {Array.from({ length: TARGET_STEPS }).map((_, idx) => {
            const num = idx + 1;
            const built = step >= num;
            const isCurrent = step === num;
            const isGolden = goldenSteps.includes(num);
            return (
              <div
                key={num}
                className={`lily-slot ${built ? 'built' : ''} ${isGolden ? 'golden' : ''} ${
                  isCurrent ? 'current' : ''
                }`}
              >
                <div className="lily-pad">{built ? (isGolden ? '🌼' : '🪷') : '💧'}</div>
                <span className="lily-num">第 {num} 步</span>
                {isCurrent && (
                  <div className={`cat-hopper on-pad ${hopping ? 'hop' : ''}`}>
                    <img src="/images/cat_portrait.jpg" alt="小狸" />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="river-bank right-bank">
          <div className={`chest-beacon ${step >= TARGET_STEPS ? 'opened' : ''}`}>
            <span className="chest-icon">{step >= TARGET_STEPS ? '👑' : '🎁'}</span>
            <span>{step >= TARGET_STEPS ? '宝箱已开！' : '大宝箱'}</span>
          </div>
        </div>
      </section>

      {/* Question Panel */}
      <main className="lilypad-question-area">
        {chestReward ? (
          <div className="lilypad-victory-card">
            <div className="victory-chest-emoji">🎁✨</div>
            <h2>小狸成功过河开大宝箱啦！</h2>
            <p>{chestReward.message}</p>
            <div className="victory-rewards">
              <span>🪙 +{chestReward.coins} 金币</span>
              <span>❤️ +{chestReward.intimacy} 亲密度</span>
              <span>🥚 +{chestReward.eggsAwarded} 神秘蛋</span>
            </div>
            <div className="victory-actions">
              <button type="button" className="arcade-btn primary" onClick={resetRound}>
                🪷 再搭一座新桥
              </button>
              <button type="button" className="arcade-btn" onClick={onBackToHub}>
                🎪 换个小游戏玩
              </button>
            </div>
          </div>
        ) : loading ? (
          <div className="lilypad-status-card">小狸正在河边找荷叶题目…</div>
        ) : reachedLimit ? (
          <div className="lilypad-status-card">
            <h3>今天的练习目标完成啦！🎉</h3>
            <p>保护眼睛最重要，明天再来帮小狸搭桥吧，或者让家长在后台调高每日上限～</p>
            <button type="button" className="arcade-btn primary" onClick={onClose}>
              回小岛陪小狸玩
            </button>
          </div>
        ) : error || !question ? (
          <div className="lilypad-status-card">
            <p>{error ?? '暂时没有更多题目啦～'}</p>
            <button type="button" className="arcade-btn primary" onClick={() => void loadNext()}>
              再试一次
            </button>
          </div>
        ) : (
          <div className={`lilypad-qcard ${pace === 'think' ? 'think-card' : ''}`}>
            <div className="lilypad-qcard-top">
              <span className="arcade-pace-pill" style={{ background: paceMeta.color }}>
                {paceMeta.emoji} {paceMeta.label}
                {pace === 'think' ? ' · 答对跨 2 步！' : ''}
              </span>
              <span className="lilypad-ktag">{question.knowledgeTag}</span>
              <div className="lilypad-qtools">
                {spellingWord && (
                  <button
                    type="button"
                    className="arcade-btn soft"
                    onClick={() => {
                      sound.playClick();
                      setUseSpeller((v) => !v);
                    }}
                  >
                    {useSpeller ? '切到选择题' : '🫧 切到泡泡拼词'}
                  </button>
                )}
                <button
                  type="button"
                  className="arcade-btn soft"
                  onClick={() =>
                    sound.speak(question.audioText || question.prompt, question.audioLang)
                  }
                >
                  🔊 读题
                </button>
              </div>
            </div>

            <h3 className="lilypad-prompt">{question.prompt}</h3>

            {question.visualCue && (
              <div className="lilypad-visual-wrap">
                <VisualAidCard cue={question.visualCue} />
              </div>
            )}

            {showSpeller && spellingWord ? (
              <EnglishBubbleSpeller
                word={spellingWord}
                hintEmoji={question.options.find((o) => o.id === question.answer)?.emoji}
                hintLabel={question.options.find((o) => o.id === question.answer)?.label}
                sound={sound}
                disabled={submitting}
                highlightNext={pet.activeCompanion === 'seagull_buddy'}
                onComplete={() => void submitOption(question.answer)}
              />
            ) : (
              <div className="lilypad-options">
                {question.options.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={submitting}
                    className={`lilypad-opt-btn ${wrongId === opt.id ? 'wrong' : ''}`}
                    onClick={() => void submitOption(opt.id)}
                  >
                    {opt.emoji && <span className="opt-emoji">{opt.emoji}</span>}
                    <span className="opt-label">{opt.label}</span>
                    {opt.sublabel && <small className="opt-sub">{opt.sublabel}</small>}
                  </button>
                ))}
              </div>
            )}

            {hint && <div className="lilypad-hint-box">💡 小狸提示：{hint}</div>}
          </div>
        )}
      </main>

      <JuiceFeedbackOverlay
        burst={burst}
        eggEvent={eggEvent}
        onDismissEgg={() => setEggEvent(null)}
      />
    </div>
  );
};
