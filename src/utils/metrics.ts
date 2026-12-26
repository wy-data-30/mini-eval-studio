import {
  CaseEvalRecord,
  EvalComparisonSummary,
  HeadToHeadStats,
  JudgeAlignmentStats,
  JudgeScore,
  QuickFilterType,
  ScoreDimension,
  TestCase,
  VariantEvalResult,
  VariantSummaryMetrics,
} from '../types/eval';

const SCORE_DIMENSIONS: ScoreDimension[] = ['accuracy', 'format', 'hallucination'];

/**
 * 主流模型参考单价表（USD / 1M Tokens，用于前端决策看板的千次调用成本预估）
 */
const MODEL_PRICING_PER_1M_USD: Array<{
  match: RegExp;
  inputUsd: number;
  outputUsd: number;
}> = [
  { match: /gpt-4\.1-nano/i, inputUsd: 0.1, outputUsd: 0.4 },
  { match: /gpt-4o-mini|gpt-4\.1-mini/i, inputUsd: 0.15, outputUsd: 0.6 },
  { match: /gpt-4o|gpt-4\.1/i, inputUsd: 2.5, outputUsd: 10.0 },
  { match: /o1-mini|o3-mini|o4-mini/i, inputUsd: 1.1, outputUsd: 4.4 },
  { match: /deepseek-reasoner|deepseek-r1/i, inputUsd: 0.55, outputUsd: 2.19 },
  { match: /deepseek/i, inputUsd: 0.27, outputUsd: 1.1 },
  { match: /claude-3-5-haiku|claude-3-haiku/i, inputUsd: 0.8, outputUsd: 4.0 },
  { match: /claude/i, inputUsd: 3.0, outputUsd: 15.0 },
  { match: /qwen-turbo|qwen-flash/i, inputUsd: 0.1, outputUsd: 0.3 },
  { match: /qwen/i, inputUsd: 0.4, outputUsd: 1.2 },
  { match: /gemini-.*flash/i, inputUsd: 0.1, outputUsd: 0.4 },
  { match: /gemini/i, inputUsd: 1.25, outputUsd: 5.0 },
];

/**
 * 估算单次模型调用成本（USD）
 */
export function estimateSingleCallCostUsd(
  result: VariantEvalResult,
  fallbackModel = 'gpt-4o-mini'
): number | null {
  const model = (result.modelUsed || fallbackModel).trim();
  const pricing = MODEL_PRICING_PER_1M_USD.find((p) => p.match.test(model)) ?? {
    inputUsd: 0.15,
    outputUsd: 0.6,
  };

  if (
    typeof result.promptTokens === 'number' &&
    typeof result.completionTokens === 'number'
  ) {
    return (
      (result.promptTokens * pricing.inputUsd +
        result.completionTokens * pricing.outputUsd) /
      1_000_000
    );
  }

  if (typeof result.totalTokens === 'number' && result.totalTokens >= 0) {
    // 未拆分输入/输出 Token 时按 75% 输入 + 25% 输出混合费率估算
    const blendedRate = 0.75 * pricing.inputUsd + 0.25 * pricing.outputUsd;
    return (result.totalTokens * blendedRate) / 1_000_000;
  }

  return null;
}

/**
 * 计算有序数值数组的分位数（如 P50、P95）
 */
function computePercentile(sortedAsc: number[], percentile: number): number | null {
  if (sortedAsc.length === 0) return null;
  if (sortedAsc.length === 1) return Math.round(sortedAsc[0]);

  const pos = (percentile / 100) * (sortedAsc.length - 1);
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  if (lower === upper) return Math.round(sortedAsc[lower]);
  const weight = pos - lower;
  return Math.round(sortedAsc[lower] * (1 - weight) + sortedAsc[upper] * weight);
}

/**
 * PRD 定义：任意一个维度得分 <= 2 分即判定为 Badcase
 */
export function isBadcaseScore(score: JudgeScore | null | undefined): boolean {
  if (!score) return false;
  return score.accuracy <= 2 || score.format <= 2 || score.hallucination <= 2;
}

/**
 * 判断某版本是否触发了前置确定性规则断言失败
 */
export function isAssertionFailed(result: VariantEvalResult | undefined): boolean {
  if (!result?.assertionResult) return false;
  return (
    result.assertionResult.checkedCount > 0 && !result.assertionResult.passed
  );
}

/**
 * 计算单条用例在某个版本下的三维综合均分
 */
export function getCaseAverageScore(
  score: JudgeScore | null | undefined
): number | null {
  if (!score) return null;
  return (score.accuracy + score.format + score.hallucination) / 3;
}

/**
 * 计算单个版本（Prompt A 或 Prompt B）的汇总指标（含分位耗时、断言通过率、总 Token 与千次预估成本）
 */
