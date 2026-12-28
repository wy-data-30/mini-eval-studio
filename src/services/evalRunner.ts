import {
  ApiSettings,
  AssertionConfig,
  AssertionResult,
  JudgeScore,
  PromptConfig,
  TestCase,
  VariantKey,
} from '../types/eval';
import {
  computeVariantConfigHash,
  evaluateAssertions,
  getEffectiveVariantModel,
  interpolatePromptTemplate,
} from '../utils/assertions';
import { isJudgeAbortError, judgeModelOutput } from './judgeService';
import {
  callChatCompletion,
  ChatCompletionOutput,
  getEffectiveTimeoutMs,
  UserAbortError,
} from './llmClient';

export interface EvalTaskItem {
  testCase: TestCase;
  variant: VariantKey;
  mode?: 'full' | 'judge_only';
  existingOutput?: string;
  systemPromptSnapshot?: string;
}

export interface GeneratedPayloadMeta {
  genOutput: ChatCompletionOutput;
  assertionResult: AssertionResult;
  configHash: string;
  systemPromptSnapshot: string;
  modelUsed: string;
}

export interface EvalRunnerCallbacks {
  onGenerateStart: (
    caseId: string,
    variant: VariantKey,
    meta: { configHash: string; modelUsed: string; systemPromptSnapshot: string }
  ) => void;
  onGenerateSuccessAndJudgeStart: (
    caseId: string,
    variant: VariantKey,
    payload: GeneratedPayloadMeta
  ) => void;
  onGenerateError: (
    caseId: string,
    variant: VariantKey,
    errorMessage: string,
    isAborted: boolean
  ) => void;
  onJudgeOnlyStart?: (
    caseId: string,
    variant: VariantKey,
    assertionResult: AssertionResult
  ) => void;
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
 * 单独执行「前置规则断言更新 + 裁判打分」步骤（基于已生成的模型输出，无需重新调用被测模型生成）
 */
export async function executeJudgeOnlyTask(options: {
  testCase: TestCase;
  variant: VariantKey;
  actualOutput: string;
  promptConfig: PromptConfig;
  systemPromptSnapshot?: string;
  assertionConfig: AssertionConfig;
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
    systemPromptSnapshot,
    assertionConfig,
    apiSettings,
    signal,
    callbacks,
  } = options;

  if (signal?.aborted) return;

  const assertionResult = evaluateAssertions(actualOutput, assertionConfig);
  callbacks.onJudgeOnlyStart?.(testCase.id, variant, assertionResult);

  try {
    const score = await judgeModelOutput({
      testCase,
      testedPrompt: promptConfig,
      systemPromptSnapshot,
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
 * 执行单条（指定用例 + 指定版本 A 或 B）的完整「变量插值生成 → 毫秒级规则断言 → 裁判自动打分」流水线
 */
export async function executeSingleVariantTask(options: {
  testCase: TestCase;
  variant: VariantKey;
  promptConfig: PromptConfig;
  assertionConfig: AssertionConfig;
  apiSettings: ApiSettings;
  signal?: AbortSignal;
  callbacks: EvalRunnerCallbacks;
}): Promise<void> {
  const {
    testCase,
    variant,
    promptConfig,
    assertionConfig,
    apiSettings,
    signal,
    callbacks,
  } = options;

  if (signal?.aborted) {
    return;
  }

  const effectiveModel = getEffectiveVariantModel(promptConfig, apiSettings);
  const configHash = computeVariantConfigHash(promptConfig, effectiveModel);
  const resolvedSystemPrompt = interpolatePromptTemplate(
    promptConfig.systemPrompt,
    testCase
  );

  // 阶段一：调用被测模型（支持 A/B 独立模型覆盖与 {{col}} 变量插值）生成输出
  callbacks.onGenerateStart(testCase.id, variant, {
    configHash,
    modelUsed: effectiveModel,
    systemPromptSnapshot: resolvedSystemPrompt,
  });

  let generated: ChatCompletionOutput;
  try {
    generated = await callChatCompletion({
      baseUrl: apiSettings.baseUrl,
      apiKey: apiSettings.apiKey,
      model: effectiveModel,
      systemPrompt: resolvedSystemPrompt,
      userInput: testCase.input,
      temperature: promptConfig.temperature,
      signal,
      timeoutMs: getEffectiveTimeoutMs(apiSettings.timeoutSeconds),
    });
  } catch (err) {
    const isAborted = err instanceof UserAbortError || Boolean(signal?.aborted);
    const message =
      err instanceof Error ? err.message : '请求执行失败，请稍后重试。';
    callbacks.onGenerateError(testCase.id, variant, message, isAborted);
    return;
  }

  // 阶段 1.5：零成本毫秒级执行确定性前置规则断言
  const assertionResult = evaluateAssertions(
    generated.content,
    assertionConfig
  );

  // 生成成功，立刻保存输出、断言结果、提示词快照与配置指纹，进入「裁判打分中」状态
  callbacks.onGenerateSuccessAndJudgeStart(testCase.id, variant, {
    genOutput: generated,
    assertionResult,
    configHash,
    systemPromptSnapshot: resolvedSystemPrompt,
    modelUsed: effectiveModel,
  });

  if (signal?.aborted) {
    callbacks.onJudgeError(
      testCase.id,
      variant,
      '评测在打分前已手动停止，可点击「重试打分」继续',
      true
    );
    return;
  }

  // 阶段二：调用裁判模型进行 LLM-as-a-Judge 自动打分（使用生成当时生效的快照确保口径一致）
  try {
    const score = await judgeModelOutput({
      testCase,
      testedPrompt: promptConfig,
      systemPromptSnapshot: resolvedSystemPrompt,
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
 * 按可控并发数（默认 3）并发调度所有评测任务，支持 AbortController 中止与重入跳过守卫
 */
export async function runConcurrentBatchEval(options: {
  tasks: EvalTaskItem[];
  promptA: PromptConfig;
  promptB: PromptConfig;
  assertionConfig: AssertionConfig;
  apiSettings: ApiSettings;
  signal: AbortSignal;
  shouldSkipTask?: (task: EvalTaskItem) => boolean;
  callbacks: EvalRunnerCallbacks;
}): Promise<{ aborted: boolean }> {
  const {
    tasks,
    promptA,
    promptB,
    assertionConfig,
    apiSettings,
    signal,
    shouldSkipTask,
    callbacks,
  } = options;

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
      if (shouldSkipTask?.(task)) {
        continue;
      }

      const promptConfig = task.variant === 'A' ? promptA : promptB;

      if (task.mode === 'judge_only') {
        await executeJudgeOnlyTask({
          testCase: task.testCase,
          variant: task.variant,
          actualOutput: task.existingOutput ?? '',
          promptConfig,
          systemPromptSnapshot: task.systemPromptSnapshot,
          assertionConfig,
          apiSettings,
          signal,
          callbacks,
        });
      } else {
        await executeSingleVariantTask({
          testCase: task.testCase,
          variant: task.variant,
          promptConfig,
          assertionConfig,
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
