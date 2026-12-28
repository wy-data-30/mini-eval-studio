export class UserAbortError extends Error {
  constructor(message = '评测已手动停止') {
    super(message);
    this.name = 'UserAbortError';
  }
}

export interface ChatCompletionParams {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userInput: string;
  temperature: number;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ChatCompletionOutput {
  content: string;
  latencyMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
}

export const DEFAULT_TIMEOUT_SECONDS = 60;
export const MIN_TIMEOUT_SECONDS = 15;
export const MAX_TIMEOUT_SECONDS = 300;

/**
 * 归一化超时配置（秒 -> 毫秒，限定 15s ~ 300s，默认 60s）
 */
export function getEffectiveTimeoutMs(timeoutSeconds?: number | null): number {
  const sec =
    typeof timeoutSeconds === 'number' && Number.isFinite(timeoutSeconds)
      ? Math.max(MIN_TIMEOUT_SECONDS, Math.min(MAX_TIMEOUT_SECONDS, Math.round(timeoutSeconds)))
      : DEFAULT_TIMEOUT_SECONDS;
  return sec * 1000;
}

/**
 * 检测常见推理模型（如 o1、o3、o4-mini、deepseek-reasoner、deepseek-r1、qwq 等，兼容带 vendor/ 前缀命名），
 * 这些模型在部分 OpenAI 兼容端点传入 temperature 会触发 HTTP 400，需自动省略该字段。
 */
export function isReasoningModel(model: string): boolean {
  const normalized = model.trim().toLowerCase();
  if (!normalized) return false;
  const baseName = normalized.includes('/')
    ? normalized.slice(normalized.lastIndexOf('/') + 1)
    : normalized;
  return (
    /^o[134](?:$|[._-])/.test(baseName) ||
    /^deepseek-(?:reasoner|r1)(?:$|[._-])/.test(baseName) ||
    /^qwq(?:$|[._-])/.test(baseName)
  );
}

/**
 * 归一化拼接 /chat/completions 接口地址
 */
export function buildChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return 'https://api.openai.com/v1/chat/completions';
  }
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

/**
 * 将 HTTP 状态码翻译为简明中文错误原因
 */
function formatHttpStatusError(status: number, serverDetail?: string): string {
  const detailSuffix = serverDetail ? `（${serverDetail.slice(0, 120)}）` : '';

  switch (status) {
    case 400:
      return `请求参数有误 (HTTP 400)：请检查模型名称或参数配置${detailSuffix}`;
    case 401:
      return `鉴权失败 (HTTP 401)：API Key 无效、缺失或已过期，请检查 API 设置${detailSuffix}`;
    case 402:
      return `账户额度不足 (HTTP 402)：请检查对应平台的账户余额${detailSuffix}`;
    case 403:
      return `访问被拒绝 (HTTP 403)：当前 Key 无权调用该模型或被网关拦截${detailSuffix}`;
    case 404:
      return `接口或模型不存在 (HTTP 404)：请检查 Base URL（通常以 /v1 结尾）与模型名称${detailSuffix}`;
    case 429:
      return `请求受限 (HTTP 429)：触发并发/频率限制或额度耗尽，建议调低并发数后重试${detailSuffix}`;
    case 500:
    case 502:
    case 503:
    case 504:
      return `上游模型服务异常 (HTTP ${status})：服务端暂时不可用，请稍后点击重试${detailSuffix}`;
    default:
      return `接口返回异常状态 (HTTP ${status})${detailSuffix}`;
  }
}

/**
 * 将浏览器直连 LLM 接口时的常见异常（如 CORS 跨域拦截、超时、用户中止等）
 * 转换为清晰可读的中文错误提示。
 */
export function normalizeLlmError(error: unknown, baseUrl?: string): string {
  if (error instanceof UserAbortError) {
    return error.message;
  }

  if (error instanceof DOMException && error.name === 'AbortError') {
    return '请求已中止或超时取消。';
  }

  if (error instanceof TypeError) {
    const msg = error.message.toLowerCase();
    if (
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('load failed')
    ) {
      return `网络请求失败（可能触发了浏览器 CORS 跨域限制，或地址 ${
        baseUrl || 'Base URL'
      } 不可达）。请确认目标接口允许浏览器跨域请求，并检查 Base URL 是否正确。`;
    }
  }

  if (error instanceof Error) {
    return error.message;
  }

  return '调用模型接口时发生未知错误，请检查网络或 API 设置。';
}

/**
 * 调用 OpenAI 兼容的 /chat/completions 接口，记录输出文本、耗时（ms）与 Token 消耗
 */
