import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  ClipboardList,
  RefreshCw,
  Target,
} from 'lucide-react';
import type { LearningStatsResponse, MistakeRecord, Subject } from '../../../shared/types';
import { adminApi, ApiError } from '../api';
import {
  errorMessage,
  formatPercent,
  STAGE_DETAIL,
  SUBJECT_META,
  SUBJECTS,
  type NotifyFn,
} from './adminShared';

export interface OverviewStatsTabProps {
  onDataChanged: () => void;
  notify: NotifyFn;
  onGoSources: () => void;
}

const CHART_WIDTH = 640;
const CHART_HEIGHT = 224;
const CHART_LEFT = 34;
const CHART_RIGHT = 12;
const CHART_TOP = 24;
const CHART_BOTTOM = 36;

function shortDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (match) return `${Number(match[2])}/${Number(match[3])}`;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return `${parsed.getMonth() + 1}/${parsed.getDate()}`;
}

function niceCeiling(value: number): number {
  if (value <= 4) return 4;
  const step = Math.ceil(value / 4 / 5) * 5;
  return Math.max(5, step * 4);
}

const RecentDaysChart: React.FC<{ days: LearningStatsResponse['recentDays'] }> = ({ days }) => {
  const geometry = useMemo(() => {
    const plotWidth = CHART_WIDTH - CHART_LEFT - CHART_RIGHT;
    const plotHeight = CHART_HEIGHT - CHART_TOP - CHART_BOTTOM;
    const totals = days.map((day) => day.math + day.chinese + day.english);
    const maxTotal = Math.max(1, ...totals);
    const scaleMax = niceCeiling(maxTotal);
    const slot = plotWidth / Math.max(1, days.length);
    const barWidth = Math.min(38, slot * 0.48);

    const bars = days.map((day, index) => {
      const centerX = CHART_LEFT + slot * index + slot / 2;
      const x = centerX - barWidth / 2;
      const segments = [
        { key: 'math', value: day.math, color: '#6366f1' },
        { key: 'chinese', value: day.chinese, color: '#14b8a6' },
        { key: 'english', value: day.english, color: '#f59e0b' },
      ];
      let cursor = CHART_TOP + plotHeight;
      const rects = segments.map((segment) => {
        const height = (segment.value / scaleMax) * plotHeight;
        cursor -= height;
        return { ...segment, y: cursor, height };
      });
      const topY = CHART_TOP + plotHeight - (totals[index] / scaleMax) * plotHeight;
      return {
        date: day.date,
        centerX,
        x,
        total: totals[index],
        accuracy: day.accuracy,
        topY,
        rects,
      };
    });

    const gridValues = [0, 0.25, 0.5, 0.75, 1];
    const gridLines = gridValues.map((ratio) => ({
      ratio,
      y: CHART_TOP + plotHeight - plotHeight * ratio,
      label: String(Math.round(scaleMax * ratio)),
    }));

    return { plotHeight, barWidth, bars, gridLines, plotWidth };
  }, [days]);

  if (days.length === 0) {
    return (
      <div className="pa-empty">
        <span className="pa-empty-mark" aria-hidden="true">
          🌱
        </span>
        最近还没有答题记录，完成第一道题后这里就会长出小柱子啦。
      </div>
    );
  }

  return (
    <div className="pa-chart-wrap">
      <svg
        className="pa-chart"
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        role="img"
        aria-label="最近七天答题量堆叠柱状图"
      >
        {geometry.gridLines.map((line) => (
          <g key={line.ratio}>
            <line
              className="pa-chart-grid"
              x1={CHART_LEFT}
              x2={CHART_WIDTH - CHART_RIGHT}
              y1={line.y}
              y2={line.y}
            />
            <text className="pa-chart-axis" x={CHART_LEFT - 8} y={line.y + 3} textAnchor="end">
              {line.label}
            </text>
          </g>
        ))}

        {geometry.bars.map((bar) => (
          <g key={bar.date}>
            {bar.rects.map((rect) =>
              rect.height > 0.4 ? (
                <rect
                  key={rect.key}
                  x={bar.x}
                  y={rect.y}
                  width={geometry.barWidth}
                  height={rect.height}
                  fill={rect.color}
                  rx={2.5}
                >
                  <title>{`${shortDate(bar.date)} · ${rect.key === 'math' ? '数学' : rect.key === 'chinese' ? '语文' : '英语'} ${rect.value} 题`}</title>
                </rect>
              ) : null,
            )}
            {bar.total > 0 && (
              <text
                className="pa-chart-value"
                x={bar.centerX}
                y={Math.min(bar.topY - 6, CHART_TOP + geometry.plotHeight - 4)}
                textAnchor="middle"
              >
                {bar.total}
              </text>
            )}
            <text
              className="pa-chart-axis"
              x={bar.centerX}
              y={CHART_HEIGHT - CHART_BOTTOM + 18}
              textAnchor="middle"
            >
              {shortDate(bar.date)}
            </text>
            <text
              className="pa-chart-axis"
              x={bar.centerX}
              y={CHART_HEIGHT - CHART_BOTTOM + 30}
              textAnchor="middle"
              opacity={0.75}
            >
              {formatPercent(bar.accuracy)}
            </text>
          </g>
        ))}
      </svg>
      <div className="pa-legend">
        <span className="pa-legend-item">
          <span className="pa-legend-dot pa-legend-dot--math" /> 数学
        </span>
        <span className="pa-legend-item">
          <span className="pa-legend-dot pa-legend-dot--chinese" /> 语文
        </span>
        <span className="pa-legend-item">
          <span className="pa-legend-dot pa-legend-dot--english" /> 英语
        </span>
        <span className="pa-legend-item" style={{ marginLeft: 'auto', color: '#94a3b8' }}>
          柱下小字为当天正确率
        </span>
      </div>
    </div>
  );
};

