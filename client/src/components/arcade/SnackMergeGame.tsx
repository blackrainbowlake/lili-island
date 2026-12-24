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
import '../../styles/snackMerge.css';

export interface SnackMergeGameProps {
  subject: Subject;
  pet: PetState;
  progress?: SubjectDailyProgress;
  sound: SoundEngine;
  onClose: () => void;
  onBackToHub: () => void;
  onAnswered: (result: AnswerSubmitResponse) => void;
  onPetUpdate: (pet: PetState) => void;
}

interface SnackTier {
  tier: number;
  name: string;
  emoji: string;
  radius: number;
  fill: string;
  stroke: string;
  points: number;
}

const SNACK_TIERS: SnackTier[] = [
  { tier: 0, name: '小鱼干', emoji: '🐟', radius: 20, fill: '#fef3c7', stroke: '#f59e0b', points: 10 },
  { tier: 1, name: '鲜虾仁', emoji: '🦐', radius: 26, fill: '#ffedd5', stroke: '#f97316', points: 25 },
  { tier: 2, name: '小鸡肉', emoji: '🍗', radius: 32, fill: '#fee2e2', stroke: '#ef4444', points: 50 },
  { tier: 3, name: '三文鱼', emoji: '🍣', radius: 38, fill: '#fce7f3', stroke: '#ec4899', points: 100 },
  { tier: 4, name: '羊奶瓶', emoji: '🥛', radius: 44, fill: '#e0f2fe', stroke: '#0284c7', points: 200 },
  { tier: 5, name: '豪华猫罐头', emoji: '🥫', radius: 52, fill: '#d1fae5', stroke: '#10b981', points: 400 },
  { tier: 6, name: '黄金猫皇宴', emoji: '👑', radius: 60, fill: '#fef08a', stroke: '#ca8a04', points: 800 },
];

const WIN_TIER = 5; // 豪华猫罐头
const JAR_W = 340;
const JAR_H = 420;

interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  tier: number;
  radius: number;
  isRainbow?: boolean;
}

interface PopParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

interface QueueBall {
  tier: number;
  isRainbow?: boolean;
}

const SUBJECT_LABELS: Record<Subject, string> = {
  math: '🔢 数学',
  chinese: '📖 语文',
  english: '🔤 英语',
};

