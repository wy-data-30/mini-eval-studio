import React, { useMemo } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Gavel,
  Loader2,
  PenLine,
  RotateCw,
  SearchX,
} from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';
import { ScoreDimension, VariantEvalResult, VariantKey } from '../../types/eval';
import {
  filterEvalCases,
  getCaseAverageScore,
  isBadcaseScore,
} from '../../utils/metrics';

const DIMENSION_META: Array<{ key: ScoreDimension; shortLabel: string; title: string }> = [
  { key: 'accuracy', shortLabel: '准', title: '事实准确性 (accuracy)' },
  { key: 'format', shortLabel: '格', title: '格式遵循度 (format)' },
  { key: 'hallucination', shortLabel: '幻', title: '幻觉风险 (hallucination · 5=无幻觉)' },
];

interface InlineScoreCellProps {
  caseId: string;
  variant: VariantKey;
  result: VariantEvalResult | undefined;
}

const InlineScoreCell: React.FC<InlineScoreCellProps> = ({
  caseId,
  variant,
  result,
}) => {
  const calibrateScore = useEvalStore((s) => s.calibrateScore);
  const retrySingleVariant = useEvalStore((s) => s.retrySingleVariant);
  const retryJudgeOnly = useEvalStore((s) => s.retryJudgeOnly);

  const handleRetryFull = (e: React.MouseEvent) => {
    e.stopPropagation();
    void retrySingleVariant(caseId, variant);
  };

  const handleRetryJudge = (e: React.MouseEvent) => {
    e.stopPropagation();
    void retryJudgeOnly(caseId, variant);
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
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-700 ring-1 ring-inset ring-violet-600/20">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>裁判打分中...</span>
          </span>
          <span className="font-mono text-[11px] text-slate-400">
            {result.latencyMs !== null ? `${result.latencyMs}ms` : '-'}
          </span>
        </div>
        <p className="line-clamp-1 font-mono text-[11px] text-slate-500">
          {result.output || '（空输出）'}
        </p>
      </div>
    );
  }

  // 3. 被测模型请求失败（展示中文原因 + 重试生成）
  if (result?.status === 'run_error') {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20">
            <AlertCircle className="h-3 w-3" />
            请求失败
          </span>
          <button
            type="button"
            onClick={handleRetryFull}
            className="inline-flex items-center gap-1 rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-medium text-rose-700 shadow-sm transition hover:bg-rose-50"
          >
            <RotateCw className="h-3 w-3" />
            重试
          </button>
        </div>
        {result.errorMessage && (
          <p
            className="line-clamp-2 text-[11px] leading-snug text-rose-600"
            title={result.errorMessage}
          >
            {result.errorMessage}
          </p>
        )}
      </div>
    );
  }

  // 4. 裁判返回非标准 JSON 或解析校验失败（保留已有输出，提供单独「重试打分」按钮）
  if (result?.status === 'judge_parse_error') {
    return (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/25">
            <AlertTriangle className="h-3 w-3 text-amber-600" />
            裁判解析失败
          </span>
          <button
            type="button"
            onClick={handleRetryJudge}
            className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-800 shadow-sm transition hover:bg-amber-50"
            title="基于已生成的模型输出单独重新调用裁判打分（无需重跑生成）"
          >
            <Gavel className="h-3 w-3" />
            重试打分
          </button>
        </div>
        {result.errorMessage && (
          <p
            className="line-clamp-2 text-[11px] leading-snug text-amber-700"
            title={result.errorMessage}
          >
            {result.errorMessage}
          </p>
        )}
      </div>
    );
  }

  // 5. 尚未跑测（idle）
  if (!result || result.status === 'idle') {
    return (
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
          待跑测
        </span>
        <button
          type="button"
          onClick={handleRetryFull}
          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-indigo-300 hover:text-indigo-700"
          title="单独运行该项生成与自动打分"
        >
          <RotateCw className="h-2.5 w-2.5" />
          单条运行
        </button>
      </div>
    );
  }

  // 6. 已成功生成输出但暂无评分（如历史无打分缓存，支持直接单独触发打分）
  if (!result.score) {
    return (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
            <CheckCircle2 className="h-3 w-3" />
            已生成
          </span>

          <button
            type="button"
            onClick={handleRetryJudge}
            className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-100"
            title="无需重跑生成，直接调用裁判模型打分"
          >
            <Gavel className="h-3 w-3" />
            重试打分
          </button>
        </div>

        <p
          className="line-clamp-2 rounded bg-slate-50 px-2 py-1 font-mono text-[11px] leading-snug text-slate-700"
          title={result.output}
        >
          {result.output || '（空输出）'}
        </p>
      </div>
    );
  }

  // 7. 已包含完整三维评分（内置 Demo 或自动打分/人工改分完成态）
  const avg = getCaseAverageScore(result.score);
  const badcase = isBadcaseScore(result.score);

  return (
    <div className="space-y-1.5">
      {/* 均分与状态徽章 */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`font-mono text-sm font-bold ${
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

        {result.isCalibrated && (
          <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20">
            <PenLine className="h-2.5 w-2.5" />
            已人工校准
          </span>
        )}

        <span className="ml-auto font-mono text-[11px] text-slate-400">
          {result.latencyMs !== null ? `${result.latencyMs}ms` : '-'} ·{' '}
          {result.totalTokens != null ? `${result.totalTokens}t` : '-'}
        </span>
      </div>

      {/* 行内直接改分控件（阻止冒泡，支持在结果列表直接修改任意维度分数） */}
      <div
        className="flex items-center gap-1.5"
        onClick={(e) => e.stopPropagation()}
      >
        {DIMENSION_META.map((dim) => {
          const val = result.score![dim.key];
          const isLow = val <= 2;
          return (
            <label
              key={dim.key}
              title={`${dim.title}：点击可直接人工改分`}
              className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[11px] transition ${
                isLow
                  ? 'border-rose-300 bg-rose-50 text-rose-800'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300'
              }`}
            >
              <span className="text-slate-400">{dim.shortLabel}</span>
              <select
                aria-label={`${caseId} Prompt ${variant} ${dim.title}`}
                value={val}
                onChange={(e) =>
                  calibrateScore(caseId, variant, dim.key, Number(e.target.value))
                }
                className="cursor-pointer bg-transparent font-mono font-semibold focus:outline-none"
              >
                {[1, 2, 3, 4, 5].map((scoreOpt) => (
                  <option key={scoreOpt} value={scoreOpt}>
                    {scoreOpt}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
    </div>
  );
};

export const EvalResultTable: React.FC = () => {
  const cases = useEvalStore((s) => s.cases);
  const records = useEvalStore((s) => s.records);
  const quickFilter = useEvalStore((s) => s.quickFilter);
  const selectedTag = useEvalStore((s) => s.selectedTag);
  const activeCaseId = useEvalStore((s) => s.activeCaseId);
  const setActiveCaseId = useEvalStore((s) => s.setActiveCaseId);
  const setQuickFilter = useEvalStore((s) => s.setQuickFilter);
  const setSelectedTag = useEvalStore((s) => s.setSelectedTag);

  const filteredCases = useMemo(
    () => filterEvalCases(cases, records, quickFilter, selectedTag),
    [cases, records, quickFilter, selectedTag]
  );

  if (filteredCases.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-b-xl bg-white px-6 py-14 text-center">
        <SearchX className="h-9 w-9 text-slate-300" />
        <p className="mt-2.5 text-sm font-medium text-slate-700">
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
          className="mt-4 rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
        >
          查看全部用例
        </button>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-b-xl bg-white">
      <table className="w-full min-w-[920px] border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
            <th className="w-32 px-4 py-3">用例 ID / 标签</th>
            <th className="px-4 py-3">用户输入 (Input) & 诊断摘要</th>
            <th className="w-64 px-4 py-3">Prompt A（基线版）</th>
            <th className="w-64 px-4 py-3">Prompt B（实验版）</th>
            <th className="w-36 px-4 py-3 text-right">对比差值 / 详情</th>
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
                <td className="align-top px-4 py-3.5">
                  <div className="font-mono text-xs font-bold text-slate-800">
                    {testCase.id}
                  </div>
                  {testCase.tag && (
                    <span className="mt-1 inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {testCase.tag}
                    </span>
                  )}
                </td>

                {/* Input & brief reason */}
                <td className="align-top px-4 py-3.5">
                  <p className="line-clamp-2 text-xs font-medium leading-relaxed text-slate-800">
                    {testCase.input}
                  </p>
                  {record?.variantB.score?.reason ? (
                    <p className="mt-1 line-clamp-1 text-[11px] text-slate-500">
                      B 点评：{record.variantB.score.reason}
                    </p>
                  ) : hasJudgeError ? (
                    <p className="mt-1 text-[11px] text-amber-700">
                      提示：模型输出已保留，可点击「重试打分」单独重新评判
                    </p>
                  ) : null}
                </td>

                {/* Variant A */}
                <td className="align-top px-4 py-3.5">
                  <InlineScoreCell
                    caseId={testCase.id}
                    variant="A"
                    result={record?.variantA}
                  />
                </td>

                {/* Variant B */}
                <td className="align-top px-4 py-3.5">
                  <InlineScoreCell
                    caseId={testCase.id}
                    variant="B"
                    result={record?.variantB}
                  />
                </td>

                {/* Diff & Drawer trigger */}
                <td className="align-top px-4 py-3.5 text-right">
                  <div className="flex flex-col items-end gap-2">
                    {delta !== null ? (
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${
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
