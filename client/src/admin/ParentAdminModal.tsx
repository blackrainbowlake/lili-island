import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  BookOpenCheck,
  DatabaseZap,
  Lock,
  Settings2,
} from 'lucide-react';
import './admin.css';
import { ParentGate } from './ParentGate';
import { OverviewStatsTab } from './OverviewStatsTab';
import { SourcesTab } from './SourcesTab';
import { QuestionsTab } from './QuestionsTab';
import { SettingsTab } from './SettingsTab';
import type { NotifyFn, ToastKind } from './adminShared';

export interface ParentAdminModalProps {
  onClose: () => void;
  onDataChanged: () => void;
}

type AdminTab = 'overview' | 'sources' | 'questions' | 'settings';

interface ToastState {
  text: string;
  kind: ToastKind;
}

const TABS: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: '学情与错题', icon: <BarChart3 size={15} /> },
  { id: 'sources', label: '题源管理（四合一）', icon: <DatabaseZap size={15} /> },
  { id: 'questions', label: '题库与导入', icon: <BookOpenCheck size={15} /> },
  { id: 'settings', label: '一年级进度与语音', icon: <Settings2 size={15} /> },
];

export const ParentAdminModal: React.FC<ParentAdminModalProps> = ({
  onClose,
  onDataChanged,
}) => {
  const [unlocked, setUnlocked] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<number | null>(null);

  const notify: NotifyFn = useCallback((text: string, kind: ToastKind = 'info') => {
    setToast({ text, kind });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, [onClose]);

  return (
    <div
      className="pa-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="家长管理后台"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="pa-shell">
        {!unlocked ? (
          <ParentGate onUnlocked={() => setUnlocked(true)} onClose={onClose} />
        ) : (
          <>
            <header className="pa-topbar">
              <div className="pa-brand">
                <div className="pa-brand-mark" aria-hidden="true">
                  🐾
                </div>
                <div className="pa-brand-text">
                  <h2 className="pa-brand-title">
                    小狸的呼噜岛 · 家长后台
                    <span className="pa-brand-tag">一年级多题源</span>
                  </h2>
                  <p className="pa-brand-sub">
                    自由切换内置/自建/AI/外部题库来源，掌控语数英进度与错题闭环
                  </p>
                </div>
              </div>

              <div className="pa-topbar-spacer" />

              <div className="pa-topbar-actions">
                <button
                  type="button"
                  className="pa-btn pa-btn--ghost"
                  onClick={() => setUnlocked(false)}
                  title="重新锁定家长后台"
                >
                  <Lock size={14} /> 锁定
                </button>
                <button
                  type="button"
                  className="pa-btn pa-btn--primary"
                  onClick={onClose}
                >
                  <ArrowLeft size={14} /> 返回呼噜岛
                </button>
              </div>
            </header>

            <nav className="pa-tabs" aria-label="家长后台功能切换">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`pa-tab ${activeTab === tab.id ? 'is-active' : ''}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              ))}
            </nav>

            {toast && (
              <div
                className={`pa-toast ${
                  toast.kind === 'error'
                    ? 'pa-toast--error'
                    : toast.kind === 'info'
                      ? 'pa-toast--info'
                      : ''
                }`}
                role="status"
              >
                {toast.text}
              </div>
            )}

            <main className="pa-body">
              <div className="pa-content">
                {activeTab === 'overview' && (
                  <OverviewStatsTab
                    onDataChanged={onDataChanged}
                    notify={notify}
                    onGoSources={() => setActiveTab('sources')}
                  />
                )}
                {activeTab === 'sources' && (
                  <SourcesTab onDataChanged={onDataChanged} notify={notify} />
                )}
                {activeTab === 'questions' && (
                  <QuestionsTab onDataChanged={onDataChanged} notify={notify} />
                )}
                {activeTab === 'settings' && (
                  <SettingsTab onDataChanged={onDataChanged} notify={notify} />
                )}
              </div>
            </main>
          </>
        )}
      </div>
    </div>
  );
};