export const SnackMergeGame: React.FC<SnackMergeGameProps> = ({
  subject,
  pet,
  progress,
  sound,
  onClose,
  onBackToHub,
  onAnswered,
  onPetUpdate,
}) => {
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

  const [queue, setQueue] = useState<QueueBall[]>([{ tier: 0 }, { tier: 0 }]);
  const [aimX, setAimX] = useState(JAR_W / 2);
  const [score, setScore] = useState(0);
  const [maxTier, setMaxTier] = useState(0);
  const [burst, setBurst] = useState<JuiceBurst | null>(null);
  const [eggEvent, setEggEvent] = useState<EggHatchEvent | null>(null);
  const [chestReward, setChestReward] = useState<ArcadeChestResponse | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ballsRef = useRef<Ball[]>([]);
  const particlesRef = useRef<PopParticle[]>([]);
  const nextBallIdRef = useRef(1);
  const aimXRef = useRef(JAR_W / 2);
  const queueRef = useRef<QueueBall[]>(queue);
  const chestClaimedRef = useRef(false);
  const mountedRef = useRef(true);
  const reqIdRef = useRef(0);
  const burstIdRef = useRef(0);
  const bestStreakRef = useRef(0);

  queueRef.current = queue;
  aimXRef.current = aimX;
  bestStreakRef.current = bestStreak;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sound.stopSpeaking();
    };
  }, [sound]);

  const fireBurst = useCallback(
    (text: string, subtext: string | undefined, nextStreak: number, accent?: string) => {
      burstIdRef.current += 1;
      const myId = burstIdRef.current;
      setBurst({ id: myId, text, subtext, streak: nextStreak, accent });
      window.setTimeout(() => {
        if (mountedRef.current) setBurst((curr) => (curr?.id === myId ? null : curr));
      }, 1050);
    },
    [],
  );

  const claimWinChest = useCallback(async () => {
    if (chestClaimedRef.current) return;
    chestClaimedRef.current = true;
    try {
      const chest = await api.claimArcadeChest({
        gameId: 'snack_merge',
        subject,
        score,
        perfectStreak: bestStreakRef.current,
      });
      if (!mountedRef.current) return;
      onPetUpdate(chest.pet);
      sound.playChestOpen();
      sound.speak('哇！你合成了豪华猫罐头，小狸把大宝箱送给你！', 'zh-CN');
      setChestReward(chest);
    } catch {
      chestClaimedRef.current = false;
    }
  }, [subject, score, onPetUpdate, sound]);

  /* ------------------ Lightweight 2D Circle Physics ------------------ */
  useEffect(() => {
    let rafId = 0;

    const spawnParticles = (x: number, y: number, color: string) => {
      for (let i = 0; i < 10; i += 1) {
        const angle = (Math.PI * 2 * i) / 10 + Math.random() * 0.4;
        const speed = 1.6 + Math.random() * 2.8;
        particlesRef.current.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.2,
          life: 1,
          color,
        });
      }
    };

    const stepPhysics = () => {
      const balls = ballsRef.current;
      const gravity = 0.36;
      const damping = 0.992;

      for (const b of balls) {
        b.vy += gravity;
        b.vx *= damping;
        b.vy *= damping;
        b.x += b.vx;
        b.y += b.vy;

        if (b.x - b.radius < 8) {
          b.x = 8 + b.radius;
          b.vx = Math.abs(b.vx) * 0.35;
        } else if (b.x + b.radius > JAR_W - 8) {
          b.x = JAR_W - 8 - b.radius;
          b.vx = -Math.abs(b.vx) * 0.35;
        }
        if (b.y + b.radius > JAR_H - 8) {
          b.y = JAR_H - 8 - b.radius;
          b.vy = -Math.abs(b.vy) * 0.22;
          b.vx *= 0.88;
        }
      }

      // 4 relaxation iterations for stable stacking
      const toRemove = new Set<number>();
      const toAdd: Ball[] = [];

      for (let iter = 0; iter < 4; iter += 1) {
        for (let i = 0; i < balls.length; i += 1) {
          const a = balls[i]!;
          if (toRemove.has(a.id)) continue;
          for (let j = i + 1; j < balls.length; j += 1) {
            const b = balls[j]!;
            if (toRemove.has(b.id)) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const distSq = dx * dx + dy * dy;
            const minDist = a.radius + b.radius;
            if (distSq < minDist * minDist && distSq > 0.0001) {
              const canRainbowMerge = Boolean(a.isRainbow || b.isRainbow);
              const sameTier = !a.isRainbow && !b.isRainbow && a.tier === b.tier;

              if ((sameTier || canRainbowMerge) && iter === 0) {
                const baseTier = a.isRainbow ? b.tier : b.isRainbow ? a.tier : a.tier;
                const nextTier = Math.min(SNACK_TIERS.length - 1, baseTier + 1);
                if (nextTier > baseTier || canRainbowMerge) {
                  toRemove.add(a.id);
                  toRemove.add(b.id);
                  const tierInfo = SNACK_TIERS[nextTier]!;
                  const mx = (a.x + b.x) * 0.5;
                  const my = (a.y + b.y) * 0.5;
                  toAdd.push({
                    id: nextBallIdRef.current++,
                    x: Math.min(JAR_W - 8 - tierInfo.radius, Math.max(8 + tierInfo.radius, mx)),
                    y: Math.min(JAR_H - 8 - tierInfo.radius, my),
                    vx: (a.vx + b.vx) * 0.25,
                    vy: -2.2,
                    tier: nextTier,
                    radius: tierInfo.radius,
                  });
                  spawnParticles(mx, my, tierInfo.stroke);
                  sound.playMergePop(nextTier);
                  setScore((s) => s + tierInfo.points);
                  setMaxTier((prev) => {
                    const updated = Math.max(prev, nextTier);
                    if (updated >= WIN_TIER && !chestClaimedRef.current) {
                      void claimWinChest();
                    }
                    return updated;
                  });
                  continue;
                }
              }

              const dist = Math.sqrt(distSq);
              const nx = dx / dist;
              const ny = dy / dist;
              const overlap = (minDist - dist) * 0.52;
              a.x -= nx * overlap;
              a.y -= ny * overlap;
              b.x += nx * overlap;
              b.y += ny * overlap;

              const rvx = b.vx - a.vx;
              const rvy = b.vy - a.vy;
              const velAlongNormal = rvx * nx + rvy * ny;
              if (velAlongNormal < 0) {
                const impulse = -1.15 * velAlongNormal * 0.5;
                a.vx -= impulse * nx;
                a.vy -= impulse * ny;
                b.vx += impulse * nx;
                b.vy += impulse * ny;
              }
            }
          }
        }
      }

      if (toRemove.size > 0 || toAdd.length > 0) {
        ballsRef.current = balls.filter((b) => !toRemove.has(b.id)).concat(toAdd);
      }

      // Particles
      particlesRef.current = particlesRef.current
        .map((p) => ({ ...p, x: p.x + p.vx, y: p.y + p.vy, vy: p.vy + 0.08, life: p.life - 0.035 }))
        .filter((p) => p.life > 0);
    };

    const render = () => {
      stepPhysics();
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, JAR_W, JAR_H);

        // Jar interior gradient
        const grad = ctx.createLinearGradient(0, 0, 0, JAR_H);
        grad.addColorStop(0, '#fffdf7');
        grad.addColorStop(1, '#ffefd4');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, JAR_W, JAR_H);

        // Aim guide when next ball is ready
        const nextBall = queueRef.current[0];
        if (nextBall) {
          const r = nextBall.isRainbow ? 24 : SNACK_TIERS[nextBall.tier]!.radius;
          const ax = Math.min(JAR_W - 10 - r, Math.max(10 + r, aimXRef.current));
          ctx.save();
          ctx.setLineDash([5, 5]);
          ctx.strokeStyle = 'rgba(249, 115, 22, 0.45)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(ax, 38);
          ctx.lineTo(ax, JAR_H - 12);
          ctx.stroke();
          ctx.restore();

          // Preview ball at top
          ctx.beginPath();
          ctx.arc(ax, 34, r, 0, Math.PI * 2);
          ctx.fillStyle = nextBall.isRainbow ? '#f5d0fe' : SNACK_TIERS[nextBall.tier]!.fill;
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = nextBall.isRainbow ? '#a855f7' : SNACK_TIERS[nextBall.tier]!.stroke;
          ctx.stroke();
          ctx.font = `${Math.round(r * 1.1)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(nextBall.isRainbow ? '🌈' : SNACK_TIERS[nextBall.tier]!.emoji, ax, 35);
        }

        // Draw balls
        for (const b of ballsRef.current) {
          const info = SNACK_TIERS[b.tier]!;
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
          ctx.fillStyle = b.isRainbow ? '#f5d0fe' : info.fill;
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = b.isRainbow ? '#9333ea' : info.stroke;
          ctx.stroke();

          ctx.font = `${Math.round(b.radius * 1.08)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(b.isRainbow ? '🌈' : info.emoji, b.x, b.y + 1);
        }

        // Draw particles
        for (const p of particlesRef.current) {
          ctx.globalAlpha = p.life;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [sound, claimWinChest]);

  const handleDropBall = () => {
    const nextBall = queueRef.current[0];
    if (!nextBall) {
      sound.playGentleHint();
      return;
    }
    const r = nextBall.isRainbow ? 24 : SNACK_TIERS[nextBall.tier]!.radius;
    const x = Math.min(JAR_W - 10 - r, Math.max(10 + r, aimXRef.current));
    ballsRef.current.push({
      id: nextBallIdRef.current++,
      x,
      y: 36,
      vx: (Math.random() - 0.5) * 0.6,
      vy: 1.5,
      tier: nextBall.tier,
      radius: r,
      isRainbow: nextBall.isRainbow,
    });
    sound.playBubblePop(nextBall.tier);
    setQueue((prev) => prev.slice(1));
  };

  const handleShakeJar = () => {
    sound.playClick();
    // Gentle kid-friendly helper: remove up to 2 lowest-tier balls so jar never locks up
    const sorted = [...ballsRef.current].sort((a, b) => a.tier - b.tier);
    const removeIds = new Set(sorted.slice(0, 2).map((b) => b.id));
    ballsRef.current = ballsRef.current.filter((b) => !removeIds.has(b.id));
    for (const b of ballsRef.current) {
      b.vy -= 2.5;
    }
  };

  /* ------------------------- Question Loading ------------------------ */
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
        }, 200);
      }
    } catch (caught) {
      if (!mountedRef.current || token !== reqIdRef.current) return;
      setError(caught instanceof ApiError ? caught.message : '零食罐题目走神了，再试一次吧～');
    } finally {
      if (mountedRef.current && token === reqIdRef.current) setLoading(false);
    }
  }, [subject, sound]);

  useEffect(() => {
    void loadNext();
  }, [loadNext]);

  const pace = useMemo(() => (question ? classifyQuestionPace(question) : 'medium'), [question]);
  const paceMeta = useMemo(() => getPaceMeta(pace), [pace]);
  const spellingWord = useMemo(() => (question ? extractSpellingWord(question) : null), [question]);
  const activeCompanion = getCompanionInfo(pet.activeCompanion);

  const submitOption = async (optionId: string) => {
    if (!question || submitting) return;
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
        sound.playComboNote(nextStreak);

        if (pace === 'think') {
          setQueue((prev) => [...prev, { tier: 2 }, { tier: 1, isRainbow: true }]);
          fireBurst(
            '🌈 五星大奖：大鸡腿 + 万能彩虹球！',
            '快去左边罐子丢球合成吧～',
            nextStreak,
            '#a855f7',
          );
        } else {
          const dropTier = nextStreak >= 3 ? 1 : 0;
          setQueue((prev) => [...prev, { tier: dropTier }]);
          fireBurst(
            `+${SNACK_TIERS[dropTier]!.emoji} 赚到 1 颗${SNACK_TIERS[dropTier]!.name}球！`,
            `🪙 +${res.rewards.coins} 金币`,
            nextStreak,
            '#f97316',
          );
        }

        if (res.eggEvent && (res.eggEvent.hatchedCompanion || res.eggEvent.bonusSnack)) {
          sound.playEggHatch();
          setEggEvent(res.eggEvent);
        }

        window.setTimeout(() => {
          if (mountedRef.current) void loadNext();
        }, 720);
      } else {
        setAttempt((a) => a + 1);
        setStreak(0);
        setWrongId(optionId);
        setHint(res.hint ?? question.hint ?? '没关系，再仔细看看哦～');
        sound.playGentleHint();
        sound.speak(res.catMessage || '没关系，小狸陪你慢慢想～', 'zh-CN');
        window.setTimeout(() => {
          if (mountedRef.current) setWrongId(null);
        }, 620);
      }
    } catch (caught) {
      if (!mountedRef.current) return;
      setHint(caught instanceof ApiError ? caught.message : '网络打了个盹，再点一次吧～');
      sound.playGentleHint();
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  const resetJar = () => {
    sound.playClick();
    ballsRef.current = [];
    particlesRef.current = [];
    chestClaimedRef.current = false;
    setScore(0);
    setMaxTier(0);
    setQueue([{ tier: 0 }, { tier: 0 }]);
    setChestReward(null);
  };

  const updatePointerAim = (clientX: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = (clientX - rect.left) / rect.width;
    setAimX(Math.min(JAR_W - 20, Math.max(20, ratio * JAR_W)));
  };

  const eggs = pet.mysteryEggs ?? 0;
  const eggProgress = pet.eggProgress ?? 0;
  const showSpeller = Boolean(spellingWord && useSpeller && question?.subject === 'english');

  return (
    <div className="arcade-shell merge-shell">
      <header className="arcade-topbar">
        <div className="arcade-topbar-left">
          <button type="button" className="arcade-btn" onClick={onBackToHub}>
            ← 游乐场
          </button>
          <button type="button" className="arcade-btn" onClick={onClose}>
            🏝️ 回小岛
          </button>
          <span className="arcade-stat-chip">🥫 合成大猫罐头 · {SUBJECT_LABELS[subject]}</span>
        </div>

        <div className="arcade-topbar-right">
          {activeCompanion && (
            <span className="arcade-stat-chip" title={activeCompanion.perk}>
              {activeCompanion.emoji} {activeCompanion.name}
            </span>
          )}
          <span className="arcade-stat-chip">🏆 {score} 分</span>
          <span className="arcade-stat-chip">🪙 {pet.coins}</span>
          <span className="arcade-stat-chip">
            🥚 {eggs} ({eggProgress}/5)
          </span>
          {progress && (
            <span className="arcade-stat-chip">
              今日 {progress.completedToday}/{progress.limit}
            </span>
          )}
        </div>
      </header>

      <main className="merge-layout">
        {/* Left: Physics Snack Jar */}
        <section className="merge-jar-panel">
          <div className="merge-chain-bar" aria-label="合成路线">
            {SNACK_TIERS.slice(0, 6).map((t) => (
              <span
                key={t.tier}
                className={`chain-item ${maxTier >= t.tier ? 'reached' : ''}`}
                title={t.name}
              >
                {t.emoji}
              </span>
            ))}
          </div>

          <div className="merge-canvas-wrap">
            <canvas
              ref={canvasRef}
              width={JAR_W}
              height={JAR_H}
              className="merge-canvas"
              onPointerMove={(e) => updatePointerAim(e.clientX)}
              onPointerDown={(e) => {
                updatePointerAim(e.clientX);
                handleDropBall();
              }}
            />
          </div>

          <div className="merge-jar-footer">
            <div className="merge-queue-pill">
              待丢零食球：<strong>{queue.length} 颗</strong>
              <span className="merge-queue-icons">
                {queue.slice(0, 5).map((q, i) => (
                  <span key={i}>{q.isRainbow ? '🌈' : SNACK_TIERS[q.tier]!.emoji}</span>
                ))}
              </span>
            </div>
            <button
              type="button"
              className="arcade-btn soft"
              onClick={handleShakeJar}
              title="清理 2 颗最小零食球，防止罐子太满"
            >
              🧹 整理罐子
            </button>
          </div>
          <p className="merge-tip">
            点右边答题赚零食球 → 在罐子里滑动瞄准点击落球，合成出 <strong>🥫 豪华猫罐头</strong> 开大宝箱！
          </p>
        </section>

        {/* Right: Untimed Question Panel */}
        <section className="merge-question-panel">
          {chestReward && (
            <div className="merge-chest-banner">
              <div>
                <strong>🎉 合成出豪华猫罐头啦！</strong>
                <p>{chestReward.message}</p>
              </div>
              <button type="button" className="arcade-btn primary" onClick={resetJar}>
                🥫 再合新罐头
              </button>
            </div>
          )}

          {loading ? (
            <div className="lilypad-status-card">小狸正在准备零食题目…</div>
          ) : reachedLimit ? (
            <div className="lilypad-status-card">
              <h3>今日答题目标已完成 🎉</h3>
              <p>可以把剩下的零食球全丢完，明天再来赚新球吧！</p>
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
                  {pace === 'think' ? ' · 送大球 + 🌈彩虹球！' : ' · 答对赚球'}
                </span>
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
        </section>
      </main>

      <JuiceFeedbackOverlay
        burst={burst}
        eggEvent={eggEvent}
        onDismissEgg={() => setEggEvent(null)}
      />
    </div>
  );
};
