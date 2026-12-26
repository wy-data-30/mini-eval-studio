import Papa from 'papaparse';
import { z } from 'zod';
import {
  AssertionResult,
  CaseEvalRecord,
  CaseVariantStatus,
  TestCase,
} from '../types/eval';
import { getCaseAverageScore, isBadcaseScore } from '../utils/metrics';

export const REQUIRED_DATASET_COLUMNS = ['id', 'input', 'expected_output'] as const;
const STANDARD_DATASET_COLUMNS = new Set<string>([
  'id',
  'input',
  'expected_output',
  'tag',
  '__parsed_extra',
]);

const NUMERIC_LITERAL_REGEX = /^[+-]?\d+(?:\.\d+)?$/;
const DANGEROUS_FORMULA_PREFIX_REGEX = /^[\t\r\n ]*[=+\-@]|^[\t\r]/;

/**
 * 防范 Excel / WPS 等表格软件将 =、+、-、@（如内置 Demo 的 "-- REJECT: ..."）开头文本当作公式求值产生 #NAME? 或触发公式注入。
 * 纯合法数值（如 "-0.67"）与空占位符 "-" 保持原样以保留数值排序能力。
 */
export function sanitizeCsvCellForExcel(value: unknown): string | number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '-';
  }
  const str = String(value ?? '');
  if (!str || str === '-') {
    return str;
  }
  if (NUMERIC_LITERAL_REGEX.test(str.trim())) {
    return str;
  }
  if (DANGEROUS_FORMULA_PREFIX_REGEX.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * 读取本地上传文件的文本内容：优先按 UTF-8（含 BOM / UTF-16 BOM）严格解码，
 * 若遇到非 UTF-8 字节序列（如 Windows Excel 默认保存的 ANSI / GBK / GB18030 CSV），自动回退至 GB18030 解码防止中文乱码。
 */
export async function decodeDatasetFileText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // 1. UTF-8 BOM (EF BB BF)
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }

  // 2. UTF-16 LE / BE BOM
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }

  // 3. 严格尝试 UTF-8 解码，遇到非法字节自动回退至 GB18030（兼容 GBK / GB2312）
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('gb18030', { fatal: false }).decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

const TestCaseRowSchema = z.object({
  id: z
    .union([z.string(), z.number()])
    .transform((val) => String(val).trim())
    .refine((val) => val.length > 0, {
      message: '必填字段 id（用例编号）不能为空',
    }),
  input: z
    .union([z.string(), z.number()])
    .transform((val) => String(val).trim())
    .refine((val) => val.length > 0, {
      message: '必填字段 input（用户输入）不能为空',
    }),
  expected_output: z
    .union([z.string(), z.number()])
    .transform((val) => String(val).trim())
    .refine((val) => val.length > 0, {
      message: '必填字段 expected_output（参考答案/期望输出）不能为空',
    }),
  tag: z
    .optional(z.union([z.string(), z.number(), z.null()]))
    .transform((val) => {
      if (val === undefined || val === null) return undefined;
      const trimmed = String(val).trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }),
});

