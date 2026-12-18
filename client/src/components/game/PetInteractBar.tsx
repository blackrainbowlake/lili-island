import React from 'react';
import {
  ArrowRight,
  Coins,
  Heart,
  Lock,
  ShoppingBag,
  Sparkles,
  Target,
  Utensils,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  PetState,
  SnackId,
  Subject,
  SubjectDailyProgress,
} from '../../../../shared/types';

/* ------------------------------------------------------------------ */
/* Top kid HUD                                                         */
/* ------------------------------------------------------------------ */

export interface KidHudProps {
  pet: PetState;
  dailyProgress: Record<Subject, SubjectDailyProgress>;
  todayGoalText: string;
  soundOn: boolean;
  onToggleSound: () => void;
  onOpenVoicePicker?: () => void;
  onOpenAdmin: () => void;
}

const SUBJECT_META: Record<
  Subject,
  { emoji: string; title: string; hint: string; tone: string }
> = {
  math: { emoji: '🎣', title: '数学码头', hint: '钓鱼 · 宝箱', tone: 'math' },
  chinese: { emoji: '🌿', title: '识字花田', hint: '拼音 · 识字', tone: 'chinese' },
  english: { emoji: '⛵', title: '英语海港', hint: '拼读 · 单词', tone: 'english' },
};

const SNACK_LABEL: Record<SnackId, string> = {
  dried_fish: '小鱼干',
  cat_can: '猫罐头',
  catnip_treat: '猫薄荷',
};

function clampPercent(value: number, max = 100): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, (value / max) * 100));
}

const StatBar: React.FC<{
  icon: React.ReactNode;
  label: string;
  percent: number;
  tone: string;
  value: string;
}> = ({ icon, label, percent, tone, value }) => (
  <div className={`hud-stat hud-stat-${tone}`} title={`${label} ${value}`}>
    <span className="hud-stat-icon" aria-hidden="true">
      {icon}
    </span>
    <span className="hud-stat-track">
      <span className="hud-stat-fill" style={{ width: `${Math.round(percent)}%` }} />
    </span>
    <span className="hud-stat-value">{value}</span>
  </div>
);

export const KidHud: React.FC<KidHudProps> = ({
  pet,
  dailyProgress,
  todayGoalText,
  soundOn,
  onToggleSound,
  onOpenVoicePicker,
  onOpenAdmin,
}) => {
  const totalToday = (Object.keys(dailyProgress) as Subject[]).reduce(
    (sum, subject) => sum + (dailyProgress[subject]?.completedToday ?? 0),
    0,
  );
  const totalPending = (Object.keys(dailyProgress) as Subject[]).reduce(
    (sum, subject) => sum + (dailyProgress[subject]?.pendingMistakes ?? 0),
    0,
  );

  return (
    <header className="kid-hud">
      <div className="hud-pet">
        <div className="hud-avatar" aria-hidden="true">
          <span className="hud-avatar-face">🐱</span>
          <span className="hud-level-badge">Lv.{pet.level}</span>
        </div>
        <div className="hud-ident">
          <div className="hud-name-row">
            <span className="hud-name">{pet.catName}</span>
            <span className="hud-streak">🔥 {pet.streakDays} 天</span>
          </div>
          <div className="hud-stats">
            <StatBar
              icon="🐟"
              label="饱食度"
              percent={clampPercent(pet.hunger)}
              tone="hunger"
              value={`${Math.round(pet.hunger)}`}
            />
            <StatBar
              icon="😊"
              label="心情"
              percent={clampPercent(pet.mood)}
              tone="mood"
              value={`${Math.round(pet.mood)}`}
            />
            <StatBar
              icon="💞"
              label="亲密度"
              percent={clampPercent(pet.intimacy % 500, 500)}
              tone="intimacy"
              value={`${pet.intimacy}`}
            />
          </div>
        </div>
      </div>

      <div className="hud-goal">
        <span className="hud-goal-icon" aria-hidden="true">
          <Target size={18} strokeWidth={2.4} />
        </span>
        <div className="hud-goal-text">
          <span className="hud-goal-label">今日小目标</span>
          <span className="hud-goal-body">{todayGoalText || `今天再答 ${8 - Math.min(8, totalToday)} 道题吧！`}</span>
        </div>
        {totalPending > 0 && (
          <span className="hud-goal-pending" title="还没掌握的错题">
            📚 {totalPending}
          </span>
        )}
      </div>

      <div className="hud-actions">
        <div className="hud-coins" title="金币">
          <Coins size={18} strokeWidth={2.6} />
          <span>{pet.coins}</span>
        </div>
        <button
          type="button"
          className="hud-icon-btn"
          onClick={onToggleSound}
          aria-label={soundOn ? '关闭声音' : '打开声音'}
          title={soundOn ? '关闭声音' : '打开声音'}
        >
          {soundOn ? <Volume2 size={20} /> : <VolumeX size={20} />}
        </button>
        {onOpenVoicePicker && (
          <button
            type="button"
            className="hud-voice-btn"
            onClick={onOpenVoicePicker}
            title="切换伴学声音与试听音色"
          >
            <span aria-hidden="true">🎙️</span>
            <span>换声音</span>
          </button>
        )}
        <button type="button" className="hud-admin-btn" onClick={onOpenAdmin} title="家长后台">
          <Lock size={15} strokeWidth={2.6} />
          <span>家长后台</span>
        </button>
      </div>
    </header>
  );
};

