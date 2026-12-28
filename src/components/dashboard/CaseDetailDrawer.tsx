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

/**
 * 将词级 Diff 片段按换行符拆分为行数组，使 token_diff 与并排/行级 Diff 保持完全一致的行号槽宽度（0px 切换跳动）
 */
function splitDiffSegmentsIntoLines(segments: DiffSegment[]): DiffSegment[][] {
  const lines: DiffSegment[][] = [[]];
  for (const seg of segments) {
    const parts = seg.text.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) {
        lines.push([]);
      }
      if (parts[i].length > 0) {
        lines[lines.length - 1].push({ op: seg.op, text: parts[i] });
      }
    }
  }
  return lines;
}

const CopyCodeButton: React.FC<{ text: string }> = ({ text }) => {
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
      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium leading-4 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-emerald-600" />
          <span>已复制</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3 text-slate-400" />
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
 * 在 lg 双栏下通过显式 col-start + row-start 保证左右每一段严格水平齐平（0px 错位），窄屏下按 A 全段 → B 全段顺序展示。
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
        className={`${colPlacement} lg:row-span-4 min-w-0 rounded-lg border border-slate-200/80 bg-white p-4 text-xs text-slate-400`}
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
        <div className="flex h-full min-h-[120px] items-center gap-2 rounded-md border border-slate-200/80 bg-slate-50 p-4 text-xs font-medium text-slate-700">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          <span>阶段 1/2：正在调用 {displayModel} 生成输出...</span>
        </div>
      );
    }

    if (isRunError) {
      return (
        <div className="space-y-2 rounded-md border border-rose-200 bg-rose-50/70 p-3.5 text-xs text-rose-900">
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
            className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span>点击重试生成</span>
          </button>
        </div>
      );
    }

    if (isCancelled && !hasGeneratedOutput) {
      return (
        <div className="space-y-2 rounded-md border border-slate-200/80 bg-slate-50 p-3.5 text-xs text-slate-700">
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
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span>继续运行该项</span>
          </button>
        </div>
      );
    }

    if (result.status === 'idle') {
      return (
        <div className="flex min-h-[120px] items-center rounded-md border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-400">
          待跑测：点击上方「开始评测」或本栏右上角「单条运行」即可发起请求。
        </div>
      );
    }

    // 词级 Diff 高亮渲染（浅色高对比表面 + 保留一致行号槽，删除词使用 line-through）
    if (compareMode === 'token_diff' && tokenDiff.length > 0) {
      const relevantSegments = tokenDiff.filter((seg) =>
        isB ? seg.op !== 'delete' : seg.op !== 'insert'
      );
      const tokenLines = splitDiffSegmentsIntoLines(relevantSegments);
      return (
        <div className="max-h-60 min-h-[120px] overflow-y-auto overflow-x-hidden rounded-md border border-slate-200/80 bg-slate-50/80 py-1.5 font-mono text-xs leading-relaxed text-slate-800">
          {tokenLines.map((lineSegs, idx) => (
            <div key={idx} className="flex hover:bg-slate-100/60">
              <span className="w-8 shrink-0 select-none border-r border-slate-200/70 pr-2 text-right text-[11px] leading-relaxed tabular-nums text-slate-400">
                {idx + 1}
              </span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-2.5">
                {lineSegs.length === 0
                  ? ' '
                  : lineSegs.map((seg, sIdx) => {
                      if (seg.op === 'delete') {
                        return (
                          <span
                            key={sIdx}
                            className="rounded-sm bg-rose-100 px-0.5 text-rose-900 line-through decoration-rose-500/70"
                          >
                            {seg.text}
                          </span>
                        );
                      }
                      if (seg.op === 'insert') {
                        return (
                          <span
                            key={sIdx}
                            className="rounded-sm bg-emerald-100 px-0.5 text-emerald-900"
                          >
                            {seg.text}
                          </span>
                        );
                      }
                      return <span key={sIdx}>{seg.text}</span>;
                    })}
              </span>
            </div>
          ))}
        </div>
      );
    }

    // 行级 Diff 高亮渲染（GitHub / Braintrust Light Diff 高对比度配色，行号对比度 > 5.5:1）
    if (compareMode === 'line_diff' && lineDiff.length > 0) {
      const relevantLines = lineDiff.filter((item) =>
        isB ? item.op !== 'delete' : item.op !== 'insert'
      );
      return (
        <div className="max-h-60 min-h-[120px] overflow-y-auto overflow-x-hidden rounded-md border border-slate-200/80 bg-slate-50/80 py-1.5 font-mono text-xs leading-relaxed text-slate-800">
          {relevantLines.map((item, idx) => {
            const lineNo = isB ? item.lineNoB : item.lineNoA;
            const rowCls =
              item.op === 'delete'
                ? 'bg-rose-50/90 text-rose-950'
                : item.op === 'insert'
                ? 'bg-emerald-50/90 text-emerald-950'
                : 'text-slate-800 hover:bg-slate-100/60';
            const gutterCls =
              item.op === 'delete'
                ? 'border-rose-200/80 text-rose-700'
                : item.op === 'insert'
                ? 'border-emerald-200/80 text-emerald-700'
                : 'border-slate-200/70 text-slate-400';
            const markerCls =
              item.op === 'delete'
                ? 'text-rose-600'
                : item.op === 'insert'
                ? 'text-emerald-700'
                : 'text-slate-300';
            const marker =
              item.op === 'delete' ? '-' : item.op === 'insert' ? '+' : ' ';
            return (
              <div key={idx} className={`flex ${rowCls}`}>
                <span
                  className={`w-8 shrink-0 select-none border-r pr-2 text-right text-[11px] leading-relaxed tabular-nums ${gutterCls}`}
                >
                  {lineNo ?? ''}
                </span>
                <span
                  className={`w-5 shrink-0 select-none text-center font-semibold ${markerCls}`}
                >
                  {marker}
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] pr-2.5">
                  {item.line || ' '}
                </span>
              </div>
            );
          })}
        </div>
      );
    }

    // 标准并排原貌视图（浅色表面 + 清晰行号分割槽）
    const lines = (result.output || '（空输出）').split('\n');
    return (
      <div className="max-h-60 min-h-[120px] overflow-y-auto overflow-x-hidden rounded-md border border-slate-200/80 bg-slate-50/80 py-1.5 font-mono text-xs leading-relaxed text-slate-800">
        {lines.map((line, idx) => (
          <div key={idx} className="flex hover:bg-slate-100/70">
            <span className="w-8 shrink-0 select-none border-r border-slate-200/70 pr-2 text-right text-[11px] leading-relaxed tabular-nums text-slate-400">
              {idx + 1}
            </span>
            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-2.5">
              {line || ' '}
            </span>
          </div>
        ))}
      </div>
    );
  };

  return (
    <>
      {/* 段 1（Row 1）：版本头部、模型标识、耗时/Token 与重跑操作（统一中性外框，去彩色边框与粉红顶栏） */}
      <div
        className={`${colPlacement} lg:row-start-1 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-t-lg border border-b-0 border-slate-200/80 bg-white px-4 py-3`}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex h-5 w-5 items-center justify-center rounded font-mono text-[11px] font-semibold ${
              isB ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-800'
            }`}
          >
            {variant}
          </span>
          <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] leading-4 text-slate-600">
            {displayModel}
          </span>
          {badcase && (
            <span className="inline-flex items-center gap-0.5 rounded border border-rose-200/80 bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-rose-700">
              <AlertTriangle className="h-3 w-3" />
              Badcase
            </span>
          )}
          {assertionFailed && (
            <span className="inline-flex items-center gap-0.5 rounded border border-amber-200/80 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-amber-800">
              <ShieldAlert className="h-3 w-3" />
              断言失败
            </span>
          )}
          {isStaleConfig && (
            <span
              title="当前 Prompt 或模型已修改，此结果为旧配置跑出"
              className="inline-flex items-center gap-0.5 rounded border border-dashed border-amber-300 bg-amber-50/70 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-amber-800"
            >
              <History className="h-3 w-3" />
              配置已变更
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] leading-4 text-slate-500">
          <span
            className="inline-flex items-center gap-1 font-mono tabular-nums"
            title="模型响应耗时"
          >
            <Clock className="h-3 w-3 text-slate-400" />
            {result.latencyMs !== null ? `${result.latencyMs}ms` : '-'}
          </span>
          <span
            className="inline-flex items-center gap-1 font-mono tabular-nums"
            title="Token 消耗"
          >
            <Cpu className="h-3 w-3 text-slate-400" />
            {result.totalTokens != null ? `${result.totalTokens}t` : '-'}
          </span>

          {hasGeneratedOutput && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void retryJudgeOnly(caseId, variant)}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium leading-4 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                isJudgeError
                  ? 'border-amber-500 bg-amber-600 text-white hover:bg-amber-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
              }`}
              title={
                result.systemPromptSnapshot
                  ? '不重跑生成，将沿用该条输出生成当时的 Prompt 快照重新调用裁判打分'
                  : '不重跑生成，仅基于当前输出重新调用裁判打分'
              }
            >
              <Gavel className={`h-3 w-3 ${isJudging ? 'animate-pulse' : ''}`} />
              <span>重试打分</span>
            </button>
          )}

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void retrySingleVariant(caseId, variant)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium leading-4 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              isRunError
                ? 'border-rose-600 bg-rose-600 text-white hover:bg-rose-700'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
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
        className={`${colPlacement} lg:row-start-2 flex min-w-0 flex-col border-x border-slate-200/80 bg-white px-4 py-2.5`}
      >
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-500">
            模型输出 (Output)
          </span>
          {hasGeneratedOutput && <CopyCodeButton text={result.output} />}
        </div>
        <div className="flex-1">{renderOutputBody()}</div>
      </div>

      {/* 段 3（Row 3，左右严格齐平）：前置确定性规则断言结果 + 裁判点评/异常诊断 */}
      <div
        className={`${colPlacement} lg:row-start-3 flex min-w-0 flex-col gap-2 border-x border-slate-200/80 bg-white px-4 py-2.5`}
      >
        {hasGeneratedOutput &&
          assertionResult &&
          assertionResult.checkedCount > 0 && (
            <div
              className={`rounded-md border px-3 py-2 text-xs ${
                assertionResult.passed
                  ? 'border-slate-200/80 bg-slate-50 text-slate-600'
                  : 'border-amber-200/90 bg-amber-50/70 text-amber-950'
              }`}
            >
              {assertionResult.passed ? (
                <div className="flex items-center gap-1.5 font-medium text-slate-700">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    前置规则断言通过（{assertionResult.checkedCount}/
                    {assertionResult.checkedCount} 项校验合格）
                  </span>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>
                      前置规则断言未通过（触发 {assertionResult.failures.length}{' '}
                      项硬规则拦截）
                    </span>
                  </div>
                  <ul className="list-inside list-disc space-y-0.5 text-[11px] leading-4 text-amber-900/90">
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
          <div className="flex items-center gap-2 rounded-md border border-slate-200/80 bg-slate-50 p-3 text-xs font-medium text-slate-700">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>阶段 2/2：模型输出已就绪，正在调用裁判模型进行三维评分...</span>
          </div>
        )}

        {isCancelled && hasGeneratedOutput && (
          <div className="space-y-2 rounded-md border border-slate-200/80 bg-slate-50 p-3 text-xs text-slate-700">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <PauseCircle className="h-4 w-4 shrink-0 text-slate-500" />
              <span>裁判打分阶段已停止（模型输出已保留）</span>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void retryJudgeOnly(caseId, variant)}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
            >
              <Gavel className="h-3.5 w-3.5" />
              <span>单独继续打分</span>
            </button>
          </div>
        )}

        {isJudgeError && (
          <div className="space-y-2 rounded-md border border-amber-200/90 bg-amber-50/80 p-3 text-xs text-amber-950">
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
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-amber-700 disabled:opacity-50"
            >
              <Gavel className="h-3.5 w-3.5" />
              <span>单独重试打分</span>
            </button>
          </div>
        )}

        {result.score ? (
          <div
            className={`flex-1 break-words [overflow-wrap:anywhere] rounded-md border p-3 text-xs leading-relaxed ${
              badcase
                ? 'border-rose-200/80 bg-rose-50/50 text-rose-950'
                : 'border-slate-200/80 bg-slate-50 text-slate-700'
            }`}
          >
            <span className="font-semibold text-slate-900">裁判点评：</span>
            {result.score.reason}
          </div>
        ) : (
          !isJudging &&
          !isJudgeError &&
          !(isCancelled && hasGeneratedOutput) && (
            <div className="rounded-md border border-dashed border-slate-200 bg-slate-50/60 p-3 text-xs text-slate-400">
              暂无裁判点评记录
            </div>
          )
        )}
      </div>

      {/* 段 4（Row 4，左右严格齐平）：三维打分、人工改分与校准备注（去嵌套子卡片，直接以细分割线承接） */}
      <div
        className={`${colPlacement} lg:row-start-4 flex min-w-0 flex-col rounded-b-lg border border-t-0 border-slate-200/80 bg-white px-4 pb-4 pt-1`}
      >
        {result.score ? (
          <div className="flex flex-1 flex-col justify-between border-t border-slate-100 pt-3">
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    维度评分与人工校准
                  </span>
                  {result.isCalibrated && (
                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-slate-700">
                      <PenLine className="h-3 w-3 text-slate-400" />
                      已人工校准
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {result.isCalibrated && (
                    <button
                      type="button"
                      onClick={() => resetSingleCaseCalibration(caseId, variant)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium leading-4 text-slate-500 transition-colors hover:text-slate-900"
                      title="恢复为裁判模型的初始打分并清空校准备注"
                    >
                      <RotateCcw className="h-3 w-3" />
                      恢复 AI 原分
                    </button>
                  )}
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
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
                            <span className="font-mono text-[11px] leading-4 text-indigo-600">
                              (AI 原分: {origScore})
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] leading-4 text-slate-400">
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
                              className={`h-7 w-7 rounded-md font-mono text-xs font-medium transition-colors ${
                                isLowActive
                                  ? 'bg-rose-600 text-white'
                                  : active
                                  ? 'bg-slate-900 text-white'
                                  : 'border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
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

            {/* 人工校准备注（精简 placeholder 防止 390px 窄屏截断半字） */}
            <div className="mt-3.5 border-t border-slate-100 pt-3">
              <label className="mb-1 block text-[11px] font-medium leading-4 text-slate-500">
                人工校准备注（自动联动人机对齐度并随 CSV 导出）
              </label>
              <input
                type="text"
                value={result.calibrationNote ?? ''}
                onChange={(e) =>
                  updateCalibrationNote(caseId, variant, e.target.value)
                }
                placeholder="记录改分依据或 Badcase 归因..."
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
          </div>
        ) : (
          <div className="border-t border-slate-100 pt-3 text-xs text-slate-400">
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
      className="fixed inset-0 z-40 flex justify-end bg-slate-900/35 backdrop-blur-[2px]"
      onClick={() => setActiveCaseId(null)}
    >
      <div
        className="flex h-full w-full max-w-5xl flex-col bg-slate-50 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`用例 ${currentCase.id} 诊断详情`}
      >
        {/* Drawer Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 bg-white px-5 py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="max-w-[240px] truncate rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-white">
              {currentCase.id}
            </span>
            {currentCase.tag && (
              <span className="max-w-[180px] truncate rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium leading-4 text-slate-600">
                {currentCase.tag}
              </span>
            )}
            <span className="text-sm font-semibold text-slate-900">
              A/B Diff 诊断与人工校准
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-md border border-slate-200 bg-white p-0.5 text-xs">
              <button
                type="button"
                disabled={!prevCase}
                onClick={() => prevCase && setActiveCaseId(prevCase.id)}
                className="inline-flex items-center gap-1 rounded px-2 py-1 font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                上一条
              </button>
              <span className="px-2 font-mono text-[11px] leading-4 tabular-nums text-slate-400">
                {currentIndexInFiltered >= 0
                  ? `${currentIndexInFiltered + 1} / ${filteredCases.length}`
                  : '-'}
              </span>
              <button
                type="button"
                disabled={!nextCase}
                onClick={() => nextCase && setActiveCaseId(nextCase.id)}
                className="inline-flex items-center gap-1 rounded px-2 py-1 font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
              >
                下一条
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setActiveCaseId(null)}
              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              title="关闭抽屉 (Esc)"
              aria-label="关闭抽屉"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Drawer Scrollable Content */}
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5">
          {/* 输入（含动态变量上下文）与参考答案（浅色代码块，移除荧光绿污染） */}
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200/80 bg-white p-4 lg:grid-cols-2">
            <div className="min-w-0">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs font-medium text-slate-600">
                  用户输入 (Input)
                </span>
                {caseVars.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <Braces className="h-3 w-3 text-slate-400" />
                    {caseVars.map(([k, v]) => (
                      <span
                        key={k}
                        className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] leading-4 text-slate-600"
                      >
                        {`{{${k}}}=${v}`}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="max-h-40 overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-md border border-slate-200/80 bg-slate-50 p-3 text-xs leading-relaxed text-slate-800">
                {currentCase.input}
              </div>
            </div>

            <div className="min-w-0">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600">
                  参考答案 / 期望输出 (Expected Output)
                </span>
                <CopyCodeButton text={currentCase.expected_output} />
              </div>
              <pre className="max-h-40 overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-md border border-slate-200/80 bg-slate-50/90 p-3 font-mono text-xs leading-relaxed text-slate-800">
                {currentCase.expected_output}
              </pre>
            </div>
          </div>

          {/* 对比视图模式切换栏（统一灰槽白滑块分段控件，消除激活色分裂与闪色） */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="输出对比视图模式"
              className="inline-flex items-center rounded-md border border-slate-200/80 bg-slate-100 p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={compareMode === 'side_by_side'}
                onClick={() => setCompareMode('side_by_side')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  compareMode === 'side_by_side'
                    ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                <span>并排视图</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={compareMode === 'token_diff'}
                onClick={() => setCompareMode('token_diff')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  compareMode === 'token_diff'
                    ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileDiff className="h-3.5 w-3.5" />
                <span>词级 Diff 高亮</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={compareMode === 'line_diff'}
                onClick={() => setCompareMode('line_diff')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  compareMode === 'line_diff'
                    ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileDiff className="h-3.5 w-3.5" />
                <span>行级 Diff 高亮</span>
              </button>
            </div>

            {compareMode !== 'side_by_side' && (
              <div className="flex items-center gap-3 text-[11px] leading-4 text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm border border-rose-300 bg-rose-100" />
                  A 移除/差异片段
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm border border-emerald-300 bg-emerald-100" />
                  B 新增/修正片段
                </span>
              </div>
            )}
          </div>

          {/* 四段水平对齐双栏对比 Grid */}
          <div className="grid grid-cols-1 gap-x-4 gap-y-0 lg:grid-cols-2">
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

            <div className="my-2 lg:hidden" />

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
