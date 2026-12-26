import React, { useMemo } from 'react';
import { AlertTriangle, Award, Clock, PenLine } from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';
import { computeComparisonSummary } from '../../utils/metrics';

function formatNum(val: number | null, digits = 2): string {
  if (val === null) return '--';
  return val.toFixed(digits);
}

function renderDeltaBadge(
  diff: number | null,
  options: {
    digits?: number;
    suffix?: string;
    lowerIsBetter?: boolean;
  } = {}
) {
  const { digits = 2, suffix = '', lowerIsBetter = false } = options;
  if (diff === null) {
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
        --
      </span>
    );
  }

  const isZero = Math.abs(diff) < 1e-6;
  if (isZero) {
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-slate-600">
        0{suffix}（持平）
      </span>
    );
  }

  const isPositiveGood = lowerIsBetter ? diff < 0 : diff > 0;
  const sign = diff > 0 ? '+' : '';
  const formatted =
    digits === 0 ? `${sign}${Math.round(diff)}${suffix}` : `${sign}${diff.toFixed(digits)}${suffix}`;

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold ${
        isPositiveGood
          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20'
          : 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20'
      }`}
    >
      B vs A: {formatted}
    </span>
  );
}

export const SummaryCards: React.FC = () => {
  const cases = useEvalStore((s) => s.cases);
  const records = useEvalStore((s) => s.records);

  const summary = useMemo(
    () => computeComparisonSummary(cases, records),
    [cases, records]
  );

  const { variantA: a, variantB: b, diff } = summary;
  const totalCalibrated = a.calibratedCount + b.calibratedCount;

  const dimensions = [
    {
      label: '事实准确性 (accuracy)',
      valA: a.accuracyAvg,
      valB: b.accuracyAvg,
      delta: diff.accuracyAvg,
    },
    {
      label: '格式遵循度 (format)',
      valA: a.formatAvg,
      valB: b.formatAvg,
      delta: diff.formatAvg,
    },
    {
      label: '幻觉风险 (hallucination · 5=无幻觉)',
      valA: a.hallucinationAvg,
      valB: b.hallucinationAvg,
      delta: diff.hallucinationAvg,
    },
  ];

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* 卡片 1：综合平均分 & 三维度细分（占 6 列） */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Award className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-semibold text-slate-800">
              综合平均分 & 评估维度拆解
            </h3>
            {totalCalibrated > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20">
                <PenLine className="h-3 w-3" />
                含 {totalCalibrated} 处人工校准
              </span>
            )}
          </div>
          {renderDeltaBadge(diff.overallAvg, { digits: 2, suffix: ' 分' })}
        </div>

        {/* A vs B 总分并排 */}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
            <div className="text-xs font-medium text-slate-500">Prompt A（基线版）</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="font-mono text-2xl font-bold text-slate-800">
                {formatNum(a.overallAvg)}
              </span>
              <span className="text-xs text-slate-400">/ 5.00</span>
            </div>
          </div>

          <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/40 px-3.5 py-2.5">
            <div className="text-xs font-medium text-indigo-700">Prompt B（实验版）</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="font-mono text-2xl font-bold text-indigo-700">
                {formatNum(b.overallAvg)}
              </span>
              <span className="text-xs text-indigo-400">/ 5.00</span>
            </div>
          </div>
        </div>

        {/* 三维度明细对比 */}
        <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
          {dimensions.map((dim) => {
            const deltaVal = dim.delta;
            const deltaText =
              deltaVal === null
                ? '--'
                : Math.abs(deltaVal) < 1e-6
                ? '0.00'
                : `${deltaVal > 0 ? '+' : ''}${deltaVal.toFixed(2)}`;
            const deltaColor =
              deltaVal === null || Math.abs(deltaVal) < 1e-6
                ? 'text-slate-500'
                : deltaVal > 0
                ? 'text-emerald-600'
                : 'text-rose-600';

            return (
              <div
                key={dim.label}
                className="flex items-center justify-between text-xs"
              >
                <span className="text-slate-600">{dim.label}</span>
                <div className="flex items-center gap-3 font-mono">
                  <span className="text-slate-600">
                    A: <strong className="text-slate-800">{formatNum(dim.valA)}</strong>
                  </span>
                  <span className="text-indigo-600">
                    B: <strong className="text-indigo-700">{formatNum(dim.valB)}</strong>
                  </span>
                  <span className={`w-14 text-right font-semibold ${deltaColor}`}>
                    ({deltaText})
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 卡片 2：Badcase 率（占 3 列） */}
      <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-3">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <h3 className="text-sm font-semibold text-slate-800">Badcase 率</h3>
            </div>
            {renderDeltaBadge(diff.badcaseRate, {
              digits: 1,
              suffix: '%',
              lowerIsBetter: true,
            })}
          </div>

          <div className="mt-4 space-y-3">
            <div className="flex items-baseline justify-between rounded-lg bg-slate-50 px-3 py-2.5">
              <div>
                <div className="text-xs font-medium text-slate-500">Prompt A</div>
                <div className="text-[11px] text-slate-400">
                  {a.badcaseCount} / {a.scoredCount} 条异常
                </div>
              </div>
              <span className="font-mono text-xl font-bold text-slate-800">
                {a.badcaseRate !== null ? `${a.badcaseRate.toFixed(1)}%` : '--'}
              </span>
            </div>

            <div className="flex items-baseline justify-between rounded-lg bg-indigo-50/40 px-3 py-2.5">
              <div>
                <div className="text-xs font-medium text-indigo-700">Prompt B</div>
                <div className="text-[11px] text-indigo-500/80">
                  {b.badcaseCount} / {b.scoredCount} 条异常
                </div>
              </div>
              <span className="font-mono text-xl font-bold text-indigo-700">
                {b.badcaseRate !== null ? `${b.badcaseRate.toFixed(1)}%` : '--'}
              </span>
            </div>
          </div>
        </div>

        <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
          口径：任意一个评估维度得分 ≤ 2 分的用例占比（越低越好）
        </p>
      </div>

      {/* 卡片 3：平均响应耗时（占 3 列） */}
      <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-3">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
                <Clock className="h-4 w-4" />
              </div>
              <h3 className="text-sm font-semibold text-slate-800">平均响应耗时</h3>
            </div>
            {renderDeltaBadge(diff.avgLatencyMs, {
              digits: 0,
              suffix: ' ms',
              lowerIsBetter: true,
            })}
          </div>

          <div className="mt-4 space-y-3">
            <div className="flex items-baseline justify-between rounded-lg bg-slate-50 px-3 py-2.5">
              <span className="text-xs font-medium text-slate-500">Prompt A</span>
              <span className="font-mono text-xl font-bold text-slate-800">
                {a.avgLatencyMs !== null ? `${a.avgLatencyMs} ms` : '--'}
              </span>
            </div>

            <div className="flex items-baseline justify-between rounded-lg bg-indigo-50/40 px-3 py-2.5">
              <span className="text-xs font-medium text-indigo-700">Prompt B</span>
              <span className="font-mono text-xl font-bold text-indigo-700">
                {b.avgLatencyMs !== null ? `${b.avgLatencyMs} ms` : '--'}
              </span>
            </div>
          </div>
        </div>

        <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
          记录被测模型单次生成平均延迟（不含裁判打分耗时）
        </p>
      </div>
    </section>
  );
};
