import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Braces,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns2,
  Copy,
  Cpu,
  FileDiff,
  Gavel,
  History,
  Loader2,
  PauseCircle,
  PenLine,
  RotateCcw,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';
import { ScoreDimension, VariantEvalResult, VariantKey } from '../../types/eval';
import {
  computeVariantConfigHash,
  getEffectiveVariantModel,
} from '../../utils/assertions';
import {
  computeLineDiff,
  computeTokenDiff,
  DiffSegment,
  LineDiffItem,
} from '../../utils/diff';
import {
  filterEvalCases,
  getCaseAverageScore,
  isBadcaseScore,
} from '../../utils/metrics';
import { useBodyScrollLock } from '../../utils/useBodyScrollLock';

type OutputCompareMode = 'side_by_side' | 'token_diff' | 'line_diff';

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

const CopyCodeButton: React.FC<{ text: string; dark?: boolean }> = ({
  text,
  dark = true,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      disabled={!text}
      title="复制文本到剪贴板"
      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition disabled:opacity-40 ${
        dark
          ? 'border border-slate-700 bg-slate-800/90 text-slate-200 hover:bg-slate-700'
          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
      }`}
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-emerald-400" />
          <span>已复制</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" />
          <span>复制</span>
        </>
      )}
    </button>
  );
};

interface VariantAlignedSectionsProps {
  caseId: string;
  variant: VariantKey;
  title: string;
  result: VariantEvalResult | undefined;
  currentConfigHash: string;
  fallbackModel: string;
  isBatchRunning: boolean;
  compareMode: OutputCompareMode;
  tokenDiff: DiffSegment[];
  lineDiff: LineDiffItem[];
}

/**
 * 将单个版本（A 或 B）拆解为 4 个水平对齐的 Grid 行单元（Header / Output / 断言与点评 / 评分与校准备注），
 * 在 lg 双栏下通过显式 col-start + row-start 保证左右每一段严格水平齐平（0px 错位），在窄屏下保持单列自然顺序。
 */
const VariantAlignedSections: React.FC<VariantAlignedSectionsProps> = ({
  caseId,
  variant,
  title,
  result,
  currentConfigHash,
  fallbackModel,
  isBatchRunning,
  compareMode,
  tokenDiff,
  lineDiff,
}) => {
  const calibrateScore = useEvalStore((s) => s.calibrateScore);
  const updateCalibrationNote = useEvalStore((s) => s.updateCalibrationNote);
  const resetSingleCaseCalibration = useEvalStore(
    (s) => s.resetSingleCaseCalibration
  );
  const retrySingleVariant = useEvalStore((s) => s.retrySingleVariant);
  const retryJudgeOnly = useEvalStore((s) => s.retryJudgeOnly);

  const isB = variant === 'B';
  const colPlacement = isB ? 'lg:col-start-2' : 'lg:col-start-1';

  if (!result) {
    return (
      <div
        className={`${colPlacement} lg:row-span-4 min-w-0 rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-400`}
      >
        暂无该版本评测记录
      </div>
    );
  }

  const avg = getCaseAverageScore(result.score);
  const badcase = isBadcaseScore(result.score);
  const isRunError = result.status === 'run_error';
  const isJudgeError = result.status === 'judge_parse_error';
  const isCancelled = result.status === 'cancelled';
  const isRunning = result.status === 'running';
  const isJudging = result.status === 'judging';
  const isBusy = isRunning || isJudging || isBatchRunning;
  const hasGeneratedOutput =
    result.status === 'judging' ||
    result.status === 'judge_parse_error' ||
    result.status === 'success' ||
    (isCancelled && result.latencyMs !== null);
  const isStaleConfig = Boolean(
    result.configHash && result.configHash !== currentConfigHash
  );
  const assertionResult = result.assertionResult;
  const assertionFailed = Boolean(
    assertionResult && assertionResult.checkedCount > 0 && !assertionResult.passed
  );
  const displayModel = result.modelUsed || fallbackModel;

  const renderOutputBody = () => {
    if (isRunning) {
      return (
        <div className="flex h-full min-h-[120px] items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/60 p-4 text-xs font-medium text-indigo-700">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>阶段 1/2：正在调用 {displayModel} 生成输出...</span>
        </div>
      );
    }

    if (isRunError) {
      return (
        <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900">
          <div className="flex items-center gap-1.5 font-semibold text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>模型生成请求失败</span>
          </div>
          <p className="break-words [overflow-wrap:anywhere] leading-relaxed text-rose-800/90">
            {result.errorMessage || '调用被测模型接口失败，请检查网络与 API 配置。'}
          </p>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void retrySingleVariant(caseId, variant)}
            className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span>点击重试生成</span>
          </button>
        </div>
      );
    }

    if (isCancelled && !hasGeneratedOutput) {
      return (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3.5 text-xs text-slate-700">
          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
            <PauseCircle className="h-4 w-4 shrink-0 text-slate-500" />
            <span>生成阶段已停止</span>
          </div>
          <p className="break-words [overflow-wrap:anywhere] leading-relaxed text-slate-600">
            {result.errorMessage || '评测在模型返回前已停止，点击下方按钮可继续运行。'}
          </p>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void retrySingleVariant(caseId, variant)}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span>继续运行该项</span>
          </button>
        </div>
      );
    }

    if (result.status === 'idle') {
      return (
        <div className="flex min-h-[120px] items-center rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-400">
          待跑测：点击上方「开始评测」或本栏右上角「单条运行」即可发起请求。
        </div>
      );
    }

    // 词级 Diff 高亮渲染（A 侧高亮删除项，B 侧高亮新增项）
    if (compareMode === 'token_diff' && tokenDiff.length > 0) {
      const relevantSegments = tokenDiff.filter((seg) =>
        isB ? seg.op !== 'delete' : seg.op !== 'insert'
      );
      return (
        <pre className="max-h-60 min-h-[120px] overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-lg bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100">
          {relevantSegments.map((seg, idx) => {
            if (seg.op === 'delete') {
              return (
                <span
                  key={idx}
                  className="rounded-sm bg-rose-500/30 px-0.5 text-rose-200 underline decoration-rose-400/70"
                >
                  {seg.text}
                </span>
              );
            }
            if (seg.op === 'insert') {
              return (
                <span
                  key={idx}
                  className="rounded-sm bg-emerald-500/30 px-0.5 text-emerald-200"
                >
                  {seg.text}
                </span>
              );
            }
            return <span key={idx}>{seg.text}</span>;
          })}
        </pre>
      );
    }

    // 行级 Diff 高亮渲染（带行号与 +/- 差异前缀）
    if (compareMode === 'line_diff' && lineDiff.length > 0) {
      const relevantLines = lineDiff.filter((item) =>
        isB ? item.op !== 'delete' : item.op !== 'insert'
      );
      return (
        <div className="max-h-60 min-h-[120px] overflow-y-auto overflow-x-hidden rounded-lg bg-slate-900 py-2 font-mono text-xs leading-relaxed text-slate-100">
          {relevantLines.map((item, idx) => {
            const lineNo = isB ? item.lineNoB : item.lineNoA;
            const isDiff = item.op !== 'equal';
            const rowCls =
              item.op === 'delete'
                ? 'bg-rose-500/20 text-rose-100'
                : item.op === 'insert'
                ? 'bg-emerald-500/20 text-emerald-100'
                : 'text-slate-200';
            const marker =
              item.op === 'delete' ? '-' : item.op === 'insert' ? '+' : ' ';
            return (
              <div key={idx} className={`flex px-2.5 py-0.5 ${rowCls}`}>
                <span className="w-7 shrink-0 select-none text-right text-[10px] text-slate-500">
                  {lineNo ?? ''}
                </span>
                <span
                  className={`w-4 shrink-0 select-none text-center font-bold ${
                    isDiff
                      ? item.op === 'delete'
                        ? 'text-rose-400'
                        : 'text-emerald-400'
                      : 'text-slate-600'
                  }`}
                >
                  {marker}
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                  {item.line || ' '}
                </span>
              </div>
            );
          })}
        </div>
      );
    }

    // 标准并排原貌视图（带行号）
    const lines = (result.output || '（空输出）').split('\n');
    return (
      <div className="max-h-60 min-h-[120px] overflow-y-auto overflow-x-hidden rounded-lg bg-slate-900 py-2 font-mono text-xs leading-relaxed text-slate-100">
        {lines.map((line, idx) => (
          <div key={idx} className="flex px-2.5 py-0.5 hover:bg-slate-800/70">
            <span className="mr-3 w-6 shrink-0 select-none text-right text-[10px] text-slate-500">
              {idx + 1}
            </span>
            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
              {line || ' '}
            </span>
          </div>
        ))}
      </div>
    );
  };

  return (
    <>
      {/* 段 1（Row 1）：版本头部、模型标识、耗时/Token 与重跑操作 */}
      <div
        className={`${colPlacement} lg:row-start-1 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-t-xl border border-b-0 px-4 py-3 ${
          isRunError || badcase
            ? 'border-rose-200 bg-rose-50/40'
            : isB
            ? 'border-indigo-200 bg-indigo-50/40'
            : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold text-white ${
              isB ? 'bg-indigo-600' : 'bg-slate-700'
            }`}
          >
            {variant}
          </span>
          <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
            {displayModel}
          </span>
          {badcase && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
              <AlertTriangle className="h-3 w-3" />
              Badcase
            </span>
          )}
          {assertionFailed && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-800">
              <ShieldAlert className="h-3 w-3" />
              断言失败
            </span>
          )}
          {isStaleConfig && (
            <span
              title="当前 Prompt 或模型已修改，此结果为旧配置跑出"
              className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-amber-400 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
            >
              <History className="h-3 w-3" />
              配置已变更
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span
            className="inline-flex items-center gap-1 font-mono tabular-nums"
            title="模型响应耗时"
          >
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            {result.latencyMs !== null ? `${result.latencyMs}ms` : '-'}
          </span>
          <span
            className="inline-flex items-center gap-1 font-mono tabular-nums"
            title="Token 消耗"
          >
            <Cpu className="h-3.5 w-3.5 text-slate-400" />
            {result.totalTokens != null ? `${result.totalTokens}t` : '-'}
          </span>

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
              {isRunError
                ? '重试'
                : result.status === 'idle'
                ? '单条运行'
                : isCancelled && !hasGeneratedOutput
                ? '继续运行'
                : '重跑生成'}
            </span>
          </button>
        </div>
      </div>

      {/* 段 2（Row 2，左右严格齐平）：模型输出代码块 + 一键复制 */}
      <div
        className={`${colPlacement} lg:row-start-2 flex min-w-0 flex-col border-x bg-white px-4 py-3 ${
          isRunError || badcase
            ? 'border-rose-200'
            : isB
            ? 'border-indigo-200'
            : 'border-slate-200'
        }`}
      >
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-600">
            模型输出 (Output)
          </span>
          {hasGeneratedOutput && (
            <CopyCodeButton text={result.output} dark={false} />
          )}
        </div>
        <div className="flex-1">{renderOutputBody()}</div>
      </div>

      {/* 段 3（Row 3，左右严格齐平）：前置确定性规则断言结果 + 裁判点评/异常诊断 */}
      <div
        className={`${colPlacement} lg:row-start-3 flex min-w-0 flex-col gap-2.5 border-x bg-white px-4 py-2.5 ${
          isRunError || badcase
            ? 'border-rose-200'
            : isB
            ? 'border-indigo-200'
            : 'border-slate-200'
        }`}
      >
        {/* 前置确定性规则断言诊断条 */}
        {hasGeneratedOutput &&
          assertionResult &&
          assertionResult.checkedCount > 0 && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                assertionResult.passed
                  ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                  : 'border-orange-200 bg-orange-50/80 text-orange-950'
              }`}
            >
              {assertionResult.passed ? (
                <div className="flex items-center gap-1.5 font-medium text-emerald-800">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    前置规则断言通过（{assertionResult.checkedCount}/
                    {assertionResult.checkedCount} 项硬规则校验合格）
                  </span>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-orange-900">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-orange-600" />
                    <span>
                      前置规则断言未通过（触发 {assertionResult.failures.length}{' '}
                      项硬规则拦截）
                    </span>
                  </div>
                  <ul className="list-inside list-disc space-y-0.5 text-[11px] text-orange-900/90">
                    {assertionResult.failures.map((f, idx) => (
                      <li
                        key={idx}
                        className="break-words [overflow-wrap:anywhere]"
                      >
                        <strong>{f.label}</strong>：{f.detail}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

        {isJudging && (
          <div className="flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50/70 p-3 text-xs font-medium text-violet-800">
            <Loader2 className="h-4 w-4 animate-spin text-violet-600" />
            <span>阶段 2/2：模型输出已就绪，正在调用裁判模型进行三维评分...</span>
          </div>
        )}

        {isCancelled && hasGeneratedOutput && (
          <div className="space-y-2 rounded-lg border border-slate-300 bg-slate-50 p-3 text-xs text-slate-700">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <PauseCircle className="h-4 w-4 shrink-0 text-slate-500" />
              <span>裁判打分阶段已停止（模型输出已保留）</span>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void retryJudgeOnly(caseId, variant)}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              <Gavel className="h-3.5 w-3.5" />
              <span>单独继续打分</span>
            </button>
          </div>
        )}

        {isJudgeError && (
          <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
            <div className="flex items-center gap-1.5 font-semibold text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>裁判解析失败（模型输出已完整保留）</span>
            </div>
            <p className="break-words [overflow-wrap:anywhere] leading-relaxed text-amber-900/90">
              {result.errorMessage}
            </p>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void retryJudgeOnly(caseId, variant)}
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
            >
              <Gavel className="h-3.5 w-3.5" />
              <span>单独重试打分</span>
            </button>
          </div>
        )}

        {result.score ? (
          <div
            className={`flex-1 break-words [overflow-wrap:anywhere] rounded-lg border p-3 text-xs leading-relaxed ${
              badcase
                ? 'border-rose-200 bg-rose-50/80 text-rose-900'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <span className="font-semibold">裁判点评：</span>
            {result.score.reason}
          </div>
        ) : (
          !isJudging &&
          !isJudgeError &&
          !(isCancelled && hasGeneratedOutput) && (
            <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-3 text-xs text-slate-400">
              暂无裁判点评记录
            </div>
          )
        )}
      </div>

      {/* 段 4（Row 4，左右严格齐平）：三维打分、人工改分与校准备注 */}
      <div
        className={`${colPlacement} lg:row-start-4 flex min-w-0 flex-col rounded-b-xl border border-t-0 bg-white px-4 pb-4 pt-2 ${
          isRunError || badcase
            ? 'border-rose-200'
            : isB
            ? 'border-indigo-200'
            : 'border-slate-200'
        }`}
      >
        {result.score ? (
          <div className="flex flex-1 flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/40 p-3.5">
            <div>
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
                      title="恢复为裁判模型的初始打分并清空校准备注"
                    >
                      <RotateCcw className="h-3 w-3" />
                      恢复 AI 原分
                    </button>
                  )}
                  <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                    均分 {avg !== null ? avg.toFixed(2) : '--'}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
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
                            <span className="font-mono text-[11px] font-semibold text-amber-600">
                              (AI 原分: {origScore})
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {dim.desc}
                        </div>
                      </div>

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
                                  : 'border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:bg-indigo-50'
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

            {/* 人工校准备注（同步导出至 CSV 报告） */}
            <div className="mt-3.5 border-t border-slate-200/80 pt-3">
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                人工校准备注（自动联动人机对齐度并随 CSV 导出）
              </label>
              <input
                type="text"
                value={result.calibrationNote ?? ''}
                onChange={(e) =>
                  updateCalibrationNote(caseId, variant, e.target.value)
                }
                placeholder="填写改分依据、裁判偏差说明或 Badcase 归因备注..."
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 p-3 text-xs text-slate-400">
            完成裁判打分后可在此进行人工校准与备注
          </div>
        )}
      </div>
    </>
  );
};

export const CaseDetailDrawer: React.FC = () => {
  const cases = useEvalStore((s) => s.cases);
  const records = useEvalStore((s) => s.records);
  const promptA = useEvalStore((s) => s.promptA);
  const promptB = useEvalStore((s) => s.promptB);
  const apiSettings = useEvalStore((s) => s.apiSettings);
  const quickFilter = useEvalStore((s) => s.quickFilter);
  const selectedTag = useEvalStore((s) => s.selectedTag);
  const activeCaseId = useEvalStore((s) => s.activeCaseId);
  const isBatchRunning = useEvalStore((s) => s.batchRun.isRunning);
  const isSettingsOpen = useEvalStore((s) => s.isSettingsOpen);
  const hasConfirmDialog = useEvalStore((s) => s.confirmDialog !== null);
  const setActiveCaseId = useEvalStore((s) => s.setActiveCaseId);

  const [compareMode, setCompareMode] =
    useState<OutputCompareMode>('side_by_side');

  const modelA = getEffectiveVariantModel(promptA, apiSettings);
  const modelB = getEffectiveVariantModel(promptB, apiSettings);
  const currentHashA = useMemo(
    () => computeVariantConfigHash(promptA, modelA),
    [promptA, modelA]
  );
  const currentHashB = useMemo(
    () => computeVariantConfigHash(promptB, modelB),
    [promptB, modelB]
  );

  const filteredCases = useMemo(
    () => filterEvalCases(cases, records, quickFilter, selectedTag),
    [cases, records, quickFilter, selectedTag]
  );

  const currentCase = useMemo(
    () => cases.find((c) => c.id === activeCaseId) ?? null,
    [cases, activeCaseId]
  );

  const isOpen = Boolean(activeCaseId && currentCase);
  useBodyScrollLock(isOpen);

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
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isSettingsOpen || hasConfirmDialog) return;

      if (e.key === 'Escape') {
        setActiveCaseId(null);
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowLeft' && prevCase) {
        setActiveCaseId(prevCase.id);
      } else if (e.key === 'ArrowRight' && nextCase) {
        setActiveCaseId(nextCase.id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    isSettingsOpen,
    hasConfirmDialog,
    prevCase,
    nextCase,
    setActiveCaseId,
  ]);

  const record = currentCase ? records[currentCase.id] : undefined;
  const outputA = record?.variantA.output ?? '';
  const outputB = record?.variantB.output ?? '';

  const tokenDiff = useMemo(
    () =>
      compareMode === 'token_diff' ? computeTokenDiff(outputA, outputB) : [],
    [compareMode, outputA, outputB]
  );
  const lineDiff = useMemo(
    () =>
      compareMode === 'line_diff' ? computeLineDiff(outputA, outputB) : [],
    [compareMode, outputA, outputB]
  );

  if (!activeCaseId || !currentCase) return null;

  const caseVars = currentCase.variables
    ? Object.entries(currentCase.variables)
    : [];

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
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="max-w-[260px] truncate rounded-md bg-slate-900 px-2.5 py-1 font-mono text-xs font-bold text-white">
              {currentCase.id}
            </span>
            {currentCase.tag && (
              <span className="max-w-[180px] truncate rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">
                {currentCase.tag}
              </span>
            )}
            <span className="text-sm font-semibold text-slate-800">
              单条用例 A/B Diff 诊断与人工校准
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
              <button
                type="button"
                disabled={!prevCase}
                onClick={() => prevCase && setActiveCaseId(prevCase.id)}
                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                上一条
              </button>
              <span className="px-2 font-mono text-[11px] tabular-nums text-slate-400">
                {currentIndexInFiltered >= 0
                  ? `${currentIndexInFiltered + 1} / ${filteredCases.length}`
                  : '-'}
              </span>
              <button
                type="button"
                disabled={!nextCase}
                onClick={() => nextCase && setActiveCaseId(nextCase.id)}
                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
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
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* 输入（含动态变量上下文）与参考答案 */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-4 lg:grid-cols-2">
            <div className="min-w-0">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs font-semibold text-slate-600">
                  用户输入 (Input)
                </span>
                {caseVars.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <Braces className="h-3 w-3 text-indigo-500" />
                    {caseVars.map(([k, v]) => (
                      <span
                        key={k}
                        className="rounded border border-indigo-100 bg-indigo-50/70 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700"
                      >
                        {`{{${k}}}=${v}`}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="max-h-40 overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-lg border border-slate-200/80 bg-slate-50 p-3 text-sm leading-relaxed text-slate-800">
                {currentCase.input}
              </div>
            </div>

            <div className="min-w-0">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  参考答案 / 期望输出 (Expected Output)
                </span>
                <CopyCodeButton
                  text={currentCase.expected_output}
                  dark={false}
                />
              </div>
              <pre className="max-h-40 overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-lg border border-slate-700 bg-slate-900 p-3 font-mono text-xs leading-relaxed text-emerald-300">
                {currentCase.expected_output}
              </pre>
            </div>
          </div>

          {/* 对比视图模式切换栏：[并排视图 | 词级 Diff 高亮 | 行级 Diff 高亮] */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm">
              <button
                type="button"
                onClick={() => setCompareMode('side_by_side')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  compareMode === 'side_by_side'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                <span>并排视图</span>
              </button>
              <button
                type="button"
                onClick={() => setCompareMode('token_diff')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  compareMode === 'token_diff'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <FileDiff className="h-3.5 w-3.5" />
                <span>词级 Diff 高亮</span>
              </button>
              <button
                type="button"
                onClick={() => setCompareMode('line_diff')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  compareMode === 'line_diff'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <FileDiff className="h-3.5 w-3.5" />
                <span>行级 Diff 高亮</span>
              </button>
            </div>

            {compareMode !== 'side_by_side' && (
              <div className="flex items-center gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-rose-500/40 ring-1 ring-rose-500/50" />
                  A 移除/差异片段
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500/40 ring-1 ring-emerald-500/50" />
                  B 新增/修正片段
                </span>
              </div>
            )}
          </div>

          {/* 三段水平对齐双栏对比 Grid（Header + Output + 点评断言 + 评分校准 左右严格齐平） */}
          <div className="grid grid-cols-1 gap-x-5 gap-y-0 lg:grid-cols-2">
            <VariantAlignedSections
              caseId={currentCase.id}
              variant="A"
              title="Prompt A（基线版）"
              result={record?.variantA}
              currentConfigHash={currentHashA}
              fallbackModel={modelA}
              isBatchRunning={isBatchRunning}
              compareMode={compareMode}
              tokenDiff={tokenDiff}
              lineDiff={lineDiff}
            />

            <div className="my-2.5 lg:hidden" />

            <VariantAlignedSections
              caseId={currentCase.id}
              variant="B"
              title="Prompt B（实验版）"
              result={record?.variantB}
              currentConfigHash={currentHashB}
              fallbackModel={modelB}
              isBatchRunning={isBatchRunning}
              compareMode={compareMode}
              tokenDiff={tokenDiff}
              lineDiff={lineDiff}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