export function computeVariantMetrics(
  results: VariantEvalResult[],
  fallbackModel = 'gpt-4o-mini'
): VariantSummaryMetrics {
  const totalCount = results.length;
  const scoredResults = results.filter(
    (r): r is VariantEvalResult & { score: JudgeScore } => r.score !== null
  );
  const scoredCount = scoredResults.length;

  const latencies = results
    .map((r) => r.latencyMs)
    .filter((ms): ms is number => typeof ms === 'number' && ms >= 0)
    .sort((a, b) => a - b);

  const avgLatencyMs =
    latencies.length > 0
      ? Math.round(latencies.reduce((acc, cur) => acc + cur, 0) / latencies.length)
      : null;
  const p50LatencyMs = computePercentile(latencies, 50);
  const p95LatencyMs = computePercentile(latencies, 95);

  // Token 与千次调用预估成本聚合
  let totalTokensSum = 0;
  let tokenCount = 0;
  let costSumUsd = 0;
  let costCount = 0;

  // 前置规则断言通过率统计（仅统计已有生成产出的条目）
  let assertionEvaluatedCount = 0;
  let assertionPassedCount = 0;

  for (const r of results) {
    if (typeof r.totalTokens === 'number' && r.totalTokens >= 0) {
      totalTokensSum += r.totalTokens;
      tokenCount += 1;
    }
    const callCost = estimateSingleCallCostUsd(r, fallbackModel);
    if (callCost !== null) {
      costSumUsd += callCost;
      costCount += 1;
    }

    const hasGenerated =
      r.status === 'success' ||
      r.status === 'judging' ||
      r.status === 'judge_parse_error' ||
      (r.status === 'cancelled' && r.latencyMs !== null);
    if (
      hasGenerated &&
      r.assertionResult &&
      r.assertionResult.checkedCount > 0
    ) {
      assertionEvaluatedCount += 1;
      if (r.assertionResult.passed) {
        assertionPassedCount += 1;
      }
    }
  }

  const assertionPassRate =
    assertionEvaluatedCount > 0
      ? (assertionPassedCount / assertionEvaluatedCount) * 100
      : null;

  const estCostPer1kCallsUsd =
    costCount > 0 ? (costSumUsd / costCount) * 1000 : null;

  const calibratedCount = results.filter((r) => r.isCalibrated).length;

  if (scoredCount === 0) {
    return {
      scoredCount: 0,
      totalCount,
      overallAvg: null,
      accuracyAvg: null,
      formatAvg: null,
      hallucinationAvg: null,
      badcaseCount: 0,
      badcaseRate: null,
      assertionEvaluatedCount,
      assertionPassedCount,
      assertionPassRate,
      avgLatencyMs,
      p50LatencyMs,
      p95LatencyMs,
      totalTokensSum: tokenCount > 0 ? totalTokensSum : null,
      estCostPer1kCallsUsd,
      calibratedCount,
    };
  }

  let sumAccuracy = 0;
  let sumFormat = 0;
  let sumHallucination = 0;
  let badcaseCount = 0;

  for (const item of scoredResults) {
    sumAccuracy += item.score.accuracy;
    sumFormat += item.score.format;
    sumHallucination += item.score.hallucination;
    if (isBadcaseScore(item.score)) {
      badcaseCount += 1;
    }
  }

  const accuracyAvg = sumAccuracy / scoredCount;
  const formatAvg = sumFormat / scoredCount;
  const hallucinationAvg = sumHallucination / scoredCount;
  const overallAvg = (accuracyAvg + formatAvg + hallucinationAvg) / 3;
  const badcaseRate = (badcaseCount / scoredCount) * 100;

  return {
    scoredCount,
    totalCount,
    overallAvg,
    accuracyAvg,
    formatAvg,
    hallucinationAvg,
    badcaseCount,
    badcaseRate,
    assertionEvaluatedCount,
    assertionPassedCount,
    assertionPassRate,
    avgLatencyMs,
    p50LatencyMs,
    p95LatencyMs,
    totalTokensSum: tokenCount > 0 ? totalTokensSum : null,
    estCostPer1kCallsUsd,
    calibratedCount,
  };
}

/**
 * 计算 B vs A 逐条胜负平场次与占比
 */
export function computeHeadToHeadStats(
  cases: TestCase[],
  recordsMap: Record<string, CaseEvalRecord>
): HeadToHeadStats {
  let bWinCount = 0;
  let tieCount = 0;
  let bLossCount = 0;

  for (const c of cases) {
    const rec = recordsMap[c.id];
    if (!rec) continue;
    const avgA = getCaseAverageScore(rec.variantA.score);
    const avgB = getCaseAverageScore(rec.variantB.score);
    if (avgA === null || avgB === null) continue;

    const delta = avgB - avgA;
    if (delta > 1e-6) bWinCount += 1;
    else if (delta < -1e-6) bLossCount += 1;
    else tieCount += 1;
  }

  const comparedCount = bWinCount + tieCount + bLossCount;
  if (comparedCount === 0) {
    return {
      comparedCount: 0,
      bWinCount: 0,
      tieCount: 0,
      bLossCount: 0,
      bWinRate: null,
      tieRate: null,
      bLossRate: null,
    };
  }

  return {
    comparedCount,
    bWinCount,
    tieCount,
    bLossCount,
    bWinRate: (bWinCount / comparedCount) * 100,
    tieRate: (tieCount / comparedCount) * 100,
    bLossRate: (bLossCount / comparedCount) * 100,
  };
}

