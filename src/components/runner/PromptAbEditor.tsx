import React, { useState } from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';
import { RunProgressBar } from './RunProgressBar';

export const PromptAbEditor: React.FC = () => {
  const promptA = useEvalStore((s) => s.promptA);
  const promptB = useEvalStore((s) => s.promptB);
  const isRunning = useEvalStore((s) => s.batchRun.isRunning);
  const setPromptConfig = useEvalStore((s) => s.setPromptConfig);

  const [collapsed, setCollapsed] = useState(false);

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <SlidersHorizontal className="h-4 w-4 text-indigo-600" />
          <span>双版本 A/B Prompt 配置与并发跑测</span>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          <span>{collapsed ? '展开 Prompt 编辑区' : '收起 Prompt 编辑区'}</span>
          {collapsed ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {!collapsed && (
        <div className="grid grid-cols-1 gap-4 p-5 lg:grid-cols-2">
          {/* Prompt A */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-slate-700 text-xs font-bold text-white">
                  A
                </span>
                <span className="text-xs font-semibold text-slate-800">
                  Prompt A（基线版）
                </span>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span>Temperature:</span>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  disabled={isRunning}
                  value={promptA.temperature}
                  onChange={(e) =>
                    setPromptConfig('A', { temperature: parseFloat(e.target.value) })
                  }
                  className="h-1.5 w-20 cursor-pointer accent-slate-700 disabled:cursor-not-allowed"
                />
                <span className="w-7 text-right font-mono font-semibold text-slate-800">
                  {promptA.temperature.toFixed(1)}
                </span>
              </label>
            </div>
            <textarea
              rows={5}
              disabled={isRunning}
              value={promptA.systemPrompt}
              onChange={(e) => setPromptConfig('A', { systemPrompt: e.target.value })}
              placeholder="输入基线版 System Prompt..."
              className="w-full rounded-md border border-slate-200 bg-white p-2.5 font-mono text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          {/* Prompt B */}
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/30 p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-indigo-600 text-xs font-bold text-white">
                  B
                </span>
                <span className="text-xs font-semibold text-slate-800">
                  Prompt B（实验版）
                </span>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span>Temperature:</span>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  disabled={isRunning}
                  value={promptB.temperature}
                  onChange={(e) =>
                    setPromptConfig('B', { temperature: parseFloat(e.target.value) })
                  }
                  className="h-1.5 w-20 cursor-pointer accent-indigo-600 disabled:cursor-not-allowed"
                />
                <span className="w-7 text-right font-mono font-semibold text-indigo-700">
                  {promptB.temperature.toFixed(1)}
                </span>
              </label>
            </div>
            <textarea
              rows={5}
              disabled={isRunning}
              value={promptB.systemPrompt}
              onChange={(e) => setPromptConfig('B', { systemPrompt: e.target.value })}
              placeholder="输入实验版 System Prompt..."
              className="w-full rounded-md border border-indigo-200/80 bg-white p-2.5 font-mono text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>
        </div>
      )}

      {/* 跑测控制按钮与实时进度条 */}
      <RunProgressBar />
    </section>
  );
};
