import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  createDemoEvalRecords,
  DEMO_ASSERTION_CONFIG,
  DEMO_DATASET_NAME,
  DEMO_PROMPT_A,
  DEMO_PROMPT_B,
  DEMO_TEST_CASES,
} from '../data/demoTextToSql';
import {
  EvalRunnerCallbacks,
  EvalTaskItem,
  executeJudgeOnlyTask,
  executeSingleVariantTask,
  runConcurrentBatchEval,
} from '../services/evalRunner';
import {
  DEFAULT_TIMEOUT_SECONDS,
  MAX_TIMEOUT_SECONDS,
  MIN_TIMEOUT_SECONDS,
} from '../services/llmClient';
import {
  clearSessionApiKey,
  createThrottledLocalStorage,
  readSessionApiKey,
  writeSessionApiKey,
} from '../services/storage';
import {
  ApiSettings,
  AssertionConfig,
  BatchRunState,
  CaseEvalRecord,
  CaseVariantStatus,
  JudgeScore,
  PromptConfig,
  QuickFilterType,
  ScoreDimension,
  TestCase,
  VariantEvalResult,
  VariantKey,
} from '../types/eval';
import {
  DEFAULT_ASSERTION_CONFIG,
  evaluateAssertions,
} from '../utils/assertions';

export interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel?: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
}

interface EvalStoreState {
  // 数据集与会话代次标识
  datasetName: string;
  datasetSessionId: number;
  isDemoMode: boolean;
  cases: TestCase[];

  // 双版本 Prompt 配置（支持各自独立填写模型名覆盖）
  promptA: PromptConfig;
  promptB: PromptConfig;

  // 前置确定性规则断言配置
  assertionConfig: AssertionConfig;

  // 跑测结果与打分记录（按 caseId 索引，节流持久化至 localStorage）
  records: Record<string, CaseEvalRecord>;

  // API 设置（支持将 apiKey 隔离保存在 sessionStorage）
  apiSettings: ApiSettings;

  // 批量并发跑测运行时状态（不持久化）
  batchRun: BatchRunState;

  // 本地存储配额溢出或写入异常提示（不持久化）
  storageWarning: string | null;

  // 筛选与 UI 交互状态
  quickFilter: QuickFilterType;
  selectedTag: string;
  activeCaseId: string | null;
  isSettingsOpen: boolean;
  confirmDialog: ConfirmDialogState | null;

  // 基础配置与 UI Actions
  setPromptConfig: (variant: VariantKey, patch: Partial<PromptConfig>) => void;
  setAssertionConfig: (patch: Partial<AssertionConfig>) => void;
  updateApiSettings: (patch: Partial<ApiSettings>) => void;
  setQuickFilter: (filter: QuickFilterType) => void;
  setSelectedTag: (tag: string) => void;
  setActiveCaseId: (caseId: string | null) => void;
  setSettingsOpen: (open: boolean) => void;
  openConfirmDialog: (dialog: ConfirmDialogState) => void;
  closeConfirmDialog: () => void;
  dismissStorageWarning: () => void;

  // 跑测、自动打分、停止与重试 Actions
  startBatchEval: () => Promise<void>;
  retryAllFailedEval: () => Promise<void>;
  stopBatchEval: () => void;
  retrySingleVariant: (caseId: string, variant: VariantKey) => Promise<void>;
  retryJudgeOnly: (caseId: string, variant: VariantKey) => Promise<void>;

  // 人工校准分数、校准备注 & 恢复 AI 原分
  calibrateScore: (
    caseId: string,
    variant: VariantKey,
    dimension: ScoreDimension,
    newValue: number
  ) => void;
  updateCalibrationNote: (
    caseId: string,
    variant: VariantKey,
    note: string
  ) => void;
  resetSingleCaseCalibration: (caseId: string, variant: VariantKey) => void;

  // 一键导入自定义评测集（中止旧任务并清空旧跑测结果）
  importDataset: (datasetName: string, newCases: TestCase[]) => void;

  // 一键恢复内置 Demo 初始状态（中止所有在途请求）
  resetToDemo: () => void;
}

const DEFAULT_API_SETTINGS: ApiSettings = {
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  sessionOnlyKey: false,
  targetModel: 'gpt-4o-mini',
  judgeModel: 'gpt-4o-mini',
  concurrency: 3,
  timeoutSeconds: DEFAULT_TIMEOUT_SECONDS,
};

const INITIAL_BATCH_RUN: BatchRunState = {
  isRunning: false,
  wasStopped: false,
  totalTasks: 0,
  completedTasks: 0,
  failedTasks: 0,
};

const VALID_STATUSES = new Set<CaseVariantStatus>([
  'idle',
  'running',
  'judging',
  'cancelled',
  'success',
  'run_error',
  'judge_parse_error',
]);

