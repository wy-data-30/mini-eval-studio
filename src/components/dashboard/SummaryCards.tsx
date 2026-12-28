import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Award,
  Clock,
  Info,
  Scale,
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
    lowerIsBetter?: boolean;
  } = {}
) {
  const { digits = 2, suffix = '', lowerIsBetter = false } = options;
  if (diff === null) {
    return (
      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium leading-4 text-slate-500">
        --
      </span>
    );
  }

  const isZero = Math.abs(diff) < 1e-6;
  if (isZero) {
    return (
      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium leading-4 tabular-nums text-slate-600">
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
      className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-4 tabular-nums ${
        isPositiveGood
          ? 'bg-emerald-50 text-emerald-700'
          : 'bg-rose-50 text-rose-700'
      }`}
    >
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
      ? { label: '对齐良好', cls: 'bg-emerald-50 text-emerald-700' }
      : judgeAlignment.mae <= 1.0
      ? { label: '存在偏差', cls: 'bg-amber-50 text-amber-800' }
      : { label: '偏离较大', cls: 'bg-rose-50 text-rose-700' };

  const billingCaption =
    modelA === modelB ? modelA : `${modelA} vs ${modelB}`;

  return (
    <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
      {/* 卡片 1：综合质量 & 胜负分布 */}
      <div className="flex flex-col justify-between rounded-lg border border-slate-200/80 bg-white px-3.5 py-2.5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Award className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <h3 className="truncate text-xs font-medium text-slate-600">
                综合质量 & 胜负
              </h3>
            </div>
            {renderDeltaBadge(diff.overallAvg, { digits: 2, suffix: ' 分' })}
          </div>

          {/* A vs B 主指标 */}
          <div className="mt-2 grid grid-cols-2 gap-3">
            <div>
              <div className="text-[11px] leading-4 text-slate-400">Prompt A</div>
              <div className="flex items-baseline gap-1 font-mono tabular-nums">
                <span className="text-xl font-semibold tracking-tight text-slate-700">
                  {formatNum(a.overallAvg)}
                </span>
                <span className="text-[11px] leading-4 text-slate-400">/5</span>
              </div>
            </div>

            <div>
              <div className="text-[11px] leading-4 text-slate-500">Prompt B</div>
              <div className="flex items-baseline gap-1 font-mono tabular-nums">
                <span className="text-xl font-semibold tracking-tight text-slate-900">
                  {formatNum(b.overallAvg)}
                </span>
                <span className="text-[11px] leading-4 text-slate-400">/5</span>
              </div>
            </div>
          </div>

          {/* B胜 / 持平 / B负 紧凑进度条（语义色统一：emerald=B胜，slate=持平，rose=B负） */}
          <div className="mt-2">
            <div className="mb-1 flex items-center justify-between font-mono text-[11px] leading-4 tabular-nums">
              <span className="font-medium text-emerald-700">B胜 {h2h.bWinCount}</span>
              <span className="text-slate-400">持平 {h2h.tieCount}</span>
              <span className="font-medium text-rose-600">B负 {h2h.bLossCount}</span>
            </div>
            <div className="flex h-1 w-full overflow-hidden rounded-full bg-slate-100">
              {h2h.comparedCount > 0 && (
                <>
                  <div
                    className="bg-emerald-500 transition-all"
                    style={{ width: `${h2h.bWinRate ?? 0}%` }}
                    title={`B 优于 A: ${h2h.bWinCount} 条 (${(h2h.bWinRate ?? 0).toFixed(0)}%)`}
                  />
                  <div
                    className="bg-slate-300 transition-all"
                    style={{ width: `${h2h.tieRate ?? 0}%` }}
                    title={`B 与 A 持平: ${h2h.tieCount} 条 (${(h2h.tieRate ?? 0).toFixed(0)}%)`}
                  />
                  <div
                    className="bg-rose-500 transition-all"
                    style={{ width: `${h2h.bLossRate ?? 0}%` }}
                    title={`B 劣于 A: ${h2h.bLossCount} 条 (${(h2h.bLossRate ?? 0).toFixed(0)}%)`}
                  />
                </>
              )}
            </div>
          </div>
        </div>

        {/* 三维度紧凑细分 */}
        <div className="mt-2 space-y-0.5 border-t border-slate-100 pt-1.5">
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
                className="flex items-center justify-between text-[11px] leading-4"
              >
                <span className="text-slate-500">{dim.label}</span>
                <div className="flex items-center gap-1.5 font-mono tabular-nums">
                  <span className="text-slate-500">{formatNum(dim.valA)}</span>
                  <span className="text-slate-300">→</span>
                  <span className="font-medium text-slate-900">
                    {formatNum(dim.valB)}
                  </span>
                  <span className={`w-10 text-right font-medium ${dCls}`}>
                    {dText}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 卡片 2：Badcase & 规则断言 */}
      <div className="flex flex-col justify-between rounded-lg border border-slate-200/80 bg-white px-3.5 py-2.5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <h3 className="truncate text-xs font-medium text-slate-600">
                Badcase & 断言
              </h3>
              <span
                title="Badcase：任一维度 ≤ 2 分；硬规则断言：本地确定性格式/正则校验"
                className="shrink-0 text-slate-300 hover:text-slate-500"
              >
                <Info className="h-3 w-3" />
              </span>
            </div>
            {renderDeltaBadge(diff.badcaseRate, {
              digits: 1,
              suffix: '%',
              lowerIsBetter: true,
            })}
          </div>

          <div className="mt-2 grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center gap-1 text-[11px] leading-4 text-slate-400">
                <span>A Badcase</span>
                <span className="font-mono tabular-nums">
                  {a.badcaseCount}/{a.scoredCount}
                </span>
              </div>
              <div className="font-mono text-xl font-semibold tracking-tight tabular-nums text-slate-700">
                {a.badcaseRate !== null ? `${a.badcaseRate.toFixed(1)}%` : '--'}
              </div>
            </div>

            <div>
              <div className="flex items-center gap-1 text-[11px] leading-4 text-slate-500">
                <span>B Badcase</span>
                <span className="font-mono tabular-nums">
                  {b.badcaseCount}/{b.scoredCount}
                </span>
              </div>
              <div className="font-mono text-xl font-semibold tracking-tight tabular-nums text-slate-900">
                {b.badcaseRate !== null ? `${b.badcaseRate.toFixed(1)}%` : '--'}
              </div>
            </div>
          </div>
        </div>

        {/* 硬规则断言通过率（独立行防大样本数碰撞换行） */}
        <div className="mt-2 space-y-1 border-t border-slate-100 pt-1.5 text-[11px] leading-4">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">硬规则断言通过率</span>
            {diff.assertionPassRate !== null && (
              <span
                className={`font-mono font-semibold tabular-nums ${
                  diff.assertionPassRate > 0
                    ? 'text-emerald-600'
                    : diff.assertionPassRate < 0
                    ? 'text-rose-600'
                    : 'text-slate-400'
                }`}
              >
                {diff.assertionPassRate > 0 ? '+' : ''}
                {diff.assertionPassRate.toFixed(0)}%
              </span>
            )}
          </div>
          <div className="flex items-center justify-between font-mono tabular-nums">
            <span className="text-slate-500">
              A{' '}
              <strong
                className={
                  a.assertionPassRate !== null && a.assertionPassRate < 100
                    ? 'font-semibold text-amber-700'
                    : 'font-medium text-slate-800'
                }
              >
                {a.assertionPassRate !== null
                  ? `${a.assertionPassRate.toFixed(0)}% (${a.assertionPassedCount}/${a.assertionEvaluatedCount})`
                  : '未启用'}
              </strong>
            </span>
            <span className="text-slate-500">
              B{' '}
              <strong
                className={
                  b.assertionPassRate !== null && b.assertionPassRate < 100
                    ? 'font-semibold text-amber-700'
                    : 'font-semibold text-slate-900'
                }
              >
                {b.assertionPassRate !== null
                  ? `${b.assertionPassRate.toFixed(0)}% (${b.assertionPassedCount}/${b.assertionEvaluatedCount})`
                  : '未启用'}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* 卡片 3：分位延迟 & 预估成本 */}
      <div className="flex flex-col justify-between rounded-lg border border-slate-200/80 bg-white px-3.5 py-2.5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <h3 className="truncate text-xs font-medium text-slate-600">
                分位延迟 & 成本
              </h3>
              <span
                title={`模型计费口径：${billingCaption}`}
                className="shrink-0 text-slate-300 hover:text-slate-500"
              >
                <Info className="h-3 w-3" />
              </span>
            </div>
            {renderDeltaBadge(diff.avgLatencyMs, {
              digits: 0,
              suffix: 'ms',
              lowerIsBetter: true,
            })}
          </div>

          <div className="mt-2 grid grid-cols-2 gap-3 font-mono tabular-nums">
            <div>
              <div className="font-sans text-[11px] leading-4 text-slate-400">
                A P50 耗时
              </div>
              <div className="text-xl font-semibold tracking-tight text-slate-700">
                {a.p50LatencyMs !== null ? `${a.p50LatencyMs}` : '--'}
                <span className="ml-0.5 text-[11px] font-normal text-slate-400">
                  ms
                </span>
              </div>
              <div className="text-[11px] leading-4 text-slate-400">
                P95 {a.p95LatencyMs ?? '--'}ms
              </div>
            </div>

            <div>
              <div className="font-sans text-[11px] leading-4 text-slate-500">
                B P50 耗时
              </div>
              <div className="text-xl font-semibold tracking-tight text-slate-900">
                {b.p50LatencyMs !== null ? `${b.p50LatencyMs}` : '--'}
                <span className="ml-0.5 text-[11px] font-normal text-slate-400">
                  ms
                </span>
              </div>
              <div className="text-[11px] leading-4 text-slate-500">
                P95 {b.p95LatencyMs ?? '--'}ms
              </div>
            </div>
          </div>
        </div>

        <div className="mt-2 space-y-0.5 border-t border-slate-100 pt-1.5 text-[11px] leading-4">
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-slate-500">总 Token</span>
            <span className="truncate font-mono tabular-nums text-slate-600">
              {a.totalTokensSum ?? '--'} →{' '}
              <strong className="font-semibold text-slate-900">
                {b.totalTokensSum ?? '--'}
              </strong>
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-slate-500">千次成本</span>
            <span className="truncate font-mono tabular-nums text-slate-600">
              {formatUsdPer1k(a.estCostPer1kCallsUsd)} →{' '}
              <strong className="font-semibold text-slate-900">
                {formatUsdPer1k(b.estCostPer1kCallsUsd)}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* 卡片 4：人机对齐度 */}
      <div className="flex flex-col justify-between rounded-lg border border-slate-200/80 bg-white px-3.5 py-2.5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Scale className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <h3 className="truncate text-xs font-medium text-slate-600">
                人机对齐度
              </h3>
              <span
                title="量化 LLM 裁判可信度：一致率越高、MAE ≤ 0.5 分代表裁判与人工标准对齐良好"
                className="shrink-0 text-slate-300 hover:text-slate-500"
              >
                <Info className="h-3 w-3" />
              </span>
            </div>
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium leading-4 ${alignmentGrade.cls}`}
            >
              {alignmentGrade.label}
            </span>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-3 font-mono tabular-nums">
            <div>
              <div className="font-sans text-[11px] leading-4 text-slate-400">
                人机一致率
              </div>
              <div className="text-xl font-semibold tracking-tight text-slate-900">
                {judgeAlignment.exactAgreementRate !== null
                  ? `${judgeAlignment.exactAgreementRate.toFixed(1)}%`
                  : '--'}
              </div>
            </div>

            <div>
              <div className="font-sans text-[11px] leading-4 text-slate-500">
                平均偏差 MAE
              </div>
              <div className="flex items-baseline gap-0.5">
                <span className="text-xl font-semibold tracking-tight text-slate-900">
                  {judgeAlignment.mae !== null
                    ? judgeAlignment.mae.toFixed(2)
                    : '--'}
                </span>
                {judgeAlignment.mae !== null && (
                  <span className="font-sans text-[11px] text-slate-400">分</span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-2 border-t border-slate-100 pt-1.5 text-[11px] leading-4 text-slate-500">
          {judgeAlignment.calibratedSampleCount > 0 ? (
            <>
              已抽检校准{' '}
              <strong className="font-mono font-semibold text-slate-800">
                {judgeAlignment.calibratedSampleCount}
              </strong>{' '}
              条样本 · 比对{' '}
              <strong className="font-mono font-semibold text-slate-800">
                {judgeAlignment.comparedDimensionCount}
              </strong>{' '}
              项维度
            </>
          ) : (
            '点击列表胶囊或抽屉改分后，自动核算 AI 裁判偏差'
          )}
        </div>
      </div>
    </section>
  );
};
