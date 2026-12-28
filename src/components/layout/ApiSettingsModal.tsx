import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Loader2,
  PlugZap,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_TIMEOUT_SECONDS,
  MAX_TIMEOUT_SECONDS,
  MIN_TIMEOUT_SECONDS,
  testApiConnection,
} from '../../services/llmClient';
import { useEvalStore } from '../../store/useEvalStore';
import { ApiSettings } from '../../types/eval';
import { useBodyScrollLock } from '../../utils/useBodyScrollLock';

type ProbeState =
  | { status: 'idle' }
  | { status: 'testing' }
  | { status: 'success'; latencyMs: number; replySnippet: string }
  | { status: 'error'; error: string };

export const ApiSettingsModal: React.FC = () => {
  const isOpen = useEvalStore((s) => s.isSettingsOpen);
  const setSettingsOpen = useEvalStore((s) => s.setSettingsOpen);
  const apiSettings = useEvalStore((s) => s.apiSettings);
  const updateApiSettings = useEvalStore((s) => s.updateApiSettings);
  const hasConfirmDialog = useEvalStore((s) => s.confirmDialog !== null);

  const [draft, setDraft] = useState<ApiSettings>(apiSettings);
  const [concurrencyInput, setConcurrencyInput] = useState<string>(
    String(apiSettings.concurrency)
  );
  const [timeoutInput, setTimeoutInput] = useState<string>(
    String(apiSettings.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS)
  );
  const [showKey, setShowKey] = useState(false);
  const [probe, setProbe] = useState<ProbeState>({ status: 'idle' });
  const probeAbortRef = useRef<AbortController | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (isOpen) {
      setDraft(apiSettings);
      setConcurrencyInput(String(apiSettings.concurrency || 3));
      setTimeoutInput(
        String(apiSettings.timeoutSeconds || DEFAULT_TIMEOUT_SECONDS)
      );
      setShowKey(false);
      setProbe({ status: 'idle' });
    } else {
      probeAbortRef.current?.abort();
      probeAbortRef.current = null;
    }
  }, [isOpen, apiSettings]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (hasConfirmDialog) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, hasConfirmDialog, setSettingsOpen]);

  if (!isOpen) return null;

  const parseSafeConcurrency = (raw: string): number => {
    const parsed = parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed)) return 3;
    return Math.max(1, Math.min(10, parsed));
  };

  const parseSafeTimeoutSeconds = (raw: string): number => {
    const parsed = parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed)) return DEFAULT_TIMEOUT_SECONDS;
    return Math.max(MIN_TIMEOUT_SECONDS, Math.min(MAX_TIMEOUT_SECONDS, parsed));
  };

  const handleConcurrencyBlur = () => {
    if (!concurrencyInput.trim()) {
      setConcurrencyInput('3');
      return;
    }
    setConcurrencyInput(String(parseSafeConcurrency(concurrencyInput)));
  };

  const handleTimeoutBlur = () => {
    if (!timeoutInput.trim()) {
      setTimeoutInput(String(DEFAULT_TIMEOUT_SECONDS));
      return;
    }
    setTimeoutInput(String(parseSafeTimeoutSeconds(timeoutInput)));
  };

  const handleTestConnection = async () => {
    probeAbortRef.current?.abort();
    const controller = new AbortController();
    probeAbortRef.current = controller;

    setProbe({ status: 'testing' });
    const res = await testApiConnection({
      baseUrl: draft.baseUrl.trim() || 'https://api.openai.com/v1',
      apiKey: draft.apiKey.trim(),
      model: draft.targetModel.trim() || 'gpt-4o-mini',
      timeoutSeconds: parseSafeTimeoutSeconds(timeoutInput),
      signal: controller.signal,
    });

    if (probeAbortRef.current !== controller) return;
    probeAbortRef.current = null;

    if (res.ok) {
      setProbe({
        status: 'success',
        latencyMs: res.latencyMs,
        replySnippet: res.replySnippet,
      });
    } else {
      setProbe({
        status: 'error',
        error: res.error,
      });
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const target = draft.targetModel.trim() || 'gpt-4o-mini';
    const concurrency = parseSafeConcurrency(concurrencyInput);
    const timeoutSeconds = parseSafeTimeoutSeconds(timeoutInput);
    updateApiSettings({
      baseUrl: draft.baseUrl.trim() || 'https://api.openai.com/v1',
      apiKey: draft.apiKey.trim(),
      sessionOnlyKey: Boolean(draft.sessionOnlyKey),
      targetModel: target,
      judgeModel: draft.judgeModel.trim(),
      concurrency,
      timeoutSeconds,
    });
    setSettingsOpen(false);
  };

  const handleClearKey = () => {
    setDraft((prev) => ({ ...prev, apiKey: '' }));
    setProbe({ status: 'idle' });
    updateApiSettings({ apiKey: '' });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-lg border border-slate-200/80 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="api-settings-title"
      >
        <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-3.5">
          <h2 id="api-settings-title" className="text-sm font-semibold text-slate-900">
            OpenAI 兼容接口设置
          </h2>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
            aria-label="关闭设置弹窗"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-3.5 px-5 py-4">
          {/* 本地隐私声明（中性低噪表面，绿色焦点保留给下方探活成功反馈） */}
          <div className="flex items-start gap-2 rounded-md border border-slate-200/80 bg-slate-50 p-2.5 text-xs text-slate-600">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
            <div className="leading-relaxed">
              <span className="font-medium text-slate-800">
                Key 仅存于本地浏览器：
              </span>
              当前保存在{' '}
              <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] text-slate-800">
                {draft.sessionOnlyKey ? 'sessionStorage' : 'localStorage'}
              </code>{' '}
              中，浏览器直连模型接口，不经过任何中转服务器。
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
              onChange={(e) => {
                setDraft({ ...draft, baseUrl: e.target.value });
                if (probe.status !== 'idle') setProbe({ status: 'idle' });
              }}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
            <p className="mt-1 text-[11px] leading-4 text-slate-400">
              示例：https://api.openai.com/v1 或 https://api.deepseek.com/v1
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-slate-700">
                API Key
              </label>
              {draft.apiKey && (
                <button
                  type="button"
                  onClick={handleClearKey}
                  className="inline-flex items-center gap-1 text-[11px] leading-4 text-rose-600 hover:text-rose-700"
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
                onChange={(e) => {
                  setDraft({ ...draft, apiKey: e.target.value });
                  if (probe.status !== 'idle') setProbe({ status: 'idle' });
                }}
                className="w-full rounded-md border border-slate-200 bg-white py-1.5 pl-3 pr-9 font-mono text-xs text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                title={showKey ? '隐藏 API Key' : '显示 API Key'}
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>

            {/* 仅当前会话保存 Key (sessionStorage) 开关 */}
            <label className="flex cursor-pointer items-start gap-2 rounded-md border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs text-slate-700 transition-colors hover:border-slate-300">
              <input
                type="checkbox"
                checked={Boolean(draft.sessionOnlyKey)}
                onChange={(e) =>
                  setDraft({ ...draft, sessionOnlyKey: e.target.checked })
                }
                className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
              />
              <div>
                <span className="font-medium text-slate-800">
                  仅当前会话保存 Key（sessionStorage）
                </span>
                <p className="mt-0.5 text-[11px] leading-4 text-slate-500">
                  开启后自动擦除 localStorage 中的 Key，关闭浏览器标签页即失效。
                </p>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                全局默认被测模型
              </label>
              <input
                type="text"
                required
                placeholder="gpt-4o-mini"
                value={draft.targetModel}
                onChange={(e) => {
                  setDraft({ ...draft, targetModel: e.target.value });
                  if (probe.status !== 'idle') setProbe({ status: 'idle' });
                }}
                className="w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                裁判模型（留空复用被测模型）
              </label>
              <input
                type="text"
                placeholder={`默认 ${draft.targetModel.trim() || 'gpt-4o-mini'}`}
                value={draft.judgeModel}
                onChange={(e) => setDraft({ ...draft, judgeModel: e.target.value })}
                className="w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                默认并发请求数（1 ~ 10）
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="3"
                value={concurrencyInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (/^\d*$/.test(raw)) {
                    setConcurrencyInput(raw);
                  }
                }}
                onBlur={handleConcurrencyBlur}
                className="w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                单次请求超时（秒，15 ~ 300）
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder={String(DEFAULT_TIMEOUT_SECONDS)}
                value={timeoutInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (/^\d*$/.test(raw)) {
                    setTimeoutInput(raw);
                  }
                }}
                onBlur={handleTimeoutBlur}
                className="w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
          </div>

          {/* 探活测试结果反馈横幅 */}
          {probe.status === 'success' && (
            <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <div>
                <span className="font-semibold">连接成功！</span> 模型{' '}
                <code className="font-mono font-semibold">
                  {draft.targetModel.trim() || 'gpt-4o-mini'}
                </code>{' '}
                响应正常（耗时 <strong>{probe.latencyMs} ms</strong>，返回：
                <span className="font-mono"> {probe.replySnippet}</span>）。
              </div>
            </div>
          )}

          {probe.status === 'error' && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
              <div className="min-w-0 break-words [overflow-wrap:anywhere]">
                <span className="font-semibold">测试连接未通过：</span>
                {probe.error}
              </div>
            </div>
          )}

          {/* CORS 与推理模型兼容说明 */}
          <div className="flex items-start gap-2 rounded-md bg-slate-50 p-2.5 text-[11px] leading-4 text-slate-500">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              目标接口需支持浏览器 CORS；若模型匹配推理模型（o1 / o3 / o4-mini / deepseek-reasoner / qwq），请求体将自动省略{' '}
              <code className="font-mono text-slate-700">temperature</code>，建议按需调大超时时间。
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3">
            <button
              type="button"
              disabled={probe.status === 'testing'}
              onClick={() => void handleTestConnection()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {probe.status === 'testing' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>正在探活...</span>
                </>
              ) : (
                <>
                  <PlugZap className="h-3.5 w-3.5 text-slate-500" />
                  <span>测试连接</span>
                </>
              )}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800"
              >
                保存配置
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