function createIdleVariantResult(): VariantEvalResult {
  return {
    status: 'idle',
    output: '',
    latencyMs: null,
    promptTokens: null,
    completionTokens: null,
    totalTokens: null,
    score: null,
    originalScore: null,
    isCalibrated: false,
    calibrationNote: undefined,
    assertionResult: null,
    configHash: undefined,
    systemPromptSnapshot: undefined,
    modelUsed: undefined,
    errorMessage: undefined,
  };
}

function createEmptyRecordsMap(cases: TestCase[]): Record<string, CaseEvalRecord> {
  const map: Record<string, CaseEvalRecord> = {};
  for (const c of cases) {
    map[c.id] = {
      caseId: c.id,
      variantA: createIdleVariantResult(),
      variantB: createIdleVariantResult(),
    };
  }
  return map;
}

function isValidScoreObject(raw: unknown): raw is JudgeScore {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const s = raw as Record<string, unknown>;
  const isScoreNum = (v: unknown) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5;
  return (
    isScoreNum(s.accuracy) &&
    isScoreNum(s.format) &&
    isScoreNum(s.hallucination) &&
    typeof s.reason === 'string' &&
    s.reason.trim().length > 0
  );
}

function sanitizeAssertionConfig(
  raw: unknown,
  fallback: AssertionConfig
): AssertionConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...fallback };
  }
  const a = raw as Record<string, unknown>;
  const maxLen =
    typeof a.maxLength === 'number' && Number.isFinite(a.maxLength) && a.maxLength > 0
      ? Math.round(a.maxLength)
      : null;
  return {
    noMarkdownFence:
      typeof a.noMarkdownFence === 'boolean'
        ? a.noMarkdownFence
        : fallback.noMarkdownFence,
    validJson:
      typeof a.validJson === 'boolean' ? a.validJson : fallback.validJson,
    mustMatchRegex:
      typeof a.mustMatchRegex === 'string' ? a.mustMatchRegex : fallback.mustMatchRegex,
    mustNotMatchRegex:
      typeof a.mustNotMatchRegex === 'string'
        ? a.mustNotMatchRegex
        : fallback.mustNotMatchRegex,
    maxLength: maxLen,
  };
}

function hasGeneratedVariantOutput(v: Pick<VariantEvalResult, 'status' | 'latencyMs'>): boolean {
  return (
    v.status === 'success' ||
    v.status === 'judging' ||
    v.status === 'judge_parse_error' ||
    (v.status === 'cancelled' && v.latencyMs !== null)
  );
}

function sanitizePersistedVariant(
  raw: unknown,
  assertionConfig: AssertionConfig
): VariantEvalResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createIdleVariantResult();
  }
  const v = raw as Record<string, unknown>;
  const rawStatus =
    typeof v.status === 'string' && VALID_STATUSES.has(v.status as CaseVariantStatus)
      ? (v.status as CaseVariantStatus)
      : 'idle';

  const output = typeof v.output === 'string' ? v.output : '';
  const latencyMs =
    typeof v.latencyMs === 'number' && Number.isFinite(v.latencyMs) && v.latencyMs >= 0
      ? v.latencyMs
      : null;
  const promptTokens =
    typeof v.promptTokens === 'number' &&
    Number.isFinite(v.promptTokens) &&
    v.promptTokens >= 0
      ? v.promptTokens
      : null;
  const completionTokens =
    typeof v.completionTokens === 'number' &&
    Number.isFinite(v.completionTokens) &&
    v.completionTokens >= 0
      ? v.completionTokens
      : null;
  const totalTokens =
    typeof v.totalTokens === 'number' &&
    Number.isFinite(v.totalTokens) &&
    v.totalTokens >= 0
      ? v.totalTokens
      : null;
  const score = isValidScoreObject(v.score) ? { ...v.score } : null;
  const originalScore = isValidScoreObject(v.originalScore)
    ? { ...v.originalScore }
    : score
    ? { ...score }
    : null;
  const calibrationNote =
    typeof v.calibrationNote === 'string' && v.calibrationNote.length > 0
      ? v.calibrationNote
      : undefined;
  const isCalibrated = Boolean(v.isCalibrated && score);
  const configHash = typeof v.configHash === 'string' ? v.configHash : undefined;
  const systemPromptSnapshot =
    typeof v.systemPromptSnapshot === 'string' ? v.systemPromptSnapshot : undefined;
  const modelUsed = typeof v.modelUsed === 'string' ? v.modelUsed : undefined;
  const errorMessage =
    typeof v.errorMessage === 'string' ? v.errorMessage : undefined;

  if (rawStatus === 'running') {
    return {
      ...createIdleVariantResult(),
      status: 'cancelled',
      configHash,
      systemPromptSnapshot,
      modelUsed,
      errorMessage: '上次生成因页面刷新中断，可点击继续运行',
    };
  }

  if (rawStatus === 'judging') {
    return {
      status: 'cancelled',
      output,
      latencyMs,
      promptTokens,
      completionTokens,
      totalTokens,
      score: null,
      originalScore: null,
      isCalibrated: false,
      calibrationNote: undefined,
      assertionResult: evaluateAssertions(output, assertionConfig),
      configHash,
      systemPromptSnapshot,
      modelUsed,
      errorMessage: '上次裁判打分因页面刷新中断，模型输出已保留，可点击「重试打分」',
    };
  }

  const assertionResult = hasGeneratedVariantOutput({
    status: rawStatus,
    latencyMs,
  })
    ? evaluateAssertions(output, assertionConfig)
    : null;

  return {
    status: rawStatus,
    output,
    latencyMs,
    promptTokens,
    completionTokens,
    totalTokens,
    score,
    originalScore,
    isCalibrated,
    calibrationNote,
    assertionResult,
    configHash,
    systemPromptSnapshot,
    modelUsed,
    errorMessage,
  };
}

