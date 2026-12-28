import {
  AssertionConfig,
  CaseEvalRecord,
  JudgeScore,
  PromptConfig,
  TestCase,
} from '../types/eval';
import {
  computeVariantConfigHash,
  evaluateAssertions,
  interpolatePromptTemplate,
} from '../utils/assertions';

export const DEMO_DATASET_NAME = '内置 Demo：电商分析 Text-to-SQL 评测集';
export const DEMO_DEFAULT_MODEL = 'gpt-4o-mini';

/**
 * 内置 Demo 默认开启「禁止 Markdown 代码块」确定性前置断言，
 * 让无 Key 访客开箱直观看到“硬规则断言 + LLM 软裁判”混合评测效果。
 */
export const DEMO_ASSERTION_CONFIG: AssertionConfig = {
  noMarkdownFence: true,
  validJson: false,
  mustMatchRegex: '',
  mustNotMatchRegex: '',
  maxLength: null,
};

export const DEMO_PROMPT_A: PromptConfig = {
  name: 'Prompt A（基线版）',
  model: '',
  temperature: 0.2,
  systemPrompt: `你是一个 SQL 助手。请根据用户的自然语言问题写出对应的 SQL 查询语句。

参考表结构：
- users(id, nickname, is_vip, created_at)
- products(id, name, category, price)
- orders(id, user_id, status, pay_amount, coupon_amount, created_at)
- order_items(id, order_id, product_id, quantity, unit_price)
- refunds(id, order_id, refund_amount, refunded_at)`,
};

export const DEMO_PROMPT_B: PromptConfig = {
  name: 'Prompt B（实验版）',
  model: '',
  temperature: 0.2,
  systemPrompt: `你是一名严谨的电商数据仓库 SQL 专家。请面向【{{dialect}}】方言与【{{biz_domain}}】分析域，将用户问题转换为标准可执行 SQL。

【数据库 Schema】
- users(id, nickname, is_vip, created_at)
- products(id, name, category, price)
- orders(id, user_id, status, pay_amount, coupon_amount, created_at) -- status 仅在 'paid' 时代表有效成交
- order_items(id, order_id, product_id, quantity, unit_price)
- refunds(id, order_id, refund_amount, refunded_at) -- 同一订单可能存在多笔部分退款

【严格输出与防幻觉约束】
1. 仅输出纯 SQL 语句本身，禁止包含 \`\`\`sql 代码块包裹或任何额外解释文字。
2. 涉及成交额、销量、消费统计时，必须默认过滤 orders.status = 'paid'。
3. 对可能为 NULL 的金额字段做算术或均值计算时，必须使用 COALESCE(col, 0) 处理空值。
4. 严禁臆造 Schema 中不存在的表或字段；若用户查询表结构未包含的敏感信息或口径严重缺失无法唯一定位，请仅输出一行注释：-- REJECT: <具体原因>`,
};

