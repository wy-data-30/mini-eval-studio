import React, { useEffect, useMemo, useState } from 'react';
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

function hasAnyPersistedEvalOutput(): boolean {
  const { cases, records } = useEvalStore.getState();
  return cases.some((c) => {
    const rec = records[c.id];
    return Boolean(
      rec && (rec.variantA.status !== 'idle' || rec.variantB.status !== 'idle')
    );
  });
}

export const PromptAbEditor: React.FC = () => {
  const promptA = useEvalStore((s) => s.promptA);
  const promptB = useEvalStore((s) => s.promptB);
  const cases = useEvalStore((s) => s.cases);
  const datasetSessionId = useEvalStore((s) => s.datasetSessionId);
  const globalTargetModel = useEvalStore((s) => s.apiSettings.targetModel);
  const assertionConfig = useEvalStore((s) => s.assertionConfig);
  const isRunning = useEvalStore((s) => s.batchRun.isRunning);
  const setPromptConfig = useEvalStore((s) => s.setPromptConfig);
  const setAssertionConfig = useEvalStore((s) => s.setAssertionConfig);

  // 已有跑测结果（如开箱 Demo 或复盘态）默认单行折叠，把 1280×720 首屏留给指标卡与主结果表；导入新数据集则自动展开
  const [collapsed, setCollapsed] = useState<boolean>(() =>
    hasAnyPersistedEvalOutput()
  );
  const [showAdvancedAssertions, setShowAdvancedAssertions] = useState(false);

  useEffect(() => {
    setCollapsed(hasAnyPersistedEvalOutput());
  }, [datasetSessionId]);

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
    <section className="overflow-hidden rounded-lg border border-slate-200/80 bg-white">
      {collapsed ? (
        <RunProgressBar
          collapsed
          onExpandEditor={() => setCollapsed(false)}
          activeAssertionCount={activeAssertionCount}
          usedVarsCount={usedVars.length}
        />
      ) : (
        <>
          {/* Header bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-3.5 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
                <span>Prompt A/B 配置与前置规则断言</span>
              </div>

              {usedVars.length > 0 && (
                <div className="hidden flex-wrap items-center gap-1 sm:flex">
                  <span className="inline-flex items-center gap-0.5 text-[11px] leading-4 text-slate-400">
                    <Braces className="h-3 w-3" />
                    插值：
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
                        className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[11px] leading-4 ${
                          bound
                            ? 'bg-slate-100 text-slate-700'
                            : 'bg-amber-50 text-amber-800 border border-amber-200/80'
                        }`}
                      >
                        {`{{${v}}}`}
                        {bound ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          ' ?'
                        )}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <span>收起配置区</span>
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            </button>
          </div>

          {/* 平铺双栏 A/B 编辑器（使用 1px 细分割线替代多层套框与彩色底块） */}
          <div className="grid grid-cols-1 divide-y divide-slate-200/80 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            {/* Prompt A */}
            <div className="p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-slate-200 font-mono text-[11px] font-semibold text-slate-800">
                    A
                  </span>
                  <span className="text-xs font-semibold text-slate-800">
                    基线版
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <label
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50/70 px-2 py-0.5 text-[11px] text-slate-600 transition-colors focus-within:border-slate-400 focus-within:bg-white"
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
                      className="w-32 bg-transparent font-mono text-[11px] leading-4 text-slate-800 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed"
                    />
                  </label>

                  <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <span>Temp</span>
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
                    <span className="w-6 text-right font-mono text-[11px] font-medium tabular-nums text-slate-700">
                      {promptA.temperature.toFixed(1)}
                    </span>
                  </label>
                </div>
              </div>
              <textarea
                rows={5}
                disabled={isRunning}
                value={promptA.systemPrompt}
                onChange={(e) =>
                  setPromptConfig('A', { systemPrompt: e.target.value })
                }
                placeholder="输入基线版 System Prompt（支持 {{列名}} 动态插值）..."
                className="w-full resize-y rounded-md border border-slate-200 bg-slate-50/50 p-2.5 font-mono text-xs leading-relaxed text-slate-800 transition-colors focus:border-slate-400 focus:bg-white focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            {/* Prompt B */}
            <div className="p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-slate-900 font-mono text-[11px] font-semibold text-white">
                    B
                  </span>
                  <span className="text-xs font-semibold text-slate-800">
                    实验版
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <label
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50/70 px-2 py-0.5 text-[11px] text-slate-600 transition-colors focus-within:border-slate-400 focus-within:bg-white"
                    title="Prompt B 独立模型名（留空默认复用全局被测模型，可用于跨模型选型降本对比）"
                  >
                    <Cpu className="h-3 w-3 shrink-0 text-slate-400" />
                    <input
                      type="text"
                      disabled={isRunning}
                      value={promptB.model ?? ''}
                      onChange={(e) =>
                        setPromptConfig('B', { model: e.target.value })
                      }
                      placeholder={`默认 (${globalTargetModel || 'gpt-4o-mini'})`}
                      aria-label="Prompt B 独立模型名称"
                      className="w-32 bg-transparent font-mono text-[11px] leading-4 text-slate-800 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed"
                    />
                  </label>

                  <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <span>Temp</span>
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
                      className="h-1.5 w-16 cursor-pointer accent-slate-900 disabled:cursor-not-allowed"
                    />
                    <span className="w-6 text-right font-mono text-[11px] font-medium tabular-nums text-slate-700">
                      {promptB.temperature.toFixed(1)}
                    </span>
                  </label>
                </div>
              </div>
              <textarea
                rows={5}
                disabled={isRunning}
                value={promptB.systemPrompt}
                onChange={(e) =>
                  setPromptConfig('B', { systemPrompt: e.target.value })
                }
                placeholder="输入实验版 System Prompt（支持 {{列名}} 动态插值）..."
                className="w-full resize-y rounded-md border border-slate-200 bg-slate-50/50 p-2.5 font-mono text-xs leading-relaxed text-slate-800 transition-colors focus:border-slate-400 focus:bg-white focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          {/* 前置确定性规则断言配置条 */}
          <div className="border-t border-slate-200/80 bg-slate-50/40 px-3.5 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                  <ShieldAlert className="h-3.5 w-3.5 text-slate-400" />
                  <span>规则断言 ({activeAssertionCount})：</span>
                </span>

                <button
                  type="button"
                  onClick={() =>
                    setAssertionConfig({
                      noMarkdownFence: !assertionConfig.noMarkdownFence,
                    })
                  }
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 transition-colors ${
                    assertionConfig.noMarkdownFence
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                  title="校验模型输出严禁包含 ``` Markdown 代码块包裹（即时对已有输出生效）"
                >
                  {assertionConfig.noMarkdownFence && (
                    <Check className="h-3 w-3 text-emerald-400" />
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
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 transition-colors ${
                    assertionConfig.validJson
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                  title="校验模型输出必须能被 JSON.parse 合法解析"
                >
                  {assertionConfig.validJson && (
                    <Check className="h-3 w-3 text-emerald-400" />
                  )}
                  <span>合法 JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAdvancedAssertions((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 transition-colors ${
                    hasAdvancedRules || showAdvancedAssertions
                      ? 'border-slate-300 bg-slate-100 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <span>正则 / 长度断言</span>
                  {showAdvancedAssertions ? (
                    <ChevronUp className="h-3 w-3 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-3 w-3 text-slate-400" />
                  )}
                </button>
              </div>

              <span className="hidden text-[11px] leading-4 text-slate-400 xl:inline">
                本地硬规则毫秒级判定 + LLM 裁判语义评分混合评估
              </span>
            </div>

            {showAdvancedAssertions && (
              <div className="mt-2.5 grid grid-cols-1 gap-2.5 border-t border-slate-200/70 pt-2.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium leading-4 text-slate-600">
                    正则 / 关键词必含（留空不启用）
                  </label>
                  <input
                    type="text"
                    value={assertionConfig.mustMatchRegex}
                    onChange={(e) =>
                      setAssertionConfig({ mustMatchRegex: e.target.value })
                    }
                    placeholder="如: ^(SELECT|WITH|-- REJECT)"
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800 focus:border-slate-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium leading-4 text-slate-600">
                    正则 / 关键词禁含（留空不启用）
                  </label>
                  <input
                    type="text"
                    value={assertionConfig.mustNotMatchRegex}
                    onChange={(e) =>
                      setAssertionConfig({ mustNotMatchRegex: e.target.value })
                    }
                    placeholder="如: DROP\\s+TABLE|password"
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800 focus:border-slate-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium leading-4 text-slate-600">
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
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800 focus:border-slate-400 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 跑测控制按钮与实时进度条 */}
          <RunProgressBar />
        </>
      )}
    </section>
  );
};
