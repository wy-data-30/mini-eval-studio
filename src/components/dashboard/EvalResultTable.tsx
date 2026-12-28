import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Gavel,
  History,
  Loader2,
  PauseCircle,
  PenLine,
  RotateCw,
  SearchX,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';
import { ScoreDimension, VariantEvalResult, VariantKey } from '../../types/eval';
import {
  computeVariantConfigHash,
  getEffectiveVariantModel,
} from '../../utils/assertions';
import {
  filterEvalCases,
  getCaseAverageScore,
  isBadcaseScore,
} from '../../utils/metrics';

const DIMENSION_META: Array<{
  key: ScoreDimension;
  shortLabel: string;
  title: string;
}> = [
  { key: 'accuracy', shortLabel: '准', title: '事实准确性 (accuracy)' },
  { key: 'format', shortLabel: '格', title: '格式遵循度 (format)' },
  {
    key: 'hallucination',
    shortLabel: '幻',
    title: '幻觉风险 (hallucination · 5=无幻觉)',
  },
];

/**
 * 常态归灰、仅异常着色：4~5 分保持克制中性白底，3 分微灰强调，仅 ≤2 分使用 rose 警示
 */
function getCapsuleColorClass(score: number): string {
  if (score <= 2) {
    return 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100/80';
  }
  if (score === 3) {
    return 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100';
  }
  return 'border-slate-200/90 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50';
}

interface PopoverPosition {
  top: number;
  left: number;
  openBelow: boolean;
}

const POPOVER_WIDTH = 180;
const POPOVER_HEIGHT = 74;
const HEADER_SAFE_TOP = 60;

interface ScoreCapsuleGroupProps {
  caseId: string;
  variant: VariantKey;
  result: VariantEvalResult;
  preferBottom?: boolean;
}

/**
 * 评分胶囊组：采用 document.body Portal + fixed 视口夹紧定位，
 * 首行/贴近顶栏时自动向下翻转，彻底脱离 .overflow-x-auto 裁切且不侵入表头。
 */
