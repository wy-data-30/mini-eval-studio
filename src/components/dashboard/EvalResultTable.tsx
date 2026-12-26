import React, { useEffect, useMemo, useRef, useState } from 'react';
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

function getCapsuleColorClass(score: number): string {
  if (score <= 2) {
    return 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100';
  }
  if (score === 3) {
    return 'border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100/80';
  }
  if (score === 4) {
    return 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50';
  }
  return 'border-emerald-200 bg-emerald-50/60 text-emerald-800 hover:bg-emerald-100/80';
}

interface ScoreCapsuleGroupProps {
  caseId: string;
  variant: VariantKey;
  result: VariantEvalResult;
}

/**
 * 高密度色阶评分胶囊组（替代粗糙原生 <select>），点击单个胶囊弹出轻量 1~5 分改分浮层
 */
const ScoreCapsuleGroup: React.FC<ScoreCapsuleGroupProps> = ({
  caseId,
  variant,
  result,
}) => {
  const calibrateScore = useEvalStore((s) => s.calibrateScore);
  const [openDim, setOpenDim] = useState<ScoreDimension | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openDim) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpenDim(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpenDim(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc, true);
    };
  }, [openDim]);

  if (!result.score) return null;

  return (
    <div
      ref={containerRef}
      className="relative flex flex-wrap items-center gap-1.5"
      onClick={(e) => e.stopPropagation()}
    >
      {DIMENSION_META.map((dim) => {
        const val = result.score![dim.key];
        const origVal = result.originalScore?.[dim.key];
        const isEdited =
          result.isCalibrated && origVal !== undefined && origVal !== val;
        const isOpen = openDim === dim.key;

        return (
          <div key={dim.key} className="relative">
            <button
              type="button"
              aria-label={`${caseId} Prompt ${variant} ${dim.title}`}
              title={`${dim.title}：当前 ${val} 分${
                isEdited ? `（AI 原分 ${origVal} 分）` : ''
              }，点击快速人工改分`}
              onClick={() =>
                setOpenDim((prev) => (prev === dim.key ? null : dim.key))
              }
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums transition ${getCapsuleColorClass(
                val
              )} ${isOpen ? 'ring-2 ring-indigo-500/30' : ''}`}
            >
              <span className="font-sans font-normal opacity-75">
                {dim.shortLabel}
              </span>
              <span>{val}</span>
              {isEdited && (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              )}
            </button>

            {isOpen && (
              <div
                role="dialog"
                aria-label={`校准 ${dim.title}`}
                className="absolute bottom-full left-0 z-30 mb-1.5 w-44 rounded-lg border border-slate-200 bg-white p-2 shadow-xl"
              >
                <div className="mb-1.5 flex items-center justify-between text-[10px] text-slate-500">
                  <span className="font-semibold text-slate-700">
                    {dim.shortLabel} · 人工改分
                  </span>
                  {origVal !== undefined && (
                    <span className="font-mono">AI原分:{origVal}</span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1">
                  {[1, 2, 3, 4, 5].map((num) => {
                    const active = val === num;
                    return (
                      <button
                        key={num}
                        type="button"
                        onClick={() => {
                          calibrateScore(caseId, variant, dim.key, num);
                          setOpenDim(null);
                        }}
                        className={`h-6 w-7 rounded font-mono text-xs font-semibold transition ${
                          active && num <= 2
                            ? 'bg-rose-600 text-white'
                            : active
                            ? 'bg-indigo-600 text-white'
                            : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50'
                        }`}
                      >
                        {num}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

interface InlineScoreCellProps {
  caseId: string;
  variant: VariantKey;
  result: VariantEvalResult | undefined;
  currentConfigHash: string;
  isBatchRunning: boolean;
}

const InlineScoreCell: React.FC<InlineScoreCellProps> = ({
  caseId,
  variant,
  result,
  currentConfigHash,
  isBatchRunning,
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
          className="inline-flex items-center gap-0.5 rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700 ring-1 ring-inset ring-orange-600/25"
        >
          <ShieldAlert className="h-2.5 w-2.5" />
          断言失败
        </span>
      );
    }
    return (
      <span
        title={`已通过全部 ${ar.checkedCount} 项前置确定性规则断言`}
        className="inline-flex items-center gap-0.5 rounded bg-emerald-50/80 px-1 py-0.5 text-[10px] font-medium text-emerald-700"
      >
        <ShieldCheck className="h-2.5 w-2.5" />
        断言✓
      </span>
    );
  };

  const renderStaleBadge = () => {
    if (!isStaleConfig) return null;
    return (
      <span
        title="当前版本的 Prompt 文本、温度或独立模型已修改，此结果为旧配置跑出"
        className="inline-flex items-center gap-0.5 rounded border border-dashed border-amber-300 bg-amber-50/60 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
      >
        <History className="h-2.5 w-2.5" />
        配置已变更
      </span>
    );
  };

  // 1. 正在调用被测模型生成输出
  if (result?.status === 'running') {
    return (
      <div className="inline-flex items-center gap-1.5 rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        <span>模型生成中...</span>
      </div>
    );
  }

  // 2. 已生成输出，正在调用裁判模型打分
  if (result?.status === 'judging') {
    return (
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-inset ring-violet-600/20">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>裁判打分中...</span>
            </span>
            {renderAssertionBadge()}
          </div>
          <span className="font-mono text-[11px] tabular-nums text-slate-400">
            {result.latencyMs !== null ? `${result.latencyMs}ms` : '-'}
          </span>
        </div>
        <p className="line-clamp-1 break-words [overflow-wrap:anywhere] rounded border border-slate-200/70 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-600">
          {result.output || '（空输出）'}
        </p>
      </div>
    );
  }

  // 3. 用户主动停止或页面刷新中断
  if (result?.status === 'cancelled') {
    const hasOutput = result.latencyMs !== null;
    return (
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-500/20">
              <PauseCircle className="h-3 w-3 text-slate-500" />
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
                '模型输出已保留，无需重跑生成，直接继续裁判打分'
              }
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 shadow-sm transition hover:border-indigo-300 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Gavel className="h-3 w-3" />
              重试打分
            </button>
          ) : (
            <button
              type="button"
              disabled={isBatchRunning}
              onClick={handleRetryFull}
              title={batchDisabledTip || '继续运行该条用例的生成与自动打分'}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 shadow-sm transition hover:border-indigo-300 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCw className="h-3 w-3" />
              继续运行
            </button>
          )}
        </div>
        {hasOutput ? (
          <p
            className="line-clamp-1 break-words [overflow-wrap:anywhere] rounded border border-slate-200/70 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-600"
            title={result.output}
          >
            {result.output || '（空输出）'}
          </p>
        ) : (
          result.errorMessage && (
            <p className="line-clamp-1 break-words [overflow-wrap:anywhere] text-[11px] text-slate-500">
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
      <div className="min-w-0 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20">
            <AlertCircle className="h-3 w-3" />
            请求失败
          </span>
          <button
            type="button"
            disabled={isBatchRunning}
            onClick={handleRetryFull}
            title={batchDisabledTip || '重试该条生成与打分'}
            className="inline-flex items-center gap-1 rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-medium text-rose-700 shadow-sm transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCw className="h-3 w-3" />
            重试
          </button>
        </div>
        {result.errorMessage && (
          <p
            className="line-clamp-2 break-words [overflow-wrap:anywhere] text-[11px] leading-snug text-rose-600"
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
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/25">
              <AlertTriangle className="h-3 w-3 text-amber-600" />
              裁判解析失败
            </span>
            {renderAssertionBadge()}
          </div>
          <button
            type="button"
            disabled={isBatchRunning}
            onClick={handleRetryJudge}
            className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-800 shadow-sm transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
            title={
              batchDisabledTip ||
              '基于已生成的模型输出单独重新调用裁判打分（无需重跑生成）'
            }
          >
            <Gavel className="h-3 w-3" />
            重试打分
          </button>
        </div>
        <p
          className="line-clamp-1 break-words [overflow-wrap:anywhere] rounded border border-slate-200/70 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-600"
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
        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
          待跑测
        </span>
        <button
          type="button"
          disabled={isBatchRunning}
          onClick={handleRetryFull}
          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-indigo-300 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          title={batchDisabledTip || '单独运行该项生成与自动打分'}
        >
          <RotateCw className="h-2.5 w-2.5" />
          单条运行
        </button>
      </div>
    );
  }

  // 7. 已成功生成输出但暂无评分
  if (!result.score) {
    return (
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
              <CheckCircle2 className="h-3 w-3" />
              已生成
            </span>
            {renderAssertionBadge()}
            {renderStaleBadge()}
          </div>

          <button
            type="button"
            disabled={isBatchRunning}
            onClick={handleRetryJudge}
            className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
            title={batchDisabledTip || '无需重跑生成，直接调用裁判模型打分'}
          >
            <Gavel className="h-3 w-3" />
            重试打分
          </button>
        </div>

        <p
          className="line-clamp-2 break-words [overflow-wrap:anywhere] rounded border border-slate-200/70 bg-slate-50 px-2 py-0.5 font-mono text-[11px] leading-snug text-slate-700"
          title={result.output}
        >
          {result.output || '（空输出）'}
        </p>
      </div>
    );
  }

  // 8. 已包含完整三维评分（展示均分 + 断言/过期/校准徽标 + 1 行输出摘要 + 色阶改分胶囊）
  const avg = getCaseAverageScore(result.score);
  const badcase = isBadcaseScore(result.score);

  return (
    <div className="min-w-0 space-y-1.5">
      {/* 均分与状态徽章行 */}
      <div className="flex flex-wrap items-center gap-1">
        <span
          className={`font-mono text-sm font-bold tabular-nums ${
            badcase
              ? 'text-rose-600'
              : variant === 'B'
              ? 'text-indigo-700'
              : 'text-slate-800'
          }`}
        >
          {avg !== null ? avg.toFixed(2) : '--'}
        </span>

        {badcase && (
          <span className="inline-flex items-center gap-0.5 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20">
            <AlertTriangle className="h-2.5 w-2.5" />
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
            className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20"
          >
            <PenLine className="h-2.5 w-2.5" />
            已校准
          </span>
        )}

        {renderStaleBadge()}

        <span className="ml-auto font-mono text-[10px] tabular-nums text-slate-400">
          {result.latencyMs !== null ? `${result.latencyMs}ms` : '-'} ·{' '}
          {result.totalTokens != null ? `${result.totalTokens}t` : '-'}
        </span>
      </div>

      {/* 1 行等宽输出预览（无需逐条点开抽屉即可直观扫视 SQL/文本输出） */}
      <div
        className="line-clamp-1 break-words [overflow-wrap:anywhere] rounded border border-slate-200/70 bg-slate-50/90 px-2 py-0.5 font-mono text-[11px] leading-snug text-slate-600"
        title={result.output}
      >
        {result.output ? result.output.replace(/\s+/g, ' ') : '（空输出）'}
      </div>

      {/* 高密度色阶评分胶囊（点击弹轻量浮层改分） */}
      <ScoreCapsuleGroup caseId={caseId} variant={variant} result={result} />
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
      <div className="flex flex-col items-center justify-center rounded-b-xl bg-white px-6 py-12 text-center">
        <SearchX className="h-8 w-8 text-slate-300" />
        <p className="mt-2 text-sm font-medium text-slate-700">
          当前筛选条件下暂无匹配的评测用例
        </p>
        <p className="mt-1 text-xs text-slate-400">
          您可以切换上方的快捷筛选按钮或重置场景标签过滤条件
        </p>
        <button
          type="button"
          onClick={() => {
            setQuickFilter('all');
            setSelectedTag('ALL');
          }}
          className="mt-3.5 rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
        >
          查看全部用例
        </button>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-b-xl bg-white">
      <table className="w-full min-w-[960px] table-fixed border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
            <th className="sticky left-0 z-10 w-28 border-r border-slate-200/70 bg-slate-50 px-3.5 py-2.5">
              用例 ID / 标签
            </th>
            <th className="px-4 py-2.5">用户输入 (Input) & 诊断摘要</th>
            <th className="w-72 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-1">
                <span>Prompt A（基线版）</span>
                <span className="truncate font-mono text-[10px] font-normal text-slate-400">
                  {modelA}
                </span>
              </div>
            </th>
            <th className="w-72 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-1">
                <span>Prompt B（实验版）</span>
                <span className="truncate font-mono text-[10px] font-normal text-indigo-500">
                  {modelB}
                </span>
              </div>
            </th>
            <th className="w-32 px-3.5 py-2.5 text-right">对比差值 / 详情</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-sm">
          {filteredCases.map((testCase) => {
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

            const stickyCellBg = isSelected
              ? 'bg-indigo-50'
              : hasRunError || hasBadcase
              ? 'bg-rose-50/95 group-hover:bg-rose-50'
              : hasJudgeError
              ? 'bg-amber-50/95 group-hover:bg-amber-50'
              : 'bg-white group-hover:bg-slate-50';

            return (
              <tr
                key={testCase.id}
                onClick={() => setActiveCaseId(testCase.id)}
                className={`group cursor-pointer transition ${
                  isSelected
                    ? 'bg-indigo-50/70'
                    : hasRunError || hasBadcase
                    ? 'bg-rose-50/20 hover:bg-rose-50/50'
                    : hasJudgeError
                    ? 'bg-amber-50/30 hover:bg-amber-50/60'
                    : 'hover:bg-slate-50/90'
                }`}
              >
                {/* ID & Tag */}
                <td
                  className={`sticky left-0 z-10 align-top border-r border-slate-100 px-3.5 py-3 transition ${stickyCellBg}`}
                >
                  <div className="break-words [overflow-wrap:anywhere] font-mono text-xs font-bold text-slate-800">
                    {testCase.id}
                  </div>
                  {testCase.tag && (
                    <span className="mt-1 inline-block max-w-full break-words [overflow-wrap:anywhere] rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                      {testCase.tag}
                    </span>
                  )}
                </td>

                {/* Input & brief reason */}
                <td className="min-w-0 align-top px-4 py-3">
                  <p className="line-clamp-2 break-words [overflow-wrap:anywhere] text-xs font-medium leading-relaxed text-slate-800">
                    {testCase.input}
                  </p>
                  {record?.variantB.calibrationNote ||
                  record?.variantA.calibrationNote ? (
                    <p className="mt-1 line-clamp-1 break-words [overflow-wrap:anywhere] text-[11px] text-amber-700">
                      校准备注：
                      {record?.variantB.calibrationNote ||
                        record?.variantA.calibrationNote}
                    </p>
                  ) : record?.variantB.score?.reason ? (
                    <p className="mt-1 line-clamp-1 break-words [overflow-wrap:anywhere] text-[11px] text-slate-500">
                      B 点评：{record.variantB.score.reason}
                    </p>
                  ) : hasJudgeError ? (
                    <p className="mt-1 text-[11px] text-amber-700">
                      提示：模型输出已保留，可点击「重试打分」单独重新评判
                    </p>
                  ) : null}
                </td>

                {/* Variant A */}
                <td className="min-w-0 align-top px-3.5 py-3">
                  <InlineScoreCell
                    caseId={testCase.id}
                    variant="A"
                    result={record?.variantA}
                    currentConfigHash={currentHashA}
                    isBatchRunning={isBatchRunning}
                  />
                </td>

                {/* Variant B */}
                <td className="min-w-0 align-top px-3.5 py-3">
                  <InlineScoreCell
                    caseId={testCase.id}
                    variant="B"
                    result={record?.variantB}
                    currentConfigHash={currentHashB}
                    isBatchRunning={isBatchRunning}
                  />
                </td>

                {/* Diff & Drawer trigger */}
                <td className="align-top px-3.5 py-3 text-right">
                  <div className="flex flex-col items-end gap-2">
                    {delta !== null ? (
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                          Math.abs(delta) < 1e-6
                            ? 'bg-slate-100 text-slate-600'
                            : delta > 0
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {Math.abs(delta) < 1e-6
                          ? '0.00 持平'
                          : delta > 0
                          ? `+${delta.toFixed(2)} B 优`
                          : `${delta.toFixed(2)} B 劣`}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">-</span>
                    )}

                    <span className="inline-flex items-center gap-0.5 text-xs font-medium text-indigo-600 transition group-hover:translate-x-0.5">
                      诊断详情
                      <ChevronRight className="h-3.5 w-3.5" />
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
