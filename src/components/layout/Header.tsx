import React from 'react';
import { FlaskConical, KeyRound, RotateCcw } from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';

export const Header: React.FC = () => {
  const datasetName = useEvalStore((s) => s.datasetName);
  const isDemoMode = useEvalStore((s) => s.isDemoMode);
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
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-12 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6">
        {/* Brand & Compact Context */}
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-900 text-white">
            <FlaskConical className="h-3.5 w-3.5" />
          </div>
          <h1 className="shrink-0 text-sm font-semibold tracking-tight text-slate-900">
            Mini Eval Studio
          </h1>
          <span className="hidden text-slate-300 md:inline">/</span>
          <span
            className="hidden max-w-[260px] truncate text-xs text-slate-500 md:inline lg:max-w-sm"
            title={datasetName}
          >
            {datasetName}
          </span>
          <span className="hidden shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-slate-600 sm:inline-block">
            {isDemoMode ? 'Demo' : '自定义'}
          </span>
        </div>

        {/* Actions */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleResetDemoClick}
            title="重置为初始内置 Text-to-SQL Demo 数据及原始 AI 评分"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <RotateCcw className="h-3.5 w-3.5 text-slate-400" />
            <span className="hidden sm:inline">重置 Demo</span>
            <span className="sm:hidden">重置</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-900 bg-slate-900 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-slate-800"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                hasApiKey ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <KeyRound className="h-3.5 w-3.5 text-slate-300" />
            <span className="hidden sm:inline">
              {hasApiKey ? `API 已配置 (${targetModel})` : 'API 设置（免 Key 可体验）'}
            </span>
            <span className="sm:hidden">
              {hasApiKey ? 'API 已配置' : 'API 设置'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
};
