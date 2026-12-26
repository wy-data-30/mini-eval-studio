import React, { useMemo, useState } from 'react';
import {
  Braces,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';
import {
  countActiveAssertions,
  extractTemplateVariables,
  getAvailableDatasetVariables,
} from '../../utils/assertions';
import { RunProgressBar } from './RunProgressBar';

export const PromptAbEditor: React.FC = () => {
  const promptA = useEvalStore((s) => s.promptA);
  const promptB = useEvalStore((s) => s.promptB);
  const cases = useEvalStore((s) => s.cases);
  const globalTargetModel = useEvalStore((s) => s.apiSettings.targetModel);
  const assertionConfig = useEvalStore((s) => s.assertionConfig);
  const isRunning = useEvalStore((s) => s.batchRun.isRunning);
  const setPromptConfig = useEvalStore((s) => s.setPromptConfig);
  const setAssertionConfig = useEvalStore((s) => s.setAssertionConfig);

  const [collapsed, setCollapsed] = useState(false);
  const [showAdvancedAssertions, setShowAdvancedAssertions] = useState(false);

  const availableVars = useMemo(
    () => getAvailableDatasetVariables(cases),
    [cases]
  );

  const usedVars = useMemo(() => {
    const merged = new Set<string>([
      ...extractTemplateVariables(promptA.systemPrompt),
      ...extractTemplateVariables(promptB.systemPrompt),
    ]);
    return Array.from(merged);
  }, [promptA.systemPrompt, promptB.systemPrompt]);

  const activeAssertionCount = useMemo(
    () => countActiveAssertions(assertionConfig),
    [assertionConfig]
  );

  const hasAdvancedRules =
    assertionConfig.mustMatchRegex.trim().length > 0 ||
    assertionConfig.mustNotMatchRegex.trim().length > 0 ||
    (typeof assertionConfig.maxLength === 'number' &&
      assertionConfig.maxLength > 0);

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 sm:text-sm">
            <SlidersHorizontal className="h-4 w-4 text-indigo-600" />
            <span>A/B 跨模型 Prompt 配置与前置规则断言</span>
          </div>

          {usedVars.length > 0 && (
            <div className="hidden flex-wrap items-center gap-1 sm:flex">
              <span className="inline-flex items-center gap-0.5 text-[11px] text-slate-400">
                <Braces className="h-3 w-3" />
                变量插值：
              </span>
              {usedVars.map((v) => {
                const bound = availableVars.has(v);
                return (
                  <span
                    key={v}
                    title={
                      bound
                        ? `已绑定测试集列 {{${v}}}，跑测时按行动态替换`
                        : `当前测试集中未找到列 "${v}"，跑测时将保持原样`
                    }
                    className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[11px] font-medium ${
                      bound
                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20'
                        : 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20'
                    }`}
                  >
                    {`{{${v}}}`}
                    {bound ? ' ✓' : ' ?'}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          <span>{collapsed ? '展开配置区' : '收起配置区'}</span>
          {collapsed ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {!collapsed && (
        <>
          <div className="grid grid-cols-1 gap-3 p-3 lg:grid-cols-2">
            {/* Prompt A */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-2.5">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-slate-700 text-xs font-bold text-white">
                    A
                  </span>
                  <span className="text-xs font-semibold text-slate-800">
                    基线版
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* A 独立模型名输入（留空复用全局被测模型） */}
                  <label
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 focus-within:border-indigo-400"
                    title="Prompt A 独立模型名（留空默认复用全局被测模型）"
                  >
                    <Cpu className="h-3 w-3 shrink-0 text-slate-400" />
                    <input
                      type="text"
                      disabled={isRunning}
                      value={promptA.model ?? ''}
                      onChange={(e) =>
                        setPromptConfig('A', { model: e.target.value })
                      }
                      placeholder={`默认 (${globalTargetModel || 'gpt-4o-mini'})`}
                      aria-label="Prompt A 独立模型名称"
                      className="w-32 bg-transparent font-mono text-[11px] text-slate-800 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed"
                    />
                  </label>

                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <span className="text-[11px]">Temp</span>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.1}
                      disabled={isRunning}
                      value={promptA.temperature}
                      onChange={(e) =>
                        setPromptConfig('A', {
                          temperature: parseFloat(e.target.value),
                        })
                      }
                      className="h-1.5 w-16 cursor-pointer accent-slate-700 disabled:cursor-not-allowed"
                    />
                    <span className="w-6 text-right font-mono text-[11px] font-semibold tabular-nums text-slate-800">
                      {promptA.temperature.toFixed(1)}
                    </span>
                  </label>
                </div>
              </div>
              <textarea
                rows={3}
                disabled={isRunning}
                value={promptA.systemPrompt}
                onChange={(e) =>
                  setPromptConfig('A', { systemPrompt: e.target.value })
                }
                placeholder="输入基线版 System Prompt（支持 {{列名}} 动态插值）..."
                className="w-full resize-y rounded-md border border-slate-200 bg-white p-2 font-mono text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            {/* Prompt B */}
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/30 p-2.5">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-indigo-600 text-xs font-bold text-white">
                    B
                  </span>
                  <span className="text-xs font-semibold text-slate-800">
                    实验版
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* B 独立模型名输入（留空复用全局被测模型） */}
                  <label
                    className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 focus-within:border-indigo-500"
                    title="Prompt B 独立模型名（留空默认复用全局被测模型，可用于跨模型选型降本对比）"
                  >
                    <Cpu className="h-3 w-3 shrink-0 text-indigo-500" />
                    <input
                      type="text"
                      disabled={isRunning}
                      value={promptB.model ?? ''}
                      onChange={(e) =>
                        setPromptConfig('B', { model: e.target.value })
                      }
                      placeholder={`默认 (${globalTargetModel || 'gpt-4o-mini'})`}
                      aria-label="Prompt B 独立模型名称"
                      className="w-32 bg-transparent font-mono text-[11px] text-indigo-900 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed"
                    />
                  </label>

                  <label className="flex items-center gap-1.5 text-xs text-slate-600">
                    <span className="text-[11px]">Temp</span>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.1}
                      disabled={isRunning}
                      value={promptB.temperature}
                      onChange={(e) =>
                        setPromptConfig('B', {
                          temperature: parseFloat(e.target.value),
                        })
                      }
                      className="h-1.5 w-16 cursor-pointer accent-indigo-600 disabled:cursor-not-allowed"
                    />
                    <span className="w-6 text-right font-mono text-[11px] font-semibold tabular-nums text-indigo-700">
                      {promptB.temperature.toFixed(1)}
                    </span>
                  </label>
                </div>
              </div>
              <textarea
                rows={3}
                disabled={isRunning}
                value={promptB.systemPrompt}
                onChange={(e) =>
                  setPromptConfig('B', { systemPrompt: e.target.value })
                }
                placeholder="输入实验版 System Prompt（支持 {{列名}} 动态插值）..."
                className="w-full resize-y rounded-md border border-indigo-200/80 bg-white p-2 font-mono text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          {/* 前置确定性规则断言配置条（零成本毫秒级校验） */}
          <div className="border-t border-slate-100 bg-slate-50/40 px-4 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                  <ShieldAlert className="h-3.5 w-3.5 text-indigo-600" />
                  <span>前置规则断言 ({activeAssertionCount})：</span>
                </span>

                <button
                  type="button"
                  onClick={() =>
                    setAssertionConfig({
                      noMarkdownFence: !assertionConfig.noMarkdownFence,
                    })
                  }
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                    assertionConfig.noMarkdownFence
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                  title="校验模型输出严禁包含 ``` Markdown 代码块包裹（即时对已有输出生效）"
                >
                  {assertionConfig.noMarkdownFence && (
                    <Check className="h-3 w-3 text-indigo-600" />
                  )}
                  <span>禁止 Markdown 代码块</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setAssertionConfig({
                      validJson: !assertionConfig.validJson,
                    })
                  }
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                    assertionConfig.validJson
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                  title="校验模型输出必须能被 JSON.parse 合法解析"
                >
                  {assertionConfig.validJson && (
                    <Check className="h-3 w-3 text-indigo-600" />
                  )}
                  <span>合法 JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAdvancedAssertions((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                    hasAdvancedRules || showAdvancedAssertions
                      ? 'border-indigo-200 bg-indigo-50/60 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span>正则必含 / 禁含 / 长度断言</span>
                  {showAdvancedAssertions ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              </div>

              <span className="hidden text-[11px] text-slate-400 xl:inline">
                硬规则毫秒级本地判定 + LLM 裁判语义评分混合评估
              </span>
            </div>

            {showAdvancedAssertions && (
              <div className="mt-2.5 grid grid-cols-1 gap-2.5 border-t border-slate-200/60 pt-2.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    正则 / 关键词必含（留空不启用）
                  </label>
                  <input
                    type="text"
                    value={assertionConfig.mustMatchRegex}
                    onChange={(e) =>
                      setAssertionConfig({ mustMatchRegex: e.target.value })
                    }
                    placeholder="如: ^(SELECT|WITH|-- REJECT)"
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    正则 / 关键词禁含（留空不启用）
                  </label>
                  <input
                    type="text"
                    value={assertionConfig.mustNotMatchRegex}
                    onChange={(e) =>
                      setAssertionConfig({ mustNotMatchRegex: e.target.value })
                    }
                    placeholder="如: DROP\\s+TABLE|password"
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    最大输出字符数上限（留空不限）
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={assertionConfig.maxLength ?? ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      setAssertionConfig({
                        maxLength: val ? Math.max(1, Number(val)) : null,
                      });
                    }}
                    placeholder="如: 1000"
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* 跑测控制按钮与实时进度条 */}
      <RunProgressBar />
    </section>
  );
};
