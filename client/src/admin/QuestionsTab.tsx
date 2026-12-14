import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  Edit3,
  FileUp,
  FilterX,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ImportQuestionsResponse,
  QuestionItem,
  QuestionOption,
  QuestionSource,
  QuestionType,
  Stage,
  Subject,
} from '../../../shared/types';
import { adminApi } from '../api';
import type { QuestionUpsertPayload } from '../api';
import {
  errorMessage,
  formatPercent,
  QUESTION_TYPE_LABELS,
  QUESTION_TYPES,
  SOURCE_TYPE_META,
  STAGE_DETAIL,
  STAGES,
  SUBJECT_META,
  SUBJECTS,
  type NotifyFn,
} from './adminShared';

export interface QuestionsTabProps {
  onDataChanged: () => void;
  notify: NotifyFn;
}

interface FilterState {
  subject: Subject | '';
  stage: Stage | '';
  sourceId: string;
  approved: '' | 'true' | 'false';
}

const DEFAULT_FILTERS: FilterState = { subject: '', stage: '', sourceId: '', approved: '' };

const FALLBACK_SOURCE_ID = 'src_custom_parent';

/* ------------------------------------------------------------------ */
/* Question form                                                       */
/* ------------------------------------------------------------------ */

interface QuestionFormState {
  subject: Subject;
  stage: Stage;
  questionType: QuestionType;
  prompt: string;
  audioText: string;
  audioLang: 'zh-CN' | 'en-US';
  options: QuestionOption[];
  answer: string;
  hint: string;
  explanation: string;
  knowledgeTag: string;
  sourceId: string;
  approved: boolean;
}

function emptyForm(sourceId: string): QuestionFormState {
  return {
    subject: 'math',
    stage: 2,
    questionType: 'choice',
    prompt: '',
    audioText: '',
    audioLang: 'zh-CN',
    options: [
      { id: 'a', label: '', emoji: '' },
      { id: 'b', label: '', emoji: '' },
      { id: 'c', label: '', emoji: '' },
    ],
    answer: 'a',
    hint: '',
    explanation: '',
    knowledgeTag: '',
    sourceId,
    approved: false,
  };
}

function formFromItem(item: QuestionItem): QuestionFormState {
  return {
    subject: item.subject,
    stage: item.stage,
    questionType: item.questionType,
    prompt: item.prompt,
    audioText: item.audioText,
    audioLang: item.audioLang,
    options: item.options.map((option) => ({ ...option })),
    answer: item.answer,
    hint: item.hint,
    explanation: item.explanation ?? '',
    knowledgeTag: item.knowledgeTag,
    sourceId: item.sourceId,
    approved: item.approved,
  };
}

const OPTION_IDS = ['a', 'b', 'c', 'd'];

interface QuestionFormModalProps {
  item: QuestionItem | null;
  sources: QuestionSource[];
  onClose: () => void;
  onSaved: (created: boolean) => void;
  notify: NotifyFn;
}