const ScoreCapsuleGroup: React.FC<ScoreCapsuleGroupProps> = ({
  caseId,
  variant,
  result,
  preferBottom = false,
}) => {
  const calibrateScore = useEvalStore((s) => s.calibrateScore);
  const [openDim, setOpenDim] = useState<ScoreDimension | null>(null);
  const [popoverPos, setPopoverPos] = useState<PopoverPosition | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const closePopover = useCallback(() => {
    setOpenDim(null);
    setPopoverPos(null);
  }, []);

  useEffect(() => {
    if (!openDim) return;

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      closePopover();
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closePopover();
      }
    };
    const handleScrollOrResize = () => {
      closePopover();
    };

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc, true);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc, true);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [openDim, closePopover]);

  if (!result.score) return null;

  const handleToggleCapsule = (
    dimKey: ScoreDimension,
    triggerEl: HTMLButtonElement
  ) => {
    if (openDim === dimKey) {
      closePopover();
      return;
    }
    const rect = triggerEl.getBoundingClientRect();
    const canOpenAbove =
      !preferBottom && rect.top - POPOVER_HEIGHT - 8 >= HEADER_SAFE_TOP;
    const canOpenBelow =
      rect.bottom + POPOVER_HEIGHT + 8 <= window.innerHeight;
    const openBelow = preferBottom
      ? canOpenBelow
      : !canOpenAbove && canOpenBelow;
    const top = openBelow ? rect.bottom + 6 : rect.top - 6;
    const left = Math.max(
      12,
      Math.min(rect.left, window.innerWidth - POPOVER_WIDTH - 12)
    );

    setOpenDim(dimKey);
    setPopoverPos({ top, left, openBelow });
  };

  const activeDimMeta = openDim
    ? DIMENSION_META.find((d) => d.key === openDim) ?? null
    : null;
  const activeVal = openDim ? result.score[openDim] : null;
  const activeOrigVal = openDim ? result.originalScore?.[openDim] : undefined;

  return (
    <div
      ref={containerRef}
      className="flex flex-wrap items-center gap-1"
      onClick={(e) => e.stopPropagation()}
    >
      {DIMENSION_META.map((dim) => {
        const val = result.score![dim.key];
        const origVal = result.originalScore?.[dim.key];
        const isEdited =
          result.isCalibrated && origVal !== undefined && origVal !== val;
        const isOpen = openDim === dim.key;

        return (
          <button
            key={dim.key}
            type="button"
            aria-label={`${caseId} Prompt ${variant} ${dim.title}`}
            title={`${dim.title}：当前 ${val} 分${
              isEdited ? `（AI 原分 ${origVal} 分）` : ''
            }，点击快速人工改分`}
            onClick={(e) => handleToggleCapsule(dim.key, e.currentTarget)}
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium leading-4 tabular-nums transition-colors ${getCapsuleColorClass(
              val
            )} ${isOpen ? 'ring-2 ring-slate-900/15 border-slate-400' : ''}`}
          >
            <span className="font-sans font-normal opacity-70">
              {dim.shortLabel}
            </span>
            <span>{val}</span>
            {isEdited && (
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
            )}
          </button>
        );
      })}

      {openDim &&
        activeDimMeta &&
        activeVal !== null &&
        popoverPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={`校准 ${activeDimMeta.title}`}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: popoverPos.top,
              left: popoverPos.left,
              width: POPOVER_WIDTH,
              transform: popoverPos.openBelow
                ? 'translateY(0)'
                : 'translateY(-100%)',
              zIndex: 60,
            }}
            className="rounded-lg border border-slate-200/90 bg-white p-2 shadow-lg"
          >
            <div className="mb-1.5 flex items-center justify-between text-[11px] leading-4 text-slate-500">
              <span className="font-medium text-slate-800">
                {activeDimMeta.shortLabel} · 人工改分
              </span>
              {activeOrigVal !== undefined && (
                <span className="font-mono tabular-nums text-slate-400">
                  AI:{activeOrigVal}
                </span>
              )}
            </div>
            <div className="flex items-center justify-between gap-1">
              {[1, 2, 3, 4, 5].map((num) => {
                const active = activeVal === num;
                return (
                  <button
                    key={num}
                    type="button"
                    onClick={() => {
                      calibrateScore(caseId, variant, openDim, num);
                      closePopover();
                    }}
                    className={`h-6 w-7 rounded font-mono text-xs font-medium transition-colors ${
                      active && num <= 2
                        ? 'bg-rose-600 text-white'
                        : active
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {num}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

interface InlineScoreCellProps {
  caseId: string;
  variant: VariantKey;
  result: VariantEvalResult | undefined;
  currentConfigHash: string;
  isBatchRunning: boolean;
  isFirstRow: boolean;
}

const InlineScoreCell: React.FC<InlineScoreCellProps> = ({
  caseId,
  variant,
  result,
  currentConfigHash,
  isBatchRunning,
  isFirstRow,
}) => {
  const retrySingleVariant = useEvalStore((s) => s.retrySingleVariant);
  const retryJudgeOnly = useEvalStore((s) => s.retryJudgeOnly);

  const handleRetryFull = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isBatchRunning) return;
    void retrySingleVariant(caseId, variant);
  };

  const handleRetryJudge = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isBatchRunning) return;
    void retryJudgeOnly(caseId, variant);
  };

  const batchDisabledTip = isBatchRunning
    ? '批量评测进行中，请等待队列完成或停止后再单条运行'
    : undefined;

  const isStaleConfig = Boolean(
    result?.configHash && result.configHash !== currentConfigHash
  );

  // 常态归灰、仅异常着色：断言通过仅展示极淡微标，断言失败才渲染 amber 徽标
  const renderAssertionBadge = () => {
    const ar = result?.assertionResult;
    if (!ar || ar.checkedCount === 0) return null;
    if (!ar.passed) {
      const failTip = ar.failures
        .map((f) => `${f.label}：${f.detail}`)
        .join('\n');
      return (
        <span
          title={`前置规则断言未通过：\n${failTip}`}
          className="inline-flex items-center gap-0.5 rounded border border-amber-200/80 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-amber-800"
        >
          <ShieldAlert className="h-3 w-3 shrink-0 text-amber-600" />
          断言失败
        </span>
      );
    }
    return (
      <span
        title={`已通过全部 ${ar.checkedCount} 项前置确定性规则断言`}
        className="inline-flex items-center text-slate-300"
      >
        <ShieldCheck className="h-3.5 w-3.5" />
      </span>
    );
  };

  const renderStaleBadge = () => {
    if (!isStaleConfig) return null;
    return (
      <span
        title="当前版本的 Prompt 文本、温度或独立模型已修改，此结果为旧配置跑出"
        className="inline-flex items-center gap-0.5 rounded border border-dashed border-amber-300 bg-amber-50/70 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-amber-800"
      >
        <History className="h-3 w-3" />
        已变更
      </span>
    );
  };

  // 1. 正在调用被测模型生成输出
  if (result?.status === 'running') {
    return (
      <div className="inline-flex items-center gap-1.5 rounded bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
        <span>模型生成中...</span>
      </div>
    );
  }

  // 2. 已生成输出，正在调用裁判模型打分
  if (result?.status === 'judging') {
    return (
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-slate-700">
              <Loader2 className="h-3 w-3 animate-spin text-indigo-600" />
              <span>裁判打分中...</span>
            </span>
            {renderAssertionBadge()}
          </div>
          <span className="font-mono text-[11px] leading-4 tabular-nums text-slate-400">
            {result.latencyMs !== null ? `${result.latencyMs}ms` : '-'}
          </span>
        </div>
        <p className="line-clamp-1 break-words [overflow-wrap:anywhere] rounded bg-slate-50 px-2 py-0.5 font-mono text-[11px] leading-4 text-slate-500">
          {result.output || '（空输出）'}
        </p>
      </div>
    );
  }

  // 3. 用户主动停止或页面刷新中断
  if (result?.status === 'cancelled') {
    const hasOutput = result.latencyMs !== null;
    return (
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-slate-600">
              <PauseCircle className="h-3 w-3 text-slate-400" />
              {hasOutput ? '已停止' : '已手动停止'}
            </span>
            {hasOutput && renderAssertionBadge()}
          </div>
          {hasOutput ? (
            <button
              type="button"
              disabled={isBatchRunning}
              onClick={handleRetryJudge}
              title={
                batchDisabledTip ||
                '模型输出已保留，将沿用生成当时的提示词快照重新裁判打分'
              }
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium leading-4 text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Gavel className="h-3 w-3 text-slate-400" />
              重试打分
            </button>
          ) : (
            <button
              type="button"
              disabled={isBatchRunning}
              onClick={handleRetryFull}
              title={batchDisabledTip || '继续运行该条用例的生成与自动打分'}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium leading-4 text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCw className="h-3 w-3 text-slate-400" />
              继续运行
            </button>
          )}
        </div>
        {hasOutput ? (
          <p
            className="line-clamp-1 break-words [overflow-wrap:anywhere] rounded bg-slate-50 px-2 py-0.5 font-mono text-[11px] leading-4 text-slate-500"
            title={result.output}
          >
            {result.output || '（空输出）'}
          </p>
        ) : (
          result.errorMessage && (
            <p className="line-clamp-1 break-words [overflow-wrap:anywhere] text-[11px] leading-4 text-slate-500">
              {result.errorMessage}
            </p>
          )
        )}
      </div>
    );
  }

  // 4. 被测模型请求失败
  if (result?.status === 'run_error') {
    return (
      <div className="min-w-0 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 rounded border border-rose-200/80 bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-rose-700">
            <AlertCircle className="h-3 w-3" />
            请求失败
          </span>
          <button
            type="button"
            disabled={isBatchRunning}
            onClick={handleRetryFull}
            title={batchDisabledTip || '重试该条生成与打分'}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium leading-4 text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCw className="h-3 w-3" />
            重试
          </button>
        </div>
        {result.errorMessage && (
          <p
            className="line-clamp-2 break-words [overflow-wrap:anywhere] text-[11px] leading-4 text-rose-600"
            title={result.errorMessage}
          >
            {result.errorMessage}
          </p>
        )}
      </div>
    );
  }

  // 5. 裁判解析失败
  if (result?.status === 'judge_parse_error') {
    return (
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 rounded border border-amber-200/80 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-amber-800">
              <AlertTriangle className="h-3 w-3 text-amber-600" />
              裁判解析失败
            </span>
            {renderAssertionBadge()}
          </div>
          <button
            type="button"
            disabled={isBatchRunning}
            onClick={handleRetryJudge}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium leading-4 text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            title={
              batchDisabledTip ||
              '基于已生成的模型输出与生成当时的 Prompt 快照重新裁判打分'
            }
          >
            <Gavel className="h-3 w-3 text-slate-400" />
            重试打分
          </button>
        </div>
        <p
          className="line-clamp-1 break-words [overflow-wrap:anywhere] rounded bg-slate-50 px-2 py-0.5 font-mono text-[11px] leading-4 text-slate-500"
          title={result.output}
        >
          {result.output || '（空输出）'}
        </p>
      </div>
    );
  }

  // 6. 尚未跑测（idle）
  if (!result || result.status === 'idle') {
    return (
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-slate-500">
          待跑测
        </span>
        <button
          type="button"
          disabled={isBatchRunning}
          onClick={handleRetryFull}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium leading-4 text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
          title={batchDisabledTip || '单独运行该项生成与自动打分'}
        >
          <RotateCw className="h-3 w-3 text-slate-400" />
          单条运行
        </button>
      </div>
    );
  }

  // 7. 已成功生成输出但暂无评分
  if (!result.score) {
    return (
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-slate-700">
              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
              已生成
            </span>
            {renderAssertionBadge()}
            {renderStaleBadge()}
          </div>

          <button
            type="button"
            disabled={isBatchRunning}
            onClick={handleRetryJudge}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium leading-4 text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            title={batchDisabledTip || '沿用生成快照直接调用裁判模型打分'}
          >
            <Gavel className="h-3 w-3 text-slate-400" />
            重试打分
          </button>
        </div>

        <p
          className="line-clamp-2 break-words [overflow-wrap:anywhere] rounded bg-slate-50 px-2 py-0.5 font-mono text-[11px] leading-4 text-slate-600"
          title={result.output}
        >
          {result.output || '（空输出）'}
        </p>
      </div>
    );
  }

  // 8. 完整三维评分单元格（克制层级：均分 + 仅异常徽标 + 无框等宽摘要 + Portal 评分胶囊）
  const avg = getCaseAverageScore(result.score);
  const badcase = isBadcaseScore(result.score);

  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`font-mono text-sm font-semibold tabular-nums ${
            badcase ? 'text-rose-600' : 'text-slate-900'
          }`}
        >
          {avg !== null ? avg.toFixed(2) : '--'}
        </span>

        {badcase && (
          <span className="inline-flex items-center gap-0.5 rounded border border-rose-200/80 bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-rose-700">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            Badcase
          </span>
        )}

        {renderAssertionBadge()}

        {result.isCalibrated && (
          <span
            title={
              result.calibrationNote
                ? `已人工校准：${result.calibrationNote}`
                : '已人工校准评分'
            }
            className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-slate-600"
          >
            <PenLine className="h-3 w-3 text-slate-400" />
            已校准
          </span>
        )}

        {renderStaleBadge()}

        <span className="ml-auto font-mono text-[11px] leading-4 tabular-nums text-slate-400">
          {result.latencyMs !== null ? `${result.latencyMs}ms` : '-'} ·{' '}
          {result.totalTokens != null ? `${result.totalTokens}t` : '-'}
        </span>
      </div>

      {/* 无外框等宽输出摘要（降噪去框） */}
      <div
        className="line-clamp-1 break-words [overflow-wrap:anywhere] rounded bg-slate-50 px-2 py-0.5 font-mono text-[11px] leading-4 text-slate-500"
        title={result.output}
      >
        {result.output ? result.output.replace(/\s+/g, ' ') : '（空输出）'}
      </div>

      {/* 高密度克制评分胶囊（点击通过 Portal 弹出视口安全改分浮层） */}
      <ScoreCapsuleGroup
        caseId={caseId}
        variant={variant}
        result={result}
        preferBottom={isFirstRow}
      />
    </div>
  );
};