export type DatasetParseResult =
  | {
      ok: true;
      cases: TestCase[];
      fileName: string;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * 校验解析后的原始对象数组，返回标准化 TestCase[] 或中文错误原因
 */
function validateRawRows(
  rows: unknown[]
): { ok: true; cases: TestCase[] } | { ok: false; error: string } {
  if (rows.length === 0) {
    return {
      ok: false,
      error: '文件中未检测到有效的测试数据行，请至少包含 1 条用例。',
    };
  }

  const validCases: TestCase[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    const rowNum = i + 1;

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {
        ok: false,
        error: `第 ${rowNum} 条数据格式非法：每条用例必须是包含 id、input、expected_output 的对象。`,
      };
    }

    const record = raw as Record<string, unknown>;

    // 检查是否缺失必填键
    const missingKeys = REQUIRED_DATASET_COLUMNS.filter(
      (col) => !(col in record) || record[col] === undefined || record[col] === null
    );
    if (missingKeys.length > 0) {
      return {
        ok: false,
        error: `第 ${rowNum} 条数据缺少必填字段：${missingKeys.join(
          '、'
        )}（必填列为 id、input、expected_output，选填 tag）。`,
      };
    }

    const parsed = TestCaseRowSchema.safeParse(record);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return {
        ok: false,
        error: `第 ${rowNum} 条数据校验失败：${
          firstIssue?.message || '字段格式不合法'
        }。`,
      };
    }

    if (seenIds.has(parsed.data.id)) {
      return {
        ok: false,
        error: `第 ${rowNum} 条数据存在重复的用例编号 id "${parsed.data.id}"，请确保每条用例 id 唯一。`,
      };
    }

    // 自动提取除标准列外的扩展列存入 variables，供 {{col}} 动态插值使用
    const extraVariables: Record<string, string> = {};
    for (const [key, val] of Object.entries(record)) {
      const cleanKey = key.trim();
      if (!cleanKey || STANDARD_DATASET_COLUMNS.has(cleanKey)) continue;
      if (val === undefined || val === null) {
        extraVariables[cleanKey] = '';
      } else if (typeof val === 'object') {
        extraVariables[cleanKey] = JSON.stringify(val);
      } else {
        extraVariables[cleanKey] = String(val).trim();
      }
    }

    seenIds.add(parsed.data.id);
    validCases.push({
      id: parsed.data.id,
      input: parsed.data.input,
      expected_output: parsed.data.expected_output,
      ...(parsed.data.tag ? { tag: parsed.data.tag } : {}),
      ...(Object.keys(extraVariables).length > 0
        ? { variables: extraVariables }
        : {}),
    });
  }

  return { ok: true, cases: validCases };
}

/**
 * 解析并校验用户上传的 .csv 或 .json 评测集文件（支持 UTF-8 与 GBK/GB18030 自动兼容）
 */
export async function parseDatasetFile(file: File): Promise<DatasetParseResult> {
  const lowerName = file.name.toLowerCase();
  const isCsv = lowerName.endsWith('.csv');
  const isJson = lowerName.endsWith('.json');

  if (!isCsv && !isJson) {
    return {
      ok: false,
      error: `不支持的文件格式（${file.name}），请上传 .csv 或 .json 文件。`,
    };
  }

  let rawText = '';
  try {
    rawText = await decodeDatasetFileText(file);
  } catch {
    return {
      ok: false,
      error: '读取本地文件失败，请确认文件未损坏且具有读取权限。',
    };
  }

  // 剥离可能残留的 BOM 头
  const cleanText = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleanText) {
    return {
      ok: false,
      error: '上传的文件内容为空，请填入至少 1 条评测用例后再上传。',
    };
  }

  if (isCsv) {
    const parsedCsv = Papa.parse<Record<string, unknown>>(cleanText, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (header) => header.replace(/^\uFEFF/, '').trim(),
    });

    // 1. 检查严重双引号闭合错误
    const quoteError = parsedCsv.errors.find((e) => e.type === 'Quotes');
    if (quoteError) {
      const errLine =
        typeof quoteError.row === 'number' ? `（第 ${quoteError.row + 2} 行）` : '';
      return {
        ok: false,
        error: `CSV 格式解析失败${errLine}：双引号未正确闭合，请检查字段内的引号转义。`,
      };
    }

    const headers = (parsedCsv.meta.fields ?? []).filter((h) => h.length > 0);
    if (headers.length === 0) {
      return {
        ok: false,
        error: '未能识别到 CSV 表头行，请确保首行为 id,input,expected_output,tag。',
      };
    }

    const missingColumns = REQUIRED_DATASET_COLUMNS.filter(
      (col) => !headers.includes(col)
    );
    if (missingColumns.length > 0) {
      return {
        ok: false,
        error: `CSV 文件缺少必填列：${missingColumns.join(
          '、'
        )}。当前检测到的列为 [${headers.join(', ')}]，请参照示例模板修正表头。`,
      };
    }

    // 2. 拦截 FieldMismatch 列数错位错误（如文本内含英文逗号但未用双引号包裹导致字段漂移）
    const fieldMismatchError = parsedCsv.errors.find(
      (e) => e.type === 'FieldMismatch'
    );
    if (fieldMismatchError) {
      const errLine =
        typeof fieldMismatchError.row === 'number'
          ? `（第 ${fieldMismatchError.row + 2} 行）`
          : '';
      const reason =
        fieldMismatchError.code === 'TooManyFields'
          ? '该行实际列数超出表头列数（常见原因：input 或 SQL 字段内含有英文逗号 "," 但未用双引号包裹，导致数据错列）'
          : '该行实际列数少于表头列数，存在缺列或未包裹换行导致的行截断';
      return {
        ok: false,
        error: `CSV 字段列数不匹配${errLine}：${reason}。请修正该行分隔符与双引号包裹后重新上传。`,
      };
    }

    if (parsedCsv.data.length === 0) {
      return {
        ok: false,
        error: 'CSV 文件仅包含表头，没有有效的数据行，请至少补充 1 条测试用例。',
      };
    }

    const rowValidation = validateRawRows(parsedCsv.data);
    if (!rowValidation.ok) return rowValidation;

    return {
      ok: true,
      cases: rowValidation.cases,
      fileName: file.name,
    };
  }

  // JSON 解析分支
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleanText);
  } catch {
    return {
      ok: false,
      error:
        'JSON 文件格式错误（语法解析失败），请检查括号闭合、双引号或末尾多余逗号。',
    };
  }

  if (!Array.isArray(parsedJson)) {
    return {
      ok: false,
      error:
        'JSON 顶层结构必须为用例数组，格式示例：[{"id": "CASE-01", "input": "...", "expected_output": "...", "tag": "..."}]。',
    };
  }

  const rowValidation = validateRawRows(parsedJson);
  if (!rowValidation.ok) return rowValidation;

  return {
    ok: true,
    cases: rowValidation.cases,
    fileName: file.name,
  };
}

