export type ScoreDimension = 'accuracy' | 'format' | 'hallucination';

export type VariantKey = 'A' | 'B';

export interface TestCase {
  id: string;
  input: string;
  expected_output: string;
  tag?: string;
}

export interface PromptConfig {
  name: string;
  systemPrompt: string;
  temperature: number;
}

export interface JudgeScore {
  accuracy: number; // 1~5 整数：事实准确性
  format: number; // 1~5 整数：格式遵循度
  hallucination: number; // 1~5 整数：幻觉风险（5=无幻觉，1=严重捏造）
  reason: string; // 一句话简短说明扣分理由或通过原因
}

export type CaseVariantStatus =
  | 'idle'
  | 'running'
  | 'judging'
  | 'success'
  | 'run_error'
  | 'judge_parse_error';

export interface VariantEvalResult {
  status: CaseVariantStatus;
  output: string;
  latencyMs: number | null;
  totalTokens?: number | null;
  score: JudgeScore | null;
  originalScore?: JudgeScore | null;
  isCalibrated: boolean;
  errorMessage?: string;
}

export interface CaseEvalRecord {
  caseId: string;
  variantA: VariantEvalResult;
  variantB: VariantEvalResult;
}

export interface ApiSettings {
  baseUrl: string;
  apiKey: string;
  targetModel: string;
  judgeModel: string;
  concurrency: number;
}

export interface BatchRunState {
  isRunning: boolean;
  wasStopped: boolean;
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
}

export type QuickFilterType = 'all' | 'badcase' | 'b_better' | 'b_worse';

export interface VariantSummaryMetrics {
  scoredCount: number;
  totalCount: number;
  overallAvg: number | null;
  accuracyAvg: number | null;
  formatAvg: number | null;
  hallucinationAvg: number | null;
  badcaseCount: number;
  badcaseRate: number | null; // 0 ~ 100 (%)
  avgLatencyMs: number | null;
  calibratedCount: number;
}

export interface EvalComparisonSummary {
  variantA: VariantSummaryMetrics;
  variantB: VariantSummaryMetrics;
  diff: {
    overallAvg: number | null;
    accuracyAvg: number | null;
    formatAvg: number | null;
    hallucinationAvg: number | null;
    badcaseRate: number | null; // percentage points diff (B - A)
    avgLatencyMs: number | null;
  };
}