/* ------------------------------------------------------------------ */
/* Bottom joyful dock                                                  */
/* ------------------------------------------------------------------ */

export type PetAction = 'pet' | 'feather_wand' | 'yarn_ball' | 'feed';

export interface PetInteractBarProps {
  pet: PetState;
  dailyProgress: Record<Subject, SubjectDailyProgress>;
  busy?: boolean;
  onLaunch: (subject: Subject) => void;
  onReview: (subject: Subject) => void;
  onPetAction: (action: PetAction) => void;
  onOpenShop: () => void;
}

const CAT_ACTIONS: Array<{ action: PetAction; emoji: string; label: string }> = [
  { action: 'pet', emoji: '🤚', label: '摸头呼噜' },
  { action: 'feather_wand', emoji: '🪶', label: '逗猫棒' },
  { action: 'yarn_ball', emoji: '🧶', label: '毛线球' },
  { action: 'feed', emoji: '🍤', label: '喂零食' },
];

export const PetInteractBar: React.FC<PetInteractBarProps> = ({
  pet,
  dailyProgress,
  busy = false,
  onLaunch,
  onReview,
  onPetAction,
  onOpenShop,
}) => {
  const subjects: Subject[] = ['math', 'chinese', 'english'];
  const snackCount = (Object.keys(pet.snacks) as SnackId[]).reduce(
    (sum, key) => sum + (pet.snacks[key] ?? 0),
    0,
  );
  const favoriteSnack = (Object.keys(pet.snacks) as SnackId[]).find(
    (key) => (pet.snacks[key] ?? 0) > 0,
  );

  return (
    <nav className="pet-dock" aria-label="小岛活动">
      <div className="dock-subjects">
        {subjects.map((subject) => {
          const meta = SUBJECT_META[subject];
          const progress = dailyProgress[subject];
          const completed = progress?.completedToday ?? 0;
          const limit = progress?.limit ?? 8;
          const percent = Math.min(100, Math.round((completed / Math.max(1, limit)) * 100));
          const pending = progress?.pendingMistakes ?? 0;
          const reached = progress?.reachedLimit ?? false;
          return (
            <div className={`dock-subject-wrap tone-${meta.tone}`} key={subject}>
              <button
                type="button"
                className={`dock-card dock-card-${meta.tone}`}
                onClick={() => onLaunch(subject)}
              >
                <span className="dock-card-emoji" aria-hidden="true">
                  {meta.emoji}
                </span>
                <span className="dock-card-main">
                  <span className="dock-card-title">{meta.title}</span>
                  <span className="dock-card-hint">{meta.hint}</span>
                  <span className="dock-card-progress">
                    <span className="dock-mini-bar">
                      <span className="dock-mini-fill" style={{ width: `${percent}%` }} />
                    </span>
                    <span className="dock-progress-text">
                      {reached ? '✅ 今日完成' : `${completed}/${limit}`}
                    </span>
                  </span>
                </span>
                <span className="dock-card-go" aria-hidden="true">
                  <ArrowRight size={18} strokeWidth={3} />
                </span>
              </button>
              {pending > 0 && (
                <button
                  type="button"
                  className="dock-review-badge"
                  onClick={() => onReview(subject)}
                  title="复习还没掌握的错题"
                >
                  错题 {pending}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="dock-actions">
        <div className="dock-cat-actions" aria-label="和小狸玩">
          {CAT_ACTIONS.map((item) => (
            <button
              key={item.action}
              type="button"
              className="dock-cat-btn"
              onClick={() => onPetAction(item.action)}
              disabled={busy}
            >
              <span className="dock-cat-emoji" aria-hidden="true">
                {item.emoji}
              </span>
              <span className="dock-cat-label">{item.label}</span>
              {item.action === 'feed' && (
                <span className={`dock-cat-count ${snackCount === 0 ? 'empty' : ''}`}>
                  {snackCount > 0 ? `${SNACK_LABEL[favoriteSnack ?? 'dried_fish']} ×${snackCount}` : '去商店买'}
                </span>
              )}
            </button>
          ))}
        </div>

        <button type="button" className="dock-shop-btn" onClick={onOpenShop}>
          <span className="dock-shop-icon" aria-hidden="true">
            <ShoppingBag size={20} strokeWidth={2.4} />
          </span>
          <span className="dock-shop-text">
            <span className="dock-shop-title">小狸商店</span>
            <span className="dock-shop-sub">
              <Utensils size={12} /> 零食 · <Heart size={12} /> 换装 · <Sparkles size={12} /> 装扮
            </span>
          </span>
        </button>
      </div>
    </nav>
  );
};

export default PetInteractBar;
