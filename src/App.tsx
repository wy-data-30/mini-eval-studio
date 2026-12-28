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
  const cases = useEvalStore((s) => s.cases);
  const storageWarning = useEvalStore((s) => s.storageWarning);
  const dismissStorageWarning = useEvalStore((s) => s.dismissStorageWarning);

  const hasCases = cases.length > 0;

  // 有数据时默认将导入区与预览表格折叠为单行摘要栏，保障 1280×720 首屏直出核心看板与结果表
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
              className="rounded p-0.5 text-amber-600 transition-colors hover:bg-amber-100 hover:text-amber-900"
              title="关闭存储告警"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-7xl space-y-2.5 px-4 py-2.5 sm:px-6">
        {/* 模块一：紧凑评测集摘要栏（窄屏上下分行杜绝重叠，按需展开上传区或前 20 条数据预览） */}
        <section
          onDragEnter={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              setUploaderExpanded(true);
            }
          }}
          className="overflow-hidden rounded-lg border border-slate-200/80 bg-white"
        >
          <div className="flex flex-col gap-2 px-3.5 py-2 sm:flex-row sm:items-center sm:justify-between">
            {/* 左侧：当前数据集名称、条数与紧凑标签概览 */}
            <div className="flex min-w-0 items-center gap-2">
              <Database className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span
                className="min-w-0 truncate text-xs font-medium text-slate-800"
                title={datasetName}
              >
                {datasetName}
              </span>

              <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium leading-4 tabular-nums text-slate-600">
                {cases.length} 条
              </span>

              {visibleTags.length > 0 && (
                <>
                  <span className="hidden h-3.5 w-px shrink-0 bg-slate-200 md:inline-block" />
                  <div className="hidden min-w-0 flex-wrap items-center gap-1.5 md:flex">
                    <Tag className="h-3 w-3 shrink-0 text-slate-400" />
                    {visibleTags.map((item) => (
                      <span
                        key={item.tag}
                        className="inline-flex max-w-[136px] items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] leading-4 text-slate-600"
                        title={`${item.tag}: ${item.count} 条`}
                      >
                        <span className="truncate">{item.tag}</span>
                        <span className="font-mono tabular-nums text-slate-400">
                          {item.count}
                        </span>
                      </span>
                    ))}
                    {hiddenTagCount > 0 && (
                      <span
                        className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] leading-4 text-slate-500"
                        title={hiddenTagsTooltip}
                      >
                        +{hiddenTagCount}
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* 右侧：展开预览 & 导入/更换评测集按钮 */}
            <div className="flex shrink-0 items-center gap-1.5">
              {hasCases && (
                <button
                  type="button"
                  onClick={() => setPreviewExpanded((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    previewExpanded
                      ? 'border-slate-300 bg-slate-100 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                  <span>
                    {previewExpanded
                      ? '收起预览'
                      : `预览数据 (${Math.min(cases.length, 20)})`}
                  </span>
                  {previewExpanded ? (
                    <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setUploaderExpanded((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  uploaderExpanded
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <FolderUp
                  className={`h-3.5 w-3.5 ${
                    uploaderExpanded ? 'text-slate-300' : 'text-slate-400'
                  }`}
                />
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

        {/* 模块二：双版本 Prompt A/B 配置与并发控制（已有结果时默认折叠为单行工作条） */}
        <PromptAbEditor />

        {/* 模块三：顶部核心对比卡片（综合均分、Badcase 与断言、分位延迟成本、人机对齐度） */}
        <SummaryCards />

        {/* 模块四：快速筛选、结果列表与行内改分 */}
        <section className="rounded-lg border border-slate-200/80 bg-white">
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