function sanitizePersistedCases(rawCases: unknown): TestCase[] | null {
  if (!Array.isArray(rawCases) || rawCases.length === 0) return null;
  const valid: TestCase[] = [];
  const seen = new Set<string>();
  for (const item of rawCases) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const input = typeof rec.input === 'string' ? rec.input.trim() : '';
    const expected =
      typeof rec.expected_output === 'string' ? rec.expected_output.trim() : '';
    if (!id || !input || !expected || seen.has(id)) return null;
    seen.add(id);
    const tag =
      typeof rec.tag === 'string' && rec.tag.trim().length > 0
        ? rec.tag.trim()
        : undefined;

    let variables: Record<string, string> | undefined = undefined;
    if (
      rec.variables &&
      typeof rec.variables === 'object' &&
      !Array.isArray(rec.variables)
    ) {
      const cleanVars: Record<string, string> = {};
      for (const [k, val] of Object.entries(rec.variables as Record<string, unknown>)) {
        if (typeof val === 'string') cleanVars[k] = val;
        else if (val !== null && val !== undefined) cleanVars[k] = String(val);
      }
      if (Object.keys(cleanVars).length > 0) {
        variables = cleanVars;
      }
    }

    valid.push({
      id,
      input,
      expected_output: expected,
      ...(tag ? { tag } : {}),
      ...(variables ? { variables } : {}),
    });
  }
  return valid;
}

function sanitizePromptConfig(raw: unknown, fallback: PromptConfig): PromptConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...fallback };
  }
  const p = raw as Record<string, unknown>;
  const name =
    typeof p.name === 'string' && p.name.trim().length > 0 ? p.name : fallback.name;
  const systemPrompt =
    typeof p.systemPrompt === 'string' ? p.systemPrompt : fallback.systemPrompt;
  const temperature =
    typeof p.temperature === 'number' && Number.isFinite(p.temperature)
      ? Math.max(0, Math.min(2, p.temperature))
      : fallback.temperature;
  const model = typeof p.model === 'string' ? p.model.trim() : fallback.model ?? '';
  return { name, systemPrompt, temperature, model };
}

function sanitizeApiSettings(raw: unknown): ApiSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_API_SETTINGS };
  }
  const a = raw as Record<string, unknown>;
  const sessionOnlyKey = Boolean(a.sessionOnlyKey);
  const persistedApiKey = typeof a.apiKey === 'string' ? a.apiKey.trim() : '';
  const effectiveApiKey = sessionOnlyKey ? readSessionApiKey() : persistedApiKey;
  const concurrency =
    typeof a.concurrency === 'number' && Number.isFinite(a.concurrency)
      ? Math.max(1, Math.min(10, Math.round(a.concurrency)))
      : DEFAULT_API_SETTINGS.concurrency;
  const timeoutSeconds =
    typeof a.timeoutSeconds === 'number' && Number.isFinite(a.timeoutSeconds)
      ? Math.max(
          MIN_TIMEOUT_SECONDS,
          Math.min(MAX_TIMEOUT_SECONDS, Math.round(a.timeoutSeconds))
        )
      : DEFAULT_API_SETTINGS.timeoutSeconds;

  return {
    baseUrl:
      typeof a.baseUrl === 'string' && a.baseUrl.trim().length > 0
        ? a.baseUrl.trim()
        : DEFAULT_API_SETTINGS.baseUrl,
    apiKey: effectiveApiKey,
    sessionOnlyKey,
    targetModel:
      typeof a.targetModel === 'string' && a.targetModel.trim().length > 0
        ? a.targetModel.trim()
        : DEFAULT_API_SETTINGS.targetModel,
    judgeModel: typeof a.judgeModel === 'string' ? a.judgeModel.trim() : '',
    concurrency,
    timeoutSeconds,
  };
}

function recomputeRecordsAssertions(
  records: Record<string, CaseEvalRecord>,
  assertionConfig: AssertionConfig
): Record<string, CaseEvalRecord> {
  const next: Record<string, CaseEvalRecord> = {};
  for (const [caseId, rec] of Object.entries(records)) {
    const updateSide = (v: VariantEvalResult): VariantEvalResult => {
      if (!hasGeneratedVariantOutput(v)) return v;
      return {
        ...v,
        assertionResult: evaluateAssertions(v.output, assertionConfig),
      };
    };
    next[caseId] = {
      ...rec,
      variantA: updateSide(rec.variantA),
      variantB: updateSide(rec.variantB),
    };
  }
  return next;
}