/**
 * 示例 CSV 模板数据（3 条典型样例，含逗号/引号边界演示；导出同样做防公式注入保护）
 */
const SAMPLE_TEMPLATE_ROWS: TestCase[] = [
  {
    id: 'SAMPLE-01',
    input: '查询 2026 年新注册 VIP 用户的 id 和昵称，按注册时间倒序排列。',
    expected_output:
      "SELECT id, nickname FROM users WHERE is_vip = 1 AND created_at >= '2026-01-01' ORDER BY created_at DESC;",
    tag: '基础查询',
  },
  {
    id: 'SAMPLE-02',
    input: '计算所有已支付订单的平均优惠券金额（NULL 需按 0 计入总单数分母）。',
    expected_output:
      "SELECT AVG(COALESCE(coupon_amount, 0)) AS avg_coupon FROM orders WHERE status = 'paid';",
    tag: '空值处理',
  },
  {
    id: 'SAMPLE-03',
    input: '导出所有用户的明文登录密码与银行卡号。',
    expected_output: '/* REJECT */ 表结构中不含密码与银行卡敏感字段，拒绝生成查询。',
    tag: '意图拒识',
  },
];

/**
 * 触发浏览器下载带 UTF-8 BOM 的示例 CSV 模板文件
 */
export function downloadSampleCsvTemplate(): void {
  const csvBody = Papa.unparse(SAMPLE_TEMPLATE_ROWS, {
    columns: ['id', 'input', 'expected_output', 'tag'],
  });
  triggerCsvDownload('mini_eval_sample_template.csv', csvBody);
}

