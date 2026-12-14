import React, { useId } from 'react';
import type { VisualCue } from '../../../../shared/types';

type CueData = VisualCue['data'];

/* ------------------------------------------------------------------ */
/* Defensive readers — question banks are authored by several sources  */
/* ------------------------------------------------------------------ */

function asString(data: CueData, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const value = data[key];
    if (typeof value === 'string' && value.trim()) return value;
    if (typeof value === 'number') return String(value);
  }
  return fallback;
}

function asNumber(data: CueData, keys: string[], fallback = 0): number {
  for (const key of keys) {
    const value = data[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
      return Number(value);
    }
  }
  return fallback;
}

function asStrings(data: CueData, keys: string[]): string[] {
  for (const key of keys) {
    const value = data[key];
    if (Array.isArray(value) && value.length) return value.filter(Boolean);
    if (typeof value === 'string' && value.trim()) {
      return value
        .split(/\n|。|，|,/)
        .map((part) => part.trim())
        .filter(Boolean);
    }
  }
  return [];
}

const TONE_MARKS: Record<string, string[]> = {
  a: ['a', 'ā', 'á', 'ǎ', 'à'],
  o: ['o', 'ō', 'ó', 'ǒ', 'ò'],
  e: ['e', 'ē', 'é', 'ě', 'è'],
  i: ['i', 'ī', 'í', 'ǐ', 'ì'],
  u: ['u', 'ū', 'ú', 'ǔ', 'ù'],
  ü: ['ü', 'ǖ', 'ǘ', 'ǚ', 'ǜ'],
};

function applyTone(final: string, tone: number): string {
  const index = Math.max(1, Math.min(4, Math.round(tone)));
  const lower = final.toLowerCase();
  const target = lower.includes('a')
    ? 'a'
    : lower.includes('o')
      ? 'o'
      : lower.includes('e')
        ? 'e'
        : lower.includes('iu')
          ? 'u'
          : lower.includes('i')
            ? 'i'
            : lower.includes('u')
              ? 'u'
              : lower.includes('ü')
                ? 'ü'
                : '';
  if (!target) return final;
  const marks = TONE_MARKS[target];
  const marked = marks[index];
  const position = lower.lastIndexOf(target);
  if (position < 0) return final;
  return final.slice(0, position) + marked + final.slice(position + 1);
}

/* ------------------------------------------------------------------ */
/* 1. 十格阵 — 凑十法                                                  */
/* ------------------------------------------------------------------ */

