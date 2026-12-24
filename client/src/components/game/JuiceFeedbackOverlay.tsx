import React from 'react';
import type { EggHatchEvent } from '../../../../shared/types';
import { getCompanionInfo } from '../../../../shared/questionPace';

export interface JuiceBurst {
  id: number;
  text: string;
  subtext?: string;
  streak: number;
  accent?: string;
}

export interface JuiceFeedbackOverlayProps {
  burst: JuiceBurst | null;
  eggEvent?: EggHatchEvent | null;
  onDismissEgg?: () => void;
}

const SPARKS = ['✨', '🌟', '🎉', '💫', '🌸', '🪙', '⭐', '🎊'];

export const JuiceFeedbackOverlay: React.FC<JuiceFeedbackOverlayProps> = ({
  burst,
  eggEvent,
  onDismissEgg,
}) => {
  const hatched = eggEvent?.hatchedCompanion ? getCompanionInfo(eggEvent.hatchedCompanion) : null;
  const showHatchBanner = Boolean(eggEvent && (eggEvent.hatchedCompanion || eggEvent.bonusSnack));

  return (
    <>
      {burst && (
        <div key={burst.id} className="juice-burst-layer" aria-live="polite">
          <div className="juice-sparks" aria-hidden="true">
            {SPARKS.map((icon, idx) => (
              <span
                key={idx}
                className="juice-spark"
                style={{
                  ['--angle' as string]: `${idx * 45}deg`,
                  ['--dist' as string]: `${56 + (idx % 3) * 26}px`,
                }}
              >
                {icon}
              </span>
            ))}
          </div>
          <div
            className="juice-pill"
            style={burst.accent ? { borderColor: burst.accent } : undefined}
          >
            <strong>{burst.text}</strong>
            {burst.streak >= 2 && (
              <span className="juice-streak">🔥 {burst.streak} 连击!</span>
            )}
            {burst.subtext && <span className="juice-sub">{burst.subtext}</span>}
          </div>
        </div>
      )}

      {showHatchBanner && eggEvent && (
        <div className="egg-hatch-banner" role="dialog" aria-label="海岛彩蛋破壳">
          <div className="egg-hatch-card">
            <div className="egg-hatch-emoji" aria-hidden="true">
              {hatched ? hatched.emoji : '🥫'}
            </div>
            <h3>{hatched ? `新小伙伴「${hatched.name}」破壳啦！` : '彩蛋开出豪华猫罐头！'}</h3>
            <p>{eggEvent.message}</p>
            {hatched && <div className="egg-hatch-perk">✨ 技能：{hatched.perk}</div>}
            {onDismissEgg && (
              <button type="button" className="arcade-btn primary" onClick={onDismissEgg}>
                太棒啦！收下礼物
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};
