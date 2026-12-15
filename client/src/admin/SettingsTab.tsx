import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cat,
  Eye,
  EyeOff,
  ExternalLink,
  Gauge,
  GraduationCap,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import type { Stage, Subject, TtsMode } from '../../../shared/types';
import { adminApi } from '../api';
import type { AdminSettings, CustomCatModelStatus } from '../api';
import { soundEngine } from '../audio/soundEngine';
import {
  clampNumber,
  errorMessage,
  formatDateTime,
  STAGE_DETAIL,
  STAGES,
  SUBJECT_META,
  SUBJECTS,
  type NotifyFn,
} from './adminShared';

export type RenderQualityMode = 'high' | 'eco';

const QUALITY_STORAGE_KEY = 'purr_island_quality';
const MAX_CUSTOM_GLB_BYTES = 25 * 1024 * 1024;

function readQualityMode(): RenderQualityMode {
  try {
    return window.localStorage.getItem(QUALITY_STORAGE_KEY) === 'eco' ? 'eco' : 'high';
  } catch {
    return 'high';
  }
}

function formatSizeKb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  const kb = bytes / 1024;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(kb))} KB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取本地 .glb 文件失败'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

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
  const [qualityMode, setQualityMode] = useState<RenderQualityMode>(() => readQualityMode());
  const [catModel, setCatModel] = useState<CustomCatModelStatus>({
    exists: false,
    sizeBytes: 0,
    updatedAt: null,
  });
  const [catModelBusy, setCatModelBusy] = useState(false);
  const [catModelError, setCatModelError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const loadCatModelStatus = useCallback(async () => {
    try {
      const status = await adminApi.getCustomCatModel();
      setCatModel(status);
      setCatModelError('');
    } catch (caught) {
      setCatModelError(errorMessage(caught, '读取自定义小狸模型状态失败'));
    }
  }, []);

  useEffect(() => {
    void loadSettings();
    void loadCatModelStatus();
  }, [loadSettings, loadCatModelStatus]);

  const applyQualityMode = (mode: RenderQualityMode) => {
    setQualityMode(mode);
    try {
      window.localStorage.setItem(QUALITY_STORAGE_KEY, mode);
    } catch {
      /* 浏览器禁用存储时仅本次生效 */
    }
    window.dispatchEvent(new CustomEvent('purr-quality-change', { detail: mode }));
    notify(
      mode === 'high'
        ? '已切换到高画质柔光 Bloom + 动态微生态模式'
        : '已切换到流畅省电模式（适合低配置设备）',
      'success',
    );
  };

  const handleCatModelFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.glb')) {
      setCatModelError('请选择 .glb 格式的二进制 3D 模型文件');
      notify('请选择 .glb 格式的二进制 3D 模型文件', 'error');
      return;
    }
    if (file.size <= 12) {
      setCatModelError('文件内容过短，不是有效的 .glb 模型');
      notify('文件内容过短，不是有效的 .glb 模型', 'error');
      return;
    }
    if (file.size > MAX_CUSTOM_GLB_BYTES) {
      setCatModelError('模型文件超过 25MB 上限，请压缩后再上传');
      notify('模型文件超过 25MB 上限，请压缩后再上传', 'error');
      return;
    }
    setCatModelBusy(true);
    setCatModelError('');
    try {
      const dataBase64 = await readFileAsBase64(file);
      const status = await adminApi.uploadCustomCatModel(dataBase64, file.name);
      setCatModel(status);
      window.dispatchEvent(new CustomEvent('purr-cat-model-change'));
      onDataChanged();
      notify(`自定义高清小狸模型已生效（${formatSizeKb(status.sizeBytes)}）`, 'success');
    } catch (caught) {
      const message = errorMessage(caught, '上传自定义小狸模型失败');
      setCatModelError(message);
      notify(message, 'error');
    } finally {
      setCatModelBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleResetCatModel = async () => {
    setCatModelBusy(true);
    setCatModelError('');
    try {
      const status = await adminApi.deleteCustomCatModel();
      setCatModel(status);
      window.dispatchEvent(new CustomEvent('purr-cat-model-change'));
      onDataChanged();
      notify('已恢复内置默认小狸模型', 'success');
    } catch (caught) {
      const message = errorMessage(caught, '恢复默认小狸模型失败');
      setCatModelError(message);
      notify(message, 'error');
    } finally {
      setCatModelBusy(false);
    }
  };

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

      {/* 4. 3D 画面质感与高清小狸模型替换 */}
      <section className="pa-section">
        <div className="pa-section-head">
          <div>
            <h3 className="pa-section-title">3D 画面质感与高清小狸模型替换（100% 免费方案）</h3>
            <p className="pa-section-sub">
              实时调节渲染画质模式，或上传免费图生 3D 得到的高清 .glb 小狸模型，一键替换内置柔化版
            </p>
          </div>
          <div className="pa-section-aside">
            <button
              type="button"
              className="pa-btn pa-btn--ghost pa-btn--sm"
              disabled={catModelBusy}
              onClick={() => void loadCatModelStatus()}
            >
              <RefreshCw size={13} /> 刷新模型状态
            </button>
          </div>
        </div>

        <div className="pa-card">
          <div className="pa-card-head" style={{ marginBottom: 10 }}>
            <div>
              <h4 className="pa-card-title">
                <Gauge size={15} /> 渲染画质模式切换
              </h4>
              <p className="pa-card-sub">
                高画质模式开启柔光 Bloom 与动态微生态；流畅省电模式关闭高耗能特效，适合低配平板
              </p>
            </div>
            <span
              className={`pa-badge ${
                qualityMode === 'high' ? 'pa-badge--indigo' : 'pa-badge--teal'
              }`}
            >
              {qualityMode === 'high' ? '高画质柔光 Bloom' : '流畅省电模式'}
            </span>
          </div>

          <div className="pa-seg" style={{ margin: 0 }}>
            {(
              [
                { id: 'high', label: '高画质模式（柔光 Bloom + 动态微生态）' },
                { id: 'eco', label: '流畅省电模式（轻量渲染）' },
              ] as Array<{ id: RenderQualityMode; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                className={`pa-seg-btn ${qualityMode === item.id ? 'is-active' : ''}`}
                onClick={() => applyQualityMode(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="pa-card" style={{ marginTop: 12 }}>
          <div className="pa-card-head" style={{ marginBottom: 10 }}>
            <div>
              <h4 className="pa-card-title">
                <Cat size={15} /> 自定义 3D 小狸 .glb 模型管理
              </h4>
              <p className="pa-card-sub">
                {catModel.exists
                  ? `当前使用：自定义高清 .glb 模型（${formatSizeKb(catModel.sizeBytes)}）`
                  : '当前使用：内置柔化版小狸'}
                {catModel.exists && catModel.updatedAt
                  ? ` · 更新于 ${formatDateTime(catModel.updatedAt)}`
                  : ''}
              </p>
            </div>
            <span
              className={`pa-badge ${catModel.exists ? 'pa-badge--ok' : 'pa-badge--slate'}`}
            >
              {catModel.exists ? '自定义模型生效中' : '内置柔化版'}
            </span>
          </div>

          {catModelError && (
            <div className="pa-note pa-note--error" style={{ marginBottom: 12 }}>
              <span>{catModelError}</span>
            </div>
          )}

          <div className="pa-inline" style={{ flexWrap: 'wrap', gap: 10 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".glb"
              style={{ display: 'none' }}
              onChange={(e) => void handleCatModelFile(e.target.files?.[0])}
            />
            <button
              type="button"
              className="pa-btn pa-btn--primary"
              disabled={catModelBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} /> {catModelBusy ? '正在处理模型…' : '上传 .glb 高清小狸模型'}
            </button>
            <button
              type="button"
              className="pa-btn pa-btn--danger"
              disabled={catModelBusy || !catModel.exists}
              onClick={() => void handleResetCatModel()}
            >
              <Trash2 size={14} /> 恢复内置默认小狸
            </button>
            <span className="pa-badge pa-badge--slate">支持 .glb · 最大 25MB</span>
          </div>

          <div className="pa-note" style={{ marginTop: 12, flexDirection: 'column', gap: 6 }}>
            <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={14} /> 3 步免费自制高清小狸 3D 模型（100% 免费方案）
            </strong>
            <span>
              1. 打开电脑里的 <strong>assets_preview/cat_concept_*.png</strong> 概念图，或任意一张小狸参考图；
            </span>
            <span>
              2. 访问免费 <strong>腾讯混元 3D</strong>（
              <a
                href="https://3d.hunyuan.tencent.com"
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--pa-indigo)', fontWeight: 650 }}
              >
                https://3d.hunyuan.tencent.com <ExternalLink size={11} style={{ verticalAlign: -1 }} />
              </a>
              ），选择「图生 3D」并开启「自动绑骨」；
            </span>
            <span>
              3. 导出 <strong>.glb</strong> 文件后回到这里点击「上传 .glb 高清小狸模型」，即可一键换装！
            </span>
          </div>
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
