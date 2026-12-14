import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AnswerSubmitResponse,
  PetState,
  QuestionItem,
  Subject,
  SubjectDailyProgress,
} from '../../../../shared/types';
import { api, ApiError } from '../../api';
import type { SoundEngine } from '../../audio/soundEngine';
import { VisualAidCard } from './VisualAidCard';

export type LearningMode = 'normal' | 'review';

export interface LearningModalProps {
  subject: Subject;
  mode: LearningMode;
  pet: PetState;
  progress?: SubjectDailyProgress;
  sound: SoundEngine;
  onClose: () => void;
  onAnswered: (result: AnswerSubmitResponse) => void;
  onCelebrate: () => void;
  onSwitchMode?: (mode: LearningMode) => void;
}

const ZONES: Record<
  Subject,
  {
    emoji: string;
    title: string;
    subtitle: string;
    bubble: string;
    intro: string;
    optionEmojis: string[];
  }
> = {
  math: {
    emoji: '🎣',
    title: '数学码头',
    subtitle: '钓鱼 · 开宝箱 · 凑十法',
    bubble: '小狸把小鱼竿准备好啦，一起数一数吧！',
    intro: '钓鱼的时候要仔细数哦～',
    optionEmojis: ['🐟', '🐠', '🐡'],
  },
  chinese: {
    emoji: '🌿',
    title: '识字花田',
    subtitle: '拼音 · 识字 · 古诗',
    bubble: '花田里的字宝宝睡醒啦，认认它们吧！',
    intro: '读一读，认一认，花田会长高哦～',
    optionEmojis: ['🌸', '🍃', '📖'],
  },
  english: {
    emoji: '⛵',
    title: '英语海港',
    subtitle: '自然拼读 · 单词 · 对话',
    bubble: '灯塔亮起来啦，Let’s learn English together!',
    intro: '先听一听，再选一选～',
    optionEmojis: ['⭐', '🐚', '🗺️'],
  },
};

type Phase = 'loading' | 'ready' | 'limit' | 'empty' | 'error';

