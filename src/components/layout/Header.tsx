import React from 'react';
import {
  FlaskConical,
  KeyRound,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';

export const Header: React.FC = () => {
  const datasetName = useEvalStore((s) => s.datasetName);
  const isDemoMode = useEvalStore((s) => s.isDemoMode);
  const casesCount = useEvalStore((s) => s.cases.length);
  const apiKey = useEvalStore((s) => s.apiSettings.apiKey);
  const targetModel = useEvalStore((s) => s.apiSettings.targetModel);
  const setSettingsOpen = useEvalStore((s) => s.setSettingsOpen);
  const resetToDemo = useEvalStore((s) => s.resetToDemo);
  const openConfirmDialog = useEvalStore((s) => s.openConfirmDialog);

  const hasApiKey = apiKey.trim().length > 0;

  const handleResetDemoClick = () => {
    openConfirmDialog({
      title: '确认重置为内置 Demo 数据？',
      description:
        '该操作将中止当前在途请求，清空当前评测集、Prompt 修改内容、跑测结果与人工校准分数，并恢复为初始 10 条内置 Text-to-SQL Demo 数据。',
      confirmLabel: '确认重置 Demo',
      tone: 'danger',
      onConfirm: () => {
        resetToDemo();
      },
    });
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 sm:px-6">
        {/* Brand */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
            <FlaskConical className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-slate-900 sm:text-base">
                Mini Eval Studio
              </h1>
              <span className="hidden rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 ring-1 ring-inset ring-indigo-600/20 sm:inline-flex items-center gap-1">
                <Sparkles className="h-3 w-3" />
                {isDemoMode ? '内置 Demo 体验模式' : '自定义评测模式'}
              </span>
            </div>
            <p className="truncate text-[11px] text-slate-500">
              当前评测集：
              <span className="font-medium text-slate-700">{datasetName}</span>（共{' '}
              {casesCount} 条用例）
            </p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleResetDemoClick}
            title="重置为初始内置 Text-to-SQL Demo 数据及原始 AI 评分"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 hover:text-slate-900"
          >
            <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
            <span>重置 Demo</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-slate-800"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                hasApiKey ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <KeyRound className="h-3.5 w-3.5" />
            <span>
              {hasApiKey ? `API 已配置 (${targetModel})` : 'API 设置（免 Key 可体验）'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
};
