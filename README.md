# Mini Eval Studio · 轻量级 LLM 评测与 Badcase 诊断台

**Mini Eval Studio** 是一个纯前端、零后端部署成本的大模型 **Prompt / 跨模型 A/B 对比评测与 Badcase 诊断工作台**。通过 **动态变量模板插值 + 前置确定性规则断言 + LLM-as-a-Judge 自动打分 + 人机对齐度（MAE）校准闭环**，将大模型效果评估从“凭感觉肉眼看”转化为“可量化、可复现、可归因、可算账”的专业工程工作流。

- **在线体验链接**：[https://wy-data-30.github.io/mini-eval-studio/](https://wy-data-30.github.io/mini-eval-studio/)

![Mini Eval Studio 主界面预览](./docs/preview.png)

---

## ✨ 免 Key 在线体验说明

项目内置开箱即用的 **「无 API Key 默认完整体验模式」**：

1. **零配置首屏直出看板**：首次打开自动加载 **电商数仓自然语言转 SQL（Text-to-SQL）** 评测集（10 条典型与边界用例，含 `{{dialect}}`、`{{biz_domain}}` 扩展变量列）、默认开启的「禁止 Markdown 代码块」前置规则断言，以及预置的 2 条人工复核校准样本。
2. **全链路专业评测交互**：无需填写任何 API Key，即可在 `1440×900` 首屏直接体验 **质量-延迟-成本决策看板**、**人机一致率 & MAE 实时联动**、**硬规则断言拦截筛选**、**高密度色阶胶囊浮层改分**、**三段对齐词/行级 Diff 诊断抽屉**及 **防公式注入 CSV 报告导出**。
3. **本地隐私与会话级安全**：支持将 API Key 选择性保存在当前标签页 `sessionStorage`（关闭标签页即销毁，自动擦除 `localStorage` 明文记录），所有请求由浏览器直连目标模型接口，绝不经过任何第三方服务器。

---

## 🧩 核心功能清单

- **评测集导入、编码兼容与动态变量管理**
  - 支持 `.csv` / `.json` 拖拽或点击上传，自动兼容 `UTF-8`、`UTF-16` 与 Windows Excel `GBK / GB18030` 中文编码，提供带 UTF-8 BOM 的示例模板下载。
  - 基于 `PapaParse` + `Zod` 严格校验必填列（`id`、`input`、`expected_output`）并精准拦截未闭合引号及 `FieldMismatch` 逗号错列问题，报错绝不覆盖已有数据。
  - 除标准列外的任意业务扩展列自动存入 `variables`，支持在 Prompt 中通过 `{{列名}}` 动态按行插值并实时高亮变量绑定状态。
- **跨模型 A/B 并发跑测与接口探活**
  - `Prompt A（基线版）` 与 `Prompt B（实验版）` 支持各自独立指定被测模型（留空默认复用全局模型）与 `temperature`，轻松支撑同模型 Prompt 调优与跨模型选型降本对比。
  - API 设置面板内置一键 **「测试连接」** 探活按钮，开跑前即可快速验证 CORS 跨域、鉴权与端到端响应延迟。
  - 可控并发池调度 + 全链路 `AbortController` 与数据集会话隔离：支持随时「停止评测」（严格区分主动停止与真实故障，保留已生成产出且无进度跳变）、单条重试与仅重跑裁判打分；内置配置指纹（Config Hash），修改 Prompt 或模型后自动在旧结果标记 **「配置已变更」**。
- **前置确定性规则断言 + LLM-as-a-Judge 混合评估**
  - **硬规则前置断言**：零 Token 成本、毫秒级本地执行「禁止 Markdown 代码块」「合法 JSON 校验」「正则必含 / 禁含」「最大字符长度上限」断言，实时统计硬规则断言通过率。
  - **强容错 LLM 裁判**：围绕 **事实准确性（`accuracy`）**、**格式遵循度（`format`）**、**防幻觉表现（`hallucination`）** 进行 `1~5` 分评判；内置 `<think>` 推理块剥离、词法感知反向平衡括号提取与防提示词注入隔离。
- **人机对齐度（Judge Alignment）校准与高密度 Diff 诊断看板**
  - **四大核心决策卡片**：并排呈现 **综合均分 & `B胜 / 持平 / B负` 分布条**、**Badcase 率 & 规则断言通过率**、**P50 / P95 分位延迟 & 总 Token / 千次调用预估成本（\$ / 1k 次）**，以及实时核算裁判可信度的 **人机一致率 & 平均绝对误差（MAE）**。
  - **高密度主表与三段对齐 Diff 抽屉**：主表直接提供输出代码摘要预览与色阶评分胶囊（点击弹出轻量改分浮层）；详情抽屉采用左右严格水平齐平的分段 Grid 布局，支持 **`[并排视图 | 词级 Diff 高亮 | 行级 Diff 高亮]`** 一键切换、代码一键复制、键盘 `←` / `→` 切换及 **人工校准备注** 记录。
  - **安全报告导出**：支持按当前筛选或全量一键导出带 `\uFEFF` UTF-8 BOM 且内置 **Excel 公式注入防护** 的 `.csv` 报告（完整包含扩展变量、使用模型、断言明细、校准得分与人工校准备注）。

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
| **前端框架 & 构建** | Vite 6 + React 18 + TypeScript | 纯静态 SPA 架构，严格类型约束与零后端部署 |
| **样式 & 图标** | Tailwind CSS 3 + Lucide React | 首屏直出高信息密度诊断工作台与三段水平对齐抽屉 |
| **状态管理 & 持久化** | Zustand (`persist` v2) | 500ms 节流落盘、`QuotaExceededError` 防护与会话级 Key 隔离 |
| **文件解析 & 混合评测** | PapaParse + Zod + 本地断言/LCS Diff | UTF-8/GBK 双编码兼容、防公式注入导出、硬规则断言与词/行级 Diff |
| **网络与并发调度** | Fetch API + `AbortController` | 零 SDK 直连 OpenAI 兼容接口，支持探活测试、可控并发与代次隔离 |

---

## 🗺️ 后续演进方向（P2）

1. **多批次实验历史与回归矩阵**：由 `localStorage` 升级至 `IndexedDB`，支持 `Run #1 / #2 / #3` 多轮实验快照归档与回归（Regression）交叉比对。
2. **自定义量表与双盲消偏**：支持按业务场景自定义评分 Rubric、维度权重及“一票否决”阈值，引入 A/B 随机位置交换的 Pairwise 双盲裁判消偏。
3. **浏览器端 SQL 沙箱执行与自动调优**：集成 `sql.js`（SQLite WASM）在浏览器内存建表比对真实查询结果集（Execution Accuracy），并支持基于 Badcase 扣分理由一键聚类生成候选优化 Prompt。
