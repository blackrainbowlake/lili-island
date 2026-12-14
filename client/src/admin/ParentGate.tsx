import React, { useCallback, useMemo, useState } from 'react';
import { Calculator, Check, Delete, KeyRound, Lock, RefreshCw, X } from 'lucide-react';
import { adminApi, ApiError } from '../api';
import { soundEngine } from '../audio/soundEngine';

type GateMode = 'multiply' | 'pin';

type Challenge = { a: number; b: number };

const MULTIPLY_PAIRS: Array<[number, number]> = [
  [6, 7],
  [7, 8],
  [8, 9],
  [9, 7],
  [6, 8],
  [6, 9],
  [7, 9],
  [8, 6],
  [9, 8],
];

function nextChallenge(previous?: Challenge): Challenge {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const [a, b] = MULTIPLY_PAIRS[Math.floor(Math.random() * MULTIPLY_PAIRS.length)];
    if (!previous || a !== previous.a || b !== previous.b) return { a, b };
  }
  return { a: 6, b: 7 };
}

export interface ParentGateProps {
  onUnlocked: () => void;
  onClose: () => void;
}

export const ParentGate: React.FC<ParentGateProps> = ({ onUnlocked, onClose }) => {
  const [mode, setMode] = useState<GateMode>('multiply');
  const [challenge, setChallenge] = useState<Challenge>(() => nextChallenge());
  const [entry, setEntry] = useState('');
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  const expectedLength = mode === 'pin' ? 4 : 3;

  const phrase = useMemo(() => {
    if (mode === 'pin') return '请输入 4 位家长密码';
    return `大人请算一算：${challenge.a} × ${challenge.b} = ?`;
  }, [challenge, mode]);

  const finish = useCallback(() => {
    soundEngine.playReward();
    onUnlocked();
  }, [onUnlocked]);

  const submitPin = useCallback(
    async (pin: string) => {
      setBusy(true);
      try {
        const result = await adminApi.verifyGate(pin);
        if (result.ok) {
          finish();
          return;
        }
        soundEngine.playGentleHint();
        setEntry('');
        setIsError(true);
        setMessage(result.message ?? '密码不对，请再试一次');
      } catch (caught) {
        soundEngine.playGentleHint();
        setEntry('');
        setIsError(true);
        setMessage(caught instanceof ApiError ? caught.message : '暂时连不上服务器，请稍后再试');
      } finally {
        setBusy(false);
      }
    },
    [finish],
  );

  const submit = useCallback(() => {
    if (busy) return;
    if (!entry) {
      setIsError(false);
      setMessage(
        mode === 'pin' ? '请先输入 4 位数字密码' : '请先输入乘法题的答案',
      );
      return;
    }

    if (mode === 'pin') {
      if (entry.length !== 4) {
        setIsError(true);
        setMessage('家长密码是 4 位数字');
        return;
      }
      void submitPin(entry);
      return;
    }

    if (Number(entry) === challenge.a * challenge.b) {
      finish();
      return;
    }

    soundEngine.playGentleHint();
    setEntry('');
    setIsError(true);
    setMessage('答案不太对，再算一次试试（家长也可以换一题）');
  }, [busy, challenge, entry, finish, mode, submitPin]);

  const pressDigit = useCallback(
    (digit: string) => {
      if (busy || entry.length >= expectedLength) return;
      soundEngine.playClick();
      setIsError(false);
      const next = entry + digit;
      setEntry(next);
      if (mode === 'pin' && next.length === 4) {
        void submitPin(next);
      }
    },
    [busy, entry, expectedLength, mode, submitPin],
  );

  const backspace = useCallback(() => {
    if (busy) return;
    soundEngine.playClick();
    setIsError(false);
    setMessage('');
    setEntry((previous) => previous.slice(0, -1));
  }, [busy]);

  const clear = useCallback(() => {
    if (busy) return;
    soundEngine.playClick();
    setEntry('');
    setIsError(false);
    setMessage('');
  }, [busy]);

  const switchMode = useCallback(
    (next: GateMode) => {
      if (next === mode) return;
      soundEngine.playClick();
      setMode(next);
      setEntry('');
      setMessage('');
      setIsError(false);
    },
    [mode],
  );

  const reroll = useCallback(() => {
    soundEngine.playClick();
    setChallenge((previous) => nextChallenge(previous));
    setEntry('');
    setMessage('');
    setIsError(false);
  }, []);

  return (
    <div className="pa-gate-wrap">
      <div className="pa-gate" role="dialog" aria-modal="true" aria-label="家长验证">
        <button
          type="button"
          className="pa-btn pa-btn--ghost pa-btn--icon pa-gate-close"
          onClick={onClose}
          aria-label="返回呼噜岛"
          title="返回呼噜岛"
        >
          <X size={18} />
        </button>

        <div className="pa-gate-mark" aria-hidden="true">
          <Lock size={26} strokeWidth={2.1} />
        </div>
        <h2 className="pa-gate-title">家长验证</h2>
        <p className="pa-gate-sub">
          这里是家长专属的学习后台。小朋友先去做游戏吧，请大人完成下面这一步再进入。
        </p>

        <div className="pa-seg" role="tablist" aria-label="验证方式">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'multiply'}
            className={`pa-seg-btn ${mode === 'multiply' ? 'is-active' : ''}`}
            onClick={() => switchMode('multiply')}
          >
            <Calculator size={15} /> 大人乘法锁
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'pin'}
            className={`pa-seg-btn ${mode === 'pin' ? 'is-active' : ''}`}
            onClick={() => switchMode('pin')}
          >
            <KeyRound size={15} /> 家长 PIN 密码
          </button>
        </div>

        <div className="pa-gate-body">
          {mode === 'multiply' ? (
            <>
              <div className="pa-gate-question" aria-live="polite">
                <span>{challenge.a}</span>
                <span aria-hidden="true">×</span>
                <span>{challenge.b}</span>
                <span aria-hidden="true">=</span>
                <span>?</span>
              </div>
              <p className="pa-help">{phrase}</p>
            </>
          ) : (
            <p className="pa-help">
              请输入第一次使用时设置的 4 位家长密码；如果还没改过，默认 PIN 是 <strong>1234</strong>。
            </p>
          )}

          <div
            className={`pa-gate-answer ${isError ? 'is-error' : ''}`}
            aria-label={mode === 'pin' ? '密码输入框' : '答案输入框'}
          >
            {entry ? (
              mode === 'pin' ? (
                '•'.repeat(entry.length)
              ) : (
                entry
              )
            ) : (
              <span className="pa-gate-placeholder">
                {mode === 'pin' ? '输入 4 位密码' : '输入答案'}
              </span>
            )}
          </div>

          <div className="pa-keypad">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button key={digit} type="button" className="pa-key" onClick={() => pressDigit(digit)}>
                {digit}
              </button>
            ))}
            <button type="button" className="pa-key pa-key--muted" onClick={clear}>
              清空
            </button>
            <button type="button" className="pa-key" onClick={() => pressDigit('0')}>
              0
            </button>
            <button
              type="button"
              className="pa-key pa-key--ok"
              onClick={submit}
              disabled={busy}
              aria-label="确认"
            >
              {busy ? '…' : <Check size={20} />}
            </button>
          </div>

          <p className={`pa-gate-msg ${isError ? '' : 'is-info'}`} role="status" aria-live="polite">
            {message}
          </p>

          <div className="pa-gate-foot">
            {mode === 'multiply' ? (
              <button type="button" className="pa-btn pa-btn--ghost pa-btn--sm" onClick={reroll}>
                <RefreshCw size={14} /> 换一道乘法题
              </button>
            ) : (
              <span className="pa-gate-hint">默认 PIN 1234，可在「家长设置」里修改</span>
            )}
            <button
              type="button"
              className="pa-btn pa-btn--ghost pa-btn--sm"
              onClick={backspace}
              disabled={!entry || busy}
            >
              <Delete size={14} /> 删一位
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ParentGate;
