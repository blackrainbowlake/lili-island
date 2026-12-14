import React, { useCallback, useEffect, useState } from 'react';
import {
  Cat,
  Eye,
  EyeOff,
  GraduationCap,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Volume2,
} from 'lucide-react';
import type { Stage, Subject, TtsMode } from '../../../shared/types';
import { adminApi } from '../api';
import type { AdminSettings } from '../api';
import { soundEngine } from '../audio/soundEngine';
import {
  clampNumber,
  errorMessage,
  STAGE_DETAIL,
  STAGES,
  SUBJECT_META,
  SUBJECTS,
  type NotifyFn,
} from './adminShared';

export interface SettingsTabProps {
  onDataChanged: () => void;
  notify: NotifyFn;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({ onDataChanged, notify }) => {
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [testingLang, setTestingLang] = useState<'zh-CN' | 'en-US' | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminApi.getSettings();
      setSettings(data);
    } catch (caught) {
      notify(errorMessage(caught, '读取家长设置失败'), 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const updateStage = (subject: Subject, stage: Stage) => {
    setSettings((prev) =>
      prev ? { ...prev, activeStages: { ...prev.activeStages, [subject]: stage } } : prev,
    );
  };

  const updateDailyLimit = (subject: Subject, raw: number) => {
    const value = clampNumber(Math.round(raw || 1), 1, 30);
    setSettings((prev) =>
      prev ? { ...prev, dailyLimits: { ...prev.dailyLimits, [subject]: value } } : prev,
    );
  };

  const updateAiTts = (field: keyof AdminSettings['aiTtsConfig'], value: string) => {
    setSettings((prev) =>
      prev
        ? {
            ...prev,
            aiTtsConfig: {
              ...prev.aiTtsConfig,
              [field]: value,
            },
          }
        : prev,
    );
  };

  const handleSave = async () => {
    if (!settings) return;
    if (!settings.catName.trim()) {
      notify('请给狸花猫起个可爱的名字', 'error');
      return;
    }
    if (!/^\d{4}$/.test(settings.pinCode.trim())) {
      notify('家长 PIN 密码需为 4 位数字（例如 1234）', 'error');
      return;
    }
    setSaving(true);
    try {
      const updated = await adminApi.updateSettings({
        catName: settings.catName.trim(),
        gradeProfile: settings.gradeProfile.trim() || '小学一年级上（第3个月）',
        pinCode: settings.pinCode.trim(),
        dailyLimits: settings.dailyLimits,
        activeStages: settings.activeStages,
        adaptiveDifficulty: settings.adaptiveDifficulty,
        ttsMode: settings.ttsMode,
        ttsRate: clampNumber(settings.ttsRate, 0.6, 1.3),
        aiTtsConfig: settings.aiTtsConfig,
      });
      setSettings(updated);
      soundEngine.configure({ ttsMode: updated.ttsMode, ttsRate: updated.ttsRate });
      onDataChanged();
      notify('家长设置已保存并生效', 'success');
    } catch (caught) {
      notify(errorMessage(caught, '保存设置失败'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestVoice = async (lang: 'zh-CN' | 'en-US') => {
    if (!settings) return;
    setTestingLang(lang);
    soundEngine.unlock();
    soundEngine.configure({ ttsMode: settings.ttsMode, ttsRate: settings.ttsRate });
    const sample =
      lang === 'zh-CN'
        ? `小朋友真棒！${settings.catName || '小狸'}今天陪你一起在呼噜岛学习！`
        : 'Great job! Welcome to Purr Island! Let us learn English together!';
    try {
      await soundEngine.speak(sample, lang);
      notify(
        lang === 'zh-CN'
          ? '已播放中文试听（若未配置云端 Key 会自动使用浏览器语音）'
          : '已播放英文试听（若未配置云端 Key 会自动使用浏览器语音）',
        'info',
      );
    } finally {
      setTestingLang(null);
    }
  };

  if (loading || !settings) {
    return (
      <div className="pa-card">
        <p className="pa-card-sub">正在加载呼噜岛进度与语音设置…</p>
      </div>
    );
  }

  return (
    <div className="pa-stack">
      {/* 1. 孩子档案与狸花猫信息 */}
      <section className="pa-section">
        <div className="pa-section-head">
          <div>
            <h3 className="pa-section-title">宠物档案与家长安全锁</h3>
            <p className="pa-section-sub">自定义狸花猫名字、一年级进度标注及家长后台 PIN 密码</p>
          </div>
          <button
            type="button"
            className="pa-btn pa-btn--ghost"
            onClick={() => void loadSettings()}
            disabled={saving}
          >
            <RefreshCw size={14} /> 刷新
          </button>
        </div>

        <div className="pa-card">
          <div className="pa-form-grid pa-form-grid--three">
            <label className="pa-field">
              <span className="pa-label">
                <Cat size={14} /> 狸花猫名字
              </span>
              <input
                className="pa-input"
                type="text"
                maxLength={12}
                value={settings.catName}
                onChange={(e) => setSettings({ ...settings, catName: e.target.value })}
                placeholder="例如：小狸"
              />
            </label>

            <label className="pa-field">
              <span className="pa-label">
                <GraduationCap size={14} /> 年级与学期标注
              </span>
              <input
                className="pa-input"
                type="text"
                maxLength={32}
                value={settings.gradeProfile}
                onChange={(e) => setSettings({ ...settings, gradeProfile: e.target.value })}
                placeholder="小学一年级上（第3个月）"
              />
            </label>

            <label className="pa-field">
              <span className="pa-label">家长 PIN 码（4 位数字）</span>
              <input
                className="pa-input"
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={settings.pinCode}
                onChange={(e) =>
                  setSettings({ ...settings, pinCode: e.target.value.replace(/\D/g, '').slice(0, 4) })
                }
                placeholder="1234"
              />
            </label>
          </div>
        </div>
      </section>

      {/* 2. 语/数/英阶段与每日上限 */}
      <section className="pa-section">
        <div className="pa-section-head">
          <div>
            <h3 className="pa-section-title">一年级学科阶段与每日题量控制</h3>
            <p className="pa-section-sub">
              孩子当前处于小学一年级上学期中后期，推荐默认停留在「第 2 阶」；配合自适应开关可按正确率柔和微调
            </p>
          </div>
        </div>

        <div className="pa-card">
          <div className="pa-switch-row">
            <div className="pa-switch-text">
              <p className="pa-switch-title">开启自适应难度调节</p>
              <p className="pa-switch-sub">
                连续 5 题首次答对自动升阶（最高 4 阶），连续 2 题答错自动温和降阶（最低 1 阶）
              </p>
            </div>
            <label className="pa-toggle">
              <input
                type="checkbox"
                checked={settings.adaptiveDifficulty}
                onChange={(e) =>
                  setSettings({ ...settings, adaptiveDifficulty: e.target.checked })
                }
              />
              <span className="pa-toggle-track" />
            </label>
          </div>

          <div className="pa-grid pa-grid--subjects" style={{ marginTop: 12 }}>
            {SUBJECTS.map((subject) => {
              const meta = SUBJECT_META[subject];
              const activeStage = settings.activeStages[subject];
              const dailyLimit = settings.dailyLimits[subject];
              return (
                <div key={subject} className="pa-card" style={{ padding: 14 }}>
                  <div className="pa-card-head" style={{ marginBottom: 10 }}>
                    <h4 className="pa-card-title">
                      <span>{meta.emoji}</span> {meta.label}
                    </h4>
                    <span className={`pa-badge pa-badge--${meta.tone}`}>第 {activeStage} 阶</span>
                  </div>

                  <div className="pa-stage-grid">
                    {STAGES.map((stage) => (
                      <button
                        key={stage}
                        type="button"
                        className={`pa-stage-card ${activeStage === stage ? 'is-active' : ''}`}
                        onClick={() => updateStage(subject, stage)}
                      >
                        <div className="pa-stage-card-top">
                          <span className="pa-stage-card-label">第 {stage} 阶</span>
                          {stage === 2 && <span className="pa-badge pa-badge--ok">当前推荐</span>}
                        </div>
                        <span className="pa-stage-card-detail">{STAGE_DETAIL[subject][stage]}</span>
                      </button>
                    ))}
                  </div>

                  <div className="pa-field" style={{ marginTop: 12 }}>
                    <span className="pa-label">
                      <SlidersHorizontal size={13} /> 每日任务上限（防止过度刷题）
                    </span>
                    <div className="pa-range-row">
                      <input
                        className="pa-range"
                        type="range"
                        min={1}
                        max={25}
                        step={1}
                        value={dailyLimit}
                        onChange={(e) => updateDailyLimit(subject, Number(e.target.value))}
                      />
                      <span className="pa-range-value">{dailyLimit} 题/天</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. 双轨语音（TTS）配置 */}
      <section className="pa-section">
        <div className="pa-section-head">
          <div>
            <h3 className="pa-section-title">双轨语音朗读（TTS）设置</h3>
            <p className="pa-section-sub">
              默认使用零配置离线浏览器中英文语音，也可切换为云端 AI 高拟真语音（断网或未填 Key 自动回退浏览器朗读）
            </p>
          </div>
          <div className="pa-section-aside">
            <button
              type="button"
              className="pa-btn pa-btn--ghost"
              disabled={testingLang !== null}
              onClick={() => void handleTestVoice('zh-CN')}
            >
              <Volume2 size={14} /> {testingLang === 'zh-CN' ? '播报中…' : '试听中文语音'}
            </button>
            <button
              type="button"
              className="pa-btn pa-btn--ghost"
              disabled={testingLang !== null}
              onClick={() => void handleTestVoice('en-US')}
            >
              <Volume2 size={14} /> {testingLang === 'en-US' ? '播报中…' : '试听英文语音'}
            </button>
          </div>
        </div>

        <div className="pa-card">
          <div className="pa-form-grid">
            <div className="pa-field">
              <span className="pa-label">语音引擎模式</span>
              <div className="pa-seg" style={{ margin: 0 }}>
                {(
                  [
                    { id: 'browser', label: '浏览器离线语音（默认免费）' },
                    { id: 'ai_tts', label: 'AI 云端高拟真语音' },
                  ] as Array<{ id: TtsMode; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`pa-seg-btn ${settings.ttsMode === item.id ? 'is-active' : ''}`}
                    onClick={() => setSettings({ ...settings, ttsMode: item.id })}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pa-field">
              <span className="pa-label">儿童朗读语速（推荐 0.85x ~ 0.95x）</span>
              <div className="pa-range-row">
                <input
                  className="pa-range"
                  type="range"
                  min={0.6}
                  max={1.3}
                  step={0.05}
                  value={settings.ttsRate}
                  onChange={(e) =>
                    setSettings({ ...settings, ttsRate: Number(Number(e.target.value).toFixed(2)) })
                  }
                />
                <span className="pa-range-value">{settings.ttsRate.toFixed(2)}x</span>
              </div>
            </div>
          </div>

          {settings.ttsMode === 'ai_tts' && (
            <div className="pa-form-grid" style={{ marginTop: 14 }}>
              <label className="pa-field">
                <span className="pa-label">OpenAI 兼容 TTS Base URL</span>
                <input
                  className="pa-input"
                  type="url"
                  value={settings.aiTtsConfig.baseUrl}
                  onChange={(e) => updateAiTts('baseUrl', e.target.value)}
                  placeholder="https://api.openai.com/v1"
                />
              </label>

              <label className="pa-field">
                <span className="pa-label">API Key</span>
                <div className="pa-input-group">
                  <input
                    className="pa-input"
                    type={showKey ? 'text' : 'password'}
                    value={settings.aiTtsConfig.apiKey}
                    onChange={(e) => updateAiTts('apiKey', e.target.value)}
                    placeholder="sk-..."
                  />
                  <button
                    type="button"
                    className="pa-input-affix"
                    onClick={() => setShowKey((prev) => !prev)}
                    aria-label="切换密钥显示"
                  >
                    {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>

              <label className="pa-field">
                <span className="pa-label">语音模型名称</span>
                <input
                  className="pa-input"
                  type="text"
                  value={settings.aiTtsConfig.model}
                  onChange={(e) => updateAiTts('model', e.target.value)}
                  placeholder="gpt-4o-mini-tts / tts-1"
                />
              </label>

              <div className="pa-form-grid">
                <label className="pa-field">
                  <span className="pa-label">中文音色</span>
                  <input
                    className="pa-input"
                    type="text"
                    value={settings.aiTtsConfig.voiceZh}
                    onChange={(e) => updateAiTts('voiceZh', e.target.value)}
                    placeholder="alloy / nova"
                  />
                </label>
                <label className="pa-field">
                  <span className="pa-label">英文音色</span>
                  <input
                    className="pa-input"
                    type="text"
                    value={settings.aiTtsConfig.voiceEn}
                    onChange={(e) => updateAiTts('voiceEn', e.target.value)}
                    placeholder="nova / shimmer"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="pa-savebar">
        <button
          type="button"
          className="pa-btn pa-btn--primary"
          disabled={saving}
          onClick={() => void handleSave()}
        >
          <Save size={15} /> {saving ? '保存中…' : '保存全部设置'}
        </button>
      </div>
    </div>
  );
};
