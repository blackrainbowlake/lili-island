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
import '../../styles/fishDefense.css';

export interface FishDefenseGameProps {
  subject: Subject;
  pet: PetState;
  progress?: SubjectDailyProgress;
  sound: SoundEngine;
  onClose: () => void;
  onBackToHub: () => void;
  onAnswered: (result: AnswerSubmitResponse) => void;
  onPetUpdate: (pet: PetState) => void;
}

const TOTAL_WAVES = 5;
const MAX_HEARTS = 5;

const SUBJECT_LABELS: Record<Subject, string> = {
  math: '🔢 数学',
  chinese: '📖 语文',
  english: '🔤 英语',
};

interface ActiveRaider {
  id: number;
  lane: 0 | 1 | 2;
  emoji: string;
  name: string;
  xPercent: number; // 90 -> 14
  speed: number; // % per second
  isBoss: boolean;
  blasted: boolean;
}

export const FishDefenseGame: React.FC<FishDefenseGameProps> = ({
  subject,
  pet,
  progress,
  sound,
  onClose,
  onBackToHub,
  onAnswered,
  onPetUpdate,
}) => {
  const [wave, setWave] = useState(0);
  const [hearts, setHearts] = useState(MAX_HEARTS);
  const [raider, setRaider] = useState<ActiveRaider | null>(null);
  const [cannonLane, setCannonLane] = useState<number | null>(null);
  const [manualPaused, setManualPaused] = useState(false);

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

  const mountedRef = useRef(true);
  const reqIdRef = useRef(0);
  const raiderIdRef = useRef(1);
  const burstIdRef = useRef(0);

  const pace = useMemo(() => (question ? classifyQuestionPace(question) : 'medium'), [question]);
  const paceMeta = useMemo(() => getPaceMeta(pace), [pace]);
  const spellingWord = useMemo(() => (question ? extractSpellingWord(question) : null), [question]);
  const activeCompanion = getCompanionInfo(pet.activeCompanion);

  // Automatic time-freeze shield for 5-star deep-thinking questions!
  const autoFrozen = Boolean(question && pace === 'think');
  const isTimeFrozen = autoFrozen || manualPaused || loading || submitting || Boolean(chestReward) || hearts <= 0;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sound.stopSpeaking();
    };
  }, [sound]);

  const spawnRaiderForQuestion = useCallback(
    (q: QuestionItem) => {
      const qPace = classifyQuestionPace(q);
      const isBoss = qPace === 'think';
      const lane = (raiderIdRef.current % 3) as 0 | 1 | 2;
      const slowFactor = pet.activeCompanion === 'turtle_buddy' ? 0.82 : 1;
      const baseSpeed = isBoss ? 1.4 : qPace === 'fast' ? 3.1 : 2.3;
      const emoji = isBoss ? '🐢' : lane === 1 ? '🕊️' : '🦀';
      const name = isBoss ? '龟壳大螃蟹 Boss' : lane === 1 ? '调皮海鸥' : '偷鱼小螃蟹';

      setRaider({
        id: raiderIdRef.current++,
        lane,
        emoji,
        name,
        xPercent: 88,
        speed: baseSpeed * slowFactor,
        isBoss,
        blasted: false,
      });
    },
    [pet.activeCompanion],
  );

  const loadNext = useCallback(async () => {
    const token = (reqIdRef.current += 1);
    setLoading(true);
    setError(null);
    setHint(null);
    setWrongId(null);
    setAttempt(1);
    setSubmitting(false);
    setManualPaused(false);

    try {
      const res = await api.getNextQuestion(subject, 'normal');
      if (!mountedRef.current || token !== reqIdRef.current) return;
      if (res.reachedDailyLimit) {
        setReachedLimit(true);
        setQuestion(null);
        setRaider(null);
        return;
      }
      setReachedLimit(false);
      setQuestion(res.question);
      if (res.question) {
        spawnRaiderForQuestion(res.question);
        const spoken = res.question.audioText || res.question.prompt;
        window.setTimeout(() => {
          if (mountedRef.current && token === reqIdRef.current) {
            sound.speak(spoken, res.question?.audioLang ?? 'zh-CN');
          }
        }, 200);
      }
    } catch (caught) {
      if (!mountedRef.current || token !== reqIdRef.current) return;
      setError(caught instanceof ApiError ? caught.message : '海滩巡逻信号暂时断了，再试一次吧～');
    } finally {
      if (mountedRef.current && token === reqIdRef.current) setLoading(false);
    }
  }, [subject, sound, spawnRaiderForQuestion]);

  useEffect(() => {
    void loadNext();
  }, [loadNext]);

  // Smooth beach march timer (paused automatically on think questions or manual pause)
  useEffect(() => {
    if (isTimeFrozen || !raider || raider.blasted) return;
    let last = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;

      setRaider((curr) => {
        if (!curr || curr.blasted) return curr;
        const nextX = curr.xPercent - curr.speed * dt;
        if (nextX <= 15) {
          // Gentle nibble: bounce raider back to 86% and lose 1 heart (never scary)
          sound.playGentleHint();
          setHearts((h) => Math.max(0, h - 1));
          return { ...curr, xPercent: 86 };
        }
        return { ...curr, xPercent: nextX };
      });

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isTimeFrozen, raider?.id, raider?.blasted, sound]);

  const fireBurst = (text: string, subtext: string | undefined, nextStreak: number, accent?: string) => {
    burstIdRef.current += 1;
    const myId = burstIdRef.current;
    setBurst({ id: myId, text, subtext, streak: nextStreak, accent });
    window.setTimeout(() => {
      if (mountedRef.current) setBurst((curr) => (curr?.id === myId ? null : curr));
    }, 1050);
  };

  const submitOption = async (optionId: string) => {
    if (!question || submitting || chestReward || hearts <= 0) return;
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
        const nextStreak = streak + 1;
        setStreak(nextStreak);
        setBestStreak((prev) => Math.max(prev, nextStreak));
        sound.stopSpeaking();
        sound.playCannonPew();
        sound.playComboNote(nextStreak);

        if (raider) {
          setCannonLane(raider.lane);
          setRaider((curr) => (curr ? { ...curr, blasted: true } : null));
          window.setTimeout(() => {
            if (mountedRef.current) setCannonLane(null);
          }, 420);
        }

        const nextWave = wave + 1;
        setWave(nextWave);

        const isRainbowUlt = nextStreak > 0 && nextStreak % 3 === 0;
        fireBurst(
          raider?.isBoss
            ? '🌈 龟壳 Boss 击飞！思考大胜利！'
            : isRainbowUlt
              ? '🐾 呼噜彩虹大招！一炮击飞！'
              : `🐾 击退成功！🪙 +${res.rewards.coins}`,
          res.explanation ? res.explanation.slice(0, 26) : undefined,
          nextStreak,
          raider?.isBoss ? '#8b5cf6' : '#0ea5e9',
        );

        if (res.eggEvent && (res.eggEvent.hatchedCompanion || res.eggEvent.bonusSnack)) {
          sound.playEggHatch();
          setEggEvent(res.eggEvent);
        }

        if (nextWave >= TOTAL_WAVES) {
          try {
            const chest = await api.claimArcadeChest({
              gameId: 'fish_defense',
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
        }, 780);
      } else {
        setAttempt((a) => a + 1);
        setStreak(0);
        setWrongId(optionId);
        setHint(res.hint ?? question.hint ?? '没关系，点“暂停想想”慢慢算也可以哦～');
        sound.playGentleHint();
        sound.speak(res.catMessage || '没关系，小狸帮你挡着，再试一次～', 'zh-CN');
        window.setTimeout(() => {
          if (mountedRef.current) setWrongId(null);
        }, 620);
      }
    } catch (caught) {
      if (!mountedRef.current) return;
      setHint(caught instanceof ApiError ? caught.message : '小炮台卡了一下，再点一次吧～');
      sound.playGentleHint();
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  const resetDefense = () => {
    sound.playClick();
    setWave(0);
    setHearts(MAX_HEARTS);
    setChestReward(null);
    setManualPaused(false);
    void loadNext();
  };

  const eggs = pet.mysteryEggs ?? 0;
  const eggProgress = pet.eggProgress ?? 0;
  const showSpeller = Boolean(spellingWord && useSpeller && question?.subject === 'english');

  return (
    <div className="arcade-shell defense-shell">
      <header className="arcade-topbar">
        <div className="arcade-topbar-left">
          <button type="button" className="arcade-btn" onClick={onBackToHub}>
            ← 游乐场
          </button>
          <button type="button" className="arcade-btn" onClick={onClose}>
            🏝️ 回小岛
          </button>
          <span className="arcade-stat-chip">🦀 保卫小鱼干 · {SUBJECT_LABELS[subject]}</span>
        </div>

        <div className="arcade-topbar-right">
          {activeCompanion && (
            <span className="arcade-stat-chip" title={activeCompanion.perk}>
              {activeCompanion.emoji} {activeCompanion.name}
            </span>
          )}
          <span className="arcade-stat-chip">
            {'❤️'.repeat(hearts)}
            {'🤍'.repeat(Math.max(0, MAX_HEARTS - hearts))}
          </span>
          <span className="arcade-stat-chip">
            波次 {Math.min(wave, TOTAL_WAVES)}/{TOTAL_WAVES}
          </span>
          <span className="arcade-stat-chip">🪙 {pet.coins}</span>
          <span className="arcade-stat-chip">
            🥚 {eggs} ({eggProgress}/5)
          </span>
        </div>
      </header>

      {/* 3-Lane Beach Defense Field */}
      <section className={`defense-field ${autoFrozen || manualPaused ? 'frozen' : ''}`}>
        {(autoFrozen || manualPaused) && (
          <div className="freeze-banner">
            {autoFrozen
              ? '⏸️ 小狸思考护盾已自动开启：五星难题不催促，慢慢想！'
              : '⏸️ 时间已暂停，想好答案随时点击哦～'}
          </div>
        )}

        {[0, 1, 2].map((laneIdx) => {
          const hasRaider = raider && raider.lane === laneIdx;
          const firing = cannonLane === laneIdx;
          return (
            <div key={laneIdx} className="defense-lane">
              <div className="lane-guard">
                {laneIdx === 1 ? (
                  <img src="/images/cat_portrait.jpg" alt="小狸守卫" className="guard-cat-img" />
                ) : (
                  <span className="guard-basket">🧺🐟</span>
                )}
              </div>

              <div className="lane-track">
                {firing && <span className="paw-shot">🐾🫧</span>}
                {hasRaider && raider && (
                  <div
                    className={`raider-unit ${raider.isBoss ? 'boss' : ''} ${
                      raider.blasted ? 'blasted' : ''
                    }`}
                    style={{ left: `${raider.xPercent}%` }}
                  >
                    <span className="raider-emoji">
                      {raider.isBoss ? '👑🐢' : raider.emoji}
                    </span>
                    <span className="raider-name">{raider.name}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* Question Panel */}
      <main className="lilypad-question-area">
        {chestReward ? (
          <div className="lilypad-victory-card">
            <div className="victory-chest-emoji">🏆🐟✨</div>
            <h2>成功守住全部小鱼干啦！</h2>
            <p>{chestReward.message}</p>
            <div className="victory-rewards">
              <span>🪙 +{chestReward.coins} 金币</span>
              <span>❤️ +{chestReward.intimacy} 亲密度</span>
              <span>🥚 +{chestReward.eggsAwarded} 神秘蛋</span>
            </div>
            <div className="victory-actions">
              <button type="button" className="arcade-btn primary" onClick={resetDefense}>
                🦀 再守一波海滩
              </button>
              <button type="button" className="arcade-btn" onClick={onBackToHub}>
                🎪 换个小游戏玩
              </button>
            </div>
          </div>
        ) : hearts <= 0 ? (
          <div className="lilypad-victory-card">
            <div className="victory-chest-emoji">🐱🐟</div>
            <h2>小螃蟹偷偷叼走了一点小鱼干～</h2>
            <p>没关系！小狸已经补充好满格爱心，我们再来把它们赶跑吧！</p>
            <button type="button" className="arcade-btn primary" onClick={resetDefense}>
              ❤️ 补满爱心再来一次
            </button>
          </div>
        ) : loading ? (
          <div className="lilypad-status-card">小狸正在海滩放哨…</div>
        ) : reachedLimit ? (
          <div className="lilypad-status-card">
            <h3>今日答题目标已完成 🎉</h3>
            <p>海滩今天非常安全！明天再来和小狸一起守卫小鱼干吧～</p>
            <button type="button" className="arcade-btn primary" onClick={onClose}>
              回小岛
            </button>
          </div>
        ) : error || !question ? (
          <div className="lilypad-status-card">
            <p>{error ?? '暂时没有更多题目啦'}</p>
            <button type="button" className="arcade-btn primary" onClick={() => void loadNext()}>
              再试一次
            </button>
          </div>
        ) : (
          <div className={`lilypad-qcard ${pace === 'think' ? 'think-card' : ''}`}>
            <div className="lilypad-qcard-top">
              <span className="arcade-pace-pill" style={{ background: paceMeta.color }}>
                {paceMeta.emoji} {paceMeta.label}
                {pace === 'think' ? ' · 护盾已冻结时间' : ''}
              </span>
              <span className="lilypad-ktag">{question.knowledgeTag}</span>
              <div className="lilypad-qtools">
                {!autoFrozen && (
                  <button
                    type="button"
                    className="arcade-btn soft"
                    onClick={() => {
                      sound.playClick();
                      setManualPaused((p) => !p);
                    }}
                  >
                    {manualPaused ? '▶️ 继续行进' : '⏸️ 暂停想想'}
                  </button>
                )}
                {spellingWord && (
                  <button
                    type="button"
                    className="arcade-btn soft"
                    onClick={() => {
                      sound.playClick();
                      setUseSpeller((v) => !v);
                    }}
                  >
                    {useSpeller ? '切选择题' : '🫧 泡泡拼词'}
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
