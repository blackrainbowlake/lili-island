import React, { useEffect, useMemo, useState } from 'react';
import type { SoundEngine } from '../../audio/soundEngine';

export interface EnglishBubbleSpellerProps {
  word: string;
  hintEmoji?: string;
  hintLabel?: string;
  sound: SoundEngine;
  disabled?: boolean;
  /** When 信使鸥 companion is active, gently highlight the next letter bubble. */
  highlightNext?: boolean;
  onComplete: () => void;
  onWrongTap?: () => void;
}

interface BubbleTile {
  uid: string;
  char: string;
  used: boolean;
  colorClass: string;
}

const COLORS = ['b-coral', 'b-sky', 'b-mint', 'b-sun', 'b-lavender'];
const DISTRACTORS = 'aeiourstlncmpbdg';

function buildBubbles(word: string): BubbleTile[] {
  const letters = word.toLowerCase().split('');
  const extras: string[] = [];
  const usedSet = new Set(letters);
  let seed = letters.reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  while (extras.length < 2) {
    seed = (seed * 31 + 17) % 997;
    const ch = DISTRACTORS[seed % DISTRACTORS.length]!;
    if (!usedSet.has(ch)) {
      usedSet.add(ch);
      extras.push(ch);
    }
  }

  const all = [...letters, ...extras];
  // Deterministic Fisher-Yates shuffle per word
  for (let i = all.length - 1; i > 0; i -= 1) {
    seed = (seed * 37 + 13) % 997;
    const j = seed % (i + 1);
    const tmp = all[i]!;
    all[i] = all[j]!;
    all[j] = tmp;
  }

  return all.map((char, idx) => ({
    uid: `${word}_${idx}_${char}`,
    char,
    used: false,
    colorClass: COLORS[idx % COLORS.length]!,
  }));
}

export const EnglishBubbleSpeller: React.FC<EnglishBubbleSpellerProps> = ({
  word,
  hintEmoji,
  hintLabel,
  sound,
  disabled = false,
  highlightNext = false,
  onComplete,
  onWrongTap,
}) => {
  const target = useMemo(() => word.toLowerCase(), [word]);
  const [tiles, setTiles] = useState<BubbleTile[]>(() => buildBubbles(target));
  const [typedIndex, setTypedIndex] = useState(0);
  const [shakeUid, setShakeUid] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    setTiles(buildBubbles(target));
    setTypedIndex(0);
    setShakeUid(null);
    setDone(false);
  }, [target]);

  const expectedChar = target[typedIndex] ?? '';

  const handleTap = (tile: BubbleTile) => {
    if (disabled || done || tile.used) return;
    if (tile.char === expectedChar) {
      sound.playBubblePop(typedIndex);
      setTiles((prev) =>
        prev.map((item) => (item.uid === tile.uid ? { ...item, used: true } : item)),
      );
      const nextIndex = typedIndex + 1;
      setTypedIndex(nextIndex);
      if (nextIndex >= target.length) {
        setDone(true);
        sound.speak(target, 'en-US');
        window.setTimeout(() => {
          onComplete();
        }, 380);
      }
    } else {
      sound.playGentleHint();
      setShakeUid(tile.uid);
      onWrongTap?.();
      window.setTimeout(() => setShakeUid((curr) => (curr === tile.uid ? null : curr)), 420);
    }
  };

  return (
    <div className="speller-box">
      <div className="speller-header">
        <span className="speller-badge">🫧 戳泡泡拼单词</span>
        {hintEmoji && (
          <span className="speller-clue">
            {hintEmoji} {hintLabel ?? ''}
          </span>
        )}
        <button
          type="button"
          className="speller-audio-btn"
          onClick={() => sound.speak(target, 'en-US')}
          title="再听一遍单词发音"
        >
          🔊 听发音
        </button>
      </div>

      <div className="speller-slots" aria-label="拼词槽">
        {target.split('').map((ch, idx) => {
          const filled = idx < typedIndex;
          const active = idx === typedIndex && !done;
          return (
            <div
              key={`${idx}_${ch}`}
              className={`speller-slot ${filled ? 'filled' : ''} ${active ? 'active' : ''}`}
            >
              {filled ? ch.toUpperCase() : active ? '?' : ''}
            </div>
          );
        })}
      </div>

      <div className="speller-bubbles">
        {tiles.map((tile) => {
          const isHinted = highlightNext && !tile.used && tile.char === expectedChar;
          return (
            <button
              key={tile.uid}
              type="button"
              disabled={disabled || tile.used || done}
              className={`speller-bubble ${tile.colorClass} ${tile.used ? 'popped' : ''} ${
                shakeUid === tile.uid ? 'shake' : ''
              } ${isHinted ? 'hint-glow' : ''}`}
              onClick={() => handleTap(tile)}
            >
              {tile.char.toUpperCase()}
            </button>
          );
        })}
      </div>
    </div>
  );
};
