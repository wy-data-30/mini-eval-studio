import {
  CaseEvalRecord,
  EvalComparisonSummary,
  JudgeScore,
  QuickFilterType,
  TestCase,
  VariantEvalResult,
  VariantSummaryMetrics,
} from '../types/eval';

/**
 * PRD 定义：任意一个维度得分 <= 2 分即判定为 Badcase
 */
export function isBadcaseScore(score: JudgeScore | null | undefined): boolean {
  if (!score) return false;
  return score.accuracy <= 2 || score.format <= 2 || score.hallucination <= 2;
}

/**
 * 计算单条用例在某个版本下的三维综合均分
 */
export function getCaseAverageScore(score: JudgeScore | null | undefined): number | null {
  if (!score) return null;
  return (score.accuracy + score.format + score.hallucination) / 3;
}

/**
 * 计算单个版本（Prompt A 或 Prompt B）的汇总指标
 */
export function computeVariantMetrics(results: VariantEvalResult[]): VariantSummaryMetrics {
  const totalCount = results.length;
  const scoredResults = results.filter(
    (r): r is VariantEvalResult & { score: JudgeScore } => r.score !== null
  );
  const scoredCount = scoredResults.length;

  const latencyResults = results.filter(
    (r): r is VariantEvalResult & { latencyMs: number } =>
      typeof r.latencyMs === 'number' && r.latencyMs >= 0
  );

  const avgLatencyMs =
    latencyResults.length > 0
      ? Math.round(
          latencyResults.reduce((acc, cur) => acc + cur.latencyMs, 0) / latencyResults.length
        )
      : null;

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
      avgLatencyMs,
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
    avgLatencyMs,
    calibratedCount,
  };
}

function nullableDiff(b: number | null, a: number | null): number | null {
  if (b === null || a === null) return null;
  return b - a;
}

/**
 * 计算 Prompt A 与 Prompt B 的全量对比看板数据及差值 (B - A)
 */
export function computeComparisonSummary(
  cases: TestCase[],
  recordsMap: Record<string, CaseEvalRecord>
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

  const variantA = computeVariantMetrics(listA);
  const variantB = computeVariantMetrics(listB);

  return {
    variantA,
    variantB,
    diff: {
      overallAvg: nullableDiff(variantB.overallAvg, variantA.overallAvg),
      accuracyAvg: nullableDiff(variantB.accuracyAvg, variantA.accuracyAvg),
      formatAvg: nullableDiff(variantB.formatAvg, variantA.formatAvg),
      hallucinationAvg: nullableDiff(variantB.hallucinationAvg, variantA.hallucinationAvg),
      badcaseRate: nullableDiff(variantB.badcaseRate, variantA.badcaseRate),
      avgLatencyMs: nullableDiff(variantB.avgLatencyMs, variantA.avgLatencyMs),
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
          isBadcaseScore(record.variantA.score) || isBadcaseScore(record.variantB.score)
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
export function getTagDistribution(cases: TestCase[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const c of cases) {
    const tag = c.tag?.trim() || '未分类';
    counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  return Array.from(counts.entries()).map(([tag, count]) => ({ tag, count }));
}
