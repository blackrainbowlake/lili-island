import React, { useState } from 'react';
import type {
  ArcadeGameId,
  CompanionId,
  PetState,
  Subject,
  SubjectDailyProgress,
} from '../../../../shared/types';
import { COMPANION_CATALOG } from '../../../../shared/questionPace';
import type { SoundEngine } from '../../audio/soundEngine';

export interface ArcadeHubModalProps {
  pet: PetState;
  dailyProgress: Record<Subject, SubjectDailyProgress>;
  sound: SoundEngine;
  initialSubject?: Subject;
  onClose: () => void;
  onLaunchGame: (gameId: ArcadeGameId, subject: Subject) => void;
  onSelectCompanion: (companionId: CompanionId | null) => Promise<void>;
}

const SUBJECTS: Array<{ id: Subject; label: string; emoji: string }> = [
  { id: 'math', label: '数学', emoji: '🔢' },
  { id: 'chinese', label: '语文', emoji: '📖' },
  { id: 'english', label: '英语', emoji: '🔤' },
];

const GAMES: Array<{
  id: ArcadeGameId;
  emoji: string;
  title: string;
  paceTag: string;
  desc: string;
  accent: string;
  mathOnly?: boolean;
}> = [
  {
    id: 'lilypad_bridge',
    emoji: '🪷',
    title: '搭荷叶桥找宝箱',
    paceTag: '🧠 零压力思考 · 最适合五星难题',
    desc: '每答对 1 题铺一片荷叶，五星思考题触发金色荷花双步跳，到达对岸开大宝箱！',
    accent: '#22c55e',
  },
  {
    id: 'snack_merge',
    emoji: '🥫',
    title: '答题合成大猫罐头',
    paceTag: '✨ 解压合成 · 不限时慢慢想',
    desc: '答对题目赚猫咪零食球，难题送大球/彩虹万能球！松手堆叠合成超级猫罐头！',
    accent: '#f97316',
  },
  {
    id: 'fish_defense',
    emoji: '🦀',
    title: '小狸保卫小鱼干',
    paceTag: '⚡ 节奏塔防 · 难题自动暂停护盾',
    desc: '答对发射猫爪泡泡击退调皮小螃蟹；遇到五星难题自动冻结时间，慢慢想不怕被偷鱼！',
    accent: '#0ea5e9',
  },
  {
    id: 'fishing',
    emoji: '🎣',
    title: '3D 码头数学钓鱼',
    paceTag: '🌊 3D 沉浸码头 · 数学专属',
    desc: '和小狸并肩站海边码头，点水里游动的 3D 答案小鱼钓进鱼桶！',
    accent: '#6366f1',
    mathOnly: true,
  },
];

export const ArcadeHubModal: React.FC<ArcadeHubModalProps> = ({
  pet,
  dailyProgress,
  sound,
  initialSubject = 'math',
  onClose,
  onLaunchGame,
  onSelectCompanion,
}) => {
  const [subject, setSubject] = useState<Subject>(initialSubject);
  const [switchingCompanion, setSwitchingCompanion] = useState(false);

  const eggs = pet.mysteryEggs ?? 0;
  const eggProgress = pet.eggProgress ?? 0;
  const ownedCompanions = new Set(pet.companions ?? []);
  const progress = dailyProgress[subject];

  const handleCompanionClick = async (id: CompanionId) => {
    if (!ownedCompanions.has(id) || switchingCompanion) return;
    sound.playClick();
    setSwitchingCompanion(true);
    try {
      const next = pet.activeCompanion === id ? null : id;
      await onSelectCompanion(next);
    } finally {
      setSwitchingCompanion(false);
    }
  };

  return (
    <div className="arcade-modal-backdrop" role="dialog" aria-label="呼噜岛游乐场">
      <div className="arcade-hub-card">
        <div className="arcade-hub-top">
          <div>
            <h2>🎪 呼噜岛游乐场</h2>
            <p className="arcade-hub-sub">
              同一套《五星学霸》题库，挑你今天最喜欢的玩法和小狸一起玩！
            </p>
          </div>
          <button
            type="button"
            className="arcade-close-btn"
            onClick={() => {
              sound.playClick();
              onClose();
            }}
          >
            ✕ 回小岛
          </button>
        </div>

        {/* Egg & Companions strip */}
        <div className="arcade-pet-strip">
          <div className="egg-nest-box">
            <div className="egg-nest-icon" aria-hidden="true">
              {eggs > 0 ? '🥚' : '🪺'}
            </div>
            <div className="egg-nest-info">
              <div className="egg-nest-title">
                神秘海岛蛋：<strong>{eggs} 颗</strong>
                {eggs > 0 ? `（再答对 ${Math.max(1, 5 - eggProgress)} 题破壳！）` : '（通关小游戏开宝箱可得）'}
              </div>
              <div className="egg-progress-track">
                <div
                  className="egg-progress-fill"
                  style={{ width: `${eggs > 0 ? (eggProgress / 5) * 100 : 0}%` }}
                />
              </div>
            </div>
          </div>

          <div className="companion-strip" aria-label="海岛小伙伴">
            {COMPANION_CATALOG.map((comp) => {
              const unlocked = ownedCompanions.has(comp.id);
              const active = pet.activeCompanion === comp.id;
              return (
                <button
                  key={comp.id}
                  type="button"
                  disabled={!unlocked || switchingCompanion}
                  className={`companion-chip ${unlocked ? 'unlocked' : 'locked'} ${
                    active ? 'active' : ''
                  }`}
                  onClick={() => void handleCompanionClick(comp.id)}
                  title={unlocked ? `${comp.name}：${comp.perk}（点击设为同行伙伴）` : '孵蛋解锁的小伙伴'}
                >
                  <span className="comp-emoji">{unlocked ? comp.emoji : '❓'}</span>
                  <span className="comp-name">{unlocked ? comp.name : '未解锁'}</span>
                  {active && <span className="comp-badge">同行中</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* Subject switcher */}
        <div className="arcade-subject-bar">
          <span className="arcade-subject-label">选择今天练哪一科：</span>
          <div className="arcade-subject-pills">
            {SUBJECTS.map((item) => {
              const p = dailyProgress[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`arcade-subject-pill ${subject === item.id ? 'active' : ''}`}
                  onClick={() => {
                    sound.playClick();
                    setSubject(item.id);
                  }}
                >
                  {item.emoji} {item.label}
                  <small>
                    {p.completedToday}/{p.limit}
                  </small>
                </button>
              );
            })}
          </div>
          <span className="arcade-stage-pill">当前第 {progress.activeStage} 阶</span>
        </div>

        {/* Game cards */}
        <div className="arcade-games-grid">
          {GAMES.map((game) => {
            const disabled = Boolean(game.mathOnly && subject !== 'math');
            return (
              <button
                key={game.id}
                type="button"
                disabled={disabled}
                className={`arcade-game-card ${disabled ? 'disabled' : ''}`}
                style={{ ['--card-accent' as string]: game.accent }}
                onClick={() => {
                  sound.playClick();
                  onLaunchGame(game.id, game.mathOnly ? 'math' : subject);
                }}
              >
                <div className="arcade-game-head">
                  <span className="arcade-game-emoji">{game.emoji}</span>
                  <div>
                    <h3>{game.title}</h3>
                    <span className="arcade-pace-tag">{game.paceTag}</span>
                  </div>
                </div>
                <p className="arcade-game-desc">{game.desc}</p>
                <div className="arcade-game-cta">
                  {disabled ? '切换“数学”即可玩' : '开始玩 →'}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