let activeBatchAbortController: AbortController | null = null;
let latestBatchRunId = 0;
const activeSingleAbortControllers = new Map<
  string,
  { controller: AbortController; token: symbol }
>();

function abortAllSingleControllers() {
  for (const entry of activeSingleAbortControllers.values()) {
    entry.controller.abort();
  }
  activeSingleAbortControllers.clear();
}

function abortAllInFlightControllers() {
  if (activeBatchAbortController) {
    activeBatchAbortController.abort();
    activeBatchAbortController = null;
  }
  abortAllSingleControllers();
}

let notifyStorageError: ((msg: string) => void) | null = null;
let notifyStorageHealthy: (() => void) | null = null;

const throttledLocal = createThrottledLocalStorage({
  throttleMs: 500,
  onWriteError: (msg) => notifyStorageError?.(msg),
  onWriteSuccess: () => notifyStorageHealthy?.(),
});

export const useEvalStore = create<EvalStoreState>()(
  persist(
    (set, get) => {
      notifyStorageError = (msg: string) => {
        if (get().storageWarning !== msg) {
          set({ storageWarning: msg });
        }
      };
      notifyStorageHealthy = () => {
        if (get().storageWarning !== null) {
          set({ storageWarning: null });
        }
      };

      const updateVariantRecord = (
        caseId: string,
        variant: VariantKey,
        expectedSessionId: number,
        expectedBatchRunId: number | null,
        updater: (prev: VariantEvalResult) => VariantEvalResult
      ): boolean => {
        let applied = false;
        set((state) => {
          if (state.datasetSessionId !== expectedSessionId) {
            return state;
          }
          if (expectedBatchRunId !== null && expectedBatchRunId !== latestBatchRunId) {
            return state;
          }
          if (!state.cases.some((c) => c.id === caseId)) {
            return state;
          }

          const existing = state.records[caseId] ?? {
            caseId,
            variantA: createIdleVariantResult(),
            variantB: createIdleVariantResult(),
          };
          const field = variant === 'A' ? 'variantA' : 'variantB';
          applied = true;
          return {
            records: {
              ...state.records,
              [caseId]: {
                ...existing,
                [field]: updater(existing[field]),
              },
            },
          };
        });
        return applied;
      };

      const buildRunnerCallbacks = (options: {
        expectedSessionId: number;
        batchRunId: number | null;
      }): EvalRunnerCallbacks => {
        const { expectedSessionId, batchRunId } = options;
        const trackBatchCounters = batchRunId !== null;

        const isBatchCurrent = () =>
          get().datasetSessionId === expectedSessionId &&
          (batchRunId === null || batchRunId === latestBatchRunId);

        return {
          onGenerateStart: (caseId, variant, meta) => {
            updateVariantRecord(
              caseId,
              variant,
              expectedSessionId,
              batchRunId,
              () => ({
                ...createIdleVariantResult(),
                status: 'running',
                configHash: meta.configHash,
                systemPromptSnapshot: meta.systemPromptSnapshot,
                modelUsed: meta.modelUsed,
              })
            );
          },
          onGenerateSuccessAndJudgeStart: (caseId, variant, payload) => {
            const {
              genOutput,
              assertionResult,
              configHash,
              systemPromptSnapshot,
              modelUsed,
            } = payload;
            updateVariantRecord(
              caseId,
              variant,
              expectedSessionId,
              batchRunId,
              () => ({
                status: 'judging',
                output: genOutput.content,
                latencyMs: genOutput.latencyMs,
                promptTokens: genOutput.promptTokens,
                completionTokens: genOutput.completionTokens,
                totalTokens: genOutput.totalTokens,
                score: null,
                originalScore: null,
                isCalibrated: false,
                calibrationNote: undefined,
                assertionResult,
                configHash,
                systemPromptSnapshot,
                modelUsed,
                errorMessage: undefined,
              })
            );
          },
          onGenerateError: (caseId, variant, errorMessage, isAborted) => {
            const applied = updateVariantRecord(
              caseId,
              variant,
              expectedSessionId,
              batchRunId,
              (prev) =>
                isAborted
                  ? {
                      ...createIdleVariantResult(),
                      status: 'cancelled',
                      configHash: prev.configHash,
                      systemPromptSnapshot: prev.systemPromptSnapshot,
                      modelUsed: prev.modelUsed,
                      errorMessage: '生成阶段已手动停止，可点击重试或补跑继续',
                    }
                  : {
                      ...createIdleVariantResult(),
                      status: 'run_error',
                      configHash: prev.configHash,
                      systemPromptSnapshot: prev.systemPromptSnapshot,
                      modelUsed: prev.modelUsed,
                      errorMessage,
                    }
            );
            if (applied && trackBatchCounters && !isAborted && isBatchCurrent()) {
              set((s) => ({
                batchRun: {
                  ...s.batchRun,
                  completedTasks: s.batchRun.completedTasks + 1,
                  failedTasks: s.batchRun.failedTasks + 1,
                },
              }));
            }
          },
          onJudgeOnlyStart: (caseId, variant, assertionResult) => {
            updateVariantRecord(
              caseId,
              variant,
              expectedSessionId,
              batchRunId,
              (prev) => ({
                ...prev,
                status: 'judging',
                score: null,
                originalScore: null,
                isCalibrated: false,
                calibrationNote: undefined,
                assertionResult,
                errorMessage: undefined,
              })
            );
          },
          onJudgeSuccess: (caseId, variant, score) => {
            const applied = updateVariantRecord(
              caseId,
              variant,
              expectedSessionId,
              batchRunId,
              (prev) => ({
                ...prev,
                status: 'success',
                score: { ...score },
                originalScore: { ...score },
                isCalibrated: false,
                calibrationNote: undefined,
                errorMessage: undefined,
              })
            );
            if (applied && trackBatchCounters && isBatchCurrent()) {
              set((s) => ({
                batchRun: {
                  ...s.batchRun,
                  completedTasks: s.batchRun.completedTasks + 1,
                },
              }));
            }
          },
          onJudgeError: (caseId, variant, errorMessage, isAborted) => {
            const applied = updateVariantRecord(
              caseId,
              variant,
              expectedSessionId,
              batchRunId,
              (prev) => ({
                ...prev,
                status: isAborted ? 'cancelled' : 'judge_parse_error',
                score: null,
                originalScore: null,
                isCalibrated: false,
                calibrationNote: undefined,
                errorMessage: isAborted
                  ? '打分阶段已手动停止，模型输出已保留，可点击「重试打分」继续'
                  : errorMessage,
              })
            );
            if (applied && trackBatchCounters && !isAborted && isBatchCurrent()) {
              set((s) => ({
                batchRun: {
                  ...s.batchRun,
                  completedTasks: s.batchRun.completedTasks + 1,
                  failedTasks: s.batchRun.failedTasks + 1,
                },
              }));
            }
          },
        };
      };

      const executeTaskQueue = async (tasks: EvalTaskItem[]) => {
        const {
          promptA,
          promptB,
          assertionConfig,
          apiSettings,
          datasetSessionId,
        } = get();
        if (tasks.length === 0) return;

        abortAllInFlightControllers();
        const controller = new AbortController();
        activeBatchAbortController = controller;
        const currentBatchRunId = ++latestBatchRunId;

        set({
          isDemoMode: false,
          batchRun: {
            isRunning: true,
            wasStopped: false,
            totalTasks: tasks.length,
            completedTasks: 0,
            failedTasks: 0,
          },
        });

        try {
          await runConcurrentBatchEval({
            tasks,
            promptA,
            promptB,
            assertionConfig,
            apiSettings,
            signal: controller.signal,
            shouldSkipTask: (task) => {
              const curState = get();
              if (curState.datasetSessionId !== datasetSessionId) return true;
              const vRec =
                curState.records[task.testCase.id]?.[
                  task.variant === 'A' ? 'variantA' : 'variantB'
                ];
              if (!vRec) return false;
              if (vRec.status === 'running' || vRec.status === 'judging') {
                return true;
              }
              if (vRec.status === 'success' && vRec.score !== null) {
                return true;
              }
              return false;
            },
            callbacks: buildRunnerCallbacks({
              expectedSessionId: datasetSessionId,
              batchRunId: currentBatchRunId,
            }),
          });
        } finally {
          if (
            currentBatchRunId === latestBatchRunId &&
            get().datasetSessionId === datasetSessionId
          ) {
            if (activeBatchAbortController === controller) {
              activeBatchAbortController = null;
            }
            set((s) => ({
              batchRun: {
                ...s.batchRun,
                isRunning: false,
                wasStopped: controller.signal.aborted,
              },
            }));
            throttledLocal.flush();
          }
        }
      };

      return {
        datasetName: DEMO_DATASET_NAME,
        datasetSessionId: 1,
        isDemoMode: true,
        cases: DEMO_TEST_CASES,

        promptA: { ...DEMO_PROMPT_A },
        promptB: { ...DEMO_PROMPT_B },

        assertionConfig: { ...DEMO_ASSERTION_CONFIG },

        records: createDemoEvalRecords(),

        apiSettings: { ...DEFAULT_API_SETTINGS },

        batchRun: { ...INITIAL_BATCH_RUN },

        storageWarning: null,

        quickFilter: 'all',
        selectedTag: 'ALL',
        activeCaseId: null,
        isSettingsOpen: false,
        confirmDialog: null,

        setPromptConfig: (variant, patch) =>
          set((state) =>
            variant === 'A'
              ? { promptA: { ...state.promptA, ...patch } }
              : { promptB: { ...state.promptB, ...patch } }
          ),

        setAssertionConfig: (patch) =>
          set((state) => {
            const nextConfig: AssertionConfig = {
              ...state.assertionConfig,
              ...patch,
            };
            // 前置规则断言为纯本地确定性计算，更新规则时毫秒级同步刷新已有输出的断言判定结果
            return {
              assertionConfig: nextConfig,
              records: recomputeRecordsAssertions(state.records, nextConfig),
            };
          }),

        updateApiSettings: (patch) => {
          set((state) => {
            const next: ApiSettings = { ...state.apiSettings, ...patch };
            if (next.sessionOnlyKey) {
              writeSessionApiKey(next.apiKey);
            } else {
              clearSessionApiKey();
            }
            return { apiSettings: next };
          });
          throttledLocal.flush();
        },

        setQuickFilter: (quickFilter) => set({ quickFilter }),

        setSelectedTag: (selectedTag) => set({ selectedTag }),

        setActiveCaseId: (activeCaseId) => set({ activeCaseId }),

        setSettingsOpen: (isSettingsOpen) => set({ isSettingsOpen }),

        openConfirmDialog: (confirmDialog) => set({ confirmDialog }),

        closeConfirmDialog: () => set({ confirmDialog: null }),

        dismissStorageWarning: () => set({ storageWarning: null }),

        startBatchEval: async () => {
          const { apiSettings, cases, batchRun } = get();
          if (batchRun.isRunning) return;

          if (!apiSettings.apiKey.trim()) {
            set({ isSettingsOpen: true });
            return;
          }

          if (cases.length === 0) return;

          abortAllInFlightControllers();

          set({
            records: createEmptyRecordsMap(cases),
            quickFilter: 'all',
          });

          const tasks: EvalTaskItem[] = [];
          for (const testCase of cases) {
            tasks.push({ testCase, variant: 'A', mode: 'full' });
            tasks.push({ testCase, variant: 'B', mode: 'full' });
          }

          await executeTaskQueue(tasks);
        },

        retryAllFailedEval: async () => {
          const { apiSettings, cases, records, batchRun } = get();
          if (batchRun.isRunning) return;

          if (!apiSettings.apiKey.trim()) {
            set({ isSettingsOpen: true });
            return;
          }

          abortAllSingleControllers();

          const tasks: EvalTaskItem[] = [];
          for (const testCase of cases) {
            const rec = records[testCase.id];
            for (const variant of ['A', 'B'] as const) {
              const vRec = rec?.[variant === 'A' ? 'variantA' : 'variantB'];
              if (!vRec || vRec.status === 'idle' || vRec.status === 'run_error') {
                tasks.push({ testCase, variant, mode: 'full' });
              } else if (vRec.status === 'cancelled') {
                if (vRec.latencyMs !== null) {
                  tasks.push({
                    testCase,
                    variant,
                    mode: 'judge_only',
                    existingOutput: vRec.output,
                    systemPromptSnapshot: vRec.systemPromptSnapshot,
                  });
                } else {
                  tasks.push({ testCase, variant, mode: 'full' });
                }
              } else if (
                vRec.status === 'judge_parse_error' ||
                (vRec.status === 'success' && vRec.score === null)
              ) {
                tasks.push({
                  testCase,
                  variant,
                  mode: 'judge_only',
                  existingOutput: vRec.output,
                  systemPromptSnapshot: vRec.systemPromptSnapshot,
                });
              }
            }
          }

          if (tasks.length === 0) return;
          await executeTaskQueue(tasks);
        },

        stopBatchEval: () => {
          abortAllInFlightControllers();
          set((s) => ({
            batchRun: {
              ...s.batchRun,
              isRunning: false,
              wasStopped: true,
            },
          }));
        },

        retrySingleVariant: async (caseId, variant) => {
          const {
            apiSettings,
            assertionConfig,
            cases,
            promptA,
            promptB,
            records,
            batchRun,
            datasetSessionId,
          } = get();

          if (batchRun.isRunning) return;

          if (!apiSettings.apiKey.trim()) {
            set({ isSettingsOpen: true });
            return;
          }

          const testCase = cases.find((c) => c.id === caseId);
          if (!testCase) return;

          const taskKey = `${caseId}:${variant}`;
          const existingVariant =
            records[caseId]?.[variant === 'A' ? 'variantA' : 'variantB'];
          if (
            activeSingleAbortControllers.has(taskKey) ||
            existingVariant?.status === 'running' ||
            existingVariant?.status === 'judging'
          ) {
            return;
          }

          const controller = new AbortController();
          const token = Symbol(taskKey);
          activeSingleAbortControllers.set(taskKey, { controller, token });

          set((s) => ({
            isDemoMode: false,
            batchRun: s.batchRun.wasStopped
              ? { ...s.batchRun, wasStopped: false }
              : s.batchRun,
          }));

          const promptConfig = variant === 'A' ? promptA : promptB;
          try {
            await executeSingleVariantTask({
              testCase,
              variant,
              promptConfig,
              assertionConfig,
              apiSettings,
              signal: controller.signal,
              callbacks: buildRunnerCallbacks({
                expectedSessionId: datasetSessionId,
                batchRunId: null,
              }),
            });
          } finally {
            if (activeSingleAbortControllers.get(taskKey)?.token === token) {
              activeSingleAbortControllers.delete(taskKey);
            }
            throttledLocal.flush();
          }
        },

        retryJudgeOnly: async (caseId, variant) => {
          const {
            apiSettings,
            assertionConfig,
            cases,
            promptA,
            promptB,
            records,
            batchRun,
            datasetSessionId,
          } = get();

          if (batchRun.isRunning) return;

          if (!apiSettings.apiKey.trim()) {
            set({ isSettingsOpen: true });
            return;
          }

          const testCase = cases.find((c) => c.id === caseId);
          if (!testCase) return;

          const taskKey = `${caseId}:${variant}`;
          const existingVariant =
            records[caseId]?.[variant === 'A' ? 'variantA' : 'variantB'];
          if (!existingVariant) return;
          if (
            activeSingleAbortControllers.has(taskKey) ||
            existingVariant.status === 'running' ||
            existingVariant.status === 'judging'
          ) {
            return;
          }

          const controller = new AbortController();
          const token = Symbol(taskKey);
          activeSingleAbortControllers.set(taskKey, { controller, token });

          set((s) => ({
            isDemoMode: false,
            batchRun: s.batchRun.wasStopped
              ? { ...s.batchRun, wasStopped: false }
              : s.batchRun,
          }));

          const promptConfig = variant === 'A' ? promptA : promptB;
          try {
            await executeJudgeOnlyTask({
              testCase,
              variant,
              actualOutput: existingVariant.output,
              promptConfig,
              systemPromptSnapshot: existingVariant.systemPromptSnapshot,
              assertionConfig,
              apiSettings,
              signal: controller.signal,
              callbacks: buildRunnerCallbacks({
                expectedSessionId: datasetSessionId,
                batchRunId: null,
              }),
            });
          } finally {
            if (activeSingleAbortControllers.get(taskKey)?.token === token) {
              activeSingleAbortControllers.delete(taskKey);
            }
            throttledLocal.flush();
          }
        },

        calibrateScore: (caseId, variant, dimension, newValue) =>
          set((state) => {
            const clamped = Math.max(1, Math.min(5, Math.round(newValue)));
            const existingRecord = state.records[caseId];
            if (!existingRecord) return state;

            const variantField = variant === 'A' ? 'variantA' : 'variantB';
            const targetVariant = existingRecord[variantField];
            if (!targetVariant.score) return state;

            const preservedOriginal = targetVariant.originalScore ?? {
              ...targetVariant.score,
            };

            const updatedScore = {
              ...targetVariant.score,
              [dimension]: clamped,
            };

            return {
              records: {
                ...state.records,
                [caseId]: {
                  ...existingRecord,
                  [variantField]: {
                    ...targetVariant,
                    score: updatedScore,
                    originalScore: preservedOriginal,
                    isCalibrated: true,
                  },
                },
              },
            };
          }),

        updateCalibrationNote: (caseId, variant, note) =>
          set((state) => {
            const existingRecord = state.records[caseId];
            if (!existingRecord) return state;

            const variantField = variant === 'A' ? 'variantA' : 'variantB';
            const targetVariant = existingRecord[variantField];
            if (!targetVariant.score) return state;

            const preservedOriginal = targetVariant.originalScore ?? {
              ...targetVariant.score,
            };

            const hasScoreDiff =
              targetVariant.score.accuracy !== preservedOriginal.accuracy ||
              targetVariant.score.format !== preservedOriginal.format ||
              targetVariant.score.hallucination !== preservedOriginal.hallucination;

            return {
              records: {
                ...state.records,
                [caseId]: {
                  ...existingRecord,
                  [variantField]: {
                    ...targetVariant,
                    originalScore: preservedOriginal,
                    calibrationNote: note,
                    isCalibrated: hasScoreDiff || note.trim().length > 0,
                  },
                },
              },
            };
          }),

        resetSingleCaseCalibration: (caseId, variant) =>
          set((state) => {
            const existingRecord = state.records[caseId];
            if (!existingRecord) return state;

            const variantField = variant === 'A' ? 'variantA' : 'variantB';
            const targetVariant = existingRecord[variantField];
            if (!targetVariant.originalScore) return state;

            return {
              records: {
                ...state.records,
                [caseId]: {
                  ...existingRecord,
                  [variantField]: {
                    ...targetVariant,
                    score: { ...targetVariant.originalScore },
                    calibrationNote: undefined,
                    isCalibrated: false,
                  },
                },
              },
            };
          }),

        importDataset: (datasetName, newCases) => {
          latestBatchRunId += 1;
          abortAllInFlightControllers();
          set((s) => ({
            datasetName,
            datasetSessionId: s.datasetSessionId + 1,
            isDemoMode: false,
            cases: newCases,
            records: createEmptyRecordsMap(newCases),
            batchRun: { ...INITIAL_BATCH_RUN },
            quickFilter: 'all',
            selectedTag: 'ALL',
            activeCaseId: null,
          }));
          throttledLocal.flush();
        },

        resetToDemo: () => {
          latestBatchRunId += 1;
          abortAllInFlightControllers();
          set((s) => ({
            datasetName: DEMO_DATASET_NAME,
            datasetSessionId: s.datasetSessionId + 1,
            isDemoMode: true,
            cases: DEMO_TEST_CASES,
            promptA: { ...DEMO_PROMPT_A },
            promptB: { ...DEMO_PROMPT_B },
            assertionConfig: { ...DEMO_ASSERTION_CONFIG },
            records: createDemoEvalRecords(),
            batchRun: { ...INITIAL_BATCH_RUN },
            quickFilter: 'all',
            selectedTag: 'ALL',
            activeCaseId: null,
          }));
          throttledLocal.flush();
        },
      };
    },
    {
      name: 'mini-eval-studio-storage-v1',
      version: 3,
      storage: createJSONStorage(() => throttledLocal.storage),
      partialize: (state) => ({
        datasetName: state.datasetName,
        isDemoMode: state.isDemoMode,
        cases: state.cases,
        promptA: state.promptA,
        promptB: state.promptB,
        assertionConfig: state.assertionConfig,
        records: state.records,
        apiSettings: state.apiSettings.sessionOnlyKey
          ? { ...state.apiSettings, apiKey: '' }
          : state.apiSettings,
      }),
      migrate: (persistedState, version) => {
        if (
          !persistedState ||
          typeof persistedState !== 'object' ||
          Array.isArray(persistedState)
        ) {
          return persistedState as EvalStoreState;
        }
        const p = persistedState as Record<string, unknown>;
        if (version < 3 && p.isDemoMode !== false) {
          // 从旧版本升级且处于默认 Demo 模式时，自动补齐含 systemPromptSnapshot 的完整内置 Demo，保留用户已配好的 API 设置
          return {
            datasetName: DEMO_DATASET_NAME,
            isDemoMode: true,
            cases: DEMO_TEST_CASES,
            promptA: { ...DEMO_PROMPT_A },
            promptB: { ...DEMO_PROMPT_B },
            assertionConfig: { ...DEMO_ASSERTION_CONFIG },
            records: createDemoEvalRecords(),
            apiSettings: p.apiSettings,
          };
        }
        return persistedState;
      },
      merge: (persistedState, currentState) => {
        if (
          !persistedState ||
          typeof persistedState !== 'object' ||
          Array.isArray(persistedState)
        ) {
          return currentState;
        }

        const p = persistedState as Record<string, unknown>;
        const validCases = sanitizePersistedCases(p.cases);
        if (!validCases) {
          return {
            ...currentState,
            apiSettings: sanitizeApiSettings(p.apiSettings),
          };
        }

        const isDemo =
          typeof p.isDemoMode === 'boolean' ? p.isDemoMode : currentState.isDemoMode;
        const assertionConfig = sanitizeAssertionConfig(
          p.assertionConfig,
          isDemo ? DEMO_ASSERTION_CONFIG : DEFAULT_ASSERTION_CONFIG
        );

        const rawRecords =
          p.records && typeof p.records === 'object' && !Array.isArray(p.records)
            ? (p.records as Record<string, unknown>)
            : {};

        const cleanRecords: Record<string, CaseEvalRecord> = {};
        for (const c of validCases) {
          const recObj = rawRecords[c.id];
          if (recObj && typeof recObj === 'object' && !Array.isArray(recObj)) {
            const r = recObj as Record<string, unknown>;
            cleanRecords[c.id] = {
              caseId: c.id,
              variantA: sanitizePersistedVariant(r.variantA, assertionConfig),
              variantB: sanitizePersistedVariant(r.variantB, assertionConfig),
            };
          } else {
            cleanRecords[c.id] = {
              caseId: c.id,
              variantA: createIdleVariantResult(),
              variantB: createIdleVariantResult(),
            };
          }
        }

        return {
          ...currentState,
          datasetName:
            typeof p.datasetName === 'string' && p.datasetName.trim().length > 0
              ? p.datasetName.trim()
              : currentState.datasetName,
          isDemoMode: isDemo,
          cases: validCases,
          promptA: sanitizePromptConfig(p.promptA, DEMO_PROMPT_A),
          promptB: sanitizePromptConfig(p.promptB, DEMO_PROMPT_B),
          assertionConfig,
          records: cleanRecords,
          apiSettings: sanitizeApiSettings(p.apiSettings),
        };
      },
    }
  )
);
