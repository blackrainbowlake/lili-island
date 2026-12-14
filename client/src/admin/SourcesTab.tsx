import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Layers,
  Link2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  AiGenerateResponse,
  ExternalSyncResponse,
  QuestionItem,
  QuestionSource,
  QuestionSourceType,
  Stage,
  Subject,
} from '../../../shared/types';
import { adminApi } from '../api';
import {
  CREATABLE_SOURCE_TYPES,
  DEMO_EXTERNAL_FEED_URL,
  errorMessage,
  formatDateTime,
  SOURCE_TYPE_META,
  STAGE_DETAIL,
  STAGES,
  SUBJECT_META,
  SUBJECTS,
  type NotifyFn,
} from './adminShared';

export interface SourcesTabProps {
  onDataChanged: () => void;
  notify: NotifyFn;
}

type ProviderFormat = 'openai' | 'gemini';

interface SourceDraft {
  name: string;
  enabled: boolean;
  subjects: Subject[];
  weight: number;
  config: QuestionSource['config'];
}

interface ProviderPreset {
  label: string;
  providerFormat: ProviderFormat;
  baseUrl: string;
  model: string;
}

const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    label: 'DeepSeek',
    providerFormat: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    label: 'OpenAI',
    providerFormat: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    label: 'Gemini',
    providerFormat: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.0-flash',
  },
];

function toDraft(source: QuestionSource): SourceDraft {
  return {
    name: source.name,
    enabled: source.enabled,
    subjects: [...source.subjects],
    weight: source.weight,
    config: { ...source.config },
  };
}

function draftSignature(draft: SourceDraft): string {
  return JSON.stringify({
    name: draft.name.trim(),
    enabled: draft.enabled,
    subjects: [...draft.subjects].sort(),
    weight: Math.round(draft.weight),
    config: draft.config,
  });
}

/* ------------------------------------------------------------------ */
/* Question preview                                                    */
/* ------------------------------------------------------------------ */

