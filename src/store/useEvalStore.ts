import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  createDemoEvalRecords,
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
  ApiSettings,
  BatchRunState,
  CaseEvalRecord,
  PromptConfig,
  QuickFilterType,
  ScoreDimension,
  TestCase,
  VariantEvalResult,
  VariantKey,
} from '../types/eval';

interface EvalStoreState {
  // 数据集与 Demo 标识
  datasetName: string;
  isDemoMode: boolean;
  cases: TestCase[];

  // 双版本 Prompt 配置
  promptA: PromptConfig;
  promptB: PromptConfig;

  // 跑测结果与打分记录（按 caseId 索引，持久化至 localStorage）
  records: Record<string, CaseEvalRecord>;

  // API 设置（仅持久化于浏览器 localStorage）
  apiSettings: ApiSettings;

  // 批量并发跑测运行时状态（不持久化）
  batchRun: BatchRunState;

  // 筛选与 UI 交互状态
  quickFilter: QuickFilterType;
  selectedTag: string;
  activeCaseId: string | null;
  isSettingsOpen: boolean;

  // 基础配置与 UI Actions
  setPromptConfig: (variant: VariantKey, patch: Partial<PromptConfig>) => void;
  updateApiSettings: (patch: Partial<ApiSettings>) => void;
  setQuickFilter: (filter: QuickFilterType) => void;
  setSelectedTag: (tag: string) => void;
  setActiveCaseId: (caseId: string | null) => void;
  setSettingsOpen: (open: boolean) => void;

  // 跑测、自动打分、停止与重试 Actions（Step 3 & Step 4）
  startBatchEval: () => Promise<void>;
  retryAllFailedEval: () => Promise<void>;
  stopBatchEval: () => void;
  retrySingleVariant: (caseId: string, variant: VariantKey) => Promise<void>;
  retryJudgeOnly: (caseId: string, variant: VariantKey) => Promise<void>;

  // 人工校准分数 & 恢复 AI 原分
  calibrateScore: (
    caseId: string,
    variant: VariantKey,
    dimension: ScoreDimension,
    newValue: number
  ) => void;
  resetSingleCaseCalibration: (caseId: string, variant: VariantKey) => void;

  // 一键导入自定义评测集（清空旧跑测结果）
  importDataset: (datasetName: string, newCases: TestCase[]) => void;

  // 一键恢复内置 Demo 初始状态
  resetToDemo: () => void;
}

const DEFAULT_API_SETTINGS: ApiSettings = {
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  targetModel: 'gpt-4o-mini',
  judgeModel: 'gpt-4o-mini',
  concurrency: 3,
};

const INITIAL_BATCH_RUN: BatchRunState = {
  isRunning: false,
  wasStopped: false,
  totalTasks: 0,
  completedTasks: 0,
  failedTasks: 0,
};