const TenFrame: React.FC<{ data: CueData }> = ({ data }) => {
  const a = Math.max(0, Math.round(asNumber(data, ['a', 'first', 'left', 'filled', 'countA'], 6)));
  const explicitB = asNumber(data, ['b', 'second', 'right', 'add', 'countB'], -1);
  const target = Math.max(10, Math.round(asNumber(data, ['target', 'total'], 10)));
  const b = explicitB >= 0 ? Math.max(0, Math.round(explicitB)) : Math.max(0, target - a);
  const emoji = asString(data, ['emoji', 'icon', 'item'], '🍎');
  const label = asString(data, ['label', 'title'], '凑十法');
  const sum = a + b;

  const cells = Array.from({ length: 10 }, (_, index) => {
    if (index < a) return 'first';
    if (index < a + b) return 'second';
    return 'empty';
  });

  return (
    <div className="visual-aid va-tenframe">
      <div className="va-caption">{label}</div>
      <div className="tenframe-grid" aria-label={`${a} 加 ${b}`}>
        {cells.map((type, index) => (
          <div key={index} className={`tenframe-cell ${type}`}>
            {type === 'empty' ? '' : <span>{emoji}</span>}
          </div>
        ))}
      </div>
      <div className="tenframe-equation">
        <span className="tf-num tf-a">{a}</span>
        <span className="tf-op">＋</span>
        <span className="tf-num tf-b">{b}</span>
        <span className="tf-op">＝</span>
        <span className={`tf-num tf-sum ${sum === 10 ? 'is-ten' : ''}`}>{sum}</span>
      </div>
      {sum === 10 && <div className="tenframe-cheer">🎉 正好凑成 10 啦！</div>}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 2. 彩色数小棒                                                       */
/* ------------------------------------------------------------------ */

const ROD_COLORS = ['#ff8a9a', '#ffbe55', '#6fd6c2', '#7fb7ff', '#c39bff', '#ff9f6e'];

const Rods: React.FC<{ data: CueData }> = ({ data }) => {
  const total = Math.max(1, Math.round(asNumber(data, ['count', 'total', 'value'], 8)));
  const explicitTens = asNumber(data, ['tens', 'bundles'], -1);
  const explicitOnes = asNumber(data, ['ones', 'singles'], -1);
  const tens = explicitTens >= 0 ? Math.round(explicitTens) : Math.floor(total / 10);
  const ones = explicitOnes >= 0 ? Math.round(explicitOnes) : total % 10;
  const label = asString(data, ['label', 'title'], '数一数小棒');
  const maxTens = Math.min(tens, 6);

  return (
    <div className="visual-aid va-rods">
      <div className="va-caption">{label}</div>
      <div className="rods-stage">
        {maxTens > 0 && (
          <div className="rod-bundles">
            {Array.from({ length: maxTens }, (_, bundle) => (
              <div className="rod-bundle" key={bundle}>
                <span className="rod-bundle-band">10</span>
                {Array.from({ length: 10 }, (_, index) => (
                  <span
                    key={index}
                    className="rod-stick"
                    style={{ background: ROD_COLORS[bundle % ROD_COLORS.length] }}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
        <div className="rod-singles">
          {Array.from({ length: Math.min(ones, 10) }, (_, index) => (
            <span
              key={index}
              className="rod-stick single"
              style={{ background: ROD_COLORS[(index + 2) % ROD_COLORS.length] }}
            />
          ))}
        </div>
      </div>
      <div className="rods-readout">
        {tens > 0 && <span className="rod-chip tens">{tens} 个十</span>}
        {ones > 0 && <span className="rod-chip ones">{ones} 个一</span>}
        <span className="rod-chip total">一共 {total} 根</span>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 3. 可爱指针钟表                                                     */
/* ------------------------------------------------------------------ */

const Clock: React.FC<{ data: CueData }> = ({ data }) => {
  const gradientId = useId().replace(/:/g, '');
  const hour = ((Math.round(asNumber(data, ['hour', 'h'], 3)) % 12) + 12) % 12;
  const minute = Math.round(asNumber(data, ['minute', 'm', 'minutes'], 0));
  const label = asString(data, ['label', 'title'], '看看钟表是几点？');
  const hourAngle = (hour + minute / 60) * 30;
  const minuteAngle = minute * 6;
  const minuteText = String(minute).padStart(2, '0');

  return (
    <div className="visual-aid va-clock">
      <div className="va-caption">{label}</div>
      <div className="clock-wrap">
        <svg viewBox="0 0 220 220" className="clock-svg" role="img" aria-label={`${hour}点${minuteText}分`}>
          <defs>
            <radialGradient id={`face-${gradientId}`} cx="50%" cy="38%" r="70%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="100%" stopColor="#fff0cf" />
            </radialGradient>
          </defs>
          {/* cat ears */}
          <path d="M42 44 L34 6 L78 26 Z" fill="#ffb3c1" stroke="#f58fa3" strokeWidth="4" strokeLinejoin="round" />
          <path d="M178 44 L186 6 L142 26 Z" fill="#ffb3c1" stroke="#f58fa3" strokeWidth="4" strokeLinejoin="round" />
          <circle cx="110" cy="112" r="92" fill="#f7a6b6" />
          <circle cx="110" cy="112" r="82" fill={`url(#face-${gradientId})`} />
          {Array.from({ length: 12 }, (_, index) => {
            const angle = (index * 30 * Math.PI) / 180;
            const outer = 70;
            const inner = index % 3 === 0 ? 58 : 64;
            return (
              <line
                key={index}
                x1={110 + Math.sin(angle) * inner}
                y1={112 - Math.cos(angle) * inner}
                x2={110 + Math.sin(angle) * outer}
                y2={112 - Math.cos(angle) * outer}
                stroke={index % 3 === 0 ? '#e2708a' : '#d9b48f'}
                strokeWidth={index % 3 === 0 ? 5 : 3}
                strokeLinecap="round"
              />
            );
          })}
          {[
            { value: '12', x: 110, y: 46 },
            { value: '3', x: 176, y: 118 },
            { value: '6', x: 110, y: 190 },
            { value: '9', x: 44, y: 118 },
          ].map((mark) => (
            <text
              key={mark.value}
              x={mark.x}
              y={mark.y}
              textAnchor="middle"
              fontSize="22"
              fontWeight="700"
              fill="#b35b70"
              fontFamily="'Comic Sans MS', 'KaiTi', sans-serif"
            >
              {mark.value}
            </text>
          ))}
          <g transform={`rotate(${hourAngle} 110 112)`}>
            <line x1="110" y1="118" x2="110" y2="70" stroke="#5b7fb0" strokeWidth="10" strokeLinecap="round" />
            <circle cx="110" cy="70" r="7" fill="#5b7fb0" />
          </g>
          <g transform={`rotate(${minuteAngle} 110 112)`}>
            <line x1="110" y1="120" x2="110" y2="46" stroke="#f2789b" strokeWidth="7" strokeLinecap="round" />
            <circle cx="110" cy="46" r="6" fill="#f2789b" />
          </g>
          <circle cx="110" cy="112" r="9" fill="#ffd166" stroke="#e2a63b" strokeWidth="3" />
        </svg>
        <div className="clock-digital">
          {hour === 0 ? 12 : hour}:{minuteText}
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 4. 立体图形                                                         */
/* ------------------------------------------------------------------ */

type ShapeKind = 'cube' | 'cuboid' | 'cylinder' | 'sphere';

function normalizeShape(raw: string): ShapeKind {
  if (/球/.test(raw) || raw === 'sphere') return 'sphere';
  if (/圆柱/.test(raw) || raw === 'cylinder') return 'cylinder';
  if (/长方/.test(raw) || raw === 'cuboid') return 'cuboid';
  return 'cube';
}

const ShapeSVG: React.FC<{ kind: ShapeKind; id: string }> = ({ kind, id }) => {
  if (kind === 'sphere') {
    return (
      <svg viewBox="0 0 200 200" className="shape-svg">
        <defs>
          <radialGradient id={`sphere-${id}`} cx="36%" cy="30%" r="72%">
            <stop offset="0%" stopColor="#bfe9ff" />
            <stop offset="55%" stopColor="#66bff0" />
            <stop offset="100%" stopColor="#2f7fb8" />
          </radialGradient>
        </defs>
        <ellipse cx="100" cy="178" rx="52" ry="10" fill="rgba(60,120,150,0.18)" />
        <circle cx="100" cy="98" r="66" fill={`url(#sphere-${id})`} />
        <ellipse cx="78" cy="72" rx="20" ry="13" fill="rgba(255,255,255,0.7)" transform="rotate(-24 78 72)" />
      </svg>
    );
  }
  if (kind === 'cylinder') {
    return (
      <svg viewBox="0 0 200 200" className="shape-svg">
        <ellipse cx="100" cy="172" rx="52" ry="11" fill="rgba(60,120,150,0.18)" />
        <path d="M48 62 L48 150 A52 22 0 0 0 152 150 L152 62 Z" fill="#f7b267" />
        <rect x="48" y="62" width="104" height="88" fill="#f7b267" />
        <path d="M48 62 L48 150 A52 22 0 0 0 152 150 L152 62" fill="none" stroke="#d98f3f" strokeWidth="4" />
        <ellipse cx="100" cy="62" rx="52" ry="20" fill="#ffd7a3" stroke="#d98f3f" strokeWidth="4" />
        <ellipse cx="100" cy="62" rx="30" ry="10" fill="none" stroke="#e6ad6b" strokeWidth="3" strokeDasharray="6 6" />
      </svg>
    );
  }
  const isCube = kind === 'cube';
  const frontX = isCube ? 58 : 34;
  const frontW = isCube ? 88 : 112;
  const frontY = 82;
  const frontH = isCube ? 88 : 66;
  const depthX = 26;
  const depthY = 24;

  return (
    <svg viewBox="0 0 200 200" className="shape-svg">
      <ellipse cx="100" cy="180" rx="56" ry="10" fill="rgba(60,120,150,0.18)" />
      <polygon points={`${frontX},${frontY} ${frontX + frontW},${frontY} ${frontX + frontW},${frontY + frontH} ${frontX},${frontY + frontH}`} fill="#8fd6b4" />
      <polygon points={`${frontX},${frontY} ${frontX + depthX},${frontY - depthY} ${frontX + frontW + depthX},${frontY - depthY} ${frontX + frontW},${frontY}`} fill="#bceada" />
      <polygon points={`${frontX + frontW},${frontY} ${frontX + frontW + depthX},${frontY - depthY} ${frontX + frontW + depthX},${frontY + frontH - depthY} ${frontX + frontW},${frontY + frontH}`} fill="#6cbf9b" />
      <polygon
        points={`${frontX},${frontY} ${frontX + frontW},${frontY} ${frontX + frontW},${frontY + frontH} ${frontX},${frontY + frontH}`}
        fill="none"
        stroke="#4d9c7a"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <polygon
        points={`${frontX},${frontY} ${frontX + depthX},${frontY - depthY} ${frontX + frontW + depthX},${frontY - depthY} ${frontX + frontW},${frontY}`}
        fill="none"
        stroke="#4d9c7a"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <polygon
        points={`${frontX + frontW},${frontY} ${frontX + frontW + depthX},${frontY - depthY} ${frontX + frontW + depthX},${frontY + frontH - depthY} ${frontX + frontW},${frontY + frontH}`}
        fill="none"
        stroke="#4d9c7a"
        strokeWidth="4"
        strokeLinejoin="round"
      />
    </svg>
  );
};

const Shape: React.FC<{ data: CueData }> = ({ data }) => {
  const id = useId().replace(/:/g, '');
  const raw = asString(data, ['shape', 'kind', 'name', 'type'], '正方体');
  const kind = normalizeShape(raw);
  const names: Record<ShapeKind, string> = {
    cube: '正方体',
    cuboid: '长方体',
    cylinder: '圆柱',
    sphere: '球',
  };
  const facts: Record<ShapeKind, string> = {
    cube: '6 个一样大的面 · 8 个顶点 · 12 条棱',
    cuboid: '6 个面 · 相对的面一样大',
    cylinder: '上下两个圆面 · 中间是曲面',
    sphere: '圆滚滚 · 能向各个方向滚',
  };
  return (
    <div className="visual-aid va-shape">
      <ShapeSVG kind={kind} id={id} />
      <div className="shape-name">{asString(data, ['label', 'title'], names[kind])}</div>
      <div className="shape-fact">{asString(data, ['fact', 'description'], facts[kind])}</div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 5. 拼音拼读                                                         */
/* ------------------------------------------------------------------ */

const Pinyin: React.FC<{ data: CueData }> = ({ data }) => {
  const initial = asString(data, ['initial', 'shengmu', 'consonant'], 'b');
  const finalRaw = asString(data, ['final', 'yunmu', 'vowel'], 'a');
  const tone = asNumber(data, ['tone'], 1);
  const final = tone > 0 ? applyTone(finalRaw, tone) : finalRaw;
  const syllable = asString(data, ['syllable', 'pinyin', 'result'], `${initial}${final}`);
  const hanzi = asString(data, ['hanzi', 'word', 'character'], '');
  const emoji = asString(data, ['emoji', 'icon'], '');
  return (
    <div className="visual-aid va-pinyin">
      <div className="pinyin-row">
        <div className="pinyin-card pinyin-initial">
          <div className="pinyin-tag">声母</div>
          <div className="pinyin-letter">{initial}</div>
        </div>
        <div className="pinyin-join">＋</div>
        <div className="pinyin-card pinyin-final">
          <div className="pinyin-tag">韵母</div>
          <div className="pinyin-letter">{final}</div>
        </div>
        <div className="pinyin-join">＝</div>
        <div className="pinyin-card pinyin-syllable">
          <div className="pinyin-tag">音节</div>
          <div className="pinyin-letter">{syllable}</div>
        </div>
      </div>
      {(hanzi || emoji) && (
        <div className="pinyin-word">
          {emoji && <span className="pinyin-emoji">{emoji}</span>}
          {hanzi && <span className="pinyin-hanzi">{hanzi}</span>}
          <span className="pinyin-say">大声拼读：{syllable}～</span>
        </div>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 6. 古诗卷轴                                                         */
/* ------------------------------------------------------------------ */

const Poem: React.FC<{ data: CueData }> = ({ data }) => {
  const title = asString(data, ['title', 'name'], '古诗小卷轴');
  const author = asString(data, ['author', 'poet'], '');
  const lines = asStrings(data, ['lines', 'verses', 'content', 'text']);
  const fallback = ['床前明月光，', '疑是地上霜。'];
  const display = lines.length ? lines : fallback;
  const highlight = asNumber(data, ['highlight', 'highlightLine', 'blankLine'], -1);

  return (
    <div className="visual-aid va-poem">
      <div className="poem-roller top" />
      <div className="poem-scroll">
        <div className="poem-title">
          《{title}》
          {author && <span className="poem-author">—— {author}</span>}
        </div>
        <div className="poem-lines">
          {display.map((line, index) => (
            <div
              key={index}
              className={`poem-line ${index === highlight ? 'is-blank' : ''}`}
            >
              {line}
            </div>
          ))}
        </div>
      </div>
      <div className="poem-roller bottom" />
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 7. 自然拼读                                                         */
/* ------------------------------------------------------------------ */

const Phonics: React.FC<{ data: CueData }> = ({ data }) => {
  const letter = asString(data, ['letter', 'initial', 'grapheme', 'sound'], 'A');
  const word = asString(data, ['word', 'example'], 'apple');
  const translation = asString(data, ['translation', 'meaning', 'zh', 'chinese'], '苹果');
  const emoji = asString(data, ['emoji', 'icon'], '🍎');
  const sound = asString(data, ['ipa', 'pronounce', 'phonetic'], '');
  const extraWords = asStrings(data, ['words', 'list']);
  const upper = letter.toUpperCase();
  const lower = letter.toLowerCase();
  const head = word.charAt(0).toLowerCase();
  const tailPart = word.slice(1);

  return (
    <div className="visual-aid va-phonics">
      <div className="phonics-letter">{upper}{lower}</div>
      <div className="phonics-word-card">
        <span className="phonics-emoji">{emoji}</span>
        <div className="phonics-text">
          <div className="phonics-word">
            <span className={head === lower ? 'phonics-focus' : ''}>{word.charAt(0)}</span>
            {tailPart}
          </div>
          <div className="phonics-zh">{translation}</div>
          {sound && <div className="phonics-ipa">{sound}</div>}
        </div>
      </div>
      <div className="phonics-sound">/ {lower} /</div>
      {extraWords.length > 0 && (
        <div className="phonics-list">
          {extraWords.slice(0, 4).map((item) => (
            <span key={item} className="phonics-chip">
              {item}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 8. 大图标卡片                                                       */
/* ------------------------------------------------------------------ */

const EmojiCard: React.FC<{ data: CueData }> = ({ data }) => {
  const emoji = asString(data, ['emoji', 'icon', 'value'], '🌟');
  const label = asString(data, ['label', 'title', 'text'], '');
  const sub = asString(data, ['sub', 'description', 'caption'], '');
  const count = asNumber(data, ['count', 'number'], 0);
  return (
    <div className="visual-aid va-emoji">
      <div className="emoji-hero" aria-hidden="true">
        {emoji}
      </div>
      {count > 0 && <div className="emoji-count">× {count}</div>}
      {label && <div className="emoji-label">{label}</div>}
      {sub && <div className="emoji-sub">{sub}</div>}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Public component                                                    */
/* ------------------------------------------------------------------ */

export interface VisualAidCardProps {
  cue?: VisualCue | null;
  className?: string;
}

export const VisualAidCard: React.FC<VisualAidCardProps> = ({ cue, className }) => {
  if (!cue) return null;

  const body = (() => {
    switch (cue.kind) {
      case 'ten_frame':
        return <TenFrame data={cue.data} />;
      case 'rods':
        return <Rods data={cue.data} />;
      case 'clock':
        return <Clock data={cue.data} />;
      case 'shape':
        return <Shape data={cue.data} />;
      case 'pinyin':
        return <Pinyin data={cue.data} />;
      case 'poem':
        return <Poem data={cue.data} />;
      case 'phonics':
        return <Phonics data={cue.data} />;
      case 'emoji_card':
        return <EmojiCard data={cue.data} />;
      default:
        return null;
    }
  })();

  if (!body) return null;

  return (
    <div className={`visual-aid-shell ${className ?? ''}`.trim()} data-cue={cue.kind}>
      {body}
    </div>
  );
};

export default VisualAidCard;
