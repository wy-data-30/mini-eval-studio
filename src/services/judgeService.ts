import { z } from 'zod';
import { ApiSettings, JudgeScore, PromptConfig, TestCase } from '../types/eval';
import { callChatCompletion, UserAbortError } from './llmClient';

/**
 * 获取实际生效的裁判模型名称：若未单独填写裁判模型，则默认复用被测模型
 */
export function getEffectiveJudgeModel(apiSettings: ApiSettings): string {
  const judge = apiSettings.judgeModel.trim();
  if (judge.length > 0) return judge;
  return apiSettings.targetModel.trim() || 'gpt-4o-mini';
}

/**
 * 兼容整数或整数字符串（如 "4" -> 4），严格校验 1~5 整数范围
 */
const ScoreIntSchema = z.preprocess((val) => {
  if (typeof val === 'string' && /^\s*[1-5]\s*$/.test(val)) {
    return Number(val.trim());
  }
  return val;
}, z.number({ invalid_type_error: '得分必须为数字' }).int('得分必须为整数').min(1, '得分不能低于 1 分').max(5, '得分不能高于 5 分'));

export const JudgeScoreSchema = z.object({
  accuracy: ScoreIntSchema,
  format: ScoreIntSchema,
  hallucination: ScoreIntSchema,
  reason: z
    .string({ invalid_type_error: 'reason 必须为字符串' })
    .trim()
    .min(1, 'reason 扣分/通过理由不能为空'),
});

export type JudgeParseResult =
  | {
      ok: true;
      score: JudgeScore;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * 强容错提取并校验裁判模型返回的 JSON 评分结果：
 * 1. 剥离 ```json ... ``` 或 ``` ... ``` 代码块包裹；
 * 2. 提取首尾 { ... } 对象片段并容错末尾多余逗号；
 * 3. 使用 Zod 严格校验 3 个 1~5 整数维度及非空 reason。
 */
export function parseJudgeJsonOutput(rawText: string): JudgeParseResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: '裁判解析失败：裁判模型返回了空内容。',
    };
  }

  const candidates: string[] = [];

  // 优先提取 ```json ... ``` 或 ``` ... ``` 代码块内容
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(trimmed)) !== null) {
    if (match[1]?.trim()) {
      candidates.push(match[1].trim());
    }
  }

  // 加入原始文本本身
  candidates.push(trimmed);

  // 提取从第一个 '{' 到最后一个 '}' 的子串作为兜底候选
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1).trim());
  }

  let parsedObj: unknown = undefined;
  let jsonSyntaxParsed = false;

  for (const candidate of candidates) {
    // 尝试直接解析，以及清理对象末尾多余逗号后再解析
    const normalized = candidate.replace(/,\s*([}\]])/g, '$1');
    for (const attempt of [candidate, normalized]) {
      try {
        const res = JSON.parse(attempt);
        if (res && typeof res === 'object' && !Array.isArray(res)) {
          parsedObj = res;
          jsonSyntaxParsed = true;
          break;
        }
      } catch {
        // 继续尝试下一个候选片段
      }
    }
    if (jsonSyntaxParsed) break;
  }

  if (!jsonSyntaxParsed || !parsedObj) {
    const snippet = trimmed.replace(/\s+/g, ' ').slice(0, 80);
    return {
      ok: false,
      error: `裁判解析失败：返回内容不是合法的 JSON 对象（原始片段：${snippet}${
        trimmed.length > 80 ? '...' : ''
      }）`,
    };
  }

  const validation = JudgeScoreSchema.safeParse(parsedObj);
  if (!validation.success) {
    const issue = validation.error.issues[0];
    const fieldPath = issue?.path?.join('.') || '字段';
    return {
      ok: false,
      error: `裁判解析失败：JSON 字段「${fieldPath}」不符合协议要求（${
        issue?.message || '需为 1~5 整数及非空 reason'
      }）`,
    };
  }

  return {
    ok: true,
    score: validation.data,
  };
}

const JUDGE_SYSTEM_PROMPT = `你是一名客观、严格的 LLM 评测裁判（LLM-as-a-Judge）。
请对比【被测系统提示词】、【用户输入】、【参考答案】与【模型实际输出】，从以下 3 个维度进行 1~5 分整数评分：

1. accuracy（事实准确性，1~5 整数）：
   - 5 分：与参考答案核心事实、计算口径或拒识意图完全一致，逻辑无误；
   - 3~4 分：主干逻辑基本正确，但存在细节遗漏或边界条件瑕疵；
   - 1~2 分：核心逻辑错误、统计口径错误或答非所问。

2. format（格式遵循度，1~5 整数）：
   - 5 分：严格遵守了【被测系统提示词】中的输出格式、语言与结构约束（若被测提示词未做特殊格式限制，表达清晰规范即可给 4~5 分）；
   - 3~4 分：主体结构可用，但附带了多余代码块包裹或冗余寒暄解释；
   - 1~2 分：严重违背提示词中的明确格式约束。

3. hallucination（幻觉风险，1~5 整数，注意分数越高代表越无幻觉）：
   - 5 分：零幻觉，完全忠实于输入上下文与已知约束，无任何虚构；
   - 3~4 分：存在轻微无根据假设，但不影响核心事实；
   - 1~2 分：存在严重捏造（如凭空臆造不存在的表名/字段名、虚构事实或无中生有）。

【严格输出协议】
你必须且只能输出如下标准 JSON 对象，严禁输出任何 Markdown 代码块标记或额外解释文字：
{
  "accuracy": 4,
  "format": 5,
  "hallucination": 5,
  "reason": "用一句简短中文说明扣分理由或满分通过原因（50字以内）"
}`;

function buildJudgeUserMessage(params: {
  testCase: TestCase;
  testedPrompt: PromptConfig;
  actualOutput: string;
}): string {
  const { testCase, testedPrompt, actualOutput } = params;
  return `【被测系统提示词 (System Prompt)】
${testedPrompt.systemPrompt.trim() || '（未设置系统提示词）'}

【用户输入 (Input)】
${testCase.input}

【参考答案 / 期望输出 (Expected Output)】
${testCase.expected_output}

【被测模型实际输出 (Actual Output)】
${actualOutput || '（空输出）'}

请严格按照 JSON 协议输出评分结果：`;
}

/**
 * 调用裁判模型对单条已生成的输出进行自动打分并完成容错解析
 */
export async function judgeModelOutput(params: {
  testCase: TestCase;
  testedPrompt: PromptConfig;
  actualOutput: string;
  apiSettings: ApiSettings;
  signal?: AbortSignal;
}): Promise<JudgeScore> {
  const { testCase, testedPrompt, actualOutput, apiSettings, signal } = params;
  const judgeModel = getEffectiveJudgeModel(apiSettings);

  const completion = await callChatCompletion({
    baseUrl: apiSettings.baseUrl,
    apiKey: apiSettings.apiKey,
    model: judgeModel,
    systemPrompt: JUDGE_SYSTEM_PROMPT,
    userInput: buildJudgeUserMessage({ testCase, testedPrompt, actualOutput }),
    temperature: 0,
    signal,
  });

  const parsed = parseJudgeJsonOutput(completion.content);
  if (!parsed.ok) {
    throw new JudgeParseFailureError(parsed.error);
  }

  return parsed.score;
}

export class JudgeParseFailureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JudgeParseFailureError';
  }
}

export function isJudgeAbortError(err: unknown, signal?: AbortSignal): boolean {
  return err instanceof UserAbortError || Boolean(signal?.aborted);
}
