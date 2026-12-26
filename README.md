# Mini Eval Studio · 轻量级 LLM 评测与 Badcase 诊断台

**Mini Eval Studio** 是一个纯前端、零后端部署成本的大模型 Prompt A/B 对比评测与 Badcase 诊断工具。通过 **双版本并发跑测 + LLM-as-a-Judge 自动打分 + 人工校准联动**，将大模型效果评估从“凭感觉肉眼看”转化为“可量化、可复现、可归因”的标准化工作流。

- **在线体验链接**：[https://wy-data-30.github.io/mini-eval-studio/](https://wy-data-30.github.io/mini-eval-studio/)

![Mini Eval Studio 主界面预览](./docs/preview.png)

---

## ✨ 免 Key 在线体验说明

项目内置开箱即用的 **「无 API Key 默认体验模式」**：

1. **零配置直达看板**：首次打开页面自动加载一套 **电商数仓自然语言转 SQL（Text-to-SQL）** 评测集（共 10 条用例，涵盖基础查询、多表关联、空值处理、意图拒识及复杂聚合陷阱）以及预置的 Prompt A / B 输出与三维打分结果。
2. **完整交互闭环**：无需填写任何 API Key，即可直接体验顶部核心指标对比、Badcase 快捷筛选、左右分栏详情抽屉、列表/抽屉人工改分实时重算及 CSV 报告导出。
3. **本地隐私安全**：切换至自定义跑测时，填写的 `Base URL` 与 `API Key` **仅保存在当前浏览器的 `localStorage` 中**，由浏览器直连目标模型接口，绝不经过或上传任何第三方服务器。

---

## 🧩 核心功能清单

- **评测集导入与管理**
  - 支持 `.csv` / `.json` 文件拖拽或点击上传，提供带 UTF-8 BOM 的示例 CSV 模板一键下载。
  - 基于 `PapaParse` + `Zod` 校验必填列（`id`、`input`、`expected_output`）与选填列（`tag`），校验失败给出精准中文提示且不覆盖已有数据。
  - 自动统计用例总数与 `tag` 场景标签分布，支持前 20 条数据表格预览。
- **双版本 A/B 并发跑测**
  - 并排配置 `Prompt A（基线版）` 与 `Prompt B（实验版）` 系统提示词及各自独立的 `temperature`。
  - 支持可控并发度请求 OpenAI 兼容 `/chat/completions` 接口，实时展示流水线阶段进度条（模型生成中 / 裁判打分中），记录单条耗时（`ms`）与 Token 消耗。
  - 基于 `AbortController` 支持中途一键「停止评测」；单条请求异常（401 / 429 / 超时 / CORS）独立隔离报错并支持单条或批量补跑重试。
- **LLM-as-a-Judge 自动打分与人工校准**
  - 围绕 **事实准确性（`accuracy`）**、**格式遵循度（`format`）**、**幻觉风险（`hallucination`，5=无幻觉）** 三个维度进行 `1~5` 分整数评判并输出简短中文理由。
  - 内置强容错 JSON 解析器（自动剥离 Markdown 代码块并经 `Zod` 严格校验）；若解析失败则标记为「裁判解析失败」，保留已生成输出并支持单独「重试打分」（无需重跑生成）。
  - 支持在结果列表行内或详情抽屉中直接修改任意维度得分，自动标记「已人工校准」、支持一键「恢复 AI 原分」，并实时联动刷新顶部汇总指标。
- **汇总看板与 Badcase 诊断导出**
  - 顶部并排对比 A/B 综合均分、分维度均分、**Badcase 率**（任一维度得分 ≤ 2 分的用例占比）、平均响应耗时及 `B vs A` 差值高亮。
  - 支持「仅看 Badcase」「仅看 B 优于 A」「仅看 B 劣于 A」与 `tag` 组合筛选，点击任意行展开左右分栏深度对比抽屉（支持键盘 `←` / `→` 切换、`Esc` 关闭）。
  - 支持按**当前筛选结果**或**全量数据**一键导出带 `\uFEFF` UTF-8 BOM 的 `.csv` 评测报告（Excel 打开不乱码，包含最新人工校准分数）。

---

## 🚀 本地运行与部署

### 本地开发

环境要求：`Node.js >= 18`

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器（默认 http://localhost:5173）
npm run dev

# 3. 类型检查与生产静态构建（输出至 dist/）
npm run build

# 4. 本地预览生产构建产物
npm run preview
```

### GitHub Pages 自动部署

仓库已内置 [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml)，且 `vite.config.ts` 已配置相对路径 `base: './'`：
1. 将代码推送至 GitHub 仓库的 `main` 分支；
2. 在 GitHub 仓库 **Settings → Pages → Build and deployment → Source** 中选择 **GitHub Actions**；
3. 每次推送到 `main` 分支时将自动构建并发布至 GitHub Pages。

---

## 🛠️ 技术栈

| 模块 | 选型 | 说明 |
| :--- | :--- | :--- |
| **前端框架 & 构建** | Vite 6 + React 18 + TypeScript | 纯静态 SPA 架构，秒级冷启动与严格类型约束 |
| **样式 & 图标** | Tailwind CSS 3 + Lucide React | 高信息密度诊断看板与响应式分栏布局 |
| **状态管理 & 持久化** | Zustand (`persist`) | 统一管理配置、跑测队列与人工校准，自动同步 `localStorage` |
| **文件解析 & 运行时校验** | PapaParse + Zod | RFC-4180 标准 CSV 导入导出与 Judge JSON 容错校验 |
| **网络与并发调度** | Fetch API + `AbortController` | 零 SDK 依赖直连 OpenAI 兼容接口，支持可控并发池与随时中止 |

---

## 🗺️ 后续迭代规划

1. **体验与诊断深化**：支持测试集多列变量插值（`{{variable}}`）、Prompt 与输出文本词级 Diff 高亮、存储由 `localStorage` 升级至 `IndexedDB` 以支持多批次历史实验快照对比，以及基于模型单价的 Token 成本核算。
2. **评测方法论升级**：支持自定义评估维度与评分量表（Custom Rubrics）、引入确定性硬规则前置断言（正则 / JSON Schema / 浏览器端 `sql.js` 执行结果集比对）混合评测、支持 A/B 顺序交换的 Pairwise 盲测消偏以及人机评分一致率统计。
3. **调优闭环构建**：支持对低分 Badcase 及扣分理由进行一键聚类归因并自动生成新版 Prompt 优化建议，沉淀黄金回归测试集，以及导出图文并茂的 Markdown / PDF 评审报告。
