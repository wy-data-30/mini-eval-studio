# Mini Eval Studio

纯前端、零后端部署的轻量级 **LLM Prompt / 跨模型 A/B 对比评测与 Badcase 诊断台**。将提示词迭代从“人工肉眼抽看”收敛为 **硬规则断言 + LLM-as-a-Judge + 人机对齐度（MAE）校准** 的可量化闭环。

[![Live Demo](https://img.shields.io/badge/Live_Demo-GitHub_Pages-0f172a?style=flat-square)](https://wy-data-30.github.io/mini-eval-studio/)
[![React](https://img.shields.io/badge/React-18-1e293b?style=flat-square&logo=react&logoColor=61dafb)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-1e293b?style=flat-square&logo=typescript&logoColor=3178c6)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-1e293b?style=flat-square&logo=vite&logoColor=646cff)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-1e293b?style=flat-square&logo=tailwindcss&logoColor=38bdf8)](https://tailwindcss.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669?style=flat-square)](./LICENSE)

- **在线体验（免 API Key 开箱可用）**：[https://wy-data-30.github.io/mini-eval-studio/](https://wy-data-30.github.io/mini-eval-studio/)
- **示例评测集下载**：[`examples/text_to_sql_sample.csv`](./examples/text_to_sql_sample.csv)（UTF-8 BOM，含 5 条标准用例及 `dialect`、`biz_domain` 扩展变量列）

---

## 界面预览

### 1. 主看板、快捷筛选与高密度对比结果表
首屏呈现综合均分与 `B 胜 / 持平 / B 负` 分布、Badcase 与硬规则断言通过率、P50/P95 分位延迟与千次预估成本、人机对齐度（MAE），支持列表内一键浮层改分与异常筛选。

![Mini Eval Studio 主看板与对比结果表](./docs/preview-dashboard.png)

### 2. 单条用例 Light Diff 诊断与人工校准抽屉
采用四段水平齐平双栏 Grid，支持「并排视图 / 词级 Diff / 行级 Diff」零跳动切换，并排展示前置确定性规则断言拦截明细、裁判点评与人工校准打分备注。

![Mini Eval Studio 抽屉 Light Diff 与人工校准](./docs/preview-drawer-diff.png)

---

## 解决的核心痛点

| 工程痛点 | Mini Eval Studio 解决方案 |
| :--- | :--- |
| **肉眼对比主观且不可复现** | 统一加载结构化评测集（CSV/JSON），并发执行 A/B 双版本对比，自动汇总三维均分、胜负平分布与单条 Diff。 |
| **纯 LLM 裁判慢、贵且标准漂移** | 引入零成本本地前置硬规则断言兜底；支持人工行内/抽屉改分并实时核算 **人机一致率 & MAE**，量化裁判可信度。 |
| **修改 Prompt 后重判口径错位** | 每条生成记录持久化保存 `configHash` 与生成当时的 `systemPromptSnapshot`，修改配置后自动标记「已变更」，且单独重试打分严格复用原提示词快照。 |
| **模型选型与推理模型适配繁琐** | A/B 支持各自独立覆盖模型名做跨模型降本对比；内置推理模型识别与超时配置，避免传参触发 HTTP 400 或长思考超时中断。 |

---

## 混合评测架构设计

1. **前置确定性规则断言（零 Token、毫秒级）**
   - 内置「禁止 Markdown 代码块」「合法 JSON」「正则必含 / 禁含」「最大字符数上限」五类本地硬规则，调整规则即时刷新已有输出的断言通过率，无需重跑模型。
2. **强容错 LLM-as-a-Judge 与快照重判**
   - 围绕 `accuracy`（事实准确性）、`format`（格式遵循度）、`hallucination`（幻觉风险，5=无幻觉）进行 1–5 整数评判。
   - 解析器内置 `<think>...</think>` 思考块剥离、字符串感知尾逗号清理、反向平衡花括号 JSON 提取与 Zod 严格校验，并采用 XML 标签隔离 `<actual_output>` 防范提示词注入。
   - 每条输出保存生成当时的插值后提示词快照（`systemPromptSnapshot`），执行「重试打分」或断点补跑打分时优先复用快照，防止用新 Prompt 错判旧输出。
3. **人机对齐度（Judge-Human Alignment）闭环**
   - 主表评分胶囊支持 Portal 浮层快速改分，抽屉支持三维校准与归因备注；修改后自动对比 AI 原始分（`originalScore`），实时输出人机一致率与平均绝对误差（MAE），并随 UTF-8 BOM CSV 报告（含 Excel 公式注入防护）完整导出。
4. **推理模型与并发控制兼容**
   - API 设置支持配置并发数（`1~10`）与单次请求超时（`15~300s`，默认 `60s`），内置一键「测试连接」探活。
   - 调用被测模型、裁判模型或连接探活时，若模型名匹配常见推理模型（`o1`、`o3`、`o4-mini`、`deepseek-reasoner`、`deepseek-r1`、`qwq` 及带 `vendor/` 前缀变体），请求体自动省略 `temperature` 字段以兼容严格端点。

---

## 免 Key 体验与本地隐私机制

- **开箱免 Key 完整体验**：首次访问自动载入 10 条电商数仓 Text-to-SQL Demo 用例（含 `{{dialect}}`、`{{biz_domain}}` 变量插值、默认开启的「禁止 Markdown 代码块」断言及 2 条预置人工校准样本），无需配置任何密钥即可完整操作看板、筛选、Light Diff、行内改分与 CSV 导出。
- **纯浏览器直连，无中转服务器**：填入 OpenAI 兼容接口（OpenAI、DeepSeek、OpenRouter、SiliconFlow 等）后，请求直接由浏览器 `fetch` 发往目标端点，不经过任何第三方代理。
- **会话级密钥隔离**：API Key 默认保存在本地 `localStorage`，也可勾选「仅当前会话保存 Key（`sessionStorage`）」，开启后立即擦除 `localStorage` 中的明文 Key，关闭浏览器标签页即自动销毁。
- **节流持久化与配额兜底**：工作区状态以 500ms 节流落盘，自动拦截 `QuotaExceededError` 并给出告警提示，避免静默丢失进度。

---

## 本地运行

环境要求：`Node.js >= 18`

```bash
# 安装依赖
npm install

# 启动本地开发服务（默认 http://localhost:5173）
npm run dev

# TypeScript 类型检查 + 生产构建（输出至 dist/）
npm run build

# 预览生产构建产物
npm run preview
```

---

## 目录结构

```text
mini-eval-studio/
├── .github/workflows/deploy.yml     # GitHub Actions 自动构建并部署 Pages
├── docs/
│   ├── preview-dashboard.png        # 主看板与结果表预览图 (1440×900)
│   └── preview-drawer-diff.png      # 抽屉 Light Diff 与人工校准预览图 (1440×900)
├── examples/
│   └── text_to_sql_sample.csv       # 可直接上传试用的 5 条示例数据集（UTF-8 BOM）
├── src/
│   ├── components/
│   │   ├── dashboard/               # SummaryCards / FilterToolbar / EvalResultTable / CaseDetailDrawer
│   │   ├── dataset/                 # DatasetUploader / DatasetPreview
│   │   ├── layout/                  # Header / ApiSettingsModal / ConfirmModal
│   │   └── runner/                  # PromptAbEditor / RunProgressBar
│   ├── data/demoTextToSql.ts        # 开箱免 Key 内置 Text-to-SQL Demo 数据集与快照
│   ├── services/                    # llmClient / evalRunner / judgeService / fileIo / storage
│   ├── store/useEvalStore.ts        # Zustand 状态管理与节流持久化 (v3)
│   ├── types/eval.ts                # 核心类型定义
│   └── utils/                       # assertions / diff / metrics / useBodyScrollLock
├── LICENSE                          # MIT License
└── vite.config.ts
```

---

## License

本项目基于 [MIT License](./LICENSE) 开源。
