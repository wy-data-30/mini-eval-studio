import React, { useState } from 'react';
import { FolderUp } from 'lucide-react';
import { ApiSettingsModal } from './components/layout/ApiSettingsModal';
import { Header } from './components/layout/Header';
import { DatasetUploader } from './components/dataset/DatasetUploader';
import { DatasetPreview } from './components/dataset/DatasetPreview';
import { PromptAbEditor } from './components/runner/PromptAbEditor';
import { SummaryCards } from './components/dashboard/SummaryCards';
import { FilterToolbar } from './components/dashboard/FilterToolbar';
import { EvalResultTable } from './components/dashboard/EvalResultTable';
import { CaseDetailDrawer } from './components/dashboard/CaseDetailDrawer';
import { useEvalStore } from './store/useEvalStore';

export const App: React.FC = () => {
  const isDemoMode = useEvalStore((s) => s.isDemoMode);
  const [previewExpanded, setPreviewExpanded] = useState<boolean>(!isDemoMode);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Header />

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
        {/* 模块一：评测集导入、字段校验与前 20 条数据预览 */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <FolderUp className="h-4 w-4 text-indigo-600" />
              <span>评测集导入与管理</span>
            </div>
            <span className="text-xs text-slate-400">
              支持 .csv / .json 本地解析校验，所有数据仅在浏览器端处理
            </span>
          </div>

          <DatasetUploader onImportSuccess={() => setPreviewExpanded(true)} />

          <DatasetPreview
            expanded={previewExpanded}
            onToggleExpand={() => setPreviewExpanded((v) => !v)}
          />
        </section>

        {/* 模块二：双版本 Prompt A/B 配置 */}
        <PromptAbEditor />

        {/* 模块四：顶部核心对比卡片（综合均分、三维明细、Badcase 率、平均耗时） */}
        <SummaryCards />

        {/* 模块三 & 四：快速筛选、结果列表与行内改分 */}
        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <FilterToolbar />
          <EvalResultTable />
        </section>
      </main>

      {/* 单条用例左右分栏诊断抽屉 */}
      <CaseDetailDrawer />

      {/* OpenAI 兼容接口配置弹窗（仅本地 localStorage 存储） */}
      <ApiSettingsModal />
    </div>
  );
};

export default App;