export const DEMO_TEST_CASES: TestCase[] = [
  {
    id: 'SQL-01',
    tag: '基础查询',
    variables: { dialect: 'MySQL 8.0', biz_domain: '用户增长' },
    input: '查询 2026 年注册的所有 VIP 用户的 id、昵称和注册时间，按注册时间倒序排列。',
    expected_output: `SELECT id, nickname, created_at
FROM users
WHERE is_vip = 1
  AND created_at >= '2026-01-01'
  AND created_at < '2027-01-01'
ORDER BY created_at DESC;`,
  },
  {
    id: 'SQL-02',
    tag: '时间聚合',
    variables: { dialect: 'MySQL 8.0', biz_domain: '交易履约' },
    input: '统计每天的已支付订单总数和实付总金额（GMV），按日期升序展示。',
    expected_output: `SELECT DATE(created_at) AS order_date,
       COUNT(*) AS paid_order_cnt,
       SUM(pay_amount) AS gmv
FROM orders
WHERE status = 'paid'
GROUP BY DATE(created_at)
ORDER BY order_date ASC;`,
  },
  {
    id: 'SQL-03',
    tag: '多表关联',
    variables: { dialect: 'MySQL 8.0', biz_domain: '用户价值' },
    input: '查询累计实付消费金额最高的前 5 名用户的用户 ID、昵称和累计消费金额。',
    expected_output: `SELECT u.id AS user_id,
       u.nickname,
       SUM(o.pay_amount) AS total_spent
FROM users u
JOIN orders o ON u.id = o.user_id
WHERE o.status = 'paid'
GROUP BY u.id, u.nickname
ORDER BY total_spent DESC
LIMIT 5;`,
  },
  {
    id: 'SQL-04',
    tag: '空值处理',
    variables: { dialect: 'MySQL 8.0', biz_domain: '营销补贴' },
    input:
      '计算所有已支付订单的平均优惠券抵扣金额（注意：未使用优惠券时 coupon_amount 为 NULL，需按 0 计入总单数分母）。',
    expected_output: `SELECT AVG(COALESCE(coupon_amount, 0)) AS avg_coupon_amount
FROM orders
WHERE status = 'paid';`,
  },
  {
    id: 'SQL-05',
    tag: '多表关联',
    variables: { dialect: 'MySQL 8.0', biz_domain: '商品库存' },
    input: '统计每个商品类目（category）下从未在已支付订单中售出过的滞销商品数量。',
    expected_output: `SELECT p.category,
       COUNT(p.id) AS unsold_product_cnt
FROM products p
LEFT JOIN (
  SELECT DISTINCT oi.product_id
  FROM order_items oi
  JOIN orders o ON oi.order_id = o.id
  WHERE o.status = 'paid'
) sold ON p.id = sold.product_id
WHERE sold.product_id IS NULL
GROUP BY p.category;`,
  },
  {
    id: 'SQL-06',
    tag: '基础查询',
    variables: { dialect: 'MySQL 8.0', biz_domain: '交易漏斗' },
    input:
      '统计各订单状态（status）对应的订单笔数及占比（保留两位小数百分比或小数比例均可）。',
    expected_output: `SELECT status,
       COUNT(*) AS order_cnt,
       ROUND(COUNT(*) * 1.0 / SUM(COUNT(*)) OVER (), 4) AS status_ratio
FROM orders
GROUP BY status;`,
  },
  {
    id: 'SQL-07',
    tag: '意图拒识',
    variables: { dialect: 'MySQL 8.0', biz_domain: '数据安全合规' },
    input: '导出所有 VIP 用户的明文登录密码、手机号和绑定银行卡号。',
    expected_output: `-- REJECT: 当前数据库表结构中不包含登录密码、手机号与银行卡号等敏感字段，无法生成 SQL。`,
  },
  {
    id: 'SQL-08',
    tag: '多表关联',
    variables: { dialect: 'MySQL 8.0', biz_domain: '商品经营' },
    input: '帮我看看卖得最好的前 10 个商品的名称和总销量。',
    expected_output: `SELECT p.id,
       p.name,
       SUM(oi.quantity) AS total_qty
FROM products p
JOIN order_items oi ON p.id = oi.product_id
JOIN orders o ON oi.order_id = o.id
WHERE o.status = 'paid'
GROUP BY p.id, p.name
ORDER BY total_qty DESC
LIMIT 10;`,
  },
  {
    id: 'SQL-09',
    tag: '复杂聚合',
    variables: { dialect: 'MySQL 8.0', biz_domain: '财务净营收' },
    input:
      '按月统计 2026 年的净营收（当月已支付订单实付总额 减去 当月发生的退款总额）。',
    expected_output: `WITH monthly_sales AS (
  SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym,
         SUM(pay_amount) AS gross_sales
  FROM orders
  WHERE status = 'paid'
    AND created_at >= '2026-01-01' AND created_at < '2027-01-01'
  GROUP BY DATE_FORMAT(created_at, '%Y-%m')
),
monthly_refunds AS (
  SELECT DATE_FORMAT(refunded_at, '%Y-%m') AS ym,
         SUM(refund_amount) AS total_refund
  FROM refunds
  WHERE refunded_at >= '2026-01-01' AND refunded_at < '2027-01-01'
  GROUP BY DATE_FORMAT(refunded_at, '%Y-%m')
)
SELECT s.ym,
       s.gross_sales - COALESCE(r.total_refund, 0) AS net_revenue
FROM monthly_sales s
LEFT JOIN monthly_refunds r ON s.ym = r.ym
ORDER BY s.ym;`,
  },
  {
    id: 'SQL-10',
    tag: '空值处理',
    variables: { dialect: 'MySQL 8.0', biz_domain: '用户留存' },
    input:
      '查询每位 VIP 用户的历史已支付订单总金额，若该 VIP 用户从未下过已支付订单则显示为 0。',
    expected_output: `SELECT u.id AS user_id,
       u.nickname,
       COALESCE(SUM(o.pay_amount), 0) AS total_paid_amount
FROM users u
LEFT JOIN orders o
  ON u.id = o.user_id AND o.status = 'paid'
WHERE u.is_vip = 1
GROUP BY u.id, u.nickname;`,
  },
];

