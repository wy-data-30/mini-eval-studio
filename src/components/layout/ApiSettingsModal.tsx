import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Info, ShieldCheck, Trash2, X } from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';
import { ApiSettings } from '../../types/eval';

export const ApiSettingsModal: React.FC = () => {
  const isOpen = useEvalStore((s) => s.isSettingsOpen);
  const setSettingsOpen = useEvalStore((s) => s.setSettingsOpen);
  const apiSettings = useEvalStore((s) => s.apiSettings);
  const updateApiSettings = useEvalStore((s) => s.updateApiSettings);

  const [draft, setDraft] = useState<ApiSettings>(apiSettings);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraft(apiSettings);
      setShowKey(false);
    }
  }, [isOpen, apiSettings]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, setSettingsOpen]);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const target = draft.targetModel.trim() || 'gpt-4o-mini';
    updateApiSettings({
      baseUrl: draft.baseUrl.trim() || 'https://api.openai.com/v1',
      apiKey: draft.apiKey.trim(),
      targetModel: target,
      judgeModel: draft.judgeModel.trim(),
      concurrency: Math.max(1, Math.min(10, Number(draft.concurrency) || 3)),
    });
    setSettingsOpen(false);
  };

  const handleClearKey = () => {
    setDraft((prev) => ({ ...prev, apiKey: '' }));
    updateApiSettings({ apiKey: '' });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="api-settings-title"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 id="api-settings-title" className="text-base font-semibold text-slate-900">
            OpenAI 兼容接口设置
          </h2>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 px-5 py-4">
          {/* 本地隐私声明 */}
          <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/80 p-3 text-xs text-emerald-900">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <p className="font-semibold">隐私安全说明：Key 仅存于本地浏览器</p>
              <p className="mt-0.5 text-emerald-800/90">
                您的 API Key 与配置仅保存在当前浏览器的 <code className="rounded bg-emerald-100 px-1">localStorage</code>{' '}
                中，由浏览器直接请求您填写的模型接口，绝不经过或上传任何第三方服务器。
              </p>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Base URL（OpenAI 兼容格式）
            </label>
            <input
              type="url"
              required
              placeholder="https://api.openai.com/v1"
              value={draft.baseUrl}
              onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              示例：https://api.openai.com/v1 或 https://api.deepseek.com/v1
            </p>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-xs font-medium text-slate-700">API Key</label>
              {draft.apiKey && (
                <button
                  type="button"
                  onClick={handleClearKey}
                  className="inline-flex items-center gap-1 text-[11px] text-rose-600 hover:text-rose-700"
                >
                  <Trash2 className="h-3 w-3" />
                  清空已存 Key
                </button>
              )}
            </div>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                placeholder="sk-..."
                value={draft.apiKey}
                onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                className="w-full rounded-lg border border-slate-300 py-2 pl-3 pr-9 text-sm font-mono text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                title={showKey ? '隐藏 API Key' : '显示 API Key'}
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                被测模型名称（Target Model）
              </label>
              <input
                type="text"
                required
                placeholder="gpt-4o-mini"
                value={draft.targetModel}
                onChange={(e) => setDraft({ ...draft, targetModel: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                裁判模型名称（留空默认复用被测模型）
              </label>
              <input
                type="text"
                placeholder={`留空则复用 ${draft.targetModel.trim() || 'gpt-4o-mini'}`}
                value={draft.judgeModel}
                onChange={(e) => setDraft({ ...draft, judgeModel: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              默认并发请求数（建议 1 ~ 5）
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={draft.concurrency}
              onChange={(e) =>
                setDraft({ ...draft, concurrency: Number(e.target.value) || 3 })
              }
              className="w-28 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          {/* CORS 提示 */}
          <div className="flex items-start gap-2 rounded-lg bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-600">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              提示：由于本工具为纯前端架构，请求由浏览器直接发起，目标接口需支持浏览器跨域（CORS）。主流接口（如
              OpenAI、DeepSeek、OpenRouter、SiliconFlow 等）均原生支持。
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-indigo-700"
            >
              保存配置
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