export const EvalResultTable: React.FC = () => {
  const cases = useEvalStore((s) => s.cases);
  const records = useEvalStore((s) => s.records);
  const promptA = useEvalStore((s) => s.promptA);
  const promptB = useEvalStore((s) => s.promptB);
  const apiSettings = useEvalStore((s) => s.apiSettings);
  const quickFilter = useEvalStore((s) => s.quickFilter);
  const selectedTag = useEvalStore((s) => s.selectedTag);
  const activeCaseId = useEvalStore((s) => s.activeCaseId);
  const isBatchRunning = useEvalStore((s) => s.batchRun.isRunning);
  const setActiveCaseId = useEvalStore((s) => s.setActiveCaseId);
  const setQuickFilter = useEvalStore((s) => s.setQuickFilter);
  const setSelectedTag = useEvalStore((s) => s.setSelectedTag);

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

  if (filteredCases.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-b-lg bg-white px-6 py-12 text-center">
        <SearchX className="h-7 w-7 text-slate-300" />
        <p className="mt-2 text-sm font-medium text-slate-700">
          当前筛选条件下暂无匹配的评测用例
        </p>
        <p className="mt-1 text-xs text-slate-400">
          可切换上方快捷筛选或重置场景标签过滤条件
        </p>
        <button
          type="button"
          onClick={() => {
            setQuickFilter('all');
            setSelectedTag('ALL');
          }}
          className="mt-3 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
        >
          查看全部用例
        </button>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-b-lg bg-white">
      <table className="w-full min-w-[960px] table-fixed border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-medium leading-4 text-slate-500">
            <th className="sticky left-0 z-10 w-28 border-r border-slate-200/80 bg-slate-50 px-3.5 py-2">
              用例 ID / 标签
            </th>
            <th className="px-3.5 py-2">用户输入 (Input) & 诊断摘要</th>
            <th className="w-72 px-3.5 py-2">
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-700">Prompt A（基线版）</span>
                <span className="truncate font-mono font-normal text-slate-400">
                  {modelA}
                </span>
              </div>
            </th>
            <th className="w-72 px-3.5 py-2">
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-900">Prompt B（实验版）</span>
                <span className="truncate font-mono font-normal text-slate-400">
                  {modelB}
                </span>
              </div>
            </th>
            <th className="w-28 px-3.5 py-2 text-right">差值 / 详情</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-xs">
          {filteredCases.map((testCase, rowIndex) => {
            const record = records[testCase.id];
            const avgA = getCaseAverageScore(record?.variantA.score);
            const avgB = getCaseAverageScore(record?.variantB.score);
            const delta = avgA !== null && avgB !== null ? avgB - avgA : null;
            const isSelected = activeCaseId === testCase.id;

            const hasRunError =
              record?.variantA.status === 'run_error' ||
              record?.variantB.status === 'run_error';
            const hasJudgeError =
              record?.variantA.status === 'judge_parse_error' ||
              record?.variantB.status === 'judge_parse_error';
            const hasBadcase =
              isBadcaseScore(record?.variantA.score) ||
              isBadcaseScore(record?.variantB.score);

            // 100% 不透明纯色背景 + 2px 左侧状态竖线：彻底消除窄屏横向滚动透字与桌面端双色割裂
            const stickyAccentClass =
              hasRunError || hasBadcase
                ? 'shadow-[inset_2px_0_0_0_#e11d48]'
                : hasJudgeError
                ? 'shadow-[inset_2px_0_0_0_#d97706]'
                : '';

            const stickyCellBg = isSelected
              ? 'bg-slate-100'
              : 'bg-white group-hover:bg-slate-50';

            return (
              <tr
                key={testCase.id}
                onClick={() => setActiveCaseId(testCase.id)}
                className={`group cursor-pointer transition-colors ${
                  isSelected ? 'bg-slate-100' : 'bg-white hover:bg-slate-50'
                }`}
              >
                {/* ID & Tag */}
                <td
                  className={`sticky left-0 z-10 align-top border-r border-slate-100 px-3.5 py-2.5 transition-colors ${stickyCellBg} ${stickyAccentClass}`}
                >
                  <div className="break-words [overflow-wrap:anywhere] font-mono text-xs font-semibold text-slate-900">
                    {testCase.id}
                  </div>
                  {testCase.tag && (
                    <span className="mt-1 inline-block max-w-full break-words [overflow-wrap:anywhere] rounded bg-slate-100 px-1.5 py-0.5 text-[11px] leading-4 text-slate-600">
                      {testCase.tag}
                    </span>
                  )}
                </td>

                {/* Input & brief reason */}
                <td className="min-w-0 align-top px-3.5 py-2.5">
                  <p className="line-clamp-2 break-words [overflow-wrap:anywhere] text-xs font-medium leading-relaxed text-slate-800">
                    {testCase.input}
                  </p>
                  {record?.variantB.calibrationNote ||
                  record?.variantA.calibrationNote ? (
                    <p className="mt-1 line-clamp-1 break-words [overflow-wrap:anywhere] text-[11px] leading-4 text-slate-600">
                      <span className="font-medium text-slate-700">校准备注：</span>
                      {record?.variantB.calibrationNote ||
                        record?.variantA.calibrationNote}
                    </p>
                  ) : record?.variantB.score?.reason ? (
                    <p className="mt-1 line-clamp-1 break-words [overflow-wrap:anywhere] text-[11px] leading-4 text-slate-500">
                      B 点评：{record.variantB.score.reason}
                    </p>
                  ) : hasJudgeError ? (
                    <p className="mt-1 text-[11px] leading-4 text-amber-700">
                      模型输出已保留，可点击「重试打分」单独重新评判
                    </p>
                  ) : null}
                </td>

                {/* Variant A */}
                <td className="min-w-0 align-top px-3.5 py-2.5">
                  <InlineScoreCell
                    caseId={testCase.id}
                    variant="A"
                    result={record?.variantA}
                    currentConfigHash={currentHashA}
                    isBatchRunning={isBatchRunning}
                    isFirstRow={rowIndex === 0}
                  />
                </td>

                {/* Variant B */}
                <td className="min-w-0 align-top px-3.5 py-2.5">
                  <InlineScoreCell
                    caseId={testCase.id}
                    variant="B"
                    result={record?.variantB}
                    currentConfigHash={currentHashB}
                    isBatchRunning={isBatchRunning}
                    isFirstRow={rowIndex === 0}
                  />
                </td>

                {/* Diff & Drawer trigger */}
                <td className="align-top px-3.5 py-2.5 text-right">
                  <div className="flex flex-col items-end gap-1.5">
                    {delta !== null ? (
                      <span
                        className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-4 tabular-nums ${
                          Math.abs(delta) < 1e-6
                            ? 'bg-slate-100 text-slate-600'
                            : delta > 0
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {Math.abs(delta) < 1e-6
                          ? '0.00 持平'
                          : delta > 0
                          ? `+${delta.toFixed(2)} B优`
                          : `${delta.toFixed(2)} B劣`}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">-</span>
                    )}

                    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium leading-4 text-slate-500 transition-colors group-hover:text-slate-900">
                      诊断详情
                      <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