/**
 * 基于所有已人工校准样本计算「人机评分一致率 & 平均绝对误差 MAE」
 */
export function computeJudgeAlignmentStats(
  results: VariantEvalResult[]
): JudgeAlignmentStats {
  let calibratedSampleCount = 0;
  let comparedDimensionCount = 0;
  let exactMatchCount = 0;
  let sumAbsError = 0;

  for (const r of results) {
    if (!r.isCalibrated || !r.score || !r.originalScore) continue;
    calibratedSampleCount += 1;
    for (const dim of SCORE_DIMENSIONS) {
      comparedDimensionCount += 1;
      const err = Math.abs(r.score[dim] - r.originalScore[dim]);
      sumAbsError += err;
      if (err === 0) {
        exactMatchCount += 1;
      }
    }
  }

  if (comparedDimensionCount === 0) {
    return {
      calibratedSampleCount: 0,
      comparedDimensionCount: 0,
      exactAgreementRate: null,
      mae: null,
    };
  }

  return {
    calibratedSampleCount,
    comparedDimensionCount,
    exactAgreementRate: (exactMatchCount / comparedDimensionCount) * 100,
    mae: sumAbsError / comparedDimensionCount,
  };
}

function nullableDiff(b: number | null, a: number | null): number | null {
  if (b === null || a === null) return null;
  return b - a;
}

/**
 * 计算 Prompt A 与 Prompt B 的全量对比看板数据（含胜负平、断言通过率、P50/P95、成本及人机对齐度）
 */
export function computeComparisonSummary(
  cases: TestCase[],
  recordsMap: Record<string, CaseEvalRecord>,
  fallbackModelA = 'gpt-4o-mini',
  fallbackModelB = 'gpt-4o-mini'
): EvalComparisonSummary {
  const listA: VariantEvalResult[] = [];
  const listB: VariantEvalResult[] = [];

  for (const c of cases) {
    const rec = recordsMap[c.id];
    if (rec) {
      listA.push(rec.variantA);
      listB.push(rec.variantB);
    }
  }

  const variantA = computeVariantMetrics(listA, fallbackModelA);
  const variantB = computeVariantMetrics(listB, fallbackModelB);
  const headToHead = computeHeadToHeadStats(cases, recordsMap);
  const judgeAlignment = computeJudgeAlignmentStats([...listA, ...listB]);

  return {
    variantA,
    variantB,
    headToHead,
    judgeAlignment,
    diff: {
      overallAvg: nullableDiff(variantB.overallAvg, variantA.overallAvg),
      accuracyAvg: nullableDiff(variantB.accuracyAvg, variantA.accuracyAvg),
      formatAvg: nullableDiff(variantB.formatAvg, variantA.formatAvg),
      hallucinationAvg: nullableDiff(
        variantB.hallucinationAvg,
        variantA.hallucinationAvg
      ),
      badcaseRate: nullableDiff(variantB.badcaseRate, variantA.badcaseRate),
      assertionPassRate: nullableDiff(
        variantB.assertionPassRate,
        variantA.assertionPassRate
      ),
      avgLatencyMs: nullableDiff(variantB.avgLatencyMs, variantA.avgLatencyMs),
      p95LatencyMs: nullableDiff(variantB.p95LatencyMs, variantA.p95LatencyMs),
      estCostPer1kCallsUsd: nullableDiff(
        variantB.estCostPer1kCallsUsd,
        variantA.estCostPer1kCallsUsd
      ),
    },
  };
}

/**
 * 根据快捷筛选条件和标签过滤测试用例
 */
export function filterEvalCases(
  cases: TestCase[],
  recordsMap: Record<string, CaseEvalRecord>,
  quickFilter: QuickFilterType,
  selectedTag: string
): TestCase[] {
  return cases.filter((testCase) => {
    if (selectedTag !== 'ALL') {
      const normalizedTag = testCase.tag?.trim() || '未分类';
      if (normalizedTag !== selectedTag) return false;
    }

    const record = recordsMap[testCase.id];
    if (!record) return quickFilter === 'all';

    const avgA = getCaseAverageScore(record.variantA.score);
    const avgB = getCaseAverageScore(record.variantB.score);

    switch (quickFilter) {
      case 'badcase':
        return (
          isBadcaseScore(record.variantA.score) ||
          isBadcaseScore(record.variantB.score)
        );
      case 'assertion_failed':
        return (
          isAssertionFailed(record.variantA) ||
          isAssertionFailed(record.variantB)
        );
      case 'b_better':
        return avgA !== null && avgB !== null && avgB - avgA > 1e-6;
      case 'b_worse':
        return avgA !== null && avgB !== null && avgA - avgB > 1e-6;
      case 'all':
      default:
        return true;
    }
  });
}

/**
 * 统计数据集中的 tag 分布
 */
export function getTagDistribution(
  cases: TestCase[]
): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const c of cases) {
    const tag = c.tag?.trim() || '未分类';
    counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  return Array.from(counts.entries()).map(([tag, count]) => ({ tag, count }));
}
