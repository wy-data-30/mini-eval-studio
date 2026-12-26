import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Award,
  Clock,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';
import { getEffectiveVariantModel } from '../../utils/assertions';
import { computeComparisonSummary } from '../../utils/metrics';

function formatNum(val: number | null, digits = 2): string {
  if (val === null) return '--';
  return val.toFixed(digits);
}

function formatUsdPer1k(val: number | null): string {
  if (val === null) return '--';
  if (val < 0.01) return `$${val.toFixed(4)}`;
  return `$${val.toFixed(3)}`;
}

function renderDeltaBadge(
  diff: number | null,
  options: {
    digits?: number;
    suffix?: string;
    prefix?: string;
    lowerIsBetter?: boolean;
  } = {}
) {
  const {
    digits = 2,
    suffix = '',
    prefix = 'B vs A: ',
    lowerIsBetter = false,
  } = options;
  if (diff === null) {
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
        --
      </span>
    );
  }

  const isZero = Math.abs(diff) < 1e-6;
  if (isZero) {
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-slate-600">
        0{suffix} 持平
      </span>
    );
  }

  const isPositiveGood = lowerIsBetter ? diff < 0 : diff > 0;
  const sign = diff > 0 ? '+' : '';
  const formatted =
    digits === 0
      ? `${sign}${Math.round(diff)}${suffix}`
      : `${sign}${diff.toFixed(digits)}${suffix}`;

  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
        isPositiveGood
          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20'
          : 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20'
      }`}
    >
      {prefix}
      {formatted}
    </span>
  );
}

export const SummaryCards: React.FC = () => {
  const cases = useEvalStore((s) => s.cases);
  const records = useEvalStore((s) => s.records);
  const promptA = useEvalStore((s) => s.promptA);
  const promptB = useEvalStore((s) => s.promptB);
  const apiSettings = useEvalStore((s) => s.apiSettings);

  const modelA = getEffectiveVariantModel(promptA, apiSettings);
  const modelB = getEffectiveVariantModel(promptB, apiSettings);

  const summary = useMemo(
    () => computeComparisonSummary(cases, records, modelA, modelB),
    [cases, records, modelA, modelB]
  );

  const { variantA: a, variantB: b, headToHead: h2h, judgeAlignment, diff } =
    summary;

  const dimensions = [
    {
      label: '事实准确性',
      valA: a.accuracyAvg,
      valB: b.accuracyAvg,
      delta: diff.accuracyAvg,
    },
    {
      label: '格式遵循度',
      valA: a.formatAvg,
      valB: b.formatAvg,
      delta: diff.formatAvg,
    },
    {
      label: '防幻觉表现',
      valA: a.hallucinationAvg,
      valB: b.hallucinationAvg,
      delta: diff.hallucinationAvg,
    },
  ];

  const alignmentGrade =
    judgeAlignment.mae === null
      ? { label: '待抽检校准', cls: 'bg-slate-100 text-slate-600' }
      : judgeAlignment.mae <= 0.5
      ? {
          label: '对齐良好 (MAE≤0.5)',
          cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20',
        }
      : judgeAlignment.mae <= 1.0
      ? {
          label: '存在偏差',
          cls: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20',
        }
      : {
          label: '偏离较大',
          cls: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20',
        };

  return (
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {/* 卡片 1：综合均分、胜负平分布条 & 三维细分 */}
      <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <div className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-indigo-600">
                <Award className="h-3.5 w-3.5" />
              </div>
              <h3 className="text-xs font-semibold text-slate-800">
                综合质量 & 胜负分布
              </h3>
            </div>
            {renderDeltaBadge(diff.overallAvg, {
              digits: 2,
              suffix: ' 分',
              prefix: '',
            })}
          </div>

          {/* A vs B 总分并排 */}
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5">
              <div className="text-[11px] font-medium text-slate-500">Prompt A</div>
              <div className="mt-0.5 flex items-baseline gap-1 tabular-nums">
                <span className="font-mono text-lg font-bold text-slate-800">
                  {formatNum(a.overallAvg)}
                </span>
                <span className="text-[10px] text-slate-400">/ 5</span>
              </div>
            </div>

            <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/40 px-2.5 py-1.5">
              <div className="text-[11px] font-medium text-indigo-700">Prompt B</div>
              <div className="mt-0.5 flex items-baseline gap-1 tabular-nums">
                <span className="font-mono text-lg font-bold text-indigo-700">
                  {formatNum(b.overallAvg)}
                </span>
                <span className="text-[10px] text-indigo-400">/ 5</span>
              </div>
            </div>
          </div>

          {/* B胜 / 持平 / B负 胜率分段分布条 */}
          <div className="mt-2.5">
            <div className="mb-1 flex items-center justify-between font-mono text-[11px] tabular-nums">
              <span className="font-semibold text-emerald-700">
                B胜 {h2h.bWinCount}
              </span>
              <span className="text-slate-500">持平 {h2h.tieCount}</span>
              <span className="font-semibold text-amber-700">
                B负 {h2h.bLossCount}
              </span>
            </div>
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              {h2h.comparedCount > 0 && (
                <>
                  <div
                    className="bg-emerald-500 transition-all"
                    style={{ width: `${h2h.bWinRate ?? 0}%` }}
                    title={`B 优于 A: ${h2h.bWinCount} 条 (${(
                      h2h.bWinRate ?? 0
                    ).toFixed(0)}%)`}
                  />
                  <div
                    className="bg-slate-300 transition-all"
                    style={{ width: `${h2h.tieRate ?? 0}%` }}
                    title={`B 与 A 持平: ${h2h.tieCount} 条 (${(
                      h2h.tieRate ?? 0
                    ).toFixed(0)}%)`}
                  />
                  <div
                    className="bg-amber-500 transition-all"
                    style={{ width: `${h2h.bLossRate ?? 0}%` }}
                    title={`B 劣于 A: ${h2h.bLossCount} 条 (${(
                      h2h.bLossRate ?? 0
                    ).toFixed(0)}%)`}
                  />
                </>
              )}
            </div>
          </div>
        </div>

        {/* 三维度紧凑对比 */}
        <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2">
          {dimensions.map((dim) => {
            const d = dim.delta;
            const dText =
              d === null
                ? '--'
                : Math.abs(d) < 1e-6
                ? '0.00'
                : `${d > 0 ? '+' : ''}${d.toFixed(2)}`;
            const dCls =
              d === null || Math.abs(d) < 1e-6
                ? 'text-slate-400'
                : d > 0
                ? 'text-emerald-600'
                : 'text-rose-600';
            return (
              <div
                key={dim.label}
                className="flex items-center justify-between text-[11px]"
              >
                <span className="text-slate-500">{dim.label}</span>
                <div className="flex items-center gap-2 font-mono tabular-nums">
                  <span className="text-slate-600">{formatNum(dim.valA)}</span>
                  <span className="text-slate-300">→</span>
                  <span className="font-semibold text-indigo-700">
                    {formatNum(dim.valB)}
                  </span>
                  <span className={`w-11 text-right font-semibold ${dCls}`}>
                    {dText}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 卡片 2：Badcase 率 & 前置确定性规则断言通过率 */}
      <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <div className="flex h-6 w-6 items-center justify-center rounded-md bg-rose-50 text-rose-600">
                <AlertTriangle className="h-3.5 w-3.5" />
              </div>
              <h3 className="text-xs font-semibold text-slate-800">
                Badcase & 规则断言
              </h3>
            </div>
            {renderDeltaBadge(diff.badcaseRate, {
              digits: 1,
              suffix: '%',
              prefix: '',
              lowerIsBetter: true,
            })}
          </div>

          {/* Badcase Rate A vs B */}
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>A Badcase</span>
                <span className="font-mono text-[10px]">
                  {a.badcaseCount}/{a.scoredCount}
                </span>
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-800">
                {a.badcaseRate !== null ? `${a.badcaseRate.toFixed(1)}%` : '--'}
              </div>
            </div>

            <div className="rounded-lg bg-indigo-50/40 px-2.5 py-1.5">
              <div className="flex items-center justify-between text-[11px] text-indigo-700">
                <span>B Badcase</span>
                <span className="font-mono text-[10px]">
                  {b.badcaseCount}/{b.scoredCount}
                </span>
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-indigo-700">
                {b.badcaseRate !== null ? `${b.badcaseRate.toFixed(1)}%` : '--'}
              </div>
            </div>
          </div>

          {/* 硬规则断言通过率对比 */}
          <div className="mt-2.5 rounded-lg border border-slate-100 bg-slate-50/60 px-2.5 py-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
                硬规则断言通过率
              </span>
              {diff.assertionPassRate !== null && (
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    diff.assertionPassRate > 0
                      ? 'text-emerald-600'
                      : diff.assertionPassRate < 0
                      ? 'text-rose-600'
                      : 'text-slate-500'
                  }`}
                >
                  {diff.assertionPassRate > 0 ? '+' : ''}
                  {diff.assertionPassRate.toFixed(0)}%
                </span>
              )}
            </div>

            <div className="mt-1.5 flex items-center justify-between font-mono text-xs tabular-nums">
              <span className="text-slate-600">
                A:{' '}
                <strong
                  className={
                    a.assertionPassRate !== null && a.assertionPassRate < 100
                      ? 'text-rose-600'
                      : 'text-slate-800'
                  }
                >
                  {a.assertionPassRate !== null
                    ? `${a.assertionPassRate.toFixed(0)}% (${a.assertionPassedCount}/${a.assertionEvaluatedCount})`
                    : '未启用'}
                </strong>
              </span>
              <span className="text-indigo-700">
                B:{' '}
                <strong>
                  {b.assertionPassRate !== null
                    ? `${b.assertionPassRate.toFixed(0)}% (${b.assertionPassedCount}/${b.assertionEvaluatedCount})`
                    : '未启用'}
                </strong>
              </span>
            </div>
          </div>
        </div>

        <p className="mt-2 border-t border-slate-100 pt-1.5 text-[11px] text-slate-400">
          Badcase：任一维度≤2分；断言：确定性硬规则
        </p>
      </div>

      {/* 卡片 3：P50/P95 分位延迟 & 总 Token / 千次预估成本 */}
      <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <div className="flex h-6 w-6 items-center justify-center rounded-md bg-sky-50 text-sky-600">
                <Clock className="h-3.5 w-3.5" />
              </div>
              <h3 className="text-xs font-semibold text-slate-800">
                分位延迟 & 预估成本
              </h3>
            </div>
            {renderDeltaBadge(diff.avgLatencyMs, {
              digits: 0,
              suffix: 'ms',
              prefix: '',
              lowerIsBetter: true,
            })}
          </div>

          {/* P50 / P95 延迟对比 */}
          <div className="mt-2.5 space-y-1.5 font-mono text-xs tabular-nums">
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
              <span className="font-sans text-[11px] font-medium text-slate-500">
                A 耗时
              </span>
              <div className="text-right">
                <span className="font-bold text-slate-800">
                  P50 {a.p50LatencyMs ?? '--'}ms
                </span>
                <span className="ml-1.5 text-[11px] text-slate-500">
                  P95 {a.p95LatencyMs ?? '--'}ms
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg bg-indigo-50/40 px-2.5 py-1.5">
              <span className="font-sans text-[11px] font-medium text-indigo-700">
                B 耗时
              </span>
              <div className="text-right">
                <span className="font-bold text-indigo-700">
                  P50 {b.p50LatencyMs ?? '--'}ms
                </span>
                <span className="ml-1.5 text-[11px] text-indigo-500">
                  P95 {b.p95LatencyMs ?? '--'}ms
                </span>
              </div>
            </div>
          </div>

          {/* 总 Token & 千次调用预估成本对比 */}
          <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">总 Token 消耗</span>
              <span className="font-mono tabular-nums text-slate-700">
                A: <strong>{a.totalTokensSum ?? '--'}</strong> · B:{' '}
                <strong className="text-indigo-700">
                  {b.totalTokensSum ?? '--'}
                </strong>
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">千次调用成本</span>
              <span className="font-mono tabular-nums text-slate-700">
                A: <strong>{formatUsdPer1k(a.estCostPer1kCallsUsd)}</strong> · B:{' '}
                <strong className="text-indigo-700">
                  {formatUsdPer1k(b.estCostPer1kCallsUsd)}
                </strong>
              </span>
            </div>
          </div>
        </div>

        <p className="mt-2 border-t border-slate-100 pt-1.5 truncate text-[11px] text-slate-400">
          模型计费口径：{modelA === modelB ? modelA : `${modelA} vs ${modelB}`}
        </p>
      </div>

      {/* 卡片 4：人机对齐度（Judge-Human Alignment & MAE） */}
      <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <div className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-50 text-amber-600">
                <Scale className="h-3.5 w-3.5" />
              </div>
              <h3 className="text-xs font-semibold text-slate-800">
                人机对齐度
              </h3>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${alignmentGrade.cls}`}
            >
              {alignmentGrade.label}
            </span>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-2">
              <div className="text-[11px] font-medium text-slate-500">
                人机一致率
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-800">
                {judgeAlignment.exactAgreementRate !== null
                  ? `${judgeAlignment.exactAgreementRate.toFixed(1)}%`
                  : '--'}
              </div>
            </div>

            <div className="rounded-lg border border-amber-200/70 bg-amber-50/40 px-2.5 py-2">
              <div className="text-[11px] font-medium text-amber-800">
                平均偏差 MAE
              </div>
              <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums">
                <span className="text-lg font-bold text-amber-800">
                  {judgeAlignment.mae !== null
                    ? judgeAlignment.mae.toFixed(2)
                    : '--'}
                </span>
                {judgeAlignment.mae !== null && (
                  <span className="text-[10px] text-amber-600">分</span>
                )}
              </div>
            </div>
          </div>

          <div className="mt-2.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] leading-snug text-slate-600">
            {judgeAlignment.calibratedSampleCount > 0 ? (
              <>
                已抽检校准{' '}
                <strong className="font-mono text-slate-900">
                  {judgeAlignment.calibratedSampleCount}
                </strong>{' '}
                条样本（比对{' '}
                <strong className="font-mono text-slate-900">
                  {judgeAlignment.comparedDimensionCount}
                </strong>{' '}
                项维度得分）
              </>
            ) : (
              '在列表胶囊或抽屉内改分后，自动核算 AI 裁判与人工评估偏差'
            )}
          </div>
        </div>

        <p className="mt-2 border-t border-slate-100 pt-1.5 text-[11px] text-slate-400">
          量化 LLM 裁判可信度（一致率越高、MAE 越低越准）
        </p>
      </div>
    </section>
  );
};