export const OverviewStatsTab: React.FC<OverviewStatsTabProps> = ({
  onDataChanged,
  notify,
  onGoSources,
}) => {
  const [stats, setStats] = useState<LearningStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mistakeSubject, setMistakeSubject] = useState<Subject | ''>('');
  const [onlyUnmastered, setOnlyUnmastered] = useState(true);
  const [pendingId, setPendingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminApi.getStats();
      setStats(data);
      setLoadError(null);
    } catch (caught) {
      setLoadError(errorMessage(caught, '学习统计加载失败，请稍后再试'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleMastered = useCallback(
    async (record: MistakeRecord) => {
      const next = !record.mastered;
      setPendingId(record.id);
      try {
        await adminApi.setMistakeMastered(record.id, next);
        setStats((previous) =>
          previous
            ? {
                ...previous,
                mistakes: previous.mistakes.map((item) =>
                  item.id === record.id ? { ...item, mastered: next } : item,
                ),
              }
            : previous,
        );
        notify(next ? '已标记为掌握，这道题会退出复习队列' : '已重新加入复习队列');
        onDataChanged();
      } catch (caught) {
        notify(caught instanceof ApiError ? caught.message : '操作失败，请稍后再试', 'error');
      } finally {
        setPendingId(null);
      }
    },
    [notify, onDataChanged],
  );

  const mistakes = useMemo(() => {
    if (!stats) return [];
    return stats.mistakes.filter((record) => {
      if (onlyUnmastered && record.mastered) return false;
      if (mistakeSubject && record.subject !== mistakeSubject) return false;
      return true;
    });
  }, [mistakeSubject, onlyUnmastered, stats]);

  const unmasteredCount = useMemo(
    () => (stats ? stats.mistakes.filter((record) => !record.mastered).length : 0),
    [stats],
  );

  if (loading && !stats) {
    return (
      <div className="pa-content">
        <div className="pa-loading">
          <span className="pa-spinner" aria-hidden="true" />
          正在数一数小狸今天的学习成果…
        </div>
      </div>
    );
  }

  if (loadError && !stats) {
    return (
      <div className="pa-content">
        <div className="pa-note pa-note--error">{loadError}</div>
        <div style={{ marginTop: 12 }}>
          <button type="button" className="pa-btn pa-btn--primary" onClick={() => void load()}>
            <RefreshCw size={14} /> 重新加载
          </button>
        </div>
      </div>
    );
  }

  if (!stats) return null;

  return (
    <div className="pa-content">
      <section className="pa-section">
        <div className="pa-section-head">
          <div>
            <h3 className="pa-section-title">学习总览</h3>
            <p className="pa-section-sub">数据来自小狸的每一次答题与复习记录</p>
          </div>
          <div className="pa-section-aside">
            <button type="button" className="pa-btn pa-btn--sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={14} /> 刷新
            </button>
          </div>
        </div>

        <div className="pa-grid pa-grid--kpi">
          <div className="pa-card pa-kpi">
            <span className="pa-kpi-label">
              <ClipboardList size={14} /> 总答题数
            </span>
            <span className="pa-kpi-value">{stats.summary.totalAttempts}</span>
            <span className="pa-kpi-foot">包含新题与错题复习</span>
          </div>
          <div className="pa-card pa-kpi">
            <span className="pa-kpi-label">
              <Target size={14} /> 总正确率
            </span>
            <span className="pa-kpi-value">{formatPercent(stats.summary.overallAccuracy)}</span>
            <span className="pa-kpi-foot">答对 {stats.summary.totalCorrect} 题</span>
          </div>
          <div className="pa-card pa-kpi">
            <span className="pa-kpi-label">
              <CalendarCheck size={14} /> 今日完成数
            </span>
            <span className="pa-kpi-value">{stats.summary.todayTotal}</span>
            <span className="pa-kpi-foot">
              今日三科合计 · 目标{' '}
              {SUBJECTS.reduce((sum, subject) => sum + (stats.bySubject[subject]?.limit ?? 0), 0)} 题
            </span>
          </div>
          <div className="pa-card pa-kpi">
            <span className="pa-kpi-label">
              <AlertTriangle size={14} /> 待复习错题
            </span>
            <span className="pa-kpi-value" style={{ color: unmasteredCount > 0 ? '#e11d48' : undefined }}>
              {unmasteredCount}
            </span>
            <span className="pa-kpi-foot">掌握后会自动退出复习</span>
          </div>
        </div>
      </section>

      <section className="pa-section">
        <div className="pa-section-head">
          <div>
            <h3 className="pa-section-title">一年级分科进度</h3>
            <p className="pa-section-sub">当前课程阶段、今日完成度与薄弱知识点</p>
          </div>
        </div>

        <div className="pa-grid pa-grid--subjects">
          {SUBJECTS.map((subject) => {
            const meta = SUBJECT_META[subject];
            const detail = stats.bySubject[subject];
            const percent =
              detail.limit > 0 ? Math.min(100, Math.round((detail.todayCount / detail.limit) * 100)) : 0;
            return (
              <div key={subject} className="pa-card pa-subject-card">
                <div className="pa-subject-top">
                  <span className="pa-subject-mark" aria-hidden="true">
                    {meta.emoji}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h4 className="pa-subject-name">{meta.label}</h4>
                    <p className="pa-subject-sub">{STAGE_DETAIL[subject][detail.activeStage]}</p>
                  </div>
                  <span className={`pa-badge pa-badge--${meta.tone}`}>阶段 {detail.activeStage}</span>
                </div>

                <div>
                  <div className="pa-progress-meta">
                    <span>今日进度</span>
                    <span>
                      {detail.todayCount} / {detail.limit} 题
                    </span>
                  </div>
                  <div
                    className="pa-progress"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={detail.limit}
                    aria-valuenow={detail.todayCount}
                  >
                    <div
                      className={`pa-progress-bar ${
                        subject === 'chinese' ? 'is-teal' : subject === 'english' ? 'is-amber' : ''
                      }`}
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>

                <div className="pa-accuracy-row">
                  <span>
                    正确率 <span className="pa-accuracy-value">{formatPercent(detail.accuracy)}</span>
                  </span>
                  <span>累计 {detail.attempts} 题</span>
                </div>

                <div>
                  <p className="pa-help" style={{ marginBottom: 6 }}>
                    薄弱知识点
                  </p>
                  {detail.weakTags.length > 0 ? (
                    <div className="pa-chips">
                      {detail.weakTags.map((tag) => (
                        <span key={tag.tag} className="pa-chip pa-chip--weak">
                          {tag.tag}
                          <span className="pa-chip-count">×{tag.wrongCount}</span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="pa-help">暂时没有明显薄弱点，保持这个节奏就很好。</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="pa-section">
        <div className="pa-section-head">
          <div>
            <h3 className="pa-section-title">近 7 天答题趋势</h3>
            <p className="pa-section-sub">三科堆叠柱状图，柱下数字是当天正确率</p>
          </div>
        </div>
        <div className="pa-card">
          <RecentDaysChart days={stats.recentDays} />
        </div>
      </section>

      <section className="pa-section">
        <div className="pa-section-head">
          <div>
            <h3 className="pa-section-title">错题本</h3>
            <p className="pa-section-sub">共 {stats.mistakes.length} 道错题 · 待复习 {unmasteredCount} 道</p>
          </div>
          <div className="pa-section-aside">
            <button type="button" className="pa-btn pa-btn--sm" onClick={onGoSources}>
              去题源补题
            </button>
          </div>
        </div>

        <div className="pa-card">
          <div className="pa-inline" style={{ marginBottom: 12 }}>
            <button
              type="button"
              className={`pa-chip pa-chip-btn ${mistakeSubject === '' ? 'is-active' : ''}`}
              onClick={() => setMistakeSubject('')}
            >
              全部科目
            </button>
            {SUBJECTS.map((subject) => (
              <button
                key={subject}
                type="button"
                className={`pa-chip pa-chip-btn ${mistakeSubject === subject ? 'is-active' : ''}`}
                onClick={() => setMistakeSubject(subject)}
              >
                {SUBJECT_META[subject].emoji} {SUBJECT_META[subject].label}
              </button>
            ))}
            <label className={`pa-check ${onlyUnmastered ? 'is-checked' : ''}`} style={{ marginLeft: 'auto' }}>
              <input
                type="checkbox"
                checked={onlyUnmastered}
                onChange={(event) => setOnlyUnmastered(event.target.checked)}
              />
              只看未掌握
            </label>
          </div>

          {mistakes.length === 0 ? (
            <div className="pa-empty">
              <span className="pa-empty-mark" aria-hidden="true">
                🎉
              </span>
              {stats.mistakes.length === 0
                ? '错题本还是空的，小狸答得真棒！'
                : '当前筛选下没有错题，换个条件看看吧。'}
            </div>
          ) : (
            <div className="pa-mistake-list">
              {mistakes.map((record) => (
                <div
                  key={record.id}
                  className={`pa-mistake ${record.mastered ? 'is-mastered' : ''}`}
                >
                  <div className="pa-mistake-main">
                    <div className="pa-mistake-meta">
                      <span className={`pa-badge pa-badge--${SUBJECT_META[record.subject].tone}`}>
                        {SUBJECT_META[record.subject].label}
                      </span>
                      <span className="pa-badge pa-badge--slate">阶段 {record.stage}</span>
                      <span className="pa-badge">{record.knowledgeTag}</span>
                      {record.mastered && <span className="pa-badge pa-badge--ok">已掌握</span>}
                    </div>
                    <p className="pa-mistake-prompt">{record.prompt}</p>
                  </div>
                  <div className="pa-mistake-side">
                    <span className="pa-mistake-count">错过 {record.wrongCount} 次</span>
                    <button
                      type="button"
                      className={`pa-btn pa-btn--sm ${record.mastered ? '' : 'pa-btn--teal'}`}
                      onClick={() => void toggleMastered(record)}
                      disabled={pendingId === record.id}
                    >
                      {pendingId === record.id
                        ? '处理中…'
                        : record.mastered
                          ? '重新加入复习'
                          : '标记已掌握'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

export default OverviewStatsTab;