const QuestionPreview: React.FC<{ question: QuestionItem; saved: boolean }> = ({
  question,
  saved,
}) => {
  const meta = SUBJECT_META[question.subject];
  return (
    <div className="pa-preview">
      <div className="pa-preview-head">
        <span className={`pa-badge pa-badge--${meta.tone}`}>{meta.label}</span>
        <span className="pa-badge pa-badge--slate">阶段 {question.stage}</span>
        <span className="pa-badge">{question.knowledgeTag}</span>
        {saved && <span className="pa-badge pa-badge--ok">已入库</span>}
      </div>
      <p className="pa-preview-prompt">{question.prompt}</p>
      <div className="pa-preview-opts">
        {question.options.map((option) => (
          <span
            key={option.id}
            className={`pa-preview-opt ${option.id === question.answer ? 'is-answer' : ''}`}
          >
            {option.emoji && <span aria-hidden="true">{option.emoji}</span>}
            {option.label}
          </span>
        ))}
      </div>
      {question.hint && <span className="pa-preview-foot">提示：{question.hint}</span>}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Source card                                                         */
/* ------------------------------------------------------------------ */

interface SourceCardProps {
  source: QuestionSource;
  refresh: () => Promise<void>;
  onSaved: (source: QuestionSource) => void;
  onDeleted: (id: string) => void;
  onDataChanged: () => void;
  notify: NotifyFn;
}

const SourceCard: React.FC<SourceCardProps> = ({
  source,
  refresh,
  onSaved,
  onDeleted,
  onDataChanged,
  notify,
}) => {
  const [draft, setDraft] = useState<SourceDraft>(() => toDraft(source));
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showKey, setShowKey] = useState(false);

  const [aiSubject, setAiSubject] = useState<Subject>('math');
  const [aiStage, setAiStage] = useState<Stage>(2);
  const [aiCount, setAiCount] = useState(3);
  const [aiFocus, setAiFocus] = useState(true);
  const [aiTopic, setAiTopic] = useState('');
  const [aiSaveDirectly, setAiSaveDirectly] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiResult, setAiResult] = useState<AiGenerateResponse | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [syncBusy, setSyncBusy] = useState(false);
  const [syncResult, setSyncResult] = useState<ExternalSyncResponse | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(toDraft(source));
  }, [source]);

  const meta = SOURCE_TYPE_META[source.type];
  const isDirty = useMemo(() => draftSignature(draft) !== draftSignature(toDraft(source)), [draft, source]);

  const patchConfig = useCallback((patch: Partial<QuestionSource['config']>) => {
    setDraft((previous) => ({ ...previous, config: { ...previous.config, ...patch } }));
  }, []);

  const toggleSubject = useCallback((subject: Subject) => {
    setDraft((previous) => {
      if (previous.subjects.includes(subject)) {
        if (previous.subjects.length <= 1) return previous;
        return { ...previous, subjects: previous.subjects.filter((item) => item !== subject) };
      }
      return { ...previous, subjects: [...previous.subjects, subject] };
    });
  }, []);

  const persist = useCallback(async (): Promise<boolean> => {
    setSaving(true);
    try {
      const updated = await adminApi.updateSource(source.id, {
        name: draft.name.trim() || source.name,
        enabled: draft.enabled,
        subjects: draft.subjects,
        weight: draft.weight,
        config: draft.config,
      });
      onSaved(updated);
      return true;
    } catch (caught) {
      notify(errorMessage(caught, '保存题源失败，请稍后再试'), 'error');
      return false;
    } finally {
      setSaving(false);
    }
  }, [draft, notify, onSaved, source.id, source.name]);

  const handleSave = useCallback(async () => {
    if (await persist()) notify(`「${draft.name.trim() || source.name}」已保存`);
  }, [draft.name, notify, persist, source.name]);

  const handleDelete = useCallback(async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    try {
      await adminApi.deleteSource(source.id);
      notify(`「${source.name}」已删除`);
      onDeleted(source.id);
    } catch (caught) {
      notify(errorMessage(caught, '删除题源失败'), 'error');
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  }, [confirmDelete, notify, onDeleted, source.id, source.name]);

  const handleAiGenerate = useCallback(async () => {
    setAiBusy(true);
    setAiError(null);
    try {
      const result = await adminApi.aiGenerate(source.id, {
        subject: aiSubject,
        stage: aiStage,
        count: aiCount,
        focusWeakPoints: aiFocus,
        topicHint: aiTopic.trim() || undefined,
        saveDirectly: aiSaveDirectly,
      });
      setAiResult(result);
      if (result.savedCount > 0) {
        notify(`AI 出题完成，已入库 ${result.savedCount} 道新题`, 'success');
        onDataChanged();
        await refresh();
      } else {
        notify(result.message || 'AI 出题完成，可先预览再决定是否入库', result.usedFallbackMock ? 'info' : 'success');
      }
    } catch (caught) {
      setAiError(errorMessage(caught, 'AI 出题失败，请检查 API 配置后重试'));
    } finally {
      setAiBusy(false);
    }
  }, [aiCount, aiFocus, aiSaveDirectly, aiStage, aiSubject, aiTopic, notify, onDataChanged, refresh, source.id]);

  const handleSync = useCallback(async () => {
    if (!(await persist())) return;
    setSyncBusy(true);
    setSyncError(null);
    try {
      const result = await adminApi.syncExternal(source.id);
      setSyncResult(result);
      notify(`外部题源同步完成，新增 ${result.syncedCount} 道题`, 'success');
      onDataChanged();
      await refresh();
    } catch (caught) {
      setSyncError(errorMessage(caught, '拉取失败，请检查 URL 是否可访问'));
    } finally {
      setSyncBusy(false);
    }
  }, [notify, onDataChanged, persist, refresh, source.id]);

  return (
    <article className={`pa-source ${draft.enabled ? 'is-enabled' : ''}`}>
      <header className="pa-source-head">
        <span className={`pa-source-icon pa-source-icon--${source.type}`} aria-hidden="true">
          {meta.emoji}
        </span>
        <div className="pa-source-heading">
          <div className="pa-source-title">
            <h4 className="pa-source-name">{source.name}</h4>
            <span className={`pa-badge pa-badge--${meta.tone}`}>{meta.label}</span>
            {isDirty && <span className="pa-badge pa-badge--amber">有未保存修改</span>}
            {!draft.enabled && <span className="pa-badge pa-badge--slate">已停用</span>}
          </div>
          <div className="pa-source-meta">
            <span>题库 {source.questionCount ?? 0} 道</span>
            <span aria-hidden="true">·</span>
            <span>最近同步 {formatDateTime(source.lastSyncedAt)}</span>
            {source.type === 'builtin' && (
              <>
                <span aria-hidden="true">·</span>
                <span>系统内置，不可删除</span>
              </>
            )}
          </div>
        </div>
        <div className="pa-source-head-side">
          <label className="pa-toggle" title={draft.enabled ? '停用该题源' : '启用该题源'}>
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(event) => setDraft((previous) => ({ ...previous, enabled: event.target.checked }))}
              aria-label={`${source.name} 启用开关`}
            />
            <span className="pa-toggle-track" aria-hidden="true" />
          </label>
          {source.type !== 'builtin' && (
            <button
              type="button"
              className={`pa-btn pa-btn--sm ${confirmDelete ? 'pa-btn--danger' : 'pa-btn--ghost'}`}
              onClick={() => void handleDelete()}
              disabled={deleting}
              title={confirmDelete ? '再点一次确认删除' : '删除该题源'}
            >
              <Trash2 size={14} /> {confirmDelete ? '确认删除？' : '删除'}
            </button>
          )}
        </div>
      </header>

      <div className="pa-source-body">
        <p className="pa-help">{meta.hint}</p>

        <div className="pa-source-grid">
          <div className="pa-source-block">
            <label className="pa-field">
              <span className="pa-label">题源名称</span>
              <input
                className="pa-input"
                value={draft.name}
                onChange={(event) => setDraft((previous) => ({ ...previous, name: event.target.value }))}
                maxLength={40}
              />
            </label>

            <div className="pa-field">
              <span className="pa-label">适用科目</span>
              <div className="pa-inline">
                {SUBJECTS.map((subject) => (
                  <label
                    key={subject}
                    className={`pa-check ${draft.subjects.includes(subject) ? 'is-checked' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={draft.subjects.includes(subject)}
                      onChange={() => toggleSubject(subject)}
                    />
                    {SUBJECT_META[subject].emoji} {SUBJECT_META[subject].label}
                  </label>
                ))}
              </div>
              <span className="pa-help">至少保留一科；只抽取勾选科目的题目。</span>
            </div>
          </div>

          <div className="pa-source-block">
            <div className="pa-field">
              <span className="pa-label">
                抽取权重 <span className="pa-badge pa-badge--slate">{draft.weight}</span>
              </span>
              <div className="pa-range-row">
                <input
                  className="pa-range"
                  type="range"
                  min={1}
                  max={100}
                  step={1}
                  value={draft.weight}
                  onChange={(event) =>
                    setDraft((previous) => ({ ...previous, weight: Number(event.target.value) }))
                  }
                />
                <span className="pa-range-value">{draft.weight}</span>
              </div>
              <span className="pa-help">
                多个题源同时启用时按权重比例抽题。例如 A=70、B=30，则约 7:3 出题。
              </span>
            </div>

            <div className="pa-stat-inline">
              <span className="pa-stat-pill">
                题库 <strong>{source.questionCount ?? 0}</strong> 道
              </span>
              <span className={`pa-stat-pill`}>
                状态 <strong style={{ color: draft.enabled ? '#0f766e' : '#64748b' }}>
                  {draft.enabled ? '启用中' : '已停用'}
                </strong>
              </span>
            </div>
          </div>
        </div>

        {source.type === 'ai' && (
          <div className="pa-panel pa-panel--ai">
            <div className="pa-panel-head">
              <div>
                <h5 className="pa-panel-title">
                  <Sparkles size={15} /> AI 动态出题配置
                </h5>
                <p className="pa-panel-sub">
                  兼容 OpenAI 与 Gemini 接口格式；未填写 API Key 时会自动使用离线示范题，方便先体验流程。
                </p>
              </div>
              <span className="pa-badge pa-badge--violet">
                {draft.config.providerFormat === 'gemini' ? 'Gemini 格式' : 'OpenAI 格式'}
              </span>
            </div>

            <div className="pa-form-grid">
              <label className="pa-field">
                <span className="pa-label">接口格式</span>
                <select
                  className="pa-select"
                  value={draft.config.providerFormat ?? 'openai'}
                  onChange={(event) =>
                    patchConfig({ providerFormat: event.target.value as ProviderFormat })
                  }
                >
                  <option value="openai">openai（DeepSeek / OpenAI 兼容）</option>
                  <option value="gemini">gemini（Google Gemini）</option>
                </select>
              </label>

              <label className="pa-field">
                <span className="pa-label">模型 model</span>
                <input
                  className="pa-input"
                  value={draft.config.model ?? ''}
                  onChange={(event) => patchConfig({ model: event.target.value })}
                  placeholder="deepseek-chat / gpt-4o-mini / gemini-2.0-flash"
                />
              </label>

              <div className="pa-field pa-span-2">
                <span className="pa-label">Base URL</span>
                <input
                  className="pa-input"
                  value={draft.config.baseUrl ?? ''}
                  onChange={(event) => patchConfig({ baseUrl: event.target.value })}
                  placeholder="https://api.deepseek.com/v1"
                />
                <div className="pa-preset-row">
                  {PROVIDER_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      className="pa-chip pa-chip-btn"
                      onClick={() =>
                        patchConfig({
                          providerFormat: preset.providerFormat,
                          baseUrl: preset.baseUrl,
                          model: preset.model,
                        })
                      }
                    >
                      一键填入 {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="pa-field pa-span-2">
                <span className="pa-label">API Key</span>
                <div className="pa-input-group">
                  <input
                    className="pa-input"
                    type={showKey ? 'text' : 'password'}
                    value={draft.config.apiKey ?? ''}
                    onChange={(event) => patchConfig({ apiKey: event.target.value })}
                    placeholder="sk-…（留空则走离线示范题）"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    className="pa-input-affix"
                    onClick={() => setShowKey((previous) => !previous)}
                    aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                    title={showKey ? '隐藏' : '显示'}
                  >
                    {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>

              <label className="pa-switch-row pa-span-2">
                <span className="pa-switch-text">
                  <span className="pa-switch-title">自动审核通过</span>
                  <span className="pa-switch-sub">
                    开启后 AI 生成的题目直接进入游戏题库；关闭则先存为待审核状态。
                  </span>
                </span>
                <span className="pa-toggle">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.config.autoApprove)}
                    onChange={(event) => patchConfig({ autoApprove: event.target.checked })}
                  />
                  <span className="pa-toggle-track" aria-hidden="true" />
                </span>
              </label>
            </div>

            <div style={{ marginTop: 14 }}>
              <div className="pa-panel-head">
                <div>
                  <h5 className="pa-panel-title">
                    <Wand2 size={15} /> AI 立即出题
                  </h5>
                  <p className="pa-panel-sub">选好科目、阶段和数量，马上生成可预览的新题。</p>
                </div>
              </div>

              <div className="pa-form-grid pa-form-grid--three">
                <label className="pa-field">
                  <span className="pa-label">科目</span>
                  <select
                    className="pa-select"
                    value={aiSubject}
                    onChange={(event) => setAiSubject(event.target.value as Subject)}
                  >
                    {SUBJECTS.map((subject) => (
                      <option key={subject} value={subject}>
                        {SUBJECT_META[subject].label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="pa-field">
                  <span className="pa-label">阶段</span>
                  <select
                    className="pa-select"
                    value={aiStage}
                    onChange={(event) => setAiStage(Number(event.target.value) as Stage)}
                  >
                    {STAGES.map((stage) => (
                      <option key={stage} value={stage}>
                        阶段 {stage}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="pa-field">
                  <span className="pa-label">生成数量</span>
                  <input
                    className="pa-input"
                    type="number"
                    min={1}
                    max={10}
                    value={aiCount}
                    onChange={(event) =>
                      setAiCount(Math.min(10, Math.max(1, Number(event.target.value) || 1)))
                    }
                  />
                </label>

                <label className="pa-field pa-span-2">
                  <span className="pa-label">知识点提示（可选）</span>
                  <input
                    className="pa-input"
                    value={aiTopic}
                    onChange={(event) => setAiTopic(event.target.value)}
                    placeholder="例如：20 以内进位加法凑十法 / 一年级古诗《江南》"
                    maxLength={80}
                  />
                </label>

                <div className="pa-field">
                  <span className="pa-label">阶段说明</span>
                  <span className="pa-help">{STAGE_DETAIL[aiSubject][aiStage]}</span>
                </div>
              </div>

              <div className="pa-inline" style={{ marginTop: 10 }}>
                <label className={`pa-check ${aiFocus ? 'is-checked' : ''}`}>
                  <input
                    type="checkbox"
                    checked={aiFocus}
                    onChange={(event) => setAiFocus(event.target.checked)}
                  />
                  聚焦薄弱知识点
                </label>
                <label className={`pa-check ${aiSaveDirectly ? 'is-checked' : ''}`}>
                  <input
                    type="checkbox"
                    checked={aiSaveDirectly}
                    onChange={(event) => setAiSaveDirectly(event.target.checked)}
                  />
                  生成后直接入库
                </label>
                <button
                  type="button"
                  className="pa-btn pa-btn--primary"
                  onClick={() => void handleAiGenerate()}
                  disabled={aiBusy}
                  style={{ marginLeft: 'auto' }}
                >
                  {aiBusy ? <span className="pa-spinner" aria-hidden="true" /> : <Wand2 size={15} />}
                  {aiBusy ? 'AI 正在出题…' : 'AI 立即出题'}
                </button>
              </div>

              {aiError && (
                <div className="pa-note pa-note--error" style={{ marginTop: 10 }}>
                  {aiError}
                </div>
              )}

              {aiResult && (
                <div style={{ marginTop: 10 }}>
                  {aiResult.usedFallbackMock ? (
                    <div className="pa-note pa-note--warn">
                      <CheckCircle2 size={15} />
                      <span>
                        <strong>当前为离线示范模式</strong>：没有可用的 API Key，或请求未成功，系统已使用内置的一年级示范题。
                        填好 Base URL 与 API Key 后重新生成，就会调用真实模型。
                      </span>
                    </div>
                  ) : (
                    <div className="pa-note pa-note--ok">
                      <CheckCircle2 size={15} />
                      <span>{aiResult.message || 'AI 出题成功。'}</span>
                    </div>
                  )}

                  {aiResult.generated.length > 0 && (
                    <>
                      <p className="pa-help" style={{ margin: '10px 0 0' }}>
                        预览 {aiResult.generated.length} 道 · 已入库 {aiResult.savedCount} 道
                      </p>
                      <div className="pa-preview-grid">
                        {aiResult.generated.map((question) => (
                          <QuestionPreview
                            key={question.id}
                            question={question}
                            saved={Boolean(question.approved)}
                          />
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {source.type === 'external_url' && (
          <div className="pa-panel pa-panel--external">
            <div className="pa-panel-head">
              <div>
                <h5 className="pa-panel-title">
                  <Link2 size={15} /> 外部题库同步
                </h5>
                <p className="pa-panel-sub">
                  填一个返回 JSON 题目数组的地址，点「立即拉取同步」把题目搬进小岛题库。
                </p>
              </div>
              <span className="pa-badge pa-badge--amber">最近同步 {formatDateTime(source.lastSyncedAt)}</span>
            </div>

            <label className="pa-field">
              <span className="pa-label">externalUrl</span>
              <input
                className="pa-input"
                value={draft.config.externalUrl ?? ''}
                onChange={(event) => patchConfig({ externalUrl: event.target.value })}
                placeholder="https://example.com/questions.json"
                spellCheck={false}
              />
            </label>

            <div className="pa-inline" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="pa-chip pa-chip-btn"
                onClick={() => patchConfig({ externalUrl: DEMO_EXTERNAL_FEED_URL })}
              >
                填入内置示范题库 URL
              </button>
              <button
                type="button"
                className="pa-btn pa-btn--teal"
                onClick={() => void handleSync()}
                disabled={syncBusy || saving}
                style={{ marginLeft: 'auto' }}
              >
                {syncBusy ? <span className="pa-spinner" aria-hidden="true" /> : <RefreshCw size={15} />}
                {syncBusy ? '正在同步…' : '立即拉取同步'}
              </button>
            </div>
            <p className="pa-help" style={{ marginTop: 6 }}>
              示范地址：<code>{DEMO_EXTERNAL_FEED_URL}</code>（需本地后端已启动）
            </p>

            {syncError && (
              <div className="pa-note pa-note--error" style={{ marginTop: 10 }}>
                {syncError}
              </div>
            )}

            {syncResult && (
              <div className="pa-note pa-note--ok" style={{ marginTop: 10 }}>
                <CheckCircle2 size={15} />
                <span>
                  已同步 <strong>{syncResult.syncedCount}</strong> 道题 · 来源「{syncResult.sourceName}」·
                  {formatDateTime(new Date().toISOString())}
                  <br />
                  {syncResult.message}
                </span>
              </div>
            )}
          </div>
        )}

        <div className="pa-source-foot">
          <span className="pa-help">{isDirty ? '修改还没有保存哦。' : '所有修改均已保存。'}</span>
          <div className="pa-inline">
            {isDirty && (
              <button
                type="button"
                className="pa-btn pa-btn--ghost pa-btn--sm"
                onClick={() => setDraft(toDraft(source))}
                disabled={saving}
              >
                撤销修改
              </button>
            )}
            <button
              type="button"
              className="pa-btn pa-btn--primary"
              onClick={() => void handleSave()}
              disabled={saving || !isDirty}
            >
              {saving ? <span className="pa-spinner" aria-hidden="true" /> : <Save size={15} />}
              {saving ? '保存中…' : '保存题源'}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};

/* ------------------------------------------------------------------ */
/* New source modal                                                    */
/* ------------------------------------------------------------------ */

interface NewSourceModalProps {
  onClose: () => void;
  onCreated: (source: QuestionSource) => void;
  notify: NotifyFn;
}

const NewSourceModal: React.FC<NewSourceModalProps> = ({ onClose, onCreated, notify }) => {
  const [type, setType] = useState<QuestionSourceType>('custom');
  const [name, setName] = useState('');
  const [subjects, setSubjects] = useState<Subject[]>(['math', 'chinese', 'english']);
  const [weight, setWeight] = useState(50);
  const [providerFormat, setProviderFormat] = useState<ProviderFormat>('openai');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [autoApprove, setAutoApprove] = useState(false);
  const [externalUrl, setExternalUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const typeMeta = SOURCE_TYPE_META[type];

  const toggleSubject = (subject: Subject) => {
    setSubjects((previous) => {
      if (previous.includes(subject)) {
        if (previous.length <= 1) return previous;
        return previous.filter((item) => item !== subject);
      }
      return [...previous, subject];
    });
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload: Partial<QuestionSource> = {
        name: name.trim() || `新的${typeMeta.label}题源`,
        type,
        subjects,
        enabled: true,
        weight,
        config:
          type === 'ai'
            ? {
                providerFormat,
                baseUrl: baseUrl.trim() || undefined,
                apiKey: apiKey.trim() || undefined,
                model: model.trim() || undefined,
                autoApprove,
              }
            : type === 'external_url'
              ? { externalUrl: externalUrl.trim() || DEMO_EXTERNAL_FEED_URL }
              : {},
      };
      const created = await adminApi.createSource(payload);
      notify(`题源「${created.name}」已创建`);
      onCreated(created);
    } catch (caught) {
      setError(errorMessage(caught, '创建题源失败，请稍后再试'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pa-modal" role="presentation" onClick={onClose}>
      <div
        className="pa-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="新增题源"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="pa-modal-head">
          <div>
            <h3 className="pa-modal-title">新增题源</h3>
            <p className="pa-modal-sub">新题源默认启用，创建后还可以继续调整权重与配置</p>
          </div>
          <button type="button" className="pa-btn pa-btn--ghost pa-btn--sm" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="pa-modal-body pa-stack">
          <div className="pa-field">
            <span className="pa-label">题源类型</span>
            <div className="pa-inline">
              {CREATABLE_SOURCE_TYPES.map((option) => {
                const optionMeta = SOURCE_TYPE_META[option];
                return (
                  <button
                    key={option}
                    type="button"
                    className={`pa-chip pa-chip-btn ${type === option ? 'is-active' : ''}`}
                    onClick={() => setType(option)}
                  >
                    {optionMeta.emoji} {optionMeta.label}
                  </button>
                );
              })}
            </div>
            <span className="pa-help">{typeMeta.hint}</span>
          </div>

          <label className="pa-field">
            <span className="pa-label">题源名称</span>
            <input
              className="pa-input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={`例如：${typeMeta.label}·我的题库`}
              maxLength={40}
            />
          </label>

          <div className="pa-field">
            <span className="pa-label">适用科目</span>
            <div className="pa-inline">
              {SUBJECTS.map((subject) => (
                <label
                  key={subject}
                  className={`pa-check ${subjects.includes(subject) ? 'is-checked' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={subjects.includes(subject)}
                    onChange={() => toggleSubject(subject)}
                  />
                  {SUBJECT_META[subject].emoji} {SUBJECT_META[subject].label}
                </label>
              ))}
            </div>
          </div>

          <div className="pa-field">
            <span className="pa-label">抽取权重</span>
            <div className="pa-range-row">
              <input
                className="pa-range"
                type="range"
                min={1}
                max={100}
                value={weight}
                onChange={(event) => setWeight(Number(event.target.value))}
              />
              <span className="pa-range-value">{weight}</span>
            </div>
          </div>

          {type === 'ai' && (
            <div className="pa-form-grid">
              <label className="pa-field">
                <span className="pa-label">接口格式</span>
                <select
                  className="pa-select"
                  value={providerFormat}
                  onChange={(event) => setProviderFormat(event.target.value as ProviderFormat)}
                >
                  <option value="openai">openai</option>
                  <option value="gemini">gemini</option>
                </select>
              </label>
              <label className="pa-field">
                <span className="pa-label">模型</span>
                <input
                  className="pa-input"
                  value={model}
                  onChange={(event) => setModel(event.target.value)}
                  placeholder="deepseek-chat"
                />
              </label>
              <label className="pa-field pa-span-2">
                <span className="pa-label">Base URL</span>
                <input
                  className="pa-input"
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  placeholder="https://api.deepseek.com/v1"
                />
              </label>
              <label className="pa-field pa-span-2">
                <span className="pa-label">API Key（可稍后再填）</span>
                <input
                  className="pa-input"
                  type="password"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  autoComplete="off"
                />
              </label>
              <label className="pa-switch-row pa-span-2">
                <span className="pa-switch-text">
                  <span className="pa-switch-title">自动审核通过</span>
                  <span className="pa-switch-sub">生成后直接进入游戏题库</span>
                </span>
                <span className="pa-toggle">
                  <input
                    type="checkbox"
                    checked={autoApprove}
                    onChange={(event) => setAutoApprove(event.target.checked)}
                  />
                  <span className="pa-toggle-track" aria-hidden="true" />
                </span>
              </label>
            </div>
          )}

          {type === 'external_url' && (
            <label className="pa-field">
              <span className="pa-label">外部题库 URL</span>
              <input
                className="pa-input"
                value={externalUrl}
                onChange={(event) => setExternalUrl(event.target.value)}
                placeholder={DEMO_EXTERNAL_FEED_URL}
                spellCheck={false}
              />
              <span className="pa-help">留空会自动填入本地示范题库地址。</span>
            </label>
          )}

          {error && <div className="pa-note pa-note--error">{error}</div>}
        </div>

        <div className="pa-modal-foot">
          <button type="button" className="pa-btn pa-btn--ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="button" className="pa-btn pa-btn--primary" onClick={() => void submit()} disabled={busy}>
            {busy ? <span className="pa-spinner" aria-hidden="true" /> : <Plus size={15} />}
            {busy ? '创建中…' : '创建题源'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Tab                                                                 */
/* ------------------------------------------------------------------ */

export const SourcesTab: React.FC<SourcesTabProps> = ({ onDataChanged, notify }) => {
  const [sources, setSources] = useState<QuestionSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await adminApi.listSources();
      setSources(data);
      setLoadError(null);
    } catch (caught) {
      setLoadError(errorMessage(caught, '题源列表加载失败，请稍后再试'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = useCallback(() => load(true), [load]);

  const enabledCount = sources.filter((source) => source.enabled).length;
  const totalQuestions = sources.reduce((sum, source) => sum + (source.questionCount ?? 0), 0);

  return (
    <div className="pa-content">
      <section className="pa-section">
        <div className="pa-section-head">
          <div>
            <h3 className="pa-section-title">题库题源</h3>
            <p className="pa-section-sub">
              四类题源可以自由组合：内置、家长自建 / 导入、AI 动态生成、外部 URL 订阅。
            </p>
          </div>
          <div className="pa-section-aside">
            <span className="pa-badge pa-badge--teal">{enabledCount} 个启用中</span>
            <span className="pa-badge">共 {totalQuestions} 道题</span>
            <button type="button" className="pa-btn pa-btn--sm" onClick={() => void refresh()}>
              <RefreshCw size={14} /> 刷新
            </button>
            <button type="button" className="pa-btn pa-btn--primary pa-btn--sm" onClick={() => setCreateOpen(true)}>
              <Plus size={15} /> 新增题源
            </button>
          </div>
        </div>

        <div className="pa-note" style={{ marginBottom: 14 }}>
          <Layers size={16} />
          <span>
            小狸每次抽题时，会在所有<strong>已启用</strong>的题源之间按权重随机分配。
            想让某个题源多出现，就调高它的权重；暂时不想用，就把它关掉。
          </span>
        </div>

        {loading && sources.length === 0 && (
          <div className="pa-card">
            <div className="pa-loading">
              <span className="pa-spinner" aria-hidden="true" />
              正在整理题源…
            </div>
          </div>
        )}

        {loadError && (
          <div className="pa-note pa-note--error" style={{ marginBottom: 12 }}>
            {loadError}
          </div>
        )}

        {!loading && !loadError && sources.length === 0 && (
          <div className="pa-card">
            <div className="pa-empty">
              <span className="pa-empty-mark" aria-hidden="true">
                📚
              </span>
              还没有题源，点右上角「新增题源」建一个吧。
            </div>
          </div>
        )}

        <div className="pa-source-list">
          {sources.map((source) => (
            <SourceCard
              key={source.id}
              source={source}
              refresh={refresh}
              onSaved={(updated) =>
                setSources((previous) =>
                  previous.map((item) => (item.id === updated.id ? updated : item)),
                )
              }
              onDeleted={(id) => setSources((previous) => previous.filter((item) => item.id !== id))}
              onDataChanged={onDataChanged}
              notify={notify}
            />
          ))}
        </div>
      </section>

      {createOpen && (
        <NewSourceModal
          onClose={() => setCreateOpen(false)}
          onCreated={(created) => {
            setSources((previous) => [...previous, created]);
            setCreateOpen(false);
            void refresh();
          }}
          notify={notify}
        />
      )}
    </div>
  );
};

export default SourcesTab;
