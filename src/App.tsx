import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Database,
  Eye,
  FolderUp,
  Tag,
  X,
} from 'lucide-react';
import { ApiSettingsModal } from './components/layout/ApiSettingsModal';
import { ConfirmModal } from './components/layout/ConfirmModal';
import { Header } from './components/layout/Header';
import { DatasetUploader } from './components/dataset/DatasetUploader';
import { DatasetPreview } from './components/dataset/DatasetPreview';
import { PromptAbEditor } from './components/runner/PromptAbEditor';
import { SummaryCards } from './components/dashboard/SummaryCards';
import { FilterToolbar } from './components/dashboard/FilterToolbar';
import { EvalResultTable } from './components/dashboard/EvalResultTable';
import { CaseDetailDrawer } from './components/dashboard/CaseDetailDrawer';
import { useEvalStore } from './store/useEvalStore';
import { getTagDistribution } from './utils/metrics';

const MAX_INLINE_TAGS = 4;

export const App: React.FC = () => {
  const datasetName = useEvalStore((s) => s.datasetName);
  const datasetSessionId = useEvalStore((s) => s.datasetSessionId);
  const isDemoMode = useEvalStore((s) => s.isDemoMode);
  const cases = useEvalStore((s) => s.cases);
  const storageWarning = useEvalStore((s) => s.storageWarning);
  const dismissStorageWarning = useEvalStore((s) => s.dismissStorageWarning);

  const hasCases = cases.length > 0;

  // 有数据时默认将导入区与预览表格折叠为单行摘要栏，保障 1440×900 首屏直出核心看板与结果表
  const [uploaderExpanded, setUploaderExpanded] = useState<boolean>(!hasCases);
  const [previewExpanded, setPreviewExpanded] = useState<boolean>(false);

  // 每次执行「重置 Demo」或「导入新数据集」导致 datasetSessionId 变化时，同步重置折叠态
  useEffect(() => {
    setUploaderExpanded(cases.length === 0);
    setPreviewExpanded(false);
  }, [datasetSessionId, cases.length]);

  const tagDistribution = useMemo(() => getTagDistribution(cases), [cases]);
  const visibleTags = tagDistribution.slice(0, MAX_INLINE_TAGS);
  const hiddenTagCount = Math.max(0, tagDistribution.length - MAX_INLINE_TAGS);
  const hiddenTagsTooltip =
    hiddenTagCount > 0
      ? tagDistribution
          .slice(MAX_INLINE_TAGS)
          .map((t) => `${t.tag}: ${t.count}`)
          .join(' / ')
      : '';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Header />

      {/* localStorage 配额溢出或存储受限告警横幅 */}
      {storageWarning && (
        <div
          role="alert"
          className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950"
        >
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 sm:px-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>{storageWarning}</span>
            </div>
            <button
              type="button"
              onClick={dismissStorageWarning}
              className="rounded p-0.5 text-amber-600 hover:bg-amber-100 hover:text-amber-900"
              title="关闭存储告警"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-7xl space-y-3.5 px-4 py-3.5 sm:px-6">
        {/* 模块一：紧凑单行评测集摘要栏（按需展开上传区或前 20 条数据预览） */}
        <section
          onDragEnter={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              setUploaderExpanded(true);
            }
          }}
          className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5">
            {/* 左侧：当前数据集名称、条数与紧凑标签概览 */}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Database className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                <span className="truncate max-w-[240px] sm:max-w-sm" title={datasetName}>
                  {datasetName}
                </span>
              </span>

              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  isDemoMode
                    ? 'bg-slate-100 text-slate-600'
                    : 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-600/20'
                }`}
              >
                {cases.length} 条用例
              </span>

              {visibleTags.length > 0 && (
                <>
                  <span className="hidden h-3.5 w-px bg-slate-200 md:inline-block" />
                  <div className="hidden flex-wrap items-center gap-1.5 md:flex">
                    <Tag className="h-3 w-3 text-slate-400" />
                    {visibleTags.map((item) => (
                      <span
                        key={item.tag}
                        className="inline-flex max-w-[140px] items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600"
                        title={`${item.tag}: ${item.count} 条`}
                      >
                        <span className="truncate">{item.tag}</span>
                        <span className="font-mono text-slate-400">{item.count}</span>
                      </span>
                    ))}
                    {hiddenTagCount > 0 && (
                      <span
                        className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-500"
                        title={hiddenTagsTooltip}
                      >
                        +{hiddenTagCount} 类
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* 右侧：展开预览 & 导入/更换评测集按钮 */}
            <div className="flex shrink-0 items-center gap-2">
              {hasCases && (
                <button
                  type="button"
                  onClick={() => setPreviewExpanded((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    previewExpanded
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>
                    {previewExpanded
                      ? '收起预览'
                      : `预览数据 (${Math.min(cases.length, 20)})`}
                  </span>
                  {previewExpanded ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setUploaderExpanded((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  uploaderExpanded
                    ? 'border-indigo-300 bg-indigo-600 text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:text-indigo-700'
                }`}
              >
                <FolderUp className="h-3.5 w-3.5" />
                <span>{uploaderExpanded ? '收起导入区' : '导入 / 更换评测集'}</span>
              </button>
            </div>
          </div>

          <DatasetUploader
            expanded={uploaderExpanded}
            onImportSuccess={() => {
              setUploaderExpanded(false);
              setPreviewExpanded(false);
            }}
            onImportError={() => {
              setUploaderExpanded(true);
            }}
          />

          <DatasetPreview expanded={previewExpanded} />
        </section>

        {/* 模块二：双版本 Prompt A/B 配置与并发控制 */}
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

      {/* OpenAI 兼容接口配置弹窗 */}
      <ApiSettingsModal />

      {/* 高危覆盖操作二次确认弹窗 */}
      <ConfirmModal />
    </div>
  );
};

export default App;