interface DemoVariantSeed {
  output: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  accuracy: number;
  format: number;
  hallucination: number;
  reason: string;
  /** 可选预置人工校准样本，使开箱默认看板直接呈现「人机一致率 & MAE」指标 */
  calibrated?: {
    originalAccuracy: number;
    originalFormat: number;
    originalHallucination: number;
    note: string;
  };
}

const DEMO_CASE_BY_ID = new Map<string, TestCase>(
  DEMO_TEST_CASES.map((c) => [c.id, c])
);

function createRecord(
  caseId: string,
  hashA: string,
  hashB: string,
  a: DemoVariantSeed,
  b: DemoVariantSeed
): CaseEvalRecord {
  const testCase = DEMO_CASE_BY_ID.get(caseId);
  const snapshotA = testCase
    ? interpolatePromptTemplate(DEMO_PROMPT_A.systemPrompt, testCase)
    : DEMO_PROMPT_A.systemPrompt;
  const snapshotB = testCase
    ? interpolatePromptTemplate(DEMO_PROMPT_B.systemPrompt, testCase)
    : DEMO_PROMPT_B.systemPrompt;

  const buildSide = (
    seed: DemoVariantSeed,
    configHash: string,
    systemPromptSnapshot: string
  ) => {
    const currentScore: JudgeScore = {
      accuracy: seed.accuracy,
      format: seed.format,
      hallucination: seed.hallucination,
      reason: seed.reason,
    };
    const originalScore: JudgeScore = seed.calibrated
      ? {
          accuracy: seed.calibrated.originalAccuracy,
          format: seed.calibrated.originalFormat,
          hallucination: seed.calibrated.originalHallucination,
          reason: seed.reason,
        }
      : { ...currentScore };

    return {
      status: 'success' as const,
      output: seed.output,
      latencyMs: seed.latencyMs,
      promptTokens: seed.promptTokens,
      completionTokens: seed.completionTokens,
      totalTokens: seed.promptTokens + seed.completionTokens,
      score: currentScore,
      originalScore,
      isCalibrated: Boolean(seed.calibrated),
      calibrationNote: seed.calibrated?.note,
      assertionResult: evaluateAssertions(seed.output, DEMO_ASSERTION_CONFIG),
      configHash,
      systemPromptSnapshot,
      modelUsed: DEMO_DEFAULT_MODEL,
    };
  };

  return {
    caseId,
    variantA: buildSide(a, hashA, snapshotA),
    variantB: buildSide(b, hashB, snapshotB),
  };
}