function createIdleVariantResult(): VariantEvalResult {
  return {
    status: 'idle',
    output: '',
    latencyMs: null,
    totalTokens: null,
    score: null,
    originalScore: null,
    isCalibrated: false,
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

let activeBatchAbortController: AbortController | null = null;

export const useEvalStore = create<EvalStoreState>()(
  persist(
    (set, get) => {
      const updateVariantRecord = (
        caseId: string,
        variant: VariantKey,
        updater: (prev: VariantEvalResult) => VariantEvalResult
      ) => {
        set((state) => {
          const existing = state.records[caseId] ?? {
            caseId,
            variantA: createIdleVariantResult(),
            variantB: createIdleVariantResult(),
          };
          const field = variant === 'A' ? 'variantA' : 'variantB';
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
      };

      const buildRunnerCallbacks = (trackBatchCounters: boolean): EvalRunnerCallbacks => ({
        onGenerateStart: (caseId, variant) => {
          updateVariantRecord(caseId, variant, () => ({
            ...createIdleVariantResult(),
            status: 'running',
          }));
        },
        onGenerateSuccessAndJudgeStart: (caseId, variant, genOutput) => {
          updateVariantRecord(caseId, variant, () => ({
            status: 'judging',
            output: genOutput.content,
            latencyMs: genOutput.latencyMs,
            totalTokens: genOutput.totalTokens,
            score: null,
            originalScore: null,
            isCalibrated: false,
            errorMessage: undefined,
          }));
        },
        onGenerateError: (caseId, variant, errorMessage, isAborted) => {
          updateVariantRecord(caseId, variant, () => ({
            status: 'run_error',
            output: '',
            latencyMs: null,
            totalTokens: null,
            score: null,
            originalScore: null,
            isCalibrated: false,
            errorMessage: isAborted
              ? '评测已手动停止，可点击重试继续执行'
              : errorMessage,
          }));
          if (trackBatchCounters && !isAborted) {
            set((s) => ({
              batchRun: {
                ...s.batchRun,
                completedTasks: s.batchRun.completedTasks + 1,
                failedTasks: s.batchRun.failedTasks + 1,
              },
            }));
          }
        },
        onJudgeOnlyStart: (caseId, variant) => {
          updateVariantRecord(caseId, variant, (prev) => ({
            ...prev,
            status: 'judging',
            score: null,
            originalScore: null,
            isCalibrated: false,
            errorMessage: undefined,
          }));
        },
        onJudgeSuccess: (caseId, variant, score) => {
          updateVariantRecord(caseId, variant, (prev) => ({
            ...prev,
            status: 'success',
            score: { ...score },
            originalScore: { ...score },
            isCalibrated: false,
            errorMessage: undefined,
          }));
          if (trackBatchCounters) {
            set((s) => ({
              batchRun: {
                ...s.batchRun,
                completedTasks: s.batchRun.completedTasks + 1,
              },
            }));
          }
        },
        onJudgeError: (caseId, variant, errorMessage, isAborted) => {
          // 保留已生成的 output、latencyMs 与 totalTokens，仅标记打分状态为 judge_parse_error
          updateVariantRecord(caseId, variant, (prev) => ({
            ...prev,
            status: 'judge_parse_error',
            score: null,
            originalScore: null,
            isCalibrated: false,
            errorMessage: isAborted
              ? '打分阶段已手动停止，可点击「重试打分」继续（无需重跑生成）'
              : errorMessage,
          }));
          if (trackBatchCounters && !isAborted) {
            set((s) => ({
              batchRun: {
                ...s.batchRun,
                completedTasks: s.batchRun.completedTasks + 1,
                failedTasks: s.batchRun.failedTasks + 1,
              },
            }));
          }
        },
      });

      const executeTaskQueue = async (tasks: EvalTaskItem[]) => {
        const { promptA, promptB, apiSettings } = get();
        if (tasks.length === 0) return;

        activeBatchAbortController?.abort();
        const controller = new AbortController();
        activeBatchAbortController = controller;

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
            apiSettings,
            signal: controller.signal,
            callbacks: buildRunnerCallbacks(true),
          });
        } finally {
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
        }
      };

      return {
        datasetName: DEMO_DATASET_NAME,
        isDemoMode: true,
        cases: DEMO_TEST_CASES,

        promptA: { ...DEMO_PROMPT_A },
        promptB: { ...DEMO_PROMPT_B },

        records: createDemoEvalRecords(),

        apiSettings: { ...DEFAULT_API_SETTINGS },

        batchRun: { ...INITIAL_BATCH_RUN },

        quickFilter: 'all',
        selectedTag: 'ALL',
        activeCaseId: null,
        isSettingsOpen: false,

        setPromptConfig: (variant, patch) =>
          set((state) =>
            variant === 'A'
              ? { promptA: { ...state.promptA, ...patch } }
              : { promptB: { ...state.promptB, ...patch } }
          ),

        updateApiSettings: (patch) =>
          set((state) => ({
            apiSettings: { ...state.apiSettings, ...patch },
          })),

        setQuickFilter: (quickFilter) => set({ quickFilter }),

        setSelectedTag: (selectedTag) => set({ selectedTag }),

        setActiveCaseId: (activeCaseId) => set({ activeCaseId }),

        setSettingsOpen: (isSettingsOpen) => set({ isSettingsOpen }),

        startBatchEval: async () => {
          const { apiSettings, cases, batchRun } = get();
          if (batchRun.isRunning) return;

          // 未填 API Key 时自动弹出 API 设置弹窗
          if (!apiSettings.apiKey.trim()) {
            set({ isSettingsOpen: true });
            return;
          }

          if (cases.length === 0) return;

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

          const tasks: EvalTaskItem[] = [];
          for (const testCase of cases) {
            const rec = records[testCase.id];
            for (const variant of ['A', 'B'] as const) {
              const vRec = rec?.[variant === 'A' ? 'variantA' : 'variantB'];
              if (!vRec || vRec.status === 'idle' || vRec.status === 'run_error') {
                tasks.push({ testCase, variant, mode: 'full' });
              } else if (
                vRec.status === 'judge_parse_error' ||
                (vRec.status === 'success' && vRec.score === null)
              ) {
                tasks.push({
                  testCase,
                  variant,
                  mode: 'judge_only',
                  existingOutput: vRec.output,
                });
              }
            }
          }

          if (tasks.length === 0) return;
          await executeTaskQueue(tasks);
        },

        stopBatchEval: () => {
          if (activeBatchAbortController) {
            activeBatchAbortController.abort();
            activeBatchAbortController = null;
          }
          set((s) => ({
            batchRun: {
              ...s.batchRun,
              isRunning: false,
              wasStopped: true,
            },
          }));
        },

        retrySingleVariant: async (caseId, variant) => {
          const { apiSettings, cases, promptA, promptB, records } = get();
          if (!apiSettings.apiKey.trim()) {
            set({ isSettingsOpen: true });
            return;
          }

          const testCase = cases.find((c) => c.id === caseId);
          if (!testCase) return;

          const existingVariant =
            records[caseId]?.[variant === 'A' ? 'variantA' : 'variantB'];
          if (
            existingVariant?.status === 'running' ||
            existingVariant?.status === 'judging'
          ) {
            return;
          }

          set({ isDemoMode: false });

          const promptConfig = variant === 'A' ? promptA : promptB;
          await executeSingleVariantTask({
            testCase,
            variant,
            promptConfig,
            apiSettings,
            callbacks: buildRunnerCallbacks(false),
          });
        },

        retryJudgeOnly: async (caseId, variant) => {
          const { apiSettings, cases, promptA, promptB, records } = get();
          if (!apiSettings.apiKey.trim()) {
            set({ isSettingsOpen: true });
            return;
          }

          const testCase = cases.find((c) => c.id === caseId);
          if (!testCase) return;

          const existingVariant =
            records[caseId]?.[variant === 'A' ? 'variantA' : 'variantB'];
          if (!existingVariant) return;
          if (
            existingVariant.status === 'running' ||
            existingVariant.status === 'judging'
          ) {
            return;
          }

          set({ isDemoMode: false });

          const promptConfig = variant === 'A' ? promptA : promptB;
          await executeJudgeOnlyTask({
            testCase,
            variant,
            actualOutput: existingVariant.output,
            promptConfig,
            apiSettings,
            callbacks: buildRunnerCallbacks(false),
          });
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
                    isCalibrated: false,
                  },
                },
              },
            };
          }),

        importDataset: (datasetName, newCases) => {
          if (activeBatchAbortController) {
            activeBatchAbortController.abort();
            activeBatchAbortController = null;
          }
          set({
            datasetName,
            isDemoMode: false,
            cases: newCases,
            records: createEmptyRecordsMap(newCases),
            batchRun: { ...INITIAL_BATCH_RUN },
            quickFilter: 'all',
            selectedTag: 'ALL',
            activeCaseId: null,
          });
        },

        resetToDemo: () => {
          if (activeBatchAbortController) {
            activeBatchAbortController.abort();
            activeBatchAbortController = null;
          }
          set({
            datasetName: DEMO_DATASET_NAME,
            isDemoMode: true,
            cases: DEMO_TEST_CASES,
            promptA: { ...DEMO_PROMPT_A },
            promptB: { ...DEMO_PROMPT_B },
            records: createDemoEvalRecords(),
            batchRun: { ...INITIAL_BATCH_RUN },
            quickFilter: 'all',
            selectedTag: 'ALL',
            activeCaseId: null,
          });
        },
      };
    },
    {
      name: 'mini-eval-studio-storage-v1',
      partialize: (state) => ({
        datasetName: state.datasetName,
        isDemoMode: state.isDemoMode,
        cases: state.cases,
        promptA: state.promptA,
        promptB: state.promptB,
        records: state.records,
        apiSettings: state.apiSettings,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        const currentRecords = state.records;
        let mutated = false;
        const nextRecords: Record<string, CaseEvalRecord> = { ...currentRecords };

        for (const [id, rec] of Object.entries(currentRecords)) {
          let nextA = rec.variantA;
          let nextB = rec.variantB;
          if (nextA.status === 'running') {
            mutated = true;
            nextA = {
              ...nextA,
              status: 'run_error',
              errorMessage: '上次生成因页面刷新中断，请点击重试',
            };
          } else if (nextA.status === 'judging') {
            mutated = true;
            nextA = {
              ...nextA,
              status: 'judge_parse_error',
              errorMessage: '上次裁判打分因页面刷新中断，请点击「重试打分」',
            };
          }

          if (nextB.status === 'running') {
            mutated = true;
            nextB = {
              ...nextB,
              status: 'run_error',
              errorMessage: '上次生成因页面刷新中断，请点击重试',
            };
          } else if (nextB.status === 'judging') {
            mutated = true;
            nextB = {
              ...nextB,
              status: 'judge_parse_error',
              errorMessage: '上次裁判打分因页面刷新中断，请点击「重试打分」',
            };
          }

          if (nextA !== rec.variantA || nextB !== rec.variantB) {
            nextRecords[id] = { ...rec, variantA: nextA, variantB: nextB };
          }
        }

        if (mutated) {
          useEvalStore.setState({ records: nextRecords });
        }
      },
    }
  )
);
