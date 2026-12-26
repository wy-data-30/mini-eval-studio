import {
  ApiSettings,
  JudgeScore,
  PromptConfig,
  TestCase,
  VariantKey,
} from '../types/eval';
import { isJudgeAbortError, judgeModelOutput } from './judgeService';
import {
  callChatCompletion,
  ChatCompletionOutput,
  UserAbortError,
} from './llmClient';

export interface EvalTaskItem {
  testCase: TestCase;
  variant: VariantKey;
  mode?: 'full' | 'judge_only';
  existingOutput?: string;
}

export interface EvalRunnerCallbacks {
  onGenerateStart: (caseId: string, variant: VariantKey) => void;
  onGenerateSuccessAndJudgeStart: (
    caseId: string,
    variant: VariantKey,
    genOutput: ChatCompletionOutput
  ) => void;
  onGenerateError: (
    caseId: string,
    variant: VariantKey,
    errorMessage: string,
    isAborted: boolean
  ) => void;
  onJudgeOnlyStart?: (caseId: string, variant: VariantKey) => void;
  onJudgeSuccess: (
    caseId: string,
    variant: VariantKey,
    score: JudgeScore
  ) => void;
  onJudgeError: (
    caseId: string,
    variant: VariantKey,
    errorMessage: string,
    isAborted: boolean
  ) => void;
}

/**
 * 单独执行「裁判打分」步骤（基于已生成的模型输出，无需重新调用被测模型生成）
 */
export async function executeJudgeOnlyTask(options: {
  testCase: TestCase;
  variant: VariantKey;
  actualOutput: string;
  promptConfig: PromptConfig;
  apiSettings: ApiSettings;
  signal?: AbortSignal;
  callbacks: Pick<
    EvalRunnerCallbacks,
    'onJudgeOnlyStart' | 'onJudgeSuccess' | 'onJudgeError'
  >;
}): Promise<void> {
  const {
    testCase,
    variant,
    actualOutput,
    promptConfig,
    apiSettings,
    signal,
    callbacks,
  } = options;

  if (signal?.aborted) return;

  callbacks.onJudgeOnlyStart?.(testCase.id, variant);

  try {
    const score = await judgeModelOutput({
      testCase,
      testedPrompt: promptConfig,
      actualOutput,
      apiSettings,
      signal,
    });
    callbacks.onJudgeSuccess(testCase.id, variant, score);
  } catch (err) {
    const isAborted = isJudgeAbortError(err, signal);
    const message =
      err instanceof Error ? err.message : '裁判解析失败：调用裁判模型时发生未知异常';
    callbacks.onJudgeError(testCase.id, variant, message, isAborted);
  }
}

/**
 * 执行单条（指定用例 + 指定版本 A 或 B）的完整「生成 → 裁判自动打分」流水线
 */
export async function executeSingleVariantTask(options: {
  testCase: TestCase;
  variant: VariantKey;
  promptConfig: PromptConfig;
  apiSettings: ApiSettings;
  signal?: AbortSignal;
  callbacks: EvalRunnerCallbacks;
}): Promise<void> {
  const { testCase, variant, promptConfig, apiSettings, signal, callbacks } =
    options;

  if (signal?.aborted) {
    return;
  }

  // 阶段一：调用被测模型生成输出
  callbacks.onGenerateStart(testCase.id, variant);

  let generated: ChatCompletionOutput;
  try {
    generated = await callChatCompletion({
      baseUrl: apiSettings.baseUrl,
      apiKey: apiSettings.apiKey,
      model: apiSettings.targetModel,
      systemPrompt: promptConfig.systemPrompt,
      userInput: testCase.input,
      temperature: promptConfig.temperature,
      signal,
    });
  } catch (err) {
    const isAborted = err instanceof UserAbortError || Boolean(signal?.aborted);
    const message =
      err instanceof Error ? err.message : '请求执行失败，请稍后重试。';
    callbacks.onGenerateError(testCase.id, variant, message, isAborted);
    return;
  }

  // 生成成功，立刻保存输出并进入「裁判打分中」状态
  callbacks.onGenerateSuccessAndJudgeStart(testCase.id, variant, generated);

  if (signal?.aborted) {
    callbacks.onJudgeError(
      testCase.id,
      variant,
      '评测在打分前已手动停止，可点击「重试打分」继续',
      true
    );
    return;
  }

  // 阶段二：调用裁判模型进行 LLM-as-a-Judge 自动打分
  try {
    const score = await judgeModelOutput({
      testCase,
      testedPrompt: promptConfig,
      actualOutput: generated.content,
      apiSettings,
      signal,
    });
    callbacks.onJudgeSuccess(testCase.id, variant, score);
  } catch (err) {
    const isAborted = isJudgeAbortError(err, signal);
    const message =
      err instanceof Error ? err.message : '裁判解析失败：调用裁判模型时发生未知异常';
    callbacks.onJudgeError(testCase.id, variant, message, isAborted);
  }
}

/**
 * 按可控并发数（默认 3）并发调度所有评测任务（支持完整「生成→打分」或「仅重试打分」），支持 AbortController 中止
 */
export async function runConcurrentBatchEval(options: {
  tasks: EvalTaskItem[];
  promptA: PromptConfig;
  promptB: PromptConfig;
  apiSettings: ApiSettings;
  signal: AbortSignal;
  callbacks: EvalRunnerCallbacks;
}): Promise<{ aborted: boolean }> {
  const { tasks, promptA, promptB, apiSettings, signal, callbacks } = options;

  const concurrency = Math.max(1, Math.min(10, apiSettings.concurrency || 3));
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (!signal.aborted) {
      const currentIndex = nextIndex;
      if (currentIndex >= tasks.length) {
        return;
      }
      nextIndex += 1;

      const task = tasks[currentIndex];
      const promptConfig = task.variant === 'A' ? promptA : promptB;

      if (task.mode === 'judge_only') {
        await executeJudgeOnlyTask({
          testCase: task.testCase,
          variant: task.variant,
          actualOutput: task.existingOutput ?? '',
          promptConfig,
          apiSettings,
          signal,
          callbacks,
        });
      } else {
        await executeSingleVariantTask({
          testCase: task.testCase,
          variant: task.variant,
          promptConfig,
          apiSettings,
          signal,
          callbacks,
        });
      }
    }
  }

  const workerCount = Math.min(concurrency, tasks.length);
  const workers = Array.from({ length: workerCount }, () => worker());
  await Promise.all(workers);

  return { aborted: signal.aborted };
}
