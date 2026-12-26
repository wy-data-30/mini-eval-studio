import React, { useEffect, useMemo } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  Gavel,
  Loader2,
  PenLine,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';
import { ScoreDimension, VariantEvalResult, VariantKey } from '../../types/eval';
import {
  filterEvalCases,
  getCaseAverageScore,
  isBadcaseScore,
} from '../../utils/metrics';

const DIMENSIONS: Array<{
  key: ScoreDimension;
  label: string;
  desc: string;
}> = [
  {
    key: 'accuracy',
    label: '事实准确性 (accuracy)',
    desc: '输出是否与参考答案核心事实一致、逻辑准确',
  },
  {
    key: 'format',
    label: '格式遵循度 (format)',
    desc: '是否严格遵守 Prompt 中的格式与输出结构约束',
  },
  {
    key: 'hallucination',
    label: '幻觉风险 (hallucination)',
    desc: '5 分代表无幻觉，1 分代表严重捏造或无中生有',
  },
];

interface VariantDetailColumnProps {
  caseId: string;
  variant: VariantKey;
  title: string;
  result: VariantEvalResult | undefined;
}

const VariantDetailColumn: React.FC<VariantDetailColumnProps> = ({
  caseId,
  variant,
  title,
  result,
}) => {
  const calibrateScore = useEvalStore((s) => s.calibrateScore);
  const resetSingleCaseCalibration = useEvalStore(
    (s) => s.resetSingleCaseCalibration
  );
  const retrySingleVariant = useEvalStore((s) => s.retrySingleVariant);
  const retryJudgeOnly = useEvalStore((s) => s.retryJudgeOnly);

  if (!result) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-400">
        暂无该版本评测记录
      </div>
    );
  }

  const avg = getCaseAverageScore(result.score);
  const badcase = isBadcaseScore(result.score);
  const isRunError = result.status === 'run_error';
  const isJudgeError = result.status === 'judge_parse_error';
  const isRunning = result.status === 'running';
  const isJudging = result.status === 'judging';
  const isBusy = isRunning || isJudging;
  const hasGeneratedOutput =
    result.status === 'judging' ||
    result.status === 'judge_parse_error' ||
    result.status === 'success';
  const isB = variant === 'B';

  return (
    <div
      className={`flex flex-col rounded-xl border p-4 ${
        isRunError || badcase
          ? 'border-rose-200 bg-rose-50/20'
          : isJudgeError
          ? 'border-amber-300 bg-amber-50/20'
          : isB
          ? 'border-indigo-200 bg-indigo-50/20'
          : 'border-slate-200 bg-white'
      }`}
    >
      {/* Column Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold text-white ${
              isB ? 'bg-indigo-600' : 'bg-slate-700'
            }`}
          >
            {variant}
          </span>
          <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
          {badcase && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
              <AlertTriangle className="h-3 w-3" />
              Badcase (≤ 2 分)
            </span>
          )}
          {isJudgeError && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
              <AlertTriangle className="h-3 w-3" />
              裁判解析失败
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1 font-mono" title="模型响应耗时">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            {result.latencyMs !== null ? `${result.latencyMs} ms` : '-'}
          </span>
          <span
            className="inline-flex items-center gap-1 font-mono"
            title="接口返回的 Token 消耗（未返回则显示 -）"
          >
            <Cpu className="h-3.5 w-3.5 text-slate-400" />
            {result.totalTokens != null ? `${result.totalTokens} tok` : '-'}
          </span>

          {/* 若已有生成输出，提供单独「重试打分」入口（无需重跑生成） */}
          {hasGeneratedOutput && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void retryJudgeOnly(caseId, variant)}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                isJudgeError
                  ? 'border-amber-400 bg-amber-600 text-white hover:bg-amber-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-violet-300 hover:text-violet-700'
              }`}
              title="不重跑生成，仅基于当前输出重新调用裁判打分"
            >
              <Gavel className={`h-3 w-3 ${isJudging ? 'animate-pulse' : ''}`} />
              <span>重试打分</span>
            </button>
          )}

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void retrySingleVariant(caseId, variant)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
              isRunError
                ? 'border-rose-300 bg-rose-600 text-white hover:bg-rose-700'
                : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:text-indigo-700'
            }`}
            title="重新调用被测模型生成输出并自动打分"
          >
            <RotateCw className={`h-3 w-3 ${isRunning ? 'animate-spin' : ''}`} />
            <span>
              {isRunError ? '重试' : result.status === 'idle' ? '单条运行' : '重跑生成'}
            </span>
          </button>
        </div>
      </div>

      {/* 模型输出 / 运行状态展示 */}
      <div className="mt-3">
        <div className="mb-1.5 text-xs font-medium text-slate-600">模型输出 (Output)</div>

        {isRunning ? (
          <div className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/60 p-4 text-xs font-medium text-indigo-700">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>阶段 1/2：正在调用被测模型生成输出，请稍候...</span>
          </div>
        ) : isRunError ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>模型生成请求失败</span>
            </div>
            <p className="leading-relaxed text-rose-800/90">
              {result.errorMessage || '调用被测模型接口失败，请检查网络与 API 配置。'}
            </p>
            <button
              type="button"
              onClick={() => void retrySingleVariant(caseId, variant)}
              className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-rose-700"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>点击重试生成</span>
            </button>
          </div>
        ) : result.status === 'idle' ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-400">
            待跑测：点击上方「开始评测」或本栏右上角「单条运行」即可发起请求。
          </div>
        ) : (
          <pre className="max-h-60 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100 whitespace-pre-wrap break-words">
            {result.output || '（空输出）'}
          </pre>
        )}
      </div>

      {/* 裁判打分阶段动态状态提示 */}
      {isJudging && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50/70 p-3 text-xs font-medium text-violet-800">
          <Loader2 className="h-4 w-4 animate-spin text-violet-600" />
          <span>阶段 2/2：模型输出已就绪，正在调用裁判模型进行三维评分...</span>
        </div>
      )}

      {/* 裁判解析失败容错面板（保留已有生成输出，支持单独重试打分） */}
      {isJudgeError && (
        <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2">
          <div className="flex items-center gap-1.5 font-semibold text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>裁判解析失败（模型输出已完整保留，无需重跑生成）</span>
          </div>
          <p className="leading-relaxed text-amber-900/90">
            {result.errorMessage ||
              '裁判模型返回内容不是合法的评分 JSON，请点击下方按钮单独重试打分。'}
          </p>
          <button
            type="button"
            onClick={() => void retryJudgeOnly(caseId, variant)}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-amber-700"
          >
            <Gavel className="h-3.5 w-3.5" />
            <span>单独重试打分</span>
          </button>
        </div>
      )}

      {/* 历史已生成输出但尚未打分时的补打分提示 */}
      {result.status === 'success' && !result.score && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
          <span>该条输出尚未进行裁判自动打分。</span>
          <button
            type="button"
            onClick={() => void retryJudgeOnly(caseId, variant)}
            className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:text-indigo-700"
          >
            <Gavel className="h-3.5 w-3.5" />
            <span>立即调用裁判打分</span>
          </button>
        </div>
      )}

      {/* 裁判扣分理由 */}
      {result.score && (
        <div
          className={`mt-3 rounded-lg border p-3 text-xs leading-relaxed ${
            badcase
              ? 'border-rose-200 bg-rose-50/80 text-rose-900'
              : 'border-slate-200 bg-slate-50 text-slate-700'
          }`}
        >
          <span className="font-semibold">裁判点评：</span>
          {result.score.reason}
        </div>
      )}

      {/* 三维打分与人工校准交互区 */}
      {result.score && (
        <div className="mt-4 rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-800">
                维度评分与人工校准
              </span>
              {result.isCalibrated && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20">
                  <PenLine className="h-3 w-3" />
                  已人工校准
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {result.isCalibrated && (
                <button
                  type="button"
                  onClick={() => resetSingleCaseCalibration(caseId, variant)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-indigo-600"
                  title="恢复为裁判模型的初始打分"
                >
                  <RotateCcw className="h-3 w-3" />
                  恢复 AI 原分
                </button>
              )}
              <span className="font-mono text-sm font-bold text-slate-900">
                均分 {avg !== null ? avg.toFixed(2) : '--'}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            {DIMENSIONS.map((dim) => {
              const currentScore = result.score![dim.key];
              const origScore = result.originalScore?.[dim.key];
              const isModified =
                result.isCalibrated &&
                origScore !== undefined &&
                origScore !== currentScore;

              return (
                <div
                  key={dim.key}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-800">
                      <span>{dim.label}</span>
                      {isModified && (
                        <span className="text-[11px] text-amber-600">
                          (AI 原分: {origScore})
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">{dim.desc}</div>
                  </div>

                  {/* 1 ~ 5 评分按钮组 */}
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((num) => {
                      const active = currentScore === num;
                      const isLowActive = active && num <= 2;
                      return (
                        <button
                          key={num}
                          type="button"
                          onClick={() =>
                            calibrateScore(caseId, variant, dim.key, num)
                          }
                          className={`h-7 w-7 rounded-md font-mono text-xs font-semibold transition ${
                            isLowActive
                              ? 'bg-rose-600 text-white shadow-sm'
                              : active
                              ? 'bg-indigo-600 text-white shadow-sm'
                              : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300 hover:bg-indigo-50'
                          }`}
                        >
                          {num}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const CaseDetailDrawer: React.FC = () => {
  const cases = useEvalStore((s) => s.cases);
  const records = useEvalStore((s) => s.records);
  const quickFilter = useEvalStore((s) => s.quickFilter);
  const selectedTag = useEvalStore((s) => s.selectedTag);
  const activeCaseId = useEvalStore((s) => s.activeCaseId);
  const setActiveCaseId = useEvalStore((s) => s.setActiveCaseId);

  const filteredCases = useMemo(
    () => filterEvalCases(cases, records, quickFilter, selectedTag),
    [cases, records, quickFilter, selectedTag]
  );

  const currentCase = useMemo(
    () => cases.find((c) => c.id === activeCaseId) ?? null,
    [cases, activeCaseId]
  );

  const currentIndexInFiltered = useMemo(
    () => filteredCases.findIndex((c) => c.id === activeCaseId),
    [filteredCases, activeCaseId]
  );

  const prevCase =
    currentIndexInFiltered > 0 ? filteredCases[currentIndexInFiltered - 1] : null;
  const nextCase =
    currentIndexInFiltered >= 0 &&
    currentIndexInFiltered < filteredCases.length - 1
      ? filteredCases[currentIndexInFiltered + 1]
      : null;

  useEffect(() => {
    if (!activeCaseId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveCaseId(null);
      } else if (e.key === 'ArrowLeft' && prevCase) {
        setActiveCaseId(prevCase.id);
      } else if (e.key === 'ArrowRight' && nextCase) {
        setActiveCaseId(nextCase.id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeCaseId, prevCase, nextCase, setActiveCaseId]);

  if (!activeCaseId || !currentCase) return null;

  const record = records[currentCase.id];

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-900/40 backdrop-blur-sm"
      onClick={() => setActiveCaseId(null)}
    >
      <div
        className="flex h-full w-full max-w-5xl flex-col bg-slate-50 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`用例 ${currentCase.id} 诊断详情`}
      >
        {/* Drawer Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="rounded-md bg-slate-900 px-2.5 py-1 font-mono text-xs font-bold text-white">
              {currentCase.id}
            </span>
            {currentCase.tag && (
              <span className="rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">
                {currentCase.tag}
              </span>
            )}
            <span className="text-sm font-semibold text-slate-800">
              单条用例 A/B 诊断与人工改分
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* 上一条 / 下一条切换 */}
            <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
              <button
                type="button"
                disabled={!prevCase}
                onClick={() => prevCase && setActiveCaseId(prevCase.id)}
                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-slate-700 disabled:cursor-not-allowed disabled:opacity-40 hover:bg-slate-100"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                上一条
              </button>
              <span className="px-2 font-mono text-[11px] text-slate-400">
                {currentIndexInFiltered >= 0
                  ? `${currentIndexInFiltered + 1} / ${filteredCases.length}`
                  : '-'}
              </span>
              <button
                type="button"
                disabled={!nextCase}
                onClick={() => nextCase && setActiveCaseId(nextCase.id)}
                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-slate-700 disabled:cursor-not-allowed disabled:opacity-40 hover:bg-slate-100"
              >
                下一条
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setActiveCaseId(null)}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              title="关闭抽屉 (Esc)"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Drawer Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* 输入与参考答案 */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-4 lg:grid-cols-2">
            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-600">
                用户输入 (Input)
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-slate-50 p-3 text-sm leading-relaxed text-slate-800">
                {currentCase.input}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-semibold text-emerald-700">
                参考答案 / 期望输出 (Expected Output)
              </div>
              <pre className="max-h-40 overflow-auto rounded-lg border border-emerald-200/80 bg-emerald-950 p-3 font-mono text-xs leading-relaxed text-emerald-100 whitespace-pre-wrap break-words">
                {currentCase.expected_output}
              </pre>
            </div>
          </div>

          {/* 左右分栏 A / B 对比 */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <VariantDetailColumn
              caseId={currentCase.id}
              variant="A"
              title="Prompt A（基线版）"
              result={record?.variantA}
            />
            <VariantDetailColumn
              caseId={currentCase.id}
              variant="B"
              title="Prompt B（实验版）"
              result={record?.variantB}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