export async function callChatCompletion(
  params: ChatCompletionParams
): Promise<ChatCompletionOutput> {
  const {
    baseUrl,
    apiKey,
    model,
    systemPrompt,
    userInput,
    temperature,
    signal,
    timeoutMs = 60_000,
  } = params;

  if (signal?.aborted) {
    throw new UserAbortError();
  }

  const endpoint = buildChatCompletionsUrl(baseUrl);
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };

  if (signal) {
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (systemPrompt.trim().length > 0) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  messages.push({ role: 'user', content: userInput });

  const startTime = performance.now();

  const requestBody: Record<string, unknown> = {
    model: model.trim(),
    messages,
    stream: false,
  };
  if (!isReasoningModel(model)) {
    requestBody.temperature =
      typeof temperature === 'number' && Number.isFinite(temperature)
        ? temperature
        : 0.2;
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    const latencyMs = Math.max(1, Math.round(performance.now() - startTime));

    if (!response.ok) {
      let serverMessage = '';
      try {
        const errBody = await response.json();
        serverMessage =
          errBody?.error?.message ||
          errBody?.message ||
          (typeof errBody?.detail === 'string' ? errBody.detail : '');
      } catch {
        // 忽略非 JSON 错误响应体
      }
      throw new Error(formatHttpStatusError(response.status, serverMessage));
    }

    let data: Record<string, unknown>;
    try {
      data = (await response.json()) as Record<string, unknown>;
    } catch {
      throw new Error('接口返回的响应不是合法的 JSON 格式，请检查 Base URL 是否指向正确的 OpenAI 兼容接口。');
    }

    const choices = data.choices;
    if (!Array.isArray(choices) || choices.length === 0) {
      throw new Error('接口响应缺少 choices 字段，非标准 OpenAI Chat Completions 返回结构。');
    }

    const firstChoice = choices[0] as Record<string, unknown>;
    const messageObj = firstChoice?.message as Record<string, unknown> | undefined;
    const rawContent = messageObj?.content;

    let content = '';
    if (typeof rawContent === 'string') {
      content = rawContent.trim();
    } else if (Array.isArray(rawContent)) {
      content = rawContent
        .map((part) =>
          part && typeof part === 'object' && 'text' in part
            ? String((part as { text?: unknown }).text ?? '')
            : ''
        )
        .join('')
        .trim();
    }

    // 解析 usage 中的 Token 消耗（若接口未返回则置为 null，前端显示 '-'）
    let promptTokens: number | null = null;
    let completionTokens: number | null = null;
    let totalTokens: number | null = null;
    const usage = data.usage as Record<string, unknown> | undefined;
    if (usage && typeof usage === 'object') {
      if (typeof usage.prompt_tokens === 'number') {
        promptTokens = usage.prompt_tokens;
      }
      if (typeof usage.completion_tokens === 'number') {
        completionTokens = usage.completion_tokens;
      }
      if (typeof usage.total_tokens === 'number') {
        totalTokens = usage.total_tokens;
      } else if (promptTokens !== null && completionTokens !== null) {
        totalTokens = promptTokens + completionTokens;
      }
    }

    return {
      content,
      latencyMs,
      promptTokens,
      completionTokens,
      totalTokens,
    };
  } catch (err) {
    if (signal?.aborted) {
      throw new UserAbortError();
    }
    if (timedOut) {
      throw new Error(`请求超时（超过 ${Math.round(timeoutMs / 1000)} 秒未响应），请稍后点击单条重试。`);
    }
    throw new Error(normalizeLlmError(err, baseUrl));
  } finally {
    window.clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * 发起极简探活请求以验证 Base URL、API Key、CORS 跨域连通性及目标模型可用性
 */
export async function testApiConnection(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutSeconds?: number;
  signal?: AbortSignal;
}): Promise<
  | { ok: true; latencyMs: number; replySnippet: string }
  | { ok: false; error: string }
> {
  const { baseUrl, apiKey, model, timeoutSeconds, signal } = params;
  if (!apiKey.trim()) {
    return {
      ok: false,
      error: '请先填写 API Key 后再点击测试连接。',
    };
  }
  if (!model.trim()) {
    return {
      ok: false,
      error: '请先填写被测模型名称（例如 gpt-4o-mini）。',
    };
  }

  try {
    const probeTimeoutMs =
      timeoutSeconds !== undefined
        ? getEffectiveTimeoutMs(timeoutSeconds)
        : isReasoningModel(model)
        ? 60_000
        : 15_000;
    const res = await callChatCompletion({
      baseUrl,
      apiKey,
      model,
      systemPrompt: '',
      userInput: 'Reply with OK',
      temperature: 0,
      signal,
      timeoutMs: probeTimeoutMs,
    });
    return {
      ok: true,
      latencyMs: res.latencyMs,
      replySnippet: res.content.slice(0, 40) || 'OK',
    };
  } catch (err) {
    if (err instanceof UserAbortError) {
      return { ok: false, error: '连接测试已取消。' };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : '连接测试失败，请检查接口配置。',
    };
  }
}
