export type ScoreDimension = 'accuracy' | 'format' | 'hallucination';

export type VariantKey = 'A' | 'B';

export interface TestCase {
  id: string;
  input: string;
  expected_output: string;
  tag?: string;
  /** 导入 CSV/JSON 时除必填/标准列外的扩展列自动存入 variables，支持在 Prompt 中以 {{col}} 插值 */
  variables?: Record<string, string>;
}

export interface PromptConfig {
  name: string;
  systemPrompt: string;
  temperature: number;
  /** 独立模型覆盖：留空（"" 或 undefined）时默认复用全局 apiSettings.targetModel */
  model?: string;
}

export interface AssertionConfig {
  /** 禁止输出包含 ``` Markdown 代码块包裹 */
  noMarkdownFence: boolean;
  /** 输出内容必须为合法可解析的 JSON */
  validJson: boolean;
  /** 必含正则或关键词（留空不启用） */
  mustMatchRegex: string;
  /** 禁含正则或关键词（留空不启用） */
  mustNotMatchRegex: string;
  /** 最大字符数上限（null 或 <= 0 不启用） */
  maxLength: number | null;
}

export type AssertionRuleKey =
  | 'noMarkdownFence'
  | 'validJson'
  | 'mustMatchRegex'
  | 'mustNotMatchRegex'
  | 'maxLength';

export interface AssertionFailureItem {
  ruleKey: AssertionRuleKey;
  label: string;
  detail: string;
}

export interface AssertionResult {
  passed: boolean;
  checkedCount: number;
  failures: AssertionFailureItem[];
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
  | 'cancelled'
  | 'success'
  | 'run_error'
  | 'judge_parse_error';

export interface VariantEvalResult {
  status: CaseVariantStatus;
  output: string;
  latencyMs: number | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  totalTokens?: number | null;
  score: JudgeScore | null;
  originalScore?: JudgeScore | null;
  isCalibrated: boolean;
  /** 人工校准备注（同步导出至 CSV 报告） */
  calibrationNote?: string;
  /** 前置确定性规则断言结果 */
  assertionResult?: AssertionResult | null;
  /** 产出该条结果时的 Prompt + 模型配置指纹，用于检测「配置已变更」 */
  configHash?: string;
  /** 生成该条输出当时实际生效（含变量插值后）的系统提示词快照，供 retryJudgeOnly 原口径重判 */
  systemPromptSnapshot?: string;
  /** 实际请求使用的模型名快照 */
  modelUsed?: string;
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
  sessionOnlyKey?: boolean;
  targetModel: string;
  judgeModel: string;
  concurrency: number;
  /** 单次模型/裁判请求超时时间（秒，15 ~ 300，默认 60） */
  timeoutSeconds: number;
}

export interface BatchRunState {
  isRunning: boolean;
  wasStopped: boolean;
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
}

export type QuickFilterType =
  | 'all'
  | 'badcase'
  | 'assertion_failed'
  | 'b_better'
  | 'b_worse';

export interface VariantSummaryMetrics {
  scoredCount: number;
  totalCount: number;
  overallAvg: number | null;
  accuracyAvg: number | null;
  formatAvg: number | null;
  hallucinationAvg: number | null;
  badcaseCount: number;
  badcaseRate: number | null; // 0 ~ 100 (%)
  assertionEvaluatedCount: number;
  assertionPassedCount: number;
  assertionPassRate: number | null; // 0 ~ 100 (%)
  avgLatencyMs: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  totalTokensSum: number | null;
  estCostPer1kCallsUsd: number | null;
  calibratedCount: number;
}

export interface HeadToHeadStats {
  comparedCount: number;
  bWinCount: number;
  tieCount: number;
  bLossCount: number;
  bWinRate: number | null;
  tieRate: number | null;
  bLossRate: number | null;
}

export interface JudgeAlignmentStats {
  /** 参与人工改分或确认校准的样本数（单版本维度） */
  calibratedSampleCount: number;
  /** 参与对比的维度总项数（样本数 * 3） */
  comparedDimensionCount: number;
  /** AI 原分与人工校准分完全一致的百分比 (0 ~ 100) */
  exactAgreementRate: number | null;
  /** 平均绝对误差 Mean Absolute Error（分，越低代表裁判越准） */
  mae: number | null;
}

export interface EvalComparisonSummary {
  variantA: VariantSummaryMetrics;
  variantB: VariantSummaryMetrics;
  headToHead: HeadToHeadStats;
  judgeAlignment: JudgeAlignmentStats;
  diff: {
    overallAvg: number | null;
    accuracyAvg: number | null;
    formatAvg: number | null;
    hallucinationAvg: number | null;
    badcaseRate: number | null; // percentage points diff (B - A)
    assertionPassRate: number | null; // percentage points diff (B - A)
    avgLatencyMs: number | null;
    p95LatencyMs: number | null;
    estCostPer1kCallsUsd: number | null;
  };
}