export const LearningModal: React.FC<LearningModalProps> = ({
  subject,
  mode,
  pet,
  progress,
  sound,
  onClose,
  onAnswered,
  onCelebrate,
  onSwitchMode,
}) => {
  const zone = ZONES[subject];
  const [phase, setPhase] = useState<Phase>('loading');
  const [question, setQuestion] = useState<QuestionItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(1);
  const [hint, setHint] = useState<string | null>(null);
  const [wrongOptionId, setWrongOptionId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [result, setResult] = useState<AnswerSubmitResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [remaining, setRemaining] = useState(progress?.remaining ?? 0);
  const [pendingMistakes, setPendingMistakes] = useState(progress?.pendingMistakes ?? 0);

  const mountedRef = useRef(true);
  const requestRef = useRef(0);
  const wrongTimer = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (wrongTimer.current) window.clearTimeout(wrongTimer.current);
    };
  }, []);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  useEffect(() => {
    if (progress) {
      setRemaining(progress.remaining);
      setPendingMistakes(progress.pendingMistakes);
    }
  }, [progress]);

  const loadQuestion = useCallback(async () => {
    const token = (requestRef.current += 1);
    setPhase('loading');
    setQuestion(null);
    setResult(null);
    setHint(null);
    setSelectedId(null);
    setWrongOptionId(null);
    setAttempt(1);
    setSubmitting(false);
    setError(null);

    try {
      const response = await api.getNextQuestion(subject, mode);
      if (!mountedRef.current || token !== requestRef.current) return;
      setRemaining(response.remainingToday);
      if (response.reachedDailyLimit) {
        setPhase('limit');
        return;
      }
      if (!response.question) {
        setPhase('empty');
        return;
      }
      setQuestion(response.question);
      setPhase('ready');
      const spoken = response.question.audioText || response.question.prompt;
      window.setTimeout(() => {
        if (mountedRef.current && token === requestRef.current) {
          sound.speak(spoken, response.question?.audioLang ?? 'zh-CN');
        }
      }, 260);
    } catch (caught) {
      if (!mountedRef.current || token !== requestRef.current) return;
      const message =
        caught instanceof ApiError
          ? caught.message
          : '呼噜岛的题目暂时找不到，休息一下再来吧。';
      setError(message);
      setPhase('error');
    }
  }, [subject, mode, sound]);

  useEffect(() => {
    void loadQuestion();
    return () => {
      requestRef.current += 1;
      sound.stopSpeaking();
    };
  }, [loadQuestion, sound]);

  const replay = (slow = false) => {
    if (!question) return;
    const text = question.audioText || question.prompt;
    sound.speak(text, question.audioLang, slow ? { rate: 0.68 } : undefined);
  };

  const handleOption = async (optionId: string) => {
    if (!question || submitting || result) return;
    setSubmitting(true);
    setHint(null);

    try {
      const response = await api.submitAnswer({
        questionId: question.id,
        selectedOptionId: optionId,
        attemptNumber: attempt,
        isReviewMistake: mode === 'review',
      });
      if (!mountedRef.current) return;
      onAnswered(response);

      if (response.correct) {
        setResult(response);
        setSelectedId(optionId);
        setWrongOptionId(null);
        sound.stopSpeaking();
        sound.playReward();
        onCelebrate();
        setRemaining(response.dailyProgress?.[subject]?.remaining ?? remaining);
        setPendingMistakes(response.dailyProgress?.[subject]?.pendingMistakes ?? pendingMistakes);
        const cheer = [response.catMessage, response.explanation].filter(Boolean).join(' ');
        window.setTimeout(() => {
          if (mountedRef.current) sound.speak(cheer, question.audioLang === 'en-US' ? 'en-US' : 'zh-CN');
        }, 620);
      } else {
        setAttempt((value) => value + 1);
        setSelectedId(optionId);
        setWrongOptionId(optionId);
        setHint(response.hint ?? question.hint ?? '再仔细看看，小狸相信你！');
        sound.playGentleHint();
        sound.speak(response.catMessage || '没关系，我们再试一次～', 'zh-CN');
        if (wrongTimer.current) window.clearTimeout(wrongTimer.current);
        wrongTimer.current = window.setTimeout(() => {
          if (mountedRef.current) setWrongOptionId(null);
        }, 900);
        setRemaining(response.dailyProgress?.[subject]?.remaining ?? remaining);
        setPendingMistakes(response.dailyProgress?.[subject]?.pendingMistakes ?? pendingMistakes);
      }
    } catch (caught) {
      if (!mountedRef.current) return;
      setHint(
        caught instanceof ApiError
          ? caught.message
          : '小狸刚刚走神了，再点一次试试吧～',
      );
      sound.playGentleHint();
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  const liveProgress = result?.dailyProgress?.[subject] ?? progress;
  const completed = liveProgress?.completedToday ?? 0;
  const limit = liveProgress?.limit ?? 8;
  const percent = Math.min(100, Math.round((completed / Math.max(1, limit)) * 100));

  const bubbleText = result
    ? result.catMessage || '太棒啦！小狸给你鼓掌！'
    : hint
      ? '呀，差一点点！再试一次吧～'
      : question
        ? zone.bubble
        : zone.intro;

  const renderQuestionOptions = () => {
    if (!question) return null;
    return (
      <div className={`lm-options lm-options-${subject}`}>
        {question.options.map((option, index) => {
          const emoji = option.emoji ?? zone.optionEmojis[index % zone.optionEmojis.length];
          const isCorrect = result?.correctOptionId === option.id && result !== null;
          const isWrong = wrongOptionId === option.id;
          const isChosen = selectedId === option.id;
          return (
            <button
              key={option.id}
              type="button"
              className={[
                'lm-option',
                `lm-option-${index % 3}`,
                isCorrect ? 'is-correct' : '',
                isWrong ? 'is-gentle-wrong' : '',
                isChosen && !isCorrect && !isWrong ? 'is-chosen' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              disabled={submitting || Boolean(result)}
              onClick={() => void handleOption(option.id)}
            >
              <span className="lm-option-emoji" aria-hidden="true">
                {isCorrect ? '✅' : emoji}
              </span>
              <span className="lm-option-text">
                <span className="lm-option-label">{option.label}</span>
                {option.sublabel && <span className="lm-option-sub">{option.sublabel}</span>}
              </span>
              {subject === 'math' && <span className="lm-option-tail" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    );
  };

  const renderContent = () => {
    if (phase === 'loading') {
      return (
        <div className="lm-state lm-loading-state">
          <div className="lm-loading-cat" aria-hidden="true">
            🐱
          </div>
          <h3>小狸正在准备题目…</h3>
          <div className="lm-skeleton" />
          <div className="lm-skeleton short" />
        </div>
      );
    }

    if (phase === 'limit') {
      return (
        <div className="lm-state">
          <div className="lm-state-emoji" aria-hidden="true">
            😴
          </div>
          <h3>小狸今天学饱啦！</h3>
          <p>去和小狸玩逗猫棒吧，明天再一起学～</p>
          <div className="lm-state-actions">
            {pendingMistakes > 0 && onSwitchMode && (
              <button type="button" className="pill-button soft" onClick={() => onSwitchMode('review')}>
                📚 复习 {pendingMistakes} 道错题
              </button>
            )}
            <button type="button" className="pill-button primary" onClick={onClose}>
              🪶 去玩逗猫棒
            </button>
          </div>
        </div>
      );
    }

    if (phase === 'empty') {
      const isReview = mode === 'review';
      return (
        <div className="lm-state">
          <div className="lm-state-emoji" aria-hidden="true">
            {isReview ? '🌟' : '🌱'}
          </div>
          <h3>{isReview ? '错题都学会啦！' : '题库正在发芽…'}</h3>
          <p>
            {isReview
              ? '小狸把错题本翻了一遍，全部都被你攻克啦，好厉害！'
              : '这里暂时还没有题目，等家长添加一些题，小狸马上就来考你！'}
          </p>
          <div className="lm-state-actions">
            <button type="button" className="pill-button primary" onClick={onClose}>
              回呼噜岛
            </button>
          </div>
        </div>
      );
    }

    if (phase === 'error') {
      return (
        <div className="lm-state">
          <div className="lm-state-emoji" aria-hidden="true">
            🐾
          </div>
          <h3>小狸绊了一下…</h3>
          <p>{error ?? '网络开小差了，再试一次吧。'}</p>
          <div className="lm-state-actions">
            <button type="button" className="pill-button primary" onClick={() => void loadQuestion()}>
              再试一次
            </button>
            <button type="button" className="pill-button soft" onClick={onClose}>
              回呼噜岛
            </button>
          </div>
        </div>
      );
    }

    if (!question) return null;

    return (
      <>
        {mode === 'review' && (
          <div className="lm-review-banner">📚 错题复习时间 · 慢慢想，小狸陪着你</div>
        )}

        <div className="lm-cat-row">
          <div className="lm-cat-avatar" aria-hidden="true">
            🐱
          </div>
          <div className="lm-bubble">
            <span className="lm-bubble-name">{pet.catName}</span>
            {bubbleText}
          </div>
          {subject === 'english' ? (
            <div className="lm-audio-group">
              <button type="button" className="lm-audio-btn" onClick={() => replay(true)}>
                🐢 慢速
              </button>
              <button type="button" className="lm-audio-btn strong" onClick={() => replay(false)}>
                🔊 再听一遍
              </button>
            </div>
          ) : (
            <button type="button" className="lm-audio-btn strong" onClick={() => replay(false)}>
              🔊 再听一遍
            </button>
          )}
        </div>

        <div className="lm-question-card">
          <div className="lm-question-kicker">
            <span>{question.knowledgeTag}</span>
            {question.sourceName && <span className="lm-source">{question.sourceName}</span>}
          </div>
          <div className="lm-prompt">{question.prompt}</div>

          {question.visualCue && (
            <div className="lm-visual">
              <VisualAidCard cue={question.visualCue} />
            </div>
          )}

          {renderQuestionOptions()}
        </div>

        {hint && (
          <div className="lm-hint">
            <span className="lm-hint-icon" aria-hidden="true">
              💛
            </span>
            <span>{hint}</span>
          </div>
        )}
      </>
    );
  };

  return (
    <div className="game-modal-backdrop" role="dialog" aria-modal="true" aria-label={`${zone.title}练习`}>
      <div className={`learning-modal lm-${subject}`}>
        <div className="lm-sky" aria-hidden="true">
          <span className="lm-sky-emoji">{zone.emoji}</span>
          <span className="lm-sky-dot dot-1" />
          <span className="lm-sky-dot dot-2" />
          <span className="lm-sky-dot dot-3" />
        </div>

        <header className="lm-topbar">
          <div className="lm-zone">
            <span className="lm-zone-emoji" aria-hidden="true">
              {zone.emoji}
            </span>
            <div className="lm-zone-text">
              <div className="lm-zone-title">{zone.title}</div>
              <div className="lm-zone-sub">{zone.subtitle}</div>
            </div>
          </div>

          <div className="lm-progress-wrap">
            <div className="lm-progress-text">
              今日 {completed}/{limit}
              {remaining > 0 && <span className="lm-remaining">还剩 {remaining} 题</span>}
            </div>
            <div className="lm-progress-bar">
              <div className="lm-progress-fill" style={{ width: `${percent}%` }} />
            </div>
          </div>

          <button type="button" className="lm-close" onClick={onClose} aria-label="回到小岛">
            ✕
          </button>
        </header>

        <div className="lm-scroll">{renderContent()}</div>

        {result && (
          <div className="lm-result-layer">
            <div className="lm-result-card">
              <div className="lm-result-badge" aria-hidden="true">
                🎉
              </div>
              <h3>答对啦！小狸开心地打了个呼噜～</h3>
              <p className="lm-result-message">{result.catMessage}</p>
              {result.explanation && (
                <div className="lm-explanation">
                  <span aria-hidden="true">💡</span>
                  <span>{result.explanation}</span>
                </div>
              )}
              <div className="lm-rewards">
                <span className="lm-reward coin">🪙 +{result.rewards.coins} 金币</span>
                <span className="lm-reward heart">💞 +{result.rewards.intimacy} 亲密度</span>
                <span className="lm-reward mood">😊 +{result.rewards.mood} 心情</span>
              </div>
              {result.stageChanged && (
                <div className="lm-stage-note">
                  {result.stageChanged.reason === 'level_up'
                    ? `🌟 小狸把难度升到第 ${result.stageChanged.newStage} 阶啦，你太棒了！`
                    : '🌱 小狸把难度调软了一点点，我们慢慢来～'}
                </div>
              )}
              <div className="lm-result-actions">
                <button
                  type="button"
                  className="pill-button primary big"
                  onClick={() => void loadQuestion()}
                >
                  下一题 →
                </button>
                <button type="button" className="pill-button soft big" onClick={onClose}>
                  回呼噜岛
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default LearningModal;