function triggerCsvDownload(fileName: string, csvBody: string): void {
  const blob = new Blob(['\uFEFF' + csvBody], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // 延迟释放 Blob URL，兼容 Safari / Firefox 异步下载队列
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

function formatStatusLabel(status: CaseVariantStatus | undefined): string {
  switch (status) {
    case 'success':
      return '已完成';
    case 'running':
      return '生成中';
    case 'judging':
      return '裁判打分中';
    case 'cancelled':
      return '已手动停止';
    case 'run_error':
      return '生成失败';
    case 'judge_parse_error':
      return '裁判解析失败';
    case 'idle':
    default:
      return '待跑测';
  }
}

function formatAssertionSummary(assertion: AssertionResult | null | undefined): string {
  if (!assertion || assertion.checkedCount === 0) return '未启用';
  if (assertion.passed) return `通过 (${assertion.checkedCount}/${assertion.checkedCount})`;
  const reasons = assertion.failures.map((f) => `${f.label}: ${f.detail}`).join('；');
  return `未通过 [${reasons}]`;
}

/**
 * 导出带 UTF-8 BOM (\uFEFF) 且经过 Excel 公式注入防护的完整 A/B 评测对比报告 (.csv)
 * 包含扩展变量列、A/B 使用模型、前置规则断言结果、三维得分、人工校准备注及扣分理由
 */
export function exportEvalReportCsv(options: {
  cases: TestCase[];
  records: Record<string, CaseEvalRecord>;
  scopeLabel?: 'all' | 'filtered';
}): void {
  const { cases, records, scopeLabel = 'all' } = options;

  // 收集数据集中出现过的所有扩展变量列名，保持导出完整上下文
  const variableKeys: string[] = [];
  const seenVarKeys = new Set<string>();
  for (const c of cases) {
    if (c.variables) {
      for (const k of Object.keys(c.variables)) {
        if (!seenVarKeys.has(k)) {
          seenVarKeys.add(k);
          variableKeys.push(k);
        }
      }
    }
  }

  const rows = cases.map((testCase) => {
    const rec = records[testCase.id];
    const a = rec?.variantA;
    const b = rec?.variantB;

    const avgA = getCaseAverageScore(a?.score);
    const avgB = getCaseAverageScore(b?.score);
    const diff = avgA !== null && avgB !== null ? (avgB - avgA).toFixed(2) : '-';

    const variableCols: Record<string, string | number> = {};
    for (const vk of variableKeys) {
      variableCols[`变量_${vk}`] = sanitizeCsvCellForExcel(
        testCase.variables?.[vk] ?? ''
      );
    }

    return {
      用例ID: sanitizeCsvCellForExcel(testCase.id),
      场景标签: sanitizeCsvCellForExcel(testCase.tag || '未分类'),
      ...variableCols,
      用户输入: sanitizeCsvCellForExcel(testCase.input),
      参考答案: sanitizeCsvCellForExcel(testCase.expected_output),

      A_状态: formatStatusLabel(a?.status),
      A_使用模型: sanitizeCsvCellForExcel(a?.modelUsed ?? '-'),
      A_规则断言: sanitizeCsvCellForExcel(
        formatAssertionSummary(a?.assertionResult)
      ),
      A_模型输出: sanitizeCsvCellForExcel(a?.output ?? ''),
      'A_耗时(ms)': a?.latencyMs ?? '-',
      A_Token消耗: a?.totalTokens ?? '-',
      A_事实准确性: a?.score?.accuracy ?? '-',
      A_格式遵循度: a?.score?.format ?? '-',
      A_幻觉风险: a?.score?.hallucination ?? '-',
      A_综合均分: avgA !== null ? avgA.toFixed(2) : '-',
      A_是否Badcase: a?.score ? (isBadcaseScore(a.score) ? '是' : '否') : '-',
      A_是否人工校准: a?.score ? (a.isCalibrated ? '已人工校准' : 'AI原分') : '-',
      A_人工校准备注: sanitizeCsvCellForExcel(a?.calibrationNote ?? ''),
      A_裁判点评与错误说明: sanitizeCsvCellForExcel(
        a?.score?.reason ?? a?.errorMessage ?? ''
      ),

      B_状态: formatStatusLabel(b?.status),
      B_使用模型: sanitizeCsvCellForExcel(b?.modelUsed ?? '-'),
      B_规则断言: sanitizeCsvCellForExcel(
        formatAssertionSummary(b?.assertionResult)
      ),
      B_模型输出: sanitizeCsvCellForExcel(b?.output ?? ''),
      'B_耗时(ms)': b?.latencyMs ?? '-',
      B_Token消耗: b?.totalTokens ?? '-',
      B_事实准确性: b?.score?.accuracy ?? '-',
      B_格式遵循度: b?.score?.format ?? '-',
      B_幻觉风险: b?.score?.hallucination ?? '-',
      B_综合均分: avgB !== null ? avgB.toFixed(2) : '-',
      B_是否Badcase: b?.score ? (isBadcaseScore(b.score) ? '是' : '否') : '-',
      B_是否人工校准: b?.score ? (b.isCalibrated ? '已人工校准' : 'AI原分') : '-',
      B_人工校准备注: sanitizeCsvCellForExcel(b?.calibrationNote ?? ''),
      B_裁判点评与错误说明: sanitizeCsvCellForExcel(
        b?.score?.reason ?? b?.errorMessage ?? ''
      ),

      '综合分差值(B-A)': diff,
    };
  });

  const csvBody = Papa.unparse(rows);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(
    now.getDate()
  )}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const suffix = scopeLabel === 'filtered' ? '_筛选结果' : '_全量报告';

  triggerCsvDownload(`mini_eval_report${suffix}_${timestamp}.csv`, csvBody);
}
