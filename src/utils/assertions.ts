import {
  ApiSettings,
  AssertionConfig,
  AssertionFailureItem,
  AssertionResult,
  PromptConfig,
  TestCase,
} from '../types/eval';

export const DEFAULT_ASSERTION_CONFIG: AssertionConfig = {
  noMarkdownFence: false,
  validJson: false,
  mustMatchRegex: '',
  mustNotMatchRegex: '',
  maxLength: null,
};

/**
 * 获取某个版本（A 或 B）实际生效的被测模型名称：优先取该版本独立填写的模型名，留空则复用全局被测模型
 */
export function getEffectiveVariantModel(
  promptConfig: PromptConfig,
  apiSettings: ApiSettings
): string {
  const override = promptConfig.model?.trim();
  if (override && override.length > 0) {
    return override;
  }
  return apiSettings.targetModel.trim() || 'gpt-4o-mini';
}

/**
 * 计算单侧版本生成配置指纹（基于 System Prompt + Temperature + 实际模型名）
 * 当用户修改了 Prompt 文本、温度或模型名后，指纹变化即可在旧结果上标记「配置已变更」
 */
export function computeVariantConfigHash(
  promptConfig: PromptConfig,
  effectiveModel: string
): string {
  const raw = `${effectiveModel.trim()}::${promptConfig.temperature.toFixed(
    2
  )}::${promptConfig.systemPrompt.trim()}`;
  // FNV-1a 32-bit hash，轻量确定性无依赖
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `cfg_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

const TEMPLATE_VAR_REGEX = /\{\{\s*([a-zA-Z0-9_.\u4e00-\u9fa5-]+)\s*\}\}/g;

/**
 * 提取 Prompt 模板中声明的所有 {{variable}} 变量名列表（去重保序）
 */
export function extractTemplateVariables(template: string): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  let match: RegExpExecArray | null;
  const regex = new RegExp(TEMPLATE_VAR_REGEX.source, 'g');
  while ((match = regex.exec(template)) !== null) {
    const key = match[1]?.trim();
    if (key && !seen.has(key)) {
      seen.add(key);
      list.push(key);
    }
  }
  return list;
}

/**
 * 获取当前测试集中所有可用的插值列名（内置标准列 + 扩展 variables 列）
 */
export function getAvailableDatasetVariables(cases: TestCase[]): Set<string> {
  const available = new Set<string>(['id', 'input', 'expected_output', 'tag']);
  for (const c of cases) {
    if (c.variables) {
      for (const k of Object.keys(c.variables)) {
        available.add(k);
      }
    }
  }
  return available;
}

/**
 * 将测试用例中的字段值（内置列 + variables 扩展列）插值替换进 System Prompt 的 {{col}} 占位符中。
 * 未匹配到字段名的占位符保持原样，避免误伤普通双花括号示例。
 */
export function interpolatePromptTemplate(
  template: string,
  testCase: TestCase
): string {
  if (!template.includes('{{')) return template;

  const builtinMap: Record<string, string | undefined> = {
    id: testCase.id,
    input: testCase.input,
    expected_output: testCase.expected_output,
    tag: testCase.tag ?? '',
  };

  return template.replace(TEMPLATE_VAR_REGEX, (fullMatch, rawKey: string) => {
    const key = rawKey.trim();
    if (key in builtinMap && builtinMap[key] !== undefined) {
      return builtinMap[key]!;
    }
    if (testCase.variables && key in testCase.variables) {
      return testCase.variables[key];
    }
    return fullMatch;
  });
}

/**
 * 统计当前开启了多少项前置确定性断言规则
 */
export function countActiveAssertions(config: AssertionConfig): number {
  let count = 0;
  if (config.noMarkdownFence) count += 1;
  if (config.validJson) count += 1;
  if (config.mustMatchRegex.trim().length > 0) count += 1;
  if (config.mustNotMatchRegex.trim().length > 0) count += 1;
  if (typeof config.maxLength === 'number' && config.maxLength > 0) count += 1;
  return count;
}

function compileUserPattern(pattern: string): RegExp {
  try {
    return new RegExp(pattern, 'i');
  } catch {
    // 若用户输入了未转义的特殊字符导致非合法正则，自动降级为字面量大小写不敏感匹配
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(escaped, 'i');
  }
}

/**
 * 毫秒级执行前置确定性规则断言（不消耗任何 Token，100% 可复现）
 */
export function evaluateAssertions(
  output: string,
  config: AssertionConfig
): AssertionResult {
  const checkedCount = countActiveAssertions(config);
  if (checkedCount === 0) {
    return {
      passed: true,
      checkedCount: 0,
      failures: [],
    };
  }

  const failures: AssertionFailureItem[] = [];
  const trimmed = output.trim();

  // 1. 禁止包含 Markdown 代码块 ```
  if (config.noMarkdownFence) {
    if (/```/.test(output)) {
      failures.push({
        ruleKey: 'noMarkdownFence',
        label: '禁止代码块',
        detail: '输出包含 Markdown 三反引号 (```) 代码块包裹，违反纯文本/纯代码协议',
      });
    }
  }

  // 2. 合法 JSON 校验
  if (config.validJson) {
    if (!trimmed) {
      failures.push({
        ruleKey: 'validJson',
        label: '合法 JSON',
        detail: '输出为空，无法解析为 JSON',
      });
    } else {
      try {
        JSON.parse(trimmed);
      } catch {
        failures.push({
          ruleKey: 'validJson',
          label: '合法 JSON',
          detail: 'JSON.parse 解析失败，输出不是标准合法的 JSON 结构',
        });
      }
    }
  }

  // 3. 正则 / 关键词必含
  const mustMatch = config.mustMatchRegex.trim();
  if (mustMatch.length > 0) {
    const regex = compileUserPattern(mustMatch);
    if (!regex.test(output)) {
      failures.push({
        ruleKey: 'mustMatchRegex',
        label: '正则必含',
        detail: `未匹配到必含模式 /${mustMatch}/`,
      });
    }
  }

  // 4. 正则 / 关键词禁含
  const mustNotMatch = config.mustNotMatchRegex.trim();
  if (mustNotMatch.length > 0) {
    const regex = compileUserPattern(mustNotMatch);
    const hit = output.match(regex);
    if (hit) {
      failures.push({
        ruleKey: 'mustNotMatchRegex',
        label: '正则禁含',
        detail: `命中禁含内容 "${hit[0].slice(0, 32)}"（规则 /${mustNotMatch}/）`,
      });
    }
  }

  // 5. 最大字符长度上限
  if (typeof config.maxLength === 'number' && config.maxLength > 0) {
    if (output.length > config.maxLength) {
      failures.push({
        ruleKey: 'maxLength',
        label: '长度上限',
        detail: `输出长度 ${output.length} 字符，超出上限 ${config.maxLength} 字符`,
      });
    }
  }

  return {
    passed: failures.length === 0,
    checkedCount,
    failures,
  };
}