const QuestionFormModal: React.FC<QuestionFormModalProps> = ({
  item,
  sources,
  onClose,
  onSaved,
  notify,
}) => {
  const initialSourceId = item?.sourceId ?? sources[0]?.id ?? FALLBACK_SOURCE_ID;
  const [form, setForm] = useState<QuestionFormState>(() =>
    item ? formFromItem(item) : emptyForm(initialSourceId),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = useCallback((partial: Partial<QuestionFormState>) => {
    setForm((previous) => ({ ...previous, ...partial }));
  }, []);

  const updateOption = useCallback((index: number, partial: Partial<QuestionOption>) => {
    setForm((previous) => ({
      ...previous,
      options: previous.options.map((option, optionIndex) =>
        optionIndex === index ? { ...option, ...partial } : option,
      ),
    }));
  }, []);

  const addOption = useCallback(() => {
    setForm((previous) => {
      if (previous.options.length >= 4) return previous;
      const id = OPTION_IDS[previous.options.length] ?? `o${previous.options.length}`;
      return { ...previous, options: [...previous.options, { id, label: '', emoji: '' }] };
    });
  }, []);

  const removeOption = useCallback((index: number) => {
    setForm((previous) => {
      if (previous.options.length <= 3) return previous;
      const removed = previous.options[index];
      const options = previous.options.filter((_option, optionIndex) => optionIndex !== index);
      return {
        ...previous,
        options,
        answer: previous.answer === removed.id ? options[0]?.id ?? 'a' : previous.answer,
      };
    });
  }, []);

  const submit = useCallback(async () => {
    const prompt = form.prompt.trim();
    if (!prompt) {
      setError('题干不能为空，写一句小狸要问的问题吧。');
      return;
    }
    const options = form.options.map((option) => ({
      ...option,
      label: option.label.trim(),
      emoji: option.emoji?.trim() || undefined,
    }));
    if (options.some((option) => !option.label)) {
      setError('每个选项都要有内容，不能留空。');
      return;
    }
    if (!options.some((option) => option.id === form.answer)) {
      setError('请选择正确的选项。');
      return;
    }

    const payload: QuestionUpsertPayload = {
      subject: form.subject,
      stage: form.stage,
      questionType: form.questionType,
      prompt,
      audioText: form.audioText.trim() || prompt,
      audioLang: form.audioLang,
      options,
      answer: form.answer,
      hint: form.hint.trim() || '再想一想，你可以做到的～',
      explanation: form.explanation.trim() || undefined,
      knowledgeTag: form.knowledgeTag.trim() || '综合练习',
      sourceId: form.sourceId,
      approved: form.approved,
    };

    setBusy(true);
    setError(null);
    try {
      if (item) {
        await adminApi.updateQuestion(item.id, payload);
        notify('题目已更新');
      } else {
        await adminApi.createQuestion(payload);
        notify('题目已添加');
      }
      onSaved(!item);
    } catch (caught) {
      setError(errorMessage(caught, '保存题目失败，请稍后再试'));
    } finally {
      setBusy(false);
    }
  }, [form, item, notify, onSaved]);

  return (
    <div className="pa-modal" role="presentation" onClick={onClose}>
      <div
        className="pa-modal-card pa-modal-card--wide"
        role="dialog"
        aria-modal="true"
        aria-label={item ? '编辑题目' : '添加题目'}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="pa-modal-head">
          <div>
            <h3 className="pa-modal-title">{item ? '编辑题目' : '手动添加题目'}</h3>
            <p className="pa-modal-sub">
              题目会进入所选题源；未审核的题目不会出现在小朋友的游戏中。
            </p>
          </div>
          <button type="button" className="pa-btn pa-btn--ghost pa-btn--sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="pa-modal-body pa-stack">
          <div className="pa-form-grid pa-form-grid--three">
            <label className="pa-field">
              <span className="pa-label">科目</span>
              <select
                className="pa-select"
                value={form.subject}
                onChange={(event) => {
                  const subject = event.target.value as Subject;
                  patch({ subject, audioLang: subject === 'english' ? 'en-US' : 'zh-CN' });
                }}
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
                value={form.stage}
                onChange={(event) => patch({ stage: Number(event.target.value) as Stage })}
              >
                {STAGES.map((stage) => (
                  <option key={stage} value={stage}>
                    阶段 {stage} · {STAGE_DETAIL[form.subject][stage]}
                  </option>
                ))}
              </select>
            </label>

            <label className="pa-field">
              <span className="pa-label">题型</span>
              <select
                className="pa-select"
                value={form.questionType}
                onChange={(event) => patch({ questionType: event.target.value as QuestionType })}
              >
                {QUESTION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {QUESTION_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="pa-field">
            <span className="pa-label">题干 prompt</span>
            <textarea
              className="pa-textarea"
              value={form.prompt}
              onChange={(event) => patch({ prompt: event.target.value })}
              placeholder="例如：小猫钓到了 8 条鱼，又钓到 5 条，一共有几条鱼？"
              rows={2}
            />
          </label>

          <div className="pa-form-grid">
            <label className="pa-field">
              <span className="pa-label">朗读文本 audioText</span>
              <input
                className="pa-input"
                value={form.audioText}
                onChange={(event) => patch({ audioText: event.target.value })}
                placeholder="留空时自动使用题干"
              />
            </label>
            <label className="pa-field">
              <span className="pa-label">朗读语言 audioLang</span>
              <select
                className="pa-select"
                value={form.audioLang}
                onChange={(event) =>
                  patch({ audioLang: event.target.value as 'zh-CN' | 'en-US' })
                }
              >
                <option value="zh-CN">zh-CN 中文</option>
                <option value="en-US">en-US 英文</option>
              </select>
            </label>
          </div>

          <div className="pa-field">
            <span className="pa-label">
              选项（3–4 个，点圆圈选正确答案）
              <span className="pa-badge pa-badge--slate">{form.options.length} 个</span>
            </span>
            <div className="pa-stack" style={{ gap: 8 }}>
              {form.options.map((option, index) => (
                <div key={option.id} className="pa-option-edit">
                  <span className="pa-option-id">{option.id}</span>
                  <input
                    className="pa-input pa-option-emoji"
                    value={option.emoji ?? ''}
                    onChange={(event) => updateOption(index, { emoji: event.target.value })}
                    placeholder="🙂"
                    maxLength={4}
                    aria-label={`选项 ${option.id} 的表情`}
                  />
                  <input
                    className="pa-input"
                    value={option.label}
                    onChange={(event) => updateOption(index, { label: event.target.value })}
                    placeholder={`选项 ${option.id.toUpperCase()} 的内容`}
                    aria-label={`选项 ${option.id} 的内容`}
                  />
                  <label className="pa-check" title="设为正确答案">
                    <input
                      type="radio"
                      name="pa-answer"
                      checked={form.answer === option.id}
                      onChange={() => patch({ answer: option.id })}
                    />
                    正确
                  </label>
                  <button
                    type="button"
                    className="pa-btn pa-btn--ghost pa-btn--sm"
                    onClick={() => removeOption(index)}
                    disabled={form.options.length <= 3}
                    aria-label={`删除选项 ${option.id}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
            <div className="pa-inline">
              <button
                type="button"
                className="pa-btn pa-btn--sm"
                onClick={addOption}
                disabled={form.options.length >= 4}
              >
                <Plus size={14} /> 增加一个选项
              </button>
              <span className="pa-help">正确答案：选项 {form.answer.toUpperCase()}</span>
            </div>
          </div>

          <div className="pa-form-grid">
            <label className="pa-field">
              <span className="pa-label">温柔提示 hint</span>
              <input
                className="pa-input"
                value={form.hint}
                onChange={(event) => patch({ hint: event.target.value })}
                placeholder="例如：先凑成 10，再加剩下的数试试看"
              />
            </label>
            <label className="pa-field">
              <span className="pa-label">知识点标签 knowledgeTag</span>
              <input
                className="pa-input"
                value={form.knowledgeTag}
                onChange={(event) => patch({ knowledgeTag: event.target.value })}
                placeholder="例如：20以内进位加"
              />
            </label>
          </div>

          <label className="pa-field">
            <span className="pa-label">解析 explanation（可选）</span>
            <textarea
              className="pa-textarea"
              value={form.explanation}
              onChange={(event) => patch({ explanation: event.target.value })}
              placeholder="答对后给小狸讲讲为什么，例如：8 凑 2 变成 10，5 分成 2 和 3，所以 10+3=13"
              rows={2}
            />
          </label>

          <div className="pa-form-grid">
            <label className="pa-field">
              <span className="pa-label">所属题源 sourceId</span>
              <select
                className="pa-select"
                value={form.sourceId}
                onChange={(event) => patch({ sourceId: event.target.value })}
              >
                {sources.length === 0 && (
                  <option value={FALLBACK_SOURCE_ID}>家长自定义与导入题库</option>
                )}
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {SOURCE_TYPE_META[source.type].emoji} {source.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="pa-switch-row">
              <span className="pa-switch-text">
                <span className="pa-switch-title">审核通过</span>
                <span className="pa-switch-sub">通过后立刻进入游戏题库</span>
              </span>
              <span className="pa-toggle">
                <input
                  type="checkbox"
                  checked={form.approved}
                  onChange={(event) => patch({ approved: event.target.checked })}
                />
                <span className="pa-toggle-track" aria-hidden="true" />
              </span>
            </label>
          </div>

          {error && <div className="pa-note pa-note--error">{error}</div>}
        </div>

        <div className="pa-modal-foot">
          <button type="button" className="pa-btn pa-btn--ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button type="button" className="pa-btn pa-btn--primary" onClick={() => void submit()} disabled={busy}>
            {busy ? <span className="pa-spinner" aria-hidden="true" /> : <Check size={15} />}
            {busy ? '保存中…' : item ? '保存修改' : '添加题目'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Import drawer                                                       */
/* ------------------------------------------------------------------ */

interface ImportDrawerProps {
  sources: QuestionSource[];
  onClose: () => void;
  onImported: () => void;
  notify: NotifyFn;
}

const ImportDrawer: React.FC<ImportDrawerProps> = ({ sources, onClose, onImported, notify }) => {
  const [format, setFormat] = useState<'csv' | 'json'>('csv');
  const [payload, setPayload] = useState('');
  const [sourceId, setSourceId] = useState(() => {
    const custom = sources.find((source) => source.type === 'custom');
    return custom?.id ?? sources[0]?.id ?? FALLBACK_SOURCE_ID;
  });
  const [busy, setBusy] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<ImportQuestionsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSample = useCallback(async () => {
    setTemplateBusy(true);
    setError(null);
    try {
      const template = await adminApi.getQuestionTemplate(format);
      setPayload(template);
      setFileName('');
    } catch (caught) {
      setError(errorMessage(caught, '示例模板加载失败'));
    } finally {
      setTemplateBusy(false);
    }
  }, [format]);

  const downloadSample = useCallback(async () => {
    setTemplateBusy(true);
    setError(null);
    try {
      const template = await adminApi.getQuestionTemplate(format);
      const blob = new Blob([template], {
        type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `purr-island-questions-template.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      notify('示例模板已开始下载');
    } catch (caught) {
      setError(errorMessage(caught, '示例模板下载失败'));
    } finally {
      setTemplateBusy(false);
    }
  }, [format, notify]);

  const handleFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setResult(null);
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.csv')) setFormat('csv');
    if (lower.endsWith('.json')) setFormat('json');
    try {
      const text = await file.text();
      setPayload(text);
      setFileName(file.name);
    } catch {
      setError('读取文件失败，请换一个文件试试');
    }
  }, []);

  const handleImport = useCallback(async () => {
    if (!payload.trim()) {
      setError('还没有内容可以导入，先粘贴文本或选择文件吧。');
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await adminApi.importQuestions({
        format,
        payload,
        sourceId: sourceId || undefined,
      });
      setResult(response);
      if (response.importedCount > 0) {
        notify(`导入完成，新增 ${response.importedCount} 道题`, 'success');
        onImported();
      } else {
        notify('没有导入新题目，请查看右侧的跳过原因', 'info');
      }
    } catch (caught) {
      setError(errorMessage(caught, '导入失败，请检查格式后重试'));
    } finally {
      setBusy(false);
    }
  }, [format, notify, onImported, payload, sourceId]);

  return (
    <div className="pa-modal" role="presentation" onClick={onClose}>
      <div
        className="pa-modal-card pa-modal-card--drawer"
        role="dialog"
        aria-modal="true"
        aria-label="批量导入题目"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="pa-modal-head">
          <div>
            <h3 className="pa-modal-title">批量导入题目</h3>
            <p className="pa-modal-sub">支持 CSV 与 JSON，可以下载一年级示例模板照着填</p>
          </div>
          <button type="button" className="pa-btn pa-btn--ghost pa-btn--sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="pa-modal-body pa-stack">
          <div className="pa-seg" style={{ margin: 0, alignSelf: 'flex-start' }}>
            <button
              type="button"
              className={`pa-seg-btn ${format === 'csv' ? 'is-active' : ''}`}
              onClick={() => {
                setFormat('csv');
                setResult(null);
              }}
            >
              CSV 表格
            </button>
            <button
              type="button"
              className={`pa-seg-btn ${format === 'json' ? 'is-active' : ''}`}
              onClick={() => {
                setFormat('json');
                setResult(null);
              }}
            >
              JSON 数组
            </button>
          </div>

          <div className="pa-inline">
            <button
              type="button"
              className="pa-btn pa-btn--sm"
              onClick={() => void loadSample()}
              disabled={templateBusy}
            >
              载入示例模板
            </button>
            <button
              type="button"
              className="pa-btn pa-btn--sm"
              onClick={() => void downloadSample()}
              disabled={templateBusy}
            >
              <Download size={14} /> 下载示例模板
            </button>
          </div>

          <label className="pa-field">
            <span className="pa-label">导入到题源</span>
            <select className="pa-select" value={sourceId} onChange={(event) => setSourceId(event.target.value)}>
              {sources.length === 0 && <option value={FALLBACK_SOURCE_ID}>家长自定义与导入题库</option>}
              {sources.map((source) => (
                <option key={source.id} value={source.id}>
                  {SOURCE_TYPE_META[source.type].emoji} {source.name}
                </option>
              ))}
            </select>
          </label>

          <div className="pa-field">
            <span className="pa-label">本地文件</span>
            <label className="pa-btn pa-btn--ghost" style={{ alignSelf: 'flex-start' }}>
              <FileUp size={15} />
              {fileName || '选择 .csv / .json 文件'}
              <input
                type="file"
                accept=".csv,.json,text/csv,application/json"
                onChange={(event) => void handleFile(event.target.files?.[0])}
                style={{ display: 'none' }}
              />
            </label>
            <span className="pa-help">也可以直接把内容粘贴到下面的文本框。</span>
          </div>

          <label className="pa-field">
            <span className="pa-label">
              内容预览 / 粘贴区
              <span className="pa-badge pa-badge--slate">{payload.length} 字符</span>
            </span>
            <textarea
              className="pa-textarea"
              value={payload}
              onChange={(event) => setPayload(event.target.value)}
              placeholder={
                format === 'csv'
                  ? 'subject,stage,questionType,prompt,answer,...\nmath,2,choice,3+4=?,a,...'
                  : '[{ "subject": "math", "stage": 2, "prompt": "3+4=?" }]'
              }
              rows={12}
              spellCheck={false}
              style={{ fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: 12 }}
            />
          </label>

          {error && <div className="pa-note pa-note--error">{error}</div>}

          {result && (
            <div className="pa-import-result">
              <div className="pa-stat-inline">
                <span className="pa-stat-pill">
                  新增 <strong>{result.importedCount}</strong> 道
                </span>
                <span className="pa-stat-pill">
                  跳过 <strong>{result.skippedCount}</strong> 道
                </span>
                <span className="pa-stat-pill">
                  错误 <strong>{result.errors.length}</strong> 条
                </span>
              </div>
              {result.errors.length > 0 ? (
                <div className="pa-note pa-note--warn">
                  <div>
                    <strong>以下行需要修正：</strong>
                    <ul className="pa-error-list">
                      {result.errors.slice(0, 12).map((message, index) => (
                        <li key={`${index}-${message}`}>{message}</li>
                      ))}
                    </ul>
                    {result.errors.length > 12 && (
                      <span className="pa-help">还有 {result.errors.length - 12} 条未显示…</span>
                    )}
                  </div>
                </div>
              ) : (
                result.importedCount > 0 && (
                  <div className="pa-note pa-note--ok">
                    <Check size={15} /> 全部导入成功，可以直接去题目列表查看。
                  </div>
                )
              )}
            </div>
          )}
        </div>

        <div className="pa-modal-foot">
          <button type="button" className="pa-btn pa-btn--ghost" onClick={onClose} disabled={busy}>
            关闭
          </button>
          <button type="button" className="pa-btn pa-btn--primary" onClick={() => void handleImport()} disabled={busy}>
            {busy ? <span className="pa-spinner" aria-hidden="true" /> : <Upload size={15} />}
            {busy ? '正在导入…' : '开始导入'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Tab                                                                 */
/* ------------------------------------------------------------------ */

export const QuestionsTab: React.FC<QuestionsTabProps> = ({ onDataChanged, notify }) => {
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [total, setTotal] = useState(0);
  const [sources, setSources] = useState<QuestionSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<QuestionItem | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    try {
      const response = await adminApi.listQuestions({
        subject: filters.subject,
        stage: filters.stage,
        sourceId: filters.sourceId,
        approved: filters.approved === '' ? '' : filters.approved === 'true',
        search,
        limit: 200,
      });
      setQuestions(response.items);
      setTotal(response.total);
      setLoadError(null);
    } catch (caught) {
      setLoadError(errorMessage(caught, '题目列表加载失败，请稍后再试'));
    } finally {
      setLoading(false);
    }
  }, [filters, search]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  useEffect(() => {
    let cancelled = false;
    adminApi
      .listSources()
      .then((data) => {
        if (!cancelled) setSources(data);
      })
      .catch(() => {
        /* the dropdown falls back to a default source id */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const afterMutation = useCallback(() => {
    void loadQuestions();
    onDataChanged();
  }, [loadQuestions, onDataChanged]);

  const toggleApproved = useCallback(
    async (question: QuestionItem) => {
      setPendingId(question.id);
      try {
        const updated = await adminApi.updateQuestion(question.id, {
          ...question,
          approved: !question.approved,
        });
        setQuestions((previous) =>
          previous.map((item) => (item.id === updated.id ? updated : item)),
        );
        notify(updated.approved ? '题目已审核通过，会出现在游戏里' : '题目已下架，暂不出现');
        onDataChanged();
      } catch (caught) {
        notify(errorMessage(caught, '操作失败，请稍后再试'), 'error');
      } finally {
        setPendingId(null);
      }
    },
    [notify, onDataChanged],
  );

  const deleteQuestion = useCallback(
    async (question: QuestionItem) => {
      if (confirmDeleteId !== question.id) {
        setConfirmDeleteId(question.id);
        return;
      }
      setPendingId(question.id);
      try {
        await adminApi.deleteQuestion(question.id);
        notify('题目已删除');
        setConfirmDeleteId(null);
        afterMutation();
      } catch (caught) {
        notify(errorMessage(caught, '删除失败，请稍后再试'), 'error');
      } finally {
        setPendingId(null);
      }
    },
    [afterMutation, confirmDeleteId, notify],
  );

  const activeFilters = useMemo(() => {
    return (
      (filters.subject ? 1 : 0) +
      (filters.stage !== '' ? 1 : 0) +
      (filters.sourceId ? 1 : 0) +
      (filters.approved !== '' ? 1 : 0) +
      (search ? 1 : 0)
    );
  }, [filters, search]);

  const fallbackSourceId = useMemo(
    () => sources.find((source) => source.type === 'custom')?.id ?? sources[0]?.id ?? FALLBACK_SOURCE_ID,
    [sources],
  );

  return (
    <div className="pa-content">
      <section className="pa-section">
        <div className="pa-section-head">
          <div>
            <h3 className="pa-section-title">题目管理</h3>
            <p className="pa-section-sub">筛选、审核、编辑和批量导入一年级题目</p>
          </div>
          <div className="pa-section-aside">
            <button type="button" className="pa-btn pa-btn--sm" onClick={() => setImportOpen(true)}>
              <Upload size={14} /> 批量导入
            </button>
            <button
              type="button"
              className="pa-btn pa-btn--primary pa-btn--sm"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus size={15} /> 手动添加
            </button>
          </div>
        </div>

        <div className="pa-filterbar">
          <label className="pa-field">
            <span className="pa-label">科目</span>
            <select
              className="pa-select"
              value={filters.subject}
              onChange={(event) =>
                setFilters((previous) => ({
                  ...previous,
                  subject: event.target.value as Subject | '',
                }))
              }
            >
              <option value="">全部科目</option>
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
              value={filters.stage === '' ? '' : String(filters.stage)}
              onChange={(event) =>
                setFilters((previous) => ({
                  ...previous,
                  stage: event.target.value === '' ? '' : (Number(event.target.value) as Stage),
                }))
              }
            >
              <option value="">全部阶段</option>
              {STAGES.map((stage) => (
                <option key={stage} value={stage}>
                  阶段 {stage}
                </option>
              ))}
            </select>
          </label>

          <label className="pa-field">
            <span className="pa-label">题源</span>
            <select
              className="pa-select"
              value={filters.sourceId}
              onChange={(event) =>
                setFilters((previous) => ({ ...previous, sourceId: event.target.value }))
              }
            >
              <option value="">全部题源</option>
              {sources.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.name}
                </option>
              ))}
            </select>
          </label>

          <label className="pa-field">
            <span className="pa-label">审核状态</span>
            <select
              className="pa-select"
              value={filters.approved}
              onChange={(event) =>
                setFilters((previous) => ({
                  ...previous,
                  approved: event.target.value as FilterState['approved'],
                }))
              }
            >
              <option value="">全部</option>
              <option value="true">已通过</option>
              <option value="false">待审核</option>
            </select>
          </label>

          <label className="pa-field pa-field--search">
            <span className="pa-label">搜索</span>
            <div className="pa-input-group">
              <input
                className="pa-input"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="搜题干或知识点，例如：凑十法"
              />
              <span className="pa-input-affix" aria-hidden="true">
                <Search size={15} />
              </span>
            </div>
          </label>

          <div className="pa-inline" style={{ alignSelf: 'center' }}>
            <button
              type="button"
              className="pa-btn pa-btn--ghost pa-btn--sm"
              onClick={() => {
                setFilters(DEFAULT_FILTERS);
                setSearchInput('');
                setSearch('');
              }}
              disabled={activeFilters === 0}
            >
              <FilterX size={14} /> 清空筛选
            </button>
            <button
              type="button"
              className="pa-btn pa-btn--sm"
              onClick={() => void loadQuestions()}
              disabled={loading}
            >
              <RefreshCw size={14} /> 刷新
            </button>
          </div>
        </div>
      </section>

      <section className="pa-section">
        <div className="pa-section-head">
          <div>
            <h3 className="pa-section-title">
              题目列表
              <span className="pa-badge pa-badge--slate" style={{ marginLeft: 8 }}>
                共 {total} 道
              </span>
            </h3>
            <p className="pa-section-sub">
              {activeFilters > 0 ? `已应用 ${activeFilters} 个筛选条件` : '当前显示全部题目'}
              {questions.length < total && ` · 已列出前 ${questions.length} 道`}
            </p>
          </div>
        </div>

        {loadError && (
          <div className="pa-note pa-note--error" style={{ marginBottom: 12 }}>
            {loadError}
          </div>
        )}

        {loading && questions.length === 0 ? (
          <div className="pa-card">
            <div className="pa-loading">
              <span className="pa-spinner" aria-hidden="true" />
              正在翻题库…
            </div>
          </div>
        ) : questions.length === 0 ? (
          <div className="pa-card">
            <div className="pa-empty">
              <span className="pa-empty-mark" aria-hidden="true">
                🗂️
              </span>
              {activeFilters > 0 ? '没有符合条件的题目，换个筛选条件试试。' : '题库还是空的，先添加一道题吧。'}
            </div>
          </div>
        ) : (
          <div className="pa-qlist">
            {questions.map((question) => {
              const meta = SUBJECT_META[question.subject];
              const sourceName =
                question.sourceName ??
                sources.find((source) => source.id === question.sourceId)?.name ??
                question.sourceId;
              return (
                <article
                  key={question.id}
                  className={`pa-qrow ${question.approved ? '' : 'is-pending'}`}
                >
                  <div className="pa-qrow-head">
                    <div className="pa-qrow-tags">
                      <span className={`pa-badge pa-badge--${meta.tone}`}>{meta.label}</span>
                      <span className="pa-badge pa-badge--slate">阶段 {question.stage}</span>
                      <span className="pa-badge">{QUESTION_TYPE_LABELS[question.questionType]}</span>
                      <span className="pa-badge pa-badge--violet">{sourceName}</span>
                      {question.approved ? (
                        <span className="pa-badge pa-badge--ok">已通过</span>
                      ) : (
                        <span className="pa-badge pa-badge--amber">待审核</span>
                      )}
                    </div>
                    <div className="pa-qrow-actions">
                      <button
                        type="button"
                        className={`pa-btn pa-btn--sm ${question.approved ? '' : 'pa-btn--teal'}`}
                        onClick={() => void toggleApproved(question)}
                        disabled={pendingId === question.id}
                      >
                        {pendingId === question.id
                          ? '处理中…'
                          : question.approved
                            ? '下架'
                            : '审核通过'}
                      </button>
                      <button
                        type="button"
                        className="pa-btn pa-btn--sm"
                        onClick={() => {
                          setEditing(question);
                          setFormOpen(true);
                        }}
                      >
                        <Edit3 size={14} /> 编辑
                      </button>
                      <button
                        type="button"
                        className={`pa-btn pa-btn--sm ${confirmDeleteId === question.id ? 'pa-btn--danger' : 'pa-btn--ghost'}`}
                        onClick={() => void deleteQuestion(question)}
                        disabled={pendingId === question.id}
                      >
                        <Trash2 size={14} />
                        {confirmDeleteId === question.id ? '确认删除？' : '删除'}
                      </button>
                    </div>
                  </div>

                  <p className="pa-qrow-prompt">{question.prompt}</p>

                  <div className="pa-qrow-opts">
                    {question.options.map((option) => (
                      <span
                        key={option.id}
                        className={`pa-preview-opt ${option.id === question.answer ? 'is-answer' : ''}`}
                      >
                        {option.emoji && <span aria-hidden="true">{option.emoji}</span>}
                        {option.label}
                        {option.id === question.answer && <Check size={12} />}
                      </span>
                    ))}
                  </div>

                  <div className="pa-qrow-foot">
                    <span className="pa-qrow-tagline">
                      知识点：{question.knowledgeTag} · 提示：{question.hint}
                      {question.explanation ? ` · 解析：${question.explanation}` : ''}
                    </span>
                    <span className="pa-qrow-tagline">
                      正确率参考 {formatPercent(0)} · ID {question.id}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {formOpen && (
        <QuestionFormModal
          item={editing}
          sources={sources}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onSaved={() => {
            setFormOpen(false);
            setEditing(null);
            afterMutation();
          }}
          notify={notify}
        />
      )}

      {importOpen && (
        <ImportDrawer
          sources={sources}
          onClose={() => setImportOpen(false)}
          onImported={afterMutation}
          notify={notify}
        />
      )}

      {!formOpen && !importOpen && sources.length === 0 && (
        <span style={{ display: 'none' }}>{fallbackSourceId}</span>
      )}
    </div>
  );
};

export default QuestionsTab;