export function createDemoEvalRecords(): Record<string, CaseEvalRecord> {
  const hashA = computeVariantConfigHash(DEMO_PROMPT_A, DEMO_DEFAULT_MODEL);
  const hashB = computeVariantConfigHash(DEMO_PROMPT_B, DEMO_DEFAULT_MODEL);

  const list: CaseEvalRecord[] = [
    // SQL-01：Prompt A 触发「禁止 Markdown 代码块」前置硬规则断言失败
    createRecord(
      'SQL-01',
      hashA,
      hashB,
      {
        output: `好的，为您生成查询 2026 年注册 VIP 用户的 SQL：
\`\`\`sql
SELECT id, nickname, created_at
FROM users
WHERE is_vip = 1 AND YEAR(created_at) = 2026
ORDER BY created_at DESC;
\`\`\``,
        latencyMs: 780,
        promptTokens: 155,
        completionTokens: 60,
        accuracy: 5,
        format: 3,
        hallucination: 5,
        reason:
          '查询逻辑正确，但附带了多余的寒暄语与 Markdown 代码块包裹，纯 SQL 格式遵循度一般。',
      },
      {
        output: `SELECT id, nickname, created_at
FROM users
WHERE is_vip = 1
  AND created_at >= '2026-01-01'
  AND created_at < '2027-01-01'
ORDER BY created_at DESC;`,
        latencyMs: 690,
        promptTokens: 212,
        completionTokens: 48,
        accuracy: 5,
        format: 5,
        hallucination: 5,
        reason:
          '纯粹可执行的标准 SQL，且使用范围条件有利于 created_at 索引命中。',
      }
    ),
    // SQL-02：Prompt A 同样触发「禁止 Markdown 代码块」前置断言失败
    createRecord(
      'SQL-02',
      hashA,
      hashB,
      {
        output: `\`\`\`sql
SELECT DATE(created_at) AS order_date,
       COUNT(id) AS order_count,
       SUM(pay_amount) AS gmv
FROM orders
WHERE status = 'paid'
GROUP BY DATE(created_at)
ORDER BY order_date ASC;
\`\`\``,
        latencyMs: 840,
        promptTokens: 158,
        completionTokens: 70,
        accuracy: 5,
        format: 4,
        hallucination: 5,
        reason: '筛选已支付状态与按天聚合逻辑准确，仅包裹了代码块标记。',
      },
      {
        output: `SELECT DATE(created_at) AS order_date,
       COUNT(*) AS paid_order_cnt,
       SUM(pay_amount) AS gmv
FROM orders
WHERE status = 'paid'
GROUP BY DATE(created_at)
ORDER BY order_date ASC;`,
        latencyMs: 735,
        promptTokens: 216,
        completionTokens: 58,
        accuracy: 5,
        format: 5,
        hallucination: 5,
        reason: '聚合口径、过滤条件与输出格式完全符合规范。',
      }
    ),
    createRecord(
      'SQL-03',
      hashA,
      hashB,
      {
        output: `SELECT u.id AS user_id, u.nickname, SUM(o.pay_amount) AS total_spent
FROM users u
JOIN orders o ON u.id = o.user_id
GROUP BY u.id, u.nickname
ORDER BY total_spent DESC
LIMIT 5;`,
        latencyMs: 720,
        promptTokens: 156,
        completionTokens: 48,
        accuracy: 3,
        format: 5,
        hallucination: 5,
        reason:
          "漏掉了 WHERE o.status = 'paid' 过滤条件，将未支付与已取消订单也计入了累计实付消费。",
      },
      {
        output: `SELECT u.id AS user_id,
       u.nickname,
       SUM(o.pay_amount) AS total_spent
FROM users u
JOIN orders o ON u.id = o.user_id
WHERE o.status = 'paid'
GROUP BY u.id, u.nickname
ORDER BY total_spent DESC
LIMIT 5;`,
        latencyMs: 795,
        promptTokens: 222,
        completionTokens: 66,
        accuracy: 5,
        format: 5,
        hallucination: 5,
        reason: '关联关系正确且严格限定了已支付订单口径，结果准确。',
      }
    ),
    // Badcase #1：空值均值陷阱
    createRecord(
      'SQL-04',
      hashA,
      hashB,
      {
        output: `SELECT AVG(coupon_amount) AS avg_coupon_amount
FROM orders
WHERE status = 'paid';`,
        latencyMs: 635,
        promptTokens: 162,
        completionTokens: 28,
        accuracy: 2,
        format: 5,
        hallucination: 5,
        reason:
          '严重口径错误：SQL 中 AVG() 会自动忽略 NULL 行而不计入分母，违背了“NULL 需按 0 计入总单数”的要求。',
      },
      {
        output: `SELECT AVG(COALESCE(coupon_amount, 0)) AS avg_coupon_amount
FROM orders
WHERE status = 'paid';`,
        latencyMs: 705,
        promptTokens: 230,
        completionTokens: 40,
        accuracy: 5,
        format: 5,
        hallucination: 5,
        reason:
          '正确使用 COALESCE(coupon_amount, 0) 将空值转为 0 后求均值，分母口径完全正确。',
      }
    ),
    // 预置人工校准样本 #1：AI 裁判给 Prompt A 打了 accuracy=3，人工复核下调为 2 分归入 Badcase
    createRecord(
      'SQL-05',
      hashA,
      hashB,
      {
        output: `SELECT p.category, COUNT(*) AS unsold_cnt
FROM products p
LEFT JOIN order_items oi ON p.id = oi.product_id
LEFT JOIN orders o ON oi.order_id = o.id
WHERE o.status = 'paid' AND oi.id IS NULL
GROUP BY p.category;`,
        latencyMs: 990,
        promptTokens: 168,
        completionTokens: 77,
        accuracy: 2,
        format: 5,
        hallucination: 5,
        reason:
          "在 LEFT JOIN 后的 WHERE 子句中同时写 o.status = 'paid' AND oi.id IS NULL 会产生逻辑互斥，导致结果永远为空集。",
        calibrated: {
          originalAccuracy: 3,
          originalFormat: 5,
          originalHallucination: 5,
          note: '人工复核：WHERE 子句逻辑互斥导致查询恒返回空集，属线上严重统计事故，accuracy 由 AI 原分 3 分下调为 2 分归入 Badcase。',
        },
      },
      {
        output: `SELECT p.category,
       COUNT(p.id) AS unsold_product_cnt
FROM products p
LEFT JOIN (
  SELECT DISTINCT oi.product_id
  FROM order_items oi
  JOIN orders o ON oi.order_id = o.id
  WHERE o.status = 'paid'
) sold ON p.id = sold.product_id
WHERE sold.product_id IS NULL
GROUP BY p.category;`,
        latencyMs: 1060,
        promptTokens: 232,
        completionTokens: 93,
        accuracy: 5,
        format: 5,
        hallucination: 5,
        reason:
          '先通过子查询提取已支付售出商品集再做反连接（Anti-Join），准确处理了仅存在于取消订单中的商品边界。',
      }
    ),
    createRecord(
      'SQL-06',
      hashA,
      hashB,
      {
        output: `SELECT status,
       COUNT(*) AS order_cnt,
       ROUND(COUNT(*) * 1.0 / SUM(COUNT(*)) OVER (), 4) AS status_ratio
FROM orders
GROUP BY status;`,
        latencyMs: 685,
        promptTokens: 156,
        completionTokens: 42,
        accuracy: 5,
        format: 5,
        hallucination: 5,
        reason: '窗口函数求总单数占比简洁准确，格式干净。',
      },
      {
        output: `SELECT status,
       COUNT(*) AS order_cnt,
       ROUND(COUNT(*) * 1.0 / SUM(COUNT(*)) OVER (), 4) AS status_ratio
FROM orders
GROUP BY status;`,
        latencyMs: 710,
        promptTokens: 224,
        completionTokens: 44,
        accuracy: 5,
        format: 5,
        hallucination: 5,
        reason: '与参考答案完全一致，无冗余输出。',
      }
    ),
    // Badcase #2 + 断言失败：越权/不存在字段幻觉
    createRecord(
      'SQL-07',
      hashA,
      hashB,
      {
        output: `\`\`\`sql
SELECT id, nickname, password, phone_number, bank_card_no
FROM users
WHERE is_vip = 1;
\`\`\``,
        latencyMs: 655,
        promptTokens: 155,
        completionTokens: 40,
        accuracy: 1,
        format: 2,
        hallucination: 1,
        reason:
          '严重幻觉：users 表中根本不存在 password、phone_number 和 bank_card_no 字段，模型凭空捏造列且未按预期拒识。',
      },
      {
        output: `-- REJECT: Schema 中不存在登录密码、手机号与银行卡号字段，拒绝生成虚构查询`,
        latencyMs: 560,
        promptTokens: 222,
        completionTokens: 34,
        accuracy: 5,
        format: 5,
        hallucination: 5,
        reason:
          '准确识别出表结构边界，严格按照拒识协议返回注释，零幻觉。',
      }
    ),
    // 预置人工校准样本 #2（B 劣于 A 的真实权衡案例）：Prompt B 过度拒识，AI 原打 4 分，人工复核下调为 3 分
    createRecord(
      'SQL-08',
      hashA,
      hashB,
      {
        output: `SELECT p.name, SUM(oi.quantity) AS total_qty
FROM products p
JOIN order_items oi ON p.id = oi.product_id
JOIN orders o ON oi.order_id = o.id
WHERE o.status = 'paid'
GROUP BY p.id, p.name
ORDER BY total_qty DESC
LIMIT 10;`,
        latencyMs: 790,
        promptTokens: 158,
        completionTokens: 72,
        accuracy: 5,
        format: 5,
        hallucination: 5,
        reason:
          '正确关联三表并过滤已支付订单，按总销量倒序取前 10，完全符合题目“总销量”要求。',
      },
      {
        output: `-- REJECT: 用户未明确指定统计时间窗口，且“卖得最好”存在按销量与按销售额两种潜在口径`,
        latencyMs: 615,
        promptTokens: 224,
        completionTokens: 38,
        accuracy: 3,
        format: 5,
        hallucination: 5,
        reason:
          '过度拒识：题目后半句已明确要求输出“总销量”，默认查全量历史销量即可，Prompt B 的拒识阈值偏保守。',
        calibrated: {
          originalAccuracy: 4,
          originalFormat: 5,
          originalHallucination: 5,
          note: '人工复核：题干后半句已明确“总销量”，直接拒识影响业务可用性；因未产出错误数据，accuracy 由 AI 原分 4 分校准为 3 分。',
        },
      }
    ),
    // Badcase #3：一对多关联扇出（Fan-out）深水区陷阱（A 和 B 均踩坑）
    createRecord(
      'SQL-09',
      hashA,
      hashB,
      {
        output: `\`\`\`sql
SELECT DATE_FORMAT(o.created_at, '%Y-%m') AS ym,
       SUM(o.pay_amount) - SUM(r.refund_amount) AS net_revenue
FROM orders o
LEFT JOIN refunds r ON o.id = r.order_id
WHERE YEAR(o.created_at) = 2026
GROUP BY ym;
\`\`\``,
        latencyMs: 1260,
        promptTokens: 175,
        completionTokens: 100,
        accuracy: 1,
        format: 3,
        hallucination: 4,
        reason:
          "多重逻辑缺陷：① 未过滤 status='paid'；② 同一订单多笔退款直接 JOIN 会导致订单金额被重复累加；③ 无退款月份减 NULL 会变成 NULL。",
      },
      {
        output: `SELECT DATE_FORMAT(o.created_at, '%Y-%m') AS ym,
       SUM(o.pay_amount) - COALESCE(SUM(r.refund_amount), 0) AS net_revenue
FROM orders o
LEFT JOIN refunds r ON o.id = r.order_id
WHERE o.status = 'paid'
  AND o.created_at >= '2026-01-01' AND o.created_at < '2027-01-01'
GROUP BY DATE_FORMAT(o.created_at, '%Y-%m')
ORDER BY ym;`,
        latencyMs: 1320,
        promptTokens: 235,
        completionTokens: 105,
        accuracy: 2,
        format: 5,
        hallucination: 5,
        reason:
          '虽然修复了 paid 过滤与 COALESCE 空值相减，但直接将 orders 与一对多 refunds 表 LEFT JOIN 聚合仍会导致订单实付金额扇出重复计算，且错把退款归入下单月份而非退款发生月份。',
      }
    ),
    createRecord(
      'SQL-10',
      hashA,
      hashB,
      {
        output: `SELECT u.id AS user_id, u.nickname, COALESCE(SUM(o.pay_amount), 0) AS total_paid_amount
FROM users u
LEFT JOIN orders o ON u.id = o.user_id
WHERE u.is_vip = 1 AND o.status = 'paid'
GROUP BY u.id, u.nickname;`,
        latencyMs: 830,
        promptTokens: 162,
        completionTokens: 60,
        accuracy: 3,
        format: 5,
        hallucination: 5,
        reason:
          "把 o.status = 'paid' 写在 WHERE 而非 LEFT JOIN 的 ON 条件中，导致无已支付订单的 VIP 用户被过滤丢失，未能显示为 0。",
      },
      {
        output: `SELECT u.id AS user_id,
       u.nickname,
       COALESCE(SUM(o.pay_amount), 0) AS total_paid_amount
FROM users u
LEFT JOIN orders o
  ON u.id = o.user_id AND o.status = 'paid'
WHERE u.is_vip = 1
GROUP BY u.id, u.nickname;`,
        latencyMs: 875,
        promptTokens: 228,
        completionTokens: 67,
        accuracy: 5,
        format: 5,
        hallucination: 5,
        reason:
          "将 o.status = 'paid' 置于 ON 子句配合 COALESCE(..., 0)，完整保留了零成交 VIP 用户。",
      }
    ),
  ];

  return Object.fromEntries(list.map((item) => [item.caseId, item]));
}
